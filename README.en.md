# DSH Remote Ops

`@dsh/remote-ops` is a DeepSeek Harness plugin for terminal, web, Windows desktop and RESTful API operations. Users and Agents share a workspace for commands, application windows, webpages, file transfers and business API requests.

## See the workspace

**Terminal** — Local CMD and SSH share one session strip. The example runs a version command on a local SSH test service.

[![Real DSH terminal with unified local and SSH tabs](docs/images/remote-ops/terminal.png)](docs/images/remote-ops/terminal.png)

**Web** — Open a URL and operate the same visible page as the Agent.

[![Real DSH showing an Agent-operated local webpage](docs/images/remote-ops/browser.png)](docs/images/remote-ops/browser.png)

**API** — Inspect HTTP status, business results and a collapsible JSON response; click a field to copy its JSON Pointer.

[![Real DSH API workspace with a JSON response tree](docs/images/remote-ops/api.png)](docs/images/remote-ops/api.png)

These screenshots show v0.9.2 installed in real DSH 0.2.0-rc.2; the installed package matches the official Release SHA256. A deterministic test provider drives real tools against isolated local SSH, web and API services.

## Choose a group while creating an environment (v0.23.1)

Open **环境 → 终端环境 → + 环境** and click **环境分组**. SSH, Telnet and Serial share the terminal group list, including empty groups. Type to filter, then click an option or use the arrow keys and Enter. The **API 分组** picker under **环境 → API → 新建 API 环境** lists groups from API environments only.

- A new entry inherits the selected group. From the all-groups view it starts in **默认分组** (`default`).
- Type a new name and choose **新建分组** to create it when the environment is saved. Escape dismisses the list and retains the previous selection. Canceling the form leaves no new group.
- To move an existing environment, choose **更多环境操作 → 编辑**, select a group and save.

## Run a command on a saved Windows host (v0.23.0)

> Use Remote Ops on “Windows Lab” to report the hostname, free space on C: and the Spooler service status. Read only.

Save a Windows SSH environment in **终端 → 环境** and verify OpenSSH access. Name the environment and task in chat. The Agent can call `remote_command_execute` directly. Remote Ops opens a terminal tab or reuses the only matching tab in this conversation. The collapsible **Agent** area shows the command, live text output, errors and exit code without taking over terminal input.

Batch, PowerShell and Python scripts can use a remote working directory. Independent commands authenticate a separate SSH connection. If several tabs match, select an exact session. Verify remote state after interruption before retrying. [Configuration and script examples](integrations/dsh-remote-ops/WINDOWS.md)

## From a terminal alarm to the API response (v0.22.1)

1. Search terminal or API environments with space-separated terms in either order. A single letter in a multi-term search must match a separate token, so searching for “production A” excludes B even if both accounts are admin. Filter by favorites, recent use or connection status. Undo removes only the stars just added by the batch.
2. When tabs overflow, use the session count to switch by name, address or status. Right-click or press Shift+F10 to pin a tab. Search output for `LINK_FAULT` to jump to the first result. Enter, Shift+Enter and the hit list navigate matches. Each stream keeps its own search. Esc restores the reading position while the relevant output remains buffered.
3. In the API environment editor, link the terminal environment and enter the device's documented GET path, for example `/interfaces/{port}`. Search for a line containing `port-084`. Review the proposed device and URL to draft a GET for port 84. Without a mapping, copy the source line. Only **Send** issues the request. Recheck the target if the connection or mapping changes.
4. Under **API → History**, reuse a record to restore its environment, method and redacted path. Query parameters, temporary headers and bodies are cleared. Environment defaults and login still apply. Undo before editing or sending. Compare complete JSON responses for the same environment, method and URL to see additions, removals and changes such as `null → 0`. Check the business result even after HTTP 2xx.

**Web** groups background actions by tab. Inspect an update and return to the original page. **Files** reports hidden selections and lets you review items and choose how to handle duplicates. **Desktop** isolates draft text by window instance. Confirm a fresh image if the target changes or the last frame is over ten seconds old.

## MML device terminals (v0.21.0)

Choose SSH or Telnet in the terminal environment, then select **MML** as the command mode. Users and Agents share the connection and can inspect raw output, device result codes, paging prompts and late replies. Configure the response template to match the device. [MML configuration and example](integrations/dsh-remote-ops/MML.md)

## Browser locator preview cleanup (v0.20.1)

Locator checks show a brief outline instead of a blue page tint. Previews expire after 1.5 seconds and clear when the conversation finishes, stops or fails. Human and Agent input stays shared; clearing a preview does not close the page, sign out or reset forms.

## GitHub download progress and resume (v0.20.0)

Choose GitHub Release in **设置 → 更新**, then **检查并更新**. The view shows downloaded bytes, percentage, speed and estimated time remaining; unknown lengths show bytes without a fabricated percentage. Downloads continue when switching workspaces.

Data is streamed to disk. Transient failures retry up to three times; **继续下载** resumes the pinned version after retries are exhausted, including after restarting DSH. **下载选项 → 重新下载** discards the partial file. Connections time out after 30 seconds; an active transfer only times out after 60 seconds without data, rather than a fixed ten-minute total. GitHub rate-limit waiting times are respected.

