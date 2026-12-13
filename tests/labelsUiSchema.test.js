import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LABELS_PANEL_SCHEMA,
  SCENE_PANEL_SCHEMA,
  panelSchemaSectionKeys,
} from '../src/ui/panels/panelSchema.js';

const REJECTED_LABEL_KEYS = new Set([
  'labels.enabled',
  'labels.selectedOnlySpaceAware',
  'labels.offsetRadiusFactor',
  'labels.stabilityEnabled',
  'labels.stabilityDuringInteraction',
  'labels.stabilityMotionRefreshMs',
  'labels.stabilityMotionHysteresis',
  'labels.stabilityMotionReplacementRatio',
  'labels.stabilityScoreHalfLifeMs',
  'labels.stabilityTemporalHysteresis',
  'labels.stabilityPreserveLayoutMembership',
  'labels.stabilityRetainedPriority',
  'labels.stabilityInteractionHoldMs',
  'labels.stabilityEnterHysteresis',
  'labels.stabilityExitGraceMs',
  'labels.stabilityFadeMs',
  'labels.stabilityTransitionPoolFactor',
  'labels.stabilityTransitionPoolRefillRatio',
  'labels.stabilityTransitionPoolRefillMs',
]);

test('labels panel schema exposes product policy instead of rejected tuning knobs', () => {
  assert.deepEqual(panelSchemaSectionKeys(LABELS_PANEL_SCHEMA, 'visibility'), [
    'labels.mode',
    'labels.source',
  ]);
  assert.deepEqual(panelSchemaSectionKeys(LABELS_PANEL_SCHEMA, 'stability'), [
    'labels.stability',
    'labels.responsiveness',
  ]);

  const keys = LABELS_PANEL_SCHEMA.sections.flatMap((section) => section.items);
  for (const key of REJECTED_LABEL_KEYS) assert.equal(keys.includes(key), false, key);
});

test('scene schema tracks the same label policy and bounded appearance surface', () => {
  const keys = panelSchemaSectionKeys(SCENE_PANEL_SCHEMA, 'labels');
  for (const required of [
    'labels.mode',
    'labels.source',
    'labels.maxVisible',
    'labels.minScreenRadius',
    'labels.stability',
    'labels.responsiveness',
    'labels.fontSizeScale',
    'labels.outlineWidth',
    'labels.offsetPx',
    'labels.maxChars',
    'labels.maxRows',
    'labels.fill',
    'labels.outlineColor',
    'labels.fontFamily',
  ]) {
    assert.equal(keys.includes(required), true, required);
  }
  for (const key of REJECTED_LABEL_KEYS) assert.equal(keys.includes(key), false, key);
});
