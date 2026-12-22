import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRepo = rel => fs.readFileSync(path.join(rootDir, rel), "utf8");
const PNG_SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function parsePng(rel) {
  const buf = fs.readFileSync(path.join(rootDir, rel));
  assert.ok(buf.subarray(0, 8).equals(PNG_SIG), `${rel} missing PNG signature`);
  const chunks = [];
  const idatParts = [];
  let offset = 8;
  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString("ascii", offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + len);
    chunks.push(type);
    if (type === "IDAT") idatParts.push(data);
    offset += 12 + len;
  }
  assert.equal(offset, buf.length, `${rel} trailing bytes`);
  assert.deepEqual(chunks, ["IHDR", "IDAT", "IEND"], `${rel} must contain only IHDR+IDAT+IEND`);
  const ihdr = buf.subarray(16, 29);
  return {
    buf,
    width: ihdr.readUInt32BE(0),
    height: ihdr.readUInt32BE(4),
    bitDepth: ihdr[8],
    colorType: ihdr[9],
    raw: zlib.inflateSync(Buffer.concat(idatParts)),
  };
}

function luminance(hex) {
  const n = Number.parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test("PNG icons are metadata-free IHDR+IDAT+IEND with exact dimensions and maskable safe zone", () => {
  const expected = [
    ["apple-touch-icon.png", 180, 180, 2],
    ["icon-any-192.png", 192, 192, 6],
    ["icon-any-512.png", 512, 512, 6],
    ["icon-maskable-512.png", 512, 512, 2],
  ];
  const forbiddenAscii = ["EXIF", "tEXt", "zTXt", "iTXt", "pHYs", "Blender", "/" + "Users" + "/"];
  for (const [name, w, h, colorType] of expected) {
    const png = parsePng(name);
    assert.equal(png.width, w, `${name} width`);
    assert.equal(png.height, h, `${name} height`);
    assert.equal(png.bitDepth, 8);
    assert.equal(png.colorType, colorType);
    const latin = png.buf.toString("latin1");
    for (const bad of forbiddenAscii) assert.equal(latin.includes(bad), false, `${name} leaked ${bad}`);
  }

  // Verify apple-touch-icon corners are opaque #171514 (0x17, 0x15, 0x14)
  const touch = parsePng("apple-touch-icon.png");
  const strideTouch = 1 + 180 * 3;
  for (const [x, y] of [[0, 0], [179, 0], [0, 179], [179, 179]]) {
    const i = y * strideTouch + 1 + x * 3;
    assert.deepEqual([touch.raw[i], touch.raw[i + 1], touch.raw[i + 2]], [0x17, 0x15, 0x14]);
  }

  // Verify maskable 512x512 keeps all non-#171514 pixels inside central 68% safe circle (r <= 0.34 * 512)
  const mask = parsePng("icon-maskable-512.png");
  const strideMask = 1 + 512 * 3;
  const maxR2 = (0.34 * 512) ** 2;
  const seen = new Set();
  for (let y = 0; y < 512; y += 1) {
    for (let x = 0; x < 512; x += 1) {
      const i = y * strideMask + 1 + x * 3;
      const hex = `#${mask.raw[i].toString(16).padStart(2, "0")}${mask.raw[i + 1].toString(16).padStart(2, "0")}${mask.raw[i + 2].toString(16).padStart(2, "0")}`;
      if (hex !== "#171514") {
        const dx = x + 0.5 - 256;
        const dy = y + 0.5 - 256;
        assert.ok(dx * dx + dy * dy <= maxR2, `Pixel (${x},${y}) ${hex} outside 68% safe circle`);
        seen.add(hex);
      }
    }
  }
  for (const badgeHex of ["#322e2b", "#ebe2d2", "#facc15", "#22c55e"]) {
    assert.ok(seen.has(badgeHex), `icon-maskable-512.png missing badge color ${badgeHex}`);
  }
});

test("All root files stay <= 128 KB and non-test source files stay <= 110 lines", () => {
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const size = fs.statSync(path.join(rootDir, entry.name)).size;
    assert.ok(size <= 131072, `${entry.name} exceeds 128 KB (${size} bytes)`);
  }
  for (const name of ["sw.js", "offline.html", "manifest.webmanifest"]) {
    const lines = readRepo(name).trimEnd().split(/\r?\n/).length;
    assert.ok(lines <= 110, `${name} exceeds 110 lines (${lines})`);
  }
});

