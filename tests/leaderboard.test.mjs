import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateDailyMaze, replayDailyRun } from '../functions/api/v1/replay.js';
import { onRequestGet, onRequestPost } from '../functions/api/v1/leaderboard.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WASM_BYTES = readFileSync(resolve(ROOT, 'index.wasm'));

async function loadWasm() {
  const { instance } = await WebAssembly.instantiate(WASM_BYTES, {});
  return instance.exports;
}

function readWasmBoard(W, n) {
  const meta = new Int32Array(W.memory.buffer, W.meta_ptr(), 24);
  const mem = new Uint8Array(W.memory.buffer);
  const rp = W.row_tally_ptr();
  const cp = W.col_tally_ptr();
  const row_tally = Array.from(mem.subarray(rp, rp + n));
  const col_tally = Array.from(mem.subarray(cp, cp + n));
  return {
    start: meta[2],
    finish: meta[3],
    par: meta[5],
    plen: meta[1],
    seed: meta[19] >>> 0,
    row_tally,
    col_tally,
  };
}

function createMockKv() {
  const store = new Map();
  const opts = new Map();
  return {
    store,
    opts,
    async get(key, type) {
      if (!store.has(key)) return null;
      const val = store.get(key);
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(key, value, options) {
      store.set(key, String(value));
      opts.set(key, options || null);
    },
  };
}

function findAdjacentVoids(maze, count) {
  const n = maze.size;
  const voids = [];
  const seen = new Set();
  for (const cell of maze.path) {
    const r = (cell / n) | 0;
    const c = cell % n;
    for (const nb of [
      r > 0 ? cell - n : -1,
      r + 1 < n ? cell + n : -1,
      c > 0 ? cell - 1 : -1,
      c + 1 < n ? cell + 1 : -1,
    ]) {
      if (nb >= 0 && !maze.inPath[nb] && !seen.has(nb)) {
        seen.add(nb);
        voids.push({ afterCell: cell, voidIdx: nb });
        if (voids.length >= count) return voids;
      }
    }
  }
  return voids;
}

test('generateDailyMaze matches index.wasm bit-for-bit across sizes, clues, twists, and days', async () => {
  const W = await loadWasm();
  const days = [20200, 20550, 20819];
  for (const day of days) {
    W.init_app(day, 0);
    for (const size of [5, 7, 9]) {
      W.set_size(size);
      for (const clue of [0, 1]) {
        W.set_clue_mode(clue);
        for (const twist of [0, 1]) {
          W.set_twist(twist);
          const wasmBoard = readWasmBoard(W, size);
          const jsBoard = generateDailyMaze(day, size, clue, twist);
          assert.equal(jsBoard.seed, wasmBoard.seed, `seed mismatch d=${day} n=${size} c=${clue} t=${twist}`);
          assert.equal(jsBoard.start, wasmBoard.start, `start mismatch d=${day} n=${size} c=${clue} t=${twist}`);
          assert.equal(jsBoard.finish, wasmBoard.finish, `finish mismatch d=${day} n=${size} c=${clue} t=${twist}`);
          assert.equal(jsBoard.par, wasmBoard.par, `par mismatch d=${day} n=${size} c=${clue} t=${twist}`);
          assert.equal(jsBoard.plen, wasmBoard.plen, `plen mismatch d=${day} n=${size} c=${clue} t=${twist}`);
          assert.deepEqual(jsBoard.row_tally, wasmBoard.row_tally, `row_tally mismatch d=${day} n=${size} c=${clue} t=${twist}`);
          assert.deepEqual(jsBoard.col_tally, wasmBoard.col_tally, `col_tally mismatch d=${day} n=${size} c=${clue} t=${twist}`);
        }
      }
    }
  }
});

test('replayDailyRun accepts valid winning replay and rejects forged, incomplete, and Ironman 3-void runs', () => {
  const day = Math.floor(Date.now() / 86400000);
  const maze = generateDailyMaze(day, 5, 0, 0);

  // Clean winning replay
  const clean = replayDailyRun({ day, size: 5, clue: 0, twist: 0, moves: maze.path });
  assert.equal(clean.ok, true);
  assert.equal(clean.moves, maze.plen);
  assert.equal(clean.voids, 0);
  assert.equal(clean.best_streak, maze.plen);
  assert.equal(clean.par, maze.par);

  // Forged non-adjacent jump directly from start to finish
  const jump = replayDailyRun({ day, size: 5, clue: 0, twist: 0, moves: [maze.start, maze.finish] });
  assert.equal(jump.ok, false);
  assert.equal(jump.error, 'illegal_move');

  // Incomplete path
  const partial = replayDailyRun({ day, size: 5, clue: 0, twist: 0, moves: maze.path.slice(0, -1) });
  assert.equal(partial.ok, false);
  assert.equal(partial.error, 'incomplete_run');

  // Ironman 3-void loss
  const ironMaze = generateDailyMaze(day, 7, 1, 1);
  const adjVoids = findAdjacentVoids(ironMaze, 3);
  assert.ok(adjVoids.length >= 3, 'expected at least 3 adjacent voids on 7x7');
  const ironMoves = [];
  const voidMap = new Map();
  for (const v of adjVoids) {
    const list = voidMap.get(v.afterCell) || [];
    list.push(v.voidIdx);
    voidMap.set(v.afterCell, list);
  }
  for (const cell of ironMaze.path) {
    ironMoves.push(cell);
    for (const vIdx of voidMap.get(cell) || []) ironMoves.push(vIdx);
  }
  const ironRes = replayDailyRun({ day, size: 7, clue: 1, twist: 1, moves: ironMoves });
  assert.equal(ironRes.ok, false);
  assert.equal(ironRes.error, 'ironman_lost');
  assert.equal(ironRes.voids, 3);
});

test('leaderboard GET/POST handles unconfigured 503, handle validation, dedupe, sorting, and rank', async () => {
  const day = Math.floor(Date.now() / 86400000);
  const maze = generateDailyMaze(day, 5, 1, 0);

  // 503 when HINDSIGHT_LB is missing
  const unconfGet = await onRequestGet({
    request: new Request(`https://example.test/api/v1/leaderboard?day=${day}&size=5&clue=1&twist=0`),
    env: {},
  });
  assert.equal(unconfGet.status, 503);
  assert.deepEqual(await unconfGet.json(), { ok: false, error: 'leaderboard_unconfigured' });

  const unconfPost = await onRequestPost({
    request: new Request('https://example.test/api/v1/leaderboard', {
      method: 'POST',
      body: JSON.stringify({ day, size: 5, clue: 1, twist: 0, handle: 'Max', moves: maze.path }),
    }),
    env: {},
  });
  assert.equal(unconfPost.status, 503);
  assert.deepEqual(await unconfPost.json(), { ok: false, error: 'leaderboard_unconfigured' });

  const kv = createMockKv();
  const env = { HINDSIGHT_LB: kv };

  // Invalid handle rejected with 400
  const badHandle = await onRequestPost({
    request: new Request('https://example.test/api/v1/leaderboard', {
      method: 'POST',
      body: JSON.stringify({ day, size: 5, clue: 1, twist: 0, handle: 'bad handle!', moves: maze.path }),
    }),
    env,
  });
  assert.equal(badHandle.status, 400);
  assert.equal((await badHandle.json()).error, 'invalid_handle');

  // Post a slower run (with 1 void) for Alice
  const adj = findAdjacentVoids(maze, 1)[0];
  const slowerMoves = [];
  for (const cell of maze.path) {
    slowerMoves.push(cell);
    if (cell === adj.afterCell) slowerMoves.push(adj.voidIdx);
  }
  const r1 = await onRequestPost({
    request: new Request('https://example.test/api/v1/leaderboard', {
      method: 'POST',
      body: JSON.stringify({ day, size: 5, clue: 1, twist: 0, handle: 'Alice', moves: slowerMoves }),
    }),
    env,
  });
  assert.equal(r1.status, 200);
  const b1 = await r1.json();
  assert.equal(b1.ok, true);
  assert.equal(b1.rank, 1);
  assert.equal(b1.entry.voids, 1);

  // Post a clean run for Bob -> Bob takes rank 1
  const r2 = await onRequestPost({
    request: new Request('https://example.test/api/v1/leaderboard', {
      method: 'POST',
      body: JSON.stringify({ day, size: 5, clue: 1, twist: 0, handle: 'Bob_01', moves: maze.path }),
    }),
    env,
  });
  assert.equal(r2.status, 200);
  const b2 = await r2.json();
  assert.equal(b2.rank, 1);
  assert.equal(b2.entries.length, 2);
  assert.equal(b2.entries[0].handle, 'Bob_01');
  assert.equal(b2.entries[1].handle, 'Alice');

  // Alice improves her score (case-insensitive dedupe "alice") -> stays 2 entries, Bob ahead by earlier ts
  const r3 = await onRequestPost({
    request: new Request('https://example.test/api/v1/leaderboard', {
      method: 'POST',
      body: JSON.stringify({ day, size: 5, clue: 1, twist: 0, handle: 'alice', moves: maze.path }),
    }),
    env,
  });
  assert.equal(r3.status, 200);
  const b3 = await r3.json();
  assert.equal(b3.entries.length, 2);
  assert.equal(b3.entry.voids, 0);
  assert.equal(b3.rank, 2);

  // GET returns top entries and KV TTL was set to 1209600
  const getRes = await onRequestGet({
    request: new Request(`https://example.test/api/v1/leaderboard?day=${day}&size=5&clue=1&twist=0`),
    env,
  });
  assert.equal(getRes.status, 200);
  const getBody = await getRes.json();
  assert.equal(getBody.ok, true);
  assert.equal(getBody.entries.length, 2);
  assert.equal(kv.opts.get(`lb:v1:${day}:5:1:0`).expirationTtl, 1209600);
});
