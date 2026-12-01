# dsh-remote-ops v0.21.0

在 **终端 → 环境 → 终端环境** 中选择 SSH 或 Telnet，将 **命令模式** 设为 **MML**。保存后打开连接，用户和 Agent 即可在同一终端执行设备命令，查看原始回显和业务返回码。

- 设备以 `RETCODE` 返回业务码、以独立的 `--- END` 行结束响应时，可使用内置模板。也可以按设备回显配置结束提示符、成功码、分页和通知规则。
- 人工和 Agent 同时提交的命令按顺序发送。停止对话或等待超时后，已发出的命令标记为“结果未确认”。迟到回包更新原命令的回执，插件不会自动重发。
- 随包 `remote-ops-mml` skill 说明了如何管理环境、发送命令、按命令 ID 读取分页或迟到响应，以及导出终端日志。[MML 使用说明](https://github.com/Ssshake1996/myterm/blob/dsh-remote-ops-v0.21.0/integrations/dsh-remote-ops/MML.md)

验证涵盖 583 项回归测试、冒烟测试和 6 组真实 DSH 0.2.1-rc.5 验收。SSH 和 Telnet 的设备端使用本机测试服务，具体厂商设备仍需按其实际回显验证。[验收记录](https://github.com/Ssshake1996/myterm/blob/dsh-remote-ops-v0.21.0/docs/testing/dsh-remote-ops-v0.21.0-mml.md)

安装包 SHA256 为 `66f12b7d79dadb80a01d5bcfa2099561a2205b6c1c159b8df36aac61f605781b`。
