---
name: remote-ops-terminal-logs
description: Read, collect or export Remote Ops SSH, TELNET, SERIAL and local terminal logs, including packaging multiple terminal records into one downloadable archive through the plugin tools.
---

# Remote Ops terminal logs

Use the plugin's log tools when the user asks for execution records, a terminal transcript or a multi-device log package. They read retained terminal output and package it directly through the plugin.

## Discover and read

Call `remote_terminal_logs {}` to obtain the actual `logId` values, terminal names, host/port, session IDs, status and raw stream ranges. For SERIAL logs use `serialPath` instead of host/port. SSH, Telnet and Serial logs belong to the calling conversation; all local CMD/PowerShell/WSL terminals are shared. Recently closed terminals may remain available.

To inspect a log, call `remote_terminal_log_read` with its `logId`. Omit `cursor` to start at the earliest retained output. Continue with the returned `nextOffset` as `cursor` and the returned `streamId` until `hasMore` is false. These offsets refer to the raw stream, not the cleaned text length. `gap`, `truncated` and `evictedLogs` mean some history is unavailable; do not rerun device commands to recreate it.

## Export using the interface

For selected terminals, use exact IDs from the list:

```json
{"logIds":["<logId from list>","<another logId from list>"],"format":"zip"}
```

For the user's request to export all logs in the current conversation:

```json
{"all":true,"format":"zip"}
```

Pass either `logIds` or `all:true`, not both. A single terminal can use `format:"txt"`. Call `remote_terminal_log_export` directly; there is no need to read every page before packaging, copy UI text, write ZIP scripts or issue terminal commands. Arrays must be JSON arrays, not strings containing JSON.

Return the real absolute `downloadUrl` as a Markdown download link, with the filename and any missing-history limits. It uses the authenticated DSH browser's observed origin. If `downloadUrl` is null (no supported browser origin was observed), direct the user to the download button beside the terminal tabs (**导出当前终端 TXT**) or **更多 → 一键打包本会话全部日志**; `downloadPath` is for same-host API clients, not a clickable chat link. Never invent a host or file path. The link requires the authenticated DSH web session and expires after one hour, earlier export-cache eviction or a host restart. A ZIP contains one UTF-8 TXT file per terminal and `manifest.json` with source IDs, times, raw offsets and truncation flags. `sha256` verifies the package.


**全部关闭** only clears the selected current-conversation SSH, Telnet and Serial tabs and connections; it keeps all local terminals and retained logs. Discover closed records through `remote_terminal_logs` and export their actual log IDs within the existing retention limits. Do not reconnect or rerun commands to recreate a closed transcript. Amber/green/gray tab indicators describe known operation/connection/disconnection state, not a command exit code.

## Copy and paste in the visible terminal

Human copy/paste is available directly in the visible terminal: select output and use `Ctrl+C` or the context menu, and use `Ctrl+V` for input. A selection is plain text; terminal colors, cursor decoration and clipboard contents are not part of the retained log. Multiline paste is confirmed in the UI before it is dispatched. Do not tell the user to copy screen text into a log export: use the plugin log tools for retained records.

## Interpret the record accurately

- Terminal colors are display-only. Agent sends and visible manual/raw input after common CMD, PowerShell and `user@host` prompts receive command emphasis. Standard Windows `dir` rows distinguish directory and file names; custom prompts and bare listings may stay unclassified. The palette follows the host light/dark theme: blue commands, teal directories and blue files. Settings is on the right of the workspace tabs. **设置 → 终端 → 文字对比度保护** is enabled by default and adjusts only unreadable ANSI foreground colors while preserving backgrounds. This display setting never changes tool output, copied text or exported logs; do not modify remote configuration or issue commands to change colors. Do not rewrite commands, issue extra listing commands or infer completion/file identity from these colors. Copying and log export preserve text without the semantic styling; disabling highlighting is a user display preference.
- Logs contain terminal output received by the plugin. Raw keyboard/password input is not added; input echoed by the device is already part of that output. Commands/secrets printed by a program can still appear in the transcript. Review before sharing outside the user's intended destination.
- The retention is in process memory: at most 4 MiB per terminal, trimmed to 3 MiB on overflow. Closed logs share a 16 MiB / 32-record limit. A restart removes the history. The API reports the actual retained range; never call a truncated export a complete audit trail.
- Each package accepts at most 32 logs / 32 MiB of raw output. If the requested selection is larger, split the listed IDs into smaller packages. An export freezes the current buffers; later output requires a new export.
- ANSI/control sequences are cleaned. Progress carriage returns become lines; the transcript is not a replay of `vim`, `top` or other full-screen applications. Timestamps describe capture/export ranges, not proven per-command start/end times.
- This covers visible SSH/Telnet/local terminals. Independent `remote_command_execute` results and browser activity are separate surfaces. A live shell, silence, or text that says "success" does not prove a command's exit status; log completion remains unknown.

## Finding a result in the GUI (v0.22+)

When tabs overflow, use the numeric session list, filter by address, name or status and select the live session. Right-click or Shift+F10 opens pin and session actions. Search jumps to the first matching line. Enter, Shift+Enter and 命中清单 move between results. Esc restores the prior reading position if retained. Search is per stream and limited to buffered output. Use log tools for retained history beyond it. A matched `port-084` may offer a linked API GET draft. It sends nothing until the user clicks Send.
