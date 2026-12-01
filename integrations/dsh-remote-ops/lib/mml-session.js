import { randomUUID } from 'node:crypto';
import { mmlConfig, compileMmlPattern } from './mml-config.js';
import { RE2JS } from 're2js';
import { stripAnsi } from './ansi.js';
import { sessionError } from './errors.js';
import { readPage } from './output-render.js';

const MAX_LINE = 16384;

export function checkMmlSession(record) {
  if (record.environment?.commandMode === 'mml' && !record.session.mml) {
    throw sessionError('MML_RECONNECT_REQUIRED', 'Open a new MML terminal to establish a response boundary. Nothing was dispatched.');
  }
}

// Find the first command separator outside quoted parameters. Validation never edits the bytes sent.
export function checkMmlCommand(request, terminator) {
  const { text, submit } = request;
  if (submit === false || typeof text !== 'string' || !text.trim() || text.length > MAX_LINE || /[\x00-\x1f\x7f]/u.test(text)) {
    throw sessionError('MML_COMMAND_INVALID', 'Send one complete MML command with submit=true, without newlines or control characters. Nothing was dispatched.');
  }
  if (!terminator) return;
  let quote = '';
  const content = text.trimEnd();
  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    if (quote) {
      if (c === '\\' && [quote, '\\'].includes(content[i + 1])) i++;
      else if (c === quote && content[i + 1] === quote) i++;
      else if (c === quote) quote = '';
    } else if (content.startsWith(terminator, i)) {
      if (i + terminator.length === content.length) return;
      throw sessionError('MML_COMMAND_INVALID', 'Submit one MML command per send. Nothing was dispatched.');
    } else if (c === '"' || c === "'") quote = c;
  }
  throw sessionError('MML_TERMINATOR_REQUIRED', 'Include the configured command terminator outside quoted values: ' + JSON.stringify(terminator) + '. Nothing was dispatched.');
}

// Bind a bounded read to the command's raw-stream range, even if a later command
// has already produced output or the retained scrollback no longer covers it.
export function mmlPage(buffer, result, offset, limit, options = {}) {
  const end = result.endOffset ?? buffer.endOffset;
  const wanted = Math.max(result.startOffset, Math.min(end, offset ?? result.startOffset));
  if (end <= buffer.startOffset) {
    return { text: '', startOffset: end, nextOffset: end, endOffset: end, streamId: buffer.streamId, hasMore: false, truncated: wanted < buffer.startOffset, reset: wanted < buffer.startOffset, revision: buffer.revision };
  }
  const page = readPage(buffer, Math.max(wanted, buffer.startOffset), limit, options);
  const next = Math.min(page.nextOffset, end);
  return { ...page, text: page.text.slice(0, next - page.startOffset), nextOffset: next, endOffset: end, hasMore: next < end, truncated: page.truncated || wanted < buffer.startOffset };
}

export class MmlSession {
  constructor(session) {
    this.session = session;
    this.config = mmlConfig(session.environment.mml);
    this.patterns = {};
    for (const key of ['endPattern', 'codePattern', 'notificationPattern', 'pagerPattern']) {
      if (this.config[key]) this.patterns[key] = compileMmlPattern(RE2JS, this.config[key]);
    }
    this.queue = [];
    this.results = new Map();
    this.partial = '';
    this.notifications = 0;
    this.promptReady = !this.config.endPrompt;
  }

  snapshot() {
    const command = this.current?.result ?? this.latest;
    const ready = this.promptReady && (!this.session.login || this.session.login.state === 'ready');
    return { mode: 'mml', template: this.config.template, ready, queued: this.queue.length, synchronized: !this.current?.uncertain,
      notifications: this.notifications, ...(command ? { command: { ...command } } : {}) };
  }

  notify() { this.session.outputBuffer.notify(); }

  assertReady(request) {
    checkMmlCommand(request, this.config.terminator);
    if (this.session.closed || this.session.closing) throw this.session.exitedError();
    if (!this.promptReady) throw sessionError('MML_PROMPT_NOT_READY', 'Wait for the configured initial device prompt before sending a command. Nothing was dispatched.');
    if (this.current?.uncertain) throw sessionError('MML_RESULT_UNCONFIRMED', 'The previous response has not ended. Read its result or reconnect after checking the device. Nothing was dispatched.');
    if (request.signal?.aborted) throw sessionError('MML_NOT_SENT', 'Cancelled before dispatch.');
  }

