/* Local-only feedback anchor, context-menu gate, and fail-closed PII/secret redactor. */
(function (global) {
  "use strict";

  const CONTACT_EMAIL = "inquiries@athousandcarets.com";
  const PEM_GUARD = new RegExp("-{5}BEGIN [A-Z0-9 ]*PRIVATE" + " " + "KEY-{5}", "i");
  const HOST_PATH_RE = new RegExp("(?:" + ["Users", "home", "var", "etc", "private"].map(s => "\\/" + s + "\\/").join("|") + ")[^\\s\"'<>]+", "g");

  const HARD_BLOCK_PATTERNS = [
    PEM_GUARD,
    /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}\b/gi,
    /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
    /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g,
    /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
    /\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g,
    /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  ];

  const INLINE_SCRUB_PATTERNS = [
    /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
    /file:\/\/[^\s"'<>]+/gi,
    HOST_PATH_RE,
    /[A-Za-z]:\\[^\s"'<>]+/g,
    /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|(?:\d{1,3}\.){3}\d{1,3})(?::\d+)?[^\s"'<>]*/gi,
    /\b(?:\d{1,3}\.){3}\d{1,3}\b/g,
  ];

  const shouldInterceptContextMenu = (input) => Boolean(input && !input.shiftKey && !input.isEditable);

  function isEditableTarget(target) {
    if (!target || typeof target !== "object") return false;
    if (typeof target.closest === "function" && target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return true;
    const tag = String(target.tagName || "").toUpperCase();
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable === true;
  }

  function buildCleanSelector(target) {
    if (!target || typeof target !== "object") return "body";
    const parts = [];
    let cur = target;
    while (cur && parts.length < 3) {
      const tag = String(cur.tagName || "").toLowerCase();
      if (!tag || tag === "html" || tag === "body") break;
      const getAttr = typeof cur.getAttribute === "function" ? (k) => cur.getAttribute(k) : () => null;
      const id = getAttr("id") || cur.id || null;
      if (id && /^[a-zA-Z][\w-]{0,32}$/.test(id)) { parts.unshift(tag + "#" + id); break; }
      const role = getAttr("data-hv-card") || getAttr("data-caret-id") || getAttr("aria-label");
      const clean = role && parts.length === 0 ? String(role).replace(/[^a-zA-Z0-9 _-]/g, "").trim().slice(0, 24) : "";
      parts.unshift(clean ? tag + "[" + clean + "]" : tag);
      cur = cur.parentElement || cur.parentNode || null;
    }
    return parts.length > 0 ? parts.join(" > ") : "body";
  }

  function captureAnchor(target, clientX, clientY, win) {
    const w = win || global;
    const vw = Math.max(1, Number(w && w.innerWidth) || 1);
    const vh = Math.max(1, Number(w && w.innerHeight) || 1);
    const xPct = Math.max(0, Math.min(100, (Number(clientX || 0) / vw) * 100));
    const yPct = Math.max(0, Math.min(100, (Number(clientY || 0) / vh) * 100));
    const route = (w && w.location && w.location.pathname) || "/";
    return { route, selector: buildCleanSelector(target), xPct, yPct, rawSnippet: (target && target.textContent) || "" };
  }

  function scrubTextFailClosed(raw, maxLen = 140) {
    const input = String(raw == null ? "" : raw);
    for (const re of HARD_BLOCK_PATTERNS) {
      re.lastIndex = 0;
      if (re.test(input)) return { text: "[snippet withheld — sensitive pattern detected]", redactedCount: 1, blocked: true };
    }
    let redactedCount = 0;
    let cleaned = input;
    for (const re of INLINE_SCRUB_PATTERNS) {
      re.lastIndex = 0;
      cleaned = cleaned.replace(re, () => { redactedCount += 1; return "[redacted]"; });
    }
    const normalized = cleaned.replace(/\s+/g, " ").trim();
    const clipped = normalized.length > maxLen ? normalized.slice(0, maxLen - 1) + "…" : normalized;
    return { text: clipped, redactedCount, blocked: false };
  }

  function buildCleanFeedbackNote(anchor, userNote = "", contactEmail = CONTACT_EMAIL) {
    const safeRoute = scrubTextFailClosed((anchor && anchor.route) || "/", 80).text || "/";
    const safeSelector = scrubTextFailClosed((anchor && anchor.selector) || "body", 80).text || "body";
    const xPct = Number(anchor && anchor.xPct) || 0, yPct = Number(anchor && anchor.yPct) || 0;
    const snippet = scrubTextFailClosed((anchor && anchor.rawSnippet) || "", 120);
    const note = scrubTextFailClosed(userNote || "", 400);
    const markdown = [
      "### Page Feedback (" + safeRoute + ")",
      "- **Anchor:** `" + safeSelector + "` at (" + xPct.toFixed(1) + "%, " + yPct.toFixed(1) + "%)",
      snippet.text ? "- **Context:** " + snippet.text : "- **Context:** (visual area)",
      note.text ? "- **Note:** " + note.text : "- **Note:** (add your note here)",
      "- **Privacy:** Local-Only · Zero Tracking",
    ].join("\n");
    const mailtoHref = "mailto:" + contactEmail + "?subject=" + encodeURIComponent("Site feedback on " + safeRoute) + "&body=" + encodeURIComponent(markdown);
    return { markdown, mailtoHref, previewChip: safeRoute + " · " + safeSelector + " (" + xPct.toFixed(0) + "%, " + yPct.toFixed(0) + "%)", snippet };
  }

  const api = { CONTACT_EMAIL, shouldInterceptContextMenu, isEditableTarget, buildCleanSelector, captureAnchor, scrubTextFailClosed, buildCleanFeedbackNote };
  global.HindsightContextFeedbackRedact = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
