/* Local-only feedback anchor, context-menu gate, and fail-closed PII/secret redactor. */
(function (global) {
  "use strict";
  const PEM_GUARD = new RegExp("-{5}BEGIN [A-Z0-9 ]*PRIVATE" + " " + "KEY-{5}", "i");
  const HOST_PATH_RE = new RegExp("(?:" + ["Users", "home", "var", "etc", "private"].map(s => "\\/" + s + "\\/").join("|") + ")[^\\s\"'<>]+", "g");
  const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
  const FORBIDDEN_CHAR_RE = /[\x00-\x08\x0B-\x1F\x7F\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
  const HARD_BLOCK_PATTERNS = [PEM_GUARD, /\bBearer\s+[A-Za-z0-9._~+/=-]{12,}\b/gi, /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/g, /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, /\b(?:sk|pk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g, /\bAIza[0-9A-Za-z_-]{20,}\b/g];
  const NON_EMAIL_SCRUB_PATTERNS = [/file:\/\/[^\s"'<>]+/gi, HOST_PATH_RE, /[A-Za-z]:\\[^\s"'<>]+/g, /https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|(?:\d{1,3}\.){3}\d{1,3})(?::\d+)?[^\s"'<>]*/gi, /\b(?:\d{1,3}\.){3}\d{1,3}\b/g];
  const stepRedact = (event, fields) => {
    const pol = global.HindsightKobanPolicies?.feedbackRedact;
    const r = pol?.tryStep(pol.INITIAL_STATE, event, { ...pol.defaultContext(), ...fields });
    return r && r.ok ? r.next : null;
  };
  const shouldInterceptContextMenu = (input) => {
    const has_input = Boolean(input), shift_key = Boolean(input && input.shiftKey), is_editable = Boolean(input && input.isEditable);
    const k = stepRedact("intercept", { has_input, shift_key, is_editable });
    return k ? k === "intercept" : (has_input && !shift_key && !is_editable);
  };
  const stripForbiddenChars = (raw) => String(raw == null ? "" : raw).replace(/\r\n?/g, "\n").replace(FORBIDDEN_CHAR_RE, "");
  function isEditableTarget(target) {
    if (!target || typeof target !== "object") return false;
    if (typeof target.closest === "function" && target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')) return true;
    const tag = String(target.tagName || "").toUpperCase();
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable === true;
  }
  function buildCleanSelector(target) {
    if (!target || typeof target !== "object") return "body";
    const parts = [];
    for (let cur = target; cur && parts.length < 3; cur = cur.parentElement || cur.parentNode || null) {
      const tag = String(cur.tagName || "").toLowerCase();
      if (!tag || tag === "html" || tag === "body") break;
      const getAttr = typeof cur.getAttribute === "function" ? (k) => cur.getAttribute(k) : () => null;
      const id = getAttr("id") || cur.id || null;
      if (id && /^[a-zA-Z][\w-]{0,32}$/.test(id)) { parts.unshift(tag + "#" + id); break; }
      const role = getAttr("data-hv-card") || getAttr("data-caret-id") || getAttr("aria-label");
      const clean = role && parts.length === 0 ? String(role).replace(/[^a-zA-Z0-9 _-]/g, "").trim().slice(0, 24) : "";
      parts.unshift(clean ? tag + "[" + clean + "]" : tag);
    }
    return parts.length > 0 ? parts.join(" > ") : "body";
  }
  function extractCleanSnippet(target) {
    if (!target || typeof target !== "object") return "";
    const tag = String(target.tagName || "").toUpperCase();
    if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT") return "";
    if (target.nodeType === 3) return target.nodeValue ?? target.textContent ?? "";
    if (typeof target.cloneNode === "function") {
      const clone = target.cloneNode(true);
      for (const bad of clone?.querySelectorAll?.("script, style, noscript") ?? []) bad.remove ? bad.remove() : bad.parentNode?.removeChild?.(bad);
      return clone?.textContent ?? "";
    }
    const kids = target.childNodes?.length ? target.childNodes : target.children;
    if (kids?.length) {
      let out = "";
      for (let i = 0; i < kids.length; i += 1) {
        const part = extractCleanSnippet(kids[i]);
        if (part) out += (out && !/\s$/.test(out) && !/^\s/.test(part) ? " " : "") + part;
      }
      return out;
    }
    return target.textContent ?? "";
  }
  function captureAnchor(target, clientX, clientY, win) {
    const w = win || global, vw = Math.max(1, Number(w && w.innerWidth) || 1), vh = Math.max(1, Number(w && w.innerHeight) || 1);
    const xPct = Math.max(0, Math.min(100, (Number(clientX || 0) / vw) * 100)), yPct = Math.max(0, Math.min(100, (Number(clientY || 0) / vh) * 100));
    return { route: (w && w.location && w.location.pathname) || "/", selector: buildCleanSelector(target), xPct, yPct, rawSnippet: extractCleanSnippet(target) };
  }
  function normalizeRoute(raw) {
    const base = stripForbiddenChars(raw).replace(/^https?:\/\/[^/?#]+/i, "").split(/[?#]/, 1)[0] || "";
    let cleaned = base.replace(/[^a-zA-Z0-9/_.-]/g, "");
    while (cleaned.includes("..")) cleaned = cleaned.replace(/\.\.+/g, "");
    cleaned = cleaned.replace(/\/{2,}/g, "/");
    cleaned = (cleaned.startsWith("/") ? cleaned : "/" + cleaned).slice(0, 120);
    return /^\/[a-zA-Z0-9/_.-]{0,119}$/.test(cleaned) ? cleaned : "/";
  }
  function scrubWith(raw, maxLen, redactEmail, ellipsis, blockedText) {
    const rawStr = String(raw == null ? "" : raw), input = stripForbiddenChars(rawStr);
    for (const re of HARD_BLOCK_PATTERNS) {
      re.lastIndex = 0;
      if (re.test(rawStr) || (re.lastIndex = 0, re.test(input))) {
        const g = stepRedact("scrub_gate", { hard_blocked: true, has_redaction: false, truncated: false });
        if (!g || g === "blocked") return { text: blockedText, redactedCount: 1, blocked: true };
      }
    }
    const patterns = redactEmail ? [EMAIL_RE, ...NON_EMAIL_SCRUB_PATTERNS] : NON_EMAIL_SCRUB_PATTERNS;
    let redactedCount = 0, cleaned = input;
    for (const re of patterns) { re.lastIndex = 0; cleaned = cleaned.replace(re, () => (++redactedCount, "[redacted]")); }
    const normalized = cleaned.replace(/\s+/g, " ").trim(), cps = [...normalized], truncated = cps.length > maxLen;
    const g = stepRedact("scrub_gate", { hard_blocked: false, has_redaction: redactedCount > 0, truncated });
    const cut = g ? (g === "redacted_truncated" || g === "clean_truncated") : truncated;
    return { text: cut ? (ellipsis && maxLen > 1 ? cps.slice(0, maxLen - 1).join("") + "…" : cps.slice(0, maxLen).join("")) : normalized, redactedCount, blocked: g === "blocked" };
  }
  const scrubTextFailClosed = (raw, maxLen = 140, ellipsis = true) => scrubWith(raw, maxLen, true, ellipsis, "[snippet withheld — sensitive pattern detected]");
  const scrubReplyToFailClosed = (raw, maxLen = 120) => scrubWith(raw, maxLen, false, false, "[reply withheld — sensitive pattern detected]");
  function buildCleanFeedbackNote(anchor, userNote = "", replyTo = "") {
    const safeRoute = normalizeRoute(anchor?.route || "/"), safeSelector = scrubTextFailClosed(anchor?.selector || "body", 80).text || "body";
    const xPct = Number(anchor?.xPct) || 0, yPct = Number(anchor?.yPct) || 0;
    const snippet = scrubTextFailClosed(anchor?.rawSnippet || "", 120), note = scrubTextFailClosed(userNote || "", 400), reply = scrubReplyToFailClosed(replyTo || "", 120);
    const markdown = [
      "### Page Feedback (" + safeRoute + ")", "- **Anchor:** `" + safeSelector + "` at (" + xPct.toFixed(1) + "%, " + yPct.toFixed(1) + "%)",
      snippet.text ? "- **Context:** " + snippet.text : "- **Context:** (visual area)", note.text ? "- **Note:** " + note.text : "- **Note:** (add your note here)",
      ...(reply.text && !reply.blocked ? ["- **Reply-To:** " + reply.text] : []), "- **Privacy:** Local-Only · Zero Tracking",
    ].join("\n");
    return { markdown, previewChip: safeRoute + " · " + safeSelector + " (" + xPct.toFixed(0) + "%, " + yPct.toFixed(0) + "%)", snippet, note, reply };
  }
  const api = { shouldInterceptContextMenu, isEditableTarget, buildCleanSelector, extractCleanSnippet, captureAnchor, stripForbiddenChars, normalizeRoute, scrubTextFailClosed, scrubReplyToFailClosed, buildCleanFeedbackNote };
  global.HindsightContextFeedbackRedact = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
