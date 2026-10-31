import test from 'node:test';
import assert from 'node:assert/strict';
import { coordinate, fillEdgeChunk, summarize, parseOptions, comparePair } from '../scripts/performance/core.mjs';

test('benchmark graph generation is deterministic and independent of edge chunk boundaries', () => {
  assert.equal(coordinate(1000000, 2, 42), coordinate(1000000, 2, 42));
  assert.notEqual(coordinate(1000000, 2, 42), coordinate(1000000, 2, 43));
  const all = fillEdgeChunk(new Uint32Array(400), 0, 200, 100, 2);
  const chunks = new Uint32Array(400);
  for (let start = 0; start < 200; start += 17) {
    chunks.set(fillEdgeChunk(new Uint32Array(34), start, Math.min(17, 200 - start), 100, 2), start * 2);
  }
  assert.deepEqual(chunks, all);
  assert.ok([...all].every((id) => id >= 0 && id < 100));
  assert.equal(new Set(Array.from({ length: 200 }, (_, i) => `${all[2 * i]}:${all[2 * i + 1]}`)).size, 200);
});

test('benchmark options enforce explicit valid backends and do not lower requested scale', () => {
  assert.deepEqual(parseOptions(['--suite', 'scale']).nodes, [100000, 1000000, 2000000]);
  assert.deepEqual(parseOptions(['--suite', 'capacity']).nodes, [5000000]);
  assert.equal(parseOptions(['--gpuTiming', 'true']).gpuTiming, true);
  assert.deepEqual(parseOptions(['--cases', 'weightedColors3d,weightedFilters3d']).cases, ['weightedColors3d', 'weightedFilters3d']);
  assert.deepEqual(parseOptions(['--cases', 'picking2d,picking3d,advancedPicking3d']).cases, ['picking2d', 'picking3d', 'advancedPicking3d']);
  for (const args of [['--nodes', 'NaN'], ['--renderer', 'auto'], ['--headed', 'maybe'],
    ['--cases', 'missing'], ['--cases', 'toString'], ['--frames', '0'], ['--nodes', '100,100'], ['--unknown', '1']]) {
    assert.throws(() => parseOptions(args));
  }
});

test('benchmark statistics use nearest-rank percentiles and reject broken samples', () => {
  assert.deepEqual(summarize([4, 1, 3, 2]), { count: 4, mean: 2.5, p50: 2, p95: 4, min: 1, max: 4 });
  assert.throws(() => summarize([]));
  assert.throws(() => summarize([NaN]));
});

test('failed, unsupported, or mismatched workloads cannot become speedups', () => {
  const before = { status: 'ok', contract: { nodes: 1000000, backend: 'webgpu' },
    metrics: { renderIntervalMs: { p95: 20 }, cpuSubmissionMs: { p50: 4 }, completedWindowMsPerFrame: 25 } };
  const after = structuredClone(before);
  after.metrics.renderIntervalMs.p95 = 15;
  after.metrics.completedWindowMsPerFrame = 20;
  assert.equal(comparePair(before, after).p95IntervalChangePercent, -25);
  assert.ok(Math.abs(comparePair(before, after).completedWindowChangePercent + 20) < 1e-10);
  assert.equal(comparePair(before, { ...after, status: 'unsupported' }).comparable, false);
  assert.equal(comparePair(before, { ...after, status: 'failed' }).comparable, false);
  assert.equal(comparePair(before, { ...after, contract: { nodes: 10000, backend: 'webgpu' } }).comparable, false);
  assert.equal(comparePair(before, { ...after, contract: { nodes: 1000000, backend: 'webgl2' } }).comparable, false);
});

test('picking comparisons require the same complete result trace', () => {
  const before = { status: 'ok', contract: { picking: true, frames: 2 },
    metrics: { renderIntervalMs: { p95: 20 }, cpuSubmissionMs: { p50: 4 },
      pickRequestMs: { p50: 10, p95: 20 }, completedWindowMsPerFrame: 25 },
    raw: { pickResults: [{ node: 1, edge: -1 }, { node: -1, edge: 3 }] } };
  const after = structuredClone(before); after.metrics.pickRequestMs.p50 = 5;
  assert.equal(comparePair(before, after).pickingRequestP50ChangePercent, -50);
  after.raw.pickResults[1].edge = 4;
  assert.equal(comparePair(before, after).comparable, false);
  after.raw.pickResults.pop(); assert.equal(comparePair(before, after).comparable, false);
});


test('state comparisons require the complete matching mutation trace', () => {
  const before = { status: 'ok', contract: { mutation: 'states', frames: 2 }, raw: { mutationStates: [{ index: 0, stateCount: 1, value: 8 }, { index: 1, stateCount: 1, value: 0 }] },
    metrics: { renderIntervalMs: { p95: 20 }, cpuSubmissionMs: { p50: 4 }, completedWindowMsPerFrame: 25 } };
  const after = structuredClone(before); assert.equal(comparePair(before, after).comparable, true);
  after.raw.mutationStates[1].stateCount = 2; assert.equal(comparePair(before, after).comparable, false);
});
