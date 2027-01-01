// Cloudflare Pages Function for 000-hindsight-is-2020 daily leaderboards.
import { replayDailyRun } from './replay.js';
import { step as stepReqGate } from './koban_gen/w2_leaderboard_request_gate.mjs';
import { step as stepEntry } from './koban_gen/w2_leaderboard_entry_policy.mjs';
import { step as stepHttp } from './koban_gen/w3_leaderboard_http_policy.mjs';
import { step as stepParse } from './koban_gen/w4_leaderboard_parse_policy.mjs';
import { step as stepPost } from './koban_gen/w4_leaderboard_post_policy.mjs';

const HANDLE_RE = /^[A-Za-z0-9_-]{1,16}$/;
const SIZES = new Set([5, 7, 9]);
const TTL_SECONDS = 1209600, MAX_STORED = 50, TOP_LIMIT = 25;
const HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: HEADERS });
const kvKey = ({ day, size, clue, twist }) => `lb:v1:${day}:${size}:${clue}:${twist}`;
function parseIntStrict(v) {
  const is_str = typeof v === 'string', trimmed = is_str ? v.trim() : '';
  const cls = stepParse('pending', 'classify_int', {
    is_num: typeof v === 'number', is_int: Number.isInteger(v), is_str, matches_int: is_str && /^-?\d+$/.test(trimmed),
  }).next;
  return cls === 'use_number' ? v : cls === 'parse_string' ? Number(trimmed) : NaN;
}

function parseBoard(raw) {
  const day = parseIntStrict(raw?.day), size = parseIntStrict(raw?.size);
  const clue = parseIntStrict(raw?.clue), twist = parseIntStrict(raw?.twist);
  const today = Math.floor(Date.now() / 86400000);
  const board_valid = stepParse('pending', 'check_board', {
    size_ok: SIZES.has(size), clue_ok: clue === 0 || clue === 1, twist_ok: twist === 0 || twist === 1,
  }).next === 'valid_board';
  return {
    board: { day, size, clue, twist },
    day_in_window: Number.isInteger(day) && day >= today - 1 && day <= today + 1,
    board_valid,
  };
}

function gateResponse(gate, allowState, runError = null) {
  const cls = stepHttp('pending', 'classify_response', {
    is_allow: gate === allowState, is_unconfigured: gate === 'leaderboard_unconfigured',
    is_invalid_run: gate === 'invalid_run', has_run_error: Boolean(runError),
  }).next;
  if (cls === 'ok_200') return null;
  return json({ ok: false, error: cls === 'err_400_run' ? runError : gate }, cls === 'err_503' ? 503 : 400);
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
  const { board, day_in_window, board_valid } = parseBoard(Object.fromEntries(['day', 'size', 'clue', 'twist'].map((k) => [k, sp.get(k)])));
  const gate = stepReqGate('pending', 'gate_get', { has_kv: Boolean(env?.HINDSIGHT_LB), day_in_window, board_valid }).next;
  const denied = gateResponse(gate, 'allow_get');
  if (denied) return denied;
  const entries = (await readEntries(env.HINDSIGHT_LB, kvKey(board))).sort(compareEntries);
  return json({ ok: true, ...board, entries: entries.slice(0, TOP_LIMIT) });
}

export async function onRequestPost({ request, env }) {
  const has_kv = Boolean(env?.HINDSIGHT_LB);
  const body = has_kv ? await request.json().catch(() => null) : null;
  const json_ok = Boolean(body && typeof body === 'object');
  const { board, day_in_window, board_valid } = parseBoard(body);
  const handle = json_ok && typeof body.handle === 'string' ? body.handle : '';
  const handle_ok = HANDLE_RE.test(handle);
  const doReplay = stepPost('pending', 'should_replay', { has_kv, json_ok, day_in_window, board_valid, handle_ok }).next === 'run_replay';
  const run = doReplay ? replayDailyRun({ ...board, moves: body.moves }) : null;
  const gate = stepReqGate('pending', 'gate_post', {
    has_kv, json_ok, day_in_window, board_valid, handle_ok, run_ok: Boolean(run?.ok),
  }).next;
  const denied = gateResponse(gate, 'allow_post', run?.error);
  if (denied) return denied;
  const candidate = { handle, moves: run.moves, voids: run.voids, best_streak: run.best_streak, par: run.par, ts: Date.now() };
  const key = kvKey(board), existing = await readEntries(env.HINDSIGHT_LB, key), lower = handle.toLowerCase();
  const prevIdx = existing.findIndex((e) => typeof e?.handle === 'string' && e.handle.toLowerCase() === lower);
  const action = stepEntry('pending', 'upsert', {
    has_prev: prevIdx >= 0, candidate_better: prevIdx >= 0 && compareEntries(candidate, existing[prevIdx]) < 0,
  }).next;
  const kept = action === 'keep_existing' ? existing[prevIdx] : candidate;
  if (action === 'insert_new') existing.push(candidate);
  else if (action === 'replace_existing') existing[prevIdx] = candidate;
  const capped = existing.sort(compareEntries).slice(0, MAX_STORED);
  await env.HINDSIGHT_LB.put(key, JSON.stringify(capped), { expirationTtl: TTL_SECONDS });
  const idx = capped.findIndex((e) => e.handle.toLowerCase() === lower);
  const rankCls = stepPost('pending', 'classify_rank', { found_in_capped: idx >= 0, in_top_limit: idx >= 0 && idx < TOP_LIMIT }).next;
  return json({ ok: true, rank: rankCls === 'unranked' ? null : idx + 1, entry: kept, entries: capped.slice(0, TOP_LIMIT) });
}
