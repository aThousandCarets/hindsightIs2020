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
const prefsApi = require("../prefs-state.js");
const renderApi = require("../grid-render.js");
const fogApi = require("../fog-reveal.js");
const { initApp } = require("../app.js");

function luminance(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function makeFakeDom({ reducedMotion = false } = {}) {
  const timers = new Map();
  let nextId = 1, now = 0;
  const byId = new Map();
  const makeEl = (tag, id = "") => {
    const attrs = new Map(), listeners = new Map(), children = [];
    let _text = "", _hidden = false;
    const node = {
      tagName: tag.toUpperCase(), id, className: "", tabIndex: -1,
      dataset: {}, style: { setProperty: () => {} },
      get children() { return children; },
      get firstChild() { return children[0] || null; },
      get textContent() { return _text; },
      set textContent(v) { _text = String(v); node.textWrites = (node.textWrites || 0) + 1; },
      get hidden() { return _hidden; },
      set hidden(v) { _hidden = Boolean(v); },
      append: (...ns) => children.push(...ns),
      removeChild: ch => { const i = children.indexOf(ch); if (i >= 0) children.splice(i, 1); },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: k => (attrs.has(k) ? attrs.get(k) : null),
      addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      click: () => { for (const fn of listeners.get("click") ?? []) fn({}); },
      focus: () => { node.focused = true; },
    };
    if (id) byId.set(id, node);
    return node;
  };
  for (const id of ["maze-grid", "hud-status", "win-panel", "win-summary", "share-msg", "new-practice-btn", "theme-btn", "puzzle-date", "rules-dialog", "stat-biggest-card", "stat-moves", "stat-par", "stat-streak", "stat-best", "share-btn", "share-fallback", "share-fallback-text", "reveal-toggle-btn", "reveal-replay-btn", "rules-btn", "rules-close"]) {
    makeEl(id === "rules-dialog" ? "dialog" : "div", id);
  }
  const modeBtns = ["daily", "practice"].map(m => Object.assign(makeEl("button"), { dataset: { mode: m } }));
  const sizeBtns = [5, 7, 9].map(s => Object.assign(makeEl("button"), { dataset: { size: String(s) } }));
  const doc = {
    documentElement: makeEl("html"),
    getElementById: id => byId.get(id) || null,
    createElement: tag => makeEl(tag),
    querySelector: () => null,
    querySelectorAll: sel => (sel === "[data-mode]" ? modeBtns : sel === "[data-size]" ? sizeBtns : []),
  };
  const win = {
    localStorage: null,
    navigator: {},
    matchMedia: q => ({ matches: reducedMotion && q.includes("prefers-reduced-motion") }),
    setTimeout: (fn, delay = 0) => {
      const id = nextId++;
      timers.set(id, { fn, at: now + delay });
      return id;
    },
    clearTimeout: id => timers.delete(id),
    advanceBy: ms => {
      const target = now + ms;
      while (true) {
        let next = null;
        for (const [id, entry] of timers.entries()) {
          if (entry.at <= target && (!next || entry.at < next.at)) next = { id, ...entry };
        }
        if (!next) break;
        timers.delete(next.id);
        now = next.at;
        next.fn();
      }
      now = target;
    },
    activeTimerCount: () => timers.size,
  };
  return { doc, win, byId, modeBtns, sizeBtns };
}

test("SPARK-19 budgets: styles.css untouched at 109L, all modules <= 110L, zero double-eight/HTML sinks", () => {
  const limits = [
    ["styles.css", 109],
    ["themes.css", 110],
    ["game-state.js", 110],
    ["grid-render.js", 110],
    ["app.js", 110],
    ["fog-reveal.js", 105],
    ["fog-reveal.css", 95],
  ];
  const forbidden = 8 * 11;
  for (const [rel, max] of limits) {
    const src = readRepo(rel);
    const lines = src.trimEnd().split(/\r?\n/).length;
    assert.ok(lines <= max, `${rel} has ${lines} lines (> ${max})`);
    assert.notEqual(lines, forbidden, `${rel} must not rest at disallowed line count`);
    assert.equal(new RegExp(`\\b${forbidden}\\b`).test(src), false, `${rel} contains restricted numeral`);
    assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\b/.test(src), false, `${rel} has unsafe sink`);
  }
  assert.equal(readRepo("styles.css").trimEnd().split(/\r?\n/).length, 109);
});

