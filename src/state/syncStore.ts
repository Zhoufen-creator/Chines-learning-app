import { create } from 'zustand';
import type { AuthUser } from '../sync/AuthService';
import type { SyncStatus } from '../sync/SyncEngine';

export interface SyncState {
  status: SyncStatus;
  /** The signed-in user, or null. */
  user: AuthUser | null;
  /** Goes up each time a sync wrote rows into the local store, so pages know to read again. */
  remoteVersion: number;
  setStatus: (status: SyncStatus) => void;
  setUser: (user: AuthUser | null) => void;
  bumpRemoteVersion: () => void;
}

/** What the UI shows about login and sync; the app wires it to AuthService and SyncEngine. */
export const useSyncStore = create<SyncState>()((set) => ({
  status: { state: 'signedOut' },
  user: null,
  remoteVersion: 0,
  setStatus: (status) => set({ status }),
  setUser: (user) => set({ user }),
  bumpRemoteVersion: () =>
    set((state) => ({ remoteVersion: state.remoteVersion + 1 })),
}));
