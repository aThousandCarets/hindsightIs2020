import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const readRepo = rel => fs.readFileSync(path.join(rootDir, rel), "utf8");

const mazeApi = require("../maze-gen.js");
const gameApi = require("../game-state.js");
const shareApi = require("../share-card.js");
const streakApi = require("../streak-store.js");
const shareCopyApi = require("../share-copy.js");

function makeFakeLocalStorage(initial = {}, opts = {}) {
  const map = new Map(Object.entries(initial).map(([k, v]) => [String(k), String(v)]));
  let throwOnSet = Boolean(opts.throwOnSet);
  return {
    getItem: k => (map.has(String(k)) ? map.get(String(k)) : null),
    setItem: (k, v) => {
      if (throwOnSet) throw new Error("QuotaExceededError");
      map.set(String(k), String(v));
    },
    removeItem: k => { map.delete(String(k)); },
    setThrowOnSet: flag => { throwOnSet = flag; },
    dump: () => Object.fromEntries(map.entries()),
  };
}

function makeDomNode(tag, id = "", dataset = {}) {
  const attrs = new Map(), listeners = new Map();
  let focused = false, selected = false;
  const node = {
    tagName: tag.toUpperCase(),
    id,
    dataset: { ...dataset },
    className: "",
    hidden: false,
    value: "",
    textContent: "",
    tabIndex: -1,
    style: { setProperty: () => {} },
    children: [],
    get firstChild() { return node.children[0] || null; },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: k => attrs.get(k) ?? null,
    append: (...xs) => node.children.push(...xs),
    removeChild: x => { node.children = node.children.filter(c => c !== x); },
    addEventListener: (t, fn) => {
      if (!listeners.has(t)) listeners.set(t, []);
      listeners.get(t).push(fn);
    },
    click: () => { for (const fn of listeners.get("click") || []) fn(); },
    focus: () => { focused = true; },
    select: () => { selected = true; },
    wasFocused: () => focused,
    wasSelected: () => selected,
  };
  Object.defineProperty(node, "innerHTML", {
    get() { throw new Error("HTML sink forbidden"); },
    set() { throw new Error("HTML sink forbidden"); },
  });
  return node;
}

function bootAppInVm(winOverrides = {}) {
  const ctx = vm.createContext({ __HINDSIGHT_NO_AUTO__: true, globalThis: undefined, ...winOverrides });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  const scripts = ["maze-gen.js", "game-state.js", "share-card.js", "streak-store.js", "share-copy.js", "prefs-state.js", "grid-render.js", "app.js"];
  for (const f of scripts) vm.runInContext(readRepo(f), ctx, { filename: f });

  const ids = [
    "maze-grid", "hud-status", "win-panel", "win-summary", "share-msg", "new-practice-btn",
    "theme-btn", "puzzle-date", "rules-dialog", "stat-moves", "stat-par", "stat-streak",
    "stat-best", "stat-biggest-card", "share-btn", "share-fallback", "share-fallback-text",
    "rules-btn", "rules-close",
  ];
  const byId = new Map(ids.map(id => [id, makeDomNode(id === "share-fallback-text" ? "textarea" : "div", id)]));
  byId.get("share-fallback").hidden = true;
  const modeBtns = [makeDomNode("button", "", { mode: "daily" }), makeDomNode("button", "", { mode: "practice" })];
  const sizeBtns = [makeDomNode("button", "", { size: "5" }), makeDomNode("button", "", { size: "7" }), makeDomNode("button", "", { size: "9" })];
  const doc = {
    documentElement: { dataset: {} },
    body: makeDomNode("body"),
    createElement: tag => makeDomNode(tag),
    getElementById: id => byId.get(id) || null,
    querySelector: () => null,
    querySelectorAll: sel => (sel === "[data-mode]" ? modeBtns : sel === "[data-size]" ? sizeBtns : []),
  };
  const ctl = ctx.HindsightApp.initApp(doc, ctx);
  return { ctx, doc, byId, modeBtns, sizeBtns, ctl };
}

