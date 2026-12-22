import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import * as rnp from "../koban_gen/release_notice_policy.mjs";
import * as ssp from "../koban_gen/status_schema_policy.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRepo = rel => fs.readFileSync(path.join(rootDir, rel), "utf8");

test("koban-policies-boot.mjs mounts frozen releaseNotice and statusSchema", async () => {
  const prev = globalThis.HindsightKobanPolicies;
  try {
    delete globalThis.HindsightKobanPolicies;
    await import("../koban-policies-boot.mjs?w21=1");
    assert.equal(Object.isFrozen(globalThis.HindsightKobanPolicies), true);
    assert.equal(globalThis.HindsightKobanPolicies.releaseNotice.KOBAN_MODULE_NAME, "release_notice_policy");
    assert.equal(globalThis.HindsightKobanPolicies.statusSchema.KOBAN_MODULE_NAME, "status_schema_policy");
  } finally {
    if (prev === undefined) delete globalThis.HindsightKobanPolicies;
    else globalThis.HindsightKobanPolicies = prev;
  }
});

test("release-state.js delegates parseReleaseNotice and shouldSkipField live through release_notice_policy.mjs", () => {
  const calls = [];
  const spy = { ...rnp, tryStep: (s, e, c) => { const r = rnp.tryStep(s, e, c); calls.push([e, r.next]); return r; } };
  const ctx = vm.createContext({ HindsightKobanPolicies: { releaseNotice: spy }, Set, Array, Object, String, Boolean, JSON, Number });
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.runInContext(readRepo("release-state.js"), ctx, { filename: "release-state.js" });
  const R = ctx.HindsightReleaseState;
  assert.equal(R.parseReleaseNotice({ schema_version: 1, release_id: "r1", state: "verified" }).state, "verified");
  assert.equal(R.parseReleaseNotice({ schema_version: 1, release_id: "r2", state: "rolled_back_to_safe" }).state, "rolled_back_to_safe");
  assert.equal(R.parseReleaseNotice({ schema_version: 2, release_id: "r3", state: "verified" }), null);
  assert.equal(R.shouldSkipField({ tagName: "INPUT", type: "text", autocomplete: "off", dataset: {} }), false);
  assert.equal(R.shouldSkipField({ tagName: "INPUT", type: "password", autocomplete: "off", dataset: {} }), true);
  assert.deepEqual(calls, [
    ["parse_notice", "verified"], ["parse_notice", "rolled_back_to_safe"], ["parse_notice", "reject"],
    ["skip_field", "persist"], ["skip_field", "skip"],
  ]);
});

test("status-schema.js delegates check_json_ct, check_state, and check_bucket live through status_schema_policy.mjs", () => {
  const calls = [];
  const spy = { ...ssp, tryStep: (s, e, c) => { const r = ssp.tryStep(s, e, c); calls.push([e, r.next]); return r; } };
  const ctx = vm.createContext({ HindsightKobanPolicies: { statusSchema: spy }, Set, Array, Object, String, Boolean, JSON, Number, Date, Math });
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.runInContext(readRepo("status-schema.js"), ctx, { filename: "status-schema.js" });
  const S = ctx.HSStatusSchema;
  assert.equal(S.isJsonResponse({ headers: new Map([["content-type", "application/json"]]) }), true);
  assert.equal(S.isJsonResponse({ headers: new Map([["content-type", "text/html"]]) }), false);
  assert.equal(S.parsePublicStatus({ schema_v: 1, state: "operational", headline: "ok", domain: "h.us", updated_epoch: 1700000000 }).state, "operational");
  assert.equal(S.parsePublicStatus({ schema_v: 1, state: "bogus", headline: "ok", domain: "h.us", updated_epoch: 1700000000 }), null);
  assert.equal(S.formatBucket("1-5m"), "1-5 min");
  assert.equal(S.formatBucket("?"), "Pending");
  assert.deepEqual(calls, [
    ["check_json_ct", "accept"], ["check_json_ct", "reject"],
    ["check_state", "operational"], ["check_state", "invalid"],
    ["check_bucket", "b_1_5m"], ["check_bucket", "pending_bucket"],
  ]);
});

test("W21 modules satisfy <=110L, zero HTML sinks, zero empty catch, and zero double-eight", () => {
  for (const rel of ["koban_gen/release_notice_policy.mjs", "koban_gen/status_schema_policy.mjs", "koban-policies-boot.mjs", "release-state.js", "status-schema.js"]) {
    const src = readRepo(rel);
    assert.ok(src.trimEnd().split(/\r?\n/).length <= 110, `${rel} exceeded 110 lines`);
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\b|document\.write\b/.test(src), false, `${rel} HTML sink`);
    assert.equal(/catch\s*\{\s*\}/.test(src), false, `${rel} empty catch`);
    assert.equal(src.includes("8" + "8"), false, `${rel} double-eight`);
  }
});
