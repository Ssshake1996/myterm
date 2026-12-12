import { createHash, randomUUID } from "node:crypto";
import { validateCommand } from "./commands.js";
import { sessionError } from "./common.js";
import { isLocalSessionId } from "./constants.js";
import { buildWindowsCommand, isWindowsEnvironment } from "./windows-shell.js";

const MAX_RECEIPTS = 32;
const RETENTION = 10 * 60_000;
const isPowerShell = shell => shell === "windows-powershell" || shell === "pwsh";
const fail = (code, message) => { throw sessionError(code, message); };

export function validateRemoteOptions(environment, shell, args) {
  if (args.outputFormat === "json" && !isPowerShell(shell)) {
    fail("COMMAND_FORMAT_INVALID", "JSON output requires windows-powershell or pwsh. Use text for CMD.");
  }
  if (shell !== "server-default" || args.parameters != null || args.workingDirectory != null) {
    if (shell === "server-default" || environment.platform === "posix" || !isWindowsEnvironment({ ...environment, shell })) {
      fail("WINDOWS_COMMAND_INVALID", "Windows script options require a Windows SSH connection and an explicit Windows shell");
    }
  }
}

function resolveSaved(state, value) {
  if (typeof value !== "string" || !value.trim()) fail("COMMAND_TARGET_INVALID", "Supply one exact saved SSH environment ID or name.");
  const matches = state.allEnvironments().filter(env => env.id === value || env.name === value);
  if (!matches.length) fail("REMOTE_ENV_NOT_FOUND", "No exact match. Check remote_environment_list. Nothing was dispatched.");
  if (matches.length > 1) fail("REMOTE_ENV_AMBIGUOUS", "Multiple matches. Use an unambiguous environment ID or session. Nothing was dispatched.");
  const environment = matches[0];
  if ((environment.transport ?? "ssh") !== "ssh" || environment.commandMode === "mml") {
    fail("COMMAND_PROTOCOL_UNSUPPORTED", "Only ordinary SSH supports independent commands. Use remote_terminal_send/read for MML, Telnet or serial.");
  }
  return environment;
}

// An open tab keeps its original endpoint. Never silently send an environment-based
// request to a stale connection after an edit, including an edit while connecting.
const endpoint = env => JSON.stringify([env.id, env.name, env.host, env.port ?? 22, env.username,
  env.transport ?? "ssh", env.platform, env.shell, env.commandMode, env.encoding, env.hostKeySha256,
  env.privateKeyPath, env.passphraseRef, env.passwordRef]);
export function checkSavedTarget(state, record, saved) {
  const current = state.findEnvironment(saved.id);
  if (!current || record.adopted || record.direct || endpoint(current) !== endpoint(saved) ||
      endpoint(record.environment) !== endpoint(saved) || state.sessions.get(record.sessionId) !== record ||
      record.session.closing || record.session.status().kind === "exited") {
    fail("COMMAND_TARGET_CHANGED", "The saved environment or connection changed. Check the target and reconnect. Nothing was dispatched.");
  }
}

function prune(state) {
  const runs = state.agentCommandRuns ??= new Map();
  const now = Date.now();
  for (const [key, run] of runs) {
    if (run.finished && (now - run.finished > RETENTION || runs.size > MAX_RECEIPTS)) runs.delete(key);
  }
  return runs;
}

const keyOf = (owner, requestId) => JSON.stringify([owner.id, requestId]);
export function wakeView(state, owner) {
  // Wake the existing long poll, without adding bytes or moving the PTY cursor.
  for (const session of state.localSessions?.values() ?? []) session.outputBuffer?.notify();
  for (const record of state.sessions.values()) {
    if (record.ownerId === owner.id) record.session.outputBuffer?.notify();
  }
}
const metadata = ({ requestId, sessionId, name, shell, status, startedAt, exitCode, durationMs }) =>
  ({ requestId, sessionId, name, shell, status, startedAt, exitCode, durationMs });

// The normal state poll only carries metadata. Output is private to the conversation
// and fetched on demand, never injected into the PTY, its logs, or a tool prompt.
export function agentCommandView(state, owner, requestId) {
  const runs = prune(state);
  if (!owner?.id) fail("COMMAND_OWNER_REQUIRED", "Select a conversation");
  if (requestId === undefined) return [...runs.values()].filter(run => run.owner === owner.id).map(metadata);
  const run = runs.get(keyOf(owner, requestId));
  if (!run) fail("COMMAND_NOT_FOUND", "Agent command preview expired or unavailable");
  return { ...metadata(run), command: run.command, stdout: run.stdout, stderr: run.stderr,
    failure: run.failure, truncated: run.truncated };
}

