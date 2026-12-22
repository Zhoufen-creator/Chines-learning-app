/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useState, type ReactNode } from 'react';
import { DexieProgressStore } from './DexieProgressStore';
import type { ProgressStore } from './ProgressStore';

const ProgressContext = createContext<ProgressStore | null>(null);

interface ProgressProviderProps {
  /** Override for tests; defaults to a Dexie-backed store created once. */
  store?: ProgressStore;
  children: ReactNode;
}

/**
 * Creating the store never opens IndexedDB eagerly in a way that blocks
 * rendering: failures surface as rejected store calls, not as render errors.
 */
export function ProgressProvider({ store, children }: ProgressProviderProps) {
  const [fallback] = useState(() => (store ? null : new DexieProgressStore()));
  const value = store ?? fallback;
  return (
    <ProgressContext.Provider value={value}>
      {children}
    </ProgressContext.Provider>
  );
}

export function useProgress(): ProgressStore {
  const store = useContext(ProgressContext);
  if (!store) {
    throw new Error('useProgress must be used inside a ProgressProvider');
  }
  return store;
}
