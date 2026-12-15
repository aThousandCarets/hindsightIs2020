/* Local-only Biggest Streak store & UTC daily-streak contract (zero accounts/tracking). */
(function (global) {
  "use strict";

  const STREAK_KEY = "hindsight_biggest_streak_v1", LEGACY_STATS_KEY = "hindsight_stats_v1", PROBE_KEY = "__hindsight_storage_probe__";
  const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

  function createMemoryStorage() {
    const map = new Map();
    return {
      getItem: k => (map.has(String(k)) ? map.get(String(k)) : null),
      setItem: (k, v) => { map.set(String(k), String(v)); },
      removeItem: k => { map.delete(String(k)); },
    };
  }

  function sanitizeStreak(value) {
    if (typeof value === "number") return Number.isSafeInteger(value) && value >= 0 ? value : 0;
    if (typeof value === "string" && /^\d+$/.test(value.trim())) {
      const parsed = Number(value.trim());
      return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0;
    }
    return 0;
  }

  function parseUtcDayKey(key) {
    const iso = typeof key === "string" ? (ISO_DAY_RE.test(key) ? key : null)
      : (typeof key === "number" && Number.isSafeInteger(key) && key >= 19700101 && key <= 99991231
        ? String(key).replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3") : null);
    if (!iso) return null;
    const ts = Date.parse(iso + "T00:00:00Z");
    if (!Number.isFinite(ts) || new Date(ts).toISOString().slice(0, 10) !== iso) return null;
    return { iso, ymd: Number(iso.replace(/-/g, "")), epochDay: Math.floor(ts / 86400000) };
  }

  function advanceDailyStreak(prevState, utcDayKey) {
    const prev = prevState && typeof prevState === "object" ? prevState : {};
    const cur = sanitizeStreak(prev.currentStreak), best = Math.max(sanitizeStreak(prev.bestStreak), cur);
    const today = parseUtcDayKey(utcDayKey);
    const hasLast = prev.lastDate !== undefined && prev.lastDate !== null && prev.lastDate !== "";
    const last = hasLast ? parseUtcDayKey(prev.lastDate) : null;
    if (!today) return { currentStreak: cur, bestStreak: best, lastDate: last ? last.iso : null, status: "malformed_date", ok: false };
    if (hasLast && !last) return { currentStreak: 0, bestStreak: best, lastDate: null, status: "clock_skew", ok: false };
    if (!last) return { currentStreak: 1, bestStreak: Math.max(best, 1), lastDate: today.iso, status: "started", ok: true };
    const delta = today.epochDay - last.epochDay;
    if (delta < 0) return { currentStreak: cur, bestStreak: best, lastDate: last.iso, status: "clock_skew", ok: false };
    if (delta === 0) { const n = Math.max(1, cur); return { currentStreak: n, bestStreak: Math.max(best, n), lastDate: last.iso, status: "same_day", ok: true }; }
    const next = delta === 1 ? cur + 1 : 1;
    return { currentStreak: next, bestStreak: Math.max(best, next), lastDate: today.iso, status: delta === 1 ? "incremented" : "gap_reset", ok: true };
  }

  function probeLocalStorage(win = global) {
    try {
      const store = win && win.localStorage;
      if (!store || typeof store.getItem !== "function" || typeof store.setItem !== "function") return null;
      store.setItem(PROBE_KEY, "1");
      if (store.getItem(PROBE_KEY) !== "1") return null;
      store.removeItem?.(PROBE_KEY);
      return store;
    } catch { return null; }
  }

  function readLegacyMaxStreak(storage) {
    if (!storage || typeof storage.getItem !== "function") return 0;
    try {
      const raw = storage.getItem(LEGACY_STATS_KEY), parsed = raw ? JSON.parse(raw) : null;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return 0;
      let best = 0;
      for (const entry of Object.values(parsed)) if (entry && typeof entry === "object") best = Math.max(best, sanitizeStreak(entry.bestStreak));
      return best;
    } catch { return 0; }
  }

  function readStoredStreak(storage) {
    if (!storage || typeof storage.getItem !== "function") return 0;
    let direct = 0;
    try { direct = sanitizeStreak(storage.getItem(STREAK_KEY)); } catch { direct = 0; }
    return Math.max(direct, readLegacyMaxStreak(storage));
  }

  function createStreakStore(win = global) {
    const memory = createMemoryStorage();
    let local = probeLocalStorage(win), kind = local ? "local" : "memory";
    const load = () => {
      const best = Math.max(local ? readStoredStreak(local) : 0, sanitizeStreak(memory.getItem(STREAK_KEY)));
      if (best > 0) memory.setItem(STREAK_KEY, String(best));
      return best;
    };
    const write = nextVal => {
      memory.setItem(STREAK_KEY, String(nextVal));
      if (!local) return;
      try { local.setItem(STREAK_KEY, String(nextVal)); } catch { local = null; kind = "memory"; }
    };
    const sync = candidate => {
      const clean = sanitizeStreak(candidate), previousBest = load();
      if (clean > previousBest) { write(clean); return { biggestStreak: clean, previousBest, isNewRecord: true, storageKind: kind }; }
      return { biggestStreak: previousBest, previousBest, isNewRecord: false, storageKind: kind };
    };
    return { get kind() { return kind; }, load, sync };
  }

  const api = { STREAK_KEY, LEGACY_STATS_KEY, createMemoryStorage, sanitizeStreak, parseUtcDayKey, advanceDailyStreak, probeLocalStorage, readLegacyMaxStreak, createStreakStore };
  global.HindsightStreak = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
