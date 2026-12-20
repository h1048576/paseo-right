import type { PluginClientContext } from "@getpaseo/plugin/client";
import { installHeaderButtons } from "./client/headerButtons";
import { toggleOverview } from "./client/layout";
import { OVERVIEW_TITLE, OverviewPanel } from "./client/OverviewPanel";

export default function contribute(client: PluginClientContext) {
  const removePanel = client.addAgentPanel({
    id: "overview",
    title: OVERVIEW_TITLE,
    icon: "PanelRight",
    locations: ["explorer", "workspace"],
    minWidth: 260,
    Component: OverviewPanel,
  });
  const removeCommand = client.addCommandCenterItem({
    id: "open-overview",
    title: "在右侧显示会话概览",
    icon: "PanelRight",
    keywords: ["session", "overview", "context", "path", "会话", "概览", "上下文", "路径"],
    context: "agent",
    onSelect({ agent, workspaceLayout }) {
      toggleOverview(workspaceLayout, agent.id);
    },
  });
  const removeButtons = installHeaderButtons(client);
  return () => {
    removeButtons();
    removeCommand();
    removePanel();
  };
}
