import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import * as msp from "../koban_gen/maze_search_policy.mjs";
import * as fcp from "../koban_gen/feedback_ctrl_policy.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRepo = rel => fs.readFileSync(path.join(rootDir, rel), "utf8");

test("koban-policies-boot.mjs mounts frozen mazeSearch and feedbackCtrl alongside W14-W16 policies", async () => {
  const prev = globalThis.HindsightKobanPolicies;
  try {
    delete globalThis.HindsightKobanPolicies;
    await import("../koban-policies-boot.mjs?w17=1");
    assert.equal(Object.isFrozen(globalThis.HindsightKobanPolicies), true);
    assert.equal(globalThis.HindsightKobanPolicies.mazeSearch.KOBAN_MODULE_NAME, "maze_search_policy");
    assert.equal(globalThis.HindsightKobanPolicies.feedbackCtrl.KOBAN_MODULE_NAME, "feedback_ctrl_policy");
  } finally {
    if (prev === undefined) delete globalThis.HindsightKobanPolicies;
    else globalThis.HindsightKobanPolicies = prev;
  }
});

test("maze-gen.js delegates dfs_gate and move_allow live through maze_search_policy.mjs", () => {
  assert.equal(msp.KOBAN_BIND_SCHEMA, "atc.koban.bind-ts.v1");
  assert.equal(msp.KOBAN_MODULE_NAME, "maze_search_policy");
  assert.match(msp.KOBAN_SOURCE_HASH, /^[0-9a-f]{64}$/);

  const counts = new Map();
  const spy = {
    ...msp,
    tryStep: (state, event, ctx) => {
      const res = msp.tryStep(state, event, ctx);
      counts.set(event + ":" + res.next, (counts.get(event + ":" + res.next) || 0) + 1);
      return res;
    },
  };
  const ctx = vm.createContext({ HindsightKobanPolicies: { mazeSearch: spy }, Uint8Array, Array, Math, String, RangeError, Date });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(readRepo("maze-gen.js"), ctx, { filename: "maze-gen.js" });
  const maze = ctx.HindsightMaze.generateMaze(7, "daily:2026-12-22:7");
  assert.equal(maze.size, 7);
  assert.ok(maze.path.length >= 12);
  assert.ok((counts.get("dfs_gate:expand") || 0) > 0);
  assert.ok((counts.get("dfs_gate:accept_top") || 0) > 0);
  assert.ok((counts.get("move_allow:allow") || 0) > 0);
  assert.ok((counts.get("move_allow:skip_chord") || 0) > 0);
});

test("context-feedback.js delegates send_ready and send_route live through feedback_ctrl_policy.mjs", async () => {
  assert.equal(fcp.KOBAN_BIND_SCHEMA, "atc.koban.bind-ts.v1");
  assert.equal(fcp.KOBAN_MODULE_NAME, "feedback_ctrl_policy");
  assert.match(fcp.KOBAN_SOURCE_HASH, /^[0-9a-f]{64}$/);

  const calls = [];
  const spy = {
    ...fcp,
    tryStep: (state, event, ctx) => {
      const res = fcp.tryStep(state, event, ctx);
      calls.push([event, res.next]);
      return res;
    },
  };
  const listeners = new Map();
  const mkEl = () => ({
    hidden: false, value: "", textContent: "", disabled: false, dataset: {}, style: {},
    attrs: new Map(),
    setAttribute(k, v) { this.attrs.set(k, String(v)); },
    getAttribute(k) { return this.attrs.get(k) ?? null; },
    addEventListener(t, fn) { listeners.set(t + ":" + (this._id || ""), fn); },
    removeEventListener() {},
    focus() { this.focused = true; },
    remove() {},
    contains() { return false; },
  });
  const ui = Object.fromEntries(["root", "pin", "popover", "chipEl", "snippetEl", "noteInput", "replyToggle", "replyPanel", "replyInput", "hpInput", "sendBtn", "copyBtn", "statusEl", "noticeEl", "closeBtn", "liveEl"].map(k => {
    const el = mkEl(); el._id = k; return [k, el];
  }));
  const doc = { body: { append() {} }, activeElement: null, getElementById: () => null, addEventListener() {}, removeEventListener() {} };
  const ctx = vm.createContext({ HindsightKobanPolicies: { feedbackCtrl: spy }, __HINDSIGHT_FEEDBACK_NO_AUTO__: true, Boolean, Number, Math, String, Object, Promise });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(readRepo("context-feedback.js"), ctx, { filename: "context-feedback.js" });

  let prepResp = { ok: false, reason: "empty_note", message: "empty" };
  let relayEnabled = false;
  const ctrl = ctx.HindsightContextFeedback.initContextFeedback({
    doc, win: { innerWidth: 400, innerHeight: 700, navigator: { clipboard: { writeText: async () => {} } }, addEventListener() {}, removeEventListener() {}, clearTimeout() {}, setTimeout: () => 1 },
    domApi: { buildPopoverDom: () => ui },
    redactApi: { buildCleanFeedbackNote: () => ({ previewChip: "c", snippet: { text: "", blocked: false }, note: { blocked: false }, reply: { blocked: false }, markdown: "m" }) },
    submitApi: { buildSubmissionPayload: () => prepResp, submitFeedback: async () => ({ ok: true, message: "sent" }) },
    relayEnabled: undefined,
  });
  const onSend = listeners.get("click:sendBtn");
  await onSend();
  ctrl.openAt({ route: "/" }, 10, 10, null, false);
  await onSend();
  prepResp = { ok: false, reason: "blocked", message: "blocked" };
  await onSend();
  prepResp = { ok: true, body: "{}" };
  await onSend();
  ui.root.setAttribute("data-relay-enabled", "true");
  await onSend();
  assert.equal(relayEnabled, false);
  assert.deepEqual(calls, [
    ["send_ready", "ignore"],
    ["send_ready", "proceed"],
    ["send_route", "focus_empty_note"],
    ["send_ready", "proceed"],
    ["send_route", "error_prep"],
    ["send_ready", "proceed"],
    ["send_route", "fallback_copy"],
    ["send_ready", "proceed"],
    ["send_route", "dispatch"],
  ]);
});

test("W17 modules satisfy <=110L, zero HTML sinks, zero empty catch, and zero double-eight", () => {
  for (const rel of ["koban_gen/maze_search_policy.mjs", "koban_gen/feedback_ctrl_policy.mjs", "koban-policies-boot.mjs", "maze-gen.js", "context-feedback.js"]) {
    const src = readRepo(rel);
    assert.ok(src.trimEnd().split(/\r?\n/).length <= 110, `${rel} exceeded 110 lines`);
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\b|document\.write\b/.test(src), false, `${rel} HTML sink`);
    assert.equal(/catch\s*\{\s*\}/.test(src), false, `${rel} empty catch`);
    assert.equal(src.includes("8" + "8"), false, `${rel} double-eight`);
  }
});