test("Biggest Streak persists via localStorage, sanitizes corrupted values, and migrates legacy stats", () => {
  const ls = makeFakeLocalStorage();
  const storeA = streakApi.createStreakStore({ localStorage: ls });
  assert.equal(storeA.kind, "local");
  assert.equal(storeA.load(), 0);

  // Monotonic updates & non-record protection
  assert.deepEqual(storeA.sync(4), { biggestStreak: 4, previousBest: 0, isNewRecord: true, storageKind: "local" });
  assert.deepEqual(storeA.sync(2), { biggestStreak: 4, previousBest: 4, isNewRecord: false, storageKind: "local" });
  assert.deepEqual(storeA.sync(-5), { biggestStreak: 4, previousBest: 4, isNewRecord: false, storageKind: "local" });
  assert.deepEqual(storeA.sync(Number.NaN), { biggestStreak: 4, previousBest: 4, isNewRecord: false, storageKind: "local" });
  assert.deepEqual(storeA.sync(9), { biggestStreak: 9, previousBest: 4, isNewRecord: true, storageKind: "local" });
  assert.equal(ls.getItem(streakApi.STREAK_KEY), "9");

  // Reload simulation reads persisted record
  const storeB = streakApi.createStreakStore({ localStorage: ls });
  assert.equal(storeB.load(), 9);

  // Legacy migration from hindsight_stats_v1
  const legacyLs = makeFakeLocalStorage({
    [streakApi.LEGACY_STATS_KEY]: JSON.stringify({
      "daily:5": { solved: 2, bestMoves: 7, bestStreak: 6 },
      "practice:7": { solved: 1, bestMoves: 12, bestStreak: 11 },
    }),
  });
  const migrated = streakApi.createStreakStore({ localStorage: legacyLs });
  assert.equal(migrated.load(), 11);

  // Corrupted storage degrades cleanly to 0
  const corruptLs = makeFakeLocalStorage({
    [streakApi.STREAK_KEY]: "not-a-number",
    [streakApi.LEGACY_STATS_KEY]: "[invalid",
  });
  assert.equal(streakApi.createStreakStore({ localStorage: corruptLs }).load(), 0);
});

test("Biggest Streak gracefully falls back to in-memory storage when localStorage is blocked or full", () => {
  // Missing localStorage
  const missingStore = streakApi.createStreakStore({});
  assert.equal(missingStore.kind, "memory");
  assert.equal(missingStore.sync(5).biggestStreak, 5);
  assert.equal(missingStore.load(), 5);

  // Throwing getter (Safari private mode / restricted iframe)
  const blockedWin = {};
  Object.defineProperty(blockedWin, "localStorage", {
    get() { throw new Error("SecurityError"); },
  });
  const blockedStore = streakApi.createStreakStore(blockedWin);
  assert.equal(blockedStore.kind, "memory");
  assert.deepEqual(blockedStore.sync(7), { biggestStreak: 7, previousBest: 0, isNewRecord: true, storageKind: "memory" });
  assert.equal(blockedStore.load(), 7);

  // Mid-session QuotaExceededError seamlessly degrades to memory without throwing
  const quotaLs = makeFakeLocalStorage();
  const store = streakApi.createStreakStore({ localStorage: quotaLs });
  assert.equal(store.kind, "local");
  assert.equal(store.sync(3).biggestStreak, 3);
  quotaLs.setThrowOnSet(true);
  const res = store.sync(6);
  assert.equal(res.biggestStreak, 6);
  assert.equal(res.isNewRecord, true);
  assert.equal(res.storageKind, "memory");
  assert.equal(store.load(), 6);
});

