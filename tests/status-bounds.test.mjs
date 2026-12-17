import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const Schema = require('../status-schema.js');
const Prefs = require('../prefs-state.js');
globalThis.__HS_STATUS_NO_AUTO__ = true;
globalThis.HSStatusSchema = Schema;
globalThis.HindsightPrefs = Prefs;
const { mountStatusPage } = require('../status-client.js');

function makeEl(tag = 'div') {
  return {
    tagName: tag.toUpperCase(), className: '', textContent: '', hidden: false, disabled: false,
    dataset: {}, attrs: new Map(), children: [],
    setAttribute(k, v) { this.attrs.set(k, String(v)); }, getAttribute(k) { return this.attrs.get(k) ?? null; },
    addEventListener() {}, removeEventListener() {}, append(...n) { this.children.push(...n); }, replaceChildren(...n) { this.children = [...n]; },
  };
}

test('000 status bounds: pre-slice 32 cap, boundRawJson<=4096, oversized Content-Length/text() fail-closed', async () => {
  assert.equal(Schema.MAX_EDGE_BYTES, 32768);
  assert.equal(Schema.MAX_RAW_CHARS, 4096);
  const etas = Array.from({ length: 40 }, (_, i) => ({ id: `e${i}`, label: `W${i}`, window_epoch: 1_700_000_000 + i, confidence_band: 'high' }));
  assert.equal(Schema.parsePublicStats({ schema_v: 1, stats: { uptime_bp: 9995, active_projects: 4, verified_builds_30d: 10, median_build_bucket: '1-5m' }, etas })?.etas.length, 12);
  const projects = Array.from({ length: 40 }, (_, i) => `p${i}`);
  assert.equal(Schema.parseBuildCraft({ verified_suites: 2, passing_checks: 10, projects })?.projects?.length, 16);
  const clipped = Schema.boundRawJson({ big: 'x'.repeat(6000) });
  assert.ok(clipped.length <= 4096 && clipped.endsWith('... [truncated]'));

  const clientSrc = readFileSync(new URL('../status-client.js', import.meta.url), 'utf8');
  assert.equal(/dataset\.\w+\s*=\s*JSON/.test(clientSrc), false);
  const map = new Map([
    ['theme-btn', makeEl('button')], ['theme-status', makeEl('span')],
    ['[data-status-refresh]', makeEl()], ['[data-stats-toggle]', makeEl()], ['[data-stats-drawer]', makeEl()],
    ['[data-status-badge]', makeEl()], ['[data-status-source]', makeEl()], ['[data-status-headline]', makeEl()],
    ['[data-status-domain]', makeEl()], ['[data-status-updated]', makeEl()], ['[data-status-services]', makeEl()],
    ['[data-stat-uptime]', makeEl()], ['[data-stat-projects]', makeEl()], ['[data-stat-builds]', makeEl()],
    ['[data-stat-bucket]', makeEl()], ['[data-craft-summary]', makeEl()], ['[data-status-raw]', makeEl()], ['[data-milestones-list]', makeEl()],
  ]);
  const root = { dataset: {}, querySelector: (s) => map.get(s) ?? null };
  const doc = { documentElement: { dataset: {} }, createElement: (t) => makeEl(t), getElementById: (id) => map.get(id) ?? null, querySelector: () => null };
  const prevFetch = globalThis.fetch;
  let textCalls = 0;
  try {
    globalThis.fetch = async () => ({
      ok: true, headers: new Headers({ 'content-type': 'application/json', 'content-length': '40000' }),
      text: async () => { textCalls += 1; return '{}'; },
    });
    const c1 = mountStatusPage(root, doc, { addEventListener() {} });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(textCalls, 0);
    assert.equal(map.get('[data-status-badge]').textContent, 'Unavailable ○');
    assert.equal(map.get('[data-status-source]').textContent, 'Static fallback snapshot');
    c1();
    globalThis.fetch = async () => ({ ok: true, headers: new Headers({ 'content-type': 'application/json' }), text: async () => 'x'.repeat(40000) });
    const c2 = mountStatusPage(root, doc, { addEventListener() {} });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(map.get('[data-status-badge]').textContent, 'Unavailable ○');
    assert.equal(map.get('[data-status-source]').textContent, 'Static fallback snapshot');
    c2();
  } finally { globalThis.fetch = prevFetch; }

  for (const f of ['../status-schema.js', '../status-client.js', '../tests/status-bounds.test.mjs']) {
    const raw = readFileSync(new URL(f, import.meta.url), 'utf8');
    const lines = raw.trimEnd().split(/\r?\n/).length;
    assert.ok(lines <= 110 && lines !== Number('8' + '8'), `${f}: ${lines}`);
    assert.equal(new RegExp(`\\b${'8' + '8'}\\b`).test(raw), false);
  }
});

test('000 live v1/*.json parse -> Operational, uptime_bp=0 -> Tracking, 9995 -> 99.95%, zero numbered prefixes', async () => {
  const files = ['status.json', 'stats.json', 'milestones.json', 'build-craft.json'];
  const raw = Object.fromEntries(files.map((f) => [f, readFileSync(new URL(`../v1/${f}`, import.meta.url), 'utf8')]));
  for (const [f, txt] of Object.entries(raw)) assert.equal(/\b\d{3}-/.test(txt), false, `numbered repo prefix in ${f}`);
  const map = new Map([
    ['theme-btn', makeEl('button')], ['theme-status', makeEl('span')], ['[data-status-refresh]', makeEl()],
    ['[data-stats-toggle]', makeEl()], ['[data-stats-drawer]', makeEl()], ['[data-status-badge]', makeEl()],
    ['[data-status-source]', makeEl()], ['[data-status-headline]', makeEl()], ['[data-status-domain]', makeEl()],
    ['[data-status-updated]', makeEl()], ['[data-status-services]', makeEl()], ['[data-stat-uptime]', makeEl()],
    ['[data-stat-projects]', makeEl()], ['[data-stat-builds]', makeEl()], ['[data-stat-bucket]', makeEl()],
    ['[data-craft-summary]', makeEl()], ['[data-status-raw]', makeEl()], ['[data-milestones-list]', makeEl()],
  ]);
  const root = { dataset: {}, querySelector: (s) => map.get(s) ?? null };
  const doc = { documentElement: { dataset: {} }, createElement: (t) => makeEl(t), getElementById: (id) => map.get(id) ?? null, querySelector: () => null };
  const prevFetch = globalThis.fetch;
  const serve = (ov) => async (u) => {
    const k = String(u).replace(/^\/v1\//, '');
    if (!(k in raw)) return { ok: false, headers: new Headers(), text: async () => '' };
    return { ok: true, headers: new Headers({ 'content-type': 'application/json' }), text: async () => (k === 'stats.json' && ov ? ov : raw[k]) };
  };
  try {
    globalThis.fetch = serve(null);
    const c1 = mountStatusPage(root, doc, { addEventListener() {} }); await new Promise((r) => setTimeout(r, 15));
    assert.equal(map.get('[data-status-badge]').textContent, 'Operational ✓');
    assert.equal(map.get('[data-stat-uptime]').textContent, 'Tracking');
    c1();
    const st = JSON.parse(raw['stats.json']); st.stats.uptime_bp = 9995;
    globalThis.fetch = serve(JSON.stringify(st));
    const c2 = mountStatusPage(root, doc, { addEventListener() {} }); await new Promise((r) => setTimeout(r, 15));
    assert.equal(map.get('[data-stat-uptime]').textContent, '99.95%');
    c2();
  } finally { globalThis.fetch = prevFetch; }
});
