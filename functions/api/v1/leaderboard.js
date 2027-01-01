// Cloudflare Pages Function for 000-hindsight-is-2020 daily leaderboards.
import { replayDailyRun } from './replay.js';

const HANDLE_RE = /^[A-Za-z0-9_-]{1,16}$/;
const SIZES = new Set([5, 7, 9]);
const TTL_SECONDS = 1209600;
const MAX_STORED = 50;
const TOP_LIMIT = 25;

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function parseIntStrict(v) {
  if (typeof v === 'number') return Number.isInteger(v) ? v : NaN;
  if (typeof v === 'string' && /^-?\d+$/.test(v.trim())) return Number(v.trim());
  return NaN;
}

function validateBoard(raw) {
  const day = parseIntStrict(raw.day);
  const size = parseIntStrict(raw.size);
  const clue = parseIntStrict(raw.clue);
  const twist = parseIntStrict(raw.twist);
  const today = Math.floor(Date.now() / 86400000);
  if (!Number.isInteger(day) || day < today - 1 || day > today + 1) return null;
  if (!SIZES.has(size) || (clue !== 0 && clue !== 1) || (twist !== 0 && twist !== 1)) return null;
  return { day, size, clue, twist };
}

function kvKey({ day, size, clue, twist }) {
  return `lb:v1:${day}:${size}:${clue}:${twist}`;
}

function compareEntries(a, b) {
  return a.moves - b.moves || a.voids - b.voids || b.best_streak - a.best_streak || a.ts - b.ts;
}

async function readEntries(kv, key) {
  const raw = await kv.get(key, 'json');
  return Array.isArray(raw) ? raw : [];
}

export async function onRequestGet({ request, env }) {
  if (!env?.HINDSIGHT_LB) return json({ ok: false, error: 'leaderboard_unconfigured' }, 503);
  const sp = new URL(request.url).searchParams;
  const board = validateBoard({
    day: sp.get('day'), size: sp.get('size'), clue: sp.get('clue'), twist: sp.get('twist'),
  });
  if (!board) return json({ ok: false, error: 'invalid_params' }, 400);
  const entries = (await readEntries(env.HINDSIGHT_LB, kvKey(board))).sort(compareEntries);
  return json({ ok: true, ...board, entries: entries.slice(0, TOP_LIMIT) });
}

export async function onRequestPost({ request, env }) {
  if (!env?.HINDSIGHT_LB) return json({ ok: false, error: 'leaderboard_unconfigured' }, 503);
  let body;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false, error: 'invalid_json' }, 400);
  }
  if (!body || typeof body !== 'object') return json({ ok: false, error: 'invalid_json' }, 400);
  const board = validateBoard(body);
  if (!board) return json({ ok: false, error: 'invalid_params' }, 400);
  const handle = typeof body.handle === 'string' ? body.handle : '';
  if (!HANDLE_RE.test(handle)) return json({ ok: false, error: 'invalid_handle' }, 400);

  const run = replayDailyRun({ ...board, moves: body.moves });
  if (!run.ok) return json({ ok: false, error: run.error || 'invalid_run' }, 400);

  const candidate = {
    handle, moves: run.moves, voids: run.voids, best_streak: run.best_streak, par: run.par, ts: Date.now(),
  };
  const key = kvKey(board);
  const existing = await readEntries(env.HINDSIGHT_LB, key);
  const lower = handle.toLowerCase();
  const prevIdx = existing.findIndex((e) => typeof e?.handle === 'string' && e.handle.toLowerCase() === lower);
  let kept = candidate;
  if (prevIdx >= 0) {
    kept = compareEntries(candidate, existing[prevIdx]) < 0 ? candidate : existing[prevIdx];
    existing[prevIdx] = kept;
  } else {
    existing.push(candidate);
  }
  existing.sort(compareEntries);
  const capped = existing.slice(0, MAX_STORED);
  await env.HINDSIGHT_LB.put(key, JSON.stringify(capped), { expirationTtl: TTL_SECONDS });
  const idx = capped.findIndex((e) => e.handle.toLowerCase() === lower);
  return json({ ok: true, rank: idx >= 0 ? idx + 1 : null, entry: kept, entries: capped.slice(0, TOP_LIMIT) });
}
