import { DEFAULT_STATE, RouletteState } from '../types';

export type SyncStorageKind = 'kv' | 'tmp' | 'memory' | 'local';

const CHANNEL_PREFIX = 'rollet-sync-channel:';
const STORAGE_PREFIX = 'rollet-state-v2:';
const LEGACY_STORAGE_PREFIX = 'rollet-state-v1:';

export function getRoomFromUrl(): string {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('room') || 'default';
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
  return cleaned || 'default';
}

export function readLocalState(room: string): RouletteState {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${room}`);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<RouletteState>;
      if (parsed && Array.isArray(parsed.entries)) {
        return {
          ...DEFAULT_STATE,
          ...parsed
        };
      }
    }

    const legacyRaw = localStorage.getItem(`${LEGACY_STORAGE_PREFIX}${room}`);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw) as Partial<RouletteState>;
      if (parsed && Array.isArray(parsed.entries)) {
        return {
          ...DEFAULT_STATE,
          ...parsed,
          removeWinnerAfterSpin: true
        };
      }
    }

    return DEFAULT_STATE;
  } catch {
    return DEFAULT_STATE;
  }
}

export function writeLocalState(room: string, state: RouletteState): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${room}`, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors
  }

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const channel = new BroadcastChannel(`${CHANNEL_PREFIX}${room}`);
      channel.postMessage(state);
      channel.close();
    } catch {
      // Ignore broadcast errors
    }
  }
}

export async function fetchRemoteState(
  room: string
): Promise<{ state: RouletteState; storage: SyncStorageKind } | null> {
  try {
    const resp = await fetch(`/api/state?room=${encodeURIComponent(room)}`, {
      cache: 'no-store'
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      ok?: boolean;
      storage?: SyncStorageKind;
      state?: RouletteState;
    };
    if (!data?.ok || !data.state) return null;
    return {
      state: { ...DEFAULT_STATE, ...data.state },
      storage: data.storage || 'memory'
    };
  } catch {
    return null;
  }
}

export async function pushState(
  room: string,
  state: RouletteState
): Promise<{ storage: SyncStorageKind; synced: boolean; state?: RouletteState }> {
  const stamped: RouletteState = {
    ...state,
    updatedAt: state.updatedAt || Date.now()
  };

  writeLocalState(room, stamped);

  try {
    const resp = await fetch(`/api/state?room=${encodeURIComponent(room)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(stamped)
    });
    if (!resp.ok) {
      return { storage: 'local', synced: false };
    }
    const data = (await resp.json()) as {
      ok?: boolean;
      storage?: SyncStorageKind;
      state?: RouletteState;
    };
    const serverState = data?.state ? { ...DEFAULT_STATE, ...data.state } : undefined;
    if (serverState) {
      writeLocalState(room, serverState);
    }
    return {
      storage: data?.storage || 'memory',
      synced: Boolean(data?.ok),
      state: serverState
    };
  } catch {
    return { storage: 'local', synced: false };
  }
}

export function subscribeLocalSync(
  room: string,
  onState: (state: RouletteState) => void
): () => void {
  const storageKey = `${STORAGE_PREFIX}${room}`;

  const onStorage = (event: StorageEvent) => {
    if (event.key !== storageKey || !event.newValue) return;
    try {
      const parsed = JSON.parse(event.newValue) as RouletteState;
      onState({ ...DEFAULT_STATE, ...parsed });
    } catch {
      // Ignore malformed storage payload
    }
  };

  window.addEventListener('storage', onStorage);

  let channel: BroadcastChannel | null = null;
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(`${CHANNEL_PREFIX}${room}`);
    channel.onmessage = (event: MessageEvent<RouletteState>) => {
      if (event.data && Array.isArray(event.data.entries)) {
        onState({ ...DEFAULT_STATE, ...event.data });
      }
    };
  }

  return () => {
    window.removeEventListener('storage', onStorage);
    channel?.close();
  };
}
