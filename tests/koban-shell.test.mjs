import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);
const readRepo = rel => fs.readFileSync(path.join(rootDir, rel), "utf8");
const sha256 = buf => crypto.createHash("sha256").update(buf).digest("hex");
const { SITE_WASM_URL, GAME_WASM_URL, THEME_CSS_URL, SITE_STATES, GAME_STATES, SITE_EVENTS, GAME_EVENTS, createWasmBridge } = require("../koban-bridge.js");

test("koban-shell emit receipt matches every file on disk and passes hygiene", () => {
  const src = readRepo("koban-bridge.js");
  assert.ok(src.trimEnd().split(/\r?\n/).length <= 110);
  assert.equal(/\b(innerHTML|outerHTML|insertAdjacentHTML|eval)\b|document\.write\b/.test(src), false);
  assert.equal(src.includes("8" + "8"), false);
  assert.equal(src.includes("/" + "Users" + "/"), false);

  const siteReceipt = JSON.parse(readRepo("koban-shell/hindsight_site.site.emit.json"));
  assert.equal(siteReceipt.schema, "atc.emit.v1");
  for (const f of siteReceipt.files) {
    const buf = fs.readFileSync(path.join(rootDir, "koban-shell", f.file));
    assert.equal(buf.length, f.bytes, `${f.file} byte drift`);
    assert.equal(sha256(buf), f.sha256, `${f.file} sha256 drift`);
  }

  const gameReceipt = JSON.parse(readRepo("minted/hindsight_game/hindsight_game.wasm-ui.emit.json"));
  const gameFile = gameReceipt.files.find(f => f.file === "hindsight_game.wasm");
  const gameBuf = fs.readFileSync(path.join(rootDir, GAME_WASM_URL));
  assert.equal(sha256(gameBuf), gameFile.sha256);

  const cssReceipt = JSON.parse(readRepo("minted/hindsight_theme/hindsight_theme.style.emit.json"));
  const cssFile = cssReceipt.files.find(f => f.file === "hindsight_theme.css");
  const cssBuf = fs.readFileSync(path.join(rootDir, THEME_CSS_URL));
  assert.equal(sha256(cssBuf), cssFile.sha256);

  const html = readRepo("index.html");
  assert.ok(html.indexOf("./minted/hindsight_theme/hindsight_theme.css?v=1") < html.indexOf("./themes.css?v=1"));
  assert.ok(html.includes('data-kbn-machine="hindsight_game"'));
  assert.ok(html.includes('src="./koban-bridge.js?v=1"'));
});

test("koban-bridge instantiates real hindsight_site.wasm and hindsight_game.wasm and fails silently offline", async () => {
  for (const [url, states, events] of [[SITE_WASM_URL, SITE_STATES, SITE_EVENTS], [GAME_WASM_URL, GAME_STATES, GAME_EVENTS]]) {
    const raw = fs.readFileSync(path.join(rootDir, url));
    const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength);
    const bridge = createWasmBridge({ wasmUrl: url, states, events, fetchImpl: async () => ({ ok: true, arrayBuffer: async () => ab }) });
    assert.equal(await bridge.load(), true, `failed to instantiate ${url}`);
    assert.equal(bridge.getState(), 0);
    assert.equal(bridge.step(), 1);
    assert.equal(bridge.reset(), 0);
    const host = { dataset: {} };
    bridge.syncElement(host);
    assert.equal(host.dataset.kbnState, states[0]);
  }
  const offline = createWasmBridge({ fetchImpl: async () => { throw new Error("offline"); } });
  assert.equal(await offline.load(), false);
  assert.equal(offline.step(), 1);
  assert.equal(offline.reset(), 0);
});
