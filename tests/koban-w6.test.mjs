import test from 'node:test';
import assert from 'node:assert/strict';
import { step as stepHandle } from '../functions/api/v1/koban_gen/w6_leaderboard_handle_policy.mjs';
import { step as stepErrResp } from '../functions/api/v1/koban_gen/w6_leaderboard_error_response_policy.mjs';
import { step as stepMutate } from '../functions/api/v1/koban_gen/w6_leaderboard_upsert_mutate_policy.mjs';
import { step as stepSlice } from '../functions/api/v1/koban_gen/w6_leaderboard_slice_policy.mjs';
import { step as stepChord } from '../functions/api/v1/koban_gen/w6_maze_chordless_policy.mjs';
import { step as stepAttAct } from '../functions/api/v1/koban_gen/w6_maze_attempt_action_policy.mjs';
import { step as stepAdjPath } from '../functions/api/v1/koban_gen/w6_replay_adj_path_policy.mjs';
import { step as stepStateUpd } from '../functions/api/v1/koban_gen/w6_replay_state_update_policy.mjs';
import { generateDailyMaze, replayDailyRun } from '../functions/api/v1/replay.js';
import { onRequestGet, onRequestPost } from '../functions/api/v1/leaderboard.js';

test('w6_leaderboard_handle_policy and w6_leaderboard_error_response_policy classify handles and HTTP responses', () => {
  assert.equal(stepHandle('pending', 'check_handle', { non_empty: true, within_max: true, chars_valid: true }).next, 'valid_handle');
  assert.equal(stepHandle('pending', 'check_handle', { non_empty: false, within_max: true, chars_valid: true }).next, 'empty_handle');
  assert.equal(stepHandle('pending', 'check_handle', { non_empty: true, within_max: false, chars_valid: true }).next, 'too_long');
  assert.equal(stepHandle('pending', 'check_handle', { non_empty: true, within_max: true, chars_valid: false }).next, 'invalid_chars');

  assert.equal(stepErrResp('pending', 'classify_error', { is_ok: true, is_503: false, is_run_err: false }).next, 'pass_through');
  assert.equal(stepErrResp('pending', 'classify_error', { is_ok: false, is_503: true, is_run_err: false }).next, 'http_503_gate');
  assert.equal(stepErrResp('pending', 'classify_error', { is_ok: false, is_503: false, is_run_err: true }).next, 'http_400_run');
  assert.equal(stepErrResp('pending', 'classify_error', { is_ok: false, is_503: false, is_run_err: false }).next, 'http_400_gate');
});

test('w6_leaderboard_upsert_mutate_policy and w6_leaderboard_slice_policy govern writes and caps', () => {
  assert.equal(stepMutate('pending', 'resolve_mutation', { is_insert_new: true, is_replace_existing: false, prev_valid: false }).next, 'append_entry');
  assert.equal(stepMutate('pending', 'resolve_mutation', { is_insert_new: false, is_replace_existing: true, prev_valid: true }).next, 'overwrite_entry');
  assert.equal(stepMutate('pending', 'resolve_mutation', { is_insert_new: false, is_replace_existing: true, prev_valid: false }).next, 'keep_unchanged');
  assert.equal(stepMutate('pending', 'resolve_mutation', { is_insert_new: false, is_replace_existing: false, prev_valid: true }).next, 'keep_unchanged');

  assert.equal(stepSlice('pending', 'check_top', { over_top_limit: true }).next, 'truncate_top');
  assert.equal(stepSlice('pending', 'check_top', { over_top_limit: false }).next, 'keep_all');
  assert.equal(stepSlice('pending', 'check_stored', { over_max_stored: true }).next, 'truncate_stored');
  assert.equal(stepSlice('pending', 'check_stored', { over_max_stored: false }).next, 'keep_all');
});