test("Wordle-style ShareCopyButton handles copied state, calm timer reset, fallback reveal, and reset()", async () => {
  const button = makeDomNode("button", "share-btn");
  const statusEl = makeDomNode("span", "share-msg");
  const fallbackBox = makeDomNode("div", "share-fallback");
  fallbackBox.hidden = true;
  const fallbackText = makeDomNode("textarea", "share-fallback-text");

  const timers = new Map();
  let nextId = 1;
  const fakeWin = {
    navigator: {},
    setTimeout: (fn, ms) => { const id = nextId++; timers.set(id, { fn, ms }); return id; },
    clearTimeout: id => { timers.delete(id); },
  };

  let shouldCopy = true;
  let copiedValue = "";
  const shareText = "Hindsight is 2020 · Daily 2026-12-15 · 5×5\nMoves: 7/7 · Best Streak: 7 · Voids: 0\nBiggest Streak: 12\n🟩🟩🟩🟩🟩🟩👑\nhindsightis2020.us";
  const ctl = shareCopyApi.createShareCopyButton({
    button,
    statusEl,
    fallbackBox,
    fallbackText,
    getText: () => shareText,
    copyFn: async text => { if (!shouldCopy) return false; copiedValue = text; return true; },
    win: fakeWin,
    doc: null,
    resetMs: 2400,
  });

  assert.equal(ctl.getCopyState(), "idle");
  assert.equal(button.textContent, "Copy Share Card");

  // Happy path: copied + calm timer reset
  const okRes = await ctl.trigger();
  assert.equal(okRes.ok, true);
  assert.equal(copiedValue, shareText);
  assert.equal(ctl.getCopyState(), "copied");
  assert.equal(button.getAttribute("data-copy-state"), "copied");
  assert.equal(button.textContent, "✓ Copied!");
  assert.equal(fallbackBox.hidden, true);
  assert.ok(statusEl.textContent.includes("copied"));
  assert.equal(timers.size, 1);

  // Fire auto-reset timer -> calm return to idle
  for (const { fn } of timers.values()) fn();
  assert.equal(ctl.getCopyState(), "idle");
  assert.equal(button.textContent, "Copy Share Card");

  // Fallback path: clipboard unavailable -> reveals selectable textarea
  shouldCopy = false;
  const failRes = await ctl.trigger();
  assert.equal(failRes.ok, false);
  assert.equal(ctl.getCopyState(), "fallback");
  assert.equal(button.getAttribute("data-copy-state"), "fallback");
  assert.equal(button.textContent, "Select & Copy Below");
  assert.equal(fallbackBox.hidden, false);
  assert.equal(fallbackText.value, shareText);
  assert.equal(fallbackText.wasFocused(), true);
  assert.equal(fallbackText.wasSelected(), true);

  // Reset clears fallback and restores idle cleanly
  ctl.reset();
  assert.equal(ctl.getCopyState(), "idle");
  assert.equal(fallbackBox.hidden, true);
  assert.equal(fallbackText.value, "");
  assert.equal(statusEl.textContent, "");
});

test("ShareCopyButton cancels stale async completions on reset() and rapid re-trigger", async () => {
  const deferred = () => {
    let resolve, reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  };

  const button = makeDomNode("button", "share-btn");
  const statusEl = makeDomNode("span", "share-msg");
  const fallbackBox = makeDomNode("div", "share-fallback");
  fallbackBox.hidden = true;
  const fallbackText = makeDomNode("textarea", "share-fallback-text");

  const timers = new Map();
  let nextId = 1;
  const fakeWin = {
    navigator: {},
    setTimeout: (fn, ms) => { const id = nextId++; timers.set(id, { fn, ms }); return id; },
    clearTimeout: () => {},
  };

  const queue = [];
  const ctl = shareCopyApi.createShareCopyButton({
    button,
    statusEl,
    fallbackBox,
    fallbackText,
    getText: () => "Hindsight is 2020 · Daily 2026-12-15 · 5×5\nMoves: 7/7\n🟩\nhindsightis2020.us",
    copyFn: () => {
      const d = deferred();
      queue.push(d);
      return d.promise;
    },
    win: fakeWin,
    doc: null,
    resetMs: 2400,
  });

  // 1) reset() before pending resolve(true) keeps state idle
  const pendingOk = ctl.trigger();
  ctl.reset();
  queue[0].resolve(true);
  const res0 = await pendingOk;
  assert.equal(res0.stale, true);
  assert.equal(res0.ok, false);
  assert.equal(ctl.getCopyState(), "idle");
  assert.equal(button.getAttribute("data-copy-state"), "idle");
  assert.equal(button.textContent, "Copy Share Card");
  assert.equal(statusEl.textContent, "");
  assert.equal(fallbackBox.hidden, true);
  assert.equal(timers.size, 0);

  // 2) reset() before pending reject keeps fallback hidden
  const pendingReject = ctl.trigger();
  ctl.reset();
  queue[1].reject(new Error("clipboard blocked"));
  const res1 = await pendingReject;
  assert.equal(res1.stale, true);
  assert.equal(ctl.getCopyState(), "idle");
  assert.equal(fallbackBox.hidden, true);
  assert.equal(statusEl.textContent, "");

  // 3) Rapid re-trigger: slow failure must not overwrite fast success
  const slowFail = ctl.trigger();
  const fastWin = ctl.trigger();
  queue[3].resolve(true);
  const winRes = await fastWin;
  assert.equal(winRes.ok, true);
  assert.equal(ctl.getCopyState(), "copied");

  queue[2].reject(new Error("stale failure"));
  const staleFailRes = await slowFail;
  assert.equal(staleFailRes.stale, true);
  assert.equal(ctl.getCopyState(), "copied");
  assert.equal(button.getAttribute("data-copy-state"), "copied");
  assert.equal(button.textContent, "✓ Copied!");
  assert.equal(fallbackBox.hidden, true);
  assert.ok(statusEl.textContent.includes("copied"));

  // 4) Stale timer callback + rapid re-trigger reverse: slow success must not overwrite newer fallback
  const timerId1 = [...timers.keys()][0];
  const pSlowOk = ctl.trigger();
  const pFastFail = ctl.trigger();
  timers.get(timerId1).fn();
  assert.equal(ctl.getCopyState(), "copied");

  queue[5].resolve(false);
  const fastFailRes = await pFastFail;
  assert.equal(fastFailRes.ok, false);
  assert.equal(ctl.getCopyState(), "fallback");
  assert.equal(fallbackBox.hidden, false);

  const timerCountBefore = timers.size;
  queue[4].resolve(true);
  const slowOkRes = await pSlowOk;
  assert.equal(slowOkRes.stale, true);
  assert.equal(ctl.getCopyState(), "fallback");
  assert.equal(fallbackBox.hidden, false);
  assert.equal(timers.size, timerCountBefore);
});

