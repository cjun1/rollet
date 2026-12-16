export interface Entry {
  id: string;
  name: string;
}

export interface SpinHistoryItem {
  id: string;
  name: string;
  timestamp: number;
  mode: 'chosen' | 'random';
}

export interface RouletteState {
  title: string;
  entries: Entry[];
  riggedWinnerId: string | null;
  lastWinnerId: string | null;
  winnerQueue: string[];
  removeWinnerAfterSpin: boolean;
  resetRigAfterSpin: boolean;
  raceDurationSec: number;
  musicEnabled: boolean;
  soundEnabled: boolean;
  musicVolume: number;
  spinRequestId: number;
  history: SpinHistoryItem[];
  updatedAt: number;
}

export const DEFAULT_STATE: RouletteState = {
  title: 'Lucky Duck Race',
  entries: [
    { id: 'e1', name: 'Alice' },
    { id: 'e2', name: 'Bob' },
    { id: 'e3', name: 'Charlie' },
    { id: 'e4', name: 'Diana' },
    { id: 'e5', name: 'Ethan' },
    { id: 'e6', name: 'Fiona' }
  ],
  riggedWinnerId: null,
  lastWinnerId: null,
  winnerQueue: [],
  removeWinnerAfterSpin: true,
  resetRigAfterSpin: true,
  raceDurationSec: 10,
  musicEnabled: true,
  soundEnabled: true,
  musicVolume: 100,
  spinRequestId: 0,
  history: [],
  updatedAt: 0
};

export function createEntryId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().slice(0, 12);
  }
  return `e_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
