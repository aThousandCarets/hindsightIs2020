import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import * as asp from "../koban_gen/app_select_policy.mjs";
import * as scp from "../koban_gen/status_client_policy.mjs";

const require = createRequire(import.meta.url);
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRepo = rel => fs.readFileSync(path.join(rootDir, rel), "utf8");

test("koban-policies-boot.mjs mounts frozen appSelect and statusClient and status/index.html loads it", async () => {
  const prev = globalThis.HindsightKobanPolicies;
  try {
    delete globalThis.HindsightKobanPolicies;
    await import("../koban-policies-boot.mjs?w18=1");
    assert.equal(Object.isFrozen(globalThis.HindsightKobanPolicies), true);
    assert.equal(globalThis.HindsightKobanPolicies.appSelect.KOBAN_MODULE_NAME, "app_select_policy");
    assert.equal(globalThis.HindsightKobanPolicies.statusClient.KOBAN_MODULE_NAME, "status_client_policy");
  } finally {
    if (prev === undefined) delete globalThis.HindsightKobanPolicies;
    else globalThis.HindsightKobanPolicies = prev;
  }
  const sHtml = readRepo("status/index.html");
  assert.ok(sHtml.includes('<script type="module" src="/koban-policies-boot.mjs?v=1"></script>'));
});

test("app.js delegates onSelect outcomes live through app_select_policy.mjs", () => {
  const seen = [];
  const spy = { ...asp, tryStep: (s, e, c) => { const r = asp.tryStep(s, e, c); seen.push(r.next); return r; } };
  const mazeApi = require("../maze-gen.js"), gameApi = require("../game-state.js");
  const shareApi = require("../share-card.js"), prefsApi = require("../prefs-state.js");
  const cellBtns = [];
  const mkNode = () => ({
    hidden: false, textContent: "", className: "", dataset: {}, tabIndex: -1, style: { setProperty() {} },
    firstChild: { textContent: "" }, children: [],
    setAttribute() {}, getAttribute: () => null, focus() {},
    append(x) { this.children.push(x); }, removeChild() {},
    addEventListener(t, fn) { if (t === "click") this._click = fn; },
  });
  const gridEl = {
    dataset: {}, firstChild: null, style: { setProperty() {} },
    append(row) { for (const c of row.children) cellBtns.push(c); },
    removeChild() {},
  };
  const byId = new Map([["maze-grid", gridEl], ["hud-status", mkNode()], ["win-panel", mkNode()], ["win-summary", mkNode()]]);
  const doc = {
    documentElement: { dataset: {} },
    getElementById: id => byId.get(id) || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    createElement: () => mkNode(),
  };
  const ctx = vm.createContext({
    HindsightKobanPolicies: { appSelect: spy }, HindsightMaze: mazeApi, HindsightGame: gameApi,
    HindsightShare: shareApi, HindsightPrefs: prefsApi, HindsightRender: require("../grid-render.js"),
    __HINDSIGHT_NO_AUTO__: true, Date, Math, Number, String, Object, Boolean, Array, Set,
  });
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.runInContext(readRepo("app.js"), ctx, { filename: "app.js" });
  const app = ctx.HindsightApp.initApp(doc, ctx);
  const st = app.getState();
  const nonStart = st.startIndex === 0 ? 1 : 0;
  cellBtns[nonStart]._click();
  for (const idx of st.path) cellBtns[idx]._click();
  cellBtns[st.startIndex]._click();
  assert.equal(seen[0], "blocked_start");
  assert.ok(seen.includes("path_record") || seen.includes("path"));
  assert.ok(seen.includes("win_record") || seen.includes("win"));
  assert.equal(seen.at(-1), "blocked_won");
});

test("status-client.js delegates fetch_gate and uptime_mode live through status_client_policy.mjs", async () => {
  const calls = [];
  const spy = { ...scp, tryStep: (s, e, c) => { const r = scp.tryStep(s, e, c); calls.push([e, r.next]); return r; } };
  const els = new Map();
  const root = {
    dataset: {},
    querySelector: sel => { if (!els.has(sel)) els.set(sel, { textContent: "", hidden: false, disabled: false, setAttribute() {}, getAttribute: () => "false", addEventListener() {}, removeEventListener() {}, replaceChildren() {} }); return els.get(sel); },
  };
  const doc = { getElementById: () => null, createElement: () => ({ className: "", textContent: "", append() {} }) };
  const fetch = async (url) => {
    if (url === "/v1/stats.json") return { ok: true, headers: new Map([["content-type", "application/json"]]), text: async () => JSON.stringify({ schema_v: 1, stats: { uptime_bp: 0, active_projects: 1, verified_builds_30d: 2, median_build_bucket: "<1m" }, etas: [] }) };
    return { ok: false, headers: new Map() };
  };
  const ctx = vm.createContext({ HindsightKobanPolicies: { statusClient: spy }, HSStatusSchema: require("../status-schema.js"), __HS_STATUS_NO_AUTO__: true, fetch, AbortController, setTimeout, clearTimeout, Promise, JSON, Number, Boolean, String, Object, Array });
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.runInContext(readRepo("status-client.js"), ctx, { filename: "status-client.js" });
  const stop = ctx.HSStatusClient.mountStatusPage(root, doc, ctx);
  await new Promise(r => setTimeout(r, 20));
  stop();
  assert.ok(calls.some(([e, n]) => e === "fetch_gate" && n === "read_body"));
  assert.ok(calls.some(([e, n]) => e === "fetch_gate" && n === "drop"));
  assert.ok(calls.some(([e, n]) => e === "uptime_mode" && n === "tracking"));
  assert.equal(els.get("[data-stat-uptime]").textContent, "Tracking");
});

test("W18 modules satisfy <=110L, zero HTML sinks, zero empty catch, and zero double-eight", () => {
  for (const rel of ["koban_gen/app_select_policy.mjs", "koban_gen/status_client_policy.mjs", "koban-policies-boot.mjs", "app.js", "status-client.js"]) {
    const src = readRepo(rel);
    assert.ok(src.trimEnd().split(/\r?\n/).length <= 110, `${rel} exceeded 110 lines`);
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\b|document\.write\b/.test(src), false, `${rel} HTML sink`);
    assert.equal(/catch\s*\{\s*\}/.test(src), false, `${rel} empty catch`);
    assert.equal(src.includes("8" + "8"), false, `${rel} double-eight`);
  }
});
