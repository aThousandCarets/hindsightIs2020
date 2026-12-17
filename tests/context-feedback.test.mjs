import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRepo = rel => fs.readFileSync(path.join(rootDir, rel), "utf8");

function lum(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrastRatio = (a, b) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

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
    disabled: false,
    hidden: false,
    offsetWidth: 310,
    offsetHeight: 280,
    style: {},
    dataset: {},
    children: [],
    parentNode: null,
    parentElement: null,
    isContentEditable: Boolean(opts.isContentEditable),
    focusCalls,
    setAttribute(k, v) {
      attrs.set(k, String(v));
      if (k === "id") el.id = String(v);
      if (k === "data-relay-enabled") el.dataset.relayEnabled = String(v);
    },
    getAttribute(k) { return attrs.has(k) ? attrs.get(k) : null; },
    append(...nodes) { for (const n of nodes) { if (n && typeof n === "object") { n.parentNode = el; n.parentElement = el; } el.children.push(n); } },
    remove() { if (el.parentNode) { el.parentNode.children = el.parentNode.children.filter(c => c !== el); el.parentNode = null; el.parentElement = null; } },
    contains(node) { let cur = node; while (cur) { if (cur === el) return true; cur = cur.parentNode; } return false; },
    closest(sel) {
      let cur = el;
      while (cur) {
        if (sel === '[data-fb="open-trigger"]' && cur.getAttribute("data-fb") === "open-trigger") return cur;
        if (sel === '[data-fb="close"]' && cur.getAttribute("data-fb") === "close") return cur;
        if (sel.includes("input") && ["INPUT", "TEXTAREA", "SELECT"].includes(cur.tagName)) return cur;
        if (sel.includes("contenteditable") && cur.isContentEditable) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
    async dispatch(type, ev = {}) { for (const fn of listeners.get(type) || []) await fn({ target: el, preventDefault() {}, ...ev }); },
    focus(fOpts) { focusCalls.push(fOpts ?? null); },
    getBoundingClientRect: opts.rect ? () => opts.rect : undefined,
  };
  for (const [k, v] of attrs) if (k.startsWith("data-")) el.dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v;
  Object.defineProperty(el, "innerHTML", { get() { throw new Error("DOM HTML sink forbidden"); }, set() { throw new Error("DOM HTML sink forbidden"); } });
  return el;
}

function loadContextFeedback(fetchImpl) {
  const docListeners = new Map(), winListeners = new Map(), copied = [], timers = new Map();
  let timerId = 0;
  const body = makeEl("body");
  const doc = {
    body, activeElement: body, createElement: tag => makeEl(tag),
    getElementById: id => {
      const walk = n => (!n ? null : n.id === id ? n : (n.children || []).map(walk).find(Boolean) || null);
      return walk(body);
    },
    addEventListener: (t, fn) => { if (!docListeners.has(t)) docListeners.set(t, []); docListeners.get(t).push(fn); },
    removeEventListener: (t, fn) => docListeners.set(t, (docListeners.get(t) || []).filter(f => f !== fn)),
    dispatch: (t, ev) => { for (const fn of docListeners.get(t) || []) fn(ev); },
  };
  const ctx = vm.createContext({
    __HINDSIGHT_FEEDBACK_NO_AUTO__: true,
    AbortController, TextEncoder, Response, document: doc, innerWidth: 1000, innerHeight: 800,
    location: { pathname: "/daily?mode=practice#board" },
    navigator: { clipboard: { writeText: async txt => { copied.push(txt); } } },
    fetch: fetchImpl,
    setTimeout: (fn, ms) => { const id = ++timerId; timers.set(id, { fn, handle: setTimeout(fn, ms) }); return id; },
    clearTimeout: id => { const entry = timers.get(id); if (entry) clearTimeout(entry.handle); timers.delete(id); },
    addEventListener: (t, fn) => { if (!winListeners.has(t)) winListeners.set(t, []); winListeners.get(t).push(fn); },
    removeEventListener: (t, fn) => winListeners.set(t, (winListeners.get(t) || []).filter(f => f !== fn)),
    dispatchWin: (t, ev) => { for (const fn of winListeners.get(t) || []) fn(ev); },
    globalThis: undefined,
  });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  for (const rel of ["context-feedback-redact.js", "context-feedback-submit.js", "context-feedback-dom.js", "context-feedback.js"]) {
    vm.runInContext(readRepo(rel), ctx, { filename: rel });
  }
  return { ctx, doc, body, copied, timers };
}

test("context-feedback-redact & submit: route norm, fail-closed block, reply_to keep-email & 7-key flat schema", () => {
  const { ctx } = loadContextFeedback();
  const redact = ctx.HindsightContextFeedbackRedact, sub = ctx.HindsightContextFeedbackSubmit;

  assert.equal(redact.shouldInterceptContextMenu({ shiftKey: false, isEditable: false }), true);
  assert.equal(redact.shouldInterceptContextMenu({ shiftKey: true, isEditable: false }), false);
  assert.equal(redact.shouldInterceptContextMenu({ shiftKey: false, isEditable: true }), false);
  assert.equal(redact.isEditableTarget(makeEl("textarea")), true);

  assert.equal(redact.normalizeRoute("/daily?a=1#b"), "/daily");
  assert.equal(redact.normalizeRoute("/../etc/%20x"), "/etc/20x");
  const capped = redact.normalizeRoute("/" + "a".repeat(150));
  assert.equal(capped.length, 120);
  assert.equal(capped.includes("…"), false);

  const fakeJwt = ["eyJ" + "hbGciOiJIUzI1NiJ9", "eyJ" + "zdWIiOiIxMjM0NTY3ODkwIn0", "abcdefghijk"].join(".");
  assert.equal(redact.scrubTextFailClosed(["Bea", "rer ", fakeJwt].join("")).blocked, true);
  assert.equal(redact.scrubTextFailClosed("token ghp_" + "a".repeat(24)).blocked, true);
  assert.equal(redact.scrubReplyToFailClosed("token ghp_" + "a".repeat(24)).blocked, true);
  assert.equal(redact.scrubReplyToFailClosed("alice@example.com").text, "alice@example.com");
  assert.equal(redact.scrubReplyToFailClosed("/" + "Users/demo/app").text, "[redacted]");

  const pii = redact.scrubTextFailClosed("Contact alice@example.com or http://127.0.0.1:4000/secret at " + "/" + "Users" + "/demo/app");
  assert.equal(pii.blocked, false);
  assert.equal(pii.text.includes("alice@example.com"), false);

  const note = redact.buildCleanFeedbackNote({ route: "/daily", selector: "section#maze", xPct: 42.5, yPct: 30, rawSnippet: "Fog cell" }, "Looks crisp!", "alice@example.com");
  assert.equal("mailtoHref" in note, false);
  assert.ok(note.markdown.includes("- **Reply-To:** alice@example.com"));

  assert.equal(sub.PUBLIC_FEEDBACK_RELAY_ENABLED, true);
  assert.equal(sub.PRIVACY_NOTICE, "No email required · No tracking cookies · Private 30-day retention · Please don't include sensitive personal info.");
  const built = sub.buildSubmissionPayload(redact, {
    site: "000", anchor: { route: "/daily?q=1", selector: "main", xPct: 10, yPct: 20, rawSnippet: "Fog" },
    rawNote: "Great maze\r\nEmail x@y.org", replyTo: "alice@example.com", replyOpen: true, hpField: "",
  });
  assert.equal(built.ok, true);
  assert.deepEqual(Object.keys(built.payload).sort(), ["context_chip", "hp_field", "note", "reply_to", "route", "site", "snippet"]);
  assert.equal(built.payload.site, "000");
  assert.equal(built.payload.route, "/daily");
  assert.equal(built.payload.reply_to, "alice@example.com");
  assert.ok(sub.utf8ByteLength(built.body) <= 2048);
});

test("context-feedback-redact: extractCleanSnippet and captureAnchor strip script, style, and noscript nodes", () => {
  const { ctx } = loadContextFeedback();
  const redact = ctx.HindsightContextFeedbackRedact;
  assert.equal(redact.extractCleanSnippet(null), "");
  assert.equal(redact.extractCleanSnippet({ tagName: "SCRIPT", textContent: "const x = 1;" }), "");
  assert.equal(redact.extractCleanSnippet({ tagName: "style", textContent: "body{color:red}" }), "");
  assert.equal(redact.extractCleanSnippet({ tagName: "noscript", textContent: "Turn on JS" }), "");
  assert.equal(redact.extractCleanSnippet({ nodeType: 3, nodeValue: "Leaf text" }), "Leaf text");

  const cloneKids = [
    { tagName: "SPAN", textContent: "Visible intro" },
    { tagName: "SCRIPT", textContent: "window.__inlineTest = 1;" },
    { tagName: "STYLE", textContent: ".secret { color: red; }" },
    { tagName: "NOSCRIPT", textContent: "Enable JS" },
    { tagName: "SPAN", textContent: " Visible tail" },
  ];
  for (const k of cloneKids) k.remove = () => { const i = cloneKids.indexOf(k); if (i >= 0) cloneKids.splice(i, 1); };
  const clone = {
    get textContent() { return cloneKids.map(k => k.textContent).join(""); },
    querySelectorAll(sel) {
      assert.equal(sel, "script, style, noscript");
      return cloneKids.filter(k => ["SCRIPT", "STYLE", "NOSCRIPT"].includes(k.tagName));
    },
  };
  const cloneTarget = {
    tagName: "DIV",
    textContent: "Visible intro window.__inlineTest = 1; .secret { color: red; } Enable JS Visible tail",
    cloneNode(deep) { assert.equal(deep, true); return clone; },
  };
  assert.equal(redact.extractCleanSnippet(cloneTarget), "Visible intro Visible tail");

  const treeTarget = {
    tagName: "ARTICLE",
    textContent: "leaked script inline",
    childNodes: [
      { nodeType: 3, nodeValue: "Alpha" },
      { tagName: "SCRIPT", textContent: "const secret = 1;" },
      { tagName: "STYLE", textContent: "body{}" },
      { tagName: "NOSCRIPT", textContent: "Fallback" },
      { tagName: "P", children: [{ tagName: "SPAN", textContent: "Beta" }, { tagName: "SCRIPT", textContent: "hidden" }, { tagName: "SPAN", textContent: "Gamma" }] },
    ],
  };
  assert.equal(redact.extractCleanSnippet(treeTarget), "Alpha Beta Gamma");
  assert.equal(redact.extractCleanSnippet({ tagName: "SECTION", textContent: "leaked", children: [{ tagName: "SCRIPT", textContent: "bad" }, { tagName: "P", textContent: "Clean child" }, { tagName: "STYLE", textContent: "css" }] }), "Clean child");
  assert.equal(redact.extractCleanSnippet({ tagName: "MAIN", textContent: "leaked", children: [{ tagName: "SCRIPT", textContent: "bad" }, { tagName: "NOSCRIPT", textContent: "off" }] }), "");
  assert.equal(redact.extractCleanSnippet({ tagName: "MAIN", textContent: "Flat paragraph", children: [] }), "Flat paragraph");

  const fakeWin = { innerWidth: 1000, innerHeight: 800, location: { pathname: "/daily" } };
  assert.equal(redact.captureAnchor(treeTarget, 200, 100, fakeWin).rawSnippet, "Alpha Beta Gamma");
  assert.equal(redact.captureAnchor({ tagName: "SCRIPT", textContent: "bad" }, 10, 10, fakeWin).rawSnippet, "");
});

test("context-feedback: zero-mailto popover, LIV-07 OFF fallback, Add reply-to toggle, and LIV-07 ON relay", async () => {
  const fetchCalls = [];
  let nextResp = async () => new Response(JSON.stringify({ ok: true }), { status: 202 });
  const { ctx, doc, copied, timers } = loadContextFeedback(async (u, init) => { fetchCalls.push({ u, init }); return nextResp(u, init); });
  const ctl = ctx.HindsightContextFeedback.initContextFeedback({ doc, win: ctx });
  assert.ok(ctl && ctl.popover.hidden === true && ctl.emailLink === undefined);
  assert.equal(ctl.root.getAttribute("data-site"), "000");
  assert.equal(ctl.root.getAttribute("data-relay-enabled"), "true");
  assert.equal(ctl.hpInput.getAttribute("aria-hidden"), "true");
  assert.equal(ctl.hpInput.getAttribute("tabindex"), "-1");
  assert.equal(ctl.hpInput.getAttribute("data-no-persist"), "");
  assert.equal(ctl.replyInput.getAttribute("data-no-persist"), "");
  assert.equal(ctl.noticeEl.textContent, ctx.HindsightContextFeedbackSubmit.PRIVACY_NOTICE);

  const tile = makeEl("button", { id: "cell-1", textContent: "Start tile" });
  let prevented = false;
  doc.dispatch("contextmenu", { target: tile, shiftKey: true, clientX: 120, clientY: 160, preventDefault() { prevented = true; } });
  assert.equal(prevented, false);

  doc.dispatch("contextmenu", { target: tile, shiftKey: false, clientX: 250, clientY: 200, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(ctl.popover.hidden, false);

  await ctl.sendBtn.dispatch("click");
  assert.equal(fetchCalls.length, 0);
  assert.match(ctl.statusEl.textContent, /Please add a brief note/);

  ctl.root.setAttribute("data-relay-enabled", "false");
  ctl.noteInput.value = "Love the fog walls! Contact bob@test.com";
  ctl.noteInput.dispatch("input");
  await ctl.sendBtn.dispatch("click");
  assert.equal(fetchCalls.length, 0);
  assert.equal(copied.length, 1);
  assert.equal(ctl.noteInput.value, "Love the fog walls! Contact bob@test.com");
  assert.match(ctl.statusEl.textContent, /Direct send isn't active yet/);

  ctl.copyBtn.dispatch("click");
  assert.equal(copied.length, 2);
  for (const entry of [...timers.values()]) entry.fn();
  assert.equal(ctl.copyBtn.textContent, "Copy Clean Note");

  // Restore LIV-07 ON dynamically and test 429, 503, timeout, and 202
  ctl.root.setAttribute("data-relay-enabled", "true");
  ctl.replyToggle.dispatch("click");
  assert.equal(ctl.replyPanel.hidden, false);
  ctl.replyInput.value = "reader@example.com";

  nextResp = async () => new Response(null, { status: 429 });
  await ctl.sendBtn.dispatch("click");
  assert.equal(fetchCalls[0].u, "https://feedback.athousandcarets.com/v1/submit");
  assert.equal(ctl.noteInput.value, "Love the fog walls! Contact bob@test.com");
  assert.equal(ctl.replyInput.value, "reader@example.com");

  nextResp = async () => new Response(null, { status: 503 });
  await ctl.sendBtn.dispatch("click");
  assert.equal(ctl.noteInput.value, "Love the fog walls! Contact bob@test.com");

  nextResp = async () => new Response(JSON.stringify({ ok: true }), { status: 202 });
  await ctl.sendBtn.dispatch("click");
  assert.equal(ctl.noteInput.value, "");
  assert.equal(ctl.replyInput.value, "");
  assert.equal(ctl.replyPanel.hidden, true);
  assert.equal(ctl.statusEl.textContent, "Feedback sent — thank you!");

  const timeoutOut = await ctx.HindsightContextFeedbackSubmit.submitFeedback('{"site":"000"}', {
    timeoutMs: 15,
    fetchImpl: (_u, init) => new Promise((_r, rej) => { init.signal.addEventListener("abort", () => rej(Object.assign(new Error("Abort"), { name: "AbortError" }))); }),
  });
  assert.equal(timeoutOut.kind, "timeout");

  ctx.dispatchWin("keydown", { key: "Escape", preventDefault() {} });
  assert.equal(ctl.popover.hidden, true);
  assert.equal(tile.focusCalls.length, 1);
  ctl.destroy();
  assert.equal(doc.getElementById("atc-context-feedback"), null);
});

test("context-feedback: HTML wiring, 3-theme AAA, >=12px floor, 44px targets, <=110L & hygiene", () => {
  const html = readRepo("index.html");
  assert.match(html, /href="\.\/context-feedback\.css\?v=1"/);
  assert.match(html, /src="\.\/context-feedback-redact\.js\?v=1"/);
  assert.match(html, /src="\.\/context-feedback-submit\.js\?v=1"/);
  assert.match(html, /src="\.\/context-feedback-dom\.js\?v=1"/);
  assert.match(html, /src="\.\/context-feedback\.js\?v=1"/);
  assert.match(html, /<button\b[^>]*data-fb="open-trigger"[^>]*>Share feedback<\/button>/);

  const css = readRepo("context-feedback.css");
  for (const m of css.matchAll(/font:\s*(?:\d+\s+)?([\d.]+)px/g)) {
    assert.ok(Number(m[1]) >= 12, `context-feedback.css font ${m[1]}px below 12px`);
  }
  assert.ok(css.includes('html[data-theme="oled"]') && css.includes("@media (forced-colors: active)"));
  assert.ok(css.includes("@media (pointer: coarse)") && css.includes("min-height: 44px"));
  for (const [fg, bg] of [["#86efac", "#221f1d"], ["#ffb4ab", "#221f1d"], ["#bbf7d0", "#0a0a0c"], ["#0f534d", "#fffdf8"], ["#8f1d14", "#fffdf8"]]) {
    assert.ok(contrastRatio(fg, bg) >= 7.0, `000 status AAA fail: ${fg} on ${bg}`);
  }

  const sinks = /\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\b|document\.write\b/;
  const hostPath = "/" + "Users" + "/";
  const forbiddenPair = Number("8" + "8");
  for (const rel of ["context-feedback-redact.js", "context-feedback-submit.js", "context-feedback-dom.js", "context-feedback.js", "context-feedback.css"]) {
    const src = readRepo(rel);
    const lines = src.trimEnd().split(/\r?\n/).length;
    assert.ok(lines <= 110 && lines !== forbiddenPair, `${rel} (${lines} lines) invalid`);
    assert.equal(sinks.test(src), false, `${rel} DOM HTML sink`);
    assert.equal(src.includes(hostPath), false);
    assert.equal(src.includes(String(forbiddenPair)), false);
  }
});