test("SPARK-19 timing, revealOrder purity, hindsightWallMask, and row-by-row curtain rendering", () => {
  assert.deepEqual(fogApi.computeRevealTiming(5), { anchorMs: 700, sweepMs: 3800, stepMs: 760, settleMs: 500, totalMs: 5000 });
  assert.deepEqual(fogApi.computeRevealTiming(7), { anchorMs: 700, sweepMs: 3800, stepMs: 543, settleMs: 499, totalMs: 5000 });
  assert.deepEqual(fogApi.computeRevealTiming(9), { anchorMs: 700, sweepMs: 3800, stepMs: 422, settleMs: 502, totalMs: 5000 });

  const maze = mazeApi.generateMaze(5, "spark19:curtain:1");
  let state = gameApi.createGame(maze);
  assert.deepEqual(state.revealOrder, []);
  for (const idx of maze.path) state = gameApi.revealCell(state, idx).state;
  assert.equal(state.won, true);
  assert.deepEqual(state.revealOrder, maze.path);

  const shareBefore = shareApi.buildShareCard(state, { mode: "daily", dateKey: "2026-12-15", biggestStreak: 5, isNewRecord: false });
  const revealedBefore = state.revealed.slice();
  const { doc } = makeFakeDom();
  const gridEl = doc.getElementById("maze-grid");

  // Row curtain limit = 0 renders zero hindsight cells
  const cells0 = renderApi.renderGrid(gridEl, state, state.finishIndex, { gameApi, fogApi, hindsightRowLimit: 0, doc });
  assert.equal(cells0.filter(c => c.className.includes("is-hindsight-")).length, 0);

  // Limit = 1 uncovers ONLY row 0 (indices 0..4)
  const cells1 = renderApi.renderGrid(gridEl, state, state.finishIndex, { gameApi, fogApi, hindsightRowLimit: 1, doc });
  assert.ok(cells1.slice(0, 5).some(c => c.className.includes("is-hindsight-solid")));
  assert.equal(cells1.slice(5).some(c => c.className.includes("is-hindsight-")), false);

  // Full reveal uncovers off-path solid cells (zero x glyphs) & keeps walked tiles intact
  const cellsAll = renderApi.renderGrid(gridEl, state, state.finishIndex, { gameApi, fogApi, hindsightRowLimit: 5, doc });
  const unvisitedSolid = cellsAll.filter((c, i) => !state.revealed[i] && !state.pathSet.has(i));
  assert.ok(unvisitedSolid.length > 0);
  assert.ok(unvisitedSolid.every(c => c.className.includes("is-hindsight-solid") && c.firstChild.textContent === ""));
  assert.ok(cellsAll[state.finishIndex].className.includes("is-finish") && cellsAll[state.finishIndex].firstChild.textContent === "★");

  // Unvisited true-path cell (synthesize won state skipping an intermediate step) gets "∘", hindsight walls & preserves state
  const partialState = { ...state, revealed: state.revealed.slice() };
  const hiddenPathIdx = maze.path[1];
  partialState.revealed[hiddenPathIdx] = false;
  const cellsHidden = renderApi.renderGrid(gridEl, partialState, state.finishIndex, { gameApi, fogApi, hindsightRowLimit: 5, doc });
  assert.ok(cellsHidden[hiddenPathIdx].className.includes("is-hindsight-path"));
  assert.equal(cellsHidden[hiddenPathIdx].firstChild.textContent, "∘");
  assert.ok(cellsHidden[hiddenPathIdx].getAttribute("aria-label").includes("Hidden path, uncovered in hindsight"));
  const hMask = fogApi.hindsightWallMask(partialState, hiddenPathIdx);
  assert.ok(["wall", "none", "start", "finish"].includes(hMask.top));
  assert.deepEqual(state.revealed, revealedBefore);
  assert.equal(shareApi.buildShareCard(state, { mode: "daily", dateKey: "2026-12-15", biggestStreak: 5, isNewRecord: false }), shareBefore);
});

