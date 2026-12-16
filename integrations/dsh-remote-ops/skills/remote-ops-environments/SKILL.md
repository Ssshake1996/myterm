---
name: remote-ops-environments
description: Discover, open and reuse visible local CMD, PowerShell and WSL terminals; manage saved SSH, Telnet and SERIAL terminal connection environments and groups in the DSH Remote Ops plugin, including listing, creating, updating, renaming, moving and deleting configurations. Use for SSH/Telnet 环境管理, not OS environment variables or configuring resources on a remote device.
---

# Remote Ops environments

For a command on a known Windows SSH environment load **remote-ops-windows** and use `remote_command_execute` with the exact `environment` name/ID and `command`. No prior open is needed. Use `session` instead when targeting a specific open tab. Never send both fields or fall back to the DSH host. Use the interactive terminal tools for prompts.

For MML device commands over SSH or Telnet, select `commandMode: "mml"` and load **remote-ops-mml** for response rules, paging and return codes. Apply changes to a new terminal connection.

For RESTful/API environments use **remote-ops-api** and `remote_api_environment_list/save/delete`. API environments require baseUrl, not SSH host/username fields. Their IDs are distinct; sshEnvironmentId links the API configuration to an existing SSH, Telnet or Serial terminal environment without sharing credentials. Use `remote_api_login/request/records` for visible API execution rather than terminal tools.

Use the installed `remote_environment_*` tools for the user's requested configuration changes. If the user explicitly supplies a username/password in the conversation for an environment, pass them directly to create/update; do not redirect them to the GUI. The plugin saves the password through DSH credentials and stores only its reference in the environment. GUI entry remains an option. Saved environments are shared within this DSH home. Remote terminal connections belong to conversations.

## Local CMD, PowerShell and WSL

Use this section for local terminal requests, not `remote_environment_create`. The plugin opens one default local terminal at startup; additional processes are on demand and shared across DSH conversations.

1. Call `remote_local_shells {}`. It returns installed engines/distributions, availability reasons, startup preferences and existing local sessions without opening processes. Use `refresh:true` after a shell or distro is installed.
2. Choose a matching session or call `remote_local_open`. Shell values: `cmd`, `powershell` (Windows PowerShell 5.1), `pwsh` (PowerShell 7), `wsl` (with an exact discovered `distribution`), or `sh` on a POSIX DSH host. Do not guess an unavailable engine or distro. Omit `shell` to use the configured default.
3. `reuse:true` is the default: reuse a running process with matching launch options and no known active wait/command. Use `reuse:false` only when an independent process is wanted. Supply `cwd` to specify a launch directory; for WSL use `~` or an absolute Linux path and optionally `user`.
4. Use the exact returned `sessionId` for `remote_terminal_send/read/input/script/signal` and `remote_command_execute`. Never substitute a Harness shell or whichever GUI tab is selected. The pinned `local-cmd` ID can now be PowerShell or WSL: read `shell` and `distribution` first. Use correct shell syntax and preserve spaces/quoting.
5. `remote_terminal_send` runs in the interactive process and can use its variables/current directory. `remote_command_execute` starts a separate process of that session's shell and returns an exit code; it does not inherit interactive variables/directory. WSL independent commands use `/bin/sh -c`; provide `workingDirectory` explicitly when needed. An idle PTY is not completion evidence; check the actual output/results.
6. Use exact `logId` values from `remote_terminal_logs` to export through `remote_terminal_log_export`; all shared local terminals are included. An exited terminal retains bounded output; the GUI offers **重新打开终端**. A new open returns a fresh stream, never replays prior commands. Close an additional local terminal with `remote_terminal_close`; the default `local-cmd` remains pinned.

Examples (replace the distribution and session ID with discovered values):

```json
{"tool":"remote_local_open","arguments":{"shell":"powershell"}}
```

