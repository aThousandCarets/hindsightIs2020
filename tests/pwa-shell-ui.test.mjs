import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const readRepo = rel => fs.readFileSync(path.join(rootDir, rel), "utf8");
const pwaApi = require("../pwa-shell.js");

function lum(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test("index.html pins viewport-fit=cover, manifest, icons, pwa-shell assets, and #pwa-status above .foot", () => {
  const html = readRepo("index.html");
  assert.match(html, /<meta\s+name="viewport"\s+content="width=device-width,initial-scale=1,viewport-fit=cover"\s*>/);
  assert.ok(html.includes('<link rel="manifest" href="./manifest.webmanifest">'));
  assert.ok(html.includes('<link rel="apple-touch-icon" sizes="180x180" href="./apple-touch-icon.png">'));
  assert.ok(html.includes('<link rel="icon" type="image/png" sizes="192x192" href="./icon-any-192.png">'));
  assert.ok(html.includes('<link rel="icon" type="image/png" sizes="512x512" href="./icon-any-512.png">'));
  assert.ok(html.includes('<link rel="icon" type="image/svg+xml" href="./favicon.svg?v=1">'));
  assert.ok(html.includes('<link rel="stylesheet" href="./pwa-shell.css?v=1">'));
  assert.ok(html.includes('<script src="./pwa-shell.js?v=1"></script>'));

  const statusTag = '<div id="pwa-status" class="pwa-status" role="status" aria-live="polite" hidden></div>';
  const statusIdx = html.indexOf(statusTag);
  const footIdx = html.indexOf('<footer class="foot">');
  assert.ok(statusIdx > -1, "Missing #pwa-status mount");
  assert.ok(footIdx > statusIdx, "#pwa-status must mount above .foot");
});

test("pwa-shell.css and styles.css honor <=110L ceiling, safe-area insets, >=44px targets, landscape clamp, and AAA contrast", () => {
  const styles = readRepo("styles.css");
  const pwaCss = readRepo("pwa-shell.css");
  const pwaJs = readRepo("pwa-shell.js");
  assert.ok(styles.trimEnd().split(/\r?\n/).length <= 110, "styles.css must stay <= 110 lines");
  assert.ok(pwaCss.trimEnd().split(/\r?\n/).length <= 110, "pwa-shell.css must stay <= 110 lines");
  assert.ok(pwaJs.trimEnd().split(/\r?\n/).length <= 110, "pwa-shell.js must stay <= 110 lines");

  for (const inset of ["top", "right", "bottom", "left"]) {
    assert.ok(pwaCss.includes(`env(safe-area-inset-${inset}`), `Missing env(safe-area-inset-${inset})`);
  }
  assert.match(pwaCss, /\.shell\s*\{[\s\S]*?env\(safe-area-inset-top/);
  assert.match(pwaCss, /\.hero\s*\{[\s\S]*?env\(safe-area-inset-left/);
  assert.match(pwaCss, /\.foot\s*\{[\s\S]*?env\(safe-area-inset-bottom/);
  assert.match(pwaCss, /#pwa-status\.pwa-status\s*\{[\s\S]*?position:\s*fixed;[\s\S]*?env\(safe-area-inset-bottom/);

  assert.match(pwaCss, /\.btn,\s*\.seg button\s*\{[^}]*min-height:\s*44px;/);
  assert.match(pwaCss, /#rules-btn\s*\{[^}]*min-width:\s*44px;[^}]*min-height:\s*44px;/);
  assert.match(pwaCss, /\.foot a,\s*\.foot button\s*\{[^}]*min-height:\s*44px;[^}]*display:\s*inline-flex;[^}]*align-items:\s*center;/);

  assert.match(pwaCss, /@media\s*\(max-height:\s*560px\)\s*\{[\s\S]*?\.maze-grid\s*\{[^}]*width:\s*min\(100%,\s*440px,\s*52dvh\);/);
  assert.match(pwaCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?#pwa-status\.pwa-status\s*\{\s*transition:\s*none;\s*\}/);

  assert.match(pwaCss, /#pwa-status\.pwa-status\s*\{[\s\S]*?background:\s*var\(--card\);[\s\S]*?color:\s*var\(--ink\);/);
  const themes = readRepo("themes.css");
  const themeBlocks = [...themes.matchAll(/html\[data-theme="([^"]+)"\]\s*\{([^}]+)\}/g)];
  assert.equal(themeBlocks.length, 3);
  for (const [, name, body] of themeBlocks) {
    const vars = Object.fromEntries([...body.matchAll(/(--[a-z-]+):\s*(#[0-9a-fA-F]{6});/g)].map(m => [m[1], m[2]]));
    assert.ok(contrastRatio(vars["--ink"], vars["--card"]) >= 7.0, `${name} #pwa-status --ink on --card must meet WCAG AAA`);
  }
});

test("pwa-shell.js uses textContent-only offline/online status, registers ./sw.js safely, and handles SSR/Node", () => {
  const src = readRepo("pwa-shell.js");
  assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\b|document\.write\b/.test(src), false);
  assert.ok(src.includes("textContent"));

  const listeners = new Map();
  const win = {
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type, fn) { if (listeners.get(type) === fn) listeners.delete(type); },
  };
  const statusEl = { hidden: true, textContent: "", dataset: {} };
  const doc = { getElementById: id => (id === "pwa-status" ? statusEl : null) };
  let registeredUrl = null;
  const nav = {
    onLine: false,
    serviceWorker: {
      register(url) {
        registeredUrl = url;
        return Promise.reject(new Error("offline test"));
      },
    },
  };

  const ctl = pwaApi.initPwaShell({ doc, win, nav, statusEl });
  assert.equal(registeredUrl, "./sw.js");
  assert.equal(statusEl.hidden, false);
  assert.equal(statusEl.textContent, pwaApi.OFFLINE_COPY);
  assert.equal(statusEl.dataset.state, "offline");

  listeners.get("online")();
  assert.equal(statusEl.hidden, true);
  assert.equal(statusEl.textContent, "");
  assert.equal(statusEl.dataset.state, "online");

  listeners.get("offline")();
  assert.equal(statusEl.hidden, false);
  assert.equal(statusEl.textContent, pwaApi.OFFLINE_COPY);

  ctl.destroy();
  assert.equal(listeners.size, 0);

  // SSR / Node-safe call with missing document, navigator, and serviceWorker
  const ssrCtl = pwaApi.initPwaShell({ doc: null, win: {}, nav: null, statusEl: null });
  assert.equal(typeof ssrCtl.syncStatus, "function");
  ssrCtl.syncStatus(false);
  ssrCtl.destroy();
});
