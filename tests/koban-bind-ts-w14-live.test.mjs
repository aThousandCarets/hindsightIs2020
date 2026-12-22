import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import * as scf from "../koban_gen/share_copy_fsm.mjs";
import * as rbp from "../koban_gen/release_banner_policy.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRepo = rel => fs.readFileSync(path.join(rootDir, rel), "utf8");

test("koban-policies-boot.mjs mounts frozen shareCopy and releaseBanner modules and index.html loads it", async () => {
  const prev = globalThis.HindsightKobanPolicies;
  try {
    delete globalThis.HindsightKobanPolicies;
    await import("../koban-policies-boot.mjs");
    assert.equal(Object.isFrozen(globalThis.HindsightKobanPolicies), true);
    assert.equal(globalThis.HindsightKobanPolicies.shareCopy.KOBAN_MODULE_NAME, "share_copy_fsm");
    assert.equal(globalThis.HindsightKobanPolicies.releaseBanner.KOBAN_MODULE_NAME, "release_banner_policy");
  } finally {
    if (prev === undefined) delete globalThis.HindsightKobanPolicies;
    else globalThis.HindsightKobanPolicies = prev;
  }
  const html = readRepo("index.html");
  const bootIdx = html.indexOf('<script type="module" src="./koban-policies-boot.mjs?v=1"></script>');
  assert.ok(bootIdx >= 0, "index.html must load koban-policies-boot.mjs as a module");
  assert.ok(bootIdx < html.indexOf('<script src="./share-copy.js?v=1"></script>'));
  assert.ok(bootIdx < html.indexOf('<script src="./release-notice.js?v=1"></script>'));
});

test("share-copy.js delegates every transition live through share_copy_fsm.mjs", async () => {
  assert.equal(scf.KOBAN_BIND_SCHEMA, "atc.koban.bind-ts.v1");
  assert.equal(scf.KOBAN_MODULE_NAME, "share_copy_fsm");
  assert.match(scf.KOBAN_SOURCE_HASH, /^[0-9a-f]{64}$/);

  const calls = [];
  const spy = {
    ...scf,
    tryStep: (state, event, ctx) => {
      const res = scf.tryStep(state, event, ctx);
      calls.push({ state, event, is_current: ctx.is_current, next: res.next });
      return res;
    },
  };
  const timers = [];
  const ctx = vm.createContext({ HindsightKobanPolicies: { shareCopy: spy }, Promise, String, Math, Object, Boolean });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  ctx.setTimeout = fn => { timers.push(fn); return timers.length; };
  ctx.clearTimeout = () => {};
  vm.runInContext(readRepo("share-copy.js"), ctx, { filename: "share-copy.js" });

  let copyOk = true;
  let resolveSlow;
  const ctrl = ctx.HindsightShareCopy.createShareCopyButton({
    win: ctx, getText: () => "card", resetMs: 2400,
    copyFn: () => (copyOk === "slow" ? new Promise(r => { resolveSlow = r; }) : Promise.resolve(copyOk)),
  });
  assert.equal(ctrl.getCopyState(), "idle");
  assert.equal((await ctrl.trigger()).state, "copied");
  timers.shift()();
  assert.equal(ctrl.getCopyState(), "idle");
  copyOk = false;
  assert.equal((await ctrl.trigger()).state, "fallback");
  ctrl.reset();
  assert.equal(ctrl.getCopyState(), "idle");
  copyOk = "slow";
  const pending = ctrl.trigger();
  ctrl.reset();
  resolveSlow(true);
  assert.equal((await pending).stale, true);
  assert.equal(ctrl.getCopyState(), "idle");
  assert.deepEqual(
    calls.map(c => [c.state, c.event, c.is_current, c.next]),
    [
      ["idle", "trigger_ok", true, "copied"],
      ["copied", "timeout", true, "idle"],
      ["idle", "trigger_fail", true, "fallback"],
      ["fallback", "reset", true, "idle"],
      ["idle", "reset", true, "idle"],
      ["idle", "trigger_ok", false, "idle"],
    ]
  );
});

test("release-notice.js delegates selectBannerSpec live through release_banner_policy.mjs", () => {
  assert.equal(rbp.KOBAN_BIND_SCHEMA, "atc.koban.bind-ts.v1");
  assert.equal(rbp.KOBAN_MODULE_NAME, "release_banner_policy");
  assert.match(rbp.KOBAN_SOURCE_HASH, /^[0-9a-f]{64}$/);

  let spyCalls = 0;
  const spy = { ...rbp, tryStep: (...args) => { spyCalls += 1; return rbp.tryStep(...args); } };
  const ctx = vm.createContext({ HindsightKobanPolicies: { releaseBanner: spy }, __HINDSIGHT_RELEASE_NO_AUTO__: true, Set, Object, Boolean });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(readRepo("release-notice.js"), ctx, { filename: "release-notice.js" });
  const { selectBannerSpec } = ctx.HindsightReleaseNotice;

  for (const hasNotice of [false, true]) {
    for (const isDismissed of [false, true]) {
      for (const state of ["verified", "rolled_back_to_safe", "unknown"]) {
        for (const preserve of [false, true]) {
          for (const baselineId of [null, "r1", "r2"]) {
            const notice = hasNotice ? { release_id: "r2", state, preserve_client_state: preserve } : null;
            const dismissed = new Set(isDismissed ? ["r2"] : []);
            const spec = selectBannerSpec(notice, baselineId, dismissed);
            const expected = rbp.tryStep(rbp.INITIAL_STATE, rbp.Event.Select, {
              ...rbp.defaultContext(),
              has_notice: hasNotice, is_dismissed: hasNotice && isDismissed,
              is_rollback: hasNotice && state === "rolled_back_to_safe", preserve_state: hasNotice && preserve,
              is_verified: hasNotice && state === "verified", has_baseline: baselineId !== null,
              id_changed: hasNotice && baselineId !== null && baselineId !== "r2",
            }).next;
            assert.equal(spec ? spec.kind : "none", expected);
          }
        }
      }
    }
  }
  assert.equal(spyCalls, 72);
});

test("W14 modules and boot loader satisfy <=110L, zero HTML sinks, zero empty catch, zero double-eight", () => {
  for (const rel of ["koban_gen/share_copy_fsm.mjs", "koban_gen/release_banner_policy.mjs", "koban-policies-boot.mjs", "share-copy.js", "release-notice.js"]) {
    const src = readRepo(rel);
    assert.ok(src.trimEnd().split(/\r?\n/).length <= 110, `${rel} exceeded 110 lines`);
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\b|document\.write\b/.test(src), false, `${rel} HTML sink`);
    assert.equal(/catch\s*\{\s*\}/.test(src), false, `${rel} empty catch`);
    assert.equal(src.includes("8" + "8"), false, `${rel} double-eight`);
  }
});
