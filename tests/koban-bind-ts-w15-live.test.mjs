import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import * as fsp from "../koban_gen/feedback_submit_policy.mjs";
import * as scp from "../koban_gen/share_card_policy.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRepo = rel => fs.readFileSync(path.join(rootDir, rel), "utf8");

test("koban-policies-boot.mjs mounts frozen feedbackSubmit and shareCard alongside W14 policies", async () => {
  const prev = globalThis.HindsightKobanPolicies;
  try {
    delete globalThis.HindsightKobanPolicies;
    await import("../koban-policies-boot.mjs?w15=1");
    assert.equal(Object.isFrozen(globalThis.HindsightKobanPolicies), true);
    assert.equal(globalThis.HindsightKobanPolicies.feedbackSubmit.KOBAN_MODULE_NAME, "feedback_submit_policy");
    assert.equal(globalThis.HindsightKobanPolicies.shareCard.KOBAN_MODULE_NAME, "share_card_policy");
  } finally {
    if (prev === undefined) delete globalThis.HindsightKobanPolicies;
    else globalThis.HindsightKobanPolicies = prev;
  }
});

test("context-feedback-submit.js delegates validate and classify_http live through feedback_submit_policy.mjs", async () => {
  assert.equal(fsp.KOBAN_BIND_SCHEMA, "atc.koban.bind-ts.v1");
  assert.equal(fsp.KOBAN_MODULE_NAME, "feedback_submit_policy");
  assert.match(fsp.KOBAN_SOURCE_HASH, /^[0-9a-f]{64}$/);

  const calls = [];
  const spy = {
    ...fsp,
    tryStep: (state, event, ctx) => {
      const res = fsp.tryStep(state, event, ctx);
      calls.push([event, res.next]);
      return res;
    },
  };
  const ctx = vm.createContext({ HindsightKobanPolicies: { feedbackSubmit: spy }, Promise, JSON, Number, Boolean, String, Object, TextEncoder });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(readRepo("context-feedback-submit.js"), ctx, { filename: "context-feedback-submit.js" });
  const { buildSubmissionPayload, submitFeedback } = ctx.HindsightContextFeedbackSubmit;
  const redact = {
    normalizeRoute: r => r,
    stripForbiddenChars: s => s,
    scrubTextFailClosed: (s) => ({ text: s, blocked: s.includes("SECRET") }),
    scrubReplyToFailClosed: (s) => ({ text: s, blocked: s.includes("SECRET") }),
  };

  assert.equal(buildSubmissionPayload(redact, { rawNote: "SECRET" }).reason, "blocked");
  assert.equal(buildSubmissionPayload(redact, { rawNote: "   " }).reason, "empty_note");
  assert.equal(buildSubmissionPayload(redact, { rawNote: "a".repeat(2100) }).reason, "too_large");
  assert.equal(buildSubmissionPayload(redact, { rawNote: "hello" }).ok, true);

  for (const [status, ok, kind] of [[202, true, "sent"], [429, false, "rate_limited"], [413, false, "too_large"], [400, false, "bad_request"], [415, false, "bad_request"], [503, false, "unavailable"]]) {
    const out = await submitFeedback("{}", { fetchImpl: async () => ({ status, ok }) });
    assert.equal(out.kind, kind);
  }
  assert.deepEqual(calls, [
    ["validate", "blocked"],
    ["validate", "empty_note"],
    ["validate", "ready"],
    ["validate", "too_large"],
    ["validate", "ready"],
    ["validate", "ready"],
    ["classify_http", "sent"],
    ["classify_http", "rate_limited"],
    ["classify_http", "too_large"],
    ["classify_http", "bad_request"],
    ["classify_http", "bad_request"],
    ["classify_http", "unavailable"],
  ]);
});

test("share-card.js delegates symbol and card_meta live through share_card_policy.mjs", () => {
  assert.equal(scp.KOBAN_BIND_SCHEMA, "atc.koban.bind-ts.v1");
  assert.equal(scp.KOBAN_MODULE_NAME, "share_card_policy");
  assert.match(scp.KOBAN_SOURCE_HASH, /^[0-9a-f]{64}$/);

  const calls = [];
  const spy = {
    ...scp,
    tryStep: (state, event, ctx) => {
      const res = scp.tryStep(state, event, ctx);
      calls.push([event, res.next]);
      return res;
    },
  };
  const ctx = vm.createContext({ HindsightKobanPolicies: { shareCard: spy }, Array, Number, Math, String, Object, Boolean });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(readRepo("share-card.js"), ctx, { filename: "share-card.js" });
  const { buildTrailStrip, buildShareCard } = ctx.HindsightShare;

  assert.equal(buildTrailStrip(["path", "void", "win", "other"]), "🟩⬛👑⬜");
  assert.ok(buildShareCard({ size: 5, moves: 6, par: 5, bestStreak: 3, history: [] }, { mode: "practice", biggestStreak: 4, isNewRecord: true }).includes("Practice"));
  assert.ok(buildShareCard({ size: 5, moves: 6, par: 5, bestStreak: 0, history: [] }, { mode: "daily", dateKey: "2026-12-22", biggestStreak: 0, isNewRecord: true }).includes("Daily 2026-12-22"));
  assert.deepEqual(calls, [
    ["symbol", "tile_path"],
    ["symbol", "tile_void"],
    ["symbol", "tile_win"],
    ["symbol", "tile_other"],
    ["card_meta", "practice_record"],
    ["card_meta", "daily_plain"],
  ]);
});

test("W15 modules satisfy <=110L, zero HTML sinks, zero empty catch, and zero double-eight", () => {
  for (const rel of ["koban_gen/feedback_submit_policy.mjs", "koban_gen/share_card_policy.mjs", "koban-policies-boot.mjs", "context-feedback-submit.js", "share-card.js"]) {
    const src = readRepo(rel);
    assert.ok(src.trimEnd().split(/\r?\n/).length <= 110, `${rel} exceeded 110 lines`);
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\b|document\.write\b/.test(src), false, `${rel} HTML sink`);
    assert.equal(/catch\s*\{\s*\}/.test(src), false, `${rel} empty catch`);
    assert.equal(src.includes("8" + "8"), false, `${rel} double-eight`);
  }
});
