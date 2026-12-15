import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRepo = rel => fs.readFileSync(path.join(rootDir, rel), "utf8");

function makeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: k => { map.delete(k); },
  };
}

function makeEl(tag, opts = {}, hooks = {}) {
  const attrs = new Map(Object.entries(opts.attrs || {}));
  const listeners = new Map();
  const focusCalls = [];
  const el = {
    tagName: tag.toUpperCase(),
    id: opts.id || "",
    name: opts.name || "",
    type: opts.type || "",
    value: opts.value ?? "",
    checked: Boolean(opts.checked),
    autocomplete: opts.autocomplete || "",
    dataset: { ...(opts.dataset || {}) },
    className: "",
    textContent: "",
    children: [],
    parentNode: null,
    focusCalls,
    get isConnected() {
      let cur = el;
      while (cur) { if (cur.tagName === "BODY") return true; cur = cur.parentNode; }
      return false;
    },
    contains: node => {
      let cur = node;
      while (cur) { if (cur === el) return true; cur = cur.parentNode; }
      return false;
    },
    setAttribute: (k, v) => { attrs.set(k, String(v)); },
    getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
    hasAttribute: k => attrs.has(k),
    append: (...nodes) => {
      for (const n of nodes) {
        if (n && typeof n === "object") n.parentNode = el;
        el.children.push(n);
      }
    },
    remove: () => {
      if (!el.parentNode) return;
      hooks.onRemove?.(el);
      el.parentNode.children = el.parentNode.children.filter(c => c !== el);
      el.parentNode = null;
    },
    focus: focusOpts => {
      focusCalls.push(focusOpts ?? null);
      hooks.onFocus?.(el);
    },
    addEventListener: (t, fn) => {
      if (!listeners.has(t)) listeners.set(t, []);
      listeners.get(t).push(fn);
    },
    click: () => { for (const fn of listeners.get("click") || []) fn(); },
  };
  Object.defineProperty(el, "innerHTML", {
    get() { throw new Error("DOM HTML sink forbidden"); },
    set() { throw new Error("DOM HTML sink forbidden"); },
  });
  return el;
}

function makeEnv({ fields = [], pathname = "/", scrollY = 0, reducedMotion = false, fallback = null } = {}) {
  const docListeners = new Map();
  const intervals = [];
  const hooks = {
    onFocus: el => {
      doc.activeElement = el;
      docListeners.get("focusin")?.({ target: el });
    },
    onRemove: el => {
      if (el.contains(doc.activeElement)) doc.activeElement = body;
    },
  };
  const body = makeEl("body", {}, hooks);
  const doc = {
    visibilityState: "visible",
    body,
    activeElement: body,
    createElement: tag => makeEl(tag, {}, hooks),
    querySelector: sel => (sel === 'main, [role="main"], h1' ? fallback : null),
    querySelectorAll: sel => (sel === "input, textarea, select" ? fields : []),
    addEventListener: (t, fn) => { docListeners.set(t, fn); },
    removeEventListener: t => { docListeners.delete(t); },
  };
  const scrolled = [];
  let reloaded = 0;
  const win = {
    location: { pathname, reload: () => { reloaded += 1; } },
    scrollY,
    scrollTo: arg => { scrolled.push(arg); },
    matchMedia: q => ({ matches: reducedMotion && q.includes("prefers-reduced-motion") }),
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length; },
    clearInterval: () => {},
  };
  return { doc, win, body, hooks, docListeners, intervals, scrolled, getReloads: () => reloaded };
}

function loadReleaseModules() {
  const ctx = vm.createContext({ __HINDSIGHT_RELEASE_NO_AUTO__: true, globalThis: undefined });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  vm.runInContext(readRepo("release-state.js"), ctx, { filename: "release-state.js" });
  vm.runInContext(readRepo("release-notice.js"), ctx, { filename: "release-notice.js" });
  return { stateApi: ctx.HindsightReleaseState, noticeApi: ctx.HindsightReleaseNotice };
}

