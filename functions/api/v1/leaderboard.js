// Cloudflare Pages Function for 000-hindsight-is-2020 daily leaderboards.
import { replayDailyRun } from './replay.js';
import { step as stepReqGate } from './koban_gen/w2_leaderboard_request_gate.mjs';
import { step as stepEntry } from './koban_gen/w2_leaderboard_entry_policy.mjs';
import { step as stepHttp } from './koban_gen/w3_leaderboard_http_policy.mjs';
import { step as stepParse } from './koban_gen/w4_leaderboard_parse_policy.mjs';
import { step as stepPost } from './koban_gen/w4_leaderboard_post_policy.mjs';
import { step as stepDayWin } from './koban_gen/w5_leaderboard_day_window_policy.mjs';
import { step as stepKvRead } from './koban_gen/w5_leaderboard_kv_read_policy.mjs';
import { step as stepBody } from './koban_gen/w5_leaderboard_body_policy.mjs';
import { step as stepMatch } from './koban_gen/w5_leaderboard_match_policy.mjs';
import { step as stepHandle } from './koban_gen/w6_leaderboard_handle_policy.mjs';
import { step as stepErrResp } from './koban_gen/w6_leaderboard_error_response_policy.mjs';
import { step as stepMutate } from './koban_gen/w6_leaderboard_upsert_mutate_policy.mjs';
import { step as stepSlice } from './koban_gen/w6_leaderboard_slice_policy.mjs';
const HANDLE_RE = /^[A-Za-z0-9_-]{1,16}$/;
const SIZES = new Set([5, 7, 9]);
const TTL_SECONDS = 1209600, MAX_STORED = 50, TOP_LIMIT = 25;
const HEADERS = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: HEADERS });
const kvKey = ({ day, size, clue, twist }) => `lb:v1:${day}:${size}:${clue}:${twist}`;
function parseIntStrict(v) {
  const is_str = typeof v === 'string', trimmed = is_str ? v.trim() : '';
  const cls = stepParse('pending', 'classify_int', { is_num: typeof v === 'number', is_int: Number.isInteger(v), is_str, matches_int: is_str && /^-?\d+$/.test(trimmed) }).next;
  return cls === 'use_number' ? v : cls === 'parse_string' ? Number(trimmed) : NaN;
}
function parseBoard(raw) {
  const day = parseIntStrict(raw?.day), size = parseIntStrict(raw?.size), clue = parseIntStrict(raw?.clue), twist = parseIntStrict(raw?.twist);
  const today = Math.floor(Date.now() / 86400000);
  const board_valid = stepParse('pending', 'check_board', { size_ok: SIZES.has(size), clue_ok: clue === 0 || clue === 1, twist_ok: twist === 0 || twist === 1 }).next === 'valid_board';
  return {
    board: { day, size, clue, twist },
    day_in_window: stepDayWin('pending', 'check_window', { is_int: Number.isInteger(day), ge_min: day >= today - 1, le_max: day <= today + 1 }).next === 'in_window',
    board_valid,
  };
}
function gateResponse(gate, allowState, runError = null) {
  const cls = stepHttp('pending', 'classify_response', {
    is_allow: gate === allowState, is_unconfigured: gate === 'leaderboard_unconfigured', is_invalid_run: gate === 'invalid_run', has_run_error: Boolean(runError),
  }).next;
  const errKind = stepErrResp('pending', 'classify_error', { is_ok: cls === 'ok_200', is_503: cls === 'err_503', is_run_err: cls === 'err_400_run' }).next;
  if (errKind === 'pass_through') return null;
  return json({ ok: false, error: errKind === 'http_400_run' ? runError : gate }, errKind === 'http_503_gate' ? 503 : 400);
}
function compareEntries(a, b) {
  const res = stepEntry('pending', 'compare', {
    moves_lt: a.moves < b.moves, moves_eq: a.moves === b.moves, voids_lt: a.voids < b.voids, voids_eq: a.voids === b.voids,
    streak_gt: a.best_streak > b.best_streak, streak_eq: a.best_streak === b.best_streak, ts_lt: a.ts < b.ts, ts_eq: a.ts === b.ts,
  }).next;
  return res === 'candidate_better' ? -1 : res === 'tie' ? 0 : 1;
}
async function readEntries(kv, key) {
  const raw = await kv.get(key, 'json'), is_array = Array.isArray(raw);
  return stepKvRead('pending', 'check_payload', { is_array, has_items: is_array && raw.length > 0 }).next === 'use_entries' ? raw : [];
}
export async function onRequestGet({ request, env }) {
  const sp = new URL(request.url).searchParams;
  const { board, day_in_window, board_valid } = parseBoard(Object.fromEntries(['day', 'size', 'clue', 'twist'].map((k) => [k, sp.get(k)])));
  const gate = stepReqGate('pending', 'gate_get', { has_kv: Boolean(env?.HINDSIGHT_LB), day_in_window, board_valid }).next;
  const denied = gateResponse(gate, 'allow_get');
  if (denied) return denied;
  const entries = (await readEntries(env.HINDSIGHT_LB, kvKey(board))).sort(compareEntries);
  const top = stepSlice('pending', 'check_top', { over_top_limit: entries.length > TOP_LIMIT }).next === 'truncate_top' ? entries.slice(0, TOP_LIMIT) : entries;
  return json({ ok: true, ...board, entries: top });
}
export async function onRequestPost({ request, env }) {
  const has_kv = Boolean(env?.HINDSIGHT_LB);
  const body = has_kv ? await request.json().catch(() => null) : null;
  const body_obj = Boolean(body && typeof body === 'object');
  const bodyCls = stepBody('pending', 'check_body', { has_kv, body_obj, handle_str: body_obj && typeof body.handle === 'string' }).next;
  const json_ok = bodyCls !== 'no_body', handle = bodyCls === 'extract_handle' ? body.handle : '';
  const { board, day_in_window, board_valid } = parseBoard(body);
  const handle_ok = stepHandle('pending', 'check_handle', { non_empty: handle.length > 0, within_max: handle.length <= 16, chars_valid: HANDLE_RE.test(handle) }).next === 'valid_handle';
  const doReplay = stepPost('pending', 'should_replay', { has_kv, json_ok, day_in_window, board_valid, handle_ok }).next === 'run_replay';
  const run = doReplay ? replayDailyRun({ ...board, moves: body.moves }) : null;
  const gate = stepReqGate('pending', 'gate_post', { has_kv, json_ok, day_in_window, board_valid, handle_ok, run_ok: Boolean(run?.ok) }).next;
  const denied = gateResponse(gate, 'allow_post', run?.error);
  if (denied) return denied;
  const candidate = { handle, moves: run.moves, voids: run.voids, best_streak: run.best_streak, par: run.par, ts: Date.now() };
  const key = kvKey(board), existing = await readEntries(env.HINDSIGHT_LB, key), lower = handle.toLowerCase();
  const isHandle = (e) => stepMatch('pending', 'check_handle_match', { entry_is_str: typeof e?.handle === 'string', case_eq: typeof e?.handle === 'string' && e.handle.toLowerCase() === lower }).next === 'matched';
  const prevIdx = existing.findIndex(isHandle);
  const action = stepEntry('pending', 'upsert', { has_prev: prevIdx >= 0, candidate_better: prevIdx >= 0 && compareEntries(candidate, existing[prevIdx]) < 0 }).next;
  const kept = stepMatch('pending', 'select_kept', { is_keep_existing: action === 'keep_existing' }).next === 'keep_prev' ? existing[prevIdx] : candidate;
  const mut = stepMutate('pending', 'resolve_mutation', { is_insert_new: action === 'insert_new', is_replace_existing: action === 'replace_existing', prev_valid: prevIdx >= 0 }).next;
  if (mut === 'append_entry') existing.push(candidate);
  else if (mut === 'overwrite_entry') existing[prevIdx] = candidate;
  const sorted = existing.sort(compareEntries);
  const capped = stepSlice('pending', 'check_stored', { over_max_stored: sorted.length > MAX_STORED }).next === 'truncate_stored' ? sorted.slice(0, MAX_STORED) : sorted;
  await env.HINDSIGHT_LB.put(key, JSON.stringify(capped), { expirationTtl: TTL_SECONDS });
  const idx = capped.findIndex(isHandle);
  const rankCls = stepPost('pending', 'classify_rank', { found_in_capped: idx >= 0, in_top_limit: idx >= 0 && idx < TOP_LIMIT }).next;
  const top = stepSlice('pending', 'check_top', { over_top_limit: capped.length > TOP_LIMIT }).next === 'truncate_top' ? capped.slice(0, TOP_LIMIT) : capped;
  return json({ ok: true, rank: rankCls === 'unranked' ? null : idx + 1, entry: kept, entries: top });
}
