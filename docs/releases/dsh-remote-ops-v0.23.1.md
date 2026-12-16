# dsh-remote-ops v0.23.1

新建或编辑环境时，点击 **环境分组** 或 **API 分组** 就能选择已有分组。输入关键词可以筛选，支持鼠标选择、方向键和 Enter 确认，Esc 可收起列表。

- 从指定分组新建，表单自动选中该组。从「全部分组」新建，使用「默认分组」，修复终端表单误选首个分组的问题。
- SSH、Telnet 和 Serial 共用终端分组，空分组也可选。API 独立列出已保存 API 环境使用的分组。
- 输入新名称并选择「新建分组」，保存环境时一起创建。取消编辑不会留下空分组。要移动已有环境，点击该行的「更多环境操作 → 编辑」，选择目标分组后保存。

同步更新中英文 README 和随包的环境管理、API 两份 skill。原有分组标识和环境数据无需迁移。

[验收记录与复现步骤](https://github.com/Ssshake1996/myterm/blob/dsh-remote-ops-v0.23.1/docs/testing/dsh-remote-ops-v0.23.1-environment-groups.md)

安装包 SHA256 为 `89fff2caaee9634919c1306bbee635e704aa6306d4ec305decd558063cdddd7e`。
