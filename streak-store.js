/* Local-only Biggest Streak store with graceful in-memory fallback (zero accounts/tracking). */
(function (global) {
  "use strict";

  const STREAK_KEY = "hindsight_biggest_streak_v1";
  const LEGACY_STATS_KEY = "hindsight_stats_v1";
  const PROBE_KEY = "__hindsight_storage_probe__";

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
      const raw = storage.getItem(LEGACY_STATS_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return 0;
      let best = 0;
      for (const entry of Object.values(parsed)) {
        if (entry && typeof entry === "object") best = Math.max(best, sanitizeStreak(entry.bestStreak));
      }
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
    let local = probeLocalStorage(win);
    let kind = local ? "local" : "memory";

    const load = () => {
      const fromLocal = local ? readStoredStreak(local) : 0;
      const best = Math.max(fromLocal, sanitizeStreak(memory.getItem(STREAK_KEY)));
      if (best > 0) memory.setItem(STREAK_KEY, String(best));
      return best;
    };

    const write = nextVal => {
      memory.setItem(STREAK_KEY, String(nextVal));
      if (!local) return;
      try { local.setItem(STREAK_KEY, String(nextVal)); } catch { local = null; kind = "memory"; }
    };

    const sync = candidate => {
      const clean = sanitizeStreak(candidate);
      const previousBest = load();
      if (clean > previousBest) {
        write(clean);
        return { biggestStreak: clean, previousBest, isNewRecord: true, storageKind: kind };
      }
      return { biggestStreak: previousBest, previousBest, isNewRecord: false, storageKind: kind };
    };

    return { get kind() { return kind; }, load, sync };
  }

  const api = { STREAK_KEY, LEGACY_STATS_KEY, createMemoryStorage, sanitizeStreak, probeLocalStorage, readLegacyMaxStreak, createStreakStore };
  global.HindsightStreak = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
