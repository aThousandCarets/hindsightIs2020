import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const streakApi = require("../streak-store.js");
const mazeApi = require("../maze-gen.js");

test("UTC day key parity: ISO and YYYYMMDD monotonic keys align across month transitions", () => {
  const apr30 = streakApi.parseUtcDayKey("2026-04-30");
  const apr30Int = streakApi.parseUtcDayKey(20260430);
  const may01 = streakApi.parseUtcDayKey("2026-05-01");
  const fromDate = streakApi.parseUtcDayKey(mazeApi.utcDateKey(new Date("2026-05-01T23:59:59Z")));

  assert.deepEqual(apr30, apr30Int);
  assert.equal(apr30.ymd, 20260430);
  assert.equal(may01.ymd, 20260501);
  assert.equal(may01.epochDay - apr30.epochDay, 1);
  assert.deepEqual(fromDate, may01);
});

test("same-day idempotency: solving twice on the same UTC day never double-increments", () => {
  const s1 = streakApi.advanceDailyStreak(null, "2026-07-14");
  assert.deepEqual(s1, { currentStreak: 1, bestStreak: 1, lastDate: "2026-07-14", status: "started", ok: true });

  const s2 = streakApi.advanceDailyStreak(s1, "2026-07-14");
  assert.deepEqual(s2, { currentStreak: 1, bestStreak: 1, lastDate: "2026-07-14", status: "same_day", ok: true });

  const s3 = streakApi.advanceDailyStreak(s2, 20260714);
  assert.deepEqual(s3, { currentStreak: 1, bestStreak: 1, lastDate: "2026-07-14", status: "same_day", ok: true });
});

test("year-rollover consecutive increment: 2026-12-31 -> 2027-01-01 advances cleanly", () => {
  const dec31 = streakApi.advanceDailyStreak(null, "2026-12-31");
  const jan01 = streakApi.advanceDailyStreak(dec31, "2027-01-01");
  assert.deepEqual(jan01, { currentStreak: 2, bestStreak: 2, lastDate: "2027-01-01", status: "incremented", ok: true });
});

test("leap-year consecutive increment: 2028-02-28 -> 2028-02-29 -> 2028-03-01 and non-leap rejection", () => {
  let state = streakApi.advanceDailyStreak(null, "2028-02-28");
  state = streakApi.advanceDailyStreak(state, "2028-02-29");
  assert.deepEqual(state, { currentStreak: 2, bestStreak: 2, lastDate: "2028-02-29", status: "incremented", ok: true });

  state = streakApi.advanceDailyStreak(state, 20280301);
  assert.deepEqual(state, { currentStreak: 3, bestStreak: 3, lastDate: "2028-03-01", status: "incremented", ok: true });

  assert.equal(streakApi.parseUtcDayKey("2026-02-29"), null);
  assert.equal(streakApi.parseUtcDayKey(20260229), null);
});

test("multi-day gap reset: skipping a UTC day resets currentStreak to 1 while preserving bestStreak", () => {
  let state = streakApi.advanceDailyStreak(null, "2026-06-01");
  state = streakApi.advanceDailyStreak(state, "2026-06-02");
  state = streakApi.advanceDailyStreak(state, "2026-06-03");
  assert.equal(state.currentStreak, 3);
  assert.equal(state.bestStreak, 3);

  const afterGap = streakApi.advanceDailyStreak(state, "2026-06-06");
  assert.deepEqual(afterGap, { currentStreak: 1, bestStreak: 3, lastDate: "2026-06-06", status: "gap_reset", ok: true });
});

test("backward clock skew & malformed keys fail closed without corrupting bestStreak or yielding NaN", () => {
  const valid = { currentStreak: 4, bestStreak: 7, lastDate: "2026-08-10" };

  // Backward clock skew (incoming UTC day behind lastDate)
  const skewed = streakApi.advanceDailyStreak(valid, "2026-08-09");
  assert.deepEqual(skewed, { currentStreak: 4, bestStreak: 7, lastDate: "2026-08-10", status: "clock_skew", ok: false });

  // Corrupted stored lastDate with valid incoming day fails closed preserving bestStreak
  const corruptLast = streakApi.advanceDailyStreak({ currentStreak: 3, bestStreak: 9, lastDate: "2026-02-29" }, "2026-08-10");
  assert.deepEqual(corruptLast, { currentStreak: 0, bestStreak: 9, lastDate: null, status: "clock_skew", ok: false });

  // Malformed incoming keys fail closed cleanly
  for (const bad of ["", "not-a-date", "2026-02-29", "2026-13-01", "2026-04-31", null, undefined, NaN, -1, 20261399]) {
    const res = streakApi.advanceDailyStreak(valid, bad);
    assert.equal(res.ok, false, `must reject malformed key ${String(bad)}`);
    assert.equal(res.status, "malformed_date");
    assert.equal(res.bestStreak, 7);
    assert.ok(Number.isSafeInteger(res.currentStreak) && res.currentStreak >= 0);
  }

  // Negative or NaN prior streaks sanitize cleanly without NaN propagation
  const dirtyPrev = streakApi.advanceDailyStreak({ currentStreak: -5, bestStreak: Number.NaN, lastDate: null }, "2026-08-10");
  assert.deepEqual(dirtyPrev, { currentStreak: 1, bestStreak: 1, lastDate: "2026-08-10", status: "started", ok: true });
});
