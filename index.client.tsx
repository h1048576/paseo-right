import type { PluginButtonIconProps, PluginClientContext } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { useEffect } from "react";
import { OverviewPanel } from "./client/OverviewPanel";
import { OVERVIEW_ICON, OVERVIEW_PANEL, OVERVIEW_TITLE } from "./client/panel";
import { installSidebar, noteHeaderShown, toggleSidebar } from "./client/sidebar";

/** Its mounting is how the sidebar learns that this workspace is on screen, and on how wide a layout. */
function HeaderIcon({ workspaceId, layout, size, color }: PluginButtonIconProps) {
  useEffect(() => noteHeaderShown(workspaceId, layout.compact), [workspaceId, layout.compact]);
  return <Icon name={OVERVIEW_ICON} size={size} color={color} />;
}

export default function contribute(client: PluginClientContext) {
  const removePanel = client.addAgentPanel({
    id: OVERVIEW_PANEL,
    title: OVERVIEW_TITLE,
    icon: OVERVIEW_ICON,
    // One tab for the workspace, always in a pane of its own: it shows whichever session is current.
    identity: () => OVERVIEW_PANEL,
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
  const removeSidebar = installSidebar(client, HeaderIcon);
  return () => {
    removeSidebar();
    removeCommand();
    removePanel();
  };
}
