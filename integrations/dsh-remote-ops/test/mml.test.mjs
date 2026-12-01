import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import { setImmediate as tick, setTimeout as delay } from 'node:timers/promises';
import iconv from 'iconv-lite';
import Ajv from 'ajv';
import { Client } from 'ssh2';
import { OWNER, fixture } from './helpers.mjs';
import { SshTerminalSession } from '../lib/terminal-sessions.js';
import { checkMmlCommand } from '../lib/mml-session.js';
import { validateEnvironment } from '../lib/common.js';
import { registerTools } from '../lib/tools.js';
import { runScript } from '../lib/terminal-script.js';

const env = { id: 'mml-lab', name: 'MML lab', host: 'localhost', username: 'tester', commandMode: 'mml' };
const id = 'fixture-mml-session';
async function terminal(t, config = {}, encoding = 'utf-8') {
  const { state, ctx } = await fixture(t, () => '');
  const channel = new EventEmitter(), client = new EventEmitter(), writes = [];
  channel.write = value => { writes.push(value); return true; };
  channel.end = () => {};
  client.end = () => {};
  const environment = { ...env, encoding, mml: config };
  const session = new SshTerminalSession(client, channel, environment);
  t.after(() => session.close());
  state.sessions.set(id, { sessionId: id, owner: OWNER, ownerId: OWNER.id, session, environment });
  let active;
  ctx.terminals = {
    startSend(owner, target, request) {
      assert.equal(owner, OWNER); assert.equal(target, id);
      assert.equal(active, undefined, 'DSH admits only one concurrent send per terminal');
      active = session.startSend(request);
      active.done.finally(() => { active = undefined; });
      return active;
    },
  };
  const tools = new Map();
  registerTools({ ...ctx, systemPrompt: { section() {} }, tools: { register: tool => tools.set(tool.name, tool) } }, state);
  return { state, session, writes, tools,
    emit: text => channel.emit('data', Buffer.isBuffer(text) ? text : Buffer.from(text)),
    send: (text, extra) => state.send(OWNER, id, { text, ...extra }),
    read: args => tools.get('remote_terminal_read').execute({ session: id, ...args }, { agent: OWNER }),
  };
}

test('MML environment schema, saved profiles, resets and bundled examples agree', async t => {
  const { state, tools } = await terminal(t);
  const ajv = new Ajv({ strict: true });
  const skill = await readFile(new URL('../skills/remote-ops-mml/SKILL.md', import.meta.url),'utf8');
  for (const block of skill.matchAll(/\x60{3}json\r?\n([\s\S]*?)\r?\n\x60{3}/g)) {
    const item = JSON.parse(block[1]), validate = ajv.compile(tools.get(item.tool).parameters);
    assert.equal(validate(item.arguments), true, JSON.stringify(validate.errors));
  }
  const saved = await tools.get('remote_environment_create').execute({ ...env, mml: { template:'custom', endPattern:'^DONE$', codePattern:'^RC (\\d+)$', successCodes:['00'] } }, { agent: OWNER });
  await state.updateEnvironment(saved.environment.id, { group:'lab' });
  state.environments.clear(); await state.load();
  assert.equal(state.findEnvironment(saved.environment.id).mml.endPattern, '^DONE$');
  await state.updateEnvironment(saved.environment.id, { commandMode:'cli' });
  assert.equal(state.findEnvironment(saved.environment.id).mml, undefined);
  for (const patch of [{ transport:'serial', serial:{ path:'COM9' } }, { shell:'pwsh' }, { mml:{ endPattern:'.*' } }, { mml:{ codePattern:'^RC$' } }, { mml:{ endPattern:'[' } }, { mml:{ endPattern:'(?=DONE)' } }, { mml:{ timeoutSeconds:301 } }]) {
    assert.equal(validateEnvironment({ ...env, ...patch }).ok, false, JSON.stringify(patch));
  }
});

test('one MML command keeps whitespace and quoted separators, excluding multiple commands and control input', () => {
  for (const text of ['  LST RECORD:NAME="two;  words";  ', "LST DEMO:A='a'';b';"]) checkMmlCommand({ text }, ';');
  for (const text of ['', 'LST', 'CMD;NEXT;', 'CMD:\r\nFOO;', 'CMD:NAME="open;']) assert.throws(() => checkMmlCommand({ text }, ';'));
});

