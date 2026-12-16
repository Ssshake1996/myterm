# Remote Ops v0.23.1 环境分组选取验收

## 验收范围

Windows 上使用 DSH 0.2.1-rc.5 的独立 Web 配置，通过 DSH CLI 安装候选包，在 Chrome 中实际打开 Remote Ops 右侧栏。已安装版本和状态接口返回的运行版本均为 `0.23.1`。安装包 SHA256 为 `89fff2caaee9634919c1306bbee635e704aa6306d4ec305decd558063cdddd7e`。

| 检查 | 结果 |
| --- | --- |
| 从指定组和全部分组新建 | 前者预选指定组，后者预选默认分组。空组可选，取消新建后未产生分组。 |
| SSH、Telnet、Serial | SSH 鼠标选择，Telnet 表单内新增，Serial 搜索后用方向键和 Enter 选中已有分组，均能保存。 |
| 环境改组 | 在筛选状态下将 SSH 环境从 A 机房移至 B 机房，保存后可在目标组看到该环境。 |
| 长列表 | 新增 8 个空组后，打开列表可自动滚动到选中项，输入部分名称可找到前面的空组。 |
| API | API 和终端分开列出分组，独立验证预选、新建、默认分组和编辑后移动。 |
| 刷新与窄窗口 | 1280 × 900 创建，刷新后在 390 × 844 窗口复核终端和 API 归属，选项可点击。未捕获页面脚本异常。 |

首次实测发现，非交互元素上的指针按下会导致 DSH 将焦点移回面板，点击前下拉列表已经消失。改为用按钮承载选项并保留输入焦点后，重新打包、全新安装并通过上述检查。

本机 `npm run check` 通过 602 项测试（桌面 14、单元 428、客户端 148、契约 12）和冒烟测试。UI 静态检查通过 14 项，有 1 条可选 Codex manifest 提示。此处验证限于环境表单、持久化及回显，使用测试名称和保留网址，未发起远端连接、API 请求或模型调用，未改动日常 DSH 实例。

## 复现

使用已安装 Chrome、DSH 和插件依赖的 Windows 开发环境。在仓库根目录执行以下 PowerShell 命令，将 `DSH_CLI` 指向本机 DSH 入口。

```powershell
npm run check --prefix integrations/dsh-remote-ops
$env:DSH_CLI = Join-Path (npm root -g) '@deepseek-ai/dsh/lib/bin.js'
$env:GROUP_TEST_OUTPUT = Join-Path $PWD "output/playwright/groups-$(Get-Date -Format yyyyMMdd-HHmmss)"
node e2e/runner/environment-groups-native.mjs .\dsh-remote-ops-v0.23.1.tgz
```

脚本自动创建隔离的 DSH_HOME，输出 `evidence.json`、终端与 API 分组截图和窄窗口截图，完成后关闭测试浏览器及宿主进程。
