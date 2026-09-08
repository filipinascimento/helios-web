import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BASELINE_LABEL_EXPERIMENTS,
  isBaselineLabelExperiment,
  labelExperimentDimensions,
  resolveLabelExperimentConfig,
} from '../src/labels/LabelExperimentConfig.js';

test('label experiments default to an immutable production-baseline configuration', () => {
  const resolved = resolveLabelExperimentConfig();
  assert.strictEqual(resolved, BASELINE_LABEL_EXPERIMENTS);
  assert.equal(isBaselineLabelExperiment(resolved), true);
  assert.equal(Object.isFrozen(resolved), true);
  assert.deepEqual(resolved, {
    visibilityEvidence: 'constant',
    slotDirection: 'baseline',
    eligibilityClock: 'per-identity',
    retentionLiveness: 'time-coherent',
    cpuPlanning: 'baseline-sync',
    placementGeometry: 'baseline',
    pathCoherence: 'off',
    semanticLod: 'off',
  });
});

test('label experiment dimensions normalize one same-build A/B arm at a time', () => {
  const resolved = resolveLabelExperimentConfig({ placementGeometry: ' UNIFIED-GAP ' });
  assert.equal(resolved.placementGeometry, 'unified-gap');
  assert.equal(resolved.cpuPlanning, 'baseline-sync');
  assert.equal(isBaselineLabelExperiment(resolved), false);
  assert.ok(labelExperimentDimensions().cpuPlanning.includes('resumable-exact'));
});

test('label experiments fail closed for unknown dimensions and values', () => {
  assert.throws(
    () => resolveLabelExperimentConfig({ mystery: 'enabled' }),
    /Unknown label experiment dimensions: mystery/,
  );
  assert.throws(
    () => resolveLabelExperimentConfig({ slotDirection: 'random-jitter' }),
    /Unsupported label experiment slotDirection/,
  );
});
