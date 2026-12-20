# paseo-right

Paseo 插件：在 paseo app 右侧的资源管理器边栏里显示当前会话的概览，只有两行，样式参考 T3Code：

- **当前路径**：会话的工作目录。点击在文件资源管理器中打开，右侧的下拉箭头里有「复制路径」，以及工作区目录、项目根目录（仅当会话不在这两个目录时出现）。
- **上下文**：上下文窗口的用量条，`已用 / 窗口`，例如 `19k / 1m`。70% 起变黄，90% 起变红。

## 打开方式

- 工作区标题栏右侧的概览按钮，只有图标，悬停提示是「会话概览」。按一次在右侧打开，概览正在右侧显示时再按一次收起边栏。工作区里没有打开的会话时按钮隐藏。
- Command Center（Ctrl+K）里的「在右侧显示会话概览」。

每个会话一个「概览」标签页，标签标题是「概览 · 会话标题」。

## 安装

```powershell
paseo plugin install I:\code\github\paseo-right
paseo plugin reload paseo-right
```

要求 Paseo >= 0.21.6。

## 工作方式

- 面板通过 `addAgentPanel` 注册，位置是 `explorer` 和 `workspace`，所以默认在右侧边栏，也可以拖到主窗格。
- 路径来自 `useAgent` 缓存的 `cwd`。
- 上下文用量来自 agent 快照的 `lastUsage.contextWindowUsedTokens` 与 `contextWindowMaxTokens`。`useAgent` 的快照不含用量，所以面板按工作区订阅 daemon 的 agent 更新流（同一工作区的多个面板共用一个订阅），并在流建立后读一次完整快照。
- 「在文件资源管理器中打开」走插件 RPC `paseo-right.reveal-path`。daemon 端按 `agentId` 解析出真实目录，再用系统命令打开：Windows `explorer.exe`、macOS `open`、Linux `xdg-open`。客户端不传路径，路径不经 shell。目录在 daemon 所在的机器上打开。

## 开发

```powershell
npm install
npm run typecheck
paseo plugin reload paseo-right
```

`node scripts/make-icon.mjs` 重新生成 `assets/icon.png`。
