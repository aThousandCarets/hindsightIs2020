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

function hasTwoByTwoClump(size, pathSet) {
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const a = r * size + c;
      if (pathSet.has(a) && pathSet.has(a + 1) && pathSet.has(a + size) && pathSet.has(a + size + 1)) {
        return true;
      }
    }
  }
  return false;
}

test("100-seed solvability, continuity, bottom-to-top start/finish, and zero-2x2-clump proofs across 5x5, 7x7, 9x9", () => {
  for (const size of [5, 7, 9]) {
    for (let i = 0; i < 100; i += 1) {
      const seed = `proof:${size}:seed-${i}`;
      const maze = mazeApi.generateMaze(size, seed);
      const again = mazeApi.generateMaze(size, seed);
      assert.deepEqual(maze, again, `Non-deterministic maze for ${seed}`);

      const path = maze.path;
      const set = new Set(path);
      assert.equal(set.size, path.length, `Duplicate cell in ${seed}`);
      assert.equal(maze.startIndex, path[0]);
      assert.equal(maze.finishIndex, path[path.length - 1]);
      assert.equal(Math.floor(maze.startIndex / size), size - 1, `Start not on bottom row for ${seed}`);
      assert.equal(Math.floor(maze.finishIndex / size), 0, `Finish not on top row for ${seed}`);
      assert.ok(maze.par >= path.length, `Par below path length for ${seed}`);

      for (let k = 1; k < path.length; k += 1) {
        assert.equal(gameApi.isOrthogonalNeighbor(size, path[k - 1], path[k]), true, `Broken step at ${k} in ${seed}`);
      }
      assert.equal(hasTwoByTwoClump(size, set), false, `Found 2x2 clump in ${seed}`);

      // Verify chordless property: non-consecutive path cells never touch orthogonally
      for (let k = 0; k < path.length; k += 1) {
        const neighborsInPath = mazeApi.orthoNeighbors(size, path[k]).filter(nb => set.has(nb));
        const expected = (k === 0 || k === path.length - 1) ? 1 : 2;
        assert.equal(neighborsInPath.length, expected, `Chord/loop found at step ${k} in ${seed}`);
      }
    }
  }
});

test("daily UTC seed formatting and invalid size rejection", () => {
  const key = mazeApi.utcDateKey(new Date("2026-04-09T23:59:59Z"));
  assert.equal(key, "2026-04-09");
  assert.equal(mazeApi.dailySeed(key, 7), "daily:2026-04-09:7");
  assert.throws(() => mazeApi.generateMaze(6, "bad"), RangeError);
});

