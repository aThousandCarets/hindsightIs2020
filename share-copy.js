/* Wordle-style ShareCopyButton controller with calm visual confirmation & selectable fallback. */
(function (global) {
  "use strict";

  const DEFAULT_LABELS = { idle: "Copy Share Card", copied: "✓ Copied!", fallback: "Select & Copy Below" };
  const DEFAULT_MESSAGES = {
    copied: "Spoiler-free summary copied to clipboard.",
    fallback: "Clipboard unavailable — copy the spoiler-free summary below.",
  };
  const stepCopy = (state, event, isCurrent = true) => {
    const fsm = global.HindsightKobanPolicies?.shareCopy;
    if (fsm) {
      const r = fsm.tryStep(state, event, { ...fsm.defaultContext(), is_current: Boolean(isCurrent) });
      if (r && r.ok) return r.next;
    }
    if (event === "reset") return "idle";
    if (!isCurrent) return state;
    return event === "timeout" ? (state === "copied" ? "idle" : state) : (event === "trigger_ok" ? "copied" : "fallback");
  };

  function createShareCopyButton(opts = {}) {
    const {
      button = null,
      statusEl = null,
      fallbackBox = null,
      fallbackText = null,
      getText = () => "",
      copyFn = (text, nav, doc) => (global.HindsightShare ? global.HindsightShare.copyShareText(text, nav, doc) : Promise.resolve(false)),
      win = global,
      doc = global.document,
      resetMs = 2400,
    } = opts;
    const labels = { ...DEFAULT_LABELS, ...(opts.labels || {}) };
    const messages = { ...DEFAULT_MESSAGES, ...(opts.messages || {}) };

    let copyState = global.HindsightKobanPolicies?.shareCopy?.INITIAL_STATE || "idle";
    let timerId = null, opSeq = 0;

    const clearTimer = () => {
      if (timerId !== null && typeof win.clearTimeout === "function") win.clearTimeout(timerId);
      timerId = null;
    };
    const setButtonState = nextState => {
      copyState = nextState;
      if (!button) return;
      if (button.dataset) button.dataset.copyState = nextState;
      button.setAttribute?.("data-copy-state", nextState);
      button.textContent = labels[nextState] || labels.idle;
    };
    const hideFallback = () => { if (fallbackBox) fallbackBox.hidden = true; if (fallbackText) fallbackText.value = ""; };
    const reset = () => {
      opSeq += 1;
      clearTimer();
      setButtonState(stepCopy(copyState, "reset", true));
      hideFallback();
      if (statusEl) statusEl.textContent = "";
    };
    const showFallback = (text, nextState) => {
      setButtonState(nextState);
      if (statusEl) statusEl.textContent = messages.fallback;
      if (fallbackBox) fallbackBox.hidden = false;
      if (fallbackText) {
        const rows = Math.min(10, Math.max(5, String(text ?? "").split("\n").length));
        try { fallbackText.rows = rows; } catch { /* ignore read-only rows */ }
        fallbackText.value = text;
        fallbackText.focus?.();
        fallbackText.select?.();
      }
    };

    async function trigger() {
      const seq = ++opSeq;
      clearTimer();
      const text = String(getText() || "");
      let ok = false;
      try { ok = Boolean(await copyFn(text, win && win.navigator, doc)); } catch { ok = false; }
      const isCurrent = seq === opSeq;
      const nextState = stepCopy(copyState, ok ? "trigger_ok" : "trigger_fail", isCurrent);
      if (!isCurrent) return { ok: false, state: nextState, text, stale: true };
      if (ok) {
        hideFallback();
        setButtonState(nextState);
        if (statusEl) statusEl.textContent = messages.copied;
        if (resetMs > 0 && typeof win.setTimeout === "function") {
          timerId = win.setTimeout(() => { timerId = null; setButtonState(stepCopy(copyState, "timeout", seq === opSeq)); }, resetMs);
        }
        return { ok: true, state: nextState, text };
      }
      showFallback(text, nextState);
      return { ok: false, state: nextState, text };
    }

    setButtonState("idle");
    if (button && typeof button.addEventListener === "function") {
      button.addEventListener("click", () => { void trigger(); });
    }

    return { trigger, reset, getCopyState: () => copyState };
  }

  const api = { DEFAULT_LABELS, DEFAULT_MESSAGES, createShareCopyButton };
  global.HindsightShareCopy = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
