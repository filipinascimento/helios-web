import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const [directory, tag, output] = process.argv.slice(2);
assert(directory && tag && output, 'Usage: node summarize-fixed-overlay.mjs DIRECTORY TAG NEW_OUTPUT_JSON');
const evidence = [];
function read(suffix) {
  const file = `${tag}-${suffix}.json`, bytes = fs.readFileSync(path.join(directory, file));
  evidence.push({ file, sha256: crypto.createHash('sha256').update(bytes).digest('hex') });
  return JSON.parse(bytes);
}
const median = values => {
  const sorted = [...values].sort((a, b) => a - b), middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};
function timing(values) {
  assert(values.length > 1, 'Missing timing samples');
  const sorted = [...values].sort((a, b) => a - b);
  return { mean: values.reduce((a, b) => a + b, 0) / values.length,
    p95: sorted[Math.floor((sorted.length - 1) * .95)], max: sorted.at(-1) };
}
const meta = read('meta'), done = read('done');
assert.equal(done.trials, 16); assert.equal(done.count, 120);
assert.equal(meta.count, 120); assert.equal(meta.fixed.length, 120);
assert.equal(done.epoch, meta.epoch); assert.deepEqual(done.errors, []);
const firstHalf = done.conditions.slice(0, 8);
assert.equal(new Set(firstHalf).size, 8);
assert.deepEqual(done.conditions.slice(8), [...firstHalf].reverse());
const trials = done.conditions.map((condition, index) => {
  const trial = read(`${String(index).padStart(2, '0')}-${condition}`);
  assert.equal(trial.index, index); assert.equal(trial.condition, condition);
  assert.equal(trial.count, 120); assert.equal(trial.epoch, meta.epoch);
  assert.equal(trial.endEpoch, meta.epoch); assert.equal(trial.alpha, meta.alpha);
  assert.deepEqual(trial.errors, []); assert(trial.elapsedMs >= 12000);
  assert.deepEqual(trial.finalPose, meta.pose);
  assert(trial.events.length > 0);
  for (const event of trial.events) {
    assert.equal(event.labels, 120); assert.equal(event.epoch, meta.epoch);
  }
  const intervals = trial.frames.slice(1).map((value, i) => value - trial.frames[i]);
  assert(intervals.every(value => value > 0), 'Invalid RAF timestamps');
  const suppressGraph = condition === 'frozen-moving' || condition === 'blank-moving';
  assert(suppressGraph ? trial.renders.length === 0 : trial.renders.length > 0);
  return { index, condition, elapsedMs: trial.elapsedMs, rafCallbacks: trial.frames.length,
    rafCallbacksPerSecond: (trial.frames.length - 1) * 1000 / (trial.frames.at(-1) - trial.frames[0]),
    rafIntervalMs: timing(intervals), graphSubmissionsPerSecond: trial.renders.length * 1000 / trial.elapsedMs,
    domUpdateMs: timing(trial.domMs), count: trial.count, epoch: trial.endEpoch };
});
const conditions = firstHalf.map(condition => {
  const selected = trials.filter(trial => trial.condition === condition);
  return { condition, repetitions: selected.length,
    medianRafCallbacksPerSecond: median(selected.map(trial => trial.rafCallbacksPerSecond)),
    medianRafP95Ms: median(selected.map(trial => trial.rafIntervalMs.p95)),
    medianGraphSubmissionsPerSecond: median(selected.map(trial => trial.graphSubmissionsPerSecond)),
    medianMeanDomUpdateMs: median(selected.map(trial => trial.domUpdateMs.mean)) };
});
const result = { tag, source: meta.source, protocol: meta.protocol, userAgent: meta.userAgent,
  viewport: meta.viewport, pose: meta.pose, count: meta.count, epoch: meta.epoch, alpha: meta.alpha,
  validation: { complete: true, unchangedEpochAndAlpha: true, fixedCount: true,
    identicalFinalPose: true, capturedErrors: 0, forwardReverseOrder: true },
  limitations: ['RAF and render submissions are not presented frames.',
    'Synthetic common translation holds text, style and identity fixed; it does not reproduce normal node attachment or membership work.',
    'Frozen/blank conditions suppress graph draws; no-blur removes UI styling. These are diagnostic controls, not accepted optimizations.',
    'Two repetitions per condition on one stopped scene; no GPU timestamps or browser paint/compositing trace.'],
  conditions, trials, evidence };
fs.writeFileSync(output, `${JSON.stringify(result, null, 2)}\n`, { flag: 'wx' });
console.table(conditions);
