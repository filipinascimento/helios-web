// Compare exact membership-deadline work on identical bounded label fields.
// Usage: node scripts/benchmark-label-membership.mjs /absolute/baseline/src/labels/LabelTransitionManager.js
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { LabelTransitionManager as Current } from '../src/labels/LabelTransitionManager.js';

if (!process.argv[2]) throw new Error('Pass a baseline LabelTransitionManager.js path');
const { LabelTransitionManager: Baseline } = await import(pathToFileURL(resolve(process.argv[2])));
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const results = [];
for (const count of [30, 120, 480]) {
  let seed = 917;
  const random = n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };
  const fixtures = Array.from({ length: 16 }, (_, field) => {
    const bands = () => ({ semanticBand: field % 3 ? random(4) : 0,
      areaBand: random(64), visibilityBand: random(256), densityBand: random(256) });
    const residents = new Map(Array.from({ length: count }, (_, i) => [`r${i}`, {
      ...bands(), key: `r${i}`, state: 'visible', admittedAt: random(4000),
      disagreementSince: random(4000), currentUtilityBand: random(1000),
    }]));
    const targets = new Map(Array.from({ length: count }, (_, i) => [`t${i}`, {
      ...bands(), key: `t${i}`, utilityBand: random(1000),
    }]));
    const evidence = new Map([...targets.keys()].map(key => [key, { targetEnteredAt: random(4000) }]));
    return { residents, targets, evidence };
  });
  const config = { maxVisible: count, spatiallyDrivenService: true,
    forceMaxStick: false, allowTargetShortfallExits: false };
  const before = new Baseline(config), after = new Current(config);
  const run = (manager, input) => manager._deriveNextUpdateAt(3000, input.residents,
    input.targets, input.evidence, manager.config, { replacement: { tokens: 0 }, vacancy: { tokens: 0 } });
  for (const input of fixtures) assert.equal(run(after, input), run(before, input));
  const repetitions = Math.max(2, Math.floor(960 / count));
  const time = manager => {
    const start = performance.now();
    for (let i = 0; i < repetitions; i++) for (const fixture of fixtures) run(manager, fixture);
    return (performance.now() - start) / (repetitions * fixtures.length);
  };
  time(before); time(after);
  const oldTimes = [], newTimes = [];
  for (let round = 0; round < 9; round++) {
    if (round % 2) { newTimes.push(time(after)); oldTimes.push(time(before)); }
    else { oldTimes.push(time(before)); newTimes.push(time(after)); }
  }
  results.push({ cohortSize: count, identicalFields: fixtures.length,
    baselineMs: median(oldTimes), currentMs: median(newTimes),
    speedup: median(oldTimes) / median(newTimes), oldTimes, newTimes });
}
console.log(JSON.stringify({ kind: 'CPU membership deadline microbenchmark, not frame FPS',
  node: process.version, results }, null, 2));
