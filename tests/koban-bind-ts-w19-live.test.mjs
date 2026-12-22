import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import * as frf from "../koban_gen/fog_reveal_fsm.mjs";
import * as fdp from "../koban_gen/feedback_dom_policy.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRepo = rel => fs.readFileSync(path.join(rootDir, rel), "utf8");

test("koban-policies-boot.mjs mounts frozen fogReveal and feedbackDom", async () => {
  const prev = globalThis.HindsightKobanPolicies;
  try {
    delete globalThis.HindsightKobanPolicies;
    await import("../koban-policies-boot.mjs?w19=1");
    assert.equal(Object.isFrozen(globalThis.HindsightKobanPolicies), true);
    assert.equal(globalThis.HindsightKobanPolicies.fogReveal.KOBAN_MODULE_NAME, "fog_reveal_fsm");
    assert.equal(globalThis.HindsightKobanPolicies.feedbackDom.KOBAN_MODULE_NAME, "feedback_dom_policy");
  } finally {
    if (prev === undefined) delete globalThis.HindsightKobanPolicies;
    else globalThis.HindsightKobanPolicies = prev;
  }
});

test("fog-reveal.js delegates reveal lifecycle live through fog_reveal_fsm.mjs", () => {
  const calls = [];
  const spy = { ...frf, tryStep: (s, e, c) => { const r = frf.tryStep(s, e, c); calls.push([s, e, r.next]); return r; } };
  const q = [];
  const win = { setTimeout: fn => { q.push(fn); return q.length; }, clearTimeout: () => {}, matchMedia: () => ({ matches: false }) };
  const ctx = vm.createContext({ HindsightKobanPolicies: { fogReveal: spy }, Math, Number, Boolean, Object, Array });
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.runInContext(readRepo("fog-reveal.js"), ctx, { filename: "fog-reveal.js" });
  const ctrl = ctx.HindsightFogReveal.createFogRevealController({ win, getSize: () => 2 });
  ctrl.start();
  ctrl.skip();
  ctrl.toggleHidden();
  ctrl.toggleHidden();
  ctrl.cancel();
  assert.deepEqual(calls, [
    ["idle", "start_sweep", "sweeping"],
    ["sweeping", "instant_finish", "settled"],
    ["settled", "toggle_hide", "hidden"],
    ["hidden", "toggle_hide", "settled"],
    ["settled", "cancel", "idle"],
  ]);
});

test("context-feedback-dom.js delegates root_attrs and node_props live through feedback_dom_policy.mjs", () => {
  const seen = [];
  const spy = { ...fdp, tryStep: (s, e, c) => { const r = fdp.tryStep(s, e, c); seen.push([e, r.next]); return r; } };
  const mkEl = () => ({ className: "", textContent: "", hidden: false, attrs: new Map(), setAttribute(k, v) { this.attrs.set(k, v); }, append() {} });
  const doc = { createElement: () => mkEl() };
  const ctx = vm.createContext({ HindsightKobanPolicies: { feedbackDom: spy }, Boolean, Object });
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.runInContext(readRepo("context-feedback-dom.js"), ctx, { filename: "context-feedback-dom.js" });
  const ui = ctx.HindsightContextFeedbackDom.buildPopoverDom(doc, { PUBLIC_FEEDBACK_RELAY_ENABLED: true, PRIVACY_NOTICE: "p" }, "");
  assert.equal(ui.root.attrs.get("data-site"), "000");
  assert.equal(ui.root.attrs.get("data-relay-enabled"), "true");
  assert.ok(seen.some(([e, n]) => e === "root_attrs" && n === "relay_on_default"));
  assert.ok(seen.some(([e, n]) => e === "node_props" && n === "cls_and_text"));
  assert.ok(seen.some(([e, n]) => e === "node_props" && n === "cls_only"));
});

test("W19 modules satisfy <=110L, zero HTML sinks, zero empty catch, and zero double-eight", () => {
  for (const rel of ["koban_gen/fog_reveal_fsm.mjs", "koban_gen/feedback_dom_policy.mjs", "koban-policies-boot.mjs", "fog-reveal.js", "context-feedback-dom.js"]) {
    const src = readRepo(rel);
    assert.ok(src.trimEnd().split(/\r?\n/).length <= 110, `${rel} exceeded 110 lines`);
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\b|document\.write\b/.test(src), false, `${rel} HTML sink`);
    assert.equal(/catch\s*\{\s*\}/.test(src), false, `${rel} empty catch`);
    assert.equal(src.includes("8" + "8"), false, `${rel} double-eight`);
  }
});