  // The DSH host only admits one startSend at a time. Queue complete commands
  // BEFORE asking the host, retaining its owner check and cancellation contract.
  schedule(request, dispatch) {
    this.assertReady(request);
    if (!this.current && !this.queue.length && !this.draining) return dispatch();
    if (this.queue.length >= 16) throw sessionError('MML_QUEUE_FULL', 'This connection has 16 queued commands. Nothing was dispatched.');
    return new Promise((resolve, reject) => {
      const entry = { request, dispatch, resolve, reject };
      entry.abort = () => {
        const index = this.queue.indexOf(entry);
        if (index < 0) return;
        this.queue.splice(index, 1);
        reject(sessionError('MML_NOT_SENT', 'Queued command was cancelled before dispatch.'));
        this.notify();
      };
      request.signal?.addEventListener('abort', entry.abort, { once: true });
      this.queue.push(entry);
      this.notify();
    });
  }

  drain() {
    if (this.draining) return;
    this.draining = true;
    setImmediate(() => {
      this.draining = false;
      if (this.current || this.session.closed) return;
      const next = this.queue.shift();
      if (!next) return;
      next.request.signal?.removeEventListener('abort', next.abort);
      try {
        this.assertReady(next.request);
        Promise.resolve(next.dispatch()).then(next.resolve, next.reject).finally(() => this.drain());
      } catch (error) { next.reject(error); this.drain(); }
    });
  }

  discardQueue() {
    for (const entry of this.queue.splice(0)) {
      entry.request.signal?.removeEventListener('abort', entry.abort);
      entry.reject(sessionError('MML_NOT_SENT', 'Previous response is unconfirmed or the session closed. This queued command was not dispatched.'));
    }
  }

  stopAgent() {
    for (const entry of [...this.queue]) if (entry.request.actor === 'agent') {
      entry.request.signal?.removeEventListener('abort', entry.abort);
      entry.abort();
    }
    if (this.current?.actor === 'agent' && !this.current.settled) this.interrupt(this.current, 'cancelled');
  }

  startSend(request) {
    this.assertReady(request);
    if (this.current) throw sessionError('SEND_ACTIVE', 'This MML connection is waiting for a device response.');
    const startOffset = this.session.outputBuffer.endOffset;
    const result = { id: randomUUID(), status: 'running', completion: 'unknown', success: null, code: null, startOffset, startedAt: Date.now() };
    const job = { result, text: request.text, actor: request.actor, signal: request.signal };
    let cursor = startOffset;
    job.readOutput = () => {
      const page = mmlPage(this.session.outputBuffer, result, cursor);
      cursor = page.nextOffset;
      return { delta: page.text, truncated: page.truncated };
    };
    job.done = new Promise(resolve => { job.resolve = resolve; });
    job.cancel = () => job.settled ? false : this.interrupt(job, 'cancelled');
    job.finish = reason => this.interrupt(job, reason);
    job.abort = () => this.interrupt(job, 'cancelled');
    this.results.set(result.id, result);
    if (this.results.size > 32) this.results.delete(this.results.keys().next().value);
    this.current = this.session.active = job;
    this.partial = '';
    this.dropLine = false;
    request.signal?.addEventListener('abort', job.abort, { once: true });
    job.timer = setTimeout(() => this.interrupt(job, 'timeout'), request.timeoutMs ?? this.config.timeoutSeconds * 1000);
    try {
      const enter = { cr: '\r', lf: '\n', crlf: '\r\n' }[this.config.lineEnding];
      Promise.resolve(this.session.write(request.text + enter)).catch(() => this.interrupt(job, 'write_failed'));
    } catch { this.interrupt(job, 'write_failed'); }
    this.notify();
    return job;
  }

  settle(job, waitReason) {
    if (job.settled) return;
    job.settled = true;
    job.signal?.removeEventListener('abort', job.abort);
    const { delta, truncated } = job.readOutput();
    job.resolve({ waitReason, completion: job.result.completion, mml: { ...job.result }, startOffset: job.result.startOffset,
      viewport: delta, truncated, sessionStatus: this.session.status() });
    this.session.lastWaitReason = waitReason;
  }

