/* Spoiler-free share summary card and safe clipboard copy helper. */
(function (global) {
  "use strict";

  const SITE_HOST = "hindsightis2020.us";
  const SYMBOLS = { path: "🟩", void: "⬛", win: "👑" };

  function buildTrailStrip(history) {
    const seq = Array.isArray(history) ? history : [];
    const tokens = seq.map(item => SYMBOLS[item] || "⬜");
    const rows = [];
    for (let i = 0; i < tokens.length; i += 10) {
      rows.push(tokens.slice(i, i + 10).join(""));
    }
    return rows.join("\n");
  }

  function toNonNegInt(val) {
    return Number.isSafeInteger(val) && val >= 0 ? val : 0;
  }

  function buildShareCard(state, meta = {}) {
    const s = state && typeof state === "object" ? state : {};
    const m = meta && typeof meta === "object" ? meta : {};
    const mode = m.mode === "practice" ? "Practice" : `Daily ${m.dateKey || "UTC"}`;
    const size = toNonNegInt(s.size) || 5;
    const gridLabel = `${size}×${size}`;
    const header = `Hindsight is 2020 · ${mode} · ${gridLabel}`;
    const moves = toNonNegInt(s.moves);
    const par = toNonNegInt(s.par);
    const voidHits = toNonNegInt(s.voidHits);
    const runBest = toNonNegInt(s.bestStreak);
    const biggest = Math.max(runBest, toNonNegInt(m.biggestStreak));
    const stats = `Moves: ${moves}/${par} · Best Streak: ${runBest} · Voids: ${voidHits}`;
    const recordTag = m.isNewRecord && biggest > 0 ? " (New Record!)" : "";
    const biggestLine = biggest > 0 ? `Biggest Streak: ${biggest}${recordTag}` : "";
    const strip = buildTrailStrip(s.history);
    return [header, stats, biggestLine, strip, SITE_HOST].filter(Boolean).join("\n");
  }

  async function copyShareText(text, nav = global.navigator, doc = global.document) {
    if (nav && nav.clipboard && typeof nav.clipboard.writeText === "function") {
      try {
        await nav.clipboard.writeText(text);
        return true;
      } catch { /* fall through */ }
    }
    if (doc && typeof doc.createElement === "function" && doc.body) {
      const area = doc.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      doc.body.append(area);
      area.select?.();
      let ok = false;
      try { ok = Boolean(doc.execCommand && doc.execCommand("copy")); } catch { ok = false; }
      area.remove?.();
      return ok;
    }
    return false;
  }

  const api = { SITE_HOST, buildTrailStrip, buildShareCard, copyShareText };
  global.HindsightShare = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
