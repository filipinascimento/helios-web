import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import {
  ABSOLUTE_MAX_REDUCED_LABEL_CANDIDATES,
  CpuLabelCandidateReducer,
} from '../src/labels/CpuLabelCandidateReducer.js';

const DEFAULT_COUNTS = Object.freeze([10_000, 100_000, 1_000_000]);
const VIEWPORT = Object.freeze({ width: 1920, height: 1080, pixelRatio: 1 });
const UINT32_RANGE = 0x1_0000_0000;

function positiveInteger(value, fallback, name) {
  if (value == null || value === '') return fallback;
  const numeric = Number(value);
  if (!Number.isSafeInteger(numeric) || numeric <= 0) {
    throw new RangeError(`${name} must be a positive safe integer`);
  }
  return numeric;
}

function nonNegativeInteger(value, fallback, name) {
  if (value == null || value === '') return fallback;
  const numeric = Number(value);
  if (!Number.isSafeInteger(numeric) || numeric < 0) {
    throw new RangeError(`${name} must be a non-negative safe integer`);
  }
  return numeric;
}

function parseCounts(value) {
  if (!value) return [...DEFAULT_COUNTS];
  const entries = String(value)
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (entries.length === 0) throw new RangeError('HELIOS_LABEL_PERF_COUNTS cannot be empty');
  const counts = entries.map((entry) => (
    positiveInteger(entry, null, 'HELIOS_LABEL_PERF_COUNTS')
  ));
  if (counts.some((count) => count > 0xffff_ffff)) {
    throw new RangeError('HELIOS_LABEL_PERF_COUNTS cannot exceed the Uint32 ID address space');
  }
  return [...new Set(counts)];
}

function mix32(input) {
  let value = input >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return (value ^ (value >>> 16)) >>> 0;
}

function createColumnarScene(count) {
  const ids = new Uint32Array(count);
  const anchorX = new Float32Array(count);
  const anchorY = new Float32Array(count);
  const screenRadiusPx = new Float32Array(count);
  const areaBand = new Uint8Array(count);
  const visibilityBand = new Uint8Array(count);
  const densityBand = new Uint8Array(count);
  const semanticBand = new Uint8Array(count);

  for (let index = 0; index < count; index += 1) {
    const xHash = mix32(index + 1);
    const yHash = mix32(xHash ^ 0x9e3779b9);
    const featureHash = mix32(yHash ^ 0x85ebca6b);
    ids[index] = index;
    anchorX[index] = (xHash / UINT32_RANGE) * VIEWPORT.width;
    anchorY[index] = (yHash / UINT32_RANGE) * VIEWPORT.height;
    screenRadiusPx[index] = 1 + ((featureHash & 0xff) / 32);
    areaBand[index] = (featureHash >>> 28) & 0x0f;
    visibilityBand[index] = 192 + ((featureHash >>> 16) & 0x3f);
    densityBand[index] = (featureHash >>> 8) & 0x0f;
    semanticBand[index] = (featureHash >>> 24) & 0xff;
  }

  const columns = Object.freeze({
    count,
    ids,
    anchorX,
    anchorY,
    screenRadiusPx,
    areaBand,
    visibilityBand,
    densityBand,
    semanticBand,
  });
  const inputBytes = ids.byteLength
    + anchorX.byteLength
    + anchorY.byteLength
    + screenRadiusPx.byteLength
    + areaBand.byteLength
    + visibilityBand.byteLength
    + densityBand.byteLength
    + semanticBand.byteLength;
  return { columns, inputBytes };
}

function memorySnapshot() {
  const value = process.memoryUsage();
  return {
    heapUsedBytes: value.heapUsed,
    rssBytes: value.rss,
    externalBytes: value.external,
    arrayBuffersBytes: value.arrayBuffers,
  };
}

function memoryDelta(after, before) {
  return {
    heapUsedDeltaBytes: after.heapUsedBytes - before.heapUsedBytes,
    rssDeltaBytes: after.rssBytes - before.rssBytes,
    externalDeltaBytes: after.externalBytes - before.externalBytes,
    arrayBuffersDeltaBytes: after.arrayBuffersBytes - before.arrayBuffersBytes,
  };
}

function round(value, digits = 3) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function percentile(sorted, fraction) {
  if (sorted.length === 0) return null;
  const index = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil(sorted.length * fraction) - 1),
  );
  return sorted[index];
}