test("parseReleaseNotice validates strict schema and rejects malformed payloads", () => {
  const { stateApi } = loadReleaseModules();
  assert.deepEqual(
    { ...stateApi.parseReleaseNotice({ schema_version: 1, release_id: "rel-2026-01", state: "verified" }) },
    { schema_version: 1, release_id: "rel-2026-01", state: "verified", preserve_client_state: false },
  );
  assert.deepEqual(
    { ...stateApi.parseReleaseNotice({ schema_version: 1, release_id: " rel-safe ", state: "rolled_back_to_safe", preserve_client_state: true }) },
    { schema_version: 1, release_id: "rel-safe", state: "rolled_back_to_safe", preserve_client_state: true },
  );
  for (const bad of [
    null, [], "str", {},
    { schema_version: 2, release_id: "r1", state: "verified" },
    { schema_version: 1, release_id: "   ", state: "verified" },
    { schema_version: 1, release_id: 42, state: "verified" },
    { schema_version: 1, release_id: "r1", state: "unknown" },
  ]) {
    assert.equal(stateApi.parseReleaseNotice(bad), null);
  }
});

test("fail-silent on 404, offline, and non-JSON responses with zero banners and zero reloads", async () => {
  const { stateApi, noticeApi } = loadReleaseModules();
  const storage = makeStorage();
  for (const fetchFn of [
    async () => ({ ok: false, status: 404, json: async () => ({}) }),
    async () => { throw new Error("offline"); },
    async () => ({ ok: true, json: async () => { throw new SyntaxError("bad json"); } }),
    async () => ({ ok: true, json: async () => ({ schema_version: 99 }) }),
  ]) {
    const env = makeEnv();
    const handle = noticeApi.initReleaseNotice({
      stateApi, doc: env.doc, win: env.win, storage, fetchFn, deferInitialCheck: true,
    });
    assert.equal(await handle.checkNow(), null);
    assert.equal(env.body.children.length, 0);
    assert.equal(env.getReloads(), 0);
    handle.destroy();
  }
});

test("verified update flow preserves non-sensitive state and never auto-reloads", async () => {
  const { stateApi, noticeApi } = loadReleaseModules();
  const storage = makeStorage();
  const fields = [
    makeEl("input", { id: "note", type: "text", value: "row3" }),
    makeEl("input", { id: "secret", type: "password", value: "topsecret" }),
    makeEl("input", { id: "tok", type: "hidden", value: "abc" }),
    makeEl("textarea", { id: "skipme", value: "private", attrs: { "data-no-persist": "" } }),
    makeEl("select", { name: "size", value: "7" }),
  ];
  const env = makeEnv({ fields, pathname: "/", scrollY: 180 });
  let payload = { schema_version: 1, release_id: "rel-1", state: "verified" };
  const handle = noticeApi.initReleaseNotice({
    stateApi, doc: env.doc, win: env.win, storage, deferInitialCheck: true,
    fetchFn: async () => ({ ok: true, json: async () => payload }),
  });

  assert.equal(await handle.checkNow(), null);
  payload = { schema_version: 1, release_id: "rel-2", state: "verified" };
  env.doc.visibilityState = "visible";
  env.docListeners.get("visibilitychange")();
  await new Promise(r => setTimeout(r, 0));
  assert.equal(env.getReloads(), 0);
  assert.equal(env.body.children.length, 1);

  const [reloadBtn] = env.body.children[0].children[1].children;
  reloadBtn.click();
  assert.equal(env.getReloads(), 1);
  const saved = JSON.parse(storage.getItem("site_release_state_v1:/"));
  assert.equal(saved.scrollY, 180);
  assert.deepEqual(saved.fields, [
    { by: "id", key: "note", kind: "value", value: "row3" },
    { by: "name", key: "size", kind: "value", value: "7" },
  ]);
  handle.destroy();

  const freshFields = [
    makeEl("input", { id: "note", type: "text", value: "" }),
    makeEl("select", { name: "size", value: "" }),
  ];
  const bootEnv = makeEnv({ fields: freshFields, pathname: "/", reducedMotion: true });
  assert.equal(stateApi.restorePageState(bootEnv.doc, bootEnv.win, storage), true);
  assert.equal(freshFields[0].value, "row3");
  assert.equal(freshFields[1].value, "7");
  assert.deepEqual(bootEnv.scrolled.map(s => ({ ...s })), [{ top: 180, left: 0, behavior: "auto" }]);
  assert.equal(storage.getItem("site_release_state_v1:/"), null);
});