Unaccepted or inconsistent range responses trigger a clear, safe restart. SHA256 and package identity must pass before DSH installs the file. A 100% download is separate from installation and hot reload; confirm matching running and installed versions. This capability starts with v0.20.0 and cannot repair a download still executing older updater code.

## Browser cursors and click feedback (v0.19.3)

Embedded pages no longer add a blue-and-white click marker. Hovering text inputs, textareas and editable areas shows a text cursor; links and elements with standard CSS cursor styles show the matching cursor, including inside iframes. Cursor detection only reads page styles and coalesces consecutive queries. Native page focus, text carets, clicks, typing, scrolling and recordings remain unchanged.

Embedded horizontal and vertical scrollbars use contrasting thumbs and tracks according to the webpage’s declared color scheme. Hold and drag a thumb, including releasing outside the panel. Workspace changes, page changes and connection failures release the drag. Native scrollbar dimensions, webpage layout and CSS-pixel coordinates are preserved, with no additional display settings.

The embedded CSS viewport follows the available Sidebar width and height, like resizing a Chrome window. Pages reflow at their normal font size; wide and long content scrolls inside the webpage. Resizing does not reload the document or clear login state and drafts. Website layout rules remain in effect. Users and Agents share the page; recordings retain browser CSS pixels. After a panel resize, obtain a fresh observation before using refs or coordinates. An in-flight action finishes before the newest size is applied.

## Browser discovery and visual actions (v0.17.0)

Agents inspect menu structure and element references first, then request an actual screenshot when the entry remains unclear. They can click or hover screenshot coordinates without waiting for a locator timeout. Official Playwright MCP runs in memory on the existing browser context. The bundled skill guides observation, actions and result verification. Screenshots go to the configured DSH image-capable model; text-only models can still use structured snapshots. See [usage and network boundaries](integrations/dsh-remote-ops/BROWSER-MCP.md).

## Compact navigation and readable terminals (v0.16.2)

The first row contains **Terminal, Web, Desktop, Files and API**, with **Settings** fixed on the right. The terminal's second row starts with a distinct **Environment** button outside the scrolling session tabs, followed by the terminal actions. Use **返回** (Back) at the top left of the environment drawer, or Esc, to return to the same workspace. Web, Desktop, Files and API also expose environment management beside their connection controls.

Commands are blue and directories teal in both light and dark themes. **Settings → Terminal → 文字对比度保护** (text contrast protection) is on by default. It adjusts only unreadable foreground colors in ANSI 16-color, 256-color and truecolor output to at least 4.5:1 contrast, preserving backgrounds and text. Turn it off for original ANSI colors. Copy, search, tool reads and log export remain unchanged. Full-screen programs receive no semantic command highlighting but can still use contrast protection.

## Local terminals on demand (v0.16.0)

Startup opens **one default local terminal**, initially CMD on Windows. The **+** beside the terminal tabs opens another default terminal; its dropdown opens CMD, Windows PowerShell 5.1, PowerShell 7 or one installed WSL distribution. Unavailable entries are disabled with a reason. Install PowerShell 7 or WSL distributions on the DSH host first, then use **Settings → Terminal → Redetect**.

**Settings → Terminal → Local terminal** stores the default shell and starting directory, plus an optional WSL user. Use `~` or an absolute Linux path for WSL. Saving affects future opens and the next startup; existing processes remain unchanged. An empty Windows directory uses `$DSH_HOME/remote-ops`. Local terminals are shared across conversations in the DSH workspace, with separate processes, output and logs. A restart opens only the default, without restoring additional tabs.

The default tab stays pinned; additional local tabs can be closed individually. After `exit`, the tab turns grey and retains its last output with an explicit **Reopen terminal** action. Reopening never replays commands. **Close all** remains limited to current-conversation remote tabs and preserves every local terminal. Copy/paste, echoed-command highlighting and TXT/ZIP export work across local terminals. Log retention is bounded and in memory; export required records before restarting.

Agents load the bundled `remote-ops-environments` skill, discover engines and sessions with `remote_local_shells`, then call `remote_local_open`. It reuses a matching running session with no known active task by default; use `reuse:false` for an independent process. Route subsequent operations to its returned `sessionId`. The pinned default retains the legacy ID `local-cmd`; inspect `shell` instead of assuming CMD syntax.

## Encrypted SSH private keys (v0.15.12)

In **环境 → 终端环境**, create or edit an SSH environment and enter the private key path on the DSH host. Enter the key’s decryption passphrase in **私钥口令（可选）**. Leave it empty for an unencrypted key. DSH stores the account password and key passphrase separately. Leaving the passphrase blank while editing keeps the saved value. To remove it, select **清除已保存的私钥口令** and save. Use the environment’s Test or Connect action to verify the login.

## Collapsible environment groups (v0.15.4)

Click a group name in the environment drawer to collapse or expand it. Groups start expanded. Terminal and API environments remember their groups independently. Searching reveals matches and clearing the search restores your layout. Bulk selection includes only visible environments in expanded groups.

## Environment drawer and compact toolbar (v0.15.3)

Environments open in a left drawer inside the plugin: overlay by default, optionally pinned on wide panels, and full width on narrow panels. Escape restores focus; drafts, terminal sessions, webpages and recordings remain available. Compact toolbars and row More menus free workspace space. Verified locally with DSH Desktop 0.2.1-rc.5.

