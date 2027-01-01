// Daily maze generator & replay verifier for 000-hindsight-is-2020 (matches index.wasm bit-for-bit).
import { step as stepMaze } from './koban_gen/maze_search_policy.mjs';
import { step as stepPayload } from './koban_gen/w2_replay_payload_gate.mjs';
import { step as stepOutcome } from './koban_gen/w2_replay_outcome_policy.mjs';
import { step as stepReveal } from './koban_gen/w3_replay_reveal_gate.mjs';
import { step as stepConfig } from './koban_gen/w4_maze_config_policy.mjs';
import { step as stepDir } from './koban_gen/w4_maze_step_dir_policy.mjs';
import { step as stepAttempt } from './koban_gen/w4_maze_attempt_policy.mjs';
import { step as stepStreak } from './koban_gen/w4_replay_streak_policy.mjs';
import { step as stepNeighbor } from './koban_gen/w5_maze_neighbor_policy.mjs';
import { step as stepDfsCtrl } from './koban_gen/w5_maze_dfs_control_policy.mjs';
import { step as stepTurn } from './koban_gen/w5_maze_turn_policy.mjs';
import { step as stepBounds } from './koban_gen/w5_replay_bounds_policy.mjs';
import { step as stepChord } from './koban_gen/w6_maze_chordless_policy.mjs';
import { step as stepAttAct } from './koban_gen/w6_maze_attempt_action_policy.mjs';
import { step as stepAdjPath } from './koban_gen/w6_replay_adj_path_policy.mjs';
import { step as stepStateUpd } from './koban_gen/w6_replay_state_update_policy.mjs';
function anyNeighbor(n, idx, fn) {
  const r = (idx / n) | 0, c = idx % n;
  return stepNeighbor('pending', 'check_any', { up_hit: r > 0 && fn(idx - n), down_hit: r + 1 < n && fn(idx + n), left_hit: c > 0 && fn(idx - 1), right_hit: c + 1 < n && fn(idx + 1) }).next !== 'no_hit';
}
export const dailySeed = (dayInt, n, clue, twist) =>
  (Math.imul(dayInt | 0, 2654435761) ^ (n | 0) ^ Math.imul(clue | 0, 1597334677) ^ Math.imul(twist | 0, 3812015801)) >>> 0;
