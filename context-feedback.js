/* Zero-email right-click & keyboard/touch context feedback controller (zero HTML sinks). */
(function (global) {
  "use strict";
  const findTrigger = (el) => el?.closest?.('[data-fb="open-trigger"]') || (el?.getAttribute?.("data-fb") === "open-trigger" ? el : null);
  const stepCtrl = (event, f) => {
    const pol = global.HindsightKobanPolicies?.feedbackCtrl;
    const r = pol?.tryStep(pol.INITIAL_STATE, event, { ...pol.defaultContext(), ...f });
    return r && r.ok ? r.next : null;
  };
  function initContextFeedback(opts = {}) {
    const redact = opts.redactApi || global.HindsightContextFeedbackRedact, submitApi = opts.submitApi || global.HindsightContextFeedbackSubmit;
    const domApi = opts.domApi || global.HindsightContextFeedbackDom, doc = opts.doc || global.document, win = opts.win || global;
    if (!redact || !submitApi || !domApi || !doc || !doc.body || !win || doc.getElementById?.("atc-context-feedback")) return null;
    const ui = domApi.buildPopoverDom(doc, submitApi, "000");
    if (doc.body.append) doc.body.append(ui.root); else doc.body.appendChild?.(ui.root);

    let currentAnchor = null, copyTimer = 0, lastFocus = null, sending = false, inFlightAbort = null;
    const setStatus = (msg, state = "") => { ui.statusEl.textContent = msg; ui.statusEl.hidden = !msg; if (state) ui.statusEl.dataset.state = state; else delete ui.statusEl.dataset.state; ui.liveEl.textContent = msg; };
    const setReplyOpen = (open) => { ui.replyPanel.hidden = !open; ui.replyToggle.setAttribute("aria-expanded", open ? "true" : "false"); if (!open) ui.replyInput.value = ""; };
    const resetTransient = () => { inFlightAbort?.abort?.(); inFlightAbort = null; sending = false; ui.sendBtn.disabled = false; ui.sendBtn.textContent = "Send Feedback"; ui.copyBtn.textContent = "Copy Clean Note"; ui.hpInput.value = ""; setReplyOpen(false); setStatus(""); };
    const syncNote = () => {
      if (!currentAnchor) return;
      const built = redact.buildCleanFeedbackNote(currentAnchor, ui.noteInput.value, !ui.replyPanel.hidden ? ui.replyInput.value : "");
      ui.chipEl.textContent = built.previewChip; ui.snippetEl.textContent = built.snippet.text || "Visual area selected (no text snippet)";
      ui.copyBtn.dataset.payload = built.markdown; ui.copyBtn.dataset.blocked = String(built.snippet.blocked || built.note.blocked || built.reply.blocked);
    };
    const close = (restoreFocus = true) => { ui.popover.hidden = true; ui.pin.hidden = true; currentAnchor = null; resetTransient(); if (restoreFocus && lastFocus && lastFocus !== doc.body) lastFocus.focus?.({ preventScroll: true }); lastFocus = null; };
    const openAt = (anchor, clientX, clientY, opener, showPin = true) => {
      lastFocus = opener || doc.activeElement || null; currentAnchor = anchor; ui.noteInput.value = ""; resetTransient(); syncNote();
      if (ui.pin.style) { ui.pin.style.left = clientX + "px"; ui.pin.style.top = clientY + "px"; }
      ui.pin.hidden = !showPin; ui.popover.hidden = false;
      const vw = Number(win.innerWidth) || 360, vh = Number(win.innerHeight) || 480;
      if (ui.popover.style) {
        ui.popover.style.left = Math.min(Math.max(12, clientX + 12), Math.max(12, vw - (ui.popover.offsetWidth || 310) - 12)) + "px";
        ui.popover.style.top = Math.min(Math.max(12, clientY + 12), Math.max(12, vh - (ui.popover.offsetHeight || 280) - 12)) + "px";
      }
      ui.noteInput.focus?.({ preventScroll: true });
    };
    const copyClean = (msg, state) => {
      syncNote();
      if (ui.copyBtn.dataset.blocked === "true") { setStatus("Sensitive token pattern detected — edit or remove it before copying or sending.", "error"); return false; }
      win.navigator?.clipboard?.writeText?.(ui.copyBtn.dataset.payload || "")?.catch?.(() => {});
      setStatus(msg, state); return true;
    };
    const onContextMenu = (ev) => {
      if (ui.popover.contains?.(ev.target) || !redact.shouldInterceptContextMenu({ shiftKey: Boolean(ev.shiftKey), isEditable: redact.isEditableTarget(ev.target) })) return;
      ev.preventDefault?.(); openAt(redact.captureAnchor(ev.target, ev.clientX, ev.clientY, win), ev.clientX, ev.clientY, ev.target, true);
    };
    const onDocClick = (ev) => {
      const trig = findTrigger(ev.target); if (!trig) return;
      const rect = typeof trig.getBoundingClientRect === "function" ? trig.getBoundingClientRect() : null;
      const cx = rect ? Math.round(rect.left + rect.width / 2) : Math.round((Number(win.innerWidth) || 360) / 2);
      const cy = rect ? Math.round(rect.top + rect.height / 2) : Math.round((Number(win.innerHeight) || 480) / 2);
      openAt(redact.captureAnchor(trig, cx, cy, win), cx, cy, trig, false);
    };
    const onPointerDown = (ev) => { if (!ui.popover.hidden && !ui.popover.contains?.(ev.target) && !findTrigger(ev.target)) close(false); };
    const onKeyDown = (ev) => { if (ev.key === "Escape" && !ui.popover.hidden) { ev.preventDefault?.(); close(true); } };
    const onCopy = () => {
      if (!copyClean("Clean feedback note copied to clipboard.", "ok")) return;
      ui.copyBtn.textContent = "Copied!"; win.clearTimeout?.(copyTimer);
      copyTimer = win.setTimeout?.(() => { ui.copyBtn.textContent = "Copy Clean Note"; }, 1600) || 0;
    };
    const onSend = async () => {
      const ready = stepCtrl("send_ready", { sending, has_anchor: Boolean(currentAnchor) });
      if (ready ? ready !== "proceed" : (sending || !currentAnchor)) return;
      const prep = submitApi.buildSubmissionPayload(redact, {
        site: "000", anchor: currentAnchor, chipText: ui.chipEl.textContent || "", rawNote: ui.noteInput.value,
        replyTo: ui.replyInput.value, replyOpen: !ui.replyPanel.hidden, hpField: ui.hpInput.value,
      });
      const relayOn = opts.relayEnabled ?? (ui.root.getAttribute("data-relay-enabled") === "true" || ui.root.dataset.relayEnabled === "true");
      const prepOk = Boolean(prep.ok && prep.body), emptyNote = prep.reason === "empty_note";
      const route = stepCtrl("send_route", { prep_ok: prepOk, empty_note: emptyNote, relay_on: Boolean(relayOn) })
        || (!prepOk ? (emptyNote ? "focus_empty_note" : "error_prep") : (!relayOn ? "fallback_copy" : "dispatch"));
      if (route === "focus_empty_note" || route === "error_prep") { setStatus(prep.message || "Could not send note.", "error"); if (route === "focus_empty_note") ui.noteInput.focus?.({ preventScroll: true }); return; }
      if (route === "fallback_copy") { copyClean("Direct send isn't active yet — clean note copied to your clipboard instead.", "info"); return; }
      sending = true; ui.sendBtn.disabled = true; ui.sendBtn.textContent = "Sending..."; setStatus("Sending feedback...", "info");
      const AbortCtor = opts.AbortController || global.AbortController;
      inFlightAbort = typeof AbortCtor === "function" ? new AbortCtor() : null;
      const out = await submitApi.submitFeedback(prep.body, { win, fetchImpl: opts.fetchImpl, timeoutMs: opts.timeoutMs, endpoint: opts.endpoint, signal: inFlightAbort?.signal, AbortController: AbortCtor });
      sending = false; inFlightAbort = null; ui.sendBtn.disabled = false; ui.sendBtn.textContent = "Send Feedback";
      if (out.ok) { ui.noteInput.value = ""; ui.hpInput.value = ""; setReplyOpen(false); syncNote(); setStatus(out.message, "ok"); }
      else setStatus(out.message, "error");
    };
    ui.replyToggle.addEventListener("click", () => { const next = Boolean(ui.replyPanel.hidden); setReplyOpen(next); if (next) ui.replyInput.focus?.({ preventScroll: true }); syncNote(); });
    ui.noteInput.addEventListener("input", syncNote); ui.replyInput.addEventListener("input", syncNote);
    ui.copyBtn.addEventListener("click", onCopy); ui.sendBtn.addEventListener("click", onSend); ui.closeBtn.addEventListener("click", () => close(true));
    doc.addEventListener("contextmenu", onContextMenu); doc.addEventListener("click", onDocClick); doc.addEventListener("pointerdown", onPointerDown); win.addEventListener?.("keydown", onKeyDown);
    return { ...ui, openAt, close, destroy() {
      doc.removeEventListener?.("contextmenu", onContextMenu); doc.removeEventListener?.("click", onDocClick); doc.removeEventListener?.("pointerdown", onPointerDown);
      win.removeEventListener?.("keydown", onKeyDown); win.clearTimeout?.(copyTimer); resetTransient(); ui.root.remove?.();
    } };
  }
  const buildPopoverDom = (doc, submitMod, siteId) => global.HindsightContextFeedbackDom?.buildPopoverDom(doc, submitMod || global.HindsightContextFeedbackSubmit, siteId);
  const api = { buildPopoverDom, initContextFeedback };
  global.HindsightContextFeedback = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (global.document && !global.__HINDSIGHT_FEEDBACK_NO_AUTO__) initContextFeedback();
})(typeof window !== "undefined" ? window : globalThis);
