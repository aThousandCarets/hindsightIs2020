/* Pure state machine for Hindsight is 2020 fog-of-war gameplay. */
(function (global) {
  "use strict";
  const stepGame = (ev, f) => { const p = global.HindsightKobanPolicies?.gameReveal; const r = p?.tryStep(p.INITIAL_STATE, ev, { ...p.defaultContext(), ...f }); return r && r.ok ? r.next : null; };
  function isOrthogonalNeighbor(size, a, b) {
    if (a < 0 || b < 0 || a >= size * size || b >= size * size || a === b) return false;
    const ra = Math.floor(a / size), ca = a % size;
    const rb = Math.floor(b / size), cb = b % size;
    return Math.abs(ra - rb) + Math.abs(ca - cb) === 1;
  }

  function createGame(maze) {
    const total = maze.size * maze.size;
    return {
      size: maze.size,
      seed: maze.seed,
      path: maze.path.slice(),
      pathSet: new Set(maze.path),
      startIndex: maze.startIndex,
      finishIndex: maze.finishIndex,
      turns: maze.turns,
      par: maze.par,
      revealed: Array(total).fill(false),
      revealOrder: [],
      history: [],
      moves: 0,
      streak: 0,
      bestStreak: 0,
      voidHits: 0,
      pathHits: 0,
      won: false,
      lastIndex: -1,
      lastOutcome: null,
    };
  }

  function hasRevealedPathNeighbor(state, index) {
    const n = state.size, r = Math.floor(index / n), c = index % n;
    const checks = [];
    if (r > 0) checks.push(index - n);
    if (r < n - 1) checks.push(index + n);
    if (c > 0) checks.push(index - 1);
    if (c < n - 1) checks.push(index + 1);
    return checks.some(nb => state.revealed[nb] && state.pathSet.has(nb));
  }

  function canReveal(state, index) {
    if (!state || state.won || index < 0 || index >= state.size * state.size || state.revealed[index]) return false;
    if (!state.revealed[state.startIndex]) return index === state.startIndex;
    return hasRevealedPathNeighbor(state, index);
  }

  function revealCell(state, index) {
    const allowed = canReveal(state, index), isPath = allowed && state.pathSet.has(index), isFinish = isPath && index === state.finishIndex;
    const outcome = stepGame("reveal", { can_reveal: allowed, is_path: isPath, is_finish: isFinish }) || (!allowed ? "blocked" : (isFinish ? "win" : (isPath ? "path" : "void")));
    if (outcome === "blocked") return { state, outcome };
    const revealed = state.revealed.slice(); revealed[index] = true;
    const won = outcome === "win", streak = isPath ? state.streak + 1 : 0, bestStreak = Math.max(state.bestStreak, streak);
    const nextState = {
      ...state, revealed, revealOrder: (state.revealOrder || []).concat(index), history: state.history.concat(outcome),
      moves: state.moves + 1, streak, bestStreak, voidHits: isPath ? state.voidHits : state.voidHits + 1,
      pathHits: isPath ? state.pathHits + 1 : state.pathHits, won, lastIndex: index, lastOutcome: outcome,
    };
    return { state: nextState, outcome };
  }
  function edgeKind(state, index, nbIndex, onOuterEdge, specialEdge) {
    const k = stepGame("wall_edge", { has_special: Boolean(specialEdge), on_outer: Boolean(onOuterEdge), nb_revealed: Boolean(state.revealed[nbIndex]), nb_path: state.pathSet.has(nbIndex) });
    if (k) return k === "special" ? specialEdge : (k === "wall" ? "wall" : "none");
    if (specialEdge) return specialEdge;
    if (onOuterEdge) return "wall";
    if (!state.pathSet.has(nbIndex) && state.revealed[nbIndex]) return "wall";
    return "none";
  }

  function cellWallMask(state, index) {
    if (!state || !state.revealed[index] || !state.pathSet.has(index)) {
      return { top: "none", right: "none", bottom: "none", left: "none" };
    }
    const n = state.size, r = Math.floor(index / n), c = index % n;
    return {
      top: edgeKind(state, index, index - n, r === 0, index === state.finishIndex ? "finish" : ""),
      right: edgeKind(state, index, index + 1, c === n - 1, ""),
      bottom: edgeKind(state, index, index + n, r === n - 1, index === state.startIndex ? "start" : ""),
      left: edgeKind(state, index, index - 1, c === 0, ""),
    };
  }

  function parRating(state) {
    return stepGame("par_eval", { moves_lt_par: state.moves < state.par, moves_eq_par: state.moves === state.par })
      || (state.moves < state.par ? "under" : (state.moves === state.par ? "on" : "over"));
  }

  const api = { isOrthogonalNeighbor, createGame, canReveal, revealCell, cellWallMask, parRating };
  global.HindsightGame = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