function summarize(values) {
  const sorted = [...values].sort((left, right) => left - right);
  const mean = sorted.reduce((total, value) => total + value, 0) / sorted.length;
  return {
    min: round(sorted[0]),
    median: round(percentile(sorted, 0.5)),
    p95: round(percentile(sorted, 0.95)),
    mean: round(mean),
    max: round(sorted[sorted.length - 1]),
  };
}

function outputIdHash(ids) {
  let hash = 2166136261;
  for (let index = 0; index < ids.length; index += 1) {
    hash = Math.imul(hash ^ (Number(ids[index]) >>> 0), 16777619) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function assertBoundedReduction(result, caps, nodeCount) {
  const candidates = result.canonicalCandidates;
  const metrics = result.reductionMetrics;
  assert.equal(metrics.scannedCount, nodeCount, 'the reducer must scan the requested column count');
  assert.ok(metrics.eligibleCount <= metrics.scannedCount, 'eligible count cannot exceed scanned count');
  assert.equal(candidates.count, metrics.candidateCount, 'output count and metrics must agree');
  assert.ok(candidates.count <= caps.maxReducedCandidates, 'candidate output exceeded its hard cap');
  assert.ok(metrics.normalTileCount <= caps.maxTileBucketsPerGrid, 'normal-grid scratch exceeded its cap');
  assert.ok(metrics.shiftedTileCount <= caps.maxTileBucketsPerGrid, 'shifted-grid scratch exceeded its cap');
  assert.ok(metrics.globalReservoirCount <= caps.globalReservoirSize, 'global reservoir exceeded its cap');
  assert.ok(
    metrics.coverageWinnerCount <= caps.maxTileBucketsPerGrid * 2,
    'coverage winners exceeded the two bounded grids',
  );
  assert.ok(
    (metrics.normalTileCount + metrics.shiftedTileCount) * caps.perTileLimit
      + metrics.globalReservoirCount
      <= caps.maxRetainedScratchCandidateRecords,
    'retained tile/reservoir candidate scratch exceeded its aggregate cap',
  );
  for (const [name, column] of Object.entries(candidates)) {
    if (name === 'count' || column == null || !Number.isFinite(column.length)) continue;
    assert.equal(column.length, candidates.count, `${name} must remain bounded by candidate count`);
  }
}

function compactMetrics(metrics) {
  return {
    scannedCount: metrics.scannedCount,
    eligibleCount: metrics.eligibleCount,
    candidateCount: metrics.candidateCount,
    maxReducedCandidates: metrics.maxReducedCandidates,
    normalTileCount: metrics.normalTileCount,
    shiftedTileCount: metrics.shiftedTileCount,
    globalReservoirCount: metrics.globalReservoirCount,
    coverageWinnerCount: metrics.coverageWinnerCount,
    duplicateMergeCount: metrics.duplicateMergeCount,
    capDropCount: metrics.capDropCount,
    normalTileRejectedOffers: metrics.normalTileRejectedOffers,
    shiftedTileRejectedOffers: metrics.shiftedTileRejectedOffers,
    capped: metrics.capped,
  };
}

const counts = parseCounts(process.env.HELIOS_LABEL_PERF_COUNTS);
const runs = positiveInteger(process.env.HELIOS_LABEL_PERF_RUNS, 3, 'HELIOS_LABEL_PERF_RUNS');
const warmupRuns = nonNegativeInteger(
  process.env.HELIOS_LABEL_PERF_WARMUP_RUNS,
  1,
  'HELIOS_LABEL_PERF_WARMUP_RUNS',
);
const maxReducedCandidates = Math.min(
  ABSOLUTE_MAX_REDUCED_LABEL_CANDIDATES,
  positiveInteger(
    process.env.HELIOS_LABEL_PERF_MAX_REDUCED,
    2048,
    'HELIOS_LABEL_PERF_MAX_REDUCED',
  ),
);
const perTileLimit = 3;
const maxTileBucketsPerGrid = Math.max(
  1,
  Math.ceil(maxReducedCandidates / (2 * perTileLimit)),
);
const globalReservoirSize = Math.min(256, maxReducedCandidates);
const caps = Object.freeze({
  maxReducedCandidates,
  perTileLimit,
  maxTileBucketsPerGrid,
  globalReservoirSize,
  maxRetainedScratchCandidateRecords:
    maxTileBucketsPerGrid * perTileLimit * 2 + globalReservoirSize,
});
const reducerConfig = Object.freeze({
  tileSizePx: 48,
  perTileLimit,
  globalReservoirSize,
  maxReducedCandidates,
  maxTileBucketsPerGrid,
  viewportMarginPx: 0,
  minScreenRadiusPx: 0,
});
const reducer = new CpuLabelCandidateReducer(reducerConfig);
const report = {
  probe: 'cpu-label-candidate-reduction',
  path: 'production CpuLabelCandidateReducer with CPU/WASM-style columnar input',
  measuresGpuLatency: false,
  runtime: {
    node: process.version,
    platform: process.platform,
    architecture: process.arch,
    explicitGc: typeof globalThis.gc === 'function',
  },
  config: {
    counts,
    runs,
    warmupRuns,
    viewport: VIEWPORT,
    reducer: reducerConfig,
    caps,
  },
  cases: [],
};

for (const nodeCount of counts) {
  process.stderr.write(`[labels:cpu] generating ${nodeCount.toLocaleString('en-US')} columns\n`);
  const generationStarted = performance.now();
  let { columns: sceneCandidates, inputBytes } = createColumnarScene(nodeCount);
  const generationElapsedMs = performance.now() - generationStarted;

  for (let index = 0; index < warmupRuns; index += 1) {
    reducer.reduce({ sceneCandidates, identityEpoch: 1, viewport: VIEWPORT });
  }
  globalThis.gc?.();

  const samples = [];
  let expectedOutputIdHash = null;
  for (let run = 0; run < runs; run += 1) {
    globalThis.gc?.();
    const memoryBefore = memorySnapshot();
    const started = performance.now();
    let reduction = reducer.reduce({ sceneCandidates, identityEpoch: 1, viewport: VIEWPORT });
    const elapsedMs = performance.now() - started;
    const memoryWithOutput = memorySnapshot();

    assertBoundedReduction(reduction, caps, nodeCount);
    const idHash = outputIdHash(reduction.canonicalCandidates.ids);
    if (expectedOutputIdHash == null) expectedOutputIdHash = idHash;
    assert.equal(idHash, expectedOutputIdHash, 'identical columnar input must produce identical output IDs');
    const metrics = compactMetrics(reduction.reductionMetrics);
    reduction = null;
    globalThis.gc?.();
    const memoryAfterRelease = memorySnapshot();

    samples.push({
      run: run + 1,
      elapsedMs: round(elapsedMs),
      throughputNodesPerSecond: Math.round(nodeCount / Math.max(elapsedMs / 1000, 1e-9)),
      ...memoryDelta(memoryWithOutput, memoryBefore),
      postRelease: memoryDelta(memoryAfterRelease, memoryBefore),
      outputIdHash: idHash,
      metrics,
    });
  }

  report.cases.push({
    nodeCount,
    syntheticInputBytes: inputBytes,
    generationElapsedMs: round(generationElapsedMs),
    outputIdHash: expectedOutputIdHash,
    summary: {
      elapsedMs: summarize(samples.map((sample) => sample.elapsedMs)),
      throughputNodesPerSecond: summarize(samples.map((sample) => sample.throughputNodesPerSecond)),
      heapUsedDeltaBytes: summarize(samples.map((sample) => sample.heapUsedDeltaBytes)),
      rssDeltaBytes: summarize(samples.map((sample) => sample.rssDeltaBytes)),
      postReleaseHeapUsedDeltaBytes: summarize(
        samples.map((sample) => sample.postRelease.heapUsedDeltaBytes),
      ),
      postReleaseRssDeltaBytes: summarize(
        samples.map((sample) => sample.postRelease.rssDeltaBytes),
      ),
    },
    metrics: samples[0].metrics,
    samples,
    capAssertionsPassed: true,
  });

  sceneCandidates = null;
  globalThis.gc?.();
}

const serialized = `${JSON.stringify(report, null, 2)}\n`;
if (process.env.HELIOS_LABEL_PERF_OUTPUT) {
  await writeFile(process.env.HELIOS_LABEL_PERF_OUTPUT, serialized);
  process.stderr.write(`[labels:cpu] wrote ${process.env.HELIOS_LABEL_PERF_OUTPUT}\n`);
}
process.stdout.write(serialized);