test("adjacency enforcement, wall-hindsight visibility, streak/best-streak, and win detection", () => {
  const maze = mazeApi.generateMaze(5, "gameplay:deterministic:1");
  let state = gameApi.createGame(maze);

  // Move 1: null state guarded and only startIndex is allowed
  assert.equal(gameApi.canReveal(null, 0), false);
  const nonStart = maze.startIndex === 0 ? 1 : 0;
  assert.equal(gameApi.canReveal(state, nonStart), false);
  assert.equal(gameApi.revealCell(state, nonStart).outcome, "blocked");
  assert.equal(gameApi.canReveal(state, maze.startIndex), true);

  // Unrevealed cells have no visible walls
  assert.deepEqual(gameApi.cellWallMask(state, maze.startIndex), { top: "none", right: "none", bottom: "none", left: "none" });

  // Reveal Start
  let res = gameApi.revealCell(state, maze.startIndex);
  assert.equal(res.outcome, "path");
  state = res.state;
  assert.equal(state.moves, 1);
  assert.equal(state.streak, 1);
  assert.equal(state.bestStreak, 1);
  assert.equal(gameApi.canReveal(state, maze.startIndex), false);

  // Start cell shows bottom="start"; unrevealed adjacent void neighbor must NOT show a wall yet
  const startMaskBefore = gameApi.cellWallMask(state, maze.startIndex);
  assert.equal(startMaskBefore.bottom, "start");

  // Find a void cell orthogonally adjacent to startIndex (or along the path) to verify hindsight wall reveal
  const adjVoids = mazeApi.orthoNeighbors(5, maze.startIndex).filter(nb => !state.pathSet.has(nb));
  if (adjVoids.length > 0) {
    const voidIdx = adjVoids[0];
    const dir = voidIdx === maze.startIndex - 1 ? "left"
      : voidIdx === maze.startIndex + 1 ? "right"
      : voidIdx === maze.startIndex - 5 ? "top" : "bottom";
    assert.equal(startMaskBefore[dir], "none", "Wall toward unrevealed void must stay hidden");
    assert.equal(gameApi.canReveal(state, voidIdx), true);

    res = gameApi.revealCell(state, voidIdx);
    assert.equal(res.outcome, "void");
    state = res.state;
    assert.equal(state.streak, 0);
    assert.equal(state.bestStreak, 1);
    assert.equal(state.voidHits, 1);

    // Wall snaps into view in hindsight!
    const startMaskAfter = gameApi.cellWallMask(state, maze.startIndex);
    assert.equal(startMaskAfter[dir], "wall", "Wall toward revealed void must appear in hindsight");
    assert.deepEqual(gameApi.cellWallMask(state, voidIdx), { top: "none", right: "none", bottom: "none", left: "none" });

    // A fog cell adjacent ONLY to a revealed void (not to any revealed path) must stay blocked
    const voidOnlyNeighbors = mazeApi.orthoNeighbors(5, voidIdx).filter(
      nb => !state.revealed[nb] && !mazeApi.orthoNeighbors(5, nb).some(p => state.revealed[p] && state.pathSet.has(p)),
    );
    for (const blockedNb of voidOnlyNeighbors) {
      assert.equal(gameApi.canReveal(state, blockedNb), false);
    }
  }

  // Walk remaining path to Finish
  for (let i = 1; i < maze.path.length; i += 1) {
    const step = maze.path[i];
    assert.equal(gameApi.canReveal(state, step), true);
    res = gameApi.revealCell(state, step);
    state = res.state;
    assert.equal(res.outcome, i === maze.path.length - 1 ? "win" : "path");
  }
  assert.equal(state.won, true);
  assert.equal(state.bestStreak >= maze.path.length - 1, true);
  assert.equal(gameApi.cellWallMask(state, maze.finishIndex).top, "finish");

  // No further moves after win
  for (let idx = 0; idx < 25; idx += 1) {
    assert.equal(gameApi.canReveal(state, idx), false);
  }
});

test("spoiler-free share card format and clipboard copy", async () => {
  const maze = mazeApi.generateMaze(5, "daily:2026-04-09:5");
  let state = gameApi.createGame(maze);
  for (const idx of maze.path) state = gameApi.revealCell(state, idx).state;

  const card = shareApi.buildShareCard(state, { mode: "daily", dateKey: "2026-04-09" });
  assert.ok(card.includes("Hindsight is 2020 · Daily 2026-04-09 · 5×5"));
  assert.ok(card.includes(`Moves: ${state.moves}/${state.par}`));
  assert.ok(card.includes(`Best Streak: ${state.bestStreak}`));
  assert.ok(card.includes("hindsightis2020.us"));
  assert.ok(card.includes("👑"));
  assert.equal(card.includes("daily:2026-04-09:5"), false, "Share card must not leak seed string");

  let copied = "";
  const ok = await shareApi.copyShareText(card, { clipboard: { writeText: async t => { copied = t; } } }, null);
  assert.equal(ok, true);
  assert.equal(copied, card);
});

