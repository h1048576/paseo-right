import type { PluginLayoutTab, PluginWorkspaceLayout, PluginWorkspaceLayoutState } from "@getpaseo/plugin/client";

const AGENT_PANEL = "paseo/agent";

/** This plugin's panel as the layout names it, `<plugin id>/overview`. The panel reports it once mounted. */
let overviewPanelId: string | null = null;

export function rememberOverviewPanel(panelId: string): void {
  overviewPanelId = panelId;
}

function agentIdOf(tab: PluginLayoutTab | undefined): string | null {
  if (!tab || (tab.panelId !== AGENT_PANEL && tab.panelId !== overviewPanelId)) return null;
  const { agentId } = tab.params;
  return typeof agentId === "string" ? agentId : null;
}

/** The session the user is looking at: the focused agent chat, else the first one open in this workspace. */
export function currentAgentId(state: PluginWorkspaceLayoutState): string | null {
  const focused = agentIdOf(state.tabs.find((tab) => tab.id === state.focusedTabId));
  if (focused) return focused;
  const mainPanes = state.panes.filter((pane) => pane.kind === "main");
  for (const pane of mainPanes) {
    const active = agentIdOf(state.tabs.find((tab) => tab.id === pane.activeTabId));
    if (active) return active;
  }
  const paneIds = new Set(mainPanes.map((pane) => pane.id));
  const open = state.tabs.find((tab) => tab.paneId !== null && paneIds.has(tab.paneId) && agentIdOf(tab) !== null);
  return agentIdOf(open);
}

/** Shows the session's overview in the Explorer. Pressing again while it is what the Explorer shows puts the sidebar away. */
export function toggleOverview(layout: PluginWorkspaceLayout, agentId: string): void {
  const state = layout.get();
  const explorer = state.panes.find((pane) => pane.kind === "explorer");
  const shown = explorer ? state.tabs.find((tab) => tab.id === explorer.activeTabId) : undefined;
  if (shown && shown.panelId === overviewPanelId && shown.params.agentId === agentId) {
    layout.explorer.hide();
    return;
  }
  layout.open({ panelId: overviewPanelId ?? "overview", params: { agentId } }, { placement: { type: "explorer" } });
}
