# paseo-right

Paseo 插件：在 paseo app 右侧显示当前会话的概览，只有两行，样式参考 T3Code。它有自己的侧边栏，不占原生资源管理器的标签页：

- **当前路径**：会话的工作目录。点击在文件资源管理器中打开。右侧的下拉箭头里还可以用 Cursor、VS Code、Zed、GoLand 打开（只列出 daemon 所在机器上装了的），以及「复制路径」、工作区目录、项目根目录（仅当会话不在这两个目录时出现）。
- **上下文**：上下文窗口的用量条，`已用 / 窗口`，例如 `19k / 1m`。70% 起变黄，90% 起变红。
- **图钉**：右上角，默认固定。

## 打开方式

- 侧边栏是主区域最右侧的一个独立窗格，新建时占主区域宽度的 15%。原生资源管理器打开时排在它右边。
- 固定时，每个工作区的侧边栏对所有会话自动打开，并跟随当前会话：切换会话时内容原地换成新会话，不会多出标签页。手动关掉后，它在这个会话里保持关闭，切到别的会话再自动打开。
- 取消固定后，侧边栏成为临时查看：按按钮才出现，焦点离开就收起，切换会话也不自动打开。
- 工作区标题栏右侧的概览按钮，只有图标，悬停提示是「会话概览」。侧边栏显示时再按一次收起。工作区里没有打开的会话时按钮隐藏。
- Command Center（Ctrl+K）里的「在右侧显示会话概览」。

每个工作区一个「概览」标签页，标题就是「概览」。

## 安装

```powershell
paseo plugin install I:\code\github\paseo-right
paseo plugin reload paseo-right
```

要求 Paseo >= 0.21.6。

## 工作方式

- 面板通过 `addAgentPanel` 注册，`locations` 只有 `workspace`，`identity` 返回固定值，所以每个工作区只有一个「概览」标签页：`layout.open` 带着新的 `agentId` 时，原地把 `params` 换掉。早先版本留在资源管理器里的「概览」标签页会被关掉。
- 侧边栏用 `layout.open` 的 `split` 放置创建：目标是最右边的主动窗格，`side: "right"`，`size: 0.15`。Paseo 的根布局是「主区域、资源管理器」两列，所以新窗格总在资源管理器左边。
- 打开与收起由 `client/sidebar.ts` 决定，每次布局或固定状态变化时对齐一次。触发时机有两个：工作区布局变化，以及标题栏按钮的图标组件挂载。图标组件拿得到 `layout.compact`，所以紧凑布局不会自动打开。宿主对不在屏幕上的工作区的布局命令是空操作，所以每个工作区在出现时才打开。
- 固定状态存在 `localStorage` 的 `paseo-right:pinned` 里，没有记录时视为固定。
- 路径来自 `useAgent` 缓存的 `cwd`。
- 上下文用量来自 agent 快照的 `lastUsage.contextWindowUsedTokens` 与 `contextWindowMaxTokens`。`useAgent` 的快照不含用量，所以面板按工作区订阅 daemon 的 agent 更新流（同一工作区的多个面板共用一个订阅），并在流建立后读一次完整快照。
- 「在文件资源管理器中打开」走插件 RPC `paseo-right.reveal-path`，`app` 选用什么打开：`files`（默认）、`cursor`、`vscode`、`zed`、`goland`。daemon 端按 `agentId` 解析出真实目录，再启动对应的程序：Windows `explorer.exe`、macOS `open`、Linux `xdg-open`，或编辑器的可执行文件。编辑器按安装路径（Windows）或 PATH 查找，`paseo-right.list-open-apps` 返回找到的。客户端不传路径，路径不经 shell。目录在 daemon 所在的机器上打开，所以列出的编辑器也是那台机器上的。

## 开发

```powershell
npm install
npm run typecheck
paseo plugin reload paseo-right
```

`node scripts/make-icon.mjs` 重新生成 `assets/icon.png`。