```json
{"tool":"remote_terminal_send","arguments":{"session":"<returned sessionId>","text":"Get-Location; Get-ChildItem","quietMs":700}}
```

```json
{"tool":"remote_local_open","arguments":{"shell":"wsl","distribution":"Ubuntu","cwd":"/tmp","reuse":false}}
```

```json
{"tool":"remote_terminal_send","arguments":{"session":"<returned WSL sessionId>","text":"pwd; ls -la"}}
```

GUI: **+** opens one default terminal; the adjacent dropdown opens one chosen shell. **设置 → 终端 → 本地终端** configures defaults and redetects installed engines. Saving changes future opens and next startup, not existing terminals. Every restart opens only one default session. PowerShell 7 and WSL distributions must already be installed on the DSH host; do not install them without the user's authorization.

## Serial consoles

When the user asks for a serial/串口/Console connection, list available devices with `remote_serial_ports {}`. Match the requested path, or use an exact user-supplied path. A port may be entered manually even when enumeration does not list it. Do not open every port to identify the device.

Example tool parameters for `remote_environment_create` (use the requested path and settings):

```json
{"tool":"remote_environment_create","arguments":{"name":"Lab console","transport":"serial","serial":{"path":"COM3","baudRate":115200,"dataBits":8,"stopBits":1,"parity":"none","flowControl":"none","lineEnding":"cr"}}}
```

The path is local to the plugin host. Windows COM ports and Unix serial device paths use the same protocol. Default framing is 9600, 8N1, no flow control and CR. Flow control accepts `none`, `rtscts`, `xonxoff`; line endings accept `cr`, `lf`, `crlf`. An update such as `{"environment":"<id>","serial":{"baudRate":9600}}` retains the path and other omitted serial settings. Use the data returned by `remote_environment_list` to select the exact environment ID.

Open once with `remote_terminal_open` and use its sessionId for `remote_terminal_read/input/send/script`. User and Agent share the same terminal. Use raw input for interactive prompts. `remote_environment_test` opens and releases the port without sending device commands. An open port and idle output do not confirm a successful command. Check the reply. Port busy means another connection or process owns the device; reuse the current conversation's live session or close the known owner before retrying. Unplug ends the session; explicitly reopen after reconnecting. Use `remote_terminal_logs`, `remote_terminal_log_read`, and `remote_terminal_log_export` for output. Independent exec and SFTP require SSH.

## Visible workspace

The top **终端 / 网页 / 桌面 / 文件 / API** tabs form a compact group on the left; the blue line spans the selected tab. Background badges remain visible. Use the tab labels or ArrowLeft / ArrowRight / Home / End; do not identify workspaces by screen coordinates or badge text. **设置** shares that row on the right. The terminal **环境** button is fixed at the left of the local/remote terminal tab strip and does not scroll with the tabs; Web, Desktop, Files and API expose the same entry in their connection areas.

Open **环境 → 终端环境** for saved terminal connections or **环境 → API** for API configurations. The **返回** button at the top left returns to the previous terminal, webpage or API draft without releasing connections. Local CMD/PowerShell/WSL, SSH, TELNET and SERIAL sessions share one terminal tab strip; the selected tab is the visible terminal, while tools must still use the exact session ID returned by the plugin.

In **终端环境 → + 环境** or **更多环境操作 → 编辑**, click **环境分组** to search and select a group. SSH, Telnet and Serial share terminal groups, including empty ones. A new form inherits the selected group or shows **默认分组** (`default`) from the all-groups view. Type a new name and choose **新建分组** to create it on save. Escape closes the list without changing the choice. Cancel discards the draft.

For tool calls, use the exact `groups` value from `remote_environment_list` in the top-level `group` of `remote_environment_create` or `remote_environment_update`. For a move include the exact `environment` ID. Use `default` for the default group. Preserve the current group on unrelated edits by omitting `group`. Creating or moving into a new group needs only one save. Verify the ID and group by listing again.