test("keyboard navigation, accessible grid renderer without HTML sinks, themes, and reduced-motion haptics", () => {
  assert.equal(renderApi.nextGridIndex(5, 12, "ArrowUp"), 7);
  assert.equal(renderApi.nextGridIndex(5, 12, "w"), 7);
  assert.equal(renderApi.nextGridIndex(5, 12, "S"), 17);
  assert.equal(renderApi.nextGridIndex(5, 12, "a"), 11);
  assert.equal(renderApi.nextGridIndex(5, 12, "ArrowRight"), 13);
  assert.equal(renderApi.nextGridIndex(5, 12, "Home"), 10);
  assert.equal(renderApi.nextGridIndex(5, 12, "End"), 14);
  assert.equal(renderApi.nextGridIndex(5, 0, "ArrowUp"), 0);
  assert.equal(renderApi.nextGridIndex(5, 12, "Enter"), null);

  // Minimal DOM mock forbidding innerHTML
  const makeNode = tag => {
    const attrs = new Map();
    const node = {
      tagName: tag.toUpperCase(),
      className: "",
      dataset: {},
      style: { setProperty: () => {} },
      children: [],
      get firstChild() { return node.children[0] || null; },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: k => attrs.get(k) ?? null,
      append: (...xs) => node.children.push(...xs),
      removeChild: x => { node.children = node.children.filter(c => c !== x); },
      addEventListener: () => {},
      textContent: "",
      tabIndex: -1,
    };
    Object.defineProperty(node, "innerHTML", {
      get() { throw new Error("HTML sink forbidden"); },
      set() { throw new Error("HTML sink forbidden"); },
    });
    return node;
  };
  const doc = { createElement: makeNode };
  const gridEl = makeNode("div");
  const maze = mazeApi.generateMaze(5, "render:test:1");
  const state = gameApi.createGame(maze);
  const cells = renderApi.renderGrid(gridEl, state, maze.startIndex, { gameApi, doc });
  assert.equal(cells.length, 25);
  assert.equal(cells[maze.startIndex].tabIndex, 0);
  assert.equal(cells[maze.startIndex].getAttribute("role"), "gridcell");
  assert.equal(cells[maze.startIndex].getAttribute("aria-disabled"), "false");
  assert.equal(cells[maze.startIndex].firstChild.textContent, "▲");

  // Theme cycling, array-guarded stats load, & reduced-motion haptic guard
  assert.deepEqual(prefsApi.loadBestStats({ getItem: () => "[]" }), {});
  assert.equal(prefsApi.nextThemeId("basalt"), "oled");
  assert.equal(prefsApi.nextThemeId("oled"), "linen");
  assert.equal(prefsApi.nextThemeId("linen"), "basalt");
  const vibCalls = [];
  const reducedWin = { matchMedia: () => ({ matches: true }), navigator: { vibrate: v => { vibCalls.push(v); return true; } } };
  const normalWin = { matchMedia: () => ({ matches: false }), navigator: { vibrate: v => { vibCalls.push(v); return true; } } };
  assert.equal(prefsApi.triggerHaptic("path", reducedWin), false);
  assert.equal(vibCalls.length, 0);
  assert.equal(prefsApi.triggerHaptic("win", normalWin), true);
  assert.equal(vibCalls.length, 1);
});