test("fallbackText.rows scales 5..10 for 9x9 multi-row share cards and buildShareCard sanitizes malformed inputs", async () => {
  const maze9 = mazeApi.generateMaze(9, "daily:2026-12-15:9");
  let state9 = gameApi.createGame(maze9);
  for (let i = 0; i < maze9.path.length; i += 1) {
    if (i > 0 && i < maze9.path.length - 1) {
      const adjVoid = mazeApi.orthoNeighbors(9, maze9.path[i - 1]).find(nb => !state9.pathSet.has(nb) && gameApi.canReveal(state9, nb));
      if (adjVoid !== undefined) state9 = gameApi.revealCell(state9, adjVoid).state;
    }
    state9 = gameApi.revealCell(state9, maze9.path[i]).state;
  }
  const card9 = shareApi.buildShareCard(state9, { mode: "daily", dateKey: "2026-12-15", biggestStreak: 25, isNewRecord: true });
  const lines9 = card9.split("\n").length;
  assert.ok(lines9 >= 6 && lines9 <= 10, `Expected 9x9 card to have 6..10 lines, got ${lines9}`);

  let activeCard = "short\ncard\nonly";
  const fallbackBox = makeDomNode("div", "share-fallback");
  fallbackBox.hidden = true;
  const fallbackText = makeDomNode("textarea", "share-fallback-text");
  const ctl = shareCopyApi.createShareCopyButton({
    button: makeDomNode("button", "share-btn"),
    statusEl: makeDomNode("span", "share-msg"),
    fallbackBox,
    fallbackText,
    getText: () => activeCard,
    copyFn: async () => false,
    win: { navigator: {} },
    doc: null,
  });

  await ctl.trigger();
  assert.equal(fallbackText.rows, 5);

  activeCard = card9;
  await ctl.trigger();
  assert.equal(fallbackText.rows, lines9);

  activeCard = Array.from({ length: 14 }, (_, i) => `row-${i}`).join("\n");
  await ctl.trigger();
  assert.equal(fallbackText.rows, 10);

  // Read-only rows property is guarded without throwing
  const roText = { value: "" };
  Object.defineProperty(roText, "rows", { get: () => 5 });
  const roCtl = shareCopyApi.createShareCopyButton({
    fallbackBox: makeDomNode("div"),
    fallbackText: roText,
    getText: () => card9,
    copyFn: async () => false,
    win: { navigator: {} },
    doc: null,
  });
  const roRes = await roCtl.trigger();
  assert.equal(roRes.ok, false);
  assert.equal(roText.value, card9);

  // Malformed numeric fields sanitize cleanly without NaN, negatives, or seed/path leaks
  const malformed = shareApi.buildShareCard(
    {
      size: -3,
      moves: Number.NaN,
      par: -10,
      voidHits: 1.5,
      bestStreak: -2,
      history: ["path", "win"],
      seed: "secret:seed:9",
      path: [20, 21, 16],
    },
    { mode: "daily", dateKey: "2026-12-15", biggestStreak: -7 },
  );
  assert.ok(malformed.includes("5×5"));
  assert.ok(malformed.includes("Moves: 0/0 · Best Streak: 0 · Voids: 0"));
  assert.equal(malformed.includes("NaN"), false);
  assert.equal(malformed.includes("secret:seed:9"), false);
  assert.equal(malformed.includes("[20,21,16]"), false);

  const zeroSizeCard = shareApi.buildShareCard({ size: 0, moves: Infinity, par: "7", voidHits: -1 }, { mode: "practice" });
  assert.ok(zeroSizeCard.includes("Practice · 5×5"));
  assert.ok(zeroSizeCard.includes("Moves: 0/0 · Best Streak: 0 · Voids: 0"));

  const nullCard = shareApi.buildShareCard(null, null);
  assert.ok(nullCard.includes("Daily UTC · 5×5"));
  assert.ok(nullCard.includes("Moves: 0/0 · Best Streak: 0 · Voids: 0"));
});