The environment page has group navigation (a dropdown in narrow panels), search, and an environment list. SSH/Telnet rows expose **进入 / 编辑 / 测试**. Row **更多环境操作** contains **新建独立连接** and **删除环境**. The selected group's **分组操作** menu renames it or deletes an empty group. **批量管理** reveals checkboxes; **删除所选** confirms exact names and addresses, and partial failures retain the failed selection with its reason. UI deletion closes the deleted environment's existing remote terminal connections; **返回** only leaves the management page. Keep this distinction when explaining the UI to a user.

## Copy and paste in the shared terminal

The visible local CMD/PowerShell/WSL, SSH, Telnet and Serial terminals support human copy/paste without a separate Agent tool. Select output and press `Ctrl+C`, or use the terminal right-click menu's **复制选中内容**. If there is no selection, `Ctrl+C` remains the foreground program's interrupt signal. `Ctrl+V` or **粘贴到终端** sends clipboard text to the exact active session; single-line text is sent directly, while multiline text opens a confirmation dialog before submission. **全选输出** selects the current transcript for copying. Clipboard colors/cursor decoration are never sent, and clipboard text is not added to retained logs. If the browser denies clipboard access, explain the displayed error and use a manual selection or input; do not replace this with a tool call or a second command.

## Select an existing environment

Call `remote_environment_list`. Match the requested environment and reuse its returned internal `id` for updates/deletion, especially after renaming or moving groups. Names are accepted too; an exact ID takes precedence over a name. Clarify genuinely ambiguous targets. The list also contains connection/session information; a saved entry is not evidence of a successful SSH connection.

`passwordRef: "configured"` in a list/result is a display marker, not a usable credential reference. Omit this field when retaining the current credential.

## Create and update

SSH/Telnet creation needs `host`; SSH also requires `username`. Serial needs `serial.path` instead. It generates the internal ID; `name` defaults to the host and `group` defaults to `default`. Optional settings include `port`, `password` or `passwordRef`, `privateKeyPath`, `cliProfile`, `terminal`, `platform`, `shell`, `encoding`, `readyTimeoutMs` and `hostKeySha256`. Transport defaults to SSH. Telnet uses `transport: "telnet"`; username is only required for username-password login. This saves a definition without connecting.

For SSH public-key login, pass `privateKeyPath` on the DSH host. For an encrypted key, pass the exact user-supplied decryption secret as `passphrase` to `remote_environment_create` or `remote_environment_update`. Use `password` for the remote account password. An unencrypted key needs only the path. Lists and tool results expose `passphraseConfigured`. Omitted, null or empty passphrase keeps the current value. On an explicit removal request, send `clearPassphrase: true` to update. Use `remote_environment_test` before opening a fresh terminal. For `SSH_KEY_PASSPHRASE_REQUIRED` request the key passphrase or direct the user to **私钥口令（可选）**. For `SSH_KEY_PASSPHRASE_INVALID` verify the key file and its passphrase.

