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

function loadModules() {
  const ctx = vm.createContext({ Set, Array, Object, Boolean, String, Number, JSON, Date, globalThis: undefined });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(readRepo("release-state.js"), ctx, { filename: "release-state.js" });
  vm.runInContext(readRepo("status-schema.js"), ctx, { filename: "status-schema.js" });
  return { RS: ctx.HindsightReleaseState, SS: ctx.HSStatusSchema };
}

test("bind-ts release_notice_policy matches HindsightReleaseState parseReleaseNotice and shouldSkipField", () => {
  assert.equal(rnp.KOBAN_BIND_SCHEMA, "atc.koban.bind-ts.v1");
  assert.equal(rnp.KOBAN_MODULE_NAME, "release_notice_policy");
  assert.match(rnp.KOBAN_SOURCE_HASH, /^[0-9a-f]{64}$/);
  const { RS } = loadModules();

  for (const raw of [
    { schema_version: 1, release_id: "r1", state: "verified" },
    { schema_version: 1, release_id: "r2", state: "rolled_back_to_safe" },
    { schema_version: 2, release_id: "r3", state: "verified" },
    { schema_version: 1, release_id: "   ", state: "verified" },
    { schema_version: 1, release_id: "r4", state: "unknown" },
    null,
  ]) {
    const parsed = RS.parseReleaseNotice(raw);
    const isObj = Boolean(raw && typeof raw === "object" && !Array.isArray(raw));
    const hasId = isObj && typeof raw.release_id === "string" && raw.release_id.trim().length > 0;
    const f = rnp.tryStep(rnp.INITIAL_STATE, rnp.Event.ParseNotice, {
      ...rnp.defaultContext(), is_obj: isObj, schema_v1: isObj && raw.schema_version === 1,
      has_id: hasId, is_verified: isObj && raw.state === "verified", is_rollback: isObj && raw.state === "rolled_back_to_safe",
    });
    assert.equal(f.next, parsed ? parsed.state : "reject");
  }

  for (const el of [
    { tagName: "INPUT", type: "text" },
    { tagName: "INPUT", type: "password" },
    { tagName: "TEXTAREA", autocomplete: "cc-number" },
    { tagName: "INPUT", type: "text", dataset: { noPersist: "" } },
    { tagName: "DIV" },
  ]) {
    const skip = RS.shouldSkipField(el);
    const tag = String(el.tagName || "").toUpperCase();
    const ac = String(el.autocomplete || "").toLowerCase();
    const f = rnp.tryStep(rnp.INITIAL_STATE, rnp.Event.SkipField, {
      ...rnp.defaultContext(),
      is_field_tag: tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT",
      not_skip_type: el.type !== "password",
      not_sensitive_ac: !ac.includes("cc-") && !ac.includes("password"),
      not_no_persist: !(el.dataset && Object.prototype.hasOwnProperty.call(el.dataset, "noPersist")),
    });
    assert.equal(f.next === "skip", skip);
  }
  assert.equal(rnp.tryStep(rnp.State.Verified, rnp.Event.ParseNotice, rnp.defaultContext()).ok, false);
});

test("bind-ts status_schema_policy matches HSStatusSchema states, buckets, and content-type gate", () => {
  assert.equal(ssp.KOBAN_BIND_SCHEMA, "atc.koban.bind-ts.v1");
  assert.equal(ssp.KOBAN_MODULE_NAME, "status_schema_policy");
  assert.match(ssp.KOBAN_SOURCE_HASH, /^[0-9a-f]{64}$/);
  const { SS } = loadModules();

  for (const st of ["operational", "degraded", "maintenance", "outage", "weird"]) {
    const f = ssp.tryStep(ssp.INITIAL_STATE, ssp.Event.CheckState, {
      ...ssp.defaultContext(),
      is_operational: st === "operational", is_degraded: st === "degraded",
      is_maintenance: st === "maintenance", is_outage: st === "outage",
    });
    assert.equal(f.next === "invalid" ? false : f.next === st, SS.STATES.has(st));
  }
  const bucketMap = { lt_1m: "< 1 min", b_1_5m: "1-5 min", b_5_15m: "5-15 min", gt_15m: "> 15 min", pending_bucket: "Pending" };
  for (const b of ["<1m", "1-5m", "5-15m", ">15m", "unknown"]) {
    const f = ssp.tryStep(ssp.INITIAL_STATE, ssp.Event.CheckBucket, {
      ...ssp.defaultContext(),
      is_lt1m: b === "<1m", is_1_5m: b === "1-5m", is_5_15m: b === "5-15m", is_gt15m: b === ">15m",
    });
    assert.equal(bucketMap[f.next], SS.formatBucket(b));
  }
  for (const ct of ["application/json", "application/problem+json", "text/html", ""]) {
    const res = { headers: { get: k => (k === "content-type" ? ct : null) } };
    const f = ssp.tryStep(ssp.INITIAL_STATE, ssp.Event.CheckJsonCt, {
      ...ssp.defaultContext(), is_app_json: ct.includes("application/json"), is_plus_json: ct.includes("+json"),
    });
    assert.equal(f.next === "accept", SS.isJsonResponse(res));
  }
});

test("bind-ts W12 generated modules satisfy <=110L, zero empty catch, and zero double-eight", () => {
  for (const rel of ["koban_gen/release_notice_policy.mjs", "koban_gen/status_schema_policy.mjs"]) {
    const src = readRepo(rel);
    assert.ok(src.trimEnd().split(/\r?\n/).length <= 110);
    assert.equal(/catch\s*\{\s*\}/.test(src), false);
    assert.equal(src.includes("8" + "8"), false);
  }
});
