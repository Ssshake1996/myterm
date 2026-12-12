---
name: remote-ops-mml
description: Configure and operate MML device command sessions (人机命令、网元、MML 返回码) through the Remote Ops shared SSH or Telnet terminal. Use for environment setup, sending an exact command, paged responses, device return codes, late replies and exporting evidence.
---

# Shared MML terminal

1. Use `remote_environment_list`. Identify the requested environment and its running terminal in the current conversation. MML is `commandMode: "mml"` over `transport: "ssh"` or `"telnet"`. Use `remote_environment_create` to save a new device or `remote_environment_update` to edit its settings. Open a new connection to apply changed rules. Choose the response format from the device manual or a verified sample. The built-in `retcode-end` template expects a `RETCODE = <code>` line and a standalone `--- END` line. Its success code is the string `0`. This template describes a format, not a vendor.
2. Reuse the exact `sessionId`, or call `remote_terminal_open` once. Telnet must reach `login.state=ready`. Read output while login is pending. `remote_terminal_input` can complete an observed manual login. If an exact `mml.endPrompt` is configured, also wait for `mml.ready=true`. A connection test checks connectivity only.
3. Send **one complete device command** through `remote_terminal_send`. Preserve text, quoting, case, spacing and the configured terminator. Do not invent a query, port, login command or result code. Do not wrap commands in PowerShell, `echo` or other shell syntax. The plugin appends the configured Enter sequence. Reuse the same session while a human watches or types. Separate shell exec and raw keystrokes are unsuitable for submitting MML commands.
4. A send returns `mml.id`, `mml.status`, `mml.code`, `mml.completion`, `mml.success`, raw `output`, `streamId` and `nextOffset`. **Only `mml.success === true` confirms the configured business success code and response boundary.** `failed` carries the device failure code. `completed_unknown` means the response ended without a known business result. For scripts, execution stops before dependent steps on any result other than confirmed success.
5. For `waiting_input`, read the pager, then send only the requested continuation key with `remote_terminal_input`. Continue `remote_terminal_read` with the same `session`, `mmlCommandId`, `streamId` and `cursor=nextOffset`. A scoped read returns `mml.command` for that exact request even after another command starts. Drain `hasMore` first, then use `waitMs` while awaiting a pending result. A terminal retains the most recent 32 command receipts and bounded raw scrollback.
6. `unconfirmed`, timeout, conversation stop, transport loss or `MML_NOT_SENT` must not trigger replay. An interrupted wait cannot undo a dispatched device command. Report uncertainty, check for a late result on the same receipt or verify device state. A stopped conversation cancels its queued sends. Use `remote_terminal_logs` and `remote_terminal_log_export` for single or combined logs.

Example environment for an isolated test service. Replace connection details and rules with observed values.

```json
{"tool":"remote_environment_create","arguments":{"name":"MML lab","host":"device.example","username":"operator","transport":"ssh","commandMode":"mml","mml":{"template":"retcode-end","notificationPattern":"^ALARM "}}}
```

Example **test fixture query only**. Fill the returned IDs and offsets from the real tool responses.

```json
{"tool":"remote_terminal_send","arguments":{"session":"<sessionId>","text":"LST DEMO:NAME=\"测试 A\";"}}
```

```json
{"tool":"remote_terminal_read","arguments":{"session":"<sessionId>","mmlCommandId":"<mml.id>","streamId":"<streamId>","cursor":123,"waitMs":20000}}
```

For a custom device, `endPattern`, `codePattern`, `notificationPattern`, and `pagerPattern` use case-insensitive RE2 patterns. Capture group 1 of `codePattern` is compared exactly with `successCodes`. A configured literal `endPrompt` takes precedence over `endPattern` and can close a response without a newline. For Telnet, `telnet.lineEnding` governs submitted MML lines. Saving `mml:{}` restores the built-in rules on the next connection. Preserve existing settings when replacing the `mml` object.

## Following a port alarm (v0.22+)

Search retained terminal output for the alarm, then verify the device and the single port on the current line. For example `port-084` maps to decimal 84. A configured `sshEnvironmentId` and `portPathTemplate` allow a GUI GET draft. Check the real endpoint and select a specific mapping. Without a mapping copy the line. See remote-ops-api. Neither a match nor a draft authorizes a device request.
