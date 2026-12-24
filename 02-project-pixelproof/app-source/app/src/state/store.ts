// Tiny external store: flows pass large values (photo bytes) between screens
// in memory instead of route params, and nothing secret is ever put here.
import { useSyncExternalStore } from 'react';

export interface Store<T> {
  get(): T;
  set(next: Partial<T>): void;
  reset(): void;
  subscribe(fn: () => void): () => void;
  use(): T;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach((l) => l());
  const store: Store<T> = {
    get: () => state,
    set(next) {
      state = { ...state, ...next };
      emit();
    },
    reset() {
      state = initial;
      emit();
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    use: () => useSyncExternalStore(store.subscribe, store.get, store.get),
  };
  return store;
}
