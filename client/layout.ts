import type { PluginLayoutTab, PluginTabPlacement, PluginWorkspaceLayoutState } from "@getpaseo/plugin/client";
import { LEGACY_ID, SIDEBAR_ID } from "./panel";

export const OVERVIEW_SHARE = 0.15;

export interface SidebarLayout {
  readonly sessionId: string | null;
  readonly agentId: string | null;
  readonly tab: PluginLayoutTab | null;
  readonly standalone: boolean;
  readonly strays: readonly string[] | undefined;
  readonly focusedPaneId: string | null;
  readonly lastPaneId: string | null;
}

/** Resolve the focused chat first, then active chats in pane order, then any open chat. */
export function readSidebar(state: PluginWorkspaceLayoutState): SidebarLayout {
  let tab: PluginLayoutTab | null = null;
  let standalone = false;
  let strays: string[] | undefined;
  let lastPaneId: string | null = null;
  let current: PluginLayoutTab | undefined;
  let first: PluginLayoutTab | undefined;
  let chats: Map<string, PluginLayoutTab> | undefined;

  for (const item of state.tabs) {
    if (item.panelId === SIDEBAR_ID || item.panelId === LEGACY_ID) {
      const pane = item.panelId === SIDEBAR_ID && !tab && state.panes.find((p) => p.id === item.paneId);
      if (pane && pane.kind === "main") {
        tab = item;
        standalone = pane.tabIds.length === 1;
      } else {
        (strays ??= []).push(item.id);
      }
    } else if (!current && (item.panelId === "paseo/agent" || item.panelId === "paseo/draft")) {
      if (item.id === state.focusedTabId) current = item;
      else if (item.paneId) (chats ??= new Map()).set(item.id, item);
    }
  }
  for (const pane of state.panes) {
    if (pane.kind !== "main") continue;
    lastPaneId = pane.id;
    if (current || !chats) continue;
    if (pane.activeTabId) current = chats.get(pane.activeTabId);
    if (!current && !first) {
      for (const id of pane.tabIds) {
        first = chats.get(id);
        if (first) break;
      }
    }
  }
  current ??= first;
  const agentId = typeof current?.params.agentId === "string" ? current.params.agentId : null;
  const sessionId = current?.panelId === "paseo/draft" ? current.id : agentId;
  return { sessionId, agentId, tab, standalone, strays, focusedPaneId: state.focusedPaneId, lastPaneId };
}

export function overviewPlacement({ lastPaneId }: SidebarLayout): PluginTabPlacement | null {
  return lastPaneId ? { type: "split", paneId: lastPaneId, side: "right", size: OVERVIEW_SHARE } : null;
}
