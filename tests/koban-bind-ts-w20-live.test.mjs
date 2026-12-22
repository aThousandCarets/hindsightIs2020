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

test("koban-policies-boot.mjs mounts frozen prefs and gameReveal", async () => {
  const prev = globalThis.HindsightKobanPolicies;
  try {
    delete globalThis.HindsightKobanPolicies;
    await import("../koban-policies-boot.mjs?w20=1");
    assert.equal(Object.isFrozen(globalThis.HindsightKobanPolicies), true);
    assert.equal(globalThis.HindsightKobanPolicies.prefs.KOBAN_MODULE_NAME, "prefs_policy");
    assert.equal(globalThis.HindsightKobanPolicies.gameReveal.KOBAN_MODULE_NAME, "game_reveal_policy");
  } finally {
    if (prev === undefined) delete globalThis.HindsightKobanPolicies;
    else globalThis.HindsightKobanPolicies = prev;
  }
});

test("prefs-state.js delegates nextThemeId and triggerHaptic live through prefs_policy.mjs", () => {
  const calls = [];
  const spy = { ...pp, tryStep: (s, e, c) => { const r = pp.tryStep(s, e, c); calls.push([s, e, r.next]); return r; } };
  const ctx = vm.createContext({ HindsightKobanPolicies: { prefs: spy }, Boolean, Object, JSON, Math });
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.runInContext(readRepo("prefs-state.js"), ctx, { filename: "prefs-state.js" });
  assert.equal(ctx.HindsightPrefs.nextThemeId("basalt"), "oled");
  assert.equal(ctx.HindsightPrefs.nextThemeId("oled"), "linen");
  assert.equal(ctx.HindsightPrefs.nextThemeId("linen"), "basalt");
  const win = { matchMedia: () => ({ matches: false }), navigator: { vibrate: () => true } };
  assert.equal(ctx.HindsightPrefs.triggerHaptic("win", win), true);
  assert.equal(ctx.HindsightPrefs.triggerHaptic("void", win), true);
  assert.equal(ctx.HindsightPrefs.triggerHaptic("path", win), true);
  assert.equal(ctx.HindsightPrefs.triggerHaptic("win", { matchMedia: () => ({ matches: true }), navigator: { vibrate: () => true } }), false);
  assert.deepEqual(calls, [
    ["basalt", "cycle", "oled"], ["oled", "cycle", "linen"], ["linen", "cycle", "basalt"],
    ["basalt", "haptic", "vibrate_win"], ["basalt", "haptic", "vibrate_void"],
    ["basalt", "haptic", "vibrate_path"], ["basalt", "haptic", "suppressed"],
  ]);
});

test("game-state.js delegates revealCell, cellWallMask, and parRating live through game_reveal_policy.mjs", () => {
  const events = [];
  const spy = { ...grp, tryStep: (s, e, c) => { const r = grp.tryStep(s, e, c); events.push([e, r.next]); return r; } };
  const ctx = vm.createContext({ HindsightKobanPolicies: { gameReveal: spy }, Array, Set, Math, Object, Boolean });
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.runInContext(readRepo("game-state.js"), ctx, { filename: "game-state.js" });
  const G = ctx.HindsightGame;
  let st = G.createGame({ size: 2, seed: "s", path: [2, 0], startIndex: 2, finishIndex: 0, turns: 0, par: 2 });
  assert.equal(G.revealCell(st, 0).outcome, "blocked");
  st = G.revealCell(st, 2).state;
  st = G.revealCell(st, 3).state;
  st = G.revealCell(st, 0).state;
  assert.equal(G.cellWallMask(st, 2).right, "wall");
  assert.equal(G.parRating(st), "over");
  assert.ok(events.some(([e, n]) => e === "reveal" && n === "blocked"));
  assert.ok(events.some(([e, n]) => e === "reveal" && n === "path"));
  assert.ok(events.some(([e, n]) => e === "reveal" && n === "void"));
  assert.ok(events.some(([e, n]) => e === "reveal" && n === "win"));
  assert.ok(events.some(([e, n]) => e === "wall_edge" && n === "wall"));
  assert.ok(events.some(([e, n]) => e === "par_eval" && n === "over"));
});

test("W20 modules satisfy <=110L, zero HTML sinks, zero empty catch, and zero double-eight", () => {
  for (const rel of ["koban_gen/prefs_policy.mjs", "koban_gen/game_reveal_policy.mjs", "koban-policies-boot.mjs", "prefs-state.js", "game-state.js"]) {
    const src = readRepo(rel);
    assert.ok(src.trimEnd().split(/\r?\n/).length <= 110, `${rel} exceeded 110 lines`);
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\b|document\.write\b/.test(src), false, `${rel} HTML sink`);
    assert.equal(/catch\s*\{\s*\}/.test(src), false, `${rel} empty catch`);
    assert.equal(src.includes("8" + "8"), false, `${rel} double-eight`);
  }
});
