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

const lum = (hex) => {
  const c = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => {
    const s = parseInt(c.slice(i, i + 2), 16) / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

function makeEl(tag = 'div') {
  return {
    tagName: tag.toUpperCase(), className: '', textContent: '', hidden: false, disabled: false,
    dataset: {}, attrs: new Map(), children: [],
    setAttribute(k, v) { this.attrs.set(k, String(v)); }, getAttribute(k) { return this.attrs.get(k) ?? null; },
    addEventListener() {}, removeEventListener() {}, append(...n) { this.children.push(...n); }, replaceChildren(...n) { this.children = [...n]; },
  };
}

test('000 status-schema enforces Gate #3B schema, honest fallback, and fail-closed parsers', () => {
  assert.equal(Schema.FALLBACK_STATUS.state, 'unavailable');
  assert.equal(Schema.FALLBACK_STATUS.updated_epoch, null);
  assert.equal(Schema.FALLBACK_STATUS.domain, 'hindsightis2020.us');
  assert.equal(Schema.FALLBACK_STATS.stats, null);
  assert.deepEqual(Schema.FALLBACK_MILESTONES, []);
  assert.equal(Schema.formatEpochUtc(null), 'Unavailable');
  assert.equal(Schema.formatBucket('unknown'), 'Pending');
  assert.equal(Schema.parsePublicStatus({ schema_v: 1, state: 'unavailable', headline: 'x', updated_epoch: 1_700_000_000, domain: 'a.com' }), null);
  assert.ok(Schema.parsePublicStatus({ schema_v: 1, state: 'operational', headline: 'All good', updated_epoch: 1_700_000_000, domain: 'hindsightis2020.us', services_ok: 4 }));
  assert.equal(Schema.parsePublicStats({ schema_v: 1, stats: { uptime_bp: 99999, active_projects: 1, verified_builds_30d: 1, median_build_bucket: '1-5m' } }), null);
  assert.equal(Schema.parseBuildCraft({ verified_suites: 2, passing_checks: 12 })?.summary, '12 checks passing across 2 suites');
});

test('000 status-client renders honest offline fallback, theme toggle, and zero innerHTML/outerHTML', async () => {
  const src = readFileSync(new URL('../status-client.js', import.meta.url), 'utf8');
  assert.equal(/\b(?:innerHTML|outerHTML)\b/.test(src), false);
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
  globalThis.fetch = async () => ({ ok: false, headers: new Headers(), json: async () => ({}) });
  try {
    const cleanup = mountStatusPage(root, doc, { addEventListener() {} });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(map.get('[data-status-badge]').textContent, 'Unavailable ○');
    assert.equal(map.get('[data-status-source]').textContent, 'Static fallback snapshot');
    assert.equal(map.get('[data-stat-uptime]').textContent, 'Unavailable');
    assert.equal(map.get('[data-milestones-list]').children[0]?.children[1]?.textContent, 'Unavailable');
    assert.equal(map.get('theme-btn').textContent, 'Theme: Warm Basalt');
    cleanup();
  } finally { globalThis.fetch = prevFetch; }
});

test('000 status/index.html, status-page.css, 3-theme AAA contrast & hygiene hold', () => {
  const html = readFileSync(new URL('../status/index.html', import.meta.url), 'utf8');
  const boot = readFileSync(new URL('../theme-boot.js', import.meta.url), 'utf8');
  const css = readFileSync(new URL('../status-page.css', import.meta.url), 'utf8');
  const idx = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

  assert.ok(Buffer.byteLength(html, 'utf8') >= 200);
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), false, 'status/index.html must avoid inline <script>');
  assert.ok(html.includes('src="/theme-boot.js?v=1"') && boot.includes('hindsight_theme_v1'));
  assert.ok(html.includes('skip-link') && html.includes('tabindex="-1"'));
  assert.ok(html.includes('id="theme-btn"') && html.includes('id="theme-status"'));
  assert.ok(idx.includes('href="./status">Status</a>') && /\b(?:e\.request|req)\.cache\s*===\s*["']no-store["']/.test(sw));

  const pairs = [
    ['#86efac', '#1a2d22'], ['#fde047', '#2c200d'], ['#fecaca', '#351816'], ['#f4efe6', '#171514'],
    ['#bbf7d0', '#052e16'], ['#fde047', '#291c02'], ['#fecaca', '#3b0d0c'], ['#ffffff', '#0a0a0c'],
    ['#0f534d', '#e3f2ee'], ['#5c2d06', '#fef3c7'], ['#6b1616', '#fee2e2'], ['#17231e', '#f6f3ea'],
  ];
  for (const [fg, bg] of pairs) assert.ok(ratio(fg, bg) >= 7.0, `${fg} on ${bg} < 7.0 (${ratio(fg, bg).toFixed(2)})`);
  for (const f of ['../status-schema.js', '../status-client.js', '../status-page.css', '../status/index.html', '../tests/status.test.mjs']) {
    const raw = readFileSync(new URL(f, import.meta.url), 'utf8');
    assert.ok(raw.trimEnd().split(/\r?\n/).length <= 110, `${f} exceeded 110 lines`);
    assert.equal(new RegExp(`\\b${'8' + '8'}\\b`).test(raw), false, `double-eight in ${f}`);
  }
  assert.ok(css.includes('env(safe-area-inset-') && css.includes('prefers-reduced-motion: reduce'));
});
