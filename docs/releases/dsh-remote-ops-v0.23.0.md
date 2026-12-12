# dsh-remote-ops v0.23.0

保存 Windows SSH 环境后，在 DSH 对话里说“用测试 Windows 查询 C 盘剩余空间和 Spooler 服务状态，只读并报告结果”。Agent 可以直接通过 Remote Ops 执行，无需用户先打开终端。

- **按环境执行**   `remote_command_execute` 接受准确的 SSH 环境名或 ID，自动打开或复用当前对话的唯一连接标签。原有 `session` 调用保留，多个标签时可精确选择。
- **查看运行过程**   终端新增可收起的 Agent 区域，展示文本输出、错误、状态、退出码和耗时。独立命令使用单独的 Windows SSH 连接，保留交互终端的输入和目录。
- **脚本和结果**   支持指定工作目录运行 CMD、PowerShell、BAT、PS1 和 Python。远端需具备相应解释器和权限。PowerShell 支持将对象作为 JSON 数组返回。随包 skill 包含参数和示例。
- **重复请求与中断**   同一对话可用相同的 `requestId` 和参数复用仍在内存中的结果。最多保留 32 条，完成后最长保留 10 分钟。结果未知时先检查远端状态，插件不会自动重发。

[Windows 配置与用法](https://github.com/Ssshake1996/myterm/blob/dsh-remote-ops-v0.23.0/integrations/dsh-remote-ops/WINDOWS.md)

[验收记录与复现步骤](https://github.com/Ssshake1996/myterm/blob/dsh-remote-ops-v0.23.0/docs/testing/dsh-remote-ops-v0.23.0-windows-command.md)

安装包 SHA256 为 `e58a3e56c61343ce9771ac2fba909eef43721fc4b79687a174820ea0dc7675f3`。