test("spoiler-free share card includes Biggest Streak without leaking maze seed or path indices", () => {
  const maze = mazeApi.generateMaze(5, "daily:2026-12-15:5");
  let state = gameApi.createGame(maze);
  for (const idx of maze.path) state = gameApi.revealCell(state, idx).state;

  const card = shareApi.buildShareCard(state, { mode: "daily", dateKey: "2026-12-15", biggestStreak: 14, isNewRecord: true });
  assert.ok(card.includes("Biggest Streak: 14 (New Record!)"));
  assert.ok(card.includes(`Best Streak: ${state.bestStreak}`));
  assert.equal(card.includes("daily:2026-12-15:5"), false);
  assert.equal(card.includes(JSON.stringify(maze.path)), false);
});

test("end-to-end app persists Biggest Streak across puzzles/reloads and wires ShareCopyButton", async () => {
  const ls = makeFakeLocalStorage();
  let clipboardText = "";
  const winOpts = {
    localStorage: ls,
    navigator: { clipboard: { writeText: async t => { clipboardText = t; } } },
    setTimeout: () => 1,
    clearTimeout: () => {},
  };

  const session1 = bootAppInVm(winOpts);
  const path1 = session1.ctl.getState().path.slice();
  const cells1 = session1.byId.get("maze-grid")._cells;
  for (const idx of path1) cells1[idx].click();

  assert.equal(session1.ctl.getBiggestStreak(), path1.length);
  assert.equal(session1.byId.get("stat-best").textContent, String(path1.length));
  assert.equal(session1.byId.get("stat-biggest-card").dataset.record, "true");
  assert.ok(session1.byId.get("win-summary").textContent.includes(`New biggest streak ${path1.length}!`));

  // Trigger ShareCopyButton via click and wait a microtask
  session1.byId.get("share-btn").click();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(clipboardText.includes(`Biggest Streak: ${path1.length} (New Record!)`));
  assert.equal(session1.byId.get("share-btn").dataset.copyState, "copied");

  // Switching to Practice resets ShareCopyButton & keeps Biggest Streak intact
  session1.modeBtns[1].click();
  assert.equal(session1.byId.get("stat-best").textContent, String(path1.length));
  assert.equal(session1.byId.get("share-btn").dataset.copyState, "idle");
  assert.equal(session1.byId.get("stat-biggest-card").dataset.record, "false");

  // Fresh reload retains Biggest Streak from localStorage
  const session2 = bootAppInVm({ localStorage: ls, navigator: {} });
  assert.equal(session2.ctl.getBiggestStreak(), path1.length);
  assert.equal(session2.byId.get("stat-best").textContent, String(path1.length));

  // Clipboard-unavailable session reveals selectable fallback textarea & persists streak in memory
  const blockedWin = { navigator: {} };
  Object.defineProperty(blockedWin, "localStorage", { get() { throw new Error("SecurityError"); } });
  const session3 = bootAppInVm(blockedWin);
  const path3 = session3.ctl.getState().path.slice();
  const cells3 = session3.byId.get("maze-grid")._cells;
  for (const idx of path3) cells3[idx].click();
  session3.byId.get("share-btn").click();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(session3.byId.get("share-btn").dataset.copyState, "fallback");
  assert.equal(session3.byId.get("share-fallback").hidden, false);
  assert.ok(session3.byId.get("share-fallback-text").value.includes(`Biggest Streak: ${path3.length}`));
  session3.modeBtns[1].click();
  assert.equal(session3.ctl.getBiggestStreak(), path3.length);
  assert.equal(session3.byId.get("share-fallback").hidden, true);
});

