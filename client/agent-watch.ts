import type { PluginPaseoApi } from "@getpaseo/plugin/client";
import { useCallback, useSyncExternalStore } from "react";

type Agent = NonNullable<ReturnType<ReturnType<PluginPaseoApi["agents"]["ref"]>["current"]>>;
export type ContextUsage = Pick<NonNullable<Agent["lastUsage"]>, "contextWindowUsedTokens" | "contextWindowMaxTokens">;

interface Entry {
  usage: ContextUsage | null;
  readonly listeners: Set<() => void>;
  revision: number;
}

interface Watch {
  readonly entries: Map<string, Entry>;
  stop?: () => void;
}

const watches = new WeakMap<PluginPaseoApi, Map<string, Watch>>();

function publish(entry: Entry, usage: Agent["lastUsage"] | null): void {
  entry.revision++;
  const used = usage?.contextWindowUsedTokens;
  const max = usage?.contextWindowMaxTokens;
  if (used === entry.usage?.contextWindowUsedTokens && max === entry.usage?.contextWindowMaxTokens) return;
  entry.usage = usage ? { contextWindowUsedTokens: used, contextWindowMaxTokens: max } : null;
  for (const listener of entry.listeners) listener();
}

function refresh(paseo: PluginPaseoApi, watch: Watch, id: string, entry: Entry): void {
  const revision = entry.revision;
  void paseo.agents.ref(id).refresh().then((result) => {
    // A stream update received while fetching is newer than the request.
    if (result && watch.entries.get(id) === entry && revision === entry.revision) {
      publish(entry, result.agent.lastUsage);
    }
  }).catch(() => {});
}

async function start(paseo: PluginPaseoApi, workspaceId: string, watch: Watch): Promise<void> {
  const { subscription } = await paseo.agents.list({ subscribe: {}, filter: { workspaceId } });
  const release = () => void subscription.release().catch(() => {});
  if (!watch.entries.size) return release();
  try {
    // The subscription replays its current snapshot and buffered updates on attachment.
    const stop = subscription.subscribe({
      snapshot({ entries }) {
        for (const [id, entry] of watch.entries) {
          const usage = entries.find(({ agent }) => agent.id === id)?.agent.lastUsage;
          if (usage?.contextWindowUsedTokens != null && usage.contextWindowMaxTokens != null) publish(entry, usage);
          else refresh(paseo, watch, id, entry);
        }
      },
      update(message) {
        if (message.type !== "agent_update") return;
        const change = message.payload;
        const entry = watch.entries.get(change.kind === "upsert" ? change.agent.id : change.agentId);
        if (entry) publish(entry, change.kind === "upsert" ? change.agent.lastUsage : null);
      },
    });
    watch.stop = () => {
      stop();
      release();
    };
  } catch (error) {
    release();
    throw error;
  }
}

function subscribe(paseo: PluginPaseoApi, workspaceId: string, agentId: string, listener: () => void) {
  let byWorkspace = watches.get(paseo);
  if (!byWorkspace) {
    byWorkspace = new Map();
    watches.set(paseo, byWorkspace);
  }
  let watch = byWorkspace.get(workspaceId);
  if (!watch) {
    watch = { entries: new Map() };
    byWorkspace.set(workspaceId, watch);
  }
  let entry = watch.entries.get(agentId);
  if (!entry) {
    entry = { usage: null, revision: 0, listeners: new Set() };
    watch.entries.set(agentId, entry);
    if (watch.stop) refresh(paseo, watch, agentId, entry);
    else if (watch.entries.size === 1) {
      const active = watch;
      void start(paseo, workspaceId, active).catch(() => {
        active.stop = () => {};
        for (const [id, item] of active.entries) refresh(paseo, active, id, item);
      });
    }
  }
  entry.listeners.add(listener);
  return () => {
    entry.listeners.delete(listener);
    if (entry.listeners.size) return;
    // A session switch replaces the subscriber in the same commit. Reuse the open stream.
    void Promise.resolve().then(() => {
      if (entry.listeners.size || watch.entries.get(agentId) !== entry) return;
      watch.entries.delete(agentId);
      if (watch.entries.size) return;
      byWorkspace.delete(workspaceId);
      watch.stop?.();
    });
  };
}

export function useContextUsage(paseo: PluginPaseoApi, workspaceId: string, agentId: string) {
  const listen = useCallback(
    (listener: () => void) => subscribe(paseo, workspaceId, agentId, listener),
    [paseo, workspaceId, agentId],
  );
  const read = useCallback(
    () => watches.get(paseo)?.get(workspaceId)?.entries.get(agentId)?.usage ?? null,
    [paseo, workspaceId, agentId],
  );
  return useSyncExternalStore(listen, read, read);
}
