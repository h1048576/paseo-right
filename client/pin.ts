import { useSyncExternalStore } from "react";

const STORAGE_KEY = "paseo-right:pinned";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function isStorage(value: unknown): value is StorageLike {
  return (
    typeof value === "object" &&
    value !== null &&
    "getItem" in value &&
    "setItem" in value &&
    typeof value.getItem === "function" &&
    typeof value.setItem === "function"
  );
}

// Absent on a native app. There the choice then lasts for this app session.
const candidate: unknown = Reflect.get(globalThis, "localStorage");
const storage = isStorage(candidate) ? candidate : undefined;

function read(): boolean {
  try {
    return storage?.getItem(STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

let pinned = read();
const listeners = new Set<() => void>();

/** Pinned, the sidebar stays open and follows the session. Unpinned, it is a peek that closes when focus leaves it. */
export function isPinned(): boolean {
  return pinned;
}

export function setPinned(next: boolean): void {
  pinned = next;
  try {
    storage?.setItem(STORAGE_KEY, next ? "1" : "0");
  } catch {
    // Storage that cannot be written still leaves the choice for this app session.
  }
  for (const listener of listeners) listener();
}

export function subscribePinned(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePinned(): readonly [boolean, (next: boolean) => void] {
  return [useSyncExternalStore(subscribePinned, isPinned), setPinned] as const;
}