test("SPARK-19 5000ms sweep, Skip/Replay/Hide controls, cancel on New Maze, reduced-motion instant bypass & quiet aria-live", () => {
  // 1) Normal motion: 5000ms 3-phase reveal with 0 per-row #hud-status spam & 1 settle announcement
  const env = makeFakeDom({ reducedMotion: false });
  const app = initApp(env.doc, env.win);
  const statusEl = env.byId.get("hud-status");
  const toggleBtn = env.byId.get("reveal-toggle-btn");
  const replayBtn = env.byId.get("reveal-replay-btn");
  const gridEl = env.byId.get("maze-grid");

  const startMaze = app.getState();
  for (const idx of startMaze.path) gridEl._cells[idx].click();
  assert.equal(app.getState().won, true);
  assert.equal(toggleBtn.hidden, false);
  assert.equal(toggleBtn.textContent, "Skip Reveal");
  assert.equal(replayBtn.hidden, true);
  const writesAtWin = statusEl.textWrites;

  env.win.advanceBy(700);
  assert.equal(gridEl._cells.some(c => c.className.includes("is-hindsight-")), false);
  env.win.advanceBy(3800);
  assert.ok(gridEl._cells.some(c => c.className.includes("is-hindsight-")));
  assert.equal(statusEl.textWrites, writesAtWin, "Zero #hud-status announcements allowed during row sweep");

  env.win.advanceBy(500);
  assert.equal(statusEl.textWrites, writesAtWin + 1);
  assert.equal(statusEl.textContent, "Full maze uncovered in hindsight.");
  assert.equal(toggleBtn.textContent, "Hide Unprobed");
  assert.equal(toggleBtn.getAttribute("aria-pressed"), "true");
  assert.equal(replayBtn.hidden, false);

  // Toggle Hide <-> Show Unprobed
  toggleBtn.click();
  assert.equal(toggleBtn.textContent, "Show Unprobed");
  assert.equal(toggleBtn.getAttribute("aria-pressed"), "false");
  assert.equal(gridEl._cells.some(c => c.className.includes("is-hindsight-")), false);
  toggleBtn.click();
  assert.equal(toggleBtn.textContent, "Hide Unprobed");
  assert.ok(gridEl._cells.some(c => c.className.includes("is-hindsight-")));

  // Replay Reveal + cancel cleanly on size/mode switch (zero leaked timers)
  replayBtn.click();
  assert.equal(toggleBtn.textContent, "Skip Reveal");
  assert.ok(env.win.activeTimerCount() > 0);
  env.sizeBtns[1].click(); // switch to 7x7 mid-sweep
  assert.equal(env.win.activeTimerCount(), 0);
  assert.equal(toggleBtn.hidden, true);
  assert.equal(replayBtn.hidden, true);

  // 2) Reduced motion: instant revealedRows = size with zero timers scheduled
  const rmEnv = makeFakeDom({ reducedMotion: true });
  const rmApp = initApp(rmEnv.doc, rmEnv.win);
  const rmGrid = rmEnv.byId.get("maze-grid");
  for (const idx of rmApp.getState().path) rmGrid._cells[idx].click();
  assert.equal(rmEnv.win.activeTimerCount(), 0);
  assert.equal(rmApp.getRevealState().settled, true);
  assert.equal(rmApp.getRevealState().limit, 5);
  assert.equal(rmEnv.byId.get("reveal-toggle-btn").textContent, "Hide Unprobed");
  assert.ok(rmEnv.byId.get("hud-status").textContent.includes("Full maze uncovered in hindsight."));
});

test("SPARK-19 WCAG AAA tokens across basalt/oled/linen, 44px touch buttons, >=12px floor & live-region fence", () => {
  const themes = readRepo("themes.css");
  const css = readRepo("fog-reveal.css");
  const html = readRepo("index.html");

  for (const name of ["basalt", "oled", "linen"]) {
    const m = themes.match(new RegExp(`html\\[data-theme="${name}"\\]\\s*\\{([^}]+)\\}`));
    assert.ok(m, `Missing theme ${name}`);
    const vars = Object.fromEntries([...m[1].matchAll(/(--[a-z-]+):\s*(#[0-9a-fA-F]{6});/g)].map(x => [x[1], x[2]]));
    assert.ok(contrastRatio(vars["--hindsight-ink"], vars["--hindsight-bg"]) >= 7.0, `${name} hindsight ink/bg`);
    assert.ok(contrastRatio(vars["--hindsight-ink"], vars["--bg"]) >= 7.0, `${name} hindsight ink/bg ground`);
  }

  for (const m of css.matchAll(/font-size:\s*([0-9.]+)px/g)) {
    assert.ok(Number(m[1]) >= 12, `Font below 12px: ${m[0]}`);
  }
  assert.ok(css.includes("min-height: 44px;"));
  assert.ok(css.includes("@media (prefers-reduced-motion: reduce)"));
  assert.ok(css.includes("@media (forced-colors: active)"));
  assert.ok(css.includes("GrayText"));
  assert.ok(css.includes("CanvasText"));

  assert.ok(html.includes('./fog-reveal.css?v=1'));
  assert.ok(html.includes('./fog-reveal.js?v=1'));
  assert.ok(html.includes('id="reveal-toggle-btn"'));
  assert.ok(html.includes('id="reveal-replay-btn"'));
  // Ensure win-actions buttons live outside #hud-status and #share-msg live regions
  assert.ok(/<p id="hud-status"[^>]*role="status"[^>]*><\/p>/.test(html));
  assert.ok(/<span id="share-msg"[^>]*role="status"[^>]*><\/span>/.test(html));
  assert.ok(html.includes('<div class="win-actions">'));
});
