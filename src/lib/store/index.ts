import { hasDatabase } from "../config";
import { MemoryStore } from "./memory";
import { NeonStore } from "./neon";
import type { Store } from "./types";

// One instance per server process. The memory store survives hot reloads via globalThis.
const g = globalThis as unknown as { __bbStore?: Store };

export function getStore(): Store {
  if (!g.__bbStore) g.__bbStore = hasDatabase() ? new NeonStore() : new MemoryStore();
  return g.__bbStore;
}

/** Tests: start each case with a fresh store. */
export function setStore(s: Store) {
  g.__bbStore = s;
}

export type { Store } from "./types";
