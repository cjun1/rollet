import { useCallback, useEffect, useRef, useState } from 'react';
import { DuckRaceTrack } from '../components/DuckRaceTrack';
import {
  playWinFanfare,
  setMasterVolume,
  setMusicHypeMode,
  startBackgroundMusic,
  stopBackgroundMusic,
  unlockAudio
} from '../lib/sound';
import {
  fetchRemoteState,
  getRoomFromUrl,
  pushState,
  readLocalState,
  subscribeLocalSync
} from '../lib/sync';
import { Entry, RouletteState } from '../types';

interface PendingOutcome {
  winner: Entry;
  mode: 'chosen' | 'random';
  consumedQueueId: string | null;
  consumedRiggedId: string | null;
}

export function DuckRacePage() {
  const [room] = useState<string>(() => getRoomFromUrl());
  const [state, setState] = useState<RouletteState>(() => readLocalState(room));
  const [racing, setRacing] = useState(false);
  const [raceTrigger, setRaceTrigger] = useState(0);
  const [targetIndex, setTargetIndex] = useState<number | null>(null);
  const [winnerModal, setWinnerModal] = useState<Entry | null>(null);
  const [showConfetti, setShowConfetti] = useState(false);

  const stateRef = useRef<RouletteState>(state);
  const racingRef = useRef<boolean>(false);
  const pendingOutcomeRef = useRef<PendingOutcome | null>(null);
  const lastRaceReqRef = useRef<number>(state.spinRequestId);

  const musicEnabled = state.musicEnabled !== false;
  const soundEnabled = state.soundEnabled !== false;
  const volume =
    typeof state.musicVolume === 'number' && Number.isFinite(state.musicVolume)
      ? Math.max(0, Math.min(100, Math.round(state.musicVolume)))
      : 100;

  const updateAudioState = useCallback(
    (patch: Partial<Pick<RouletteState, 'musicEnabled' | 'soundEnabled' | 'musicVolume'>>) => {
      const nextState: RouletteState = {
        ...stateRef.current,
        ...patch,
        updatedAt: Math.max(Date.now(), stateRef.current.updatedAt + 1)
      };
      stateRef.current = nextState;
      setState(nextState);
      void pushState(room, nextState);
    },
    [room]
  );

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    racingRef.current = racing;
    setMusicHypeMode(racing);
  }, [racing]);

  useEffect(() => {
    setMasterVolume(volume / 100);
  }, [volume]);

  useEffect(() => {
    if (musicEnabled) {
      startBackgroundMusic();
    } else {
      stopBackgroundMusic();
    }
    return () => {
      stopBackgroundMusic();
    };
  }, [musicEnabled]);

  // Unlock browser audio & kick off loud party music on first user gesture
  useEffect(() => {
    const resume = () => {
      unlockAudio();
      if (stateRef.current.musicEnabled !== false) {
        startBackgroundMusic();
      }
    };
    window.addEventListener('pointerdown', resume, { once: true });
    window.addEventListener('keydown', resume, { once: true });
    return () => {
      window.removeEventListener('pointerdown', resume);
      window.removeEventListener('keydown', resume);
    };
  }, []);

  useEffect(() => {
    document.title = state.title || 'Lucky Duck Race';
  }, [state.title]);

  const startRace = useCallback((sourceState?: RouletteState) => {
    const active = sourceState ?? stateRef.current;
    if (racingRef.current || active.entries.length === 0) return;

    let chosenIndex = -1;
    let mode: 'chosen' | 'random' = 'random';
    let consumedQueueId: string | null = null;
    let consumedRiggedId: string | null = null;

    // 1. Check winner queue first
    for (const queuedId of active.winnerQueue) {
      const idx = active.entries.findIndex((e) => e.id === queuedId);
      if (idx !== -1) {
        chosenIndex = idx;
        mode = 'chosen';
        consumedQueueId = queuedId;
        break;
      }
    }

    // 2. Otherwise check single chosen winner
    if (chosenIndex === -1 && active.riggedWinnerId) {
      const idx = active.entries.findIndex((e) => e.id === active.riggedWinnerId);
      if (idx !== -1) {
        chosenIndex = idx;
        mode = 'chosen';
        consumedRiggedId = active.riggedWinnerId;
      }
    }

    // 3. Otherwise fair random (protecting lastWinnerId until it is the final duck left)
    if (chosenIndex === -1) {
      if (active.lastWinnerId) {
        const otherIndices = active.entries
          .map((e, idx) => (e.id !== active.lastWinnerId ? idx : -1))
          .filter((idx) => idx !== -1);

        if (otherIndices.length > 0) {
          chosenIndex = otherIndices[Math.floor(Math.random() * otherIndices.length)];
          mode = 'random';
        } else {
          chosenIndex = 0;
          mode = 'chosen';
        }
      } else {
        chosenIndex = Math.floor(Math.random() * active.entries.length);
        mode = 'random';
      }
    }

    pendingOutcomeRef.current = {
      winner: active.entries[chosenIndex],
      mode,
      consumedQueueId,
      consumedRiggedId
    };

    setWinnerModal(null);
    setShowConfetti(false);
    setRacing(true);
    setTargetIndex(chosenIndex);
    setRaceTrigger((prev) => prev + 1);
  }, []);

  const applyIncomingState = useCallback(
    (incoming: RouletteState, isInitialLoad = false) => {
      const current = stateRef.current;
      if (incoming.updatedAt < current.updatedAt && current.updatedAt !== 0) {
        return;
      }

      if (racingRef.current) {
        // Merge live audio & admin control updates (including lastWinnerId) without disrupting active race entries
        const merged: RouletteState = {
          ...current,
          title: incoming.title,
          riggedWinnerId:
            incoming.riggedWinnerId && current.entries.some((e) => e.id === incoming.riggedWinnerId)
              ? incoming.riggedWinnerId
              : null,
          lastWinnerId:
            incoming.lastWinnerId && current.entries.some((e) => e.id === incoming.lastWinnerId)
              ? incoming.lastWinnerId
              : null,
          winnerQueue: incoming.winnerQueue.filter((id) => current.entries.some((e) => e.id === id)),
          removeWinnerAfterSpin: incoming.removeWinnerAfterSpin,
          resetRigAfterSpin: incoming.resetRigAfterSpin,
          raceDurationSec: incoming.raceDurationSec,
          musicEnabled: incoming.musicEnabled,
          soundEnabled: incoming.soundEnabled,
          musicVolume: incoming.musicVolume,
          updatedAt: incoming.updatedAt
        };
        stateRef.current = merged;
        setState(merged);
        return;
      }

      stateRef.current = incoming;
      setState(incoming);

      if (isInitialLoad) {
        lastRaceReqRef.current = Math.max(lastRaceReqRef.current, incoming.spinRequestId);
        return;
      }

      if (incoming.spinRequestId > lastRaceReqRef.current) {
        lastRaceReqRef.current = incoming.spinRequestId;
        startRace(incoming);
      }
    },
    [startRace]
  );

  // Initial remote fetch + polling + local tab sync
  useEffect(() => {
    let active = true;

    void fetchRemoteState(room).then((res) => {
      if (!active || !res) return;
      applyIncomingState(res.state, true);
    });

    const unsubLocal = subscribeLocalSync(room, (incoming) => {
      if (!active) return;
      applyIncomingState(incoming, false);
    });

    const timer = window.setInterval(() => {
      void fetchRemoteState(room).then((res) => {
        if (!active || !res) return;
        applyIncomingState(res.state, false);
      });
    }, 1500);

    return () => {
      active = false;
      unsubLocal();
      window.clearInterval(timer);
    };
  }, [room, applyIncomingState]);

  // Auto-return to the Duck Race display 5 seconds after winner announcement
  useEffect(() => {
    if (!winnerModal) return;
    const timer = window.setTimeout(() => {
      setWinnerModal(null);
      setShowConfetti(false);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [winnerModal]);

  // Spacebar shortcut to start race
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
        e.preventDefault();
        if (winnerModal) {
          setWinnerModal(null);
        } else {
          startRace();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startRace, winnerModal]);

  const handleRaceEnd = useCallback(
    (winnerIdx: number) => {
      setRacing(false);
      const current = stateRef.current;
      const pending = pendingOutcomeRef.current;
      const winner = pending?.winner ?? current.entries[winnerIdx];
      if (!winner) return;

      playWinFanfare(current.soundEnabled !== false);
      setWinnerModal(winner);
      setShowConfetti(true);

      const nextQueue = pending?.consumedQueueId
        ? current.winnerQueue.filter((_, idx) => {
            const firstIdx = current.winnerQueue.indexOf(pending.consumedQueueId!);
            return idx !== firstIdx;
          })
        : current.winnerQueue;

      const nextRiggedId =
        pending?.consumedRiggedId && current.resetRigAfterSpin
          ? null
          : current.riggedWinnerId;

      const nextEntries = current.removeWinnerAfterSpin
        ? current.entries.filter((e) => e.id !== winner.id)
        : current.entries;

      const nextState: RouletteState = {
        ...current,
        entries: nextEntries,
        riggedWinnerId:
          nextRiggedId && nextEntries.some((e) => e.id === nextRiggedId) ? nextRiggedId : null,
        lastWinnerId:
          current.lastWinnerId && nextEntries.some((e) => e.id === current.lastWinnerId)
            ? current.lastWinnerId
            : null,
        winnerQueue: nextQueue.filter((id) => nextEntries.some((e) => e.id === id)),
        history: [
          {
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            name: winner.name,
            timestamp: Date.now(),
            mode: pending?.mode ?? 'random'
          },
          ...current.history
        ].slice(0, 100),
        updatedAt: Math.max(Date.now(), current.updatedAt + 1)
      };

      pendingOutcomeRef.current = null;
      stateRef.current = nextState;
      setState(nextState);
      void pushState(room, nextState).then((res) => {
        if (res.state && res.state.updatedAt >= stateRef.current.updatedAt) {
          stateRef.current = res.state;
          setState(res.state);
        }
      });
    },
    [room]
  );

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      void document.documentElement.requestFullscreen?.();
    } else {
      void document.exitFullscreen?.();
    }
  };

  return (
    <div className="roulette-page">
      {showConfetti && <ConfettiBurst />}

      <header className="roulette-header">
        <h1 className="roulette-title">🦆 {state.title}</h1>
        <div className="roulette-toolbar">
          <button
            type="button"
            className={`icon-btn ${musicEnabled ? 'is-active' : ''}`}
            onClick={() => {
              unlockAudio();
              updateAudioState({ musicEnabled: !musicEnabled });
            }}
            title={musicEnabled ? 'Stop party music' : 'Play party music'}
          >
            {musicEnabled ? '🎵 Music On' : '🎵 Music Off'}
          </button>
          <label className="volume-control" title="Master volume">
            <span>🔊</span>
            <input
              type="range"
              min={0}
              max={100}
              value={volume}
              onChange={(e) => {
                unlockAudio();
                updateAudioState({ musicVolume: Number(e.target.value) });
              }}
              aria-label="Master volume"
            />
            <span className="volume-pct">{volume}%</span>
          </label>
          <button
            type="button"
            className="icon-btn"
            onClick={() => updateAudioState({ soundEnabled: !soundEnabled })}
            title={soundEnabled ? 'Mute sound effects' : 'Enable sound effects'}
          >
            {soundEnabled ? '🔔 SFX On' : '🔕 SFX Off'}
          </button>
          <button type="button" className="icon-btn" onClick={toggleFullscreen} title="Fullscreen">
            ⛶ Fullscreen
          </button>
        </div>
      </header>

      <main className="roulette-stage">
        <DuckRaceTrack
          entries={state.entries}
          racing={racing}
          raceTrigger={raceTrigger}
          targetIndex={targetIndex}
          raceDurationSec={state.raceDurationSec}
          soundEnabled={soundEnabled}
          onRaceEnd={handleRaceEnd}
        />

        <div className="spin-controls">
          <button
            type="button"
            className="spin-btn"
            disabled={racing || state.entries.length === 0}
            onClick={() => {
              unlockAudio();
              startRace();
            }}
          >
            {racing ? '🦆 DUCKS ARE RACING...' : '🏁 START DUCK RACE'}
          </button>
          <p className="spin-hint">
            {state.entries.length} {state.entries.length === 1 ? 'duck' : 'ducks'} ready to race
            {' · '}Press <kbd>Space</kbd> to start
          </p>
        </div>
      </main>

      {winnerModal && (
        <div className="modal-backdrop" onClick={() => setWinnerModal(null)}>
          <div className="winner-modal" onClick={(e) => e.stopPropagation()}>
            <span className="winner-badge">🏆 1ST PLACE WINNER 🏆</span>
            <div className="winner-duck-icon" aria-hidden="true">
              🦆
            </div>
            <h2 className="winner-name">{winnerModal.name}</h2>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setWinnerModal(null)}
            >
              Awesome!
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ConfettiBurst() {
  const pieces = Array.from({ length: 48 }, (_, i) => ({
    id: i,
    left: `${(i * 2.1 + (i % 5) * 3) % 100}%`,
    delay: `${(i % 10) * 0.08}s`,
    duration: `${2.2 + (i % 6) * 0.35}s`,
    color: ['#f43f5e', '#fbbf24', '#10b981', '#3b82f6', '#a855f7', '#ec4899'][i % 6]
  }));

  return (
    <div className="confetti-layer" aria-hidden="true">
      {pieces.map((p) => (
        <span
          key={p.id}
          className="confetti-piece"
          style={{
            left: p.left,
            animationDelay: p.delay,
            animationDuration: p.duration,
            backgroundColor: p.color
          }}
        />
      ))}
    </div>
  );
}
