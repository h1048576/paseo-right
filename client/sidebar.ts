import type { ComponentType } from "react";
import type {
  PluginButtonIconProps,
  PluginButtonRegistration,
  PluginClientContext,
  PluginWorkspaceLayout,
  PluginWorkspaceLayoutState,
} from "@getpaseo/plugin/client";
import { currentAgentId, overviewPlacement, overviewTab, strayOverviewTabs } from "./layout";
import { OVERVIEW_PANEL } from "./panel";
import { isPinned, subscribePinned } from "./pin";

const BUTTON_TITLE = "会话概览";

interface Attachment {
  readonly registration: PluginButtonRegistration;
  readonly stopLayout: () => void;
}

/** What the plugin remembers about one workspace's sidebar between layout changes. */
interface Workspace {
  readonly layout: PluginWorkspaceLayout;
  /** The header button, with what keeps it in step with the layout. */
  attachment: Attachment | null;
  /** Set once the header button rendered here: a wide layout is on screen. Until then nothing opens by itself. */
  wide: boolean;
  /** A split publishes an empty pane before the same open call inserts the tab. */
  opening: boolean;
  /** The session the sidebar last showed. */
  shown: string | null;
  /** Whether the sidebar's last closing was this plugin's own, and so not the user putting it away. */
  closedByPlugin: boolean;
  /** The session whose sidebar the user closed. It opens again once they move to another session. */
  dismissedFor: string | null;
  /** A peek just opened waits for its pane to take focus before focus leaving closes it. */
  awaitingFocus: boolean;
}

const workspaces = new Map<string, Workspace>();

function openSidebar(workspace: Workspace, agentId: string, intent: "reveal" | "background"): void {
  // Keep processing layout notifications for focus and dismissal, but never split recursively.
  if (workspace.opening) return;
  const state = workspace.layout.get();
  const paneId = overviewTab(state)?.paneId;
  const placement = paneId ? { type: "pane" as const, paneId } : overviewPlacement(state);
  if (!placement) return;
  workspace.opening = true;
  workspace.awaitingFocus = intent === "reveal";
  try {
    workspace.layout.open({ panelId: OVERVIEW_PANEL, params: { agentId } }, { placement, intent });
  } catch {
    workspace.awaitingFocus = false;
  } finally {
    workspace.opening = false;
  }
}

/** Closes the tab, and with it a pane that held nothing else. */
function closeSidebar(workspace: Workspace, state: PluginWorkspaceLayoutState, tabId: string): void {
  const pane = state.panes.find((item) => item.tabIds.includes(tabId));
  try {
    if (pane?.tabIds.length === 1) workspace.layout.closePane(pane.id);
    else workspace.layout.close(tabId);
  } catch {
    // The next layout change asks again.
  }
}

function hide(workspace: Workspace, state: PluginWorkspaceLayoutState, tabId: string): void {
  workspace.closedByPlugin = true;
  workspace.shown = null;
  closeSidebar(workspace, state, tabId);
}

/** Brings the sidebar in line with the pin state and the current session. What it changes runs it again. */
function sync(workspace: Workspace): void {
  const state = workspace.layout.get();
  // Earlier versions left their tabs in the Explorer. Those go, so the sidebar is the one overview.
  const strays = strayOverviewTabs(state);
  if (strays.length) {
    for (const tab of strays) closeSidebar(workspace, state, tab.id);
    return;
  }
  const tab = overviewTab(state);
  const shown = typeof tab?.params.agentId === "string" ? tab.params.agentId : null;
  // A sidebar that went away by itself was closed by the user. It stays closed for that session.
  if (!tab && workspace.shown !== null && !workspace.closedByPlugin) workspace.dismissedFor = workspace.shown;
  workspace.shown = shown;
  workspace.closedByPlugin = false;

  const agentId = currentAgentId(state);
  if (!agentId) return;
  if (workspace.dismissedFor !== null && workspace.dismissedFor !== agentId) workspace.dismissedFor = null;
  if (tab) {
    // Unpinned, the sidebar is a peek. It stays until focus leaves it.
    if (!isPinned()) {
      if (state.focusedPaneId === tab.paneId) workspace.awaitingFocus = false;
      else if (!workspace.awaitingFocus) hide(workspace, state, tab.id);
    } else if (shown !== agentId) {
      openSidebar(workspace, agentId, "background");
    }
    return;
  }
  if (isPinned() && workspace.wide && workspace.dismissedFor !== agentId) {
    openSidebar(workspace, agentId, "background");
  }
}