## Web recordings and bundled browser (v0.15.2)

Start, stop, read and export human/Agent webpage operations from the Web toolbar or `remote_browser_recording`. The bundled `remote-ops-web-recordings` skill teaches the Agent to interpret records, parameterize device addresses and generate code in the user's chosen framework or template.

Windows x64 and Linux x64 packages include the embedded Chromium. The plugin prepares it offline on load and the first page open waits for it. Linux requires Chromium system libraries. Sites using the matching intranet bridge can upgrade v0.14.0 and v0.14.1 with one click in the plugin. The ZIP includes deployment instructions.

## Serial terminals (v0.14.1)

In **Environments → Terminal environments → Add**, select **SERIAL** beside SSH and TELNET. Select a port or enter the device path available to the plugin host, such as `COM3`, `/dev/ttyUSB0`, or `/dev/cu.usbserial-001`. Set the baud rate, data bits, stop bits, parity, flow control, encoding and line ending to match the device. Defaults are 9600 baud, 8N1, no flow control and CR. Save and enter the environment to open its terminal tab.

The user and Agent share input, device output and log exports. Agents can list ports with `remote_serial_ports`, save `transport: "serial"` with `serial.path` through `remote_environment_create`, then use the existing terminal tools. Only one connection can own a port at a time. Closing the tab releases it. The connection test opens and closes the port; inspect device output to verify commands.

## Save environment credentials from chat (v0.13.2)

When you explicitly provide an account/password for an environment, the Agent can create or update it directly. SSH/Telnet use `username` and `password` in `remote_environment_create/update`; API uses `auth.username` and a top-level `password` in `remote_api_environment_save`. GUI entry remains optional.

Passwords go to DSH credentials; environment files store references and tool results omit plaintext. Replacing a password affects only that environment. Omit/null preserves it; an empty string is rejected. Choose either password or passwordRef. Existing terminals stay connected; API environments require login again after edits. DSH manages its own conversation and tool-call history.

## Telnet terminals (v0.13.1)

Choose **Environments → Terminal environments → Add**, select Telnet, and save the host, port (default 23) and login mode. Supports username/password, password-only, no-login and manual terminal login. Automatic credentials are submitted once; a failed login leaves the output available for inspection.

Users and Agents share the visible terminal, tabs, status indicators and log exports. Close all now includes this conversation's SSH, TELNET and SERIAL tabs while keeping local CMD. Connection, login readiness and command results are separate. Configure encoding, line endings and prompt patterns for device CLIs. Telnet is unencrypted; file transfer uses SSH/SFTP.

Existing `remote_environment_*` and `remote_terminal_*` tools and bundled skills cover the flow without Agent changes. See the [Telnet guide](integrations/dsh-remote-ops/TELNET.md).

## Windows desktop operations

The **桌面** workspace shows real Windows application windows. Connect the DSH Windows host or a saved Windows SSH environment, launch software, inspect UIA controls, fill fields, click buttons and verify outcomes. Users can operate the same window; native DSH cancellation stops later steps. Export this conversation's desktop records and last captured windows as a ZIP.

The tgz includes the pinned worker and dependencies plus the native `remote-ops-desktop` skill. Use a logged-on, unlocked Windows 11 or Windows Server Desktop Experience session; the SSH account must match that desktop user. Hot reload waits for active desktop work and retains connections and logs. See the [Windows desktop guide](integrations/dsh-remote-ops/DESKTOP.md).

