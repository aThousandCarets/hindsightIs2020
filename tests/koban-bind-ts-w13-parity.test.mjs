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

test("bind-ts daily_streak_policy matches HindsightStreak advanceDailyStreak across all 6 statuses", () => {
  assert.equal(dsp.KOBAN_BIND_SCHEMA, "atc.koban.bind-ts.v1");
  assert.equal(dsp.KOBAN_MODULE_NAME, "daily_streak_policy");
  assert.match(dsp.KOBAN_SOURCE_HASH, /^[0-9a-f]{64}$/);

  const ctx = vm.createContext({ Map, Date, Number, Math, String, Object, Array, JSON, globalThis: undefined });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(readRepo("streak-store.js"), ctx, { filename: "streak-store.js" });
  const { advanceDailyStreak, parseUtcDayKey } = ctx.HindsightStreak;

  const cases = [
    [{ currentStreak: 2, bestStreak: 5, lastDate: "2026-06-10" }, "2026-02-29"],
    [{ currentStreak: 2, bestStreak: 5, lastDate: "2026-02-29" }, "2026-06-10"],
    [null, "2026-06-10"],
    [{ currentStreak: 2, bestStreak: 5, lastDate: "2026-06-10" }, "2026-06-09"],
    [{ currentStreak: 2, bestStreak: 5, lastDate: "2026-06-10" }, "2026-06-10"],
    [{ currentStreak: 2, bestStreak: 5, lastDate: "2026-06-10" }, "2026-06-11"],
    [{ currentStreak: 2, bestStreak: 5, lastDate: "2026-06-10" }, "2026-06-14"],
  ];
  for (const [prev, day] of cases) {
    const js = advanceDailyStreak(prev, day);
    const today = parseUtcDayKey(day);
    const hasLast = Boolean(prev && prev.lastDate);
    const last = hasLast ? parseUtcDayKey(prev.lastDate) : null;
    const delta = today && last ? today.epochDay - last.epochDay : 0;
    const f = dsp.tryStep(dsp.INITIAL_STATE, dsp.Event.Advance, {
      ...dsp.defaultContext(),
      valid_today: Boolean(today), has_last: hasLast, valid_last: Boolean(last),
      delta_neg: Boolean(today && last && delta < 0),
      delta_zero: Boolean(today && last && delta === 0),
      delta_one: Boolean(today && last && delta === 1),
    });
    assert.equal(f.next, js.status);
  }
  assert.equal(dsp.tryStep(dsp.State.Incremented, dsp.Event.Advance, dsp.defaultContext()).ok, false);
});

test("bind-ts pwa_sw_policy matches pwa-shell.js online/offline and sw.js cacheability", () => {
  assert.equal(psp.KOBAN_BIND_SCHEMA, "atc.koban.bind-ts.v1");
  assert.equal(psp.KOBAN_MODULE_NAME, "pwa_sw_policy");
  assert.match(psp.KOBAN_SOURCE_HASH, /^[0-9a-f]{64}$/);

  const statusEl = { hidden: true, textContent: "", dataset: {} };
  const pwaCtx = vm.createContext({ __HINDSIGHT_PWA_NO_AUTO__: true, globalThis: undefined });
  pwaCtx.globalThis = pwaCtx;
  pwaCtx.window = pwaCtx;
  vm.runInContext(readRepo("pwa-shell.js"), pwaCtx, { filename: "pwa-shell.js" });
  const shell = pwaCtx.HindsightPwaShell.initPwaShell({ doc: null, win: null, nav: null, statusEl });
  for (const online of [true, false]) {
    shell.syncStatus(online);
    const f = psp.tryStep(psp.INITIAL_STATE, psp.Event.OnlineSync, { ...psp.defaultContext(), is_online: online });
    assert.equal(f.next, statusEl.dataset.state);
  }

  const swCtx = vm.createContext({
    self: { location: { origin: "https://hindsightis2020.us" }, addEventListener() {}, skipWaiting: async () => {}, clients: { claim: async () => {} } },
    URL, Promise, caches: { open: async () => ({}), keys: async () => [] }, fetch: async () => ({}), Response: { error: () => ({}) },
  });
  vm.runInContext(`${readRepo("sw.js")}\nthis.__sw = { isDeniedPath, isCacheableResponse };`, swCtx);
  const { isDeniedPath, isCacheableResponse } = swCtx.__sw;

  assert.equal(isDeniedPath("/api/status"), true);
  assert.equal(isDeniedPath("/index.html"), false);
  const mk = ({ headers = {}, ...rest } = {}) => ({ status: 200, redirected: false, type: "basic", headers: new Map(Object.entries(headers)), ...rest });
  for (const res of [mk(), mk({ status: 500 }), mk({ headers: { "set-cookie": "a=1" } }), mk({ headers: { "cache-control": "private" } }), mk({ headers: { vary: "*" } })]) {
    const h = res.headers;
    const f = psp.tryStep(psp.INITIAL_STATE, psp.Event.CacheCheck, {
      ...psp.defaultContext(),
      ok_200_basic: res.status === 200 && !res.redirected && res.type === "basic",
      no_set_cookie: !h.get("set-cookie"),
      cc_ok: !/\b(no-store|private)\b/.test((h.get("cache-control") || "").toLowerCase()),
      vary_ok: !/(?:^|,)\s*(\*|authorization|cookie)\s*(?:,|$)/.test((h.get("vary") || "").toLowerCase()),
    });
    assert.equal(f.next === "cacheable", isCacheableResponse(res));
  }
  assert.equal(psp.tryStep(psp.INITIAL_STATE, psp.Event.FetchRoute, { ...psp.defaultContext(), not_no_store: false }).next, "bypass");
  assert.equal(psp.tryStep(psp.INITIAL_STATE, psp.Event.FetchRoute, { ...psp.defaultContext(), is_navigate: true }).next, "nav_net_first");
  assert.equal(psp.tryStep(psp.INITIAL_STATE, psp.Event.FetchRoute, { ...psp.defaultContext(), is_navigate: false }).next, "net_with_cache_fallback");
});

test("bind-ts W13 generated modules satisfy <=110L, zero empty catch, and zero double-eight", () => {
  for (const rel of ["koban_gen/daily_streak_policy.mjs", "koban_gen/pwa_sw_policy.mjs"]) {
    const src = readRepo(rel);
    assert.ok(src.trimEnd().split(/\r?\n/).length <= 110);
    assert.equal(/catch\s*\{\s*\}/.test(src), false);
    assert.equal(src.includes("8" + "8"), false);
  }
});
