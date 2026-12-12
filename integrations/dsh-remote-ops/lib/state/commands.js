import { createHash, randomUUID } from "node:crypto";
import { executeCommand, validateCommand } from "../commands.js";
import { isLocalSessionId, LOCAL_SESSION_NAME } from "../constants.js";
import { LOCAL_SHELLS, localOptions, localShellArgv } from "../local-shells.js";
import { sessionError } from "../common.js";
import { buildWindowsCommand, isWindowsEnvironment } from "../windows-shell.js";
import { closeSshClient } from "../ssh-connection.js";
import { runAgentCommand, agentCommandView, validateRemoteOptions, checkSavedTarget, wakeView } from "../agent-command.js";

// Private helpers use ordinary state, so live sessions can adopt a new runtime prototype.
function beginCommand(owner, target, args, retained = false, live) {
  if (!owner?.id || this.disposed) throw sessionError("COMMAND_OWNER_REQUIRED", "An active Harness session is required");
  validateCommand(args.command, (args.timeoutSeconds ?? 30) * 1000, args.maxBytes ?? 65536);
  const local = isLocalSessionId(target);
  const record = local ? null : this.getSession(owner, target);
  if (record?.environment.commandMode === 'mml') throw sessionError('MML_EXEC_UNSUPPORTED', 'Use remote_terminal_send/read on the MML terminal. Independent shell execution is not available in MML mode. Nothing was dispatched.');
  const localSession = local ? this.getLocalSession?.(target) ?? this.localSession : undefined;
  if (localSession?.closing) throw sessionError("REMOTE_SESSION_CLOSING", "This local terminal is closing; no command was dispatched");
  if (record?.environment.transport === "serial") throw sessionError("SERIAL_EXEC_UNSUPPORTED", "Use remote_terminal_send/read/script on the serial console; it has no independent exec channel.");
  if (record?.environment.transport === "telnet") throw sessionError("TELNET_EXEC_UNSUPPORTED", "Telnet has no independent exec channel or command exit status. Use remote_terminal_send/read/script on this visible terminal; nothing was dispatched.");
  if (record?.session.closing) throw sessionError("REMOTE_SESSION_CLOSING", "This SSH terminal is closing; no command was dispatched");
  if (record && (record.session.status().kind === "exited" || !record.session.client?.exec)) throw sessionError("COMMAND_CHANNEL_UNAVAILABLE", "This connection cannot open an independent SSH exec channel");
  const shell = local ? localSession?.localOptions?.shell ?? localOptions().shell : args.shell ?? record?.environment.shell ?? "server-default";
  if (local && (args.parameters != null || args.shell != null && args.shell !== shell && !(args.shell === "windows-powershell" && shell === "powershell"))) throw sessionError("LOCAL_COMMAND_OPTIONS_INVALID", "Use the local terminal's shell and supply a complete command");
  if (!local) validateRemoteOptions(record.environment, shell, args);
  const options = local ? localOptions({ ...localSession?.localOptions, shell, cwd: args.workingDirectory ?? localSession?.localOptions?.cwd }) : undefined;
  const execution = local
    ? { command: args.command, argv: localShellArgv(options, localSession?.localExecutable ?? LOCAL_SHELLS[shell].executable, args.command), workingDirectory: shell === "wsl" ? options.cwd || "~" : options.cwd || this.base }
    : shell !== "server-default" || args.parameters != null || args.workingDirectory != null
    ? buildWindowsCommand({ ...args, shell })
    : { command: args.command, encoding: record?.environment.encoding ?? "utf-8" };
  const targetId = record?.sessionId ?? target, requestId = args.requestId ?? randomUUID();
  if (typeof requestId !== "string" || !requestId || requestId.length > 100) throw sessionError("COMMAND_ID_INVALID", "Invalid command request id");
  if (this.commands.has(requestId) || this.commands.size >= 8 || [...this.commands.values()].some(job => job.target === targetId)) throw sessionError("COMMAND_BUSY", "An independent command is already running for this target or the limit was reached");
  const controller = new AbortController(), abort = () => controller.abort();
  args.signal?.addEventListener("abort", abort, { once: true });
  if (args.signal?.aborted) abort();
  const job = { owner: owner.id, target: targetId, requestId, controller, actor: retained ? "manual" : "agent", targetName: record ? record.environment.name : localSession?.environment.name ?? LOCAL_SESSION_NAME, status: "running", startedAt: new Date().toISOString() };
  this.commands.set(requestId, job);
  (record?.session ?? localSession)?.outputBuffer?.notify();
  if (retained) { this.commandHistory.set(requestId, job); pruneCommandJobs.call(this); }
  const run = async () => {
    let dedicated;
    try {
      // Win32 OpenSSH on desktop can fail to initialize exec processes when they
      // share the interactive PTY's connection. Authenticate a separate connection
      // using this session's original environment and the same host-key policy.
      if (record && isWindowsEnvironment({ ...record.environment, shell })) dedicated = (await this.connectSshEnvironment(record.environment, controller.signal)).client;
      if (live?.saved) checkSavedTarget(this, record, live.saved);
      if (live) { live.status = "running"; wakeView(this, owner); }
      return await executeCommand({ subprocess: this.ctx.subprocess, client: dedicated ?? record?.session.client, ...execution, cwd: local && shell !== "wsl" ? options.cwd || this.base : this.base, signal: controller.signal, timeoutMs: (args.timeoutSeconds ?? 30) * 1000, maxBytes: args.maxBytes ?? 65536,
        onOutput: live && ((stream, delta) => { live[stream] = (live[stream] + delta).slice(-16384); }) });
    } finally { closeSshClient(dedicated); }
  };
  job.done = run().then(value => {
    job.status = value.status;
    job.result = { ...value, shell, requestId, sessionId: targetId, targetName: job.targetName };
    this.event(owner, "command.execute", { sessionId: targetId, status: value.status, exitCode: value.exitCode, durationMs: value.durationMs });
    return job.result;
  }).catch(error => {
    job.status = "failed"; job.failure = `${error.code ?? "COMMAND_FAILED"}: ${error.message}`;
    throw error;
  }).finally(() => {
    job.finishedAt = new Date().toISOString();
    args.signal?.removeEventListener("abort", abort);
    this.commands.delete(requestId);
    (record?.session ?? localSession)?.outputBuffer?.notify();
    if (retained) pruneCommandJobs.call(this);
  });
  return job;

}

