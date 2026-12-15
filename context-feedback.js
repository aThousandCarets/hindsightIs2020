/* Local-only right-click & keyboard/touch context feedback popover (zero HTML sinks). */
(function (global) {
  "use strict";

  function mk(doc, tag, cls, attrs, text) {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (attrs) for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text !== undefined) el.textContent = text;
    return el;
  }

  function buildPopoverDom(doc, email) {
    const root = mk(doc, "div", "", { id: "atc-context-feedback", "data-fb": "root" });
    const pin = mk(doc, "div", "atc-fb-pin", { "data-fb": "pin", "aria-hidden": "true" });
    const popover = mk(doc, "div", "atc-fb-popover", { "data-fb": "popover", role: "dialog", "aria-label": "Share page feedback" });
    pin.hidden = true; popover.hidden = true;
    const head = mk(doc, "div", "atc-fb-head"), titleWrap = mk(doc, "div", "atc-fb-title-wrap"), metaWrap = mk(doc, "div", "atc-fb-meta");
    const closeBtn = mk(doc, "button", "atc-fb-close", { type: "button", "data-fb": "close", "aria-label": "Close feedback popover" }, "×");
    titleWrap.append(mk(doc, "span", "atc-fb-dot", { "aria-hidden": "true" }), mk(doc, "span", "atc-fb-title", null, "Quick Feedback"));
    metaWrap.append(mk(doc, "span", "atc-fb-badge", null, "Local-Only · Zero Tracking"), closeBtn);
    head.append(titleWrap, metaWrap);
    const ctx = mk(doc, "div", "atc-fb-context"), chipEl = mk(doc, "p", "atc-fb-chip", { "data-fb": "chip" }), snippetEl = mk(doc, "p", "atc-fb-snippet", { "data-fb": "snippet" });
    ctx.append(chipEl, snippetEl);
    const label = mk(doc, "label", "atc-fb-label");
    const noteInput = mk(doc, "textarea", "atc-fb-textarea", { "data-fb": "note", "data-no-persist": "", rows: "2", placeholder: "What caught your eye here? (optional)" });
    label.append(mk(doc, "span", "atc-fb-sr", null, "Optional feedback note"), noteInput);
    const actions = mk(doc, "div", "atc-fb-actions");
    const copyBtn = mk(doc, "button", "atc-fb-btn atc-fb-btn--primary", { type: "button", "data-fb": "copy" }, "Copy Clean Note");
    const emailLink = mk(doc, "a", "atc-fb-btn atc-fb-btn--secondary", { "data-fb": "email", href: "mailto:" + email }, "Email Feedback");
    actions.append(copyBtn, emailLink);
    popover.append(head, ctx, label, actions, mk(doc, "p", "atc-fb-hint", null, "Shift+Right-Click for browser menu"));
    root.append(pin, popover);
    return { root, pin, popover, chipEl, snippetEl, noteInput, copyBtn, emailLink, closeBtn };
  }

  const findTrigger = (el) => el?.closest?.('[data-fb="open-trigger"]') || (el?.getAttribute?.("data-fb") === "open-trigger" ? el : null);

  function initContextFeedback(opts = {}) {
    const redact = opts.redactApi || global.HindsightContextFeedbackRedact, doc = opts.doc || global.document, win = opts.win || global;
    if (!redact || !doc || !doc.body || !win || doc.getElementById?.("atc-context-feedback")) return null;
    const ui = buildPopoverDom(doc, redact.CONTACT_EMAIL);
    if (doc.body.append) doc.body.append(ui.root); else doc.body.appendChild?.(ui.root);

    let currentAnchor = null, copyTimer = 0, lastFocus = null;
    const syncNote = () => {
      if (!currentAnchor) return;
      const built = redact.buildCleanFeedbackNote(currentAnchor, ui.noteInput.value);
      ui.chipEl.textContent = built.previewChip;
      ui.snippetEl.textContent = built.snippet.text || "Visual area selected (no text snippet)";
      ui.emailLink.href = built.mailtoHref;
      ui.emailLink.setAttribute("href", built.mailtoHref);
      ui.copyBtn.dataset.payload = built.markdown;
    };
    const close = (restoreFocus = true) => {
      ui.popover.hidden = true; ui.pin.hidden = true; currentAnchor = null;
      if (restoreFocus && lastFocus && lastFocus !== doc.body) lastFocus.focus?.({ preventScroll: true });
      lastFocus = null;
    };
    const openAt = (anchor, clientX, clientY, opener) => {
      lastFocus = opener || doc.activeElement || null; currentAnchor = anchor;
      ui.noteInput.value = ""; ui.copyBtn.textContent = "Copy Clean Note"; syncNote();
      if (ui.pin.style) { ui.pin.style.left = clientX + "px"; ui.pin.style.top = clientY + "px"; }
      ui.pin.hidden = false; ui.popover.hidden = false;
      const vw = Number(win.innerWidth) || 360, vh = Number(win.innerHeight) || 480;
      const left = Math.min(Math.max(12, clientX + 12), Math.max(12, vw - (ui.popover.offsetWidth || 310) - 12));
      const top = Math.min(Math.max(12, clientY + 12), Math.max(12, vh - (ui.popover.offsetHeight || 240) - 12));
      if (ui.popover.style) { ui.popover.style.left = left + "px"; ui.popover.style.top = top + "px"; }
      ui.noteInput.focus?.({ preventScroll: true });
    };

    const onContextMenu = (ev) => {
      if (ui.popover.contains?.(ev.target)) return;
      if (!redact.shouldInterceptContextMenu({ shiftKey: Boolean(ev.shiftKey), isEditable: redact.isEditableTarget(ev.target) })) return;
      ev.preventDefault?.();
      openAt(redact.captureAnchor(ev.target, ev.clientX, ev.clientY, win), ev.clientX, ev.clientY, ev.target);
    };
    const onDocClick = (ev) => {
      const trig = findTrigger(ev.target);
      if (!trig) return;
      const rect = typeof trig.getBoundingClientRect === "function" ? trig.getBoundingClientRect() : null;
      const cx = rect ? Math.round(rect.left + rect.width / 2) : Math.round((Number(win.innerWidth) || 360) / 2);
      const cy = rect ? Math.round(rect.top + rect.height / 2) : Math.round((Number(win.innerHeight) || 480) / 2);
      openAt(redact.captureAnchor(trig, cx, cy, win), cx, cy, trig);
    };
    const onPointerDown = (ev) => { if (!ui.popover.hidden && !ui.popover.contains?.(ev.target) && !findTrigger(ev.target)) close(false); };
    const onKeyDown = (ev) => { if (ev.key === "Escape" && !ui.popover.hidden) { ev.preventDefault?.(); close(true); } };
    const onCopy = () => {
      win.navigator?.clipboard?.writeText?.(ui.copyBtn.dataset.payload || "")?.catch?.(() => {});
      ui.copyBtn.textContent = "Copied!"; win.clearTimeout?.(copyTimer);
      copyTimer = win.setTimeout?.(() => { ui.copyBtn.textContent = "Copy Clean Note"; }, 1600) || 0;
    };
    ui.noteInput.addEventListener("input", syncNote); ui.copyBtn.addEventListener("click", onCopy);
    ui.closeBtn.addEventListener("click", () => close(true));
    doc.addEventListener("contextmenu", onContextMenu); doc.addEventListener("click", onDocClick);
    doc.addEventListener("pointerdown", onPointerDown); win.addEventListener?.("keydown", onKeyDown);
    return { ...ui, openAt, close, destroy() {
      doc.removeEventListener?.("contextmenu", onContextMenu); doc.removeEventListener?.("click", onDocClick);
      doc.removeEventListener?.("pointerdown", onPointerDown); win.removeEventListener?.("keydown", onKeyDown);
      win.clearTimeout?.(copyTimer); ui.root.remove?.();
    } };
  }

  const api = { buildPopoverDom, initContextFeedback };
  global.HindsightContextFeedback = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (global.document && !global.__HINDSIGHT_FEEDBACK_NO_AUTO__) initContextFeedback();
})(typeof window !== "undefined" ? window : globalThis);