async function dispatch(state, owner, target, args, begin, live) {
  let reused;
  if (args.environment !== undefined) {
    const saved = resolveSaved(state, args.environment);
    const preferred = saved.shell ?? "server-default";
    const shell = args.shell ?? (saved.platform === "windows" && preferred === "server-default" ? "windows-powershell" : preferred);
    validateRemoteOptions(saved, shell, args);
    if (shell !== "server-default") buildWindowsCommand({ ...args, shell }); // validate payload before connecting
    live.name = saved.name;
    live.shell = shell;
    live.saved = saved;
    const opened = await state.enter(owner, saved.id);
    if (opened.choices) fail("REMOTE_SESSION_REQUIRED", "Multiple tabs for this environment. Supply one exact session ID from remote_environment_list. Nothing was dispatched.");
    target = opened.sessionId;
    reused = opened.reused;
    args = { ...args, shell };
  }
  if (args.signal?.aborted || state.disposed) fail("COMMAND_CANCELLED", "Cancelled before dispatch.");
  const record = state.getSession(owner, target);
  if (live.saved) checkSavedTarget(state, record, live.saved);
  live.sessionId = record.sessionId;
  live.name = record.environment.name;
  live.shell = args.shell ?? record.environment.shell ?? "server-default";
  const result = await begin(record.sessionId, args, live);
  if (reused !== undefined) Object.assign(result, { environmentId: record.environment.id, reused });
  if (args.outputFormat === "json") {
    result.outputFormat = "json";
    if (result.stdoutTruncated) result.jsonError = "truncated";
    else if (result.status === "completed") {
      try {
        const rows = JSON.parse(result.stdout.trim());
        if (!Array.isArray(rows)) throw Error("Expected PowerShell object stream");
        result.data = rows;
      } catch { result.jsonError = "invalid_json"; }
    }
  }
  return result;
}

export function runAgentCommand(state, owner, target, args, begin) {
  if (!owner?.id || state.disposed) fail("COMMAND_OWNER_REQUIRED", "An active Harness session is required");
  if ((target !== undefined) === (args.environment !== undefined) ||
      (target !== undefined && (typeof target !== "string" || !target.trim()))) {
    fail("COMMAND_TARGET_INVALID", "Supply exactly one of environment (saved SSH name/ID) or session (existing terminal ID).");
  }
  if (args.outputFormat !== undefined && !["text", "json"].includes(args.outputFormat)) fail("COMMAND_FORMAT_INVALID", "Select text or json");
  if (isLocalSessionId(target)) {
    if (args.outputFormat === "json") fail("COMMAND_FORMAT_INVALID", "JSON mode requires remote PowerShell");
    return begin(target, args);
  }
  validateCommand(args.command, (args.timeoutSeconds ?? 30) * 1000, args.maxBytes ?? 65536);
  const requestId = args.requestId === undefined ? randomUUID() : args.requestId;
  if (typeof requestId !== "string" || !requestId.trim() || requestId.length > 100) fail("COMMAND_ID_INVALID", "Invalid command request id");
  const runs = prune(state), key = keyOf(owner, requestId);
  const digest = createHash("sha256").update(JSON.stringify([target, args.environment, args.command, args.shell, args.workingDirectory,
    args.parameters, args.outputFormat ?? "text", args.timeoutSeconds ?? 30, args.maxBytes ?? 65536])).digest("hex");
  const existing = runs.get(key);
  if (existing) {
    if (existing.digest !== digest) fail("COMMAND_ID_CONFLICT", "Request ID already used for a different command or target");
    return existing.promise.then(result => ({ ...result, replayed: true }));
  }
  if (args.signal?.aborted) fail("COMMAND_CANCELLED", "Cancelled before dispatch.");
  if ([...runs.values()].filter(run => !run.finished).length >= 8) fail("COMMAND_BUSY", "Too many active commands");
  const live = { owner: owner.id, requestId, digest, startedAt: Date.now(), status: "connecting",
    command: args.command, stdout: "", stderr: "" };
  // Reserve before the first network operation, including the terminal open.
  runs.set(key, live);
  wakeView(state, owner);
  live.promise = dispatch(state, owner, target, { ...args, requestId }, begin, live).then(result => {
    Object.assign(live, { status: result.status, exitCode: result.exitCode, stdout: result.stdout.slice(-16384),
      stderr: result.stderr.slice(-16384), truncated: result.stdoutTruncated || result.stderrTruncated ||
        result.stdout.length > 16384 || result.stderr.length > 16384 });
    return result;
  }, error => {
    const uncertain = live.status === "running";
    live.status = uncertain ? "unknown" : "failed";
    live.failure = error.code ?? "COMMAND_FAILED";
    if (uncertain) throw sessionError("COMMAND_OUTCOME_UNKNOWN", "Connection interrupted. Verify remote state before retrying. Nothing was replayed.", error);
    throw error;
  }).finally(() => {
    delete live.saved;
    live.finished = Date.now();
    live.durationMs = live.finished - live.startedAt;
    prune(state);
    wakeView(state, owner);
  });
  prune(state);
  return live.promise;
}
