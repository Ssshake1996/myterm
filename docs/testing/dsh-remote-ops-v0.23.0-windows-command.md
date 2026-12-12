# Remote Ops v0.23.0 按环境执行 Windows 命令

## 本机验收

使用 Windows 11 家庭版（22631）、Node.js 24.11.1、DSH 0.2.1-rc.5 的独立 Web 配置和 Chrome。Windows OpenSSH 使用微软签名的测试程序、一次性密钥和回环地址上的随机端口。没有修改日常 DSH 配置、系统 SSH 服务或 Agent。

- `npm run check` 通过 597 项测试，跳过 0 项，冒烟测试通过。覆盖新建与复用标签、同名目标、多标签、外部对话、连接期间编辑、并发重复请求、请求冲突、UTF-8 跨段、断线、无退出码、JSON 无效和截断。
- `test/windows-ssh-live.mjs` 通过 14 个阶段。真实执行 CMD、Windows PowerShell 5.1、BAT、PS1 和 Python 文件。验证包含空格及中文的工作目录、执行期间可读取输出、主机指纹、取消、日志、SFTP 和跨盘访问。本机 SSH 的可用 Shell 列表没有 PowerShell 7。
- `e2e/runner/windows-native.mjs` 通过 8 组验收。真实 DSH 从 tgz 安装，验证 6 个随包 skill 经宿主注册表加载。测试模型服务确定性地发出工具请求，主流程收到 15 个工具结果。验证直接按环境执行、命令结束前查看首段输出、复用请求结果、JSON 数组、命令折叠及切换、窄屏、跨对话隔离、手动输入与批量关闭。页面脚本报错 0 条。

测试中连接的目标为本机隔离服务。测试没有覆盖用户内网设备、不同模型的自主选工具能力或所有认证与组策略组合。Windows Server 结果以对应提交的 Windows OpenSSH acceptance 工作流为准。

## 复现

准备 Windows、Chrome、Node.js、pnpm、DSH CLI、微软 OpenSSH 测试二进制和本次安装包。使用测试账号和新输出目录，先安装项目依赖、按仓库 Windows 工作流构建桌面运行时，再在仓库根目录运行下列命令。环境变量 `WINDOWS_OPENSSH_BIN` 指向含 sshd.exe 的目录，`DSH_CLI` 指向宿主 lib/bin.js，`WINDOWS_SSH_TEST_PYTHON` 可指向同一 Windows 主机上的 Python 解释器。

```powershell
npm run check --prefix integrations/dsh-remote-ops
$run = Join-Path $PWD ("output/windows-command-" + [guid]::NewGuid().ToString("N"))
$env:WINDOWS_SSH_OUTPUT = Join-Path $run "ssh"
$env:WINDOWS_NATIVE_OUTPUT = Join-Path $run "native"
node integrations/dsh-remote-ops/test/windows-ssh-live.mjs
node e2e/runner/windows-native.mjs .\dsh-remote-ops-v0.23.0.tgz
```

两个输出目录分别保留 `evidence.json`。核对安装包摘要、版本、步骤结果和 `windows-live.png`，确保出现第一段标准输出时命令仍在执行。使用 `windows-narrow.png` 核对 390 像素宽的终端布局。测试目录含本机路径和临时配置，勿随安装包发布。
