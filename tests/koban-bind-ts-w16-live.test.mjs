import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import * as gcp from "../koban_gen/grid_cell_policy.mjs";
import * as frp from "../koban_gen/feedback_redact_policy.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRepo = rel => fs.readFileSync(path.join(rootDir, rel), "utf8");

test("koban-policies-boot.mjs mounts frozen gridCell and feedbackRedact alongside W14-W15 policies", async () => {
  const prev = globalThis.HindsightKobanPolicies;
  try {
    delete globalThis.HindsightKobanPolicies;
    await import("../koban-policies-boot.mjs?w16=1");
    assert.equal(Object.isFrozen(globalThis.HindsightKobanPolicies), true);
    assert.equal(globalThis.HindsightKobanPolicies.gridCell.KOBAN_MODULE_NAME, "grid_cell_policy");
    assert.equal(globalThis.HindsightKobanPolicies.feedbackRedact.KOBAN_MODULE_NAME, "feedback_redact_policy");
  } finally {
    if (prev === undefined) delete globalThis.HindsightKobanPolicies;
    else globalThis.HindsightKobanPolicies = prev;
  }
});

test("grid-render.js delegates every cell classification live through grid_cell_policy.mjs", () => {
  assert.equal(gcp.KOBAN_BIND_SCHEMA, "atc.koban.bind-ts.v1");
  assert.equal(gcp.KOBAN_MODULE_NAME, "grid_cell_policy");
  assert.match(gcp.KOBAN_SOURCE_HASH, /^[0-9a-f]{64}$/);

  const seen = [];
  const spy = {
    ...gcp,
    tryStep: (state, event, ctx) => {
      const res = gcp.tryStep(state, event, ctx);
      seen.push(res.next);
      return res;
    },
  };
  const ctx = vm.createContext({ HindsightKobanPolicies: { gridCell: spy }, Math, Number, String, Object, Boolean, Array });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(readRepo("grid-render.js"), ctx, { filename: "grid-render.js" });
  const cells = Array.from({ length: 9 }, () => ({
    className: "", dataset: {}, tabIndex: -1, firstChild: { textContent: "" },
    setAttribute(k, v) { this[k] = v; },
  }));
  const gridEl = { _cells: cells, dataset: { size: "3" } };
  const state = {
    size: 3, startIndex: 6, finishIndex: 2, lastIndex: 4,
    revealed: [false, false, true, false, true, true, true, false, false],
    pathSet: new Set([6, 4, 2]),
  };
  const gameApi = {
    canReveal: (_s, i) => i === 3,
    cellWallMask: () => ({ top: "open", right: "open", bottom: "open", left: "open" }),
  };
  ctx.HindsightRender.renderGrid(gridEl, state, 4, { gameApi, hindsightRowLimit: 1 });
  assert.deepEqual(seen, [
    "hindsight_solid", "hindsight_solid", "finish",
    "fog_reachable", "path", "void",
    "start_path", "fog", "fog",
  ]);
  assert.deepEqual(cells.map(c => c.firstChild.textContent), ["", "", "★", "•", "·", "×", "▲", "", ""]);
});

test("context-feedback-redact.js delegates intercept and scrub_gate live through feedback_redact_policy.mjs", () => {
  assert.equal(frp.KOBAN_BIND_SCHEMA, "atc.koban.bind-ts.v1");
  assert.equal(frp.KOBAN_MODULE_NAME, "feedback_redact_policy");
  assert.match(frp.KOBAN_SOURCE_HASH, /^[0-9a-f]{64}$/);

  const calls = [];
  const spy = {
    ...frp,
    tryStep: (state, event, ctx) => {
      const res = frp.tryStep(state, event, ctx);
      calls.push([event, res.next]);
      return res;
    },
  };
  const ctx = vm.createContext({ HindsightKobanPolicies: { feedbackRedact: spy }, RegExp, String, Object, Boolean, Number, Math, Array });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(readRepo("context-feedback-redact.js"), ctx, { filename: "context-feedback-redact.js" });
  const R = ctx.HindsightContextFeedbackRedact;

  assert.equal(R.shouldInterceptContextMenu({ shiftKey: false, isEditable: false }), true);
  assert.equal(R.shouldInterceptContextMenu({ shiftKey: true, isEditable: false }), false);
  assert.equal(R.shouldInterceptContextMenu({ shiftKey: false, isEditable: true }), false);
  const fakeTok = ["Bea", "rer", " ", "x".repeat(16)].join("");
  assert.equal(R.scrubTextFailClosed(fakeTok).blocked, true);
  assert.equal(R.scrubTextFailClosed("email a@b.co", 100).redactedCount, 1);
  assert.equal(R.scrubTextFailClosed("email a@b.co", 8).text.endsWith("…"), true);
  assert.equal(R.scrubTextFailClosed("abcdef", 4).text, "abc…");
  assert.equal(R.scrubTextFailClosed("ok", 10).text, "ok");
  assert.deepEqual(calls, [
    ["intercept", "intercept"],
    ["intercept", "passthrough"],
    ["intercept", "passthrough"],
    ["scrub_gate", "blocked"],
    ["scrub_gate", "redacted"],
    ["scrub_gate", "redacted_truncated"],
    ["scrub_gate", "clean_truncated"],
    ["scrub_gate", "clean"],
  ]);
});

test("W16 modules satisfy <=110L, zero HTML sinks, zero empty catch, and zero double-eight", () => {
  for (const rel of ["koban_gen/grid_cell_policy.mjs", "koban_gen/feedback_redact_policy.mjs", "koban-policies-boot.mjs", "grid-render.js", "context-feedback-redact.js"]) {
    const src = readRepo(rel);
    assert.ok(src.trimEnd().split(/\r?\n/).length <= 110, `${rel} exceeded 110 lines`);
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\b|document\.write\b/.test(src), false, `${rel} HTML sink`);
    assert.equal(/catch\s*\{\s*\}/.test(src), false, `${rel} empty catch`);
    assert.equal(src.includes("8" + "8"), false, `${rel} double-eight`);
  }
});
