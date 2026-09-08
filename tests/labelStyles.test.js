import test from 'node:test';
import assert from 'node:assert/strict';
import { LabelsBehavior } from '../src/behaviors/LabelsBehavior.js';
import { resolveLabelTextStyle, normalizeLabelStyle } from '../src/labels/labelStyles.js';

const original = { fontSizeScale: 1.5, fontWeight: 'normal', fill: '#123456', fontFamily: 'Arial', outlineWidth: 1 };
test('state label defaults inherit the original style and never stack size increases', () => {
  const normal = resolveLabelTextStyle(original, {});
  const highlight = resolveLabelTextStyle(original, { semanticBand: 1 });
  const selected = resolveLabelTextStyle(original, { semanticBand: 2 });
  const hover = resolveLabelTextStyle(original, { semanticBand: 2, labelStyleKind: 'hover' });
  assert.equal(normal.fontSizePx, 18);
  assert.equal(highlight.fontSizePx, 18);
  assert.equal(selected.fontSizePx, 18 + 2 * 96 / 72);
  assert.deepEqual(hover, selected);
  for (const style of [highlight, selected, hover]) {
    assert.equal(style.fontWeight, 'bold');
    assert.equal(style.fill, original.fill);
    assert.equal(style.fontFamily, original.fontFamily);
    assert.equal(style.outlineWidth, 1);
  }
});

test('custom state styles are independent and null restores original style', () => {
  const config = { ...original,
    selectedStyle: { fontWeight: 600, fill: 'red', fontSizeDeltaPt: 4 },
    highlightedStyle: { fontWeight: 500, fill: 'green' },
    hoverStyle: { fontWeight: 900, fill: 'blue', fontSizeDeltaPt: 1 },
  };
  assert.equal(resolveLabelTextStyle(config, { semanticBand: 2 }).fill, 'red');
  assert.equal(resolveLabelTextStyle(config, { semanticBand: 1 }).fill, 'green');
  const hover = resolveLabelTextStyle(config, { semanticBand: 2, labelStyleKind: 'hover' });
  assert.equal(hover.fill, 'blue');
  assert.equal(hover.fontSizePx, 18 + 96 / 72);
  assert.equal(resolveLabelTextStyle({ ...config, hoverStyle: { fontSizePx: 24, fontSizeDeltaPt: 2 } },
    { labelStyleKind: 'hover' }).fontSizePx, 24, 'an absolute font size overrides the delta');
  assert.deepEqual(resolveLabelTextStyle({ ...config, selectedStyle: null }, { semanticBand: 2 }), resolveLabelTextStyle(original));
});

test('style updates preserve defaults, remove individual overrides and round-trip without resurrection', () => {
  const labels = new LabelsBehavior();
  labels.update({ selectedStyle: { fill: 'red', fontWeight: null }, hoverStyle: null });
  assert.deepEqual(labels.state.selectedStyle, { fontSizeDeltaPt: 2, fill: 'red' });
  assert.equal(labels.state.hoverStyle, null);
  const restored = new LabelsBehavior();
  restored.restore(JSON.parse(JSON.stringify(labels.serialize())));
  assert.deepEqual(restored.state.selectedStyle, labels.state.selectedStyle);
  assert.equal(restored.state.hoverStyle, null);
  restored.update({ fontSizeScale: 2, fill: 'blue' });
  assert.equal(resolveLabelTextStyle(restored.state, { labelStyleKind: 'hover' }).fontSizePx, 24);
  assert.equal(resolveLabelTextStyle(restored.state, { semanticBand: 1 }).fill, 'blue');
  restored.stateEntries().selectedStyle.setter({});
  assert.deepEqual(restored.state.selectedStyle, {});
  assert.equal(resolveLabelTextStyle(restored.state, { semanticBand: 2 }).fontWeight, 'normal');
  assert.deepEqual(normalizeLabelStyle({ fontSizeDeltaPt: NaN, ignored: true, fontWeight: 'bold' }), { fontWeight: 'bold' });
});
