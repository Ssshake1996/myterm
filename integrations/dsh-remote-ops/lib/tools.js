import { registerRuntimeTool } from "./hot-reload.js";
import { normalizeGroupName, ownerId, sessionError, summarizeError, toLosslessJson, validateEnvironment } from "./common.js";
import { MAX_SESSIONS_PER_ENVIRONMENT } from "./constants.js";
import { MAX_SCRIPT_STEPS, runScript } from "./terminal-script.js";
import { toolParameters } from "./tool-schema.js";
import { listSerialPorts } from "./serial-connection.js";
import { publicEnvironment, validateNewPassword } from "./environment-password.js";
import { MML_SCHEMA } from './mml-schema.js';

const output = { schema: { type: "object", additionalProperties: true }, render: (_args, value) => [{ type: "text", text: JSON.stringify(value) }] };
const stringParam = (description, required = false) => ({ type: "string", description, ...(required ? { required: true } : {}) });
const numberParam = (description) => ({ type: "number", description });
const boolParam = (description) => ({ type: "boolean", description });
const SSH_ENVIRONMENT_PARAMETERS = {
  commandMode: { type: 'string', enum: ['cli', 'mml'], description: 'Default cli. mml uses the existing SSH/Telnet device terminal, preserves complete command text and parses response boundaries; see remote-ops-mml skill' },
  transport: { type: "string", enum: ["ssh", "telnet", "serial"], description: "Terminal protocol. SSH (default) and Telnet require host. Serial requires serial.path; list ports with remote_serial_ports. Telnet and Serial support visible terminal I/O only" },
  platform: { type: "string", enum: ["auto", "windows", "posix"], description: "Target platform intent; auto preserves server-default behavior, not local DSH OS" },
  shell: { type: "string", enum: ["server-default", "cmd", "windows-powershell", "pwsh"], description: "Shell for new SSH connections. Explicit Windows shells use UTF-8 for this process only" },
  readyTimeoutMs: { type: "number", description: "Connection timeout and, for Telnet, a separate login-prompt timeout, integer 1000-120000 milliseconds each; default 15000" },
  hostKeySha256: stringParam("Optional independently verified OpenSSH SHA256 fingerprint. Without a pin, first use is remembered and subsequent key changes are rejected"),
  encoding: { type: "string", enum: ["utf-8", "gb18030", "big5", "windows-1252", "iso-8859-1"], description: "Input/output encoding for server-default shell; explicit Windows shells use UTF-8" },
};
const SERIAL_SCHEMA = {
  type: "object", additionalProperties: false,
  description: "Serial console. Set path on create. Updates keep omitted serial fields. Defaults to 9600 baud, 8N1, no flow control, CR.",
  properties: {
    path: stringParam("Device path accessible to the plugin, e.g. COM3, /dev/ttyUSB0 or /dev/cu.usbserial-001"),
    baudRate: numberParam("Device baud rate, integer 1–4000000"),
    dataBits: {type:"number",enum:[5,6,7,8]}, stopBits: {type:"number",enum:[1,2]},
    parity: {type:"string",enum:["none","even","odd"]}, flowControl: {type:"string",enum:["none","rtscts","xonxoff"]},
    lineEnding: {type:"string",enum:["cr","lf","crlf"]},
  },
};
const TELNET_SCHEMA = {
  type: "object", additionalProperties: false, description: "Telnet login settings. Omission uses manual login; {} resets this section. Passwords come from passwordRef, never from this object",
  properties: {
    loginMode: { type: "string", enum: ["manual", "none", "password", "username-password"], description: "manual: user/Agent responds in terminal; none: wait for prompt; password or username-password: send saved credentials once" },
    lineEnding: { type: "string", enum: ["crlf", "cr", "lf"], description: "Enter sequence, default crlf" },
    usernamePrompt: stringParam("Optional login/username prompt regex, 1-256 characters"),
    passwordPrompt: stringParam("Optional password prompt regex, 1-256 characters"),
    shellPrompt: stringParam("Optional ready prompt regex, 1-256 characters. Default accepts a line ending in >, # or $. A match is not command success"),
  },
};
const CLI_ASSIST_PARAMETERS = {
  autoQuitMore: boolParam("Send q when a --More-- pager appears and read the remaining output; default false"),
  autoSigint: boolParam("Send SIGINT when output shows a parameter-error hint (^ arrow plus [param=?] suggestions) so residual characters do not pollute the next command; default true"),
};
const OUTPUT_PARAMETERS = {
  stripAnsi: boolParam("Remove ANSI/VT control sequences from the returned text. Offsets and cursors still count the raw stream. Default false, or the environment cliProfile"),
  headTailChars: numberParam("When the returned text is much longer than twice this value (200-100000), return only the first and last N characters with a marker and the omitted raw offset range, which remote_terminal_read can fetch. 0 disables. Default off, or the environment cliProfile"),
};
const CLI_PROFILE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  description: "Per-environment defaults for remote_terminal_send/read/script. Call arguments override them",
  properties: {
    autoQuitMore: boolParam("Default autoQuitMore"),
    autoSigint: boolParam("Default autoSigint (built-in default true)"),
    stripAnsi: boolParam("Default stripAnsi"),
    headTailChars: numberParam("Default headTailChars, 200-100000"),
  },
};
const TERMINAL_SIZE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  description: "Terminal size for a new SSH PTY or Telnet NAWS negotiation",
  properties: { rows: numberParam("10-200; default 40"), cols: numberParam("40-500; default 160") },
};
const SCRIPT_STEP_SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    text: { type: "string", required: true, description: "Exact text to type for this step" },
    submit: boolParam("Append Enter; default true. Use false for single keys such as q"),
    quietMs: numberParam("Silence that ends this step, 0-10000 ms; default from the script"),
    timeoutSeconds: numberParam("Wait limit for this step, 1-300"),
    expect: stringParam("Regular expression that must match the end of this step's output (ANSI stripped, trailing whitespace ignored, last 2 KB). Otherwise the script stops with expect_mismatch"),
    failOn: stringParam("Regular expression searched in this step's whole output (ANSI stripped). A match stops the script with fail_pattern"),
    answers: {
      type: "array",
      description: "Prompts this step may answer: when the output ends with pattern, type text (Enter appended unless submit is false), at most times per answer. Answers are tried in order",
      items: {
        type: "object",
        additionalProperties: false,
        properties: {
          pattern: stringParam("Regular expression matched against the end of the output", true),
          text: stringParam("Text to type", true),
          submit: boolParam("Append Enter; default true"),
          times: numberParam("Maximum answers for this pattern, 1-5; default 1"),
        },
      },
    },
  },
};
const pick = (args, keys) => Object.fromEntries(keys.filter((key) => args[key] !== undefined).map((key) => [key, args[key]]));
// Only declared options reach the send flow: undeclared model arguments (for example actor) must never act as internal switches.
const SEND_OPTION_KEYS = ["autoQuitMore", "autoSigint", "stripAnsi", "headTailChars", "quietMs", "maxChars", "timeoutSeconds"];
const pickSendOptions = (args) => pick(args, SEND_OPTION_KEYS);
// v0.2.24-v0.2.25 had autoConfirm/confirmPattern. They are gone; a caller that still passes them is told instead of silently ignored.
const REMOVED_OPTIONS = ["autoConfirm", "confirmPattern"];
const REMOVED_OPTION_NOTICE = "autoConfirm/confirmPattern no longer exist: the plugin never answers (y/n) prompts by itself. Read the prompt in the output and answer it with remote_terminal_send, or script a user-approved sequence with remote_terminal_script answers.";
const withNotices = (args, result) => REMOVED_OPTIONS.some((key) => args[key] !== undefined) ? { ...result, notices: [REMOVED_OPTION_NOTICE] } : result;

