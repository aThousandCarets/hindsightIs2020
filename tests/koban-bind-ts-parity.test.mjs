import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import * as pp from "../koban_gen/prefs_policy.mjs";
import * as grp from "../koban_gen/game_reveal_policy.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRepo = rel => fs.readFileSync(path.join(rootDir, rel), "utf8");

function loadUi() {
  const ctx = vm.createContext({ Math, Set, Array, Object, Boolean, JSON, globalThis: undefined });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(readRepo("prefs-state.js"), ctx, { filename: "prefs-state.js" });
  vm.runInContext(readRepo("game-state.js"), ctx, { filename: "game-state.js" });
  return { HindsightPrefs: ctx.HindsightPrefs, HindsightGame: ctx.HindsightGame };
}

test("bind-ts prefs_policy matches HindsightPrefs cycle and haptic suppression", () => {
  assert.equal(pp.KOBAN_BIND_SCHEMA, "atc.koban.bind-ts.v1");
  assert.equal(pp.KOBAN_MODULE_NAME, "prefs_policy");
  assert.match(pp.KOBAN_SOURCE_HASH, /^[0-9a-f]{64}$/);
  const { HindsightPrefs } = loadUi();

  let st = pp.INITIAL_STATE;
  for (let i = 0; i < 3; i++) {
    const res = pp.tryStep(st, pp.Event.Cycle, pp.defaultContext());
    assert.equal(res.ok, true);
    assert.equal(res.next, HindsightPrefs.nextThemeId(st));
    st = res.next;
  }
  assert.equal(st, pp.State.Basalt);
  assert.equal(pp.tryStep(pp.State.Oled, pp.Event.Haptic, pp.defaultContext()).ok, false);
  assert.equal(pp.tryStep(pp.State.Linen, pp.Event.Haptic, pp.defaultContext()).ok, false);

  for (const reduced of [false, true]) {
    for (const hasVibrate of [false, true]) {
      for (const outcome of ["win", "void", "path", "other"]) {
        let called = false;
        const win = {
          matchMedia: () => ({ matches: reduced }),
          navigator: hasVibrate ? { vibrate: () => { called = true; return true; } } : {},
        };
        const fired = HindsightPrefs.triggerHaptic(outcome, win);
        const res = pp.tryStep(pp.INITIAL_STATE, pp.Event.Haptic, {
          reduced, has_vibrate: hasVibrate,
          is_win: outcome === "win", is_void: outcome === "void", is_path: outcome === "path",
        });
        assert.equal(res.ok, true);
        const expectFire = res.next === "vibrate_win" || res.next === "vibrate_void" || res.next === "vibrate_path";
        assert.equal(fired, expectFire);
        assert.equal(called, expectFire);
      }
    }
  }
});

test("bind-ts game_reveal_policy matches HindsightGame revealCell, cellWallMask, and parRating", () => {
  assert.equal(grp.KOBAN_BIND_SCHEMA, "atc.koban.bind-ts.v1");
  assert.equal(grp.KOBAN_MODULE_NAME, "game_reveal_policy");
  assert.match(grp.KOBAN_SOURCE_HASH, /^[0-9a-f]{64}$/);
  const { HindsightGame } = loadUi();

  const maze = { size: 2, seed: "parity", path: [2, 0], startIndex: 2, finishIndex: 0, turns: 0, par: 2 };
  const g0 = HindsightGame.createGame(maze);

  // Blocked non-start reveal
  const b1 = HindsightGame.revealCell(g0, 1);
  assert.equal(b1.outcome, grp.tryStep(grp.INITIAL_STATE, grp.Event.Reveal, { ...grp.defaultContext(), can_reveal: false }).next);

  // Start path reveal
  const p1 = HindsightGame.revealCell(g0, 2);
  assert.equal(p1.outcome, grp.tryStep(grp.INITIAL_STATE, grp.Event.Reveal, { ...grp.defaultContext(), can_reveal: true, is_path: true, is_finish: false }).next);

  // Adjacent void reveal + wall mask check
  const v1 = HindsightGame.revealCell(p1.state, 3);
  assert.equal(v1.outcome, grp.tryStep(grp.INITIAL_STATE, grp.Event.Reveal, { ...grp.defaultContext(), can_reveal: true, is_path: false }).next);
  const mask = HindsightGame.cellWallMask(v1.state, 2);
  assert.equal(mask.right, grp.tryStep(grp.INITIAL_STATE, grp.Event.WallEdge, { ...grp.defaultContext(), nb_revealed: true, nb_path: false }).next);
  assert.equal(mask.left, grp.tryStep(grp.INITIAL_STATE, grp.Event.WallEdge, { ...grp.defaultContext(), on_outer: true }).next);
  assert.equal(mask.top, grp.tryStep(grp.INITIAL_STATE, grp.Event.WallEdge, { ...grp.defaultContext() }).next);
  assert.equal(grp.tryStep(grp.INITIAL_STATE, grp.Event.WallEdge, { ...grp.defaultContext(), has_special: true }).next, "special");
  assert.equal(mask.bottom, "start");

  // Finish reveal wins
  const w1 = HindsightGame.revealCell(v1.state, 0);
  assert.equal(w1.outcome, grp.tryStep(grp.INITIAL_STATE, grp.Event.Reveal, { ...grp.defaultContext(), can_reveal: true, is_path: true, is_finish: true }).next);

  // Par rating parity across under/on/over
  for (const moves of [1, 2, 3]) {
    const res = grp.tryStep(grp.INITIAL_STATE, grp.Event.ParEval, {
      ...grp.defaultContext(), moves_lt_par: moves < 2, moves_eq_par: moves === 2,
    });
    assert.equal(res.next, HindsightGame.parRating({ moves, par: 2 }));
  }
  assert.equal(grp.tryStep(grp.State.Win, grp.Event.Reveal, grp.defaultContext()).ok, false);
});

test("bind-ts generated modules satisfy <=110L, zero empty catch, and zero double-eight", () => {
  for (const rel of ["koban_gen/prefs_policy.mjs", "koban_gen/game_reveal_policy.mjs"]) {
    const src = readRepo(rel);
    const lines = src.trimEnd().split(/\r?\n/).length;
    assert.ok(lines <= 110, `${rel} (${lines}L) must stay <=110L`);
    assert.equal(/catch\s*\{\s*\}/.test(src), false);
    assert.equal(src.includes("8" + "8"), false);
  }
});