test('fragmented GB18030 response survives silence, notification lines cannot complete or set the result', async t => {
  const connection = await terminal(t, { notificationPattern:'^ALARM ', codePattern:'RC=(\\d+)', endPattern:'END$' }, 'gb18030');
  const text = '  LST DEMO:NAME="测  试";  ';
  const run = connection.send(text, { quietMs:1 });
  await tick(); assert.deepEqual(connection.writes, [iconv.encode(text+'\r','gb18030')]);
  connection.emit('ALARM RC=99 END\r\nRC=0\r\n');
  for (const byte of iconv.encode('中文完整\r\n', 'gb18030')) connection.emit(Buffer.from([byte]));
  await delay(20);
  assert.equal(connection.session.mml.snapshot().command.status, 'running');
  connection.emit('E'); connection.emit('ND\r\nunrelated after END\r\n');
  const result = await run;
  assert.equal(result.mml.success, true); assert.equal(result.mml.code, '0'); assert.equal(result.completion, 'complete');
  assert.equal(connection.session.mml.snapshot().notifications, 1);
  assert.match(result.output, /ALARM RC=99 END[\s\S]*中文完整/);
  assert.doesNotMatch(result.output, /unrelated/);
});

test('human and Agent submissions are FIFO across a host exclusive send and each response owns its offsets', async t => {
  const c = await terminal(t);
  const first = c.send('LST FIRST;'), second = c.send('LST SECOND;', { actor:'manual' });
  await tick(); assert.deepEqual(c.writes, ['LST FIRST;\r']); assert.equal(c.session.mml.snapshot().queued,1);
  c.emit('FIRST\r\nRETCODE = 0\r\n--- END\r\n');
  const a = await first;
  await tick(); assert.deepEqual(c.writes,['LST FIRST;\r','LST SECOND;\r']);
  c.emit('SECOND\r\nRETCODE = 17\r\nRETCODE = 0\r\n--- END\r\n');
  const b = await second;
  assert.equal(b.mml.status,'failed'); assert.equal(b.mml.code,'17'); assert.equal(b.mml.success,false);
  assert.notEqual(a.mml.id,b.mml.id); assert.doesNotMatch(b.output,/FIRST/);
  let cursor, collected = '';
  do {
    const page = await c.read({ mmlCommandId:a.mml.id, streamId:a.streamId, cursor, maxChars:8 });
    assert.equal(page.mml.command.id,a.mml.id); collected += page.text;
    cursor=page.hasMore ? page.nextOffset : undefined;
  } while (cursor !== undefined);
  assert.equal(collected,a.output); assert.doesNotMatch(collected,/SECOND/);
});

test('timeout discards unsent requests, never writes Ctrl+C and late output belongs to the original id', async t => {
  const c = await terminal(t);
  const first = c.send('LST SLOW;', { timeoutSeconds:0.04 }), second = c.send('LST UNSENT;');
  const blocked = assert.rejects(second,{code:'MML_NOT_SENT'});
  const result = await first; await blocked;
  assert.equal(result.mml.status,'unconfirmed'); assert.equal(result.mml.success,null);
  await assert.rejects(c.send('LST THIRD;'),{code:'MML_RESULT_UNCONFIRMED'});
  assert.equal(c.session.active,undefined);
  c.emit('RETCODE = 0\r\n--- END\r\n');
  const late = await c.read({ mmlCommandId:result.mml.id, cursor:result.nextOffset, streamId:result.streamId });
  assert.equal(late.mml.command.success,true); assert.equal(late.mml.command.late,true);
  assert.deepEqual(c.writes,['LST SLOW;\r']);
});

test('stop removes queued Agent input without interrupting device or replaying after disconnect', async t => {
  const c = await terminal(t), running = new AbortController(), queued = new AbortController();
  const first=c.send('LST ONE;',{ signal:running.signal }), second=c.send('LST TWO;',{ signal:queued.signal });
  const stopped=assert.rejects(second,{code:'MML_NOT_SENT'}); await tick();
  queued.abort(); await stopped; running.abort();
  assert.equal((await first).mml.status,'unconfirmed'); await c.session.close();
  assert.deepEqual(c.writes,['LST ONE;\r']);
  assert.equal(c.session.mml.snapshot().command.success,null);
});

