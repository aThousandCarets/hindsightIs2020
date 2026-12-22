/* Spoiler-free share summary card and safe clipboard copy helper. */
(function (global) {
  "use strict";

  const SITE_HOST = "hindsightis2020.us";
  const SYMBOLS = { path: "🟩", void: "⬛", win: "👑" };
  const TILE_MAP = { tile_path: "🟩", tile_void: "⬛", tile_win: "👑", tile_other: "⬜" };
  function stepCard(event, fields) {
    const pol = global.HindsightKobanPolicies?.shareCard;
    if (pol) {
      const r = pol.tryStep(pol.INITIAL_STATE, event, { ...pol.defaultContext(), ...fields });
      if (r && r.ok) return r.next;
    }
    return null;
  }

  function buildTrailStrip(history) {
    const seq = Array.isArray(history) ? history : [];
    const tokens = seq.map(item => {
      const k = stepCard("symbol", { is_path: item === "path", is_void: item === "void", is_win: item === "win" });
      return k ? (TILE_MAP[k] || "⬜") : (SYMBOLS[item] || "⬜");
    });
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
    const size = toNonNegInt(s.size) || 5, gridLabel = `${size}×${size}`;
    const moves = toNonNegInt(s.moves), par = toNonNegInt(s.par), voidHits = toNonNegInt(s.voidHits);
    const runBest = toNonNegInt(s.bestStreak), biggest = Math.max(runBest, toNonNegInt(m.biggestStreak));
    const is_practice = m.mode === "practice", has_biggest = biggest > 0, is_new_record = Boolean(m.isNewRecord);
    const metaKind = stepCard("card_meta", { is_practice, has_biggest, is_new_record })
      || ((is_practice ? "practice" : "daily") + (has_biggest ? (is_new_record ? "_record" : "_biggest") : "_plain"));
    const mode = metaKind.startsWith("practice_") ? "Practice" : `Daily ${m.dateKey || "UTC"}`;
    const header = `Hindsight is 2020 · ${mode} · ${gridLabel}`;
    const stats = `Moves: ${moves}/${par} · Best Streak: ${runBest} · Voids: ${voidHits}`;
    const recordTag = metaKind.endsWith("_record") ? " (New Record!)" : "";
    const biggestLine = metaKind.endsWith("_plain") ? "" : `Biggest Streak: ${biggest}${recordTag}`;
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
