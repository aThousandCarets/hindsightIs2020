import test from 'node:test';
import assert from 'node:assert/strict';
import { step as stepPayload } from '../functions/api/v1/koban_gen/w2_replay_payload_gate.mjs';
import { step as stepOutcome } from '../functions/api/v1/koban_gen/w2_replay_outcome_policy.mjs';
import { step as stepReqGate } from '../functions/api/v1/koban_gen/w2_leaderboard_request_gate.mjs';
import { step as stepEntry } from '../functions/api/v1/koban_gen/w2_leaderboard_entry_policy.mjs';
import { replayDailyRun } from '../functions/api/v1/replay.js';
import { onRequestGet, onRequestPost } from '../functions/api/v1/leaderboard.js';

test('w2_replay_payload_gate validates params then moves sequentially', () => {
  const bad = stepPayload('pending', 'check_params', { day_ok: true, size_ok: false, clue_ok: true, twist_ok: true });
  assert.equal(bad.next, 'invalid_params');
  const okP = stepPayload('pending', 'check_params', { day_ok: true, size_ok: true, clue_ok: true, twist_ok: true });
  assert.equal(okP.next, 'params_ok');
  const badM = stepPayload(okP.next, 'check_moves', { moves_array: true, moves_nonempty: false, moves_in_bounds: true });
  assert.equal(badM.next, 'invalid_moves');
  const okM = stepPayload(okP.next, 'check_moves', { moves_array: true, moves_nonempty: true, moves_in_bounds: true });
  assert.equal(okM.next, 'moves_ok');
});

test('w2_replay_outcome_policy classifies illegal, path, void, ironman loss, and finalize', () => {
  assert.equal(stepOutcome('pending', 'eval_move', {
    idx_int: false, can_reveal: true, in_path: true, is_finish: false, ironman: false, voids_hit_limit: false,
  }).next, 'illegal_move');
  assert.equal(stepOutcome('pending', 'eval_move', {
    idx_int: true, can_reveal: true, in_path: true, is_finish: true, ironman: false, voids_hit_limit: false,
  }).next, 'path_finish');
  assert.equal(stepOutcome('pending', 'eval_move', {
    idx_int: true, can_reveal: true, in_path: false, is_finish: false, ironman: true, voids_hit_limit: true,
  }).next, 'ironman_lost');
  assert.equal(stepOutcome('pending', 'eval_move', {
    idx_int: true, can_reveal: true, in_path: false, is_finish: false, ironman: false, voids_hit_limit: true,
  }).next, 'void_step');
  assert.equal(stepOutcome('pending', 'finalize', { won: true }).next, 'ok');
  assert.equal(stepOutcome('pending', 'finalize', { won: false }).next, 'incomplete_run');
});

test('w2_leaderboard_request_gate and w2_leaderboard_entry_policy cover GET/POST gates and tiebreakers', () => {
  assert.equal(stepReqGate('pending', 'gate_get', { has_kv: false, day_in_window: true, board_valid: true }).next, 'leaderboard_unconfigured');
  assert.equal(stepReqGate('pending', 'gate_get', { has_kv: true, day_in_window: false, board_valid: true }).next, 'invalid_params');
  assert.equal(stepReqGate('pending', 'gate_post', {
    has_kv: true, json_ok: false, day_in_window: true, board_valid: true, handle_ok: true, run_ok: true,
  }).next, 'invalid_json');
  assert.equal(stepReqGate('pending', 'gate_post', {
    has_kv: true, json_ok: true, day_in_window: true, board_valid: true, handle_ok: true, run_ok: false,
  }).next, 'invalid_run');

  assert.equal(stepEntry('pending', 'compare', {
    moves_lt: false, moves_eq: true, voids_lt: false, voids_eq: true,
    streak_gt: true, streak_eq: false, ts_lt: false, ts_eq: false,
  }).next, 'candidate_better');
  assert.equal(stepEntry('pending', 'compare', {
    moves_lt: false, moves_eq: true, voids_lt: false, voids_eq: true,
    streak_gt: false, streak_eq: true, ts_lt: false, ts_eq: true,
  }).next, 'tie');
  assert.equal(stepEntry('pending', 'upsert', { has_prev: false, candidate_better: false }).next, 'insert_new');
  assert.equal(stepEntry('pending', 'upsert', { has_prev: true, candidate_better: false }).next, 'keep_existing');
  assert.equal(stepEntry('pending', 'upsert', { has_prev: true, candidate_better: true }).next, 'replace_existing');
});

test('replayDailyRun and leaderboard endpoints surface gated errors cleanly', async () => {
  const badParams = replayDailyRun({ day: 'nope', size: 5, clue: 0, twist: 0, moves: [0] });
  assert.equal(badParams.ok, false);
  assert.equal(badParams.error, 'invalid_params');

  const day = Math.floor(Date.now() / 86400000);
  const badMoves = replayDailyRun({ day, size: 5, clue: 0, twist: 0, moves: [] });
  assert.equal(badMoves.ok, false);
  assert.equal(badMoves.error, 'invalid_moves');

  const kv = { async get() { return null; }, async put() {} };
  const badJson = await onRequestPost({
    request: new Request('https://example.test/api/v1/leaderboard', { method: 'POST', body: '{bad' }),
    env: { HINDSIGHT_LB: kv },
  });
  assert.equal(badJson.status, 400);
  assert.equal((await badJson.json()).error, 'invalid_json');

  const outOfWindow = await onRequestGet({
    request: new Request(`https://example.test/api/v1/leaderboard?day=${day - 5}&size=5&clue=0&twist=0`),
    env: { HINDSIGHT_LB: kv },
  });
  assert.equal(outOfWindow.status, 400);
  assert.equal((await outOfWindow.json()).error, 'invalid_params');
});