test('MML handles pagination, partial prompts, host operation reads, and explicit business-unknown completion', async t => {
  const c = await terminal(t,{ endPrompt:'NE>', pagerPattern:'^--More--$' });
  await assert.rejects(c.send('LST DETAIL;'),{code:'MML_PROMPT_NOT_READY'});
  c.emit('NE'); c.emit('> ');
  const command=c.send('LST DETAIL;'); await tick();
  c.emit('page 1\r\n--Mo'); c.emit('re--');
  const waiting=await command; assert.equal(waiting.mml.status,'waiting_input');
  await c.state.input(OWNER,id,' ','manual',waiting.streamId);
  c.emit('page 2\r\nNE'); c.emit('> ');
  const result = await c.read({ mmlCommandId:waiting.mml.id });
  assert.equal(result.mml.command.completion,'complete'); assert.equal(result.mml.command.success,null);
  assert.deepEqual(c.writes,['LST DETAIL;\r',' ']);
  await assert.rejects(c.state.input(OWNER,id,'LST BYPASS;\r'),{code:'MML_COMMAND_REQUIRED'});
});

test('MML scripts stop before dependent steps on failure or a complete response with no business code', async t => {
  const c = await terminal(t);
  for (const [reply,status,code] of [['RETCODE = E2\r\n','failed','E2'],['RETCODE = 0.1, device error\r\n','failed','0.1'],['','completed_unknown',null]]) {
    const script=runScript(c.state,OWNER,{session:id,steps:[{text:'LST FIRST;'},{text:'LST DEPENDENT;'}]});
    await tick(); c.emit(reply+'--- END\r\n');
    const result=await script; assert.equal(result.ok,false); assert.equal(result.stopped.reason,'mml_'+status);
    assert.equal(result.steps[0].mml.code,code);
  }
  assert.deepEqual(c.writes,Array(3).fill('LST FIRST;\r'));
  await assert.rejects(c.state.execute(OWNER,id,{command:'LST FIRST;'}),{code:'MML_EXEC_UNSUPPORTED'});
});

test('script validates all MML steps before dispatch and honors the saved deadline', async t => {
  const c = await terminal(t, { timeoutSeconds: 97 });
  await assert.rejects(runScript(c.state, OWNER, { session:id, steps:[{text:'LST FIRST;'}, {text:'INVALID'}] }), {code:'MML_TERMINATOR_REQUIRED'});
  assert.deepEqual(c.writes, []);
  const send = t.mock.method(c.state, 'send');
  const script = runScript(c.state, OWNER, { session:id, steps:[{text:'LST FIRST;'}] });
  await tick();
  assert.equal(send.mock.calls[0].arguments[2].timeoutSeconds, 97);
  c.emit('RETCODE = 0\r\n--- END\r\n');
  assert.equal((await script).ok, true);
});

test('an adopted MML terminal without its response parser cannot accept untracked input', async t => {
  const c = await terminal(t);
  c.session.mml = undefined;
  await assert.rejects(c.send('LST TEST;'), {code:'MML_RECONNECT_REQUIRED'});
  await assert.rejects(c.state.input(OWNER, id, 'LST TEST;\r', 'manual'), {code:'MML_RECONNECT_REQUIRED'});
  assert.deepEqual(c.writes, []);
});

test('SSH MML connection test opens only the authenticated interactive channel', async t => {
  const {state}=await fixture(t,()=> '');
  await state.saveEnvironment(env);
  let opened=0;
  t.mock.method(Client.prototype,'connect',function(){ queueMicrotask(()=>this.emit('ready'));return this; });
  t.mock.method(Client.prototype,'exec',()=>{ assert.fail('connection test sent an OS probe'); });
  t.mock.method(Client.prototype,'sftp',()=>{ assert.fail('connection test requested SFTP'); });
  t.mock.method(Client.prototype,'shell',(_window,_options,callback)=>{const ch=new EventEmitter();ch.close=()=>{};opened++;callback(null,ch);});
  const result=await state.testEnvironment(env.id);
  assert.equal(result.ok,true);assert.equal(opened,1);assert.deepEqual(result.stages.map(s=>s.stage),['connection','authentication','shell']);
});