test('w6_maze_chordless_policy, w6_maze_attempt_action_policy, w6_replay_adj_path_policy, and w6_replay_state_update_policy', () => {
  assert.equal(stepChord('pending', 'check_chordless', { nxt_valid: true, unvisited: true, has_other_neighbor: false }).next, 'chordless');
  assert.equal(stepChord('pending', 'check_chordless', { nxt_valid: false, unvisited: true, has_other_neighbor: false }).next, 'invalid_cell');
  assert.equal(stepChord('pending', 'check_chordless', { nxt_valid: true, unvisited: false, has_other_neighbor: false }).next, 'already_visited');
  assert.equal(stepChord('pending', 'check_chordless', { nxt_valid: true, unvisited: true, has_other_neighbor: true }).next, 'creates_chord');

  assert.equal(stepAttAct('pending', 'resolve_action', { is_accept_maze: true, is_accept_short: false, is_fallback_straight: false }).next, 'break_accepted');
  assert.equal(stepAttAct('pending', 'resolve_action', { is_accept_maze: false, is_accept_short: true, is_fallback_straight: false }).next, 'break_accepted');
  assert.equal(stepAttAct('pending', 'resolve_action', { is_accept_maze: false, is_accept_short: false, is_fallback_straight: true }).next, 'build_straight');
  assert.equal(stepAttAct('pending', 'resolve_action', { is_accept_maze: false, is_accept_short: false, is_fallback_straight: false }).next, 'next_attempt');

  assert.equal(stepAdjPath('pending', 'check_adj', { nb_revealed: true, nb_in_path: true }).next, 'adj_path');
  assert.equal(stepAdjPath('pending', 'check_adj', { nb_revealed: true, nb_in_path: false }).next, 'not_adj_path');
  assert.equal(stepAdjPath('pending', 'check_can_reveal', { in_bounds: true, reveal_allowed: true }).next, 'can_reveal');
  assert.equal(stepAdjPath('pending', 'check_can_reveal', { in_bounds: false, reveal_allowed: true }).next, 'deny_reveal');

  assert.equal(stepStateUpd('pending', 'classify_update', { is_abort_ironman: true, is_void_reset: false, is_win: false, is_new_best: false }).next, 'abort_run');
  assert.equal(stepStateUpd('pending', 'classify_update', { is_abort_ironman: false, is_void_reset: true, is_win: false, is_new_best: false }).next, 'record_void');
  assert.equal(stepStateUpd('pending', 'classify_update', { is_abort_ironman: false, is_void_reset: false, is_win: true, is_new_best: true }).next, 'win_new_best');
  assert.equal(stepStateUpd('pending', 'classify_update', { is_abort_ironman: false, is_void_reset: false, is_win: false, is_new_best: false }).next, 'step_keep_best');
});

test('w6 end-to-end replay and leaderboard parity including handle rejection and top-25 truncation', async () => {
  const day = Math.floor(Date.now() / 86400000);
  const maze = generateDailyMaze(day, 5, 0, 0);
  assert.equal(replayDailyRun({ day, size: 5, clue: 0, twist: 0, moves: maze.path }).ok, true);

  const store = new Map();
  const kv = {
    async get(k) { return store.has(k) ? JSON.parse(store.get(k)) : null; },
    async put(k, v) { store.set(k, v); },
  };
  const badHandle = await onRequestPost({
    request: new Request('https://example.test/api/v1/leaderboard', {
      method: 'POST',
      body: JSON.stringify({ day, size: 5, clue: 0, twist: 0, handle: 'way_too_long_handle_123', moves: maze.path }),
    }),
    env: { HINDSIGHT_LB: kv },
  });
  assert.equal(badHandle.status, 400);

  for (let i = 0; i < 27; i++) {
    const res = await onRequestPost({
      request: new Request('https://example.test/api/v1/leaderboard', {
        method: 'POST',
        body: JSON.stringify({ day, size: 5, clue: 0, twist: 0, handle: `Player_${i}`, moves: maze.path }),
      }),
      env: { HINDSIGHT_LB: kv },
    });
    assert.equal(res.status, 200);
  }
  const getRes = await onRequestGet({
    request: new Request(`https://example.test/api/v1/leaderboard?day=${day}&size=5&clue=0&twist=0`),
    env: { HINDSIGHT_LB: kv },
  });
  assert.equal(getRes.status, 200);
  const payload = await getRes.json();
  assert.equal(payload.entries.length, 25);
});
