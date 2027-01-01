import test from 'node:test';
import assert from 'node:assert/strict';
import { step as stepMaze } from '../functions/api/v1/koban_gen/maze_search_policy.mjs';
import { step as stepReveal } from '../functions/api/v1/koban_gen/w3_replay_reveal_gate.mjs';
import { step as stepHttp } from '../functions/api/v1/koban_gen/w3_leaderboard_http_policy.mjs';
import { generateDailyMaze, replayDailyRun } from '../functions/api/v1/replay.js';
import { onRequestPost } from '../functions/api/v1/leaderboard.js';

test('maze_search_policy bind-ts gates dfs stop and short-top deferral', () => {
  assert.equal(stepMaze('pending', 'dfs_gate', {
    budget_ok: true, at_top: true, meets_min: true, over_max: false,
  }).next, 'accept_top');
  assert.equal(stepMaze('pending', 'dfs_gate', {
    budget_ok: true, at_top: false, meets_min: false, over_max: true,
  }).next, 'prune_max');
  assert.equal(stepMaze('pending', 'move_allow', {
    is_chordless: true, is_top_row: true, below_min: true, budget_high: true,
  }).next, 'defer_short_top');
  assert.equal(stepMaze('pending', 'move_allow', {
    is_chordless: true, is_top_row: false, below_min: true, budget_high: true,
  }).next, 'allow');
});

test('w3_replay_reveal_gate enforces start-first, bounds, and adjacency', () => {
  assert.equal(stepReveal('pending', 'check_reveal', {
    game_over: false, in_bounds: true, already_revealed: false, start_revealed: false, is_start: true, has_adj_path: false,
  }).next, 'allow');
  assert.equal(stepReveal('pending', 'check_reveal', {
    game_over: false, in_bounds: true, already_revealed: false, start_revealed: false, is_start: false, has_adj_path: true,
  }).next, 'deny');
  assert.equal(stepReveal('pending', 'check_reveal', {
    game_over: false, in_bounds: true, already_revealed: true, start_revealed: true, is_start: false, has_adj_path: true,
  }).next, 'deny');
  assert.equal(stepReveal('pending', 'check_reveal', {
    game_over: true, in_bounds: true, already_revealed: false, start_revealed: true, is_start: false, has_adj_path: true,
  }).next, 'deny');
});

test('w3_leaderboard_http_policy maps allow, 503, and 400 run/gate errors', () => {
  assert.equal(stepHttp('pending', 'classify_response', {
    is_allow: true, is_unconfigured: false, is_invalid_run: false, has_run_error: false,
  }).next, 'ok_200');
  assert.equal(stepHttp('pending', 'classify_response', {
    is_allow: false, is_unconfigured: true, is_invalid_run: false, has_run_error: false,
  }).next, 'err_503');
  assert.equal(stepHttp('pending', 'classify_response', {
    is_allow: false, is_unconfigured: false, is_invalid_run: true, has_run_error: true,
  }).next, 'err_400_run');
  assert.equal(stepHttp('pending', 'classify_response', {
    is_allow: false, is_unconfigured: false, is_invalid_run: true, has_run_error: false,
  }).next, 'err_400_gate');
});

test('replayDailyRun rejects duplicate reveal and POST surfaces run error via HTTP policy', async () => {
  const day = Math.floor(Date.now() / 86400000);
  const maze = generateDailyMaze(day, 5, 0, 0);
  const dup = replayDailyRun({ day, size: 5, clue: 0, twist: 0, moves: [maze.start, maze.start] });
  assert.equal(dup.ok, false);
  assert.equal(dup.error, 'illegal_move');

  const kv = { async get() { return null; }, async put() {} };
  const res = await onRequestPost({
    request: new Request('https://example.test/api/v1/leaderboard', {
      method: 'POST',
      body: JSON.stringify({ day, size: 5, clue: 0, twist: 0, handle: 'Max', moves: maze.path.slice(0, -1) }),
    }),
    env: { HINDSIGHT_LB: kv },
  });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { ok: false, error: 'incomplete_run' });
});
