import fs from 'node:fs/promises';
import path from 'node:path';

const TMP_FILE = path.join('/tmp', 'rollet-state-v2.json');

const DEFAULT_STATE = {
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

let memoryState = null;

function getKvConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) {
    return { url: url.replace(/\/$/, ''), token };
  }
  return null;
}

async function readState(room) {
  const key = `rollet:room:${room}`;
  const kv = getKvConfig();

  if (kv) {
    try {
      const resp = await fetch(`${kv.url}/get/${encodeURIComponent(key)}`, {
        headers: { Authorization: `Bearer ${kv.token}` }
      });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.result) {
          return { state: JSON.parse(data.result), storage: 'kv' };
        }
      }
    } catch {
      // Fall through to local/memory fallback
    }
  }

  if (memoryState && memoryState[room]) {
    return { state: memoryState[room], storage: 'memory' };
  }

  try {
    const raw = await fs.readFile(TMP_FILE, 'utf8');
    const all = JSON.parse(raw);
    if (all && all[room]) {
      memoryState = all;
      return { state: all[room], storage: 'tmp' };
    }
  } catch {
    // File does not exist yet
  }

  return { state: { ...DEFAULT_STATE }, storage: kv ? 'kv' : 'memory' };
}

async function writeState(room, nextState) {
  const key = `rollet:room:${room}`;
  const kv = getKvConfig();

  if (kv) {
    try {
      await fetch(`${kv.url}/set/${encodeURIComponent(key)}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${kv.token}`,
          'Content-Type': 'text/plain'
        },
        body: JSON.stringify(nextState)
      });
      return 'kv';
    } catch {
      // Fall through to local/memory fallback
    }
  }

  if (!memoryState) {
    memoryState = {};
  }
  memoryState[room] = nextState;

  try {
    await fs.writeFile(TMP_FILE, JSON.stringify(memoryState), 'utf8');
    return 'tmp';
  } catch {
    return 'memory';
  }
}

function sanitizeRoom(raw) {
  if (typeof raw !== 'string') return 'default';
  const cleaned = raw.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '').slice(0, 32);
  return cleaned || 'default';
}

function validateState(body) {
  if (!body || typeof body !== 'object') {
    return { ok: false, error: 'Invalid JSON payload' };
  }

  const title = typeof body.title === 'string' && body.title.trim()
    ? body.title.trim().slice(0, 80)
    : 'Lucky Duck Race';

  const entries = Array.isArray(body.entries)
    ? body.entries
        .filter((e) => e && typeof e.id === 'string' && typeof e.name === 'string' && e.name.trim())
        .slice(0, 200)
        .map((e) => ({
          id: e.id.slice(0, 40),
          name: e.name.trim().slice(0, 60)
        }))
    : DEFAULT_STATE.entries;

  const entryIds = new Set(entries.map((e) => e.id));

  const riggedWinnerId =
    typeof body.riggedWinnerId === 'string' && entryIds.has(body.riggedWinnerId)
      ? body.riggedWinnerId
      : null;

  const lastWinnerId =
    typeof body.lastWinnerId === 'string' && entryIds.has(body.lastWinnerId)
      ? body.lastWinnerId
      : null;

  const winnerQueue = Array.isArray(body.winnerQueue)
    ? body.winnerQueue.filter((id) => typeof id === 'string' && entryIds.has(id)).slice(0, 50)
    : [];

  const history = Array.isArray(body.history)
    ? body.history
        .filter((h) => h && typeof h.name === 'string' && typeof h.timestamp === 'number')
        .slice(0, 100)
        .map((h) => ({
          id: typeof h.id === 'string' ? h.id.slice(0, 40) : String(h.timestamp),
          name: h.name.slice(0, 60),
          timestamp: h.timestamp,
          mode: h.mode === 'chosen' ? 'chosen' : 'random'
        }))
    : [];

  const rawDuration = Number(body.raceDurationSec);
  const raceDurationSec =
    Number.isFinite(rawDuration) && rawDuration >= 3 && rawDuration <= 60
      ? Math.round(rawDuration)
      : 10;

  const rawVolume = Number(body.musicVolume);
  const musicVolume =
    Number.isFinite(rawVolume) && rawVolume >= 0 && rawVolume <= 100
      ? Math.round(rawVolume)
      : 100;

  return {
    ok: true,
    state: {
      title,
      entries,
      riggedWinnerId,
      lastWinnerId,
      winnerQueue,
      removeWinnerAfterSpin: body.removeWinnerAfterSpin !== false,
      resetRigAfterSpin: body.resetRigAfterSpin !== false,
      raceDurationSec,
      musicEnabled: body.musicEnabled !== false,
      soundEnabled: body.soundEnabled !== false,
      musicVolume,
      spinRequestId: typeof body.spinRequestId === 'number' ? body.spinRequestId : 0,
      history,
      updatedAt: typeof body.updatedAt === 'number' ? body.updatedAt : Date.now()
    }
  };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  const room = sanitizeRoom(req.query?.room);

  if (req.method === 'GET') {
    const { state, storage } = await readState(room);
    return res.status(200).json({ ok: true, room, storage, state });
  }

  if (req.method === 'POST') {
    let payload = req.body;
    if (typeof payload === 'string') {
      try {
        payload = JSON.parse(payload);
      } catch {
        return res.status(400).json({ ok: false, error: 'Malformed JSON body' });
      }
    }

    const validated = validateState(payload);
    if (!validated.ok) {
      return res.status(400).json({ ok: false, error: validated.error });
    }

    // Stamp monotonic server-side updatedAt so skewed client clocks never drop updates
    const { state: prevState } = await readState(room);
    const prevUpdatedAt = typeof prevState?.updatedAt === 'number' ? prevState.updatedAt : 0;
    validated.state.updatedAt = Math.max(Date.now(), prevUpdatedAt + 1);

    const storage = await writeState(room, validated.state);
    return res.status(200).json({ ok: true, room, storage, state: validated.state });
  }

  res.setHeader('Allow', 'GET, POST');
  return res.status(405).json({ ok: false, error: 'Method not allowed' });
}
