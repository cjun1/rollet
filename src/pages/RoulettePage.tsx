import { useCallback, useEffect, useRef, useState } from 'react';
import { RouletteWheel } from '../components/RouletteWheel';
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

export function RoulettePage() {
  const [room] = useState<string>(() => getRoomFromUrl());
  const [state, setState] = useState<RouletteState>(() => readLocalState(room));
  const [spinning, setSpinning] = useState(false);
  const [spinTrigger, setSpinTrigger] = useState(0);
  const [targetIndex, setTargetIndex] = useState<number | null>(null);
  const [winnerModal, setWinnerModal] = useState<Entry | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [volume, setVolume] = useState(100);
  const [showConfetti, setShowConfetti] = useState(false);

  const stateRef = useRef<RouletteState>(state);
  const spinningRef = useRef<boolean>(false);
  const pendingOutcomeRef = useRef<PendingOutcome | null>(null);
  const lastSpinReqRef = useRef<number>(state.spinRequestId);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    spinningRef.current = spinning;
    setMusicHypeMode(spinning);
  }, [spinning]);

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
      if (musicEnabled) {
        startBackgroundMusic();
      }
    };
    window.addEventListener('pointerdown', resume, { once: true });
    window.addEventListener('keydown', resume, { once: true });
    return () => {
      window.removeEventListener('pointerdown', resume);
      window.removeEventListener('keydown', resume);
    };
  }, [musicEnabled]);

  useEffect(() => {
    document.title = state.title || 'Lucky Spin Roulette';
  }, [state.title]);

  const startSpin = useCallback((sourceState?: RouletteState) => {
    const active = sourceState ?? stateRef.current;
    if (spinningRef.current || active.entries.length === 0) return;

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

    // 3. Otherwise fair random
    if (chosenIndex === -1) {
      chosenIndex = Math.floor(Math.random() * active.entries.length);
      mode = 'random';
    }

    pendingOutcomeRef.current = {
      winner: active.entries[chosenIndex],
      mode,
      consumedQueueId,
      consumedRiggedId
    };

    setWinnerModal(null);
    setShowConfetti(false);
    setSpinning(true);
    setTargetIndex(chosenIndex);
    setSpinTrigger((prev) => prev + 1);
  }, []);

  const applyIncomingState = useCallback(
    (incoming: RouletteState, isInitialLoad = false) => {
      if (spinningRef.current) return;

      setState((prev) => {
        if (incoming.updatedAt < prev.updatedAt && prev.updatedAt !== 0) {
          return prev;
        }
        return incoming;
      });

      if (isInitialLoad) {
        lastSpinReqRef.current = Math.max(lastSpinReqRef.current, incoming.spinRequestId);
        return;
      }

      if (incoming.spinRequestId > lastSpinReqRef.current) {
        lastSpinReqRef.current = incoming.spinRequestId;
        startSpin(incoming);
      }
    },
    [startSpin]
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
      if (spinningRef.current) return;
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

  // Spacebar shortcut to spin
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
        e.preventDefault();
        if (winnerModal) {
          setWinnerModal(null);
        } else {
          startSpin();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [startSpin, winnerModal]);

  const handleSpinEnd = useCallback(
    (winnerIdx: number) => {
      setSpinning(false);
      const current = stateRef.current;
      const pending = pendingOutcomeRef.current;
      const winner = pending?.winner ?? current.entries[winnerIdx];
      if (!winner) return;

      playWinFanfare(soundEnabled);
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
        updatedAt: Date.now()
      };

      pendingOutcomeRef.current = null;
      setState(nextState);
      void pushState(room, nextState);
    },
    [room, soundEnabled]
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
        <h1 className="roulette-title">{state.title}</h1>
        <div className="roulette-toolbar">
          <button
            type="button"
            className={`icon-btn ${musicEnabled ? 'is-active' : ''}`}
            onClick={() => {
              unlockAudio();
              setMusicEnabled((m) => !m);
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
                setVolume(Number(e.target.value));
              }}
              aria-label="Master volume"
            />
            <span className="volume-pct">{volume}%</span>
          </label>
          <button
            type="button"
            className="icon-btn"
            onClick={() => setSoundEnabled((s) => !s)}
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
        <RouletteWheel
          entries={state.entries}
          spinning={spinning}
          spinTrigger={spinTrigger}
          targetIndex={targetIndex}
          soundEnabled={soundEnabled}
          onSpinEnd={handleSpinEnd}
        />

        <div className="spin-controls">
          <button
            type="button"
            className="spin-btn"
            disabled={spinning || state.entries.length === 0}
            onClick={() => startSpin()}
          >
            {spinning ? 'SPINNING...' : 'SPIN THE WHEEL'}
          </button>
          <p className="spin-hint">
            {state.entries.length} {state.entries.length === 1 ? 'entry' : 'entries'} on the wheel
            {' · '}Press <kbd>Space</kbd> to spin
          </p>
        </div>
      </main>

      {winnerModal && (
        <div className="modal-backdrop" onClick={() => setWinnerModal(null)}>
          <div className="winner-modal" onClick={(e) => e.stopPropagation()}>
            <span className="winner-badge">🎉 WINNER 🎉</span>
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
  const pieces = Array.from({ length: 42 }, (_, i) => ({
    id: i,
    left: `${(i * 2.4 + (i % 5) * 3) % 100}%`,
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
