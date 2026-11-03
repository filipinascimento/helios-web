import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { performance } from 'node:perf_hooks';
import { LabelPlacementTracker as CurrentTracker } from '../src/labels/LabelPlacementTracker.js';
const LabelPlacementTracker = process.argv[3]
  ? (await import(pathToFileURL(process.argv[3]))).LabelPlacementTracker : CurrentTracker;
import { lateStalePlacementFixture } from '../tests/helpers/labelPlacementFixtures.js';

// node scripts/benchmark-label-placement.mjs [baseline-ref]
const baseline = process.argv[2] ?? '25057fe';
const source = (existsSync(baseline) ? readFileSync(baseline, 'utf8')
  : execFileSync('git', ['show', `${baseline}:src/labels/LabelPlacementTracker.js`], { encoding: 'utf8' }))
  .replace("'./labelTypes.js'", JSON.stringify(new URL('../src/labels/labelTypes.js', import.meta.url).href));
const Before = (await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`)).LabelPlacementTracker;
const comparable = result => {
  const { metrics, ...rest } = result;
  const { checkedPlacements, ...remainingMetrics } = metrics;
  return { ...rest, metrics: remainingMetrics };
};
const results = [];
for (const count of [3, 5, 7]) {
  for (let repeat = 0; repeat < 5; repeat++) {
    const input = lateStalePlacementFixture(count);
    const output = {};
    for (const [side, Tracker] of repeat % 2
      ? [['candidate', LabelPlacementTracker], ['baseline', Before]]
      : [['baseline', Before], ['candidate', LabelPlacementTracker]]) {
      const tracker = new Tracker({ requireCurrentChallengerObservation: true });
      const start = performance.now();
      output[side] = tracker.resolve(input);
      results.push({ count, repeat, side, milliseconds: performance.now() - start,
        checkedPlacements: output[side].metrics.checkedPlacements });
    }
    assert.deepEqual(comparable(output.candidate), comparable(output.baseline));
  }
}
// Deterministic small dense fields exercise real collision, slot, cooldown,
// bounded-lag, subset and incumbent choices against the previous exact solver.
let seed = 1212501065;
const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
for (let index = 0; index < 500; index++) {
  const input = lateStalePlacementFixture(1 + index % 6);
  for (const state of input.proposal.projectedDisplayedState) {
    state.rectangle.x = Math.floor(random() * 10) * 12;
    state.rectangle.y = Math.floor(random() * 6) * 12;
  }
  for (const observation of input.observations) {
    observation.anchorX = Math.floor(random() * 10) * 12;
    observation.anchorY = Math.floor(random() * 6) * 12;
    observation.currentProjection = random() > 0.3;
    observation.placementProjectionUsable = random() > 0.5;
    if (!observation.currentProjection && observation.placementProjectionUsable) observation.projectionFreshness = 'bounded-lag';
  }
  for (const action of input.proposal.actions) {
    action.eligibleIncumbents = input.proposal.projectedDisplayedState.filter(() => random() > 0.4).map(s => ({ key: s.key }));
  }
  input.proposal.replacementTokenAllowance = index % (input.proposal.actions.length + 1);
  const options = { requireCurrentChallengerObservation: true };
  assert.deepEqual(comparable(new LabelPlacementTracker(options).resolve(input)),
    comparable(new Before(options).resolve(input)), `placement parity fixture ${index}`);
}
console.log(JSON.stringify({ baseline, parityCases: 500, results }, null, 2));
