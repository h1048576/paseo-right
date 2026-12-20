import type { PluginClientContext } from "@getpaseo/plugin/client";
import { OVERVIEW_ICON, OVERVIEW_TITLE, OverviewPanel } from "./client/OverviewPanel";
import { installSidebar, toggleSidebar } from "./client/sidebar";

export default function contribute(client: PluginClientContext) {
  const removePanel = client.addAgentPanel({
    id: "overview",
    title: OVERVIEW_TITLE,
    icon: OVERVIEW_ICON,
    // One tab for the workspace, always in a pane of its own: it shows whichever session is current.
    identity: () => "overview",
    locations: ["workspace"],
    Component: OverviewPanel,
  });
  const removeCommand = client.addCommandCenterItem({
    id: "open-overview",
    title: "在右侧显示会话概览",
    icon: OVERVIEW_ICON,
    keywords: ["session", "overview", "context", "path", "会话", "概览", "上下文", "路径"],
    context: "agent",
    onSelect({ workspaceLayout }) {
      toggleSidebar(workspaceLayout.workspaceId);
    },
  });
  const removeSidebar = installSidebar(client);
  return () => {
    removeSidebar();
    removeCommand();
    removePanel();
  };
}
