// Daily maze generator & replay verifier for 000-hindsight-is-2020 (matches index.wasm bit-for-bit).
import { step as stepPayload } from './koban_gen/w2_replay_payload_gate.mjs';
import { step as stepOutcome } from './koban_gen/w2_replay_outcome_policy.mjs';

function isChordless(n, inPath, cur, nxt) {
  if (inPath[nxt] !== 0) return false;
  const r = (nxt / n) | 0, c = nxt % n;
  return !(
    (r > 0 && nxt - n !== cur && inPath[nxt - n] !== 0) ||
    (r + 1 < n && nxt + n !== cur && inPath[nxt + n] !== 0) ||
    (c > 0 && nxt - 1 !== cur && inPath[nxt - 1] !== 0) ||
    (c + 1 < n && nxt + 1 !== cur && inPath[nxt + 1] !== 0)
  );
}

export function dailySeed(dayInt, n, clue, twist) {
  return (Math.imul(dayInt | 0, 2654435761) ^ (n | 0) ^ Math.imul(clue | 0, 1597334677) ^ Math.imul(twist | 0, 3812015801)) >>> 0;
}

export function generateDailyMaze(dayInt, n, clue, twist) {
  const seed = dailySeed(dayInt, n, clue, twist);
  let rng = seed === 0 ? 0x6d2b79f5 : seed;
  const nextRng = () => { rng = (rng ^ (rng << 13)) >>> 0; rng = (rng ^ (rng >>> 17)) >>> 0; return (rng = (rng ^ (rng << 5)) >>> 0); };
  const minLen = n === 9 ? 18 : n === 7 ? 12 : n + 2, maxLen = n * 3;
  const path = new Int32Array(81), inPath = new Uint8Array(81);
  let startCol = 0, cur = 0, plen = 0;

  for (let attempt = 0; attempt < 18; attempt++) {
    inPath.fill(0);
    startCol = nextRng() % n;
    cur = (n - 1) * n + startCol;
    plen = 1; path[0] = cur; inPath[cur] = 1;
    for (let budget = 400; budget > 0;) {
      const atTop = cur < n, stop = (atTop && plen >= minLen) || (!atTop && plen >= maxLen);
      budget -= 1;
      if (stop) break;
      const r = (cur / n) | 0, c = cur % n;
      let moved = false;
      for (let tries = 0; tries < 4; tries++) {
        const d = nextRng() % 4;
        const nxt = d === 0 && r > 0 ? cur - n : d === 1 && c > 0 ? cur - 1
          : d === 2 && c + 1 < n ? cur + 1 : d === 3 && r + 1 < n ? cur + n : -1;
        if (nxt >= 0 && isChordless(n, inPath, cur, nxt) && !(nxt < n && plen + 1 < minLen && budget > 100)) {
          inPath[nxt] = 1; path[plen++] = nxt; cur = nxt; moved = true; break;
        }
      }
      if (!moved) break;
    }
    if (cur < n && plen >= minLen) break;
  }
  if (cur >= n) {
    inPath.fill(0); plen = n;
    for (let k = 0; k < n; k++) { const idx = (n - 1 - k) * n + startCol; path[k] = idx; inPath[idx] = 1; }
  }
  let turns = 0;
  for (let ti = 1; ti + 1 < plen; ti++) if (path[ti] - path[ti - 1] !== path[ti + 1] - path[ti]) turns++;
  const row_tally = Array(n).fill(0), col_tally = Array(n).fill(0);
  for (let i = 0; i < n * n; i++) if (inPath[i]) { row_tally[(i / n) | 0]++; col_tally[i % n]++; }
  const par = plen + 1 + Math.trunc((turns * 6) / 10);
  return {
    seed, size: n, clue, twist, plen, par, start: path[0], finish: path[plen - 1],
    path: Array.from(path.subarray(0, plen)), inPath, row_tally, col_tally,
  };
}

function canReveal(n, start, inPath, revealed, won, lost, idx) {
  if (won || lost || idx < 0 || idx >= n * n || revealed[idx] !== 0) return false;
  if (revealed[start] === 0) return idx === start;
  const r = (idx / n) | 0, c = idx % n;
  return (r > 0 && revealed[idx - n] !== 0 && inPath[idx - n] !== 0) ||
    (r + 1 < n && revealed[idx + n] !== 0 && inPath[idx + n] !== 0) ||
    (c > 0 && revealed[idx - 1] !== 0 && inPath[idx - 1] !== 0) ||
    (c + 1 < n && revealed[idx + 1] !== 0 && inPath[idx + 1] !== 0);
}

export function replayDailyRun({ day, size, clue, twist, moves }) {
  const p = stepPayload('pending', 'check_params', {
    day_ok: Number.isInteger(day), size_ok: size === 5 || size === 7 || size === 9,
    clue_ok: clue === 0 || clue === 1, twist_ok: twist === 0 || twist === 1,
  }).next;
  if (p !== 'params_ok') return { ok: false, moves: 0, voids: 0, best_streak: 0, par: 0, error: p };
  const maze = generateDailyMaze(day, size, clue, twist);
  const isArr = Array.isArray(moves);
  const m = stepPayload(p, 'check_moves', {
    moves_array: isArr, moves_nonempty: isArr && moves.length > 0, moves_in_bounds: isArr && moves.length <= size * size,
  }).next;
  if (m !== 'moves_ok') return { ok: false, moves: 0, voids: 0, best_streak: 0, par: maze.par, error: m };
  const revealed = new Uint8Array(size * size);
  let count = 0, voids = 0, streak = 0, best = 0, won = false, lost = false;
  for (const idx of moves) {
    const okInt = Number.isInteger(idx);
    const res = stepOutcome('pending', 'eval_move', {
      idx_int: okInt, can_reveal: okInt && canReveal(size, maze.start, maze.inPath, revealed, won, lost, idx),
      in_path: okInt && Boolean(maze.inPath[idx]), is_finish: idx === maze.finish,
      ironman: twist === 1, voids_hit_limit: voids + 1 >= 3,
    }).next;
    if (res === 'illegal_move') return { ok: false, moves: count, voids, best_streak: best, par: maze.par, error: res };
    revealed[idx] = 1; count++;
    if (res === 'path_step' || res === 'path_finish') {
      if (++streak > best) best = streak;
      if (res === 'path_finish') won = true;
    } else {
      streak = 0; voids++;
      if (res === 'ironman_lost') { lost = true; return { ok: false, moves: count, voids, best_streak: best, par: maze.par, error: res }; }
    }
  }
  const end = stepOutcome('pending', 'finalize', { won }).next;
  return { ok: end === 'ok', moves: count, voids, best_streak: best, par: maze.par, error: end === 'ok' ? null : end };
}