test("end-to-end app controller boots, solves maze, switches modes/sizes/themes cleanly", () => {
  const ctx = vm.createContext({ __HINDSIGHT_NO_AUTO__: true, globalThis: undefined });
  ctx.globalThis = ctx;
  ctx.window = ctx;
  for (const f of ["maze-gen.js", "game-state.js", "share-card.js", "prefs-state.js", "grid-render.js", "app.js"]) {
    vm.runInContext(readRepo(f), ctx, { filename: f });
  }
  const makeNode = (tag, id = "", dataset = {}) => {
    const attrs = new Map(), listeners = new Map();
    const n = {
      tagName: tag.toUpperCase(), id, dataset: { ...dataset }, className: "", hidden: false,
      style: { setProperty: () => {} }, children: [], textContent: "", tabIndex: -1,
      get firstChild() { return n.children[0] || null; },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: k => attrs.get(k) ?? null,
      append: (...xs) => n.children.push(...xs),
      removeChild: x => { n.children = n.children.filter(c => c !== x); },
      addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, []); listeners.get(t).push(fn); },
      click: () => { for (const fn of listeners.get("click") || []) fn(); },
      focus: () => {},
    };
    Object.defineProperty(n, "innerHTML", { get() { throw new Error("sink"); }, set() { throw new Error("sink"); } });
    return n;
  };
  const ids = ["maze-grid", "hud-status", "win-panel", "win-summary", "share-msg", "new-practice-btn",
    "theme-btn", "puzzle-date", "rules-dialog", "stat-moves", "stat-par", "stat-streak", "stat-best", "share-btn", "rules-btn", "rules-close"];
  const byId = new Map(ids.map(id => [id, makeNode("div", id)]));
  const modeBtns = [makeNode("button", "", { mode: "daily" }), makeNode("button", "", { mode: "practice" })];
  const sizeBtns = [makeNode("button", "", { size: "5" }), makeNode("button", "", { size: "7" }), makeNode("button", "", { size: "9" })];
  const doc = {
    documentElement: { dataset: {} },
    createElement: tag => makeNode(tag),
    getElementById: id => byId.get(id) || null,
    querySelector: () => null,
    querySelectorAll: sel => (sel === "[data-mode]" ? modeBtns : sel === "[data-size]" ? sizeBtns : []),
  };
  const ctl = ctx.HindsightApp.initApp(doc, ctx);
  assert.equal(ctl.getState().size, 5);
  assert.equal(byId.get("win-panel").hidden, true);

  // Play every step along the generated path to victory via cell clicks
  const pathSteps = ctl.getState().path.slice();
  const cells = byId.get("maze-grid")._cells;
  for (const idx of pathSteps) cells[idx].click();
  assert.equal(ctl.getState().won, true);
  assert.equal(byId.get("win-panel").hidden, false);

  // Switch to Practice + 7x7 + cycle Theme
  modeBtns[1].click();
  sizeBtns[1].click();
  byId.get("theme-btn").click();
  assert.equal(ctl.getState().size, 7);
  assert.equal(byId.get("new-practice-btn").hidden, false);
  assert.equal(doc.documentElement.dataset.theme, "oled");
});

