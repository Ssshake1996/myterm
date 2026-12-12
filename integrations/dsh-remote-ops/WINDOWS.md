# Windows 桌面与 Server：OpenSSH 操作指南

本指南对应 v0.23.0 的 Windows OpenSSH 能力。具体系统、Shell 与认证的验证范围见仓库验收记录。

首次准备远程电脑的 OpenSSH 服务，可按 [桌面指南的一次性配置](DESKTOP.md#远程电脑的一次性配置) 操作。要演示打开软件、输入并保存文件，使用 [完整桌面操作示例](DESKTOP.md#完整示例打开记事本输入并保存)；下文介绍命令行和文件操作。

## 连接环境

目标机器需要已启用的 OpenSSH Server、可连接端口和有权限的账号。插件连接的是该账号的命令行环境；DSH 与目标可以位于不同电脑。Windows 桌面和 Server 使用同一套配置。

1. 打开 **Remote Ops → 环境 → 终端环境 → + 环境**，填写主机、端口和用户名。保留实际账号形式，例如 `HOST\operator` 或管理员提供的域账号，不自动删除前缀。
2. **目标系统**选 Windows，**SSH Shell**选择 CMD、Windows PowerShell 5.1、目标已安装的 PowerShell 7，或服务器默认。
3. 输入密码，或填写 **DSH 主机上**已有私钥文件的路径。如果私钥已加密，填写路径后在 **私钥口令（可选）** 输入解密口令。账号密码和私钥口令分别保存在 DSH 凭据服务中；已保存环境的密码留空表示保留。
4. “连接、编码与主机指纹”可配置连接超时和管理员核对的 `SHA256:...` 指纹。不填指纹时首次连接会记录密钥，后续变化会阻止终端及文件连接。首次记录不代表已独立核验服务器身份。
5. 保存后点击该环境的 **测试**。查看实际系统名称、版本、可用 Shell、PTY、SFTP 和指纹；未通过项会显示失败阶段。测试执行只读系统查询、打开通道，不验证文件写权限。
6. 可以直接在 DSH 对话中指定已保存环境，也可以点击进入环境后手动操作。已有会话保留创建时的环境设置，修改配置后新开连接生效。

服务器默认 Shell 由 OpenSSH 服务配置决定。显式选择 CMD / PowerShell 只影响当前新进程，使用 UTF-8。使用默认 Shell 的遗留编码时，在环境中选择与远端一致的输入/输出编码。外部程序自行输出其他编码仍需按实际程序处理。配置方法参见 [Microsoft OpenSSH Server 文档](https://learn.microsoft.com/en-us/windows-server/administration/openssh/openssh-server-configuration)。

## 让 Agent 操作

在 DSH 主对话中直接说明目标、任务和允许的操作。首次使用时可让 Agent 加载 `/remote-ops-windows`，列出环境并测试目标。确认连接后，无需提前打开终端。

> 用 Remote Ops 在“测试 Windows”上列出 C:\Ops Data\日志 的前 20 个文件，按名称和大小整理，仅读取。

Agent 调用一次 `remote_command_execute` 即可。下例中的环境名和路径需替换成实际值。

```json
{
  "environment": "测试 Windows",
  "requestId": "list-files-01",
  "shell": "windows-powershell",
  "command": "param($folder) Get-ChildItem -LiteralPath $folder -File | Select-Object -First 20 Name,Length",
  "parameters": { "folder": "C:\\Ops Data\\日志" },
  "outputFormat": "json",
  "timeoutSeconds": 30
}
```

- `environment` 填准确的 SSH 环境名或 ID。插件在当前对话新建标签或复用唯一的活动标签。存在多个匹配标签时，通过 `remote_environment_list` 确认目标，用 `session` 替换 `environment`。环境与已连接目标不一致时先核对并重连。
- 按环境执行时，目标系统为 Windows 且 Shell 为服务器默认，独立命令默认使用 Windows PowerShell 5.1。按会话执行保留原会话的 Shell 选择。Windows 独立命令按相同指纹策略单独认证，不继承终端当前目录或临时变量。需要交互、沿用变量或回答提示时，改用 `remote_terminal_send/read/input`。
- **终端 → Agent** 区域显示命令、状态、分开的标准输出和错误输出、退出码与耗时。可收起或切换本对话的记录。文本模式随远端程序输出刷新。JSON 模式等 PowerShell 对象收集完再返回 `data` 数组，避免自行调用 ConvertTo-Json。检查 `jsonError`、`stdoutTruncated` 和 `stderrTruncated`。界面每个流最多预览已保留内容末尾 16,384 个字符。请避免在命令和输出里显示凭据。
- 每次操作使用独立的 `requestId`。同一对话、同一 ID 和相同参数在保留期内共用结果，重复请求标记 `replayed: true`。插件在内存中最多保留 32 条请求，完成后最长保留 10 分钟。记录淘汰或重启后无法据此去重。连接中断、超时或结果未知时先核实目标状态，切勿盲目重复执行。

## 运行远端已经存在的脚本

> 在“测试 Windows”上进入 D:\Ops Data，运行该目录的 report.py，实时显示输出，结束后报告退出码，核对生成的报表文件。

将 `workingDirectory` 设为远端实际目录。执行前确认脚本来源、依赖和执行权限。运行可见软件窗口请使用桌面工作区。

| 文件 | Shell | command | 参数 |
|---|---|---|---|
| BAT | `cmd` | `call "run test.bat"` | 省略 parameters |
| PS1 | `windows-powershell` | `param($path) & $path` | `{"path":"./run test.ps1"}` |
| Python | `windows-powershell` | `param($path) & python.exe -u $path` | `{"path":"./report.py"}` |

`parameters` 使用对象，可包含字符串、数字、布尔值、空值或这些值的数组；通过标准输入传递，不拼接到启动命令。CMD 的 `command` 是完整批处理脚本，使用批处理百分号、脱字符规则；传任意路径或文本时优先选择 PowerShell 命名参数。CMD 临时脚本在正常结束时删除；异常断连可能留下临时文件。

读取 `status`、`exitCode`、`stdout`、`stderr` 并确认业务结果。终端回显、空闲提示与 HTTP/SSH 传输成功都不是命令成功证明。停止 DSH 对话会取消该轮等待并尝试关闭通道，`terminationConfirmed: false` 表示尚不能确认远端进程停止，先查询实际状态再决定后续操作。

## 文件与日志

- 在 **文件**中选择同一 SSH 环境，使用实际盘符根目录，例如 `C:/`、`D:/`，或服务端返回的 `/C:/...` 路径。可处理中文、空格和括号；`C:folder` 是依赖工作目录的路径，应改用绝对路径。
- 上传、下载、重命名、目录创建沿用原入口和工具。覆盖需要明确选择；遇到权限或目录类型错误会报告失败。二进制传输后可让 Agent 在两端计算 SHA256 核对。
- 当前终端使用 TXT 导出；多终端使用 **更多 → 一键打包本会话全部日志**，或让 Agent 调用 `remote_terminal_logs` 和 `remote_terminal_log_export`。日志是保留的终端流，独立 exec 的结果另外返回，不混写成终端回显。

## 诊断顺序

| 阶段 | 需要核对的实际信息 |
| --- | --- |
| connection | 主机、端口、超时、OpenSSH 服务与网络连接 |
| host-key | 管理员提供的指纹与返回的差异，确认后才更新固定值 |
| authentication | 账号形式、密码或密钥、服务端账号授权 |
| platform / shell | 返回的系统事实、PowerShell 可用性、所选 Shell 是否安装 |
| sftp / sftp-path | SFTP 子系统、当前账号可访问路径、通道错误 |
| 独立命令 | 原始退出码及两条输出流；不因无回显自动重放 |

Windows `3221225794`（`0xC0000142`）表示 [DLL 初始化失败](https://winprotocoldoc.z19.web.core.windows.net/MS-ERREF/%5BMS-ERREF%5D.pdf)；它不是已成功执行的脚本结果。记录实际 Shell、OpenSSH 版本和服务端日志。SFTP 仅对这一启动失败在发送文件请求前再尝试一次，重复失败仍报错；命令和文件变更不自动重放。

需要打开软件窗口、点击按钮或填写图形界面时，使用插件“桌面”工作区与 `remote-ops-desktop` skill，详见 [Windows 桌面指南](DESKTOP.md)。命令行巡检、脚本和文件处理继续使用上述 OpenSSH 工具。WinRM 的执行记录和对象结果展示见仓库分阶段设计。
