import test from 'node:test';
import assert from 'node:assert/strict';
import { findSymbols, SYMBOL } from '../scripts/check-icons.js';
import { ICON } from '../public/icons.js';
import { STATUS, GROUND, NATURES } from '../public/engine/data.js';
test('no emoji or symbol characters anywhere in the game', () => {
  assert.deepEqual(findSymbols(), []);
  for (const x of ['\u{1F525}', '\u26A1', '\u2694\uFE0F', '\u2605', '\u2192']) assert.ok(SYMBOL.test(x)); // the check itself works
});
test('every nature, status, ground effect and action has a drawn SVG icon', () => {
  for (const k of [...Object.keys(STATUS), ...Object.keys(GROUND), ...Object.keys(NATURES), 'basic', 'tool', 'j1', 'j2', 'copy', 'secret', 'mold', 'clear', 'support', 'combo', 'swap', 'weights', 'trap', 'log', 'info']) assert.ok(ICON[k]?.startsWith('<svg'), k);
  for (const [k, v] of Object.entries(ICON)) assert.ok(!/<text|<image/.test(v), k);
});
