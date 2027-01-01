// Cloudflare Pages Function for 000-hindsight-is-2020 daily leaderboards.
import { replayDailyRun } from './replay.js';
import { step as stepReqGate } from './koban_gen/w2_leaderboard_request_gate.mjs';
import { step as stepEntry } from './koban_gen/w2_leaderboard_entry_policy.mjs';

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

function parseBoard(raw) {
  const day = parseIntStrict(raw?.day), size = parseIntStrict(raw?.size);
  const clue = parseIntStrict(raw?.clue), twist = parseIntStrict(raw?.twist);
  const today = Math.floor(Date.now() / 86400000);
  const day_in_window = Number.isInteger(day) && day >= today - 1 && day <= today + 1;
  const board_valid = SIZES.has(size) && (clue === 0 || clue === 1) && (twist === 0 || twist === 1);
  return { day, size, clue, twist, day_in_window, board_valid };
}

function kvKey({ day, size, clue, twist }) {
  return `lb:v1:${day}:${size}:${clue}:${twist}`;
}

function compareEntries(a, b) {
  const res = stepEntry('pending', 'compare', {
    moves_lt: a.moves < b.moves, moves_eq: a.moves === b.moves,
    voids_lt: a.voids < b.voids, voids_eq: a.voids === b.voids,
    streak_gt: a.best_streak > b.best_streak, streak_eq: a.best_streak === b.best_streak,
    ts_lt: a.ts < b.ts, ts_eq: a.ts === b.ts,
  }).next;
  return res === 'candidate_better' ? -1 : res === 'tie' ? 0 : 1;
}

async function readEntries(kv, key) {
  const raw = await kv.get(key, 'json');
  return Array.isArray(raw) ? raw : [];
}

export async function onRequestGet({ request, env }) {
  const sp = new URL(request.url).searchParams;
  const b = parseBoard({ day: sp.get('day'), size: sp.get('size'), clue: sp.get('clue'), twist: sp.get('twist') });
  const gate = stepReqGate('pending', 'gate_get', {
    has_kv: Boolean(env?.HINDSIGHT_LB), day_in_window: b.day_in_window, board_valid: b.board_valid,
  }).next;
  if (gate !== 'allow_get') return json({ ok: false, error: gate }, gate === 'leaderboard_unconfigured' ? 503 : 400);
  const board = { day: b.day, size: b.size, clue: b.clue, twist: b.twist };
  const entries = (await readEntries(env.HINDSIGHT_LB, kvKey(board))).sort(compareEntries);
  return json({ ok: true, ...board, entries: entries.slice(0, TOP_LIMIT) });
}

export async function onRequestPost({ request, env }) {
  const has_kv = Boolean(env?.HINDSIGHT_LB);
  if (!has_kv) return json({ ok: false, error: stepReqGate('pending', 'gate_post', { has_kv }).next }, 503);
  let body = null;
  try {
    body = await request.json();
  } catch (err) {
    body = err ? null : null;
  }
  const json_ok = Boolean(body && typeof body === 'object');
  const b = parseBoard(body);
  const handle = json_ok && typeof body.handle === 'string' ? body.handle : '';
  const handle_ok = HANDLE_RE.test(handle);
  const board = { day: b.day, size: b.size, clue: b.clue, twist: b.twist };
  const run = json_ok && b.day_in_window && b.board_valid && handle_ok
    ? replayDailyRun({ ...board, moves: body.moves }) : null;
  const gate = stepReqGate('pending', 'gate_post', {
    has_kv, json_ok, day_in_window: b.day_in_window, board_valid: b.board_valid,
    handle_ok, run_ok: Boolean(run?.ok),
  }).next;
  if (gate !== 'allow_post') return json({ ok: false, error: gate === 'invalid_run' ? (run?.error || gate) : gate }, 400);
  const candidate = { handle, moves: run.moves, voids: run.voids, best_streak: run.best_streak, par: run.par, ts: Date.now() };
  const key = kvKey(board);
  const existing = await readEntries(env.HINDSIGHT_LB, key);
  const lower = handle.toLowerCase();
  const prevIdx = existing.findIndex((e) => typeof e?.handle === 'string' && e.handle.toLowerCase() === lower);
  const action = stepEntry('pending', 'upsert', {
    has_prev: prevIdx >= 0, candidate_better: prevIdx >= 0 && compareEntries(candidate, existing[prevIdx]) < 0,
  }).next;
  const kept = action === 'keep_existing' ? existing[prevIdx] : candidate;
  if (action === 'insert_new') existing.push(candidate);
  else if (action === 'replace_existing') existing[prevIdx] = candidate;
  existing.sort(compareEntries);
  const capped = existing.slice(0, MAX_STORED);
  await env.HINDSIGHT_LB.put(key, JSON.stringify(capped), { expirationTtl: TTL_SECONDS });
  const idx = capped.findIndex((e) => e.handle.toLowerCase() === lower);
  return json({ ok: true, rank: idx >= 0 ? idx + 1 : null, entry: kept, entries: capped.slice(0, TOP_LIMIT) });
}
