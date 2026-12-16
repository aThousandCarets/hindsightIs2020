/* Pure state machine for Hindsight is 2020 fog-of-war gameplay. */
(function (global) {
  "use strict";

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
    if (!canReveal(state, index)) return { state, outcome: "blocked" };
    const revealed = state.revealed.slice();
    revealed[index] = true;
    const isPath = state.pathSet.has(index);
    const won = isPath && index === state.finishIndex;
    const streak = isPath ? state.streak + 1 : 0;
    const bestStreak = Math.max(state.bestStreak, streak);
    const outcome = won ? "win" : (isPath ? "path" : "void");
    const nextState = {
      ...state,
      revealed,
      revealOrder: (state.revealOrder || []).concat(index),
      history: state.history.concat(outcome),
      moves: state.moves + 1,
      streak,
      bestStreak,
      voidHits: isPath ? state.voidHits : state.voidHits + 1,
      pathHits: isPath ? state.pathHits + 1 : state.pathHits,
      won,
      lastIndex: index,
      lastOutcome: outcome,
    };
    return { state: nextState, outcome };
  }

  function edgeKind(state, index, nbIndex, onOuterEdge, specialEdge) {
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
    if (state.moves < state.par) return "under";
    return state.moves === state.par ? "on" : "over";
  }

  const api = { isOrthogonalNeighbor, createGame, canReveal, revealCell, cellWallMask, parRating };
  global.HindsightGame = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
