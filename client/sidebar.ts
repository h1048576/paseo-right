import { useCallback, useSyncExternalStore, type ComponentType } from "react";
import type {
  PluginButtonIconProps,
  PluginButtonRegistration,
  PluginClientContext,
  PluginWorkspaceLayout,
} from "@getpaseo/plugin/client";
import { overviewPlacement, readSidebar, type SidebarLayout } from "./layout";
import { OVERVIEW_PANEL } from "./panel";
import { isPinned, resetPeek, subscribePinned } from "./pin";

interface Workspace {
  readonly layout: PluginWorkspaceLayout;
  readonly registration: PluginButtonRegistration;
  stopLayout: () => void;
  visible: boolean;
  wide: boolean;
  opening: boolean;
  awaitingFocus: boolean;
  wasOpen: boolean;
  view: SidebarView;
  dismissedFor: string | null;
}

const workspaces = new Map<string, Workspace>();

type SidebarView = Pick<SidebarLayout, "sessionId" | "agentId" | "standalone">;
const listeners = new Map<string, Set<() => void>>();

export function useSidebarView(workspaceId: string) {
  const subscribe = useCallback((listener: () => void) => {
    let group = listeners.get(workspaceId);
    if (!group) {
      group = new Set();
      listeners.set(workspaceId, group);
    }
    group.add(listener);
    return () => {
      group.delete(listener);
      if (!group.size) listeners.delete(workspaceId);
    };
  }, [workspaceId]);
  const read = () => workspaces.get(workspaceId)?.view;
  return useSyncExternalStore(subscribe, read, read);
}

function openSidebar(workspace: Workspace, state: SidebarLayout, intent: "reveal" | "background"): void {
  // Paseo publishes the empty split synchronously, before inserting the tab.
  if (workspace.opening || !state.sessionId || state.tab) return;
  const placement = overviewPlacement(state);
  if (!placement) return;
  workspace.opening = true;
  workspace.awaitingFocus = intent === "reveal";
  try {
    workspace.layout.open({ panelId: OVERVIEW_PANEL }, { placement, intent });
  } catch {
    workspace.awaitingFocus = false;
  } finally {
    workspace.opening = false;
  }
}

function closeOverview(workspace: Workspace, tabId: string): void {
  try {
    // Closing the last tab collapses its split. closePane would ask to close every tab.
    workspace.layout.close(tabId);
  } catch {
    // The workspace may already be gone.
  }
}

function sync(workspace: Workspace, state = readSidebar(workspace.layout.get())): void {
  const { sessionId, agentId, standalone, tab, strays } = state;
  const workspaceId = workspace.layout.workspaceId;
  if (workspace.visible !== (sessionId !== null)) {
    workspace.visible = sessionId !== null;
    workspace.registration.update({ visible: workspace.visible });
  }
  const previous = workspace.view;
  if (previous.sessionId !== sessionId) {
    workspace.dismissedFor = null;
    workspace.awaitingFocus = false;
    resetPeek(workspaceId);
  } else if (workspace.wasOpen && !tab) {
    workspace.dismissedFor = sessionId;
  }
  workspace.wasOpen = !!tab;
  if (previous.sessionId !== sessionId || previous.agentId !== agentId || previous.standalone !== standalone) {
    workspace.view = { sessionId, agentId, standalone };
    listeners.get(workspaceId)?.forEach((notify) => notify());
  }
  if (strays && workspace.wide) {
    for (const id of strays) closeOverview(workspace, id);
    return;
  }
  if (!sessionId) {
    if (tab && workspace.wide) closeOverview(workspace, tab.id);
    return;
  }
  if (!isPinned(workspaceId, sessionId)) {
    if (tab && state.focusedPaneId === tab.paneId) workspace.awaitingFocus = false;
    else if (tab && !workspace.awaitingFocus) closeOverview(workspace, tab.id);
    return;
  }
  if (!tab && workspace.wide && workspace.dismissedFor !== sessionId) {
    openSidebar(workspace, state, "background");
  }
}

export function noteHeaderShown(workspaceId: string, compact: boolean): void {
  const workspace = workspaces.get(workspaceId);
  if (!workspace || workspace.wide === !compact) return;
  workspace.wide = !compact;
  sync(workspace);
}

export function toggleSidebar(workspaceId: string): void {
  const workspace = workspaces.get(workspaceId);
  if (!workspace) return;
  const state = readSidebar(workspace.layout.get());
  if (!state.sessionId) return;
  if (state.tab) {
    workspace.dismissedFor = state.sessionId;
    closeOverview(workspace, state.tab.id);
  } else {
    workspace.dismissedFor = null;
    openSidebar(workspace, state, "reveal");
  }
}

export function installSidebar(
  client: PluginClientContext,
  headerIcon: ComponentType<PluginButtonIconProps>,
): () => void {
  let disposed = false;
  let releaseListing = () => {};
  const owned = new Set<string>();
  const stopPin = subscribePinned((id) => {
    if (!owned.has(id)) return;
    const workspace = workspaces.get(id);
    if (!workspace) return;
    workspace.dismissedFor = null;
    sync(workspace);
  });

  const watch = (workspaceId: string) => {
    if (disposed || workspaces.has(workspaceId)) return;
    const layout = client.workspaceLayout(workspaceId);
    const state = readSidebar(layout.get());
    const visible = state.sessionId !== null;
    const registration = client.addHeaderButton({
      id: OVERVIEW_PANEL,
      workspaceId,
      button: {
        title: "会话概览",
        icon: headerIcon,
        visible,
        behavior: { kind: "action", onPress: () => toggleSidebar(workspaceId) },
      },
    });
    const workspace: Workspace = {
      layout,
      registration,
      stopLayout: () => {},
      visible,
      wide: false,
      opening: false,
      awaitingFocus: false,
      wasOpen: false,
      view: { sessionId: null, agentId: null, standalone: false },
      dismissedFor: null,
    };
    owned.add(workspaceId);
    workspaces.set(workspaceId, workspace);
    workspace.stopLayout = layout.subscribe(() => sync(workspace));
    sync(workspace, state);
  };

  const unwatch = (workspaceId: string) => {
    if (!owned.delete(workspaceId)) return;
    const workspace = workspaces.get(workspaceId);
    if (!workspace) return;
    workspaces.delete(workspaceId);
    resetPeek(workspaceId);
    workspace.stopLayout();
    workspace.registration.remove();
  };

  void client.paseo.workspaces.list({ subscribe: {} })
    .then(({ entries, subscription }) => {
      if (disposed) {
        void subscription.release().catch(() => {});
        return;
      }
      let replayed = false;
      const stopObserver = subscription.subscribe({
        snapshot: (snapshot) => {
          replayed = true;
          for (const workspace of snapshot.entries) watch(workspace.id);
        },
        update: (message) => {
          if (message.type !== "workspace_update") return;
          if (message.payload.kind === "upsert") watch(message.payload.workspace.id);
          else unwatch(message.payload.id);
        },
      });
      releaseListing = () => {
        stopObserver();
        void subscription.release().catch(() => {});
      };
      if (!replayed) for (const workspace of entries) watch(workspace.id);
    })
    .catch(() => {});

  return () => {
    disposed = true;
    releaseListing();
    stopPin();
    for (const workspaceId of owned) unwatch(workspaceId);
  };
}
