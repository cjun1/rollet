import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  fetchRemoteState,
  getRoomFromUrl,
  pushState,
  readLocalState,
  subscribeLocalSync,
  SyncStorageKind
} from '../lib/sync';
import { createEntryId, DEFAULT_STATE, Entry, RouletteState } from '../types';

type AdminTab = 'control' | 'participants' | 'goods' | 'history' | 'links';

export function AdminPage() {
  const [room] = useState<string>(() => getRoomFromUrl());
  const [state, setState] = useState<RouletteState>(() => readLocalState(room));
  const stateRef = useRef<RouletteState>(state);
  const [activeTab, setActiveTab] = useState<AdminTab>('control');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [singleName, setSingleName] = useState('');
  const [bulkText, setBulkText] = useState('');
  const [storageKind, setStorageKind] = useState<SyncStorageKind>('local');
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [copiedTarget, setCopiedTarget] = useState<'roulette' | 'admin' | null>(null);

  const rouletteUrl = `${window.location.origin}/${room !== 'default' ? `?room=${encodeURIComponent(room)}` : ''}`;
  const adminUrl = `${window.location.origin}/admin${room !== 'default' ? `?room=${encodeURIComponent(room)}` : ''}`;

  const flashStatus = useCallback((msg: string) => {
    setStatusMessage(msg);
    window.setTimeout(() => {
      setStatusMessage((prev) => (prev === msg ? '' : prev));
    }, 2600);
  }, []);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const commitState = useCallback(
    async (updater: (prev: RouletteState) => RouletteState, message?: string) => {
      const nextSnapshot: RouletteState = {
        ...updater(stateRef.current),
        updatedAt: Math.max(Date.now(), stateRef.current.updatedAt + 1)
      };
      stateRef.current = nextSnapshot;
      setState(nextSnapshot);

      const result = await pushState(room, nextSnapshot);
      setStorageKind(result.storage);
      if (result.state && result.state.updatedAt >= stateRef.current.updatedAt) {
        stateRef.current = result.state;
        setState(result.state);
      }
      if (message) {
        flashStatus(message);
      }
    },
    [room, flashStatus]
  );

  useEffect(() => {
    document.title = 'Admin Control · Duck Race';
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
        lastWinnerId: null,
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
      lastWinnerId: prev.lastWinnerId === id ? null : prev.lastWinnerId,
      winnerQueue: prev.winnerQueue.filter((qId) => qId !== id)
    }));
  };

  const handleSelectWinner = (id: string | null) => {
    const entry = state.entries.find((e) => e.id === id);
    void commitState(
      (prev) => ({
        ...prev,
        riggedWinnerId: id,
        lastWinnerId: id && prev.lastWinnerId === id ? null : prev.lastWinnerId
      }),
      entry ? `Next winner set to: ${entry.name}` : 'Switched to Fair Random mode'
    );
  };

  const handleSelectLastWinner = (id: string | null) => {
    const entry = state.entries.find((e) => e.id === id);
    void commitState(
      (prev) => ({
        ...prev,
        lastWinnerId: id,
        riggedWinnerId: id && prev.riggedWinnerId === id ? null : prev.riggedWinnerId,
        winnerQueue: id ? prev.winnerQueue.filter((qId) => qId !== id) : prev.winnerQueue
      }),
      entry ? `Last duck winner set to: ${entry.name}` : 'Cleared Last Duck Winner'
    );
  };

  const handleAddToQueue = (id: string) => {
    const entry = state.entries.find((e) => e.id === id);
    void commitState(
      (prev) => ({
        ...prev,
        winnerQueue: [...prev.winnerQueue, id],
        lastWinnerId: prev.lastWinnerId === id ? null : prev.lastWinnerId
      }),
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
      'Remote duck race started!'
    );
  };

  const handleCopyLink = async (url: string, target: 'roulette' | 'admin') => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedTarget(target);
      window.setTimeout(() => setCopiedTarget((prev) => (prev === target ? null : prev)), 2000);
    } catch {
      flashStatus('Copy failed — copy the URL manually');
    }
  };

  const selectTab = (tab: AdminTab) => {
    setActiveTab(tab);
    setSidebarOpen(false);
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

  const tabMeta: Record<AdminTab, { title: string; subtitle: string }> = {
    control: {
      title: 'Race Control',
      subtitle: 'Choose the next winner, manage the winner queue, and configure race rules.'
    },
    participants: {
      title: `Participants (${state.entries.length})`,
      subtitle: 'Add and manage duck racers in the river.'
    },
    goods: {
      title: `Goods (${state.entries.length})`,
      subtitle: 'Set next winner, add participants to the winner queue, or remove entries.'
    },
    history: {
      title: `Race History (${state.history.length})`,
      subtitle: 'Review past race winners and timestamps.'
    },
    links: {
      title: 'Separate Links',
      subtitle: 'Share the public duck race link for the screen and keep the admin link private.'
    }
  };

  return (
    <div className="admin-shell">
      {sidebarOpen && (
        <div
          className="sidebar-backdrop"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside className={`admin-sidebar ${sidebarOpen ? 'is-open' : ''}`}>
        <div className="sidebar-brand">
          <span className="admin-badge">PRIVATE ADMIN CONTROL</span>
          <h1>🦆 Duck Race Admin</h1>
          <span className={`sync-pill sync-${storageKind}`}>
            {storageKind === 'kv'
              ? '● Cloud KV Synced'
              : storageKind === 'local'
              ? '● Local Browser Sync'
              : '● Live API Sync'}
          </span>
        </div>

        <nav className="sidebar-nav" aria-label="Admin navigation">
          <button
            type="button"
            className={`sidebar-nav-item ${activeTab === 'control' ? 'is-active' : ''}`}
            onClick={() => selectTab('control')}
          >
            <span className="nav-label">🏁 Race Control</span>
            {state.winnerQueue.length > 0 && (
              <span className="nav-badge is-accent">{state.winnerQueue.length}</span>
            )}
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activeTab === 'participants' ? 'is-active' : ''}`}
            onClick={() => selectTab('participants')}
          >
            <span className="nav-label">👥 Participants</span>
            <span className="nav-badge">{state.entries.length}</span>
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activeTab === 'history' ? 'is-active' : ''}`}
            onClick={() => selectTab('history')}
          >
            <span className="nav-label">🏆 Race History</span>
            <span className="nav-badge">{state.history.length}</span>
          </button>

          <button
            type="button"
            className={`sidebar-nav-item ${activeTab === 'links' ? 'is-active' : ''}`}
            onClick={() => selectTab('links')}
          >
            <span className="nav-label">🔗 Separate Links</span>
          </button>
        </nav>

        <div className="sidebar-footer">
          <div className={`sidebar-outcome ${nextWinnerPreview ? 'is-chosen' : 'is-random'}`}>
            <span className="outcome-label">
              {nextWinnerPreview ? nextWinnerPreview.source : 'Next Race Mode'}
            </span>
            <strong>{nextWinnerPreview ? `★ ${nextWinnerPreview.name}` : '🎲 Fair Random'}</strong>
          </div>

          <button
            type="button"
            className="btn btn-accent btn-block"
            disabled={state.entries.length === 0}
            onClick={handleRemoteSpin}
          >
            🏁 Trigger Remote Race
          </button>

          <button
            type="button"
            className={`btn btn-block ${state.musicEnabled !== false ? 'btn-music-on' : 'btn-secondary'}`}
            onClick={() =>
              void commitState(
                (prev) => ({ ...prev, musicEnabled: prev.musicEnabled === false }),
                state.musicEnabled !== false ? 'Music turned OFF' : 'Music turned ON'
              )
            }
          >
            {state.musicEnabled !== false ? '🎵 Music: ON (Click to Mute)' : '🔇 Music: OFF (Click to Play)'}
          </button>

          <div className="sidebar-quick-links">
            <button
              type="button"
              className="btn btn-secondary btn-block"
              onClick={() => void handleCopyLink(rouletteUrl, 'roulette')}
            >
              {copiedTarget === 'roulette' ? '✓ Copied Duck Race Link' : '📋 Copy Duck Race Link'}
            </button>
            <a
              href={rouletteUrl}
              target="_blank"
              rel="noreferrer"
              className="btn btn-outline btn-block"
            >
              ↗ Open Duck Race
            </a>
          </div>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              onClick={() => setSidebarOpen((open) => !open)}
              aria-label="Toggle navigation sidebar"
            >
              ☰
            </button>
            <div>
              <h2>{tabMeta[activeTab].title}</h2>
              <p className="topbar-subtitle">{tabMeta[activeTab].subtitle}</p>
            </div>
          </div>

          <button
            type="button"
            className={`topbar-star-btn ${activeTab === 'goods' ? 'is-active' : ''} ${
              state.riggedWinnerId || state.lastWinnerId || state.winnerQueue.length > 0
                ? 'has-selection'
                : ''
            }`}
            onClick={() => selectTab(activeTab === 'goods' ? 'control' : 'goods')}
            aria-label="Toggle Goods"
            title="Goods"
          >
            ★
          </button>
        </header>

        {statusMessage && <div className="toast-banner">{statusMessage}</div>}

        <div className="admin-content">
          {activeTab === 'control' && (
            <div className="admin-panel-grid">
              <section className="card">
                <div className="card-header">
                  <h3>🏁 Next Race Outcome</h3>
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
                        void commitState((prev) => ({
                          ...prev,
                          resetRigAfterSpin: e.target.checked
                        }))
                      }
                    />
                    <span>Auto-reset to Fair Random after chosen race</span>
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
                    <span>Remove winner from river after race</span>
                  </label>
                </div>

                <div className="form-group" style={{ marginTop: '1rem' }}>
                  <label htmlFor="race-duration">Race Duration (seconds)</label>
                  <div className="duration-control">
                    <input
                      id="race-duration"
                      type="number"
                      min={3}
                      max={60}
                      step={1}
                      value={state.raceDurationSec}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (Number.isFinite(val)) {
                          setState((prev) => ({ ...prev, raceDurationSec: val }));
                        }
                      }}
                      onBlur={() => {
                        const clamped = Math.max(
                          3,
                          Math.min(60, Math.round(state.raceDurationSec || 10))
                        );
                        void commitState(
                          (prev) => ({ ...prev, raceDurationSec: clamped }),
                          `Race duration set to ${clamped}s`
                        );
                      }}
                    />
                    <div className="duration-presets">
                      {[5, 10, 15, 20, 30].map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          className={`chip-btn ${state.raceDurationSec === sec ? 'active' : ''}`}
                          onClick={() =>
                            void commitState(
                              (prev) => ({ ...prev, raceDurationSec: sec }),
                              `Race duration set to ${sec}s`
                            )
                          }
                        >
                          {sec}s
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="form-group">
                  <label htmlFor="wheel-title">Race Title (shown on Duck Race page)</label>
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
                        (prev) => ({ ...prev, title: prev.title.trim() || 'Lucky Duck Race' }),
                        'Title saved'
                      )
                    }
                  />
                </div>
              </section>

              <section className="card">
                <div className="card-header">
                  <h3>🎵 Music & Audio Control</h3>
                  <span className={`audio-status-pill ${state.musicEnabled !== false ? 'is-on' : ''}`}>
                    {state.musicEnabled !== false ? '● Playing' : '● Muted'}
                  </span>
                </div>
                <p className="muted-text">
                  Control the party music, sound effects, and master volume on the live Duck Race screen.
                </p>

                <div className="audio-toggle-grid">
                  <button
                    type="button"
                    className={`btn ${state.musicEnabled !== false ? 'btn-music-on' : 'btn-secondary'}`}
                    onClick={() =>
                      void commitState(
                        (prev) => ({ ...prev, musicEnabled: prev.musicEnabled === false }),
                        state.musicEnabled !== false ? 'Party music muted' : 'Party music enabled'
                      )
                    }
                  >
                    {state.musicEnabled !== false ? '🎵 Party Music: ON' : '🔇 Party Music: OFF'}
                  </button>

                  <button
                    type="button"
                    className={`btn ${state.soundEnabled !== false ? 'btn-primary' : 'btn-secondary'}`}
                    onClick={() =>
                      void commitState(
                        (prev) => ({ ...prev, soundEnabled: prev.soundEnabled === false }),
                        state.soundEnabled !== false ? 'Sound effects muted' : 'Sound effects enabled'
                      )
                    }
                  >
                    {state.soundEnabled !== false ? '🔔 SFX (Horn & Quacks): ON' : '🔕 SFX: OFF'}
                  </button>
                </div>

                <div className="form-group" style={{ marginTop: '1rem' }}>
                  <label htmlFor="admin-volume">
                    Master Volume: <strong>{state.musicVolume ?? 100}%</strong>
                  </label>
                  <input
                    id="admin-volume"
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    className="admin-volume-slider"
                    value={state.musicVolume ?? 100}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      void commitState((prev) => ({ ...prev, musicVolume: val }));
                    }}
                  />
                  <div className="duration-presets" style={{ marginTop: '0.45rem' }}>
                    {[0, 30, 60, 80, 100].map((vol) => (
                      <button
                        key={vol}
                        type="button"
                        className={`chip-btn ${(state.musicVolume ?? 100) === vol ? 'active' : ''}`}
                        onClick={() =>
                          void commitState(
                            (prev) => ({ ...prev, musicVolume: vol }),
                            vol === 0 ? 'Volume muted (0%)' : `Volume set to ${vol}%`
                          )
                        }
                      >
                        {vol === 0 ? 'Mute' : `${vol}%`}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="sub-section">
                  <div className="card-header">
                    <h3>📋 Winner Queue ({state.winnerQueue.length})</h3>
                    {state.winnerQueue.length > 0 && (
                      <button
                        type="button"
                        className="btn-link danger"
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
                    <p className="empty-inline">
                      No queued winners yet. Open Goods and click "+ Queue" on any entry.
                    </p>
                  ) : (
                    <ol className="queue-list queue-list-tall">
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
            </div>
          )}

          {activeTab === 'participants' && (
            <div className="admin-panel-grid">
              <section className="card">
                <div className="card-header">
                  <h3>👥 Active Entries ({state.entries.length})</h3>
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
                            lastWinnerId: null,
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
                            lastWinnerId: null,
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
                  <button type="submit" className="btn btn-primary btn-nowrap">
                    + Add
                  </button>
                </form>

                <ul className="entries-list entries-list-tall">
                  {state.entries.length === 0 ? (
                    <li className="empty-inline">
                      No participants yet. Add names above or bulk paste on the right.
                    </li>
                  ) : (
                    state.entries.map((entry) => (
                      <li key={entry.id}>
                        <span className="entry-name">{entry.name}</span>
                      </li>
                    ))
                  )}
                </ul>
              </section>

              <section className="card">
                <div className="card-header">
                  <h3>📝 Bulk Paste Names</h3>
                </div>
                <p className="muted-text">Enter one participant name per line (up to 200 names).</p>
                <textarea
                  rows={10}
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
              </section>
            </div>
          )}

          {activeTab === 'goods' && (
            <div className="admin-panel-grid">
              <section className="card">
                <div className="card-header">
                  <h3>⭐ Goods ({state.entries.length})</h3>
                  {(state.riggedWinnerId || state.lastWinnerId) && (
                    <button
                      type="button"
                      className="btn-link"
                      onClick={() =>
                        void commitState(
                          (prev) => ({ ...prev, riggedWinnerId: null, lastWinnerId: null }),
                          'Reset all winner locks to Fair Random'
                        )
                      }
                    >
                      Reset to Random
                    </button>
                  )}
                </div>

                <ul className="entries-list entries-list-tall">
                  {state.entries.length === 0 ? (
                    <li className="empty-inline">
                      No participants yet. Add names in the Participants tab first.
                    </li>
                  ) : (
                    state.entries.map((entry) => {
                      const isRigged = state.riggedWinnerId === entry.id;
                      const isLastWinner = state.lastWinnerId === entry.id;
                      return (
                        <li
                          key={entry.id}
                          className={
                            isRigged ? 'is-selected' : isLastWinner ? 'is-last-winner' : ''
                          }
                        >
                          <span className="entry-name">
                            {isRigged && <span className="star-tag">★</span>}
                            {isLastWinner && <span className="last-tag">🏁</span>}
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
                              className={`chip-btn ${isLastWinner ? 'active-last' : ''}`}
                              onClick={() =>
                                handleSelectLastWinner(isLastWinner ? null : entry.id)
                              }
                            >
                              {isLastWinner ? '🏁 Last Winner' : 'Last Winner'}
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
              </section>

              <section className="card">
                <div className="card-header">
                  <h3>🏁 Last Duck Winner</h3>
                  {state.lastWinnerId && (
                    <button
                      type="button"
                      className="btn-link danger"
                      onClick={() => handleSelectLastWinner(null)}
                    >
                      Clear
                    </button>
                  )}
                </div>
                <p className="muted-text">
                  Protected from winning early in random races so this duck stays until the very last round.
                </p>
                {(() => {
                  const lastDuck = state.entries.find((e) => e.id === state.lastWinnerId);
                  return lastDuck ? (
                    <div className="outcome-banner is-chosen" style={{ borderColor: 'rgba(52, 211, 153, 0.55)', background: 'rgba(16, 185, 129, 0.14)' }}>
                      <span className="outcome-label">Final Duck Standing</span>
                      <strong>🏁 {lastDuck.name}</strong>
                    </div>
                  ) : (
                    <p className="empty-inline">
                      None selected. Click "Last Winner" on any duck in Goods.
                    </p>
                  );
                })()}

                <div className="sub-section">
                  <div className="card-header">
                    <h3>📋 Winner Queue ({state.winnerQueue.length})</h3>
                    {state.winnerQueue.length > 0 && (
                      <button
                        type="button"
                        className="btn-link danger"
                        onClick={() => void commitState((prev) => ({ ...prev, winnerQueue: [] }))}
                      >
                        Clear queue
                      </button>
                    )}
                  </div>
                  <p className="muted-text">
                    Queued winners finish 1st in exact order before any single chosen winner.
                  </p>
                  {state.winnerQueue.length === 0 ? (
                    <p className="empty-inline">No queued winners yet. Click "+ Queue" on any entry.</p>
                  ) : (
                    <ol className="queue-list queue-list-tall">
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
            </div>
          )}

          {activeTab === 'history' && (
            <section className="card card-single">
              <div className="card-header">
                <h3>🏆 Recorded Races ({state.history.length})</h3>
                {state.history.length > 0 && (
                  <button
                    type="button"
                    className="btn-link danger"
                    onClick={() =>
                      void commitState((prev) => ({ ...prev, history: [] }), 'History cleared')
                    }
                  >
                    Clear history
                  </button>
                )}
              </div>

              {state.history.length === 0 ? (
                <p className="empty-inline">No races recorded yet.</p>
              ) : (
                <ul className="history-list history-list-tall">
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
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {activeTab === 'links' && (
            <section className="card card-single">
              <div className="card-header">
                <h3>🔗 Public & Private Links</h3>
              </div>

              <div className="link-box">
                <div className="link-box-row">
                  <span className="link-label">Public Duck Race Link (share/project this):</span>
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => void handleCopyLink(rouletteUrl, 'roulette')}
                  >
                    {copiedTarget === 'roulette' ? '✓ Copied' : 'Copy'}
                  </button>
                </div>
                <code>{rouletteUrl}</code>
              </div>

              <div className="link-box">
                <div className="link-box-row">
                  <span className="link-label">Private Admin Link (keep for yourself):</span>
                  <button
                    type="button"
                    className="btn-link"
                    onClick={() => void handleCopyLink(adminUrl, 'admin')}
                  >
                    {copiedTarget === 'admin' ? '✓ Copied' : 'Copy'}
                  </button>
                </div>
                <code>{adminUrl}</code>
              </div>
            </section>
          )}
        </div>
      </main>
    </div>
  );
}
