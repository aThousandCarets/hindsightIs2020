import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import * as dsp from "../koban_gen/daily_streak_policy.mjs";
import * as psp from "../koban_gen/pwa_sw_policy.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRepo = rel => fs.readFileSync(path.join(rootDir, rel), "utf8");

test("koban-policies-boot.mjs mounts frozen dailyStreak and pwaSw", async () => {
  const prev = globalThis.HindsightKobanPolicies;
  try {
    delete globalThis.HindsightKobanPolicies;
    await import("../koban-policies-boot.mjs?w22=1");
    assert.equal(Object.isFrozen(globalThis.HindsightKobanPolicies), true);
    assert.equal(globalThis.HindsightKobanPolicies.dailyStreak.KOBAN_MODULE_NAME, "daily_streak_policy");
    assert.equal(globalThis.HindsightKobanPolicies.pwaSw.KOBAN_MODULE_NAME, "pwa_sw_policy");
  } finally {
    if (prev === undefined) delete globalThis.HindsightKobanPolicies;
    else globalThis.HindsightKobanPolicies = prev;
  }
});

test("streak-store.js delegates advanceDailyStreak live through daily_streak_policy.mjs", () => {
  const seen = [];
  const spy = { ...dsp, tryStep: (s, e, c) => { const r = dsp.tryStep(s, e, c); seen.push(r.next); return r; } };
  const ctx = vm.createContext({ HindsightKobanPolicies: { dailyStreak: spy }, Map, Date, Number, Math, String, Object, Array, JSON, Boolean });
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.runInContext(readRepo("streak-store.js"), ctx, { filename: "streak-store.js" });
  const { advanceDailyStreak } = ctx.HindsightStreak;
  assert.equal(advanceDailyStreak(null, "bad").status, "malformed_date");
  assert.equal(advanceDailyStreak({ currentStreak: 2, bestStreak: 5, lastDate: "bad" }, "2026-06-10").status, "clock_skew");
  assert.equal(advanceDailyStreak(null, "2026-06-10").status, "started");
  assert.equal(advanceDailyStreak({ currentStreak: 2, bestStreak: 5, lastDate: "2026-06-10" }, "2026-06-09").status, "clock_skew");
  assert.equal(advanceDailyStreak({ currentStreak: 2, bestStreak: 5, lastDate: "2026-06-10" }, "2026-06-10").status, "same_day");
  assert.equal(advanceDailyStreak({ currentStreak: 2, bestStreak: 5, lastDate: "2026-06-10" }, "2026-06-11").status, "incremented");
  assert.equal(advanceDailyStreak({ currentStreak: 2, bestStreak: 5, lastDate: "2026-06-10" }, "2026-06-14").status, "gap_reset");
  assert.deepEqual(seen, ["malformed_date", "clock_skew", "started", "clock_skew", "same_day", "incremented", "gap_reset"]);
});

test("pwa-shell.js delegates syncStatus live through pwa_sw_policy.mjs", () => {
  const seen = [];
  const spy = { ...psp, tryStep: (s, e, c) => { const r = psp.tryStep(s, e, c); seen.push([e, r.next]); return r; } };
  const statusEl = { hidden: true, textContent: "", dataset: {} };
  const ctx = vm.createContext({ HindsightKobanPolicies: { pwaSw: spy }, __HINDSIGHT_PWA_NO_AUTO__: true, Boolean });
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.runInContext(readRepo("pwa-shell.js"), ctx, { filename: "pwa-shell.js" });
  const shell = ctx.HindsightPwaShell.initPwaShell({ doc: null, win: null, nav: { onLine: true }, statusEl });
  shell.syncStatus(false);
  assert.equal(statusEl.dataset.state, "offline");
  shell.syncStatus(true);
  assert.equal(statusEl.dataset.state, "online");
  assert.deepEqual(seen, [["online_sync", "online"], ["online_sync", "offline"], ["online_sync", "online"]]);
});

test("W22 modules satisfy <=110L, zero HTML sinks, zero empty catch, and zero double-eight", () => {
  for (const rel of ["koban_gen/daily_streak_policy.mjs", "koban_gen/pwa_sw_policy.mjs", "koban-policies-boot.mjs", "streak-store.js", "pwa-shell.js"]) {
    const src = readRepo(rel);
    assert.ok(src.trimEnd().split(/\r?\n/).length <= 110, `${rel} exceeded 110 lines`);
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\b|document\.write\b/.test(src), false, `${rel} HTML sink`);
    assert.equal(/catch\s*\{\s*\}/.test(src), false, `${rel} empty catch`);
    assert.equal(src.includes("8" + "8"), false, `${rel} double-eight`);
  }
});
