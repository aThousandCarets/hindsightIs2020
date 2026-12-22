/* Theme preference, local stats persistence, and reduced-motion haptic helpers. */
(function (global) {
  "use strict";

  const THEME_KEY = "hindsight_theme_v1";
  const STATS_KEY = "hindsight_stats_v1";
  const THEMES = [
    { id: "basalt", label: "Warm Basalt", color: "#171514" },
    { id: "oled", label: "Black Label OLED", color: "#000000" },
    { id: "linen", label: "Sunlit Linen", color: "#f6f3ea" },
  ];

  function safeStorage(win = global) {
    try { return win.localStorage || null; } catch { return null; }
  }

  function loadTheme(storage) {
    try {
      const raw = storage && storage.getItem(THEME_KEY);
      if (THEMES.some(t => t.id === raw)) return raw;
    } catch { /* ignore */ }
    return "basalt";
  }

  function applyTheme(doc, themeId, storage) {
    const chosen = THEMES.find(t => t.id === themeId) || THEMES[0];
    if (doc && doc.documentElement) doc.documentElement.dataset.theme = chosen.id;
    const meta = doc && doc.querySelector ? doc.querySelector('meta[name="theme-color"]') : null;
    if (meta) meta.setAttribute("content", chosen.color);
    try { if (storage) storage.setItem(THEME_KEY, chosen.id); } catch { /* ignore */ }
    return chosen;
  }

  const stepPrefs = (st, ev, f) => { const p = global.HindsightKobanPolicies?.prefs; const r = p?.tryStep(st, ev, { ...p.defaultContext(), ...f }); return r && r.ok ? r.next : null; };
  function nextThemeId(currentId) {
    const valid = THEMES.some(t => t.id === currentId) ? currentId : THEMES[0].id;
    const next = stepPrefs(valid, "cycle", {});
    if (next) return next;
    const idx = THEMES.findIndex(t => t.id === currentId);
    return THEMES[(idx + 1) % THEMES.length].id;
  }

  function loadBestStats(storage) {
    try {
      const raw = storage && storage.getItem(STATS_KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
      return parsed;
    } catch { return {}; }
  }

  function recordWin(storage, key, moves, bestStreak) {
    const stats = loadBestStats(storage);
    const prev = stats[key] || { solved: 0, bestMoves: null, bestStreak: 0 };
    const next = {
      solved: prev.solved + 1,
      bestMoves: prev.bestMoves === null ? moves : Math.min(prev.bestMoves, moves),
      bestStreak: Math.max(prev.bestStreak || 0, bestStreak),
    };
    stats[key] = next;
    try { if (storage) storage.setItem(STATS_KEY, JSON.stringify(stats)); } catch { /* ignore */ }
    return next;
  }

  function triggerHaptic(outcome, win = global) {
    const reduced = Boolean(win.matchMedia && win.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const vib = win.navigator && typeof win.navigator.vibrate === "function" ? win.navigator.vibrate.bind(win.navigator) : null;
    const kind = stepPrefs("basalt", "haptic", { reduced, has_vibrate: Boolean(vib), is_win: outcome === "win", is_void: outcome === "void", is_path: outcome === "path" });
    if (kind ? (kind === "suppressed" || kind === "none") : (reduced || !vib)) return false;
    if (kind ? kind === "vibrate_win" : outcome === "win") return Boolean(vib([18, 45, 28]));
    if (kind ? kind === "vibrate_void" : outcome === "void") return Boolean(vib(32));
    if (kind ? kind === "vibrate_path" : outcome === "path") return Boolean(vib(12));
    return false;
  }

  const api = { THEME_KEY, STATS_KEY, THEMES, safeStorage, loadTheme, applyTheme, nextThemeId, loadBestStats, recordWin, triggerHaptic };
  global.HindsightPrefs = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
