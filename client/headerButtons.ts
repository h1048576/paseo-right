import type { PluginButtonRegistration, PluginClientContext } from "@getpaseo/plugin/client";
import { currentAgentId, toggleOverview } from "./layout";

interface HeaderButton {
  readonly registration: PluginButtonRegistration;
  readonly stopLayout: () => void;
}

/** A "概览" button on each workspace header. It knows the workspaces from the daemon's own list. */
export function installHeaderButtons(client: PluginClientContext): () => void {
  const buttons = new Map<string, HeaderButton>();
  let disposed = false;
  let releaseListing = () => {};

  const show = (workspaceId: string) => {
    if (disposed || buttons.has(workspaceId)) return;
    const layout = client.workspaceLayout(workspaceId);
    const registration = client.addHeaderButton({
      id: "overview",
      workspaceId,
      button: {
        title: "会话概览",
        icon: "PanelRight",
        label: "概览",
        visible: currentAgentId(layout.get()) !== null,
        behavior: {
          kind: "action",
          onPress: () => {
            const agentId = currentAgentId(layout.get());
            if (agentId) toggleOverview(layout, agentId);
          },
        },
      },
    });
    // Only a workspace with an agent chat open has a session to show.
    const stopLayout = layout.subscribe(() => {
      registration.update({ visible: currentAgentId(layout.get()) !== null });
    });
    buttons.set(workspaceId, { registration, stopLayout });
  };

  const hide = (workspaceId: string) => {
    const button = buttons.get(workspaceId);
    if (!button) return;
    button.stopLayout();
    button.registration.remove();
    buttons.delete(workspaceId);
  };

  void Promise.resolve()
    .then(() => client.paseo.workspaces.list({ subscribe: {} }))
    .then((listing) => {
      if (disposed) {
        void listing.subscription.release().catch(() => {});
        return;
      }
      for (const workspace of listing.entries) show(workspace.id);
      const stopObserver = listing.subscription.subscribe({
        snapshot: (snapshot) => {
          for (const workspace of snapshot.entries) show(workspace.id);
        },
        update: (message) => {
          if (message.type !== "workspace_update") return;
          if (message.payload.kind === "upsert") show(message.payload.workspace.id);
          else hide(message.payload.id);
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
    for (const workspaceId of [...buttons.keys()]) hide(workspaceId);
  };
}