test("WCAG AAA contrast (>= 7.0:1) holds across all three themes and HTML wiring is clean", () => {
  const hexToLum = hex => {
    const n = Number.parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (fg, bg) => {
    const l1 = hexToLum(fg), l2 = hexToLum(bg);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  };

  const css = readRepo("themes.css");
  const blocks = [...css.matchAll(/html\[data-theme="([^"]+)"\]\s*\{([^}]+)\}/g)];
  assert.equal(blocks.length, 3);
  for (const [, themeName, body] of blocks) {
    const vars = Object.fromEntries([...body.matchAll(/(--[a-z-]+):\s*(#[0-9a-fA-F]{6});/g)].map(m => [m[1], m[2]]));
    const pairs = [
      ["--ink", "--bg"],
      ["--ink", "--card"],
      ["--ink", "--start-soft"],
      ["--ink", "--hover"],
      ["--muted", "--bg"],
      ["--muted", "--card"],
      ["--fog-ink", "--fog-bg"],
      ["--void-ink", "--void-bg"],
      ["--path-ink", "--path-bg"],
      ["--finish-ink", "--path-bg"],
      ["--accent-ink", "--accent"],
      ["--start-ink", "--start-soft"],
      ["--copied-ink", "--copied-bg"],
    ];
    for (const [fg, bg] of pairs) {
      assert.ok(vars[fg] && vars[bg], `Missing ${fg} or ${bg} in ${themeName}`);
      const ratio = contrast(vars[fg], vars[bg]);
      assert.ok(ratio >= 7.0, `${themeName} ${fg} on ${bg} contrast ${ratio.toFixed(2)} < 7.0 (WCAG AAA)`);
    }
  }

  const html = readRepo("index.html");
  assert.ok(html.includes("./share-copy.css?v=1"));
  assert.ok(html.includes("./streak-store.js?v=1"));
  assert.ok(html.includes("./share-copy.js?v=1"));
  assert.ok(html.includes("Biggest Streak"));
  assert.ok(html.includes('id="share-fallback"'));
  assert.ok(html.includes("data-no-persist"));
  assert.ok(html.includes("© 2026 aThousandCarets, LLC. All rights reserved."));
  assert.ok(html.includes('data-atomic'));

  const styles = readRepo("styles.css");
  assert.match(styles, /\.btn,\s*\.seg button\s*\{[^}]*min-height:\s*40px;/);
  assert.match(styles, /h1,\s*h2,\s*h3,\s*h4\s*\{\s*text-wrap:\s*balance;\s*\}/);
  assert.match(styles, /p,\s*li\s*\{\s*text-wrap:\s*pretty;\s*\}/);
  assert.match(styles, /\.atomic,\s*\[data-atomic\]\s*\{\s*white-space:\s*nowrap;\s*\}/);
  assert.match(styles, /@media\s*\(max-width:\s*359px\)\s*\{\s*\.foot\s+\.atomic,\s*h1\.atomic\s*\{\s*white-space:\s*normal;\s*overflow-wrap:\s*break-word;\s*\}\s*\}/);
  assert.match(styles, /@media\s*\(max-width:\s*260px\)\s*\{[^}]*\.atomic,\s*\[data-atomic\]\s*\{[^}]*white-space:\s*normal;[^}]*overflow-wrap:\s*anywhere;/);

  const shareCopyCss = readRepo("share-copy.css");
  assert.match(shareCopyCss, /@media\s*\(max-width:\s*440px\)\s*\{[^}]*\.share-copy-btn\s*\{[^}]*width:\s*100%;/);
  assert.match(shareCopyCss, /@media\s*\(max-width:\s*260px\)\s*\{[^}]*\.share-copy-btn\s*\{[^}]*min-width:\s*0;/);
});
