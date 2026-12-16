import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRepo = rel => fs.readFileSync(path.join(rootDir, rel), "utf8");

function makeEl(tag, opts = {}) {
  const attrs = new Map(Object.entries(opts.attrs || {}));
  const listeners = new Map();
  const focusCalls = [];
  const el = {
    tagName: tag.toUpperCase(),
    id: opts.id || "",
    className: opts.className || "",
    textContent: opts.textContent || "",
    value: opts.value || "",
    href: "",
    hidden: false,
    offsetWidth: 310,
    offsetHeight: 240,
    style: {},
    dataset: {},
    children: [],
    parentNode: null,
    parentElement: null,
    isContentEditable: Boolean(opts.isContentEditable),
    focusCalls,
    setAttribute(k, v) { attrs.set(k, String(v)); if (k === "id") el.id = String(v); },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    append(...nodes) {
      for (const n of nodes) {
        if (n && typeof n === "object") { n.parentNode = el; n.parentElement = el; }
        el.children.push(n);
      }
    },
    remove() {
      if (!el.parentNode) return;
      el.parentNode.children = el.parentNode.children.filter(c => c !== el);
      el.parentNode = null;
      el.parentElement = null;
    },
    contains(node) {
      let cur = node;
      while (cur) { if (cur === el) return true; cur = cur.parentNode; }
      return false;
    },
    closest(sel) {
      let cur = el;
      while (cur) {
        if (sel === '[data-fb="open-trigger"]' && cur.getAttribute("data-fb") === "open-trigger") return cur;
        if (sel.includes("input") && ["INPUT", "TEXTAREA", "SELECT"].includes(cur.tagName)) return cur;
        if (sel.includes("contenteditable") && cur.isContentEditable) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatch(type, ev = {}) { for (const fn of listeners.get(type) || []) fn(ev); },
    focus(fOpts) { focusCalls.push(fOpts ?? null); },
    getBoundingClientRect: opts.rect ? () => opts.rect : undefined,
  };
  Object.defineProperty(el, "innerHTML", {
    get() { throw new Error("DOM HTML sink forbidden"); },
    set() { throw new Error("DOM HTML sink forbidden"); },
  });
  return el;
}

function loadContextFeedback() {
  const docListeners = new Map();
  const winListeners = new Map();
  const body = makeEl("body");
  const copied = [];
  let timerId = 0;
  const timers = new Map();
  const doc = {
    body,
    activeElement: body,
    createElement: tag => makeEl(tag),
    getElementById: id => {
      const walk = node => {
        if (!node) return null;
        if (node.id === id) return node;
        for (const c of node.children || []) { const hit = walk(c); if (hit) return hit; }
        return null;
      };
      return walk(body);
    },
    addEventListener(t, fn) { if (!docListeners.has(t)) docListeners.set(t, []); docListeners.get(t).push(fn); },
    removeEventListener(t, fn) { docListeners.set(t, (docListeners.get(t) || []).filter(f => f !== fn)); },
    dispatch(t, ev) { for (const fn of docListeners.get(t) || []) fn(ev); },
  };
  const ctx = vm.createContext({
    __HINDSIGHT_FEEDBACK_NO_AUTO__: true,
    document: doc,
    innerWidth: 1000,
    innerHeight: 800,
    location: { pathname: "/" },
    navigator: { clipboard: { writeText: async txt => { copied.push(txt); } } },
    setTimeout: (fn) => { const id = ++timerId; timers.set(id, fn); return id; },
    clearTimeout: (id) => { timers.delete(id); },
    addEventListener(t, fn) { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
    removeEventListener(t, fn) { winListeners.set(t, (winListeners.get(t) || []).filter(f => f !== fn)); },
    dispatchWin(t, ev) { for (const fn of winListeners.get(t) || []) fn(ev); },
    globalThis: undefined,
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(readRepo("context-feedback-redact.js"), ctx, { filename: "context-feedback-redact.js" });
  vm.runInContext(readRepo("context-feedback.js"), ctx, { filename: "context-feedback.js" });
  return { ctx, doc, body, copied, timers };
}

test("context-feedback-redact: gate, fail-closed secret block, inline PII scrub & mailto note", () => {
  const { ctx } = loadContextFeedback();
  const redact = ctx.HindsightContextFeedbackRedact;

  assert.equal(redact.shouldInterceptContextMenu({ shiftKey: false, isEditable: false }), true);
  assert.equal(redact.shouldInterceptContextMenu({ shiftKey: true, isEditable: false }), false);
  assert.equal(redact.shouldInterceptContextMenu({ shiftKey: false, isEditable: true }), false);

  assert.equal(redact.isEditableTarget(makeEl("textarea")), true);
  assert.equal(redact.isEditableTarget(makeEl("div", { isContentEditable: true })), true);
  assert.equal(redact.isEditableTarget(makeEl("button")), false);

  const fakeJwt = ["eyJ" + "hbGciOiJIUzI1NiJ9", "eyJ" + "zdWIiOiIxMjM0NTY3ODkwIn0", "abcdefghijk"].join(".");
  const secret = redact.scrubTextFailClosed(["Bea", "rer ", fakeJwt].join(""));
  assert.equal(secret.blocked, true);
  assert.ok(secret.text.includes("withheld"));

  const ghTok = redact.scrubTextFailClosed("token ghp_" + "a".repeat(24));
  assert.equal(ghTok.blocked, true);

  const pii = redact.scrubTextFailClosed("Contact alice@example.com or http://127.0.0.1:4000/secret at " + "/" + "Users" + "/demo/app");
  assert.equal(pii.blocked, false);
  assert.ok(pii.redactedCount >= 3);
  assert.equal(pii.text.includes("alice@example.com"), false);
  assert.equal(pii.text.includes("127.0.0.1"), false);
  assert.equal(pii.text.includes("demo/app"), false);

  const note = redact.buildCleanFeedbackNote(
    { route: "/", selector: "section#maze", xPct: 42.5, yPct: 30, rawSnippet: "Fog cell" },
    "Looks crisp!"
  );
  assert.ok(note.markdown.includes("### Page Feedback (/)"));
  assert.ok(note.markdown.includes("Local-Only · Zero Tracking"));
  assert.ok(note.mailtoHref.startsWith("mailto:inquiries@athousandcarets.com?subject="));
});

test("context-feedback: right-click popover, Shift/editable bypass, trigger button, copy & Escape/outside close", () => {
  const { ctx, doc, copied, timers } = loadContextFeedback();
  const ctl = ctx.HindsightContextFeedback.initContextFeedback({ doc, win: ctx });
  assert.ok(ctl && ctl.popover.hidden === true);

  const tile = makeEl("button", { id: "cell-1", textContent: "Start tile" });
  const input = makeEl("input");
  const trigger = makeEl("button", { attrs: { "data-fb": "open-trigger" }, textContent: "Share feedback", rect: { left: 200, top: 600, width: 100, height: 40 } });

  let prevented = false;
  doc.dispatch("contextmenu", { target: tile, shiftKey: true, clientX: 120, clientY: 160, preventDefault() { prevented = true; } });
  assert.equal(prevented, false, "Shift+Right-Click must yield to native browser menu");
  assert.equal(ctl.popover.hidden, true);

  doc.dispatch("contextmenu", { target: input, shiftKey: false, clientX: 120, clientY: 160, preventDefault() { prevented = true; } });
  assert.equal(prevented, false, "Editable targets must yield to native browser menu");
  assert.equal(ctl.popover.hidden, true);

  doc.dispatch("contextmenu", { target: tile, shiftKey: false, clientX: 250, clientY: 200, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(ctl.popover.hidden, false);
  assert.equal(ctl.pin.hidden, false);
  assert.ok(ctl.chipEl.textContent.includes("button#cell-1"));
  assert.equal(ctl.noteInput.getAttribute("data-no-persist"), "");

  ctl.noteInput.value = "Love the fog walls! Contact bob@test.com";
  ctl.noteInput.dispatch("input");
  assert.equal(ctl.copyBtn.dataset.payload.includes("bob@test.com"), false);
  assert.ok(ctl.copyBtn.dataset.payload.includes("[redacted]"));
  assert.ok(ctl.emailLink.href.startsWith("mailto:inquiries@athousandcarets.com?subject="));

  ctl.copyBtn.dispatch("click");
  assert.equal(copied.length, 1);
  assert.equal(ctl.copyBtn.textContent, "Copied!");
  for (const fn of timers.values()) fn();
  assert.equal(ctl.copyBtn.textContent, "Copy Clean Note");

  ctx.dispatchWin("keydown", { key: "Escape", preventDefault() {} });
  assert.equal(ctl.popover.hidden, true);
  assert.equal(ctl.pin.hidden, true);
  assert.equal(tile.focusCalls.length, 1, "Closing via Escape restores focus to opener");

  doc.dispatch("click", { target: trigger });
  assert.equal(ctl.popover.hidden, false, "Footer trigger opens popover for keyboard/touch users");
  doc.dispatch("pointerdown", { target: tile });
  assert.equal(ctl.popover.hidden, true, "Outside pointerdown closes popover");

  ctl.destroy();
  assert.equal(doc.getElementById("atc-context-feedback"), null);
});

test("context-feedback: HTML wiring, CSS themes/a11y/touch targets, <= 110L & hygiene", () => {
  const html = readRepo("index.html");
  assert.match(html, /href="\.\/context-feedback\.css\?v=1"/);
  assert.match(html, /src="\.\/context-feedback-redact\.js\?v=1"/);
  assert.match(html, /src="\.\/context-feedback\.js\?v=1"/);
  assert.match(html, /<button\b[^>]*data-fb="open-trigger"[^>]*>Share feedback<\/button>/);

  const css = readRepo("context-feedback.css");
  assert.ok(css.includes('html[data-theme="oled"]'));
  assert.ok(css.includes("@media (pointer: coarse)") && css.includes("min-height: 44px"));
  assert.ok(css.includes("@media (prefers-reduced-motion: reduce)"));

  const sinks = /\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\b|document\.write\b/;
  const hostPath = "/" + "Users" + "/";
  const forbiddenPair = "8" + "8";
  for (const rel of ["context-feedback-redact.js", "context-feedback.js", "context-feedback.css"]) {
    const src = readRepo(rel);
    const lines = src.trimEnd().split(/\r?\n/).length;
    assert.ok(lines <= 110, `${rel} (${lines} lines) must stay <= 110 lines`);
    assert.equal(sinks.test(src), false, `${rel} must contain zero DOM HTML sinks`);
    assert.equal(src.includes(hostPath), false, `${rel} must contain zero host paths`);
    assert.equal(src.includes(forbiddenPair), false, `${rel} must honor numeral hygiene`);
  }
});
