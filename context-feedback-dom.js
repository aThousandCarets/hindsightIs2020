/* Zero-email ContextFeedback popover DOM tree builder (zero HTML sinks). */
(function (global) {
  "use strict";

  const stepDom = (ev, f) => {
    const p = global.HindsightKobanPolicies?.feedbackDom;
    const r = p?.tryStep(p.INITIAL_STATE, ev, { ...p.defaultContext(), ...f });
    return r && r.ok ? r.next : null;
  };

  function mk(doc, tag, cls, attrs, text) {
    const el = doc.createElement(tag);
    const kind = stepDom("node_props", { has_cls: Boolean(cls), has_text: text !== undefined });
    if (kind ? (kind === "cls_and_text" || kind === "cls_only") : Boolean(cls)) el.className = cls;
    if (attrs) for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (kind ? (kind === "cls_and_text" || kind === "text_only") : (text !== undefined)) el.textContent = text;
    return el;
  }

  function buildPopoverDom(doc, submitMod, siteId) {
    const rk = stepDom("root_attrs", { relay_enabled: Boolean(submitMod.PUBLIC_FEEDBACK_RELAY_ENABLED), has_site: Boolean(siteId) });
    const relayStr = (rk ? rk.startsWith("relay_on_") : Boolean(submitMod.PUBLIC_FEEDBACK_RELAY_ENABLED)) ? "true" : "false";
    const resolvedSite = (rk ? rk.endsWith("_custom") : Boolean(siteId)) ? siteId : "000";
    const root = mk(doc, "div", "", { id: "atc-context-feedback", "data-fb": "root", "data-site": resolvedSite, "data-relay-enabled": relayStr });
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
    const noteInput = mk(doc, "textarea", "atc-fb-textarea", { "data-fb": "note", "data-no-persist": "", rows: "2", maxlength: "1000", placeholder: "What caught your eye here?" });
    label.append(mk(doc, "span", "atc-fb-sr", null, "Feedback note"), noteInput);
    const replyWrap = mk(doc, "div", "atc-fb-reply-row");
    const replyToggle = mk(doc, "button", "atc-fb-reply-toggle", { type: "button", "data-fb": "reply-toggle", "aria-expanded": "false", "aria-controls": "atc-fb-reply-panel" }, "Add reply-to (optional)");
    const replyPanel = mk(doc, "div", "", { id: "atc-fb-reply-panel", "data-fb": "reply-panel" }); replyPanel.hidden = true;
    const replyLabel = mk(doc, "label", "atc-fb-label");
    const replyInput = mk(doc, "input", "atc-fb-input", { type: "text", "data-fb": "reply", "data-no-persist": "", maxlength: "120", autocomplete: "off", placeholder: "Email or handle (optional)" });
    replyLabel.append(mk(doc, "span", "atc-fb-sr", null, "Optional reply-to email or handle"), replyInput);
    replyPanel.append(replyLabel);
    const hpInput = mk(doc, "input", "atc-fb-hp", { type: "text", "data-fb": "hp", "data-no-persist": "", value: "", "aria-hidden": "true", tabindex: "-1", autocomplete: "off" });
    replyWrap.append(replyToggle, replyPanel, hpInput);
    const actions = mk(doc, "div", "atc-fb-actions");
    const sendBtn = mk(doc, "button", "atc-fb-btn atc-fb-btn--primary", { type: "button", "data-fb": "send" }, "Send Feedback");
    const copyBtn = mk(doc, "button", "atc-fb-btn atc-fb-btn--secondary", { type: "button", "data-fb": "copy" }, "Copy Clean Note");
    actions.append(sendBtn, copyBtn);
    const statusEl = mk(doc, "p", "atc-fb-status", { "data-fb": "status" }); statusEl.hidden = true;
    const noticeEl = mk(doc, "p", "atc-fb-notice", { "data-fb": "notice" }, submitMod.PRIVACY_NOTICE);
    const liveEl = mk(doc, "span", "atc-fb-sr", { role: "status", "aria-live": "polite", "aria-atomic": "true", "data-fb": "live" });
    popover.append(head, ctx, label, replyWrap, actions, statusEl, noticeEl, mk(doc, "p", "atc-fb-hint", null, "Shift+Right-Click for browser menu"), liveEl);
    root.append(pin, popover);
    return { root, pin, popover, chipEl, snippetEl, noteInput, replyToggle, replyPanel, replyInput, hpInput, sendBtn, copyBtn, statusEl, noticeEl, closeBtn, liveEl };
  }

  const api = { buildPopoverDom };
  global.HindsightContextFeedbackDom = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