// A host may reject unsupported optional schemas at registration; report that rejection without dropping the plugin.
function registerOptionalTool(ctx, state, definition) {
  try { registerTool(ctx, state, definition); } catch (error) { state.toolWarnings.push({ tool: definition.name, error: summarizeError(error) }); }
}

function registerWithFallback(ctx, state, build) {
  try { registerTool(ctx, state, build(true)); } catch (error) {
    const definition = build(false);
    state.toolWarnings.push({ tool: definition.name, error: summarizeError(error), fallback: "registered without the nested cliProfile/terminal parameters" });
    registerTool(ctx, state, definition);
  }
}

function registerTool(ctx, state, { strictParameters = false, ...definition }) {
  const parameters = toolParameters(definition.parameters);
  if (strictParameters) parameters.additionalProperties = false;
  registerRuntimeTool(ctx, state, { ...definition, parameters, execute: async (...args) => toLosslessJson(await definition.execute(...args)), output });
}

export function registerTools(ctx, state) {
  const stopMml = ({ agent }) => {
    for (const record of state.sessions.values()) if (record.ownerId === agent.id) record.session.mml?.stopAgent();
  };
  ctx.on?.('agent/turn-stopping', stopMml);
  ctx.on?.('agent/disposed', stopMml);
  ctx.systemPrompt.section({
    name: "dsh-remote-ops",
    order: 410,
    text: "Remote operations are provided by dsh-remote-ops. For commandMode=mml load remote-ops-mml, use a complete command with remote_terminal_send and inspect mml.success. mmlCommandId on read retrieves this command and late results. For a saved Windows SSH target, load remote-ops-windows. For a noninteractive command call remote_command_execute with environment (exact saved SSH name/ID, no pre-open) OR session (existing SSH/local terminal ID). Supply exactly one. Use outputFormat=json for remote PowerShell objects. Check exitCode, status, truncation and jsonError. The independent command does not inherit terminal cwd or variables. Do not retry after uncertain dispatch. Use remote_environment_list to identify the exact terminal; reuse its sessionId. For local shells use remote_local_shells then remote_local_open; reuse=true is the default. Reuse the returned sessionId for send/read/input/script/execute/logs. local-cmd identifies the pinned default terminal and does not imply CMD; inspect its shell. CMD syntax differs from PowerShell and WSL. These are visible Remote Ops terminals, separate from the Harness shell. See the bundled remote-ops-environments skill. For SSH/Telnet open only when no suitable session exists. Send one complete command preserving spaces; raw input is for interactive keys/passwords. Send returns bounded new output, streamId and nextOffset. Continue with remote_terminal_read(session, cursor=nextOffset, streamId, waitMs=20000); drain hasMore before waiting. No new text, inferred_idle, timeout, and a running shell never prove a command completed or succeeded: completion=unknown. Observe actual results before dependent commands; never resend solely because of echo or silence. reset/truncated means history was replaced or dropped; do not assume missing output. Output is a raw terminal stream, not a rendered screen. The plugin never answers (y/n) confirmations by itself: read the prompt in the output and answer it yourself with remote_terminal_send, and only confirm a destructive operation the user has approved. Pass autoQuitMore to have a --More-- pager closed with q, and review autoActions in the result. An environment may carry a cliProfile with defaults for these options (shown by remote_environment_list); explicit call arguments override it. Use stripAnsi to drop control sequences and headTailChars to bound very long output: offsets always count the raw stream, and an omitted range reported in omitted can be read back with remote_terminal_read. For a known sequence of prompts that the user has approved, one remote_terminal_script call with answers/expect/failOn saves round trips; it stops at the first failure and the remaining steps are not run. If an SSH connection drops (a send result carries reconnect, or remote_environment_list shows disconnects) nothing is replayed: open a new connection and re-run only the commands you still need. Use remote_terminal_resize on an SSH session when wide output wraps. A parameter-error hint with a ^ arrow triggers an automatic SIGINT (autoActions has type sigint and the output ends with [auto-sigint: command line cleared]); resend the corrected command. For multiple SSH/Telnet targets name them explicitly and operate sequentially. For Telnet use remote_terminal_send/read/input/script, never remote_command_execute or SFTP. Inspect login.state: TCP running alone does not confirm login. Wait/read while automatic login is pending; manual login uses raw input, not a command send. Credentials come from saved passwordRef. For serial use remote_serial_ports, save transport=serial and serial.path, open once, then use remote_terminal_read/input/send/script. Other sessions cannot share the physical port. Close to release. See remote-ops-environments for transport settings. MCP provides knowledge, not execution evidence. Never invent credentials or connection success.",
  });

  const owner = (exec) => exec.agent;
  registerTool(ctx, state, {
    name: "remote_command_execute",
    description: "Run one noninteractive command. Supply exactly one target: environment (saved SSH name/ID, auto-open or reuse its tab) OR session (existing terminal ID). Windows SSH supports cmd/windows-powershell/pwsh, workingDirectory and PowerShell parameters. Separate from the PTY; no inherited cwd or variables. Returns sessionId, status, exitCode, stdout/stderr and duration. For interactive programs use remote_terminal_send/read. Never repeat on unknown, cancellation or timeout without checking remote state.",
    parameters: {
      environment: stringParam("Exact saved SSH environment name or ID. Omit session. Windows with server-default uses Windows PowerShell 5.1 for this call unless shell is specified. No prior terminal_open needed."),
      session: stringParam("Exact existing SSH session id or an exact local terminal sessionId. Omit environment. For Telnet use remote_terminal_send/read/script"),
      requestId: stringParam("Unique SSH operation ID (1-100 characters). Reuse only to retrieve an identical request in this conversation within the in-memory retention window."),
      outputFormat: { type: "string", enum: ["text", "json"], description: "Default text. json serializes remote PowerShell objects into data[]; project simple fields and omit ConvertTo-Json. Check jsonError and stdoutTruncated." },
      command: stringParam("Complete shell command preserving spaces", true),
      shell: SSH_ENVIRONMENT_PARAMETERS.shell,
      workingDirectory: stringParam("Literal Windows directory for this independent command; does not change the terminal cwd"),
      parameters: { type: "object", properties: {}, additionalProperties: true, description: "Named PowerShell script parameters: scalar string/number/boolean/null or arrays of these. Use command with param($name). Pass an object, never a JSON string" },
      timeoutSeconds: numberParam("1-300 seconds; default 30"),
      maxBytes: numberParam("Per-stream output limit, 1024-262144 bytes; default 65536"),
    },
    execute: async (args, exec) => state.execute(owner(exec), args.session, { ...args, signal: exec.signal }),
  });
  registerTool(ctx, state, {
    name: "remote_environment_list",
    description: "List saved SSH, TELNET and SERIAL terminal environments and active sessions in the current conversation.",
    parameters: {},
    execute: async (_args, exec) => {
      await state.ready;
      return state.snapshot(owner(exec));
    },
  });
  // The nested profile/size parameters are the only object-typed parameters on a core tool. If a host rejects them,
  // keep the tool available without them instead of failing the whole plugin.
  registerWithFallback(ctx, state, (withNested) => ({
    name: "remote_environment_create",
    description: "Create one saved SSH/Telnet/Serial terminal environment. Serial uses transport=serial and serial.path; omit network and credential fields. Accept a password explicitly supplied by the user in the conversation: the plugin stores it in DSH credentials and saves only a reference. GUI entry is optional. Pass either password or an existing passwordRef, not both. The plugin generates the internal id; name defaults to host. Saving does not connect.",
    parameters: {
      name: stringParam("Display name; defaults to the remote host"),
      host: stringParam("Remote host required for SSH/Telnet; omit for serial", !withNested),
      username: stringParam("Required for SSH and Telnet username-password login; optional for other Telnet login modes"),
      group: stringParam("Environment group"),
      port: numberParam("Port; defaults to 22 for SSH or 23 for Telnet"),
      privateKeyPath: stringParam("SSH private key file on the DSH host. For an encrypted key also supply passphrase"),
      passphrase: { oneOf: [stringParam("Optional SSH private key decryption passphrase for privateKeyPath. Preserve the exact value. Separate from the remote login password"), { type: "null" }] },
      passwordRef: stringParam("Harness credential reference"),
      password: { oneOf: [stringParam("User-supplied login password, 1-8192 characters, preserved exactly. Stored in DSH credentials, never in environment JSON or tool results. Omit/null keeps the credential"), { type: "null" }] },
      ...SSH_ENVIRONMENT_PARAMETERS,
      ...(!withNested ? {transport:{...SSH_ENVIRONMENT_PARAMETERS.transport,enum:["ssh","telnet"]}} : {}),
      ...(withNested ? { cliProfile: CLI_PROFILE_SCHEMA, terminal: TERMINAL_SIZE_SCHEMA, telnet: TELNET_SCHEMA, serial: SERIAL_SCHEMA, mml: MML_SCHEMA } : {}),
    },
    execute: async (args, exec) => {
      await state.ready;
      const { password, passphrase, ...fields } = args;
      validateNewPassword(password, fields.passwordRef);
      const value = state.normalizeEnvironment({ ...fields, group: normalizeGroupName(fields.group) });
      const validation = validateEnvironment(value);
      if (!validation.ok) throw sessionError("REMOTE_ENV_INVALID", validation.errors.join(", "));
      const saved = await state.saveEnvironmentWithPassword(value, password, {passphrase});
      state.event(owner(exec), "environment.create", { environment: value.name });
      return { saved: true, environment: publicEnvironment(saved) };
    },
  }));
  registerWithFallback(ctx, state, (withNested) => ({
    name: "remote_environment_update",
    description: "Update one saved SSH/Telnet/Serial environment by exact id (preferred) or name. Accept a user-supplied password directly; GUI entry is optional. A new password gets a separate DSH credential reference for this environment. Omit/null password keeps the saved credential; never send it together with passwordRef or copy the list's configured marker. Empty passwordRef/privateKeyPath clears that setting. Other supplied non-null fields change; id stays fixed. cliProfile/terminal/telnet/mml objects replace their section; {} resets it. Existing connections stay open; new connections use saved settings. Saving does not test connectivity.",
    strictParameters: true,
    parameters: {
      environment: stringParam("Existing environment id (preferred) or exact name", true),
      ...Object.fromEntries(Object.entries({
        name: stringParam("New non-empty display name"),
        host: stringParam("New non-empty remote host"),
        username: stringParam("Username; required for SSH and Telnet username-password login, may be empty for other Telnet login modes"),
        group: stringParam("New non-empty environment group; created if absent"),
        port: numberParam("Port, integer 1-65535; SSH defaults to 22 and Telnet to 23"),
        privateKeyPath: stringParam("Private key path on the DSH host; empty string clears it"),
        passphrase: stringParam("SSH key decryption passphrase. Omit, null or empty keeps the saved value. Preserve whitespace"),
        clearPassphrase: { type:"boolean", description:"Set true to remove the saved private key passphrase while keeping the key path and account password" },
        passwordRef: stringParam("Existing Harness credential reference; empty string clears it. Never pass a password or the display marker configured"),
        password: stringParam("New user-supplied login password, 1-8192 characters, preserved exactly. Omit/null keeps the saved password; empty string is rejected"),
        ...SSH_ENVIRONMENT_PARAMETERS,
        ...(withNested ? { cliProfile: CLI_PROFILE_SCHEMA, terminal: TERMINAL_SIZE_SCHEMA, telnet: TELNET_SCHEMA, serial: SERIAL_SCHEMA, mml: MML_SCHEMA } : {}),
      }).map(([key, schema]) => [key, { description: "Omitted or null keeps the saved value. " + (schema.description ?? ""), oneOf: [schema, { type: "null" }] }])),
    },
    execute: async ({ environment, ...changes }, exec) => {
      const saved = await state.updateEnvironment(environment, changes);
      state.event(owner(exec), "environment.update", { environment: saved.name });
      return { saved: true, environment: publicEnvironment(saved), connectionEffect: "new-connections-only" };
    },
  }));
  registerTool(ctx, state, {
    name: "remote_serial_ports", description: "List the serial ports reported by the DSH host without opening a port. Use a returned path or a known serial device path in remote_environment_create.", parameters: {}, execute: () => listSerialPorts(),
  });
  registerTool(ctx, state, {
    name: "remote_environment_test",
    description: "Test one saved terminal environment. Serial opens and releases the port. SSH in MML mode tests authentication and the interactive PTY only. SSH in CLI mode also probes the OS, shell and SFTP. Telnet tests TCP and the configured login prompts. Manual login stays unconfirmed. Results report the stages attempted and their outcomes. For SSH, compare a first-use host fingerprint with the administrator before sending sensitive commands.",
    parameters: { environment: stringParam("Exact saved environment id or name", true) },
    execute: async (args, exec) => state.testEnvironment(args.environment, { signal: exec.signal }),
  });
  registerTool(ctx, state, {
    name: "remote_environment_group_create",
    description: "Create an empty saved terminal environment group.",
    parameters: { group: stringParam("Environment group", true) },
    execute: async (args) => state.createGroup(args.group),
  });
  registerTool(ctx, state, {
    name: "remote_environment_group_rename",
    description: "Rename a saved terminal environment group.",
    parameters: {
      group: stringParam("Existing group", true),
      name: stringParam("New group name", true),
    },
    execute: async (args) => state.renameGroup(args.group, args.name),
  });
  registerTool(ctx, state, {
    name: "remote_environment_group_delete",
    description: "Delete an empty saved terminal environment group.",
    parameters: { group: stringParam("Environment group", true) },
    execute: async (args) => state.deleteGroup(args.group),
  });
  registerTool(ctx, state, {
    name: "remote_environment_delete",
    description: "Delete a saved terminal environment and close its owner sessions.",
    parameters: { environment: stringParam("Environment id or name", true) },
    execute: async (args, exec) => state.deleteEnvironment(owner(exec), args.environment),
  });
  registerTool(ctx, state, {
    name: "remote_terminal_open",
    description: `Open a visible SSH/TELNET/SERIAL terminal. A serial device allows one open connection across conversations. Each network environment allows at most ${MAX_SESSIONS_PER_ENVIRONMENT} owner-scoped connections; use the returned sessionId for subsequent operations. Telnet returns login.state; read until ready before sending commands, or complete manual login with remote_terminal_input.`,
    parameters: { environment: stringParam("Environment id or name", true) },
    execute: async (_args, exec) => {
      const record = await state.open(owner(exec), _args.environment);
      const mml = record.session.mml?.snapshot();
      return { sessionId: record.sessionId, environment: record.environment.name, status: record.session.status(), transport: record.environment.transport ?? "ssh", ...(mml ? { commandMode: 'mml', mml } : {}), ...(record.session.login ? { login: { ...record.session.login } } : {}), shell: record.environment.shell ?? "server-default", platform: record.environment.platform ?? "auto", identity: record.session.identity ?? null, viewport: record.session.output.slice(-64 * 1024) };
    },
  });
  registerTool(ctx, state, {
    name: "remote_local_shells",
    description: "List local CMD, Windows PowerShell, PowerShell 7 and installed WSL distributions on the DSH host, saved startup preferences and shared local sessions. Does not open a terminal. Refresh after installing a shell.",
    parameters: { refresh: { type: "boolean", description: "Refresh executable and WSL distribution detection" } },
    execute: args => state.localShellCatalog(args.refresh === true),
  });
  registerTool(ctx, state, {
    name: "remote_local_open",
    description: "Open or reuse a visible local terminal on the DSH host. Reuses a running session with the same launch options by default; set reuse=false when an independent session is needed. Use the returned sessionId with remote_terminal_send/read/input/script and log tools. Startup creates only one default local terminal. WSL distribution names must come from remote_local_shells.",
    parameters: {
      shell: { type: "string", enum: ["cmd", "powershell", "pwsh", "wsl", "sh"], description: "powershell is Windows PowerShell 5.1, pwsh is PowerShell 7, sh is the POSIX host shell. Omit for the configured default" },
      distribution: stringParam("Installed WSL distribution name from remote_local_shells"),
      user: stringParam("Optional WSL user; omit for the distribution default"),
      cwd: stringParam("Starting directory on the DSH host; WSL accepts an absolute Linux path or ~"),
      reuse: { type: "boolean", description: "Defaults to true. False opens an independent process" },
    },
    execute: args => state.openLocalTerminal(args),
  });
  registerTool(ctx, state, {
    name: "remote_terminal_send",
    description: "Send exact text to a visible SSH/Telnet/Serial session or an exact local terminal sessionId and wait for new output. Returns bounded delta and a resumable cursor, not old history. Silence/timeout is NOT proof of completion. Continue reading, never resend to poll. For MML inspect mml.id, status, completion, code and success. Only success=true proves the configured success code and end marker. Read late results with mmlCommandId. For other custom device CLIs: autoQuitMore sends q at --More-- pagers, and a parameter-error hint with a ^ arrow triggers an automatic SIGINT that clears the polluted command line (disable with autoSigint=false); applied steps are listed in autoActions. (y/n) confirmation prompts are never answered automatically: read the prompt and answer it yourself.",
    parameters: {
      session: stringParam("Existing SSH/Telnet/Serial session id or an exact local terminal sessionId"),
      environment: stringParam("Environment id or name only when opening a new connection"),
      text: stringParam("Input text; preserve every separator", true),
      submit: boolParam("Append Enter; defaults true"),
      quietMs: numberParam("Silence before yielding, not command completion; default 700 ms"),
      timeoutSeconds: numberParam("Wait limit in seconds; does not kill the command"),
      maxChars: numberParam("Output page size; default 16384, maximum 262144"),
      includeViewport: boolParam("Include recent history in addition to delta; default false"),
      ...CLI_ASSIST_PARAMETERS,
      ...OUTPUT_PARAMETERS,
    },
    execute: async (args, exec) => withNotices(args, await state.send(owner(exec), args.session, { ...pick(args, ["environment", "text", "submit", "includeViewport"]), ...pickSendOptions(args), signal: exec.signal })),
  });
  registerTool(ctx, state, {
    name: "remote_terminal_input",
    description: "Write raw terminal input immediately without waiting. Use for Tab completion, arrow keys, password prompts, interactive programs, or control characters.",
    parameters: {
      session: stringParam("Session id or environment id", true),
      text: stringParam("Raw UTF-8 terminal input", true),
    },
    execute: async (args, exec) => state.input(owner(exec), args.session, args.text),
  });
  registerTool(ctx, state, {
    name: "remote_terminal_read",
    description: "Read the same terminal stream shown in Remote Ops, including all local terminal sessionIds. Omit cursor for recent history; then pass nextOffset as cursor and streamId to read only new output. waitMs long-polls without typing. hasMore requires another read; reset/truncated signals missing history. Pass mmlCommandId from the send to read only that response and its current metadata. No output does not mean command completion. offset/count explicitly selects backward line history instead.",
    parameters: {
      session: stringParam("SSH/Telnet/Serial session id or an exact local terminal sessionId", true),
      cursor: numberParam("Absolute nextOffset from the previous send/read"),
      mmlCommandId: stringParam("Optional id from a MML send receipt. Scope reads and late results to this exact command on the same session and stream"),
      streamId: stringParam("Output stream identity from the previous send/read"),
      waitMs: numberParam("Wait for new output, 0-25000 milliseconds"),
      maxChars: numberParam("Output page size; default 16384"),
      offset: numberParam("Newest-relative line offset for explicit history browsing"),
      count: numberParam("History line count"),
      ...OUTPUT_PARAMETERS,
    },
    execute: async (args, exec) => state.readTerminal(owner(exec), args.session, { ...pick(args, ["cursor", "streamId", "mmlCommandId", "waitMs", "maxChars", "offset", "count", "stripAnsi", "headTailChars"]), signal: exec.signal }),
  });
  registerTool(ctx, state, {
    name: "remote_terminal_logs",
    description: "List retained terminal logs for this conversation plus the shared local terminal, including recently closed terminals. Returns logId, streamId, raw offset range and retention/truncation metadata. Logs are bounded process memory and do not survive a DSH restart. Use the bundled remote-ops-terminal-logs skill for reading or export.",
    parameters: {},
    execute: async (_args, exec) => state.listTerminalLogs(owner(exec)),
  });
  registerTool(ctx, state, {
    name: "remote_terminal_log_read",
    description: "Read a page of retained terminal output without typing or executing anything. Omit cursor to start at the earliest retained output; continue with nextOffset and streamId while hasMore. Text is cleaned, but cursor counts raw UTF-16 stream positions. Read gap/truncated metadata. Never reconstruct missing history by re-running commands.",
    parameters: { logId: stringParam("Exact logId from remote_terminal_logs", true), cursor: numberParam("Raw nextOffset; starts at earliest retained output when omitted"), streamId: stringParam("Stream identity returned by list/read"), maxChars: numberParam("Raw page size 2-65536; default 16384") },
    execute: async (args, exec) => state.readTerminalLog(owner(exec), args),
  });
  registerTool(ctx, state, {
    name: "remote_terminal_log_export",
    description: "Package retained logs through the plugin, without copying screen text or running archive commands in a terminal. Pass logIds as an array, or all=true for this conversation's logs plus shared local history. txt requires one log; zip includes one TXT per log and manifest.json. Returns an absolute downloadUrl when a trusted DSH browser origin is available, otherwise null (use the terminal export menu); downloadPath is for same-host API clients. At most 32 logs / 32 MiB raw output. The download expires after one hour, earlier cache eviction or host restart. Return the real downloadUrl and SHA256; disclose truncation/evicted logs.",
    parameters: { logIds: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 32, uniqueItems: true, description: "Exact IDs from remote_terminal_logs; omit when all=true" }, all: boolParam("Explicitly export all currently available logs in this conversation"), format: { type: "string", enum: ["txt", "zip"], description: "Default txt for one log, zip for multiple logs" } },
    execute: async (args, exec) => state.exportTerminalLogs(owner(exec), args),
  });
  registerTool(ctx, state, {
    name: "remote_terminal_signal",
    description: "Interrupt the foreground process in a visible SSH/Telnet/Serial terminal or an exact local terminal sessionId.",
    parameters: {
      session: stringParam("SSH/Telnet/Serial session id or an exact local terminal sessionId", true),
      signal: stringParam("Signal such as SIGINT or SIGTERM; Telnet supports SIGINT/INT only", true),
    },
    execute: async (args, exec) => state.signal(owner(exec), args.session, args.signal),
  });
  registerTool(ctx, state, {
    name: "remote_terminal_resize",
    description: "Change an SSH PTY or negotiate Telnet window size (rows 10-200, cols 40-500) so wide tables stop wrapping. SSH applies to the PTY; Telnet sends NAWS only when accepted by the server; output already printed is not reflowed. Local terminals have a fixed size and cannot be resized.",
    parameters: {
      session: stringParam("Exact SSH/Telnet session id", true),
      rows: numberParam("Rows, 10-200"),
      cols: numberParam("Columns, 40-500"),
    },
    execute: async (args, exec) => state.resize(owner(exec), args.session, args.rows, args.cols),
  });
  registerTool(ctx, state, {
    name: "remote_terminal_close",
    description: "Close one exact remote session owned by the current conversation or an additional shared local-shell-* terminal, cancelling associated waits and independent commands. The default local-cmd terminal stays pinned. Saved environments and recorded logs remain available. Channel shutdown does not confirm that a remote process terminated.",
    parameters: { session: stringParam("Session id", true) },
    execute: async (args, exec) => state.close(owner(exec), args.session),
  });
  registerTool(ctx, state, {
    name: "remote_terminal_batch",
    description: "Open at most one owner-scoped SSH connection per target and execute complete commands sequentially on that explicit session. For Serial, open the requested port and use send/script on its exact sessionId. For Telnet, open/read each target to confirm login, then use send/script with its exact sessionId.",
    parameters: {
      targets: { type: "array", required: true, items: { type: "string" }, description: "Environment ids or names" },
      commands: { type: "array", required: true, items: { type: "string" }, description: "Complete commands in order" },
      timeoutSeconds: numberParam("Per-command timeout"),
      quietMs: numberParam("Silence before yielding per command; default 700 ms"),
      ...CLI_ASSIST_PARAMETERS,
      ...OUTPUT_PARAMETERS,
    },
    execute: async (args, exec) => {
      await state.ready;
      if (args.targets.some(target => state.findEnvironment(target)?.transport === "serial")) throw sessionError("SERIAL_BATCH_UNSUPPORTED", "Serial devices require an explicit terminal session. Use remote_terminal_open/read/send/script. Nothing was dispatched.");
      if (args.targets.some(target => state.findEnvironment(target)?.commandMode === 'mml')) throw sessionError('MML_BATCH_UNSUPPORTED', 'Open an explicit MML terminal and use send/read/script. Nothing was dispatched.');
      if (args.targets.some(target => state.findEnvironment(target)?.transport === "telnet")) throw sessionError("TELNET_LOGIN_REQUIRED", "Telnet requires an observed login before commands. Use remote_terminal_open/read, then send/script on the returned sessionId. No connection was opened and nothing was dispatched.");
      const results = [];
      for (const target of args.targets) { const opened = await state.open(owner(exec), target); const targetResults = []; for (const command of args.commands) targetResults.push(await state.send(owner(exec), opened.sessionId, { ...pickSendOptions(args), text: command, submit: true, signal: exec.signal })); results.push({ target, sessionId: opened.sessionId, results: targetResults }); } return withNotices(args, { results });
    },
  });
  registerOptionalTool(ctx, state, {
    name: "remote_terminal_script",
    description: `Run up to ${MAX_SCRIPT_STEPS} ordered terminal steps on one exact remote session or an exact local terminal sessionId in a single call, for sequences whose prompts are known in advance and approved by the user (a command, then a confirmation, then a second confirmation). Each step types text, waits for the output to go quiet, may answer prompts (answers: regex pattern -> text), may require the output to end with expect and abort on failOn. The script stops at the first step that errors, times out, fails a check or ends the session, and returns every executed step; remaining steps are NOT run. A matched expect or an absent failOn only describes the text seen: completion stays unknown. Answers type the declared text whenever their pattern matches, including at confirmation prompts, so script only operations the user has approved. Use stripAnsi/headTailChars for chatty commands.`,
    parameters: {
      session: stringParam("Exact existing SSH/Telnet/Serial session id or an exact local terminal sessionId", true),
      steps: { type: "array", required: true, description: "Steps in execution order", items: SCRIPT_STEP_SCHEMA },
      totalTimeoutSeconds: numberParam("Limit for the whole script, default 300, maximum 900"),
      timeoutSeconds: numberParam("Default wait limit per step in seconds, default 30"),
      quietMs: numberParam("Default silence that ends a step, default 700 ms"),
      maxChars: numberParam("Output page size per step; default 16384"),
      ...CLI_ASSIST_PARAMETERS,
      ...OUTPUT_PARAMETERS,
    },
    execute: async (args, exec) => withNotices(args, await runScript(state, owner(exec), { session: args.session, steps: args.steps, totalTimeoutSeconds: args.totalTimeoutSeconds, sendOptions: pickSendOptions(args), signal: exec.signal })),
  });
  registerTool(ctx, state, {
    name: "remote_quick_command_list",
    description: "List saved quick commands and groups.",
    parameters: {},
    execute: async () => {
      await state.ready;
      return { groups: state.quickGroupList(), commands: state.quickCommands };
    },
  });
  registerTool(ctx, state, {
    name: "remote_quick_command_save",
    description: "Create or replace a saved quick command. The command can contain multiple lines.",
    parameters: {
      id: stringParam("Stable command id", true),
      name: stringParam("Display name", true),
      command: stringParam("Complete command text", true),
      group: stringParam("Quick command group"),
    },
    execute: async (args) => state.saveQuickCommand({ ...args, group: normalizeGroupName(args.group) }),
  });
  registerTool(ctx, state, {
    name: "remote_quick_command_delete",
    description: "Delete a saved quick command.",
    parameters: { commandId: stringParam("Quick command id", true) },
    execute: async (args) => state.deleteQuickCommand(args.commandId),
  });
  registerTool(ctx, state, {
    name: "remote_quick_command_group_create",
    description: "Create an empty quick command group.",
    parameters: { group: stringParam("Quick command group", true) },
    execute: async (args) => state.createQuickGroup(args.group),
  });
  registerTool(ctx, state, {
    name: "remote_quick_command_group_delete",
    description: "Delete an empty quick command group.",
    parameters: { group: stringParam("Quick command group", true) },
    execute: async (args) => state.deleteQuickGroup(args.group),
  });
  registerTool(ctx, state, {
    name: "remote_quick_command_run",
    description: "Run a saved quick command on one explicit environment.",
    parameters: {
      commandId: stringParam("Quick command id", true),
      environment: stringParam("Environment id or name", true),
      ...CLI_ASSIST_PARAMETERS,
      ...OUTPUT_PARAMETERS,
    },
    execute: async (args, exec) => {
      await state.ready;
      const command = state.quickCommands.find((x) => x.id === args.commandId);
      if (!command) throw sessionError("REMOTE_QUICK_COMMAND_NOT_FOUND", args.commandId);
      return withNotices(args, await state.send(owner(exec), undefined, { ...pickSendOptions(args), environment: args.environment, text: command.command, submit: true }));
    },
  });
  registerTool(ctx, state, {
    name: "remote_sftp_list",
    description: "List a remote SFTP directory.",
    parameters: {
      environment: stringParam("Environment id or name", true),
      path: stringParam("Remote path"),
    },
    execute: async (args, exec) => state.sftp(owner(exec), args.environment, "list", args),
  });
  registerTool(ctx, state, {
    name: "remote_sftp_read",
    description: "Read a bounded UTF-8 remote SFTP file.",
    parameters: {
      environment: stringParam("Environment id or name", true),
      path: stringParam("Remote path", true),
    },
    execute: async (args, exec) => state.sftp(owner(exec), args.environment, "read", args),
  });
  registerTool(ctx, state, {
    name: "remote_sftp_write",
    description: "Write a UTF-8 remote SFTP file.",
    parameters: {
      environment: stringParam("Environment id or name", true),
      path: stringParam("Remote path", true),
      content: stringParam("UTF-8 file content", true),
    },
    execute: async (args, exec) => state.sftp(owner(exec), args.environment, "write", args),
  });
  registerTool(ctx, state, {
    name: "remote_sftp_mkdir",
    description: "Create a remote SFTP directory.",
    parameters: {
      environment: stringParam("Environment id or name", true),
      path: stringParam("Remote path", true),
    },
    execute: async (args, exec) => state.sftp(owner(exec), args.environment, "mkdir", args),
  });
  registerTool(ctx, state, {
    name: "remote_sftp_delete",
    description: "Delete a remote SFTP file or directory.",
    parameters: {
      environment: stringParam("Environment id or name", true),
      path: stringParam("Remote path", true),
    },
    execute: async (args, exec) => state.sftp(owner(exec), args.environment, "delete", args),
  });
  registerTool(ctx, state, {
    name: "remote_sftp_rename",
    description: "Rename a remote SFTP file or directory.",
    parameters: {
      environment: stringParam("Environment id or name", true),
      from: stringParam("Existing path", true),
      to: stringParam("New path", true),
    },
    execute: async (args, exec) => state.sftp(owner(exec), args.environment, "rename", args),
  });
  registerTool(ctx, state, {
    name: "remote_sftp_upload",
    description: "Stream one DSH-host file to SFTP. Existing targets are rejected unless overwrite is explicitly true.",
    parameters: {
      environment: stringParam("Environment id or name", true),
      localPath: stringParam("DSH-host file path", true),
      remotePath: stringParam("Remote file path", true),
      overwrite: boolParam("Replace an existing target; default false"),
    },
    execute: async (args, exec) => state.sftp(owner(exec), args.environment, "upload", { ...args, signal: exec.signal }),
  });
  registerTool(ctx, state, {
    name: "remote_sftp_download",
    description: "Stream one SFTP file to the DSH host. Existing targets are rejected unless overwrite is explicitly true.",
    parameters: {
      environment: stringParam("Environment id or name", true),
      remotePath: stringParam("Remote file path", true),
      localPath: stringParam("DSH-host file path", true),
      overwrite: boolParam("Replace an existing target; default false"),
    },
    execute: async (args, exec) => state.sftp(owner(exec), args.environment, "download", { ...args, signal: exec.signal }),
  });
  registerTool(ctx, state, {
    name: "remote_diagnostics",
    description: "Read recent remote operation diagnostics for this Agent.",
    parameters: {},
    execute: async (_args, exec) => ({ events: state.events.get(ownerId(owner(exec))) ?? [], ...(state.toolWarnings.length ? { toolWarnings: state.toolWarnings } : {}) }),
  });
}