test("rolled_back_to_safe displays reassurance banner and remembers dismissal across sessions", async () => {
  const { stateApi, noticeApi } = loadReleaseModules();
  const storage = makeStorage();
  const env = makeEnv({ pathname: "/" });
  const payload = { schema_version: 1, release_id: "rel-safe-4", state: "rolled_back_to_safe", preserve_client_state: true };
  const handle = noticeApi.initReleaseNotice({
    stateApi, doc: env.doc, win: env.win, storage, deferInitialCheck: true,
    fetchFn: async () => ({ ok: true, json: async () => payload }),
  });

  const spec = await handle.checkNow();
  assert.equal(spec.kind, "rollback");
  const [, dismissBtn] = env.body.children[0].children[1].children;
  dismissBtn.click();
  assert.equal(env.body.children.length, 0);
  handle.destroy();

  const env2 = makeEnv({ pathname: "/" });
  const handle2 = noticeApi.initReleaseNotice({
    stateApi, doc: env2.doc, win: env2.win, storage, deferInitialCheck: true,
    fetchFn: async () => ({ ok: true, json: async () => payload }),
  });
  assert.equal(await handle2.checkNow(), null);
  assert.equal(env2.body.children.length, 0);
  handle2.destroy();
});

test("WCAG 2.4.3: dismissing banner restores focus to prior element or main fallback", async () => {
  const { stateApi, noticeApi } = loadReleaseModules();
  const storage = makeStorage();
  const env = makeEnv();
  const mainEl = makeEl("main", {}, env.hooks);
  const priorBtn = makeEl("button", { id: "theme-btn" }, env.hooks);
  env.body.append(mainEl, priorBtn);
  env.doc.querySelector = sel => (sel === 'main, [role="main"], h1' ? mainEl : null);

  let payload = { schema_version: 1, release_id: "f-1", state: "verified" };
  const handle = noticeApi.initReleaseNotice({
    stateApi, doc: env.doc, win: env.win, storage, deferInitialCheck: true,
    fetchFn: async () => ({ ok: true, json: async () => payload }),
  });

  priorBtn.focus();
  await handle.checkNow();
  payload = { schema_version: 1, release_id: "f-2", state: "verified" };
  await handle.checkNow();

  const [, laterBtn] = env.body.children.at(-1).children[1].children;
  laterBtn.focus();
  laterBtn.click();
  assert.equal(env.doc.activeElement, priorBtn);
  assert.deepEqual({ ...priorBtn.focusCalls.at(-1) }, { preventScroll: true });

  // Disconnected prior element falls back cleanly to <main> with tabIndex = -1
  payload = { schema_version: 1, release_id: "f-3", state: "verified" };
  await handle.checkNow();
  const [, laterBtn2] = env.body.children.at(-1).children[1].children;
  priorBtn.remove();
  laterBtn2.focus();
  laterBtn2.click();
  assert.equal(env.doc.activeElement, mainEl);
  assert.notEqual(env.doc.activeElement, env.body);
  assert.equal(mainEl.tabIndex, -1);
  assert.deepEqual({ ...mainEl.focusCalls.at(-1) }, { preventScroll: true });
  handle.destroy();
  assert.equal(env.docListeners.has("focusin"), false);
});

test("HTML wiring and CSS a11y rules hold for release notice", () => {
  const html = readRepo("index.html");
  assert.match(html, /href="\.\/release-notice\.css\?v=1"/);
  assert.match(html, /src="\.\/release-state\.js\?v=1"/);
  assert.match(html, /src="\.\/release-notice\.js\?v=1"/);

  const css = readRepo("release-notice.css");
  assert.match(css, /\.release-notice__btn\s*\{[^}]*min-height:\s*40px;/);
  assert.ok(css.includes(":focus-visible"));
  assert.ok(css.includes("prefers-reduced-motion: reduce"));
});