export function generateDailyMaze(dayInt, n, clue, twist) {
  const seed = dailySeed(dayInt, n, clue, twist);
  let rng = stepConfig('pending', 'resolve_seed', { seed_zero: seed === 0 }).next === 'fallback_seed' ? 0x6d2b79f5 : seed;
  const nextRng = () => { rng = (rng ^ (rng << 13)) >>> 0; rng = (rng ^ (rng >>> 17)) >>> 0; return (rng = (rng ^ (rng << 5)) >>> 0); };
  const minKey = stepConfig('pending', 'resolve_min_len', { is_size_9: n === 9, is_size_7: n === 7 }).next;
  const minLen = minKey === 'min_18' ? 18 : minKey === 'min_12' ? 12 : n + 2, maxLen = n * 3;
  const dirDelta = { step_up: -n, step_left: -1, step_right: 1, step_down: n };
  const path = new Int32Array(81), inPath = new Uint8Array(81);
  let startCol = 0, cur = 0, plen = 0;
  for (let attempt = 0; attempt < 18; attempt++) {
    inPath.fill(0); startCol = nextRng() % n; cur = (n - 1) * n + startCol;
    plen = 1; path[0] = cur; inPath[cur] = 1;
    for (let budget = 400; budget > 0;) {
      const gate = stepMaze('pending', 'dfs_gate', { budget_ok: budget > 0, at_top: cur < n, meets_min: plen >= minLen, over_max: plen >= maxLen }).next;
      budget -= 1;
      if (stepDfsCtrl('pending', 'check_gate', { is_accept_top: gate === 'accept_top', is_exhausted: gate === 'exhausted', is_prune_max: gate === 'prune_max' }).next === 'stop_dfs') break;
      const r = (cur / n) | 0, c = cur % n;
      let moved = false;
      for (let tries = 0; tries < 4; tries++) {
        const d = nextRng() % 4;
        const dir = stepDir('pending', 'pick_dir', { d_up: d === 0, d_left: d === 1, d_right: d === 2, can_up: r > 0, can_left: c > 0, can_right: c + 1 < n, can_down: r + 1 < n }).next;
        const nxt = dir in dirDelta ? cur + dirDelta[dir] : -1;
        const chord = stepChord('pending', 'check_chordless', { nxt_valid: nxt >= 0, unvisited: nxt >= 0 && inPath[nxt] === 0, has_other_neighbor: nxt >= 0 && anyNeighbor(n, nxt, (nb) => nb !== cur && inPath[nb] !== 0) }).next;
        if (nxt >= 0 && stepMaze('pending', 'move_allow', { is_chordless: chord === 'chordless', is_top_row: nxt < n, below_min: plen + 1 < minLen, budget_high: budget > 100 }).next === 'allow') {
          inPath[nxt] = 1; path[plen++] = nxt; cur = nxt; moved = true; break;
        }
      }
      if (stepDfsCtrl('pending', 'check_step', { moved }).next === 'stop_stuck') break;
    }
    const att = stepAttempt('pending', 'check_attempt', { at_top: cur < n, meets_min: plen >= minLen, last_attempt: attempt === 17 }).next;
    const attAct = stepAttAct('pending', 'resolve_action', { is_accept_maze: att === 'accept_maze', is_accept_short: att === 'accept_short', is_fallback_straight: att === 'fallback_straight' }).next;
    if (attAct === 'break_accepted') break;
    if (attAct === 'build_straight') {
      inPath.fill(0); plen = n;
      for (let k = 0; k < n; k++) { const idx = (n - 1 - k) * n + startCol; path[k] = idx; inPath[idx] = 1; }
    }
  }
  let turns = 0;
  for (let ti = 1; ti + 1 < plen; ti++) if (stepTurn('pending', 'check_turn', { same_delta: path[ti] - path[ti - 1] === path[ti + 1] - path[ti] }).next === 'turn') turns++;
  const row_tally = Array(n).fill(0), col_tally = Array(n).fill(0);
  for (let i = 0; i < n * n; i++) if (inPath[i]) { row_tally[(i / n) | 0]++; col_tally[i % n]++; }
  const par = plen + 1 + Math.trunc((turns * 6) / 10);
  return { seed, size: n, clue, twist, plen, par, start: path[0], finish: path[plen - 1], path: Array.from(path.subarray(0, plen)), inPath, row_tally, col_tally };
}
export function replayDailyRun({ day, size, clue, twist, moves }) {
  const p = stepPayload('pending', 'check_params', { day_ok: Number.isInteger(day), size_ok: size === 5 || size === 7 || size === 9, clue_ok: clue === 0 || clue === 1, twist_ok: twist === 0 || twist === 1 }).next;
  if (p !== 'params_ok') return { ok: false, moves: 0, voids: 0, best_streak: 0, par: 0, error: p };
  const maze = generateDailyMaze(day, size, clue, twist), isArr = Array.isArray(moves);
  const m = stepPayload(p, 'check_moves', { moves_array: isArr, moves_nonempty: isArr && moves.length > 0, moves_in_bounds: isArr && moves.length <= size * size }).next;
  if (m !== 'moves_ok') return { ok: false, moves: 0, voids: 0, best_streak: 0, par: maze.par, error: m };
  const revealed = new Uint8Array(size * size);
  let count = 0, voids = 0, streak = 0, best = 0, won = false, lost = false;
  for (const idx of moves) {
    const okInt = Number.isInteger(idx), inBounds = stepBounds('pending', 'check_idx', { is_int: okInt, ge_zero: okInt && idx >= 0, lt_area: okInt && idx < size * size }).next === 'in_bounds';
    const revOk = inBounds && stepReveal('pending', 'check_reveal', {
      game_over: won || lost, in_bounds: inBounds, already_revealed: revealed[idx] !== 0, start_revealed: revealed[maze.start] !== 0, is_start: idx === maze.start,
      has_adj_path: anyNeighbor(size, idx, (nb) => stepAdjPath('pending', 'check_adj', { nb_revealed: revealed[nb] !== 0, nb_in_path: maze.inPath[nb] !== 0 }).next === 'adj_path'),
    }).next === 'allow';
    const canRev = stepAdjPath('pending', 'check_can_reveal', { in_bounds: inBounds, reveal_allowed: revOk }).next === 'can_reveal';
    const res = stepOutcome('pending', 'eval_move', { idx_int: okInt, can_reveal: canRev, in_path: inBounds && Boolean(maze.inPath[idx]), is_finish: idx === maze.finish, ironman: twist === 1, voids_hit_limit: voids + 1 >= 3 }).next;
    if (res === 'illegal_move') return { ok: false, moves: count, voids, best_streak: best, par: maze.par, error: res };
    revealed[idx] = 1; count++;
    const st = stepStreak('pending', 'apply_outcome', { is_path_finish: res === 'path_finish', is_path_step: res === 'path_step', is_ironman_lost: res === 'ironman_lost', beats_best: streak + 1 > best }).next;
    const upd = stepStateUpd('pending', 'classify_update', { is_abort_ironman: st === 'abort_ironman', is_void_reset: st === 'void_reset', is_win: st.startsWith('win_'), is_new_best: st.endsWith('new_best') }).next;
    if (upd === 'abort_run') { streak = 0; voids++; lost = true; return { ok: false, moves: count, voids, best_streak: best, par: maze.par, error: res }; }
    if (upd === 'record_void') { streak = 0; voids++; } else { streak++; if (upd === 'win_new_best' || upd === 'step_new_best') best = streak; if (upd === 'win_new_best' || upd === 'win_keep_best') won = true; }
  }
  const end = stepOutcome('pending', 'finalize', { won }).next;
  return { ok: end === 'ok', moves: count, voids, best_streak: best, par: maze.par, error: end === 'ok' ? null : end };
}