function pruneCommandJobs() {
  this.commandHistory ??= new Map();
  for (const [id, job] of this.commandHistory) if (job.finishedAt && (Date.now() - Date.parse(job.finishedAt) > 10 * 60_000 || this.commandHistory.size > 32)) this.commandHistory.delete(id);

}

function publicCommandJob(job, includeResult = true) {
  return { requestId: job.requestId, sessionId: job.target, targetName: job.targetName, status: job.status, startedAt: job.startedAt, finishedAt: job.finishedAt ?? null, ...(includeResult ? { result: job.result ?? null } : {}), failure: job.failure ?? "" };

}

// Independent non-interactive commands that never touch the visible terminal.
export const withCommands = (Base) => class CommandsLayer extends Base {
  async execute(owner, target, args) {
    await this.ready;
    return runAgentCommand(this, owner, target, args, (id, spec, live) => beginCommand.call(this, owner, id, spec, false, live).done);
  }

  agentCommandView(owner, requestId) {
    return agentCommandView(this, owner, requestId);
  }

  async startCommand(owner, target, args) {
    await this.ready;
    if (!owner?.id || this.disposed) throw sessionError("COMMAND_OWNER_REQUIRED", "An active Harness session is required");
    pruneCommandJobs.call(this);
    const digest = createHash("sha256").update(JSON.stringify([target, args.command, args.timeoutSeconds ?? 30, args.maxBytes ?? 65536, args.shell ?? null, args.parameters ?? null, args.workingDirectory ?? null])).digest("hex");
    const existing = this.commandHistory.get(args.requestId);
    if (existing) {
      if (existing.owner !== owner.id) throw sessionError("COMMAND_NOT_FOUND", "No command for this Harness session");
      if (existing.digest !== digest) throw sessionError("COMMAND_ID_CONFLICT", "This request id already belongs to a different command");
      return publicCommandJob.call(this, existing);
    }
    const job = beginCommand.call(this, owner, target, { ...args, signal: undefined }, true);
    job.digest = digest;
    // The route acknowledges the job. Closing/reloading its view does not own cancellation.
    void job.done.catch(() => {});
    return publicCommandJob.call(this, job);
  }

  commandJob(owner, requestId) {
    pruneCommandJobs.call(this);
    const job = this.commandHistory.get(requestId);
    if (!owner?.id || !job || job.owner !== owner.id) throw sessionError("COMMAND_NOT_FOUND", "No command for this Harness session; results expire after ten minutes or a DSH restart");
    return publicCommandJob.call(this, job);
  }

  commandJobsFor(owner, target) {
    pruneCommandJobs.call(this);
    return [...this.commandHistory.values()].filter(job => job.owner === owner?.id && (!target || job.target === target)).map(job => publicCommandJob.call(this, job, false));
  }

  cancelCommand(owner, requestId) {
    const job = this.commands.get(requestId);
    if (!job || job.owner !== owner?.id) throw sessionError("COMMAND_NOT_FOUND", "No running command for this Harness session");
    job.controller.abort();
    return { requestId, cancellationRequested: true };
  }

  async cancelCommandsFor(owner, target) {
    const jobs = [...this.commands.values()].filter(job => job.owner === owner?.id && job.target === target);
    for (const job of jobs) job.controller.abort();
    if (!jobs.length) return 0;
    let timer;
    try {
      await Promise.race([Promise.allSettled(jobs.map(job => job.done)), new Promise((_, reject) => {
        timer = setTimeout(() => reject(sessionError("COMMAND_CLOSE_PENDING", "An associated command has not finished cancelling. Remote process termination is unconfirmed")), 5000);
      })]);
    } finally { clearTimeout(timer); }
    return jobs.length;
  }
};
