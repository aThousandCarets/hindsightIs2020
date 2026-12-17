/* Zero-email ContextFeedback flat payload builder and LIV-07 relay helper. */
(function (global) {
  "use strict";

  const FEEDBACK_ENDPOINT = "https://feedback.athousandcarets.com/v1/submit";
  const PUBLIC_FEEDBACK_RELAY_ENABLED = false;
  const FEEDBACK_TIMEOUT_MS = 6000;
  const MAX_PAYLOAD_BYTES = 2048;
  const PRIVACY_NOTICE =
    "No email required · No tracking cookies · Private 30-day retention · Please don't include sensitive personal info.";

  function utf8ByteLength(text) {
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(text).length;
    let bytes = 0;
    for (let i = 0; i < text.length; i += 1) {
      const code = text.charCodeAt(i);
      if (code < 0x80) bytes += 1;
      else if (code < 0x800) bytes += 2;
      else if (code >= 0xd800 && code <= 0xdbff) { bytes += 4; i += 1; }
      else bytes += 3;
    }
    return bytes;
  }

  function buildSubmissionPayload(redact, input) {
    const anchor = input.anchor || { route: "/", selector: "body", xPct: 0, yPct: 0, rawSnippet: "" };
    const route = redact.normalizeRoute(anchor.route || "/");
    const chipSrc = input.chipText || (route + " · " + (anchor.selector || "body") + " (" + Number(anchor.xPct || 0).toFixed(0) + "%, " + Number(anchor.yPct || 0).toFixed(0) + "%)");
    const chip = redact.scrubTextFailClosed(chipSrc, 64, false);
    const snippet = redact.scrubTextFailClosed(anchor.rawSnippet || "", 280, false);
    const note = redact.scrubTextFailClosed(redact.stripForbiddenChars(input.rawNote || ""), 1000, false);
    const reply = redact.scrubReplyToFailClosed(input.replyOpen ? (input.replyTo || "") : "", 120);
    if (chip.blocked || snippet.blocked || note.blocked || reply.blocked) {
      return { ok: false, reason: "blocked", message: "Sensitive token pattern detected — edit or remove it before copying or sending." };
    }
    if (note.text.trim().length < 1) {
      return { ok: false, reason: "empty_note", message: "Please add a brief note before sending, or use Copy Clean Note." };
    }
    const payload = {
      site: input.site || "000", route, context_chip: chip.text, snippet: snippet.text,
      note: note.text, reply_to: reply.text, hp_field: redact.stripForbiddenChars(input.hpField || ""),
    };
    const body = JSON.stringify(payload);
    if (utf8ByteLength(body) > MAX_PAYLOAD_BYTES) {
      return { ok: false, reason: "too_large", message: "Your note exceeds the 2KB direct-send limit — please shorten it or click Copy Clean Note." };
    }
    return { ok: true, payload, body };
  }

  async function submitFeedback(body, opts = {}) {
    const win = opts.win || global;
    const fetchFn = opts.fetchImpl || (typeof win.fetch === "function" ? win.fetch.bind(win) : null);
    if (!fetchFn) return { ok: false, kind: "unavailable", message: "Feedback relay unavailable right now — your draft is safe. Retry or click Copy Clean Note." };
    const AbortCtor = opts.AbortController || global.AbortController;
    const ctrl = typeof AbortCtor === "function" ? new AbortCtor() : null;
    if (ctrl && opts.signal) opts.signal.addEventListener("abort", () => ctrl.abort(), { once: true });
    const setT = win.setTimeout || global.setTimeout, clearT = win.clearTimeout || global.clearTimeout;
    const timer = ctrl && typeof setT === "function" ? setT(() => ctrl.abort(), opts.timeoutMs || FEEDBACK_TIMEOUT_MS) : 0;
    try {
      const res = await fetchFn(opts.endpoint || FEEDBACK_ENDPOINT, {
        method: "POST", headers: { "Content-Type": "application/json" }, body, ...(ctrl ? { signal: ctrl.signal } : {}),
      });
      if (res.status === 202 || res.ok) return { ok: true, kind: "sent", message: "Feedback sent — thank you!" };
      if (res.status === 429) return { ok: false, kind: "rate_limited", message: "Too many quick sends — please wait a moment or click Copy Clean Note." };
      if (res.status === 413) return { ok: false, kind: "too_large", message: "Feedback exceeds the size limit — shorten your note or click Copy Clean Note." };
      if (res.status === 400 || res.status === 415) return { ok: false, kind: "bad_request", message: "Could not verify message format — please edit your note or click Copy Clean Note." };
      return { ok: false, kind: "unavailable", message: "Feedback relay unavailable right now — your draft is safe. Retry or click Copy Clean Note." };
    } catch (err) {
      const isAbort = Boolean(err && typeof err === "object" && err.name === "AbortError");
      return isAbort
        ? { ok: false, kind: "timeout", message: "Sending timed out — your draft is safe. Retry or click Copy Clean Note." }
        : { ok: false, kind: "unavailable", message: "Feedback relay unavailable right now — your draft is safe. Retry or click Copy Clean Note." };
    } finally {
      if (timer && typeof clearT === "function") clearT(timer);
    }
  }

  const api = { FEEDBACK_ENDPOINT, PUBLIC_FEEDBACK_RELAY_ENABLED, FEEDBACK_TIMEOUT_MS, MAX_PAYLOAD_BYTES, PRIVACY_NOTICE, utf8ByteLength, buildSubmissionPayload, submitFeedback };
  global.HindsightContextFeedbackSubmit = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
