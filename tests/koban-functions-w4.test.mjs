import test from 'node:test';
import assert from 'node:assert/strict';
import { step as stepConfig } from '../functions/api/v1/koban_gen/w4_maze_config_policy.mjs';
import { step as stepDir } from '../functions/api/v1/koban_gen/w4_maze_step_dir_policy.mjs';
import { step as stepAttempt } from '../functions/api/v1/koban_gen/w4_maze_attempt_policy.mjs';
import { step as stepStreak } from '../functions/api/v1/koban_gen/w4_replay_streak_policy.mjs';
import { step as stepParse } from '../functions/api/v1/koban_gen/w4_leaderboard_parse_policy.mjs';
import { step as stepPost } from '../functions/api/v1/koban_gen/w4_leaderboard_post_policy.mjs';
import { generateDailyMaze, replayDailyRun } from '../functions/api/v1/replay.js';
import { onRequestGet, onRequestPost } from '../functions/api/v1/leaderboard.js';

test('w4_maze_config_policy resolves size min_len tiers and zero-seed fallback', () => {
  assert.equal(stepConfig('pending', 'resolve_min_len', { is_size_9: true, is_size_7: false }).next, 'min_18');
  assert.equal(stepConfig('pending', 'resolve_min_len', { is_size_9: false, is_size_7: true }).next, 'min_12');
  assert.equal(stepConfig('pending', 'resolve_min_len', { is_size_9: false, is_size_7: false }).next, 'min_default');
  assert.equal(stepConfig('pending', 'resolve_seed', { seed_zero: true }).next, 'fallback_seed');
  assert.equal(stepConfig('pending', 'resolve_seed', { seed_zero: false }).next, 'use_seed');
});

test('w4_maze_step_dir_policy guards 4-way bounds and out_of_bounds', () => {
  const base = { d_up: false, d_left: false, d_right: false, can_up: false, can_left: false, can_right: false, can_down: false };
  assert.equal(stepDir('pending', 'pick_dir', { ...base, d_up: true, can_up: true }).next, 'step_up');
  assert.equal(stepDir('pending', 'pick_dir', { ...base, d_up: true, can_up: false }).next, 'out_of_bounds');
  assert.equal(stepDir('pending', 'pick_dir', { ...base, d_left: true, can_left: true }).next, 'step_left');
  assert.equal(stepDir('pending', 'pick_dir', { ...base, d_right: true, can_right: true }).next, 'step_right');
  assert.equal(stepDir('pending', 'pick_dir', { ...base, can_down: true }).next, 'step_down');
  assert.equal(stepDir('pending', 'pick_dir', base).next, 'out_of_bounds');
});

test('w4_maze_attempt_policy governs accept, retry, short-final, and straight fallback', () => {
  assert.equal(stepAttempt('pending', 'check_attempt', { at_top: true, meets_min: true, last_attempt: false }).next, 'accept_maze');
  assert.equal(stepAttempt('pending', 'check_attempt', { at_top: true, meets_min: false, last_attempt: false }).next, 'retry_attempt');
  assert.equal(stepAttempt('pending', 'check_attempt', { at_top: true, meets_min: false, last_attempt: true }).next, 'accept_short');
  assert.equal(stepAttempt('pending', 'check_attempt', { at_top: false, meets_min: false, last_attempt: true }).next, 'fallback_straight');
});

test('w4_replay_streak_policy classifies win, step, void reset, and ironman abort', () => {
  assert.equal(stepStreak('pending', 'apply_outcome', { is_path_finish: true, is_path_step: false, is_ironman_lost: false, beats_best: true }).next, 'win_new_best');
  assert.equal(stepStreak('pending', 'apply_outcome', { is_path_finish: false, is_path_step: true, is_ironman_lost: false, beats_best: false }).next, 'step_keep_best');
  assert.equal(stepStreak('pending', 'apply_outcome', { is_path_finish: false, is_path_step: false, is_ironman_lost: true, beats_best: false }).next, 'abort_ironman');
  assert.equal(stepStreak('pending', 'apply_outcome', { is_path_finish: false, is_path_step: false, is_ironman_lost: false, beats_best: false }).next, 'void_reset');
});

test('w4_leaderboard_parse_policy and w4_leaderboard_post_policy match GET/POST runtime', async () => {
  assert.equal(stepParse('pending', 'classify_int', { is_num: true, is_int: true, is_str: false, matches_int: false }).next, 'use_number');
  assert.equal(stepParse('pending', 'classify_int', { is_num: false, is_int: false, is_str: true, matches_int: true }).next, 'parse_string');
  assert.equal(stepParse('pending', 'classify_int', { is_num: true, is_int: false, is_str: false, matches_int: false }).next, 'invalid_nan');
  assert.equal(stepParse('pending', 'check_board', { size_ok: true, clue_ok: true, twist_ok: true }).next, 'valid_board');
  assert.equal(stepParse('pending', 'check_board', { size_ok: false, clue_ok: true, twist_ok: true }).next, 'invalid_board');
  assert.equal(stepPost('pending', 'should_replay', { has_kv: true, json_ok: true, day_in_window: true, board_valid: true, handle_ok: true }).next, 'run_replay');
  assert.equal(stepPost('pending', 'should_replay', { has_kv: true, json_ok: true, day_in_window: true, board_valid: true, handle_ok: false }).next, 'skip_replay');
  assert.equal(stepPost('pending', 'classify_rank', { found_in_capped: true, in_top_limit: true }).next, 'ranked_top');
  assert.equal(stepPost('pending', 'classify_rank', { found_in_capped: true, in_top_limit: false }).next, 'ranked_stored');
  assert.equal(stepPost('pending', 'classify_rank', { found_in_capped: false, in_top_limit: false }).next, 'unranked');

  const day = Math.floor(Date.now() / 86400000);
  const maze = generateDailyMaze(day, 7, 1, 0);
  const okRun = replayDailyRun({ day, size: 7, clue: 1, twist: 0, moves: maze.path });
  assert.equal(okRun.ok, true);
  assert.equal(okRun.best_streak, maze.plen);

  const store = new Map();
  const kv = {
    async get(k) { return store.has(k) ? JSON.parse(store.get(k)) : null; },
    async put(k, v) { store.set(k, v); },
  };
  const postRes = await onRequestPost({
    request: new Request('https://example.test/api/v1/leaderboard', {
      method: 'POST',
      body: JSON.stringify({ day: String(day), size: '7', clue: '1', twist: '0', handle: 'CraneOps', moves: maze.path }),
    }),
    env: { HINDSIGHT_LB: kv },
  });
  assert.equal(postRes.status, 200);
  const postBody = await postRes.json();
  assert.equal(postBody.ok, true);
  assert.equal(postBody.rank, 1);

  const getRes = await onRequestGet({
    request: new Request(`https://example.test/api/v1/leaderboard?day=${day}&size=7&clue=1&twist=0`),
    env: { HINDSIGHT_LB: kv },
  });
  assert.equal(getRes.status, 200);
  assert.equal((await getRes.json()).entries.length, 1);
});