Example tool invocation (replace example values with the user's target):

```json
{
  "tool": "remote_environment_create",
  "arguments": {
    "name": "storage-lab",
    "host": "storage.example",
    "username": "operator",
    "password": "user-supplied-password",
    "group": "lab",
    "port": 22
  }
}
```

For an existing entry use `remote_environment_update`, with `environment` plus only the fields the user requested. Do not delete and recreate it or call the create tool with an undeclared `id`.

```json
{
  "tool": "remote_environment_update",
  "arguments": {
    "environment": "env-id-returned-by-list",
    "name": "storage-primary",
    "group": "production"
  }
}
```

- Omitted or null optional fields preserve their saved values. An update with no non-null changes is rejected.
- The internal ID is preserved. `name` and `group` must be non-empty strings. Network connections require `host`; serial consoles require `serial.path`. `username` is required for SSH and Telnet username-password login; other Telnet modes allow it to be empty. Name collisions are rejected. Moving to an absent group creates that group; the old group remains, possibly empty.
- `port` is an integer from 1 to 65535; use 22 to restore the normal SSH port. `encoding` accepts `utf-8`, `gb18030`, `big5`, `windows-1252` or `iso-8859-1`.
- A provided `cliProfile` or `terminal` object replaces that entire section; `{}` resets that section to defaults. Preserve any other section fields the user wants to keep. `cliProfile` supports `autoQuitMore`, `autoSigint`, `stripAnsi`, `headTailChars`; `terminal` supports `rows` (10–200) and `cols` (40–500).
- `password` accepts the exact password explicitly supplied by the user (1–8192 characters); preserve spaces and special characters. Create and update both support it for SSH and Telnet. Omit it or use null to retain the current password; an empty string is rejected. Do not invent a password or send the example placeholder. If using an existing `passwordRef`, omit `password`; supplying both is rejected.
- A new password creates a separate DSH credential reference for this environment, preserving other environments that shared the old reference. Tool results and plugin environment files contain no password. Existing terminal connections remain open; new connections use the new credential. DSH's conversation/tool-call history is managed by the host; do not claim that a chat-supplied password has been removed from that history.
- If the user wants to see a saved password, direct them to **环境 → 终端环境 → the environment's 编辑 → the eye button beside the password field**. It resolves the current credential only on that click; hiding it or closing the editor/drawer clears the revealed value. Viewing and saving other fields preserves the password. If the credential is missing, the user can re-enter it there. Keep password viewing in this user-facing flow; environment tools expose the configured marker. Do not read credential files or call the UI reveal route from an Agent tool.
- An empty `passwordRef` unlinks the account credential. An empty `privateKeyPath` removes the path and its stored passphrase. The key file remains on the DSH host. Omission keeps it. Do not clear a credential when merely renaming or moving an environment.

After a successful change, read the list to verify the saved values and report what changed. Do not claim connectivity based on `saved: true`.

For Windows desktop or Server, select `platform: "windows"`; `shell` is `server-default`, `cmd`, `windows-powershell` or `pwsh`. Keep `server-default` for Linux/Unix and device CLIs; `platform: "posix"` rejects explicit Windows shells. Explicit Windows shells use UTF-8 for the new process. Server-default uses the saved encoding for input and output. `readyTimeoutMs` is an integer 1000–120000 and only controls connection setup.

Call `remote_environment_test` to inspect actual OS facts, PTY/SFTP capabilities and stage failures. **环境 → 终端环境 → 测试** exposes the same diagnostics. First-use SSH keys are remembered; changed keys are rejected by terminal and file channels. A verified `hostKeySha256` pins the target identity. Never reset a changed fingerprint merely to silence the error. See the bundled `remote-ops-windows` skill for Windows scripts, paths and verification.

## Existing connections

Updates do not close, retarget or reconnect existing SSH/Telnet sessions. Each live session keeps the settings captured when it opened, including its old name, connection settings and CLI/terminal defaults. Saved changes apply to newly opened connections. Report this distinction when updating a connected environment. Open or close connections only when needed for the user's request; reuse exact returned session IDs for terminal operations.


The terminal strip offers **全部关闭** for the current conversation's SSH, Telnet and Serial tabs and connections. All local terminals, saved environments and other conversations remain. Live connections or known running commands receive one combined confirmation; failed closures remain visible. Connections opened after the selection are excluded. This is a UI action, not environment deletion. If the user asks the Agent to close terminals, use `remote_environment_list` and exact returned remote session IDs with `remote_terminal_close`; exclude `local-cmd`. Do not delete environments to clear tabs.

Amber means a known wait/independent command/close is active; green means connected, not command completion; gray means disconnected without a known running command. A disconnected PTY with an active independent command stays amber and still requires close confirmation. Hover/accessible descriptions give the specific state. Status does not grant exclusive ownership: humans can still type. Closing cancels associated waits and independent commands, but remote process termination remains unconfirmed. Inspect state before repeating a mutating command.

## Groups and deletion

- `remote_environment_group_create`: `{ "group": "lab" }`.
- `remote_environment_group_rename`: `{ "group": "lab", "name": "production" }`.
- `remote_environment_group_delete`: `{ "group": "lab" }`, only after the group is empty.
- `remote_environment_delete`: `{ "environment": "actual-environment-id" }`. It removes the saved definition and closes that environment's connections owned by the calling conversation. Other conversations' already-open connections are not closed. It does not remove the remote device, its files, or the credential itself.

Carry out changes within the user's authorization. If a target is ambiguous or the user asked only to inspect it, resolve that before modifying it. Do not add repeated confirmations for an already authorized change. A non-empty-group error is not permission to delete its environments. Read current state and correct the cause of an error instead of retrying the same invalid request.

## Telnet connections

Set `transport: "telnet"`, port 23 unless the user specifies another, and `telnet.loginMode` to `manual` (default), `username-password`, `password`, or `none`. The `telnet` object also accepts `lineEnding: "crlf" | "cr" | "lf"`, `usernamePrompt`, `passwordPrompt`, and `shellPrompt` regex strings (1-256 characters, must not match empty text). Omitted settings use built-in prompts. UTF-8 is default; use the saved encoding for older devices, e.g. gb18030. SSH keys and Windows shell selection apply to SSH only.

Example create parameters for a password-only device with an existing credential reference:

```json
{
  "tool": "remote_environment_create",
  "arguments": {
    "host": "device.example",
    "name": "Lab Telnet",
    "transport": "telnet",
    "port": 23,
    "passwordRef": "LAB_TELNET_PASSWORD",
    "telnet": { "loginMode": "password", "shellPrompt": "(?:^|[\\r\\n])SW>\\s*$" }
  }
}
```

Open once with `remote_terminal_open`, retain its exact `sessionId`, then inspect `login.state` through `remote_terminal_read`. Read while automatic login is pending. `manual` needs raw `remote_terminal_input` for login; `failed` includes a diagnostic code/message. The automatic login sends each credential once and does not retry failures. Do not send a command before `ready`, invent login success from a running TCP connection, or repeatedly reopen while waiting. A manual `remote_environment_test` confirms TCP only and reports the login stage as unconfirmed.

Use `remote_terminal_send/read/script` for visible device commands and `remote_terminal_input` for keys. Telnet has no independent exec channel, SFTP, SSH host fingerprint or reliable process exit code. Inspect actual device results; a matched shell prompt and `inferred_idle` are not success evidence. The connection is unencrypted. Automatic password echoes are redacted before readable output/logs; arbitrary device output/manual input may still contain sensitive data.

Use `remote_terminal_logs` and `remote_terminal_log_export` to export Telnet logs, including `all:true, format:"zip"` for the current conversation. Never rerun commands to recreate logs. Closing all remote tabs keeps local CMD and saved environments. A compatible hot reload retains live terminal objects; a full DSH restart requires reconnecting.

## Finding environments and reviewing transfers (v0.22+)

Space-separated terms match across group, name and endpoint in any order. In multi-term queries a single ASCII letter matches a distinct token. For example, 生产 A excludes 生产 B even with a shared admin account. In 环境, use 收藏, 最近 or 已连接 (API uses 已登录). 批量管理 → 收藏所选 has an undo for just the new favorites. Check the visible selection again after filtering. Clicking 切换 reuses an existing connection. Use actual IDs for tools. GUI favorites are local preferences.

In 文件, click 已选 to review items hidden by filters. Verify direction and remove unwanted items before copying. The GUI can stop, skip, auto-rename duplicate files or overwrite on confirmation. Direct tools retain their own overwrite options. Never infer overwrite consent from a selection. Check item results before retrying.
