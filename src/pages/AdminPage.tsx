import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  fetchRemoteState,
  getRoomFromUrl,
  pushState,
  readLocalState,
  subscribeLocalSync,
  SyncStorageKind
} from '../lib/sync';
import { createEntryId, DEFAULT_STATE, Entry, RouletteState } from '../types';

export function AdminPage() {
  const [room] = useState<string>(() => getRoomFromUrl());
  const [state, setState] = useState<RouletteState>(() => readLocalState(room));
  const [singleName, setSingleName] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [storageKind, setStorageKind] = useState<SyncStorageKind>('local');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [copied, setCopied] = useState(false);

  const rouletteUrl = `${window.location.origin}/${room !== 'default' ? `?room=${encodeURIComponent(room)}` : ''}`;

  const flashStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? '' : prev));
    }, 2600);
  }, []);

  const commitState = useCallback(
    async (updater: (prev: RouletteState) => RouletteState, message?: string) => {
      let nextSnapshot: RouletteState | null = null;
      setState((prev) => {
        nextSnapshot = {
          ...updater(prev),
          updatedAt: Date.now()
        };
        return nextSnapshot;
      });

      if (!nextSnapshot) return;
      const result = await pushState(room, nextSnapshot);
      setStorageKind(result.storage);
      if (message) {
        flashStatus(message);
      }
    },
    [room, flashStatus]
  );

  useEffect(() => {
    document.title = 'Admin Control · Roulette';
    let active = true;

    void fetchRemoteState(room).then((res) => {
      if (!active || !res) return;
      setStorageKind(res.storage);
      setState((prev) => (res.state.updatedAt >= prev.updatedAt ? res.state : prev));
    });

    const unsubLocal = subscribeLocalSync(room, (incoming) => {
      if (!active) return;
      setState((prev) => (incoming.updatedAt >= prev.updatedAt ? incoming : prev));
    });

    const poll = window.setInterval(() => {
      void fetchRemoteState(room).then((res) => {
        if (!active || !res) return;
        setStorageKind(res.storage);
        setState((prev) => (res.state.updatedAt > prev.updatedAt ? res.state : prev));
      });
    }, 2500);

    return () => {
      active = false;
      unsubLocal();
      window.clearInterval(poll);
    };
  }, [room]);

  const handleAddSingle = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = singleName.trim();
    if (!cleaned) return;
    const newEntry: Entry = { id: createEntryId(), name: cleaned.slice(0, 60) };
    setSingleName('');
    void commitState(
      (prev) => ({ ...prev, entries: [...prev.entries, newEntry] }),
      `Added "${newEntry.name}"`
    );
  };

  const handleBulkAdd = () => {
    const lines = bulkText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const newEntries: Entry[] = lines.slice(0, 200).map((name) => ({
      id: createEntryId(),
      name: name.slice(0, 60)
    }));
    setBulkText('');
    void commitState(
      (prev) => ({ ...prev, entries: [...prev.entries, ...newEntries].slice(0, 200) }),
      `Added ${newEntries.length} entries`
    );
  };

  const handleReplaceBulk = () => {
    const lines = bulkText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const newEntries: Entry[] = lines.slice(0, 200).map((name) => ({
      id: createEntryId(),
      name: name.slice(0, 60)
    }));
    setBulkText('');
    void commitState(
      (prev) => ({
        ...prev,
        entries: newEntries,
        riggedWinnerId: null,
        winnerQueue: []
      }),
      `Replaced list with ${newEntries.length} entries`
    );
  };

  const handleDeleteEntry = (id: string) => {
    void commitState((prev) => ({
      ...prev,
      entries: prev.entries.filter((e) => e.id !== id),
      riggedWinnerId: prev.riggedWinnerId === id ? null : prev.riggedWinnerId,
      winnerQueue: prev.winnerQueue.filter((qId) => qId !== id)
    }));
  };

  const handleSelectWinner = (id: string | null) => {
    const entry = state.entries.find((e) => e.id === id);
    void commitState(
      (prev) => ({ ...prev, riggedWinnerId: id }),
      entry ? `Next winner set to: ${entry.name}` : 'Switched to Fair Random mode'
    );
  };

  const handleAddToQueue = (id: string) => {
    const entry = state.entries.find((e) => e.id === id);
    void commitState(
      (prev) => ({ ...prev, winnerQueue: [...prev.winnerQueue, id] }),
      entry ? `Queued "${entry.name}"` : undefined
    );
  };

  const handleRemoveFromQueue = (idxToRemove: number) => {
    void commitState((prev) => ({
      ...prev,
      winnerQueue: prev.winnerQueue.filter((_, idx) => idx !== idxToRemove)
    }));
  };

  const handleRemoteSpin = () => {
    if (state.entries.length === 0) return;
    void commitState(
      (prev) => ({ ...prev, spinRequestId: prev.spinRequestId + 1 }),
      'Remote spin triggered!'
    );
  };

  const handleCopyRouletteLink = async () => {
    try {
      await navigator.clipboard.writeText(rouletteUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      flashStatus('Copy failed — copy the URL manually');
    }
  };

  const nextWinnerPreview = (() => {
    for (const qId of state.winnerQueue) {
      const found = state.entries.find((e) => e.id === qId);
      if (found) return { name: found.name, source: 'Winner Queue (#1)' };
    }
    if (state.riggedWinnerId) {
      const found = state.entries.find((e) => e.id === state.riggedWinnerId);
      if (found) return { name: found.name, source: 'Chosen Winner' };
    }
    return null;
  })();

  return (
    <div className="admin-page">
      <header className="admin-header">
        <div>
          <span className="admin-badge">PRIVATE ADMIN CONTROL</span>
          <h1>Roulette Admin Panel</h1>
        </div>
        <div className="admin-header-actions">
          <span className={`sync-pill sync-${storageKind}`}>
            {storageKind === 'kv'
              ? '● Cloud KV Synced'
              : storageKind === 'local'
              ? '● Local Browser Sync'
              : '● Live API Sync'}
          </span>
          <button type="button" className="btn btn-secondary" onClick={handleCopyRouletteLink}>
            {copied ? '✓ Copied Roulette Link' : '📋 Copy Roulette Link'}
          </button>
          <a
            href={rouletteUrl}
            target="_blank"
            rel="noreferrer"
            className="btn btn-outline"
          >
            ↗ Open Roulette
          </a>
        </div>
      </header>

      {statusMessage && <div className="toast-banner">{statusMessage}</div>}

      <div className="admin-grid">
        {/* Column 1: Winner Selection & Live Control */}
        <section className="card">
          <div className="card-header">
            <h2>🎯 Next Spin Outcome</h2>
            <button
              type="button"
              className="btn btn-accent"
              disabled={state.entries.length === 0}
              onClick={handleRemoteSpin}
            >
              ▶ Trigger Remote Spin
            </button>
          </div>

          <div className={`outcome-banner ${nextWinnerPreview ? 'is-chosen' : 'is-random'}`}>
            {nextWinnerPreview ? (
              <>
                <span className="outcome-label">{nextWinnerPreview.source}</span>
                <strong>{nextWinnerPreview.name}</strong>
              </>
            ) : (
              <>
                <span className="outcome-label">Current Mode</span>
                <strong>🎲 Fair Random</strong>
              </>
            )}
          </div>

          <div className="form-group">
            <label htmlFor="winner-select">Choose Next Winner</label>
            <select
              id="winner-select"
              value={state.riggedWinnerId ?? ''}
              onChange={(e) => handleSelectWinner(e.target.value || null)}
            >
              <option value="">🎲 Fair Random (No pre-selected winner)</option>
              {state.entries.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  ★ {entry.name}
                </option>
              ))}
            </select>
          </div>

          <div className="toggles-list">
            <label className="toggle-row">
              <input
                type="checkbox"
                checked={state.resetRigAfterSpin}
                onChange={(e) =>
                  void commitState((prev) => ({ ...prev, resetRigAfterSpin: e.target.checked }))
                }
              />
              <span>Auto-reset to Fair Random after chosen spin</span>
            </label>
            <label className="toggle-row">
              <input
                type="checkbox"
                checked={state.removeWinnerAfterSpin}
                onChange={(e) =>
                  void commitState((prev) => ({
                    ...prev,
                    removeWinnerAfterSpin: e.target.checked
                  }))
                }
              />
              <span>Remove winner from wheel after spin</span>
            </label>
          </div>

          <div className="form-group" style={{ marginTop: '1rem' }}>
            <label htmlFor="wheel-title">Wheel Title (shown on Roulette page)</label>
            <input
              id="wheel-title"
              type="text"
              value={state.title}
              maxLength={80}
              onChange={(e) => {
                const val = e.target.value;
                setState((prev) => ({ ...prev, title: val }));
              }}
              onBlur={() =>
                void commitState(
                  (prev) => ({ ...prev, title: prev.title.trim() || 'Lucky Spin Roulette' }),
                  'Title saved'
                )
              }
            />
          </div>

          {/* Winner Queue */}
          <div className="sub-section">
            <div className="sub-header">
              <h3>📋 Winner Queue ({state.winnerQueue.length})</h3>
              {state.winnerQueue.length > 0 && (
                <button
                  type="button"
                  className="btn-link"
                  onClick={() => void commitState((prev) => ({ ...prev, winnerQueue: [] }))}
                >
                  Clear queue
                </button>
              )}
            </div>
            <p className="muted-text">
              Queue multiple winners in exact order (takes priority over single chosen winner).
            </p>
            {state.winnerQueue.length === 0 ? (
              <p className="empty-inline">No queued winners yet. Click "+ Queue" on any entry.</p>
            ) : (
              <ol className="queue-list">
                {state.winnerQueue.map((id, index) => {
                  const entry = state.entries.find((e) => e.id === id);
                  return (
                    <li key={`${id}-${index}`}>
                      <span>
                        <strong>#{index + 1}</strong> {entry ? entry.name : '(Removed)'}
                      </span>
                      <button
                        type="button"
                        className="icon-del"
                        onClick={() => handleRemoveFromQueue(index)}
                        title="Remove from queue"
                      >
                        ✕
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}
          </div>
        </section>

        {/* Column 2: Manage Entries */}
        <section className="card">
          <div className="card-header">
            <h2>👥 Participants ({state.entries.length})</h2>
            <div className="inline-actions">
              <button
                type="button"
                className="btn-link"
                onClick={() =>
                  void commitState(
                    (prev) => ({
                      ...prev,
                      entries: DEFAULT_STATE.entries,
                      riggedWinnerId: null,
                      winnerQueue: []
                    }),
                    'Loaded sample entries'
                  )
                }
              >
                Load sample
              </button>
              <button
                type="button"
                className="btn-link danger"
                onClick={() =>
                  void commitState(
                    (prev) => ({
                      ...prev,
                      entries: [],
                      riggedWinnerId: null,
                      winnerQueue: []
                    }),
                    'Cleared all entries'
                  )
                }
              >
                Clear all
              </button>
            </div>
          </div>

          <form className="add-form" onSubmit={handleAddSingle}>
            <input
              type="text"
              placeholder="Add participant name..."
              value={singleName}
              maxLength={60}
              onChange={(e) => setSingleName(e.target.value)}
            />
            <button type="submit" className="btn btn-primary">
              + Add
            </button>
          </form>

          <ul className="entries-list">
            {state.entries.length === 0 ? (
              <li className="empty-inline">No participants yet. Add names above or paste below.</li>
            ) : (
              state.entries.map((entry) => {
                const isRigged = state.riggedWinnerId === entry.id;
                return (
                  <li key={entry.id} className={isRigged ? 'is-selected' : ''}>
                    <span className="entry-name">
                      {isRigged && <span className="star-tag">★</span>}
                      {entry.name}
                    </span>
                    <div className="entry-actions">
                      <button
                        type="button"
                        className={`chip-btn ${isRigged ? 'active' : ''}`}
                        onClick={() => handleSelectWinner(isRigged ? null : entry.id)}
                      >
                        {isRigged ? '★ Winner' : 'Set Winner'}
                      </button>
                      <button
                        type="button"
                        className="chip-btn"
                        onClick={() => handleAddToQueue(entry.id)}
                      >
                        + Queue
                      </button>
                      <button
                        type="button"
                        className="icon-del"
                        onClick={() => handleDeleteEntry(entry.id)}
                        title="Delete entry"
                      >
                        ✕
                      </button>
                    </div>
                  </li>
                );
              })
            )}
          </ul>

          <div className="sub-section">
            <h3>Bulk Paste Names (one per line)</h3>
            <textarea
              rows={4}
              placeholder={'Juan Dela Cruz\nMaria Clara\nJose Rizal'}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
            />
            <div className="bulk-actions">
              <button type="button" className="btn btn-secondary" onClick={handleBulkAdd}>
                Append Lines
              </button>
              <button type="button" className="btn btn-outline" onClick={handleReplaceBulk}>
                Replace All
              </button>
            </div>
          </div>
        </section>

        {/* Column 3: Spin History & Links */}
        <section className="card">
          <div className="card-header">
            <h2>🏆 Spin History ({state.history.length})</h2>
            {state.history.length > 0 && (
              <button
                type="button"
                className="btn-link danger"
                onClick={() =>
                  void commitState((prev) => ({ ...prev, history: [] }), 'History cleared')
                }
              >
                Clear
              </button>
            )}
          </div>

          {state.history.length === 0 ? (
            <p className="empty-inline">No spins recorded yet.</p>
          ) : (
            <ul className="history-list">
              {state.history.map((item) => (
                <li key={item.id}>
                  <div>
                    <strong>{item.name}</strong>
                    <span className="history-time">
                      {new Date(item.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit'
                      })}
                    </span>
                  </div>
                  <span className={`mode-tag mode-${item.mode}`}>
                    {item.mode === 'chosen' ? 'Chosen' : 'Random'}
                  </span>
                </li>
              ))}
            </ul>
          )}

          <div className="sub-section">
            <h3>🔗 Separate Links</h3>
            <div className="link-box">
              <span className="link-label">Public Roulette Link (share/project this):</span>
              <code>{rouletteUrl}</code>
            </div>
            <div className="link-box">
              <span className="link-label">Private Admin Link (keep for yourself):</span>
              <code>{`${window.location.origin}/admin${room !== 'default' ? `?room=${encodeURIComponent(room)}` : ''}`}</code>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
