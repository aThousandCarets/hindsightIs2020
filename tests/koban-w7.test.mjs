import test from 'node:test';
import assert from 'node:assert/strict';
import { step as stepFlags } from '../functions/api/v1/koban_gen/w7_leaderboard_board_flags_policy.mjs';
import { step as stepOrder } from '../functions/api/v1/koban_gen/w7_leaderboard_order_policy.mjs';
import { step as stepErrPay } from '../functions/api/v1/koban_gen/w7_leaderboard_error_payload_policy.mjs';
import { step as stepRankFmt } from '../functions/api/v1/koban_gen/w7_leaderboard_rank_format_policy.mjs';
import { step as stepCommit } from '../functions/api/v1/koban_gen/w7_maze_move_commit_policy.mjs';
import { step as stepTally } from '../functions/api/v1/koban_gen/w7_maze_tally_policy.mjs';
import { step as stepRepGate } from '../functions/api/v1/koban_gen/w7_replay_gate_policy.mjs';
import { step as stepProgress } from '../functions/api/v1/koban_gen/w7_replay_progress_policy.mjs';
import { generateDailyMaze, replayDailyRun } from '../functions/api/v1/replay.js';
import { onRequestGet, onRequestPost } from '../functions/api/v1/leaderboard.js';

test('w7 leaderboard policies classify board flags, compare order, error payload, and rank format', () => {
  assert.equal(stepFlags('pending', 'check_size', { is_5: true, is_7: false, is_9: false }).next, 'valid_size');
  assert.equal(stepFlags('pending', 'check_size', { is_5: false, is_7: false, is_9: false }).next, 'invalid_size');
  assert.equal(stepFlags('pending', 'check_flag', { is_zero: true, is_one: false }).next, 'valid_flag');
  assert.equal(stepFlags('pending', 'check_flag', { is_zero: false, is_one: false }).next, 'invalid_flag');

  assert.equal(stepOrder('pending', 'resolve_cmp', { is_better: true, is_tie: false }).next, 'order_lt');
  assert.equal(stepOrder('pending', 'resolve_cmp', { is_better: false, is_tie: true }).next, 'order_eq');
  assert.equal(stepOrder('pending', 'resolve_cmp', { is_better: false, is_tie: false }).next, 'order_gt');

  assert.equal(stepErrPay('pending', 'resolve_payload', { is_503_gate: true, is_400_run: false }).next, 'status_503_gate');
  assert.equal(stepErrPay('pending', 'resolve_payload', { is_503_gate: false, is_400_run: true }).next, 'status_400_run');
  assert.equal(stepErrPay('pending', 'resolve_payload', { is_503_gate: false, is_400_run: false }).next, 'status_400_gate');

  assert.equal(stepRankFmt('pending', 'resolve_body_read', { has_kv: true }).next, 'read_json');
  assert.equal(stepRankFmt('pending', 'resolve_body_read', { has_kv: false }).next, 'skip_json');
  assert.equal(stepRankFmt('pending', 'resolve_rank', { is_unranked: false, idx_non_neg: true }).next, 'one_based_rank');
  assert.equal(stepRankFmt('pending', 'resolve_rank', { is_unranked: true, idx_non_neg: true }).next, 'null_rank');
});

test('w7 maze and replay policies govern move commit, cell tally, early gates, and progress/finalize', () => {
  assert.equal(stepCommit('pending', 'check_commit', { nxt_valid: true, move_allowed: true }).next, 'commit_move');
  assert.equal(stepCommit('pending', 'check_commit', { nxt_valid: true, move_allowed: false }).next, 'skip_try');
  assert.equal(stepTally('pending', 'check_cell', { in_path: true }).next, 'count_cell');
  assert.equal(stepTally('pending', 'check_cell', { in_path: false }).next, 'skip_cell');

  assert.equal(stepRepGate('pending', 'check_params_gate', { params_ok: true }).next, 'proceed_maze');
  assert.equal(stepRepGate('pending', 'check_params_gate', { params_ok: false }).next, 'reject_params');
  assert.equal(stepRepGate('pending', 'check_moves_gate', { moves_ok: true }).next, 'proceed_sim');
  assert.equal(stepRepGate('pending', 'check_moves_gate', { moves_ok: false }).next, 'reject_moves');
  assert.equal(stepRepGate('pending', 'check_legal_gate', { is_illegal: true }).next, 'reject_illegal');
  assert.equal(stepRepGate('pending', 'check_legal_gate', { is_illegal: false }).next, 'apply_reveal');

  assert.equal(stepProgress('pending', 'resolve_progress', { is_win_new_best: true, is_win_keep_best: false, is_step_new_best: false }).next, 'set_win_and_best');
  assert.equal(stepProgress('pending', 'resolve_progress', { is_win_new_best: false, is_win_keep_best: true, is_step_new_best: false }).next, 'set_win_only');
  assert.equal(stepProgress('pending', 'resolve_progress', { is_win_new_best: false, is_win_keep_best: false, is_step_new_best: true }).next, 'set_best_only');
  assert.equal(stepProgress('pending', 'resolve_progress', { is_win_new_best: false, is_win_keep_best: false, is_step_new_best: false }).next, 'keep_progress');
  assert.equal(stepProgress('pending', 'check_finalize', { is_ok: true }).next, 'return_ok');
  assert.equal(stepProgress('pending', 'check_finalize', { is_ok: false }).next, 'return_err');
});

test('w7 end-to-end replay and leaderboard parity across 5x5, 7x7, and 9x9 boards', async () => {
  const day = Math.floor(Date.now() / 86400000);
  for (const size of [5, 7, 9]) {
    const maze = generateDailyMaze(day, size, 0, 0);
    const run = replayDailyRun({ day, size, clue: 0, twist: 0, moves: maze.path });
    assert.equal(run.ok, true);
    assert.equal(run.error, null);
    assert.equal(run.moves, maze.plen);
  }
  const maze = generateDailyMaze(day, 5, 1, 0);
  const store = new Map();
  const kv = {
    async get(k) { return store.has(k) ? JSON.parse(store.get(k)) : null; },
    async put(k, v) { store.set(k, v); },
  };
  const postRes = await onRequestPost({
    request: new Request('https://example.test/api/v1/leaderboard', {
      method: 'POST',
      body: JSON.stringify({ day, size: 5, clue: 1, twist: 0, handle: 'Wave7Ace', moves: maze.path }),
    }),
    env: { HINDSIGHT_LB: kv },
  });
  assert.equal(postRes.status, 200);
  const postData = await postRes.json();
  assert.equal(postData.ok, true);
  assert.equal(postData.rank, 1);

  const badGet = await onRequestGet({
    request: new Request(`https://example.test/api/v1/leaderboard?day=${day}&size=6&clue=0&twist=0`),
    env: { HINDSIGHT_LB: kv },
  });
  assert.equal(badGet.status, 400);
});
