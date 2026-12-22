import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import * as FogFsm from "../minted/fog_reveal_fsm.mjs";
import * as TurnFsm from "../minted/hindsight_turn_fsm.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const mazeApi = require("../maze-gen.js");
const gameApi = require("../game-state.js");
const fogApi = require("../fog-reveal.js");

const fogStateOf = s => (s.running ? FogFsm.State.Sweeping : s.settled ? (s.hiddenByUser ? FogFsm.State.Hidden : FogFsm.State.Settled) : FogFsm.State.Idle);
const turnStateOf = s => (s.won ? TurnFsm.State.Won : s.revealed[s.startIndex] ? TurnFsm.State.Exploring : TurnFsm.State.AwaitingStart);

function makeTimerWin(reducedMotion = false) {
  let nextId = 1;
  const timers = new Map();
  return {
    matchMedia: q => ({ matches: reducedMotion && q.includes("prefers-reduced-motion") }),
    setTimeout: (fn, delay = 0) => { const id = nextId++; timers.set(id, { fn, delay }); return id; },
    clearTimeout: id => { timers.delete(id); },
    flushAll: () => {
      let guard = 0;
      while (timers.size > 0 && guard < 100) {
        guard += 1;
        const [id, entry] = timers.entries().next().value;
        timers.delete(id);
        entry.fn();
      }
    },
  };
}

test("bind-ts fog_reveal_fsm matches fog-reveal.js across full curtain lifecycle", () => {
  const ctx = FogFsm.defaultContext();
  assert.equal(FogFsm.KOBAN_BIND_SCHEMA, "atc.koban.bind-ts.v1");
  assert.equal(FogFsm.INITIAL_STATE, FogFsm.State.Idle);
  assert.equal(FogFsm.tryStep("bogus", FogFsm.Event.Cancel, ctx).ok, false);
  assert.equal(FogFsm.tryStep(FogFsm.State.Idle, "bogus", ctx).ok, false);
  assert.equal(FogFsm.tryStep(FogFsm.State.Idle, FogFsm.Event.Cancel, null).ok, false);

  const win = makeTimerWin(false);
  const ctrl = fogApi.createFogRevealController({ win, getSize: () => 5 });
  let fsState = FogFsm.INITIAL_STATE;
  const apply = (ev, fn) => {
    const res = FogFsm.tryStep(fsState, ev, ctx);
    assert.equal(res.ok, true);
    fsState = res.next;
    fn();
    assert.equal(fogStateOf(ctrl.getState()), fsState, `mismatch after ${ev}`);
  };

  assert.equal(fogStateOf(ctrl.getState()), fsState);
  apply(FogFsm.Event.ToggleHide, () => ctrl.toggleHidden());
  apply(FogFsm.Event.StartSweep, () => ctrl.start());
  apply(FogFsm.Event.Complete, () => win.flushAll());
  apply(FogFsm.Event.ToggleHide, () => ctrl.toggleHidden());
  apply(FogFsm.Event.ToggleHide, () => ctrl.toggleHidden());
  apply(FogFsm.Event.StartSweep, () => ctrl.start());
  apply(FogFsm.Event.ToggleHide, () => ctrl.toggleHidden());
  apply(FogFsm.Event.Cancel, () => ctrl.cancel());
  apply(FogFsm.Event.InstantFinish, () => {
    const rm = fogApi.createFogRevealController({ win: makeTimerWin(true), getSize: () => 5 });
    rm.start();
    assert.equal(fogStateOf(rm.getState()), FogFsm.State.Settled);
    ctrl.start({ forceSweep: true });
    ctrl.skip();
  });
  apply(FogFsm.Event.Cancel, () => ctrl.cancel());

  // Hygiene on generated module
  const raw = fs.readFileSync(path.join(rootDir, "minted/fog_reveal_fsm.mjs"), "utf8");
  assert.ok(raw.trimEnd().split(/\r?\n/).length <= 110);
  assert.equal(raw.includes("8" + "8"), false);
});

test("bind-ts hindsight_turn_fsm matches game-state.js across start, path, void, win, and restart", () => {
  const ctx = TurnFsm.defaultContext();
  assert.equal(TurnFsm.KOBAN_BIND_SCHEMA, "atc.koban.bind-ts.v1");
  assert.equal(TurnFsm.INITIAL_STATE, TurnFsm.State.AwaitingStart);
  assert.equal(TurnFsm.tryStep("bogus", TurnFsm.Event.Restart, ctx).ok, false);
  assert.equal(TurnFsm.tryStep(TurnFsm.State.Won, "bogus", ctx).ok, false);
  assert.equal(TurnFsm.tryStep(TurnFsm.State.Won, TurnFsm.Event.Restart, null).ok, false);

  const maze = mazeApi.generateMaze(5, "parity:fsm:1");
  let game = gameApi.createGame(maze);
  let fsm = TurnFsm.INITIAL_STATE;
  const syncCheck = (ev, index) => {
    const r = gameApi.revealCell(game, index);
    game = r.state;
    const t = TurnFsm.tryStep(fsm, ev, ctx);
    assert.equal(t.ok, true);
    fsm = t.next;
    assert.equal(turnStateOf(game), fsm, `turn mismatch after ${ev}`);
    return r.outcome;
  };

  assert.equal(turnStateOf(game), fsm);
  const nonStart = maze.startIndex === 0 ? 1 : 0;
  assert.equal(syncCheck(TurnFsm.Event.ProbePath, nonStart), "blocked");
  assert.equal(syncCheck(TurnFsm.Event.ProbeStart, maze.startIndex), "path");

  const adjVoid = mazeApi.orthoNeighbors(5, maze.startIndex).find(nb => !game.pathSet.has(nb));
  if (adjVoid !== undefined) assert.equal(syncCheck(TurnFsm.Event.ProbeVoid, adjVoid), "void");

  for (let i = 1; i < maze.path.length; i += 1) {
    const isLast = i === maze.path.length - 1;
    const ev = isLast ? TurnFsm.Event.ProbeFinish : TurnFsm.Event.ProbePath;
    assert.equal(syncCheck(ev, maze.path[i]), isLast ? "win" : "path");
  }
  assert.equal(syncCheck(TurnFsm.Event.ProbePath, maze.startIndex), "blocked");
  game = gameApi.createGame(maze);
  fsm = TurnFsm.tryStep(fsm, TurnFsm.Event.Restart, ctx).next;
  assert.equal(turnStateOf(game), fsm);

  const raw = fs.readFileSync(path.join(rootDir, "minted/hindsight_turn_fsm.mjs"), "utf8");
  assert.ok(raw.trimEnd().split(/\r?\n/).length <= 110);
  assert.equal(raw.includes("8" + "8"), false);
});