  interrupt(job, reason) {
    if (job !== this.current || job.uncertain) return false;
    clearTimeout(job.timer);
    job.uncertain = true;
    Object.assign(job.result, { status: 'unconfirmed', reason });
    this.settle(job, reason);
    if (this.session.active === job) this.session.active = undefined;
    this.discardQueue();
    this.notify();
    return true;
  }

  // SSH/Telnet decode multibyte characters before append(). Only a complete
  // response line or an explicitly configured literal prompt closes a command.
  feed(text) {
    const base = this.session.outputBuffer.endOffset - text.length;
    let pos = 0;
    for (const match of text.matchAll(/\r\n|\r|\n/g)) {
      this.fragment(text.slice(pos, match.index));
      pos = match.index + match[0].length;
      if (!this.dropLine) this.line(stripAnsi(this.partial), base + pos);
      this.partial = '';
      this.dropLine = false;
    }
    this.fragment(text.slice(pos));
    const job = this.current;
    if (!this.partial || this.dropLine) return;
    const tail = stripAnsi(this.partial);
    if (this.config.endPrompt && tail.trim() === this.config.endPrompt.trim()) {
      this.promptReady = true;
      if (job) this.complete(job, this.session.outputBuffer.endOffset);
    } else if (job && this.patterns.pagerPattern?.test(tail)) this.pager(job);
  }

  fragment(text) {
    if (this.dropLine) return;
    if (this.partial.length + text.length <= MAX_LINE) { this.partial += text; return; }
    this.partial = '';
    this.dropLine = true;
    if (this.current) { this.current.incomplete = true; this.interrupt(this.current, 'response_line_too_long'); }
  }

  line(line, endOffset) {
    if (this.patterns.notificationPattern?.test(line)) { this.notifications++; return; }
    if (this.config.endPrompt && line.trim() === this.config.endPrompt.trim()) this.promptReady = true;
    const job = this.current;
    if (!job || !line.trim() || line.trim() === job.text.trim()) return;
    const code = this.patterns.codePattern?.exec(line)?.[1];
    if (code) {
      job.result.code = code;
      if (!this.config.successCodes.includes(code)) job.failedCode ??= code;
    }
    const ended = this.config.endPrompt ? line.trim() === this.config.endPrompt.trim() : this.patterns.endPattern.test(line);
    if (ended) this.complete(job, endOffset);
    else if (this.patterns.pagerPattern?.test(line)) this.pager(job);
  }

  pager(job) {
    if (job.uncertain || job.result.status === 'waiting_input') return;
    job.result.status = 'waiting_input';
    this.settle(job, 'mml_input_required');
    this.notify();
  }

  complete(job, endOffset) {
    clearTimeout(job.timer);
    const code = job.failedCode ?? job.result.code;
    const success = job.incomplete || code === null ? null : this.config.successCodes.includes(code);
    Object.assign(job.result, { code, success, endOffset, completion: 'complete', finishedAt: Date.now(),
      status: success === null ? 'completed_unknown' : success ? 'succeeded' : 'failed' });
    if (job.uncertain) job.result.late = true;
    this.settle(job, 'mml_complete');
    this.latest = job.result;
    this.current = undefined;
    if (this.session.active === job) this.session.active = undefined;
    this.drain();
    this.notify();
  }

  rawInput(text) {
    if (this.session.login && this.session.login.state !== 'ready') return;
    if (this.current?.result.status !== 'waiting_input') throw sessionError('MML_COMMAND_REQUIRED', 'Use remote_terminal_send for complete MML commands. Raw input is available at a login or configured pager prompt. Nothing was dispatched.');
    if (!/^(?:[^\r\n]{1,16}|\r\n?|\n)$/u.test(text)) throw sessionError('MML_PAGER_INPUT_INVALID', 'Supply the key requested by the pager. Nothing was dispatched.');
    this.current.result.status = 'running';
    this.partial = '';
    this.notify();
  }

  close() {
    if (this.current) {
      this.interrupt(this.current, 'session_exit');
      this.latest = this.current.result;
      this.latest.endOffset = this.session.outputBuffer.endOffset;
      this.current = undefined;
    }
    this.discardQueue();
    this.session.active = undefined;
  }
}
