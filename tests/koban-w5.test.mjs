import test from 'node:test';
import assert from 'node:assert/strict';
import { step as stepDayWin } from '../functions/api/v1/koban_gen/w5_leaderboard_day_window_policy.mjs';
import { step as stepKvRead } from '../functions/api/v1/koban_gen/w5_leaderboard_kv_read_policy.mjs';
import { step as stepBody } from '../functions/api/v1/koban_gen/w5_leaderboard_body_policy.mjs';
import { step as stepMatch } from '../functions/api/v1/koban_gen/w5_leaderboard_match_policy.mjs';
import { step as stepNeighbor } from '../functions/api/v1/koban_gen/w5_maze_neighbor_policy.mjs';
import { step as stepDfsCtrl } from '../functions/api/v1/koban_gen/w5_maze_dfs_control_policy.mjs';
import { step as stepTurn } from '../functions/api/v1/koban_gen/w5_maze_turn_policy.mjs';
import { step as stepBounds } from '../functions/api/v1/koban_gen/w5_replay_bounds_policy.mjs';
import { generateDailyMaze, replayDailyRun } from '../functions/api/v1/replay.js';
import { onRequestGet, onRequestPost } from '../functions/api/v1/leaderboard.js';

test('w5_leaderboard_day_window_policy classifies integer and window bounds', () => {
  assert.equal(stepDayWin('pending', 'check_window', { is_int: true, ge_min: true, le_max: true }).next, 'in_window');
  assert.equal(stepDayWin('pending', 'check_window', { is_int: false, ge_min: true, le_max: true }).next, 'not_int');
  assert.equal(stepDayWin('pending', 'check_window', { is_int: true, ge_min: false, le_max: true }).next, 'too_old');
  assert.equal(stepDayWin('pending', 'check_window', { is_int: true, ge_min: true, le_max: false }).next, 'too_new');
});

test('w5_leaderboard_kv_read_policy and w5_leaderboard_body_policy normalize KV and POST payloads', () => {
  assert.equal(stepKvRead('pending', 'check_payload', { is_array: true, has_items: true }).next, 'use_entries');
  assert.equal(stepKvRead('pending', 'check_payload', { is_array: true, has_items: false }).next, 'empty_list');
  assert.equal(stepKvRead('pending', 'check_payload', { is_array: false, has_items: false }).next, 'invalid_fallback');
  assert.equal(stepBody('pending', 'check_body', { has_kv: true, body_obj: true, handle_str: true }).next, 'extract_handle');
  assert.equal(stepBody('pending', 'check_body', { has_kv: true, body_obj: true, handle_str: false }).next, 'empty_handle');
  assert.equal(stepBody('pending', 'check_body', { has_kv: false, body_obj: true, handle_str: true }).next, 'no_body');
});

test('w5_leaderboard_match_policy governs case-insensitive match and kept entry selection', () => {
  assert.equal(stepMatch('pending', 'check_handle_match', { entry_is_str: true, case_eq: true }).next, 'matched');
  assert.equal(stepMatch('pending', 'check_handle_match', { entry_is_str: true, case_eq: false }).next, 'no_match');
  assert.equal(stepMatch('pending', 'check_handle_match', { entry_is_str: false, case_eq: true }).next, 'no_match');
  assert.equal(stepMatch('pending', 'select_kept', { is_keep_existing: true }).next, 'keep_prev');
  assert.equal(stepMatch('pending', 'select_kept', { is_keep_existing: false }).next, 'use_candidate');
});

test('w5_maze_neighbor_policy, w5_maze_dfs_control_policy, w5_maze_turn_policy, and w5_replay_bounds_policy match replay', () => {
  assert.equal(stepNeighbor('pending', 'check_any', { up_hit: true, down_hit: false, left_hit: false, right_hit: false }).next, 'hit_up');
  assert.equal(stepNeighbor('pending', 'check_any', { up_hit: false, down_hit: false, left_hit: false, right_hit: true }).next, 'hit_right');
  assert.equal(stepNeighbor('pending', 'check_any', { up_hit: false, down_hit: false, left_hit: false, right_hit: false }).next, 'no_hit');

  assert.equal(stepDfsCtrl('pending', 'check_gate', { is_accept_top: true, is_exhausted: false, is_prune_max: false }).next, 'stop_dfs');
  assert.equal(stepDfsCtrl('pending', 'check_gate', { is_accept_top: false, is_exhausted: false, is_prune_max: false }).next, 'continue_dfs');
  assert.equal(stepDfsCtrl('pending', 'check_step', { moved: true }).next, 'continue_dfs');
  assert.equal(stepDfsCtrl('pending', 'check_step', { moved: false }).next, 'stop_stuck');

  assert.equal(stepTurn('pending', 'check_turn', { same_delta: true }).next, 'straight');
  assert.equal(stepTurn('pending', 'check_turn', { same_delta: false }).next, 'turn');

  assert.equal(stepBounds('pending', 'check_idx', { is_int: true, ge_zero: true, lt_area: true }).next, 'in_bounds');
  assert.equal(stepBounds('pending', 'check_idx', { is_int: false, ge_zero: true, lt_area: true }).next, 'not_int');
  assert.equal(stepBounds('pending', 'check_idx', { is_int: true, ge_zero: false, lt_area: true }).next, 'below_zero');
  assert.equal(stepBounds('pending', 'check_idx', { is_int: true, ge_zero: true, lt_area: false }).next, 'over_area');

  const day = Math.floor(Date.now() / 86400000);
  const maze = generateDailyMaze(day, 5, 0, 0);
  assert.equal(replayDailyRun({ day, size: 5, clue: 0, twist: 0, moves: maze.path }).ok, true);
  assert.equal(replayDailyRun({ day, size: 5, clue: 0, twist: 0, moves: [-1] }).error, 'illegal_move');
  assert.equal(replayDailyRun({ day, size: 5, clue: 0, twist: 0, moves: [25] }).error, 'illegal_move');
});

test('w5 leaderboard runtime parity across GET/POST, window rejection, non-array KV, and case-insensitive upsert', async () => {
  const day = Math.floor(Date.now() / 86400000);
  const maze = generateDailyMaze(day, 7, 0, 0);
  const store = new Map();
  const kv = {
    async get(k) { return store.has(k) ? JSON.parse(store.get(k)) : 'corrupt'; },
    async put(k, v) { store.set(k, v); },
  };
  const outWin = await onRequestGet({
    request: new Request(`https://example.test/api/v1/leaderboard?day=${day - 5}&size=7&clue=0&twist=0`),
    env: { HINDSIGHT_LB: kv },
  });
  assert.equal(outWin.status, 400);

  const post1 = await onRequestPost({
    request: new Request('https://example.test/api/v1/leaderboard', {
      method: 'POST',
      body: JSON.stringify({ day, size: 7, clue: 0, twist: 0, handle: 'WaveFive', moves: maze.path }),
    }),
    env: { HINDSIGHT_LB: kv },
  });
  assert.equal(post1.status, 200);
  const post2 = await onRequestPost({
    request: new Request('https://example.test/api/v1/leaderboard', {
      method: 'POST',
      body: JSON.stringify({ day, size: 7, clue: 0, twist: 0, handle: 'wavefive', moves: maze.path }),
    }),
    env: { HINDSIGHT_LB: kv },
  });
  assert.equal(post2.status, 200);
  const body2 = await post2.json();
  assert.equal(body2.entries.length, 1);
  assert.equal(body2.entry.handle, 'WaveFive');
});