Start with [remote Windows setup](integrations/dsh-remote-ops/DESKTOP.md#远程电脑的一次性配置), then copy the [complete Notepad task](integrations/dsh-remote-ops/DESKTOP.md#完整示例打开记事本输入并保存) into DSH (guide in Chinese). It opens a new document, enters text and saves through the application UI, then reads the saved file independently over SSH to verify its contents.

## Hot reload after updates

v0.12.3 also supports hosts that reload plugins during package installation. When needed, it first waits for active work and preserves the running state before installing; final activation still waits for idle. Update submission returns immediately while the operation continues in the background. Brief connection gaps recover automatically; persistent failures show the request address and details. **刷新更新状态** reads progress without repeating installation. An installation that has not returned after 10 minutes explicitly reports an unconfirmed result.

Starting with v0.11.0, **设置 → 更新 → 检查并更新** downloads, verifies and installs a newer release, then automatically applies it when work is idle. DSH keeps running. The update view explains waits for conversation activity, terminal waits and independent commands, transfers, browser jobs/runtime installation, and API requests. Browser uploads defer reload until the whole batch finishes or is cancelled, including the gaps between file requests.

The handoff preserves the current conversation and draft, saved settings, live terminal/browser connections, terminal logs, and API authentication and records. No command or request is replayed. Output silence is not treated as proof that a manual terminal command finished: its connection is retained. New connections use the new implementation; existing transports retain the implementation they were created with.

A failed startup restores the previous runtime and exposes **重试应用已安装版本** (retry activation). Running and installed versions remain distinct. Missing host reload APIs or an incompatible runtime state format produce an explicit restart requirement.

**For the first migration from v0.12.2 or earlier, finish active work and install this tgz through DSH plugin management or the CLI.** After CLI installation, if the running version is still old and the page responds, use **重试应用已安装版本** in the update settings to activate the installed package without reinstalling it. Hosts without hot-reload support need a restart. If the old updater is already stuck, check the host installation log and installed version, then restart DSH once after installation completes; do not submit another install. Subsequent compatible updates from the fixed runtime can hot reload. A full restart requires reconnecting terminals and webpages but preserves saved configuration and conversations. Refreshing the browser alone does not update the backend. See the [v0.12.3 acceptance record](docs/testing/dsh-remote-ops-v0.12.3-acceptance.md).

## Remote tab status and close all

The terminal strip exposes **全部关闭** (close all). It closes the current conversation's SSH tabs and their connections captured when clicked, preserving local CMD, saved environments and other conversations. Live connections or known running commands receive one combined confirmation with an active-operation count; disconnected tabs without running commands clear immediately. Failed closures remain visible with a reason. Connections opened during confirmation are excluded from that selection.

| Indicator | Meaning |
| --- | --- |
| Amber ring | Waiting for output, executing an independent command or closing; hover for the specific state and whether the Agent initiated it |
| Green dot | Connected; not proof that a command finished or a business operation succeeded |
| Hollow gray dot | Disconnected without a known running command; received output is retained for inspection or export |

Shapes, text and accessible descriptions accompany the colors; blue still marks the selected tab. Amber is informational and human input remains available. Ordinary keystrokes and new output are not treated as reliably timed command executions.

Closing cancels associated waits and independent commands and requests SSH channel shutdown. Remote process termination remains unconfirmed; commands are not replayed. Closing tabs does not erase retained logs, which remain available through log tools or **更多 → 一键打包本会话全部日志** within the retention limits.

## Windows OpenSSH

Windows desktop and Server use the existing SSH environment, terminal, file and log workspaces. Choose the target platform and server-default, CMD, Windows PowerShell 5.1 or an installed PowerShell 7 in **环境 → 终端环境 → SSH**. **测试** reports authentication, detected system, PTY, SFTP and the host fingerprint separately.

`remote_environment_create/update/test` manages and diagnoses targets. `remote_command_execute` accepts a Windows shell, literal working directory and named PowerShell parameters, and returns exit status and separate error output. Windows independent commands authenticate a separate SSH connection while preserving the visible terminal. SFTP handles drive paths, Unicode and spaces; existing file and multi-terminal log tools remain available.

The package includes the native DSH `remote-ops-windows` skill. See the [Windows guide](integrations/dsh-remote-ops/WINDOWS.md) and [verification matrix](docs/testing/dsh-remote-ops-v0.10.2-acceptance.md). No Agent modification is required.

## Workspace tabs

Terminal, Web, Files and API now form a compact left-aligned group. The blue selection line spans the complete tab button. Narrow panels use smaller padding while retaining labels, background activity badges and arrow / Home / End navigation. Switching preserves workspace contents.

The [staged Windows proposal](docs/proposals/windows-remote-implementation.md) also describes future WinRM work.

## Terminal layout and request diagnostics

- Session tabs, close all, search and the current TXT download share one row, with approximately 32px desktop tabs. All-log ZIP export lives under **更多**; the bottom status bar shows the path, quick commands remain below, and **设置 → 终端** controls the active SSH size.
- Error headings distinguish state refresh, terminal output refresh and plugin update failures. Expand **错误详情** for the request method, redacted URL, HTTP status, stage, timestamp and bounded response preview. Network failures explicitly say that no HTTP response was received.
- Update failures identify the version manifest, SHA256 file or archive, including the actual failed URL. Upstream HTTP status and the plugin endpoint status are labeled separately.
- The same background refresh failure is automatically announced once per DSH/plugin runtime. Dismissing it, switching workspaces or refreshing the page does not repeatedly reopen it. Background retries continue; explicit **刷新状态** still reports its result. Recovery clears the corresponding state error; a new backend runtime enables notifications again.
- Diagnostics redact URL query values and common password, Token, Cookie and Authorization fields. They do not collect request bodies or headers.

For a 404, first identify whether the failed URL is `/api/dsh-remote-ops/state` or an update-source file, then check plugin loading, service routing or the release directory accordingly. Version checks remain manual.

## Workspace layout

- All workspaces share one **设置** entry with general, terminal, browser and update categories. **环境** manages SSH and API environments together, retaining their separate forms and credentials.
- Local CMD and SSH use one consistent terminal tab strip, with a filled background, border and bold text for the active tab. Arrow keys switch terminals. Environments open in a drawer on the left of the plugin workspace, with a persistent close button. Escape closes it and restores focus to the environment entry, retaining terminal and request drafts. The terminal row contains close all, search, current TXT download and **更多** (more). Quick commands start as a compact strip; expand it or open **命令库** to manage saved commands.
- Workspace tabs show unread terminal output, file transfers and browser execution. Viewing the corresponding terminal clears its unread indicator. Transfers show a percentage only when the total is known reliably.
- API results have **响应 / 记录** tabs. Expand JSON nodes and click a field name to copy its JSON Pointer, with selectable text when clipboard access fails. HTTP status uses both color and text; 2xx also says **请检查业务结果**. Large trees render in batches and retain a raw view.
- Workspace/settings switches preserve terminal, browser and API state. Background work continues while hidden browser views suspend frame requests.

## Manual intranet HTTP/HTTPS updates

The current stable release is v0.23.1. It adds a searchable group picker to terminal and API environment forms. [Release notes](docs/releases/dsh-remote-ops-v0.23.1.md)

Open Remote Ops → **设置 → 更新**, save a source, then choose **仅检查版本** (check only) or **检查并更新** (check and install). Choose the default GitHub Release source or an intranet HTTP/HTTPS URL. Clicking a button starts the check; a newer stable version can then be installed. Running and installed versions are shown separately. Compatible updates automatically activate when ongoing work finishes; the view reports the waiting reason and the resulting running version.

Keep `latest.json`, `dsh-remote-ops-v0.23.1.tgz` and `SHA256SUMS-dsh-remote-ops-v0.23.1.txt` in the feed directory. Generate the manifest from the unchanged official release pair:

```sh
node integrations/dsh-remote-ops/scripts/create-update-manifest.mjs ./release/dsh-remote-ops-v0.23.1.tgz
```

The installed package also includes `scripts/create-update-manifest.mjs`. An optional second argument chooses an existing parent directory's `latest.json`, allowing version subdirectories. The script verifies checksum and package identity, refuses a lower version, and writes the manifest atomically. Upload the tgz/checksum first and publish the manifest last. Serve the directory over HTTP/HTTPS. GitHub Release provides the tgz and SHA256 checksum file.

- HTTP(S): use a directly readable directory URL or `latest.json` URL containing the scheme, host and path. All files and redirects must remain on that origin; the server must allow the DSH host to download them directly. Trust internal HTTPS certificates in the DSH Node process.
- Dependencies use the DSH registry, proxy and build-approval configuration. Provide an accessible internal npm registry when needed. The embedded Chromium is prepared from the package. A dedicated browser for independent windows is an optional download.

Verified packages are cached on the DSH host and installed by the current profile's native DSH plugin manager. Source settings live in `$DSH_HOME/remote-ops/update-settings.json` and are shared within that DSH home; installation affects the current profile. Installation errors provide a reason and log location. Failed hot reload restores the previous runtime and allows an explicit activation retry. Follow the activation or restart steps above for the first migration; a full restart does not restore process-local connections or records. The bundled `remote-ops-updates` skill covers configuration, feed generation and diagnostics.

## Saved RESTful environments and execution workspace

- The **API** workspace saves base URLs, groups, common headers, timeout, private CA and login configuration. API targets work without SSH; an optional SSH environment ID links the same device without sharing credentials.
- A single POST login sends username/password as JSON or form and extracts a Token through JSON Pointer or a response header, or stores scoped Cookies. Cookie-to-CSRF-header mapping is supported. Passwords use DSH credentials; configuration stores references. Login sessions are isolated by conversation and remain in memory only.
- UI and Agent requests share visible login/request records, HTTP status, timing, redacted responses, errors and unknown outcomes. Export the current conversation's records as JSON. HTTP 2xx still requires checking the business response.
- The bundled `remote-ops-api` skill guides Agent operations: select a target with `remote_api_environment_list`, manage it with `remote_api_environment_save/delete`, then use exact returned IDs with `remote_api_login`, `remote_api_request` and `remote_api_records`.
- Requests originate on the DSH host. Both `/items` and `items` preserve the base URL's path prefix. No automatic redirects, reauthentication or replay. After a timeout/cancellation with an unknown outcome, query device state before any retry.
- Configuration persists in `$DSH_HOME/remote-ops/api/environments.json`; login state, records and duplicate-ID protection cover only this process's last 100 requests per conversation. Response preview: 128 KiB; request body: 1 MiB. Edits invalidate login; running requests keep their captured target. Switching tabs does not cancel requests.
- Credentials and known authentication values are redacted; business payloads may still contain sensitive data.

## Local CMD commands and directory colors

The terminal follows the DSH light/dark theme with blue commands, teal directories and blue file names. Text contrast protection is enabled by default. Error, warning and success prefixes also receive emphasis; verify outcomes from the actual output. Surrounding plugin controls use host styling.

Commands echoed after a standard prompt now use the same accent, weight and subtle background whether typed manually, sent as a complete Agent command or entered through raw keys. Recognition runs after terminal cursor redraws, so visible edits/backspaces remain readable. No extra command is executed and hidden input is never added to the display.

Standard `dir` rows show directory names in teal and file names in blue, leaving timestamps, sizes and totals unchanged. ANSI backgrounds are preserved; contrast protection adjusts unreadable foreground colors. Common CMD, PowerShell and `user@host` Shell prompts are recognized; custom prompts and formats without type information, such as `dir /b`, are not guessed. Full-screen applications do not receive these semantic colors. **设置 → 终端** can disable them; copied, searched and exported text stays unchanged.

## Reveal environment passwords on demand

The SSH password field in the environment editor has an eye button. It stays masked by default and resolves the currently effective saved credential only on request. Hiding the password or closing the editor/drawer clears the revealed value. Newly typed passwords can also be shown for checking.

Viewing alone never changes the credential: saving other fields preserves it; typing a replacement updates it. Missing configuration, missing credentials and unavailable providers have clear retry/re-entry messages. Revealed values are not written to browser storage, environment listings, diagnostic records or Agent tool results. The bundled environment-management skill describes the user-facing path.

## Terminal copy and paste

Local CMD, SSH, Telnet and Serial terminals share the same copy/paste behavior. Select output and press `Ctrl+C`, or right-click and choose **复制选中内容**. With no selection, `Ctrl+C` remains the terminal interrupt signal. `Ctrl+V` and **粘贴到终端** send clipboard text to the active session; single-line text is sent immediately, while multiline text opens a confirmation dialog before it is submitted.

The context menu also provides **全选输出**. Clipboard data is plain text, without terminal colors or cursor decoration. If browser clipboard permission is unavailable, Remote Ops explains the reason and you can select text manually or type it. Copy/paste does not change Agent tools or add input to retained terminal logs.

## Terminal logs

- The download button beside terminal tabs exports the current terminal as UTF-8 TXT. **更多 → 一键打包本会话全部日志** exports all available conversation logs as ZIP, including retained closed SSH records and the shared local terminal. Each ZIP contains separate transcripts and a `manifest.json` with source, time and coverage metadata.
- `remote_terminal_logs`, `remote_terminal_log_read` and `remote_terminal_log_export` provide discovery, raw-cursor pagination and packaging. The export tool returns SHA256 and an absolute download link for the observed trusted DSH browser origin (or null when unavailable; use the toolbar); the Agent need not copy screen text, read every page or run archive commands.
- The bundled `remote-ops-terminal-logs` skill is automatically discoverable through DSH, with `/remote-ops-terminal-logs` also available. The tgz carries both tools and instructions.
- Retention is process memory: 4 MiB per terminal, trimmed to the latest 3 MiB on overflow; closed records share a 16 MiB / 32-record limit. APIs disclose truncation and evictions. History does not survive restart. Hidden/raw input is not logged separately, but secrets printed by programs can still be present.
- A package accepts at most 32 logs / 32 MiB raw output. Download cache is limited to 10 packages / 32 MiB; links expire after one hour, earlier eviction or host restart. Exports freeze current buffers; later output needs a new export. Progress frames are retained as lines, not a replay of a full-screen application. Independent commands and browser activity are separate records.

## Agent environment management

- `remote_environment_update` updates an existing environment selected by ID or name. It changes only supplied non-null fields, preserving identity, credentials and omitted configuration. Invalid fields and duplicate names reject before writing.
- Bundles `remote-ops-environments` alongside the browser skill through DSH's native skill provider, with automatic discovery and `/remote-ops-environments` invocation.
- Existing SSH connections keep their original settings and stay open. New connections use the updated definition. The list's `passwordRef: "configured"` is a display marker; omit it to preserve credentials. Pass a user-supplied password directly through the environment tools, or use the environment form.
- Agent and frontend share persisted environments. See the [plugin README](integrations/dsh-remote-ops/README.md) for the API and installation contract.

## Interface and interaction

- Terminal, web, files, environments, saved commands and diagnostics share consistent typography, spacing, controls and host-aware light/dark surfaces. Workspace tabs stay at the top; version, diagnostics and comfortable/compact density live under **设置 → 通用**. Updates live under **设置 → 更新**. Density persists in this browser.
- Local CMD and SSH share one tab row with search and export fixed on the right. When tabs overflow, left and right buttons scroll to earlier or later tabs without closing connections; each button is disabled at its boundary. Arrow keys and Home/End select and reveal a terminal. Background output and status refreshes preserve manual scrolling.
- The web workspace prioritizes the address and live page. **设置 → 网页** contains engines and Chromium runtime status. **收藏** manages sites and flows; **操作记录** expands below the live page. Returning to the workspace retains the URL draft and current page.
- Switching an open page between embedded and independent display requires confirmation. Cancel dispatches nothing; confirming reloads the page and may lose unsent form content. Switching cannot be submitted repeatedly while pending.
- File batch actions appear after selection. Upload controls match other buttons, and browser uploads show byte progress. Module switches retain selection, drafts and background jobs; completed transfers still use coalesced directory refreshes.

The left action opens the native DSH right sidebar. Human and Agent input is shared; use native conversation cancellation to stop the Agent.

## Embedded browser and independent windows

Browsers run on the DSH host. Enter an address in Web or call `remote_browser_open`. The embedded Chromium is prepared offline from the plugin package. A dedicated Chromium for independent windows can be downloaded in Web settings.

- Independent windows follow the Windows user's default HTTP(S) browser on the DSH host, supporting installed Chrome / Edge with an isolated plugin profile. Embedded mode still defaults to matching Chromium. Each mode has its own engine preference. Explicit saved-site or tool browser choices take precedence. Unsupported/unavailable defaults report an error instead of silently opening Edge. A remote DSH host's default is separate from the client viewing DSH.
- Prefer an action array for `steps`. Single action objects, a sole `{steps:[...]}` envelope and JSON-encoded versions are accepted. Prefer `{kind,value,name?,frame?}` locator objects for `target`; JSON-encoded locator objects and CSS/XPath strings (`css=#id`, `xpath=//button`, `#id`, `//button`) are accepted. All steps normalize and validate before dispatch. Equivalent requests deduplicate under the same `requestId`.
- Open embedded URLs directly using `remote_browser_open`. After a preparation failure, use `remote_browser_runtime` action `repair` to retry offline. Action `install` downloads full Chromium for a requested dedicated independent window.
- `BROWSER_STEP_INVALID` identifies the field, accepted format and no-dispatch status. Correct the argument instead of repeating an unchanged invalid call; preflight rejection does not reserve the request ID. The bundled `remote-ops-browser` skill describes argument formats and recovery steps. Restart DSH and refresh its webpage after upgrading; verify the current version in **更多设置**.

## Workspaces and interaction

- Environments use a 360px overlay drawer inside the plugin. It fills panels below 480px; panels at least 960px wide can pin it at 320px. Opening and closing the overlay preserves terminal, browser and API instances, the webpage viewport and active recordings. Search, group selection and the list share the drawer. Rows expose Connect/Use and More; editing, testing, deletion and independent SSH connections live in More. Sticky Save/Cancel actions remain available; ordinary drafts persist, while revealed passwords clear on close. Batch management confirms selected names and addresses before deletion, retains failed selections with reasons, and leaves configuration unchanged on cancellation. SSH group menus rename or delete empty groups; API groups are set in the form.
- **终端 / 网页 / 桌面 / 文件 / API** workspace tabs support arrows and Home/End. Environment management opens inside the panel; **设置 → 通用** contains diagnostics and refresh, while **设置 → 更新** handles updates. The native DSH right Sidebar and the main conversation are preserved.
- The module, selected terminal and environment filter recover per conversation after closing/reopening or refreshing. File path/sort/scroll/bookmarks keep their existing persistence. File filters, path drafts and reconciled selections survive module/panel switches within one webpage; a full reload fetches fresh entries and does not restore old selections.
- **设置 → 终端** contains font size, wrapping, highlighting and the active SSH connection size. Search and current transcript export are directly beside the session tabs; **更多** contains independent commands and all-log ZIP export. The path and technical status sit in the bottom status bar. ASCII/SGR logs use a fast parser; cursor control, Unicode and full-screen programs retain the VT model.
- The embedded CSS viewport follows the available Sidebar width and height, like resizing a Chrome window. Pages reflow at their normal font size; wide and long content scrolls inside the webpage. Resizing does not reload the document or clear login state and drafts. Website layout rules remain in effect. Users and Agents share the page; recordings retain browser CSS pixels. After a panel resize, obtain a fresh observation before using refs or coordinates. An in-flight action finishes before the newest size is applied. Save forms before switching display between embedded and independent windows.
- Files add filtering, select-all, Shift range selection and Enter for directories. Narrow panels switch between source A and target B, copy labels identify the destination, and finished transfer history is collapsed. Browser upload/download refers to the browser device, distinct from the DSH host.
- UI independent commands run in the backend and survive closing the result view, switching modules and refreshing DSH Web. Reopening reads the current target's latest job/result. Completed results are memory-only, capped at 32 records and ten minutes; command drafts survive only within the current webpage. DSH restart does not restore/replay commands. A timeout/unknown remote exit never proves process termination.
- Panel-local dialogs replace browser prompts/confirmations, contain Tab and close with Escape/restore focus. The main conversation remains usable. Environment validation and directory retry appear beside the operation; diagnostics show readable event summaries with expandable JSON.

Human and Agent input is shared throughout the conversation.

## Shared web operations

Type a URL in **Web / 网页** and press Enter. No saved site is required. Choose an embedded interactive live view or an independent browser window; the Agent uses the same selected browser through the DSH conversation. Human input remains available during automation.

Use native DSH conversation cancellation to stop the Agent. Later browser steps stop; an already submitted action cannot be undone. Workspace switches, Sidebar closure and DSH page reloads keep backend browser jobs alive.

XPath/CSS/role/label/text/placeholder, iframes, popups, optional saved login/flows, result checks and collapsed operation records are supported. Install Chromium in browser settings or choose installed Edge / Chrome. Independent windows require an interactive desktop shared with DSH. Changing display reloads the pages and preserves login cookies; unsaved forms are not restored. See [Web guide](integrations/dsh-remote-ops/WEB.md).

## Capabilities

- The `Remote Ops` action at the bottom of the DSH Web left sidebar opens the native right Sidebar, preserving the conversation and its draft. Repeated clicks reuse the existing tab. Expanded left-sidebar entries align the icon and label to the left with native host entries; collapsed entries keep a centered icon and Tooltip.
- Four workspace tabs, an in-panel environment view and consolidated utility settings.
- Create, edit, delete, group, and persist SSH environments.
- Multiple SSH terminal tabs with the terminal as the primary workspace.
- A lightweight VT screen model handles ConPTY clears, cursor movement, and carriage-return updates; terminal output is transferred incrementally and remains scrollable to the final line.
- A local CMD terminal starts at `$DSH_HOME/remote-ops` when no SSH session is active; it accepts `ssh` and returns after an SSH child exits.
- Agent tools and the UI read the same terminal stream. Sends return bounded deltas with a stream identity and cursor; echo or silence is not a reason to resend, and silence does not prove completion.
- Terminal status distinguishes output transport, Agent binding, and waiting. History position survives SFTP switches, with a new-output jump and bottom following across resizes.
- Quick-command groups docked below the terminal.
- Complete multiline command submission without short-request splitting.
- SFTP directory listing, file read/write, mkdir, delete, and rename.
- Browser upload batches continue across terminal, SFTP, and plugin panel switches within the same browser page; return to inspect progress or cancel. Closing/reloading the page, unloading the plugin, or stopping DSH may interrupt uploads; inspect completed files before starting a replacement upload.
- Directory refreshes skip historical completions, merge new completions, and serialize requests per pane while retaining entries, scroll position, and selections that still exist.
- Narrow file workspaces switch between source/target and collapse finished history to retain usable file-list height.
- Sequential Multi-SSH tools, Agent diagnostics, and Harness credential references.
- More settings shows the plugin version and supports manual updates from GitHub or HTTP/HTTPS; compatible updates apply automatically after active work finishes.

## Installation

Download the package from the [latest stable release](https://github.com/Ssshake1996/myterm/releases/latest), then run:

```powershell
dsh plugin --profile web add .\dsh-remote-ops-v0.23.1.tgz
dsh web
```

CLI installation must use the same user, DSH_HOME and profile as the running host. After CLI installation, use the activation-only button if the running version remains old. If the old updater is stuck or hot reload is unsupported, restart once after installation completes. Prefer the plugin update dialog for subsequent upgrades, and verify that both running and installed versions show the target version. A full DSH restart does not restore in-memory tasks or connections.

Click `Remote Ops` at the bottom of the left sidebar to open the native right Sidebar while preserving the main conversation. The sidebar entry was verified on DSH `0.2.0-rc.2` and the v0.21.0 MML workspace on DSH `0.2.1-rc.5`. If the entry is missing, check the installation profile, host/plugin versions and whether the old process exited. On narrow screens DSH may present its right Sidebar full screen; collapsing it returns to the original conversation.

Local checks:

```powershell
npm --prefix integrations/dsh-remote-ops ci
npm --prefix integrations/dsh-remote-ops test
npm --prefix integrations/dsh-remote-ops run check
```

## Layout

```text
integrations/dsh-remote-ops/
├─ lib/index.js       # Plugin entry and exports
├─ lib/state/         # Environment, connection, terminal, file and update state
├─ lib/tools.js, routes.js # Agent tools and HTTP routes
├─ lib/client.js      # DSH Web left action and native right Sidebar
├─ cordis.patch.yml   # Official DSH bundle patch
└─ test/               # Unit, client behavior, contract, and smoke regression tests
```

Runtime data is isolated under `$DSH_HOME/remote-ops`:

```text
remote-ops/
├─ environments/<group>/environments.<group>.json
├─ quick-commands/<group>/commands.<group>.json
├─ browser/                 # Sites, flows, display preferences and dedicated profiles
├─ api/environments.json    # API environments and credential references
└─ update-settings.json     # Update source configuration
```

SSH passwords and private keys are never written to JSON. The Sidebar
password field stores the password through Harness credentials and keeps only
the reference in the environment file.

## Release

```powershell
powershell -NoProfile -ExecutionPolicy Bypass `
  -File scripts/release-dsh-remote-ops.ps1 -Version 0.23.1
```

The cross-platform implementation is `scripts/release-dsh-remote-ops.mjs`;
the PowerShell command delegates to it.

```sh
node scripts/release-dsh-remote-ops.mjs 0.23.1
node scripts/release-dsh-remote-ops.mjs 0.23.1 --dry-run
```

Before changing git, the script verifies the package, lockfile, runtime and
client versions, release-note heading, install examples in all four READMEs,
and release examples in the root READMEs. It runs the complete regression gate
(syntax, unit, client behavior, contract, and smoke tests), then packs, commits
the plugin and both root READMEs, tags, and pushes the selected branch. The tag
workflow publishes the GitHub Release; the script downloads the official tgz
and verifies its bytes against the SHA256 file and GitHub digest. Use `--dry-run`
to validate and pack without changing git, or `--no-push` to leave the commit
and tag local. See `docs/testing/dsh-remote-ops-test-plan.md` for the test
matrix and 3080 page acceptance requirements.

Before local packaging, build the desktop runtime on Windows with `powershell -File integrations/dsh-remote-ops/scripts/build-desktop.ps1`, or use the CI-built runtime files. The release workflow recompiles and validates the native runtime on Windows, so a local candidate can have a different digest. Distribute the official Release tgz with its matching SHA256 file.

After uploading both assets, the workflow reads all release pages, selects the highest complete stable plugin version by numeric major/minor/patch, explicitly marks it Latest, and verifies `/releases/latest`. Rerunning an older release keeps the newer version selected. Downloads and updates use the Latest endpoint rather than list position or string sorting.

For handoff and a ready-to-copy prompt for a new development conversation, see
`docs/development-handoff.md` and `docs/prompts/new-development-session.md`.

## Boundary

- DeepSeek Harness owns the Agent Loop, Sessions, Goals, Skills, MCP,
  permissions, and local tools.
- This plugin provides SSH, interactive terminals, SFTP, quick commands,
  Multi-SSH coordination, visible web operations, RESTful APIs, execution records and remote diagnostics.

See the [Chinese plugin guide](integrations/dsh-remote-ops/README.zh-CN.md),
[English plugin guide](integrations/dsh-remote-ops/README.md), and [development
experience record](docs/development-experience.md).
