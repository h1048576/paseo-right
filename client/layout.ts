import type { PluginLayoutTab, PluginTabPlacement, PluginWorkspaceLayoutState } from "@getpaseo/plugin/client";

const AGENT_PANEL = "paseo/agent";

/** The sidebar's share of the main area when its pane is first created. */
export const OVERVIEW_SHARE = 0.15;

/** This plugin's panel as the layout names it, `<plugin id>/overview`. The panel corrects it once mounted. */
let overviewPanelId = "paseo-right/overview";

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

function inMainArea(state: PluginWorkspaceLayoutState, tab: PluginLayoutTab): boolean {
  return tab.paneId !== null && state.panes.some((pane) => pane.id === tab.paneId && pane.kind === "main");
}

/** The sidebar: the overview's tab, when one is open in a pane of the main area. */
export function overviewTab(state: PluginWorkspaceLayoutState): PluginLayoutTab | null {
  return state.tabs.find((tab) => tab.panelId === overviewPanelId && inMainArea(state, tab)) ?? null;
}

/** Overview tabs that are not the sidebar. Earlier versions left them in the Explorer, one per session. */
export function strayOverviewTabs(state: PluginWorkspaceLayoutState): readonly PluginLayoutTab[] {
  const sidebar = overviewTab(state);
  return state.tabs.filter((tab) => tab.panelId === overviewPanelId && tab !== sidebar);
}

/** A new pane at the right end of the main area, which keeps it before the Explorer. */
export function overviewPlacement(state: PluginWorkspaceLayoutState): PluginTabPlacement | null {
  const mainPanes = state.panes.filter((pane) => pane.kind === "main");
  const last = mainPanes[mainPanes.length - 1];
  return last ? { type: "split", paneId: last.id, side: "right", size: OVERVIEW_SHARE } : null;
}
