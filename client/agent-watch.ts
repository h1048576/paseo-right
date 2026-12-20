import type { PluginPaseoApi } from "@getpaseo/plugin/client";
import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

type AgentHandle = ReturnType<PluginPaseoApi["agents"]["ref"]>;
/** The daemon's full agent record. `useAgent` caches most of it, but not usage. */
export type AgentSnapshot = NonNullable<ReturnType<AgentHandle["current"]>>;

function listAgents(paseo: PluginPaseoApi, workspaceId: string) {
  return paseo.agents.list({ subscribe: {}, filter: { workspaceId } });
}

interface WorkspaceWatch {
  readonly paseo: PluginPaseoApi;
  readonly workspaceId: string;
  readonly snapshots: Map<string, AgentSnapshot>;
  readonly listeners: Set<() => void>;
  /** How many mounted panels read this workspace. The agent stream runs while at least one does. */
  users: number;
  /** Bumped whenever the stream starts or stops, so a late listing attaches only to the run that asked for it. */
  epoch: number;
  /** Resolves once the stream is live, or once it failed to start. Never rejects. */
  live: Promise<void>;
  stop: (() => void) | null;
}

const watches = new WeakMap<PluginPaseoApi, Map<string, WorkspaceWatch>>();

/** One watch per workspace and host, even if this module is evaluated more than once. */
function watchFor(paseo: PluginPaseoApi, workspaceId: string): WorkspaceWatch {
  let byWorkspace = watches.get(paseo);
  if (!byWorkspace) {
    byWorkspace = new Map();
    watches.set(paseo, byWorkspace);
  }
  let watch = byWorkspace.get(workspaceId);
  if (!watch) {
    watch = {
      paseo,
      workspaceId,
      snapshots: new Map(),
      listeners: new Set(),
      users: 0,
      epoch: 0,
      live: Promise.resolve(),
      stop: null,
    };
    byWorkspace.set(workspaceId, watch);
  }
  return watch;
}

function notify(watch: WorkspaceWatch): void {
  for (const listener of watch.listeners) listener();
}

function acquire(watch: WorkspaceWatch): void {
  watch.users += 1;
  if (watch.users > 1) return;
  const epoch = ++watch.epoch;
  let markLive: () => void = () => {};
  watch.live = new Promise<void>((resolve) => {
    markLive = resolve;
  });
  void listAgents(watch.paseo, watch.workspaceId)
    .then((listing) => {
      // Stopped, or stopped and restarted, while the daemon answered.
      if (watch.epoch !== epoch) {
        void listing.subscription.release().catch(() => {});
        return;
      }
      const stopObserver = listing.subscription.subscribe({
        snapshot() {},
        update: (message) => {
          if (message.type !== "agent_update") return;
          if (message.payload.kind === "upsert") watch.snapshots.set(message.payload.agent.id, message.payload.agent);
          else watch.snapshots.delete(message.payload.agentId);
          notify(watch);
        },
      });
      watch.stop = () => {
        stopObserver();
        void listing.subscription.release().catch(() => {});
      };
      markLive();
    })
    .catch(() => {
      if (watch.epoch === epoch) markLive();
    });
}

function release(watch: WorkspaceWatch): void {
  watch.users -= 1;
  if (watch.users > 0) return;
  watch.epoch += 1;
  watch.stop?.();
  watch.stop = null;
  watch.snapshots.clear();
}

/** The agent's live record: read once, then kept current by the daemon's own agent stream. */
export function useAgentSnapshot(paseo: PluginPaseoApi, workspaceId: string, agentId: string): AgentSnapshot | null {
  const watch = useMemo(() => watchFor(paseo, workspaceId), [paseo, workspaceId]);

  useEffect(() => {
    acquire(watch);
    return () => release(watch);
  }, [watch]);

  useEffect(() => {
    let active = true;
    // Read only once the stream is live, so no update can fall between the read and the stream.
    void watch.live
      .then(async () => {
        const agent = (await paseo.agents.ref(agentId).refresh())?.agent;
        if (active && agent) {
          watch.snapshots.set(agent.id, agent);
          notify(watch);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [paseo, watch, agentId]);

  const subscribe = useCallback(
    (listener: () => void) => {
      watch.listeners.add(listener);
      return () => {
        watch.listeners.delete(listener);
      };
    },
    [watch],
  );
  const getSnapshot = useCallback(() => watch.snapshots.get(agentId) ?? null, [watch, agentId]);
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}
