/* Deterministic seeded bottom-to-top chordless fog-of-war maze generator. */
(function (global) {
  "use strict";
  const VALID_SIZES = [5, 7, 9];
  const MIN_LEN = { 5: 7, 7: 12, 9: 18 };
  const MAX_LEN = { 5: 13, 7: 23, 9: 37 };
  const stepMaze = (event, f) => {
    const pol = global.HindsightKobanPolicies?.mazeSearch;
    const r = pol?.tryStep(pol.INITIAL_STATE, event, { ...pol.defaultContext(), ...f });
    return r && r.ok ? r.next : null;
  };

  function hashSeed(text) {
    let h = 2166136261 >>> 0;
    const str = String(text);
    for (let i = 0; i < str.length; i += 1) h = Math.imul(h ^ str.charCodeAt(i), 16777619) >>> 0;
    return h >>> 0;
  }

  function mulberry32(seedInt) {
    let a = seedInt >>> 0;
    return function next() {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function utcDateKey(date = new Date()) {
    const pad = n => String(n).padStart(2, "0");
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  }

  const dailySeed = (dateKey, size) => `daily:${dateKey}:${size}`;
  const practiceSeed = (size, nonce) => `practice:${size}:${nonce}`;

  function orthoNeighbors(size, idx) {
    const r = Math.floor(idx / size), c = idx % size, out = [];
    if (r > 0) out.push(idx - size);
    if (c > 0) out.push(idx - 1);
    if (c < size - 1) out.push(idx + 1);
    if (r < size - 1) out.push(idx + size);
    return out;
  }

  function isChordlessStep(size, inPath, cur, nxt) {
    if (inPath[nxt]) return false;
    return orthoNeighbors(size, nxt).every(nb => nb === cur || !inPath[nb]);
  }

  function countTurns(path) {
    let turns = 0;
    for (let i = 1; i < path.length - 1; i += 1) if (path[i] - path[i - 1] !== path[i + 1] - path[i]) turns += 1;
    return turns;
  }

  function pickMoves(size, cur, len, minLen, rng) {
    const r = Math.floor(cur / size), c = cur % size, dirs = [];
    if (r > 0) dirs.push([cur - size, len >= minLen ? 3.2 : 1.15]);
    if (c > 0) dirs.push([cur - 1, 1.45]);
    if (c < size - 1) dirs.push([cur + 1, 1.45]);
    if (r < size - 1 && len < minLen - 1 && size >= 7) dirs.push([cur + size, 0.45]);
    return dirs.map(([idx, w]) => ({ idx, s: rng() * w })).sort((a, b) => b.s - a.s).map(d => d.idx);
  }

  function searchPath(size, startCol, rng) {
    const minLen = MIN_LEN[size] || size + 2, maxLen = MAX_LEN[size] || size * 3;
    const inPath = new Uint8Array(size * size), startIdx = (size - 1) * size + startCol, path = [startIdx];
    inPath[startIdx] = 1;
    let best = null, budget = 900;
    function dfs(cur) {
      const bOk = budget > 0, atTop = cur < size, meetsMin = path.length >= minLen, overMax = path.length >= maxLen;
      const g = stepMaze("dfs_gate", { budget_ok: bOk, at_top: atTop, meets_min: meetsMin, over_max: overMax });
      if (g ? g === "exhausted" : !bOk) return null;
      budget -= 1;
      if (g ? (g === "accept_top" || g === "short_top") : atTop) {
        if (!best || path.length > best.length) best = path.slice();
        return (g ? g === "accept_top" : meetsMin) ? path.slice() : null;
      }
      if (g ? g === "prune_max" : overMax) return null;
      for (const nxt of pickMoves(size, cur, path.length, minLen, rng)) {
        const chordOk = isChordlessStep(size, inPath, cur, nxt), topShort = nxt < size && path.length + 1 < minLen;
        const allow = stepMaze("move_allow", { is_chordless: chordOk, is_top_row: nxt < size, below_min: path.length + 1 < minLen, budget_high: budget > 120 });
        if (allow ? allow !== "allow" : (!chordOk || (topShort && budget > 120))) continue;
        inPath[nxt] = 1; path.push(nxt);
        const found = dfs(nxt);
        if (found) return found;
        path.pop(); inPath[nxt] = 0;
      }
      return null;
    }
    return dfs(startIdx) || best;
  }

  function generateMaze(size, seedInput) {
    if (!VALID_SIZES.includes(size)) throw new RangeError(`Unsupported grid size: ${size}`);
    const seed = String(seedInput ?? dailySeed(utcDateKey(), size)), rng = mulberry32(hashSeed(seed));
    let path = null;
    for (let attempt = 0; attempt < 18 && !path; attempt += 1) path = searchPath(size, Math.floor(rng() * size), rng);
    if (!path) { const col = Math.floor(rng() * size); path = Array.from({ length: size }, (_, k) => (size - 1 - k) * size + col); }
    const turns = countTurns(path), par = path.length + Math.max(1, Math.ceil(turns * 0.6));
    return { size, seed, path, startIndex: path[0], finishIndex: path[path.length - 1], turns, par };
  }

  const api = { VALID_SIZES, hashSeed, mulberry32, utcDateKey, dailySeed, practiceSeed, orthoNeighbors, generateMaze };
  global.HindsightMaze = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
