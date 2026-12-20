# paseo-right

Paseo 插件：在 paseo app 右侧显示当前会话的概览，只有两行，样式参考 T3Code。它有自己的侧边栏，不占原生资源管理器的标签页：

- **当前路径**：会话的工作目录。点击在文件资源管理器中打开。右侧的下拉箭头里还可以用 Cursor、VS Code 打开（只列出 daemon 所在机器上装了的），以及「复制路径」、工作区目录、项目根目录（仅当会话不在这两个目录时出现）。
- **上下文**：上下文窗口的用量条，`已用 / 窗口`，例如 `19K / 1M`。70% 起变黄，90% 起变红。

## 打开方式

- 侧边栏是主区域最右侧的一个独立窗格，新建时占主区域宽度的 15%。原生资源管理器打开时排在它右边。
- 新建或切换会话时，侧边栏自动展开并跟随当前会话。点击聊天区不会收起侧边栏。手动关闭后，当前会话保持关闭，切到其他会话时再自动展开。
- 工作区标题栏右侧的概览按钮，只有图标，悬停提示是「会话概览」。侧边栏显示时再按一次收起。工作区里没有打开的会话时按钮隐藏。
- Command Center（Ctrl+K）里的「在右侧显示会话概览」。

每个工作区共用一个概览面板。概览独占窗格时隐藏标签栏。

## 安装

```powershell
paseo plugin install I:\code\github\paseo-right
paseo plugin reload paseo-right
```

要求 Paseo >= 0.21.6。

## 工作方式

- 面板通过 `addWorkspacePanel` 注册，草稿和正式会话共用同一个面板。
- 侧边栏用 `layout.open` 的 `split` 放置创建：目标是最右边的主动窗格，`side: "right"`，`size: 0.15`。Paseo 的根布局是「主区域、资源管理器」两列，所以新窗格总在资源管理器左边。
- `client/sidebar.ts` 在工作区布局变化和标题栏按钮挂载时同步概览。紧凑布局下不会自动展开。
- 路径来自 `useAgent` 缓存的 `cwd`。
- 上下文用量来自 agent 快照的 `lastUsage.contextWindowUsedTokens` 与 `contextWindowMaxTokens`。`useAgent` 的快照不含用量，所以面板按工作区订阅 daemon 的 agent 更新流（同一工作区的多个面板共用一个订阅），并在流建立后读一次完整快照。
- 「在文件资源管理器中打开」走插件 RPC `paseo-right.reveal-path`，`app` 选用什么打开：`files`（默认）、`cursor`、`vscode`。daemon 端按 `agentId` 解析出真实目录，再启动对应的程序：Windows `explorer.exe`、macOS `open`、Linux `xdg-open`，或编辑器的可执行文件。编辑器按安装路径（Windows）或 PATH 查找，`paseo-right.list-open-apps` 返回找到的。客户端不传路径，路径不经 shell。目录在 daemon 所在的机器上打开，所以列出的编辑器也是那台机器上的。

## 开发

```powershell
npm install
npm run typecheck
paseo plugin reload paseo-right
```

`node scripts/make-icon.mjs` 重新生成 `assets/icon.png`。
