import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname).replace(/^\/([A-Za-z]:)/, '$1'), '..');

const E = require(path.join(ROOT, 'engine.js'));
globalThis.DraughtsEngine = E;
const LiteAI = require(path.join(ROOT, 'lite-ai.js'));
globalThis.DraughtsLiteAI = LiteAI;
const AI = require(path.join(ROOT, 'ai.js'));

test('zero residual non-master draughts slug in identity, config, analytics, and downloads', () => {
  const checks = [
    ['site.js', /\/draughts\/|&t=draughts(?![-\w])/g],
    ['versions.js', /'draughts-'/g],
    ['config.js', /'draughts'|\/draughts\//g],
    ['sitemap.xml', /\/draughts\//g],
    ['index.html', /\/draughts\/|download="draughts\.html"/g],
    ['tools/history.mjs', /'draughts-'|archive:draughts:/g],
    ['tools/directory-names.mjs', /project = 'draughts'/g]
  ];
  for (const [rel, rx] of checks) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const bad = content.match(rx) || [];
    assert.equal(bad.length, 0, `${rel} has residual slug: ${bad.join(', ')}`);
  }
});

test('Scan 3.1 WASM binary, JS glue, 8.55 MB pattern weights, and GPL-3.0 LICENSE are present', () => {
  assert.ok(fs.statSync(path.join(ROOT, 'vendor/scan/scan_normal.wasm')).size > 200000);
  assert.ok(fs.statSync(path.join(ROOT, 'vendor/scan/scan_normal.wasm.js')).size > 100000);
  assert.ok(fs.statSync(path.join(ROOT, 'vendor/scan/scan_normal.data')).size > 8000000);
  const lic = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');
  assert.match(lic, /GNU GENERAL PUBLIC LICENSE/);
});

test('toHubPosition produces exact 51-char Scan Hub string', () => {
  const st = E.createInitialState();
  const hub = E.toHubPosition(st);
  assert.equal(hub.length, 51);
  assert.equal(hub, 'W' + 'b'.repeat(20) + 'e'.repeat(10) + 'w'.repeat(20));
});

test('AI adapter delegates L1-L5 synchronously and gracefully falls back in Node', async () => {
  const st = E.createInitialState();
  const mv = await AI.chooseMoveAsync(st, 4);
  assert.ok(mv && E.formatMove(mv));
  const ev = await AI.evaluatePositionAsync(st, { profile: 'fast' });
  assert.ok(ev && ev.bestMove && ev.whiteWinPct >= 30 && ev.whiteWinPct <= 70);
});