/** The header button rendered in this workspace. On a wide layout, that is when its sidebar opens by itself. */
export function noteHeaderShown(workspaceId: string, compact: boolean): void {
  const workspace = workspaces.get(workspaceId);
  if (!workspace || workspace.wide === !compact) return;
  workspace.wide = !compact;
  sync(workspace);
}

/** The header button and the Command Center item: bring the current session's sidebar up, or put it away. */
export function toggleSidebar(workspaceId: string): void {
  const workspace = workspaces.get(workspaceId);
  if (!workspace) return;
  const state = workspace.layout.get();
  const agentId = currentAgentId(state);
  if (!agentId) return;
  const tab = overviewTab(state);
  if (tab) {
    workspace.dismissedFor = agentId;
    hide(workspace, state, tab.id);
    return;
  }
  workspace.dismissedFor = null;
  openSidebar(workspace, agentId, "reveal");
}

/** Follows every workspace of this host: each session's sidebar is open when pinned, and nothing else decides it. */
export function installSidebar(
  client: PluginClientContext,
  headerIcon: ComponentType<PluginButtonIconProps>,
): () => void {
  let disposed = false;
  let releaseListing = () => {};
  const stopPin = subscribePinned(() => {
    for (const workspace of workspaces.values()) {
      // Pinning asks for the sidebar, whatever the user closed while it was a peek.
      if (isPinned()) workspace.dismissedFor = null;
      sync(workspace);
    }
  });

  const watch = (workspaceId: string) => {
    if (disposed || workspaces.has(workspaceId)) return;
    const workspace: Workspace = {
      layout: client.workspaceLayout(workspaceId),
      attachment: null,
      wide: false,
      opening: false,
      shown: null,
      closedByPlugin: false,
      dismissedFor: null,
      awaitingFocus: false,
    };
    workspaces.set(workspaceId, workspace);
    let visible = currentAgentId(workspace.layout.get()) !== null;
    const registration = client.addHeaderButton({
      id: OVERVIEW_PANEL,
      workspaceId,
      button: {
        title: BUTTON_TITLE,
        icon: headerIcon,
        // Only a workspace with an agent chat open has a session to show.
        visible,
        behavior: { kind: "action", onPress: () => toggleSidebar(workspaceId) },
      },
    });
    const stopLayout = workspace.layout.subscribe(() => {
      const nextVisible = currentAgentId(workspace.layout.get()) !== null;
      if (visible !== nextVisible) {
        visible = nextVisible;
        registration.update({ visible });
      }
      sync(workspace);
    });
    workspace.attachment = { registration, stopLayout };
    sync(workspace);
  };

  const unwatch = (workspaceId: string) => {
    const workspace = workspaces.get(workspaceId);
    if (!workspace) return;
    workspace.attachment?.stopLayout();
    workspace.attachment?.registration.remove();
    workspaces.delete(workspaceId);
  };

  void Promise.resolve()
    .then(() => client.paseo.workspaces.list({ subscribe: {} }))
    .then((listing) => {
      if (disposed) {
        void listing.subscription.release().catch(() => {});
        return;
      }
      for (const workspace of listing.entries) watch(workspace.id);
      const stopObserver = listing.subscription.subscribe({
        snapshot: (snapshot) => {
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
        void listing.subscription.release().catch(() => {});
      };
    })
    .catch(() => {});

  return () => {
    disposed = true;
    releaseListing();
    stopPin();
    for (const workspaceId of [...workspaces.keys()]) unwatch(workspaceId);
  };
}