test("static zero-HTML-sink, public copyright footer, CNAME, and compat-routes invariants hold", () => {
  assert.equal(readRepo("CNAME").trim(), "hindsightis2020.us");
  const compat = JSON.parse(readRepo("compat-routes.json"));
  assert.deepEqual(compat.routes, ["/"]);
  assert.ok(compat.min_bytes >= 200);

  const html = readRepo("index.html");
  assert.ok(html.includes("© 2026 aThousandCarets, LLC. All rights reserved."));
  const footMatch = html.match(/<footer class="foot">([\s\S]*?)<\/footer>/);
  assert.ok(footMatch, 'Expected <footer class="foot">');
  assert.match(
    footMatch[1],
    /·[\s\S]*<a\b(?=[^>]*\bclass="[^"]*\batomic\b[^"]*")(?=[^>]*\bdata-atomic\b)(?=[^>]*\bhref="https:\/\/athousandcarets\.com\/legal\/privacy")(?=[^>]*\btarget="_blank")(?=[^>]*\brel="noopener noreferrer")[^>]*>Privacy Notice<\/a>/
  );
  const styles = readRepo("styles.css");
  assert.ok(styles.trimEnd().split(/\r?\n/).length <= 110, "styles.css must stay <= 110 lines");
  assert.match(styles, /\.foot a\s*\{[^}]*color:\s*var\(--muted\);/);
  const themes = readRepo("themes.css");
  const themeBlocks = [...themes.matchAll(/html\[data-theme="([^"]+)"\]\s*\{([^}]+)\}/g)];
  assert.equal(themeBlocks.length, 3);
  const lum = hex => {
    const n = Number.parseInt(hex.slice(1), 16);
    const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  for (const [, name, body] of themeBlocks) {
    const vars = Object.fromEntries([...body.matchAll(/(--[a-z-]+):\s*(#[0-9a-fA-F]{6});/g)].map(m => [m[1], m[2]]));
    assert.ok(ratio(vars["--muted"], vars["--bg"]) >= 7.0, `${name} footer link --muted on --bg must meet WCAG AAA`);
    assert.ok(ratio(vars["--accent"], vars["--bg"]) >= 7.0, `${name} footer hover --accent on --bg must meet WCAG AAA`);
  }
  assert.ok(html.includes('role="grid"'));
  assert.ok(html.includes('aria-live="polite"'));

  const sinks = /\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\b|document\.write\b/;
  const hostPath = "/" + "Users" + "/";
  const files = fs.readdirSync(rootDir).filter(f => /\.(js|css|html|svg)$/.test(f));
  assert.ok(files.length >= 10);
  for (const rel of files) {
    const src = readRepo(rel);
    assert.equal(sinks.test(src), false, `Forbidden DOM/eval sink in ${rel}`);
    assert.equal(src.includes(hostPath), false, `Host path leak in ${rel}`);
  }
});

test(".well-known/security.txt and _headers pin RFC 9116 metadata, HSTS, and Pages cache rules", () => {
  const secLines = readRepo(".well-known/security.txt").trim().split(/\r?\n/);
  assert.ok(secLines.includes("Contact: mailto:security@athousandcarets.com"));
  assert.ok(secLines.includes("Expires: 2027-12-01T00:00:00.000Z"));
  assert.ok(secLines.includes("Preferred-Languages: en"));
  assert.ok(secLines.includes("Canonical: https://hindsightis2020.us/.well-known/security.txt"));
  const expiresLine = secLines.find(l => l.startsWith("Expires: ")) ?? "";
  assert.ok(Date.parse(expiresLine.slice("Expires: ".length)) > Date.parse("2026-12-01T00:00:00.000Z"));

  const blocks = new Map();
  let cur = null;
  for (const line of readRepo("_headers").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    if (!line.startsWith(" ")) {
      cur = [];
      blocks.set(trimmed, cur);
    } else if (cur) {
      cur.push(trimmed);
    }
  }

  const root = blocks.get("/*") ?? [];
  assert.ok(root.includes("Strict-Transport-Security: max-age=15552000; includeSubDomains"));
  assert.equal(root.some(h => h.startsWith("Strict-Transport-Security:") && /\bpreload\b/i.test(h)), false);
  assert.ok(root.includes("X-Content-Type-Options: nosniff"));
  assert.ok(root.includes("Referrer-Policy: strict-origin-when-cross-origin"));
  assert.ok(root.includes("X-Frame-Options: DENY"));
  assert.ok(root.includes("Permissions-Policy: camera=(), microphone=(), geolocation=()"));
  assert.ok(root.includes("Cache-Control: public, max-age=60, stale-while-revalidate=86400"));

  for (const pattern of ["/favicon*", "/*.svg"]) {
    const headers = blocks.get(pattern) ?? [];
    assert.ok(headers.includes("! Cache-Control"), `${pattern} must detach inherited Cache-Control`);
    assert.ok(headers.includes("Cache-Control: public, max-age=31536000, immutable"), `${pattern} must set immutable cache`);
  }

  const htmlHeaders = blocks.get("/*.html") ?? [];
  assert.ok(htmlHeaders.includes("! Cache-Control"));
  assert.ok(htmlHeaders.includes("Cache-Control: public, max-age=0, must-revalidate"));

  const releaseHeaders = blocks.get("/verified-release.json") ?? [];
  assert.ok(releaseHeaders.includes("! Cache-Control"));
  assert.ok(releaseHeaders.includes("Cache-Control: no-store"));
});
