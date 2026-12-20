import { useCallback, useSyncExternalStore } from "react";

// A peek belongs only to the current session. Never persist it as the default for new chats.
const peeks = new Map<string, string>();
const listeners = new Set<(workspaceId: string) => void>();

export function isPinned(workspaceId: string, sessionId: string): boolean {
  return peeks.get(workspaceId) !== sessionId;
}

export function resetPeek(workspaceId: string): void {
  peeks.delete(workspaceId);
}

export function subscribePinned(listener: (workspaceId: string) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePinned(workspaceId: string, sessionId: string): readonly [boolean, (next: boolean) => void] {
  const read = useCallback(() => isPinned(workspaceId, sessionId), [workspaceId, sessionId]);
  const setPinned = (next: boolean) => {
    if (read() === next) return;
    if (next) resetPeek(workspaceId);
    else peeks.set(workspaceId, sessionId);
    for (const listener of listeners) listener(workspaceId);
  };
  return [useSyncExternalStore(subscribePinned, read, read), setPinned];
}