test("manifest.webmanifest, offline.html, and _headers meet Ring-3, a11y, and cache contracts", () => {
  const manifestRaw = readRepo("manifest.webmanifest");
  assert.equal(/000|carets|internal|codename|bench|kit|helmut/i.test(manifestRaw), false);
  const manifest = JSON.parse(manifestRaw);
  assert.equal(manifest.name, "Hindsight is 2020");
  assert.equal(manifest.short_name, "Hindsight");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.equal(manifest.display, "standalone");
  assert.equal(manifest.theme_color, "#171514");
  assert.equal(manifest.background_color, "#171514");
  assert.equal(manifest.icons.length, 3);

  const offline = readRepo("offline.html");
  const offlineCss = readRepo("offline.css");
  assert.equal(/<script\b/i.test(offline), false, "offline.html must contain zero <script> tags");
  assert.equal(/<style\b/i.test(offline), false, "offline.html must externalize <style> for strict CSP");
  assert.ok(offline.includes('<link rel="stylesheet" href="./offline.css?v=1">'));
  assert.ok(offline.includes('<a class="btn" href="/">Try Again</a>'));
  assert.match(offlineCss, /min-height:\s*44px/);
  assert.ok(offline.includes("© 2026 aThousandCarets, LLC. All rights reserved."));
  assert.ok(ratio("#f4efe6", "#171514") >= 7.0);
  assert.ok(ratio("#c2b8aa", "#171514") >= 7.0);
  assert.ok(ratio("#171514", "#eab308") >= 7.0);
  assert.ok(ratio("#17231e", "#f6f3ea") >= 7.0);
  assert.ok(ratio("#46544c", "#f6f3ea") >= 7.0);
  assert.ok(ratio("#fffdf8", "#1f4d3d") >= 7.0);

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
  for (const p of ["/sw.js", "/offline.html", "/manifest.webmanifest"]) {
    const hs = blocks.get(p) ?? [];
    assert.ok(hs.includes("! Cache-Control"), `${p} missing ! Cache-Control`);
    assert.ok(hs.includes("Cache-Control: no-cache"), `${p} missing no-cache`);
    assert.ok(hs.includes("X-Content-Type-Options: nosniff"), `${p} missing nosniff`);
  }
  assert.ok((blocks.get("/manifest.webmanifest") ?? []).includes("Content-Type: application/manifest+json; charset=utf-8"));
});

test("sw.js enforces deny-list, header/status rejection, and offline navigation fallback", async () => {
  const listeners = new Map();
  const store = new Map([["/offline.html", { body: "OFFLINE", status: 200 }]]);
  const cacheObj = {
    addAll: async urls => { for (const u of urls) store.set(u, { body: u, status: 200 }); },
    put: async (req, res) => { store.set(new URL(req.url).pathname, res); },
    match: async req => store.get(typeof req === "string" ? req : new URL(req.url).pathname),
  };
  let nextResponse = null;
  const ctx = vm.createContext({
    URL,
    Set,
    Response: { error: () => ({ status: 0, type: "error" }) },
    caches: {
      open: async () => cacheObj,
      keys: async () => ["hindsight-static-v1"],
      delete: async () => true,
      match: async req => cacheObj.match(req),
    },
    fetch: async () => {
      if (nextResponse instanceof Error) throw nextResponse;
      return nextResponse;
    },
    self: {
      location: { origin: "https://hindsightis2020.us" },
      addEventListener: (type, fn) => listeners.set(type, fn),
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
    },
  });
  vm.runInContext(readRepo("sw.js"), ctx, { filename: "sw.js" });

  const makeRes = (opts = {}) => ({
    status: opts.status ?? 200,
    redirected: Boolean(opts.redirected),
    type: opts.type ?? "basic",
    headers: new Map(Object.entries(opts.headers || {})),
    clone() { return this; },
  });
  const dispatchFetch = (url, { method = "GET", mode = "cors" } = {}) => {
    let responded = null;
    listeners.get("fetch")({
      request: { url, method, mode },
      respondWith: p => { responded = p; },
      waitUntil: p => { p.catch(() => {}); },
    });
    return responded;
  };

  // Denied paths, methods, and cross-origin bypass SW completely
  for (const denied of ["/api/x", "/admin/", "/auth/login", "/telemetry/e", "/cdn-cgi/trace", "/.well-known/security.txt", "/sw.js", "/verified-release.json"]) {
    assert.equal(dispatchFetch(`https://hindsightis2020.us${denied}`), null, `${denied} must not be intercepted`);
  }
  assert.equal(dispatchFetch("https://hindsightis2020.us/app.js", { method: "POST" }), null);
  assert.equal(dispatchFetch("https://other.example/app.js"), null);

  // Header/status/redirect/type rejections never enter cache
  const badResponses = [
    makeRes({ headers: { "set-cookie": "a=1" } }),
    makeRes({ headers: { "cache-control": "no-store" } }),
    makeRes({ headers: { "cache-control": "public, private" } }),
    makeRes({ headers: { vary: "*" } }),
    makeRes({ headers: { vary: "Accept-Encoding, Authorization" } }),
    makeRes({ headers: { vary: "Cookie" } }),
    makeRes({ status: 404 }),
    makeRes({ redirected: true }),
    makeRes({ type: "cors" }),
  ];
  for (let i = 0; i < badResponses.length; i += 1) {
    nextResponse = badResponses[i];
    await dispatchFetch(`https://hindsightis2020.us/bad-${i}.js`);
    assert.equal(store.has(`/bad-${i}.js`), false, `bad response ${i} must not be cached`);
  }

  // Valid basic 200 caches; offline navigate falls back to /offline.html
  nextResponse = makeRes({ headers: { "cache-control": "public, max-age=60" } });
  await dispatchFetch("https://hindsightis2020.us/good.js");
  assert.equal(store.has("/good.js"), true);

  nextResponse = new Error("offline");
  const navRes = await dispatchFetch("https://hindsightis2020.us/missing-page", { mode: "navigate" });
  assert.equal(navRes.body, "OFFLINE");
});
