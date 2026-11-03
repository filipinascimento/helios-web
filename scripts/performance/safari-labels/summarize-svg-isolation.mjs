import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { summarizeFrames } from './svg-isolation-scene.js';

const [directory, tag, output] = process.argv.slice(2);
assert(output, 'Usage: node summarize-svg-isolation.mjs DIRECTORY TAG NEW_JSON');
const evidence = [];
const read = name => {
  const file = `${name}.json`, bytes = fs.readFileSync(path.join(directory, file));
  evidence.push({ file, sha256: createHash('sha256').update(bytes).digest('hex') });
  return JSON.parse(bytes);
};
const meta = read(`${tag}-meta`), done = read(`${tag}-done`);
assert.equal(done.complete, true); assert.deepEqual(done.errors, []);
assert.equal(done.trials.length, meta.counts.length * meta.conditions.length * meta.repetitions);
const trials = done.trials.map((name, index) => {
  const d = read(name);
  assert.equal(d.index, index); assert.equal(d.valid, true);
  assert.deepEqual(d.errors, []); assert.deepEqual(d.events, []);
  assert(d.frames.at(-1).at >= meta.duration);
  assert(d.samples.every(s => s.count === d.count && s.domCount === (d.condition === 'empty' ? 0 : d.count)));
  assert(d.samples.every(s => new Set(s.ids).size === d.count));
  assert.deepEqual(d.summary, summarizeFrames(d.frames));
  const uniqueIds = new Set(d.samples.flatMap(s => s.ids)).size;
  if (['static', 'moving', 'cluster'].includes(d.condition)) assert.equal(uniqueIds, d.count);
  else assert(uniqueIds > d.count * 3, 'Turnover must actually replace identities');
  const minSpanX = Math.min(...d.samples.map(s => s.spanX)), maxSpanX = Math.max(...d.samples.map(s => s.spanX));
  if (['cluster', 'combined', 'hidden', 'empty'].includes(d.condition)) assert(minSpanX < maxSpanX * .12, 'Must contract and expand');
  return { index, repeat: d.repeat, count: d.count, condition: d.condition, ...d.summary,
    slowIntervalPercent: d.summary.intervalsOver25Ms * 100 / (d.frames.length - 1),
    uniqueIds, minSpanX, maxSpanX, minVisible: Math.min(...d.samples.map(s => s.visible)), maxVisible: Math.max(...d.samples.map(s => s.visible)),
    phase: Object.fromEntries(['orbit', 'concentrate', 'expand', 'zoom / rotate'].map(phase => [phase, summarizeFrames(d.frames.filter(f => f.phase === phase && f.at < meta.duration))])) };
});
const median = values => { const a = [...values].sort((a, b) => a - b); return (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2; };
const conditions = meta.counts.flatMap(count => meta.conditions.map(condition => {
  const rows = trials.filter(t => t.count === count && t.condition === condition);
  assert.equal(rows.length, meta.repetitions);
  const result = { count, condition, repetitions: rows.length };
  for (const key of ['callbacksPerSecond', 'intervalP95Ms', 'intervalP99Ms', 'intervalMaxMs', 'slowIntervalPercent', 'prepareMeanMs', 'svgMeanMs', 'svgP95Ms', 'uniqueIds', 'minSpanX', 'maxSpanX']) result[key] = median(rows.map(r => r[key]));
  return result;
}));
const report = { meta, validation: { complete: true, trials: trials.length, capturedErrors: 0, hiddenOrBlurredTrials: 0, exactDomCounts: true, actualTurnoverAndContraction: true }, conditions, trials, evidence };
fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
console.table(conditions);
