import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { CpuLabelCandidateReducer } from '../src/labels/CpuLabelCandidateReducer.js';
import { LabelCanonicalSelector } from '../src/labels/LabelCanonicalSelector.js';

const VIEWPORT = Object.freeze({ width: 1920, height: 1080, pixelRatio: 1 });
const SAMPLE_CAP = 4096;
const MAX_VISIBLE = 120;
const REDUCER_CONFIG = Object.freeze({
  tileSizePx: 48,
  perTileLimit: 3,
  globalReservoirSize: 480,
  maxReducedCandidates: 2880,
  viewportMarginPx: 64,
  minScreenRadiusPx: 0,
});
const SELECTOR_CONFIG = Object.freeze({
  maxVisible: MAX_VISIBLE,
  collisionClearancePx: 6,
  viewportPaddingPx: 0,
  offsetPx: 8,
  viewport: VIEWPORT,
});

function parsePositiveIntegers(value, fallback, name) {
  if (!value) return [...fallback];
  const values = String(value).split(',').map((entry) => Number(entry.trim()));
  if (values.length === 0 || values.some((entry) => !Number.isSafeInteger(entry) || entry <= 0)) {
    throw new RangeError(`${name} must contain positive integers`);
  }
  return [...new Set(values)];
}

function mix32(input) {
  let value = input >>> 0;
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return (value ^ (value >>> 16)) >>> 0;
}

function createScene(count, seed) {
  const ids = new Uint32Array(count);
  const anchorX = new Float32Array(count);
  const anchorY = new Float32Array(count);
  const screenRadiusPx = new Float32Array(count);
  const areaBand = new Uint8Array(count);
  const visibilityBand = new Uint8Array(count);
  const densityBand = new Uint8Array(count);
  const semanticBand = new Uint8Array(count);
  const widthPx = new Float32Array(count);
  const heightPx = new Float32Array(count);
  for (let index = 0; index < count; index += 1) {
    const identityHash = mix32(index ^ Math.imul(seed, 0x9e3779b9));
    const xHash = mix32(identityHash ^ 0x85ebca6b);
    const yHash = mix32(identityHash ^ 0xc2b2ae35);
    const featureHash = mix32(identityHash ^ 0x27d4eb2f);
    ids[index] = index;
    anchorX[index] = (xHash / 0x1_0000_0000) * VIEWPORT.width;
    anchorY[index] = (yHash / 0x1_0000_0000) * VIEWPORT.height;
    screenRadiusPx[index] = 1 + ((featureHash & 0xff) / 32);
    areaBand[index] = (featureHash >>> 28) & 0x0f;
    visibilityBand[index] = 192 + ((featureHash >>> 16) & 0x3f);
    densityBand[index] = (featureHash >>> 8) & 0x0f;
    semanticBand[index] = (featureHash >>> 24) & 0xff;
    widthPx[index] = 36 + (featureHash & 0x3f);
    heightPx[index] = 14 + ((featureHash >>> 6) & 0x07);
  }
  return {
    count,
    ids,
    anchorX,
    anchorY,
    screenRadiusPx,
    areaBand,
    visibilityBand,
    densityBand,
    semanticBand,
    widthPx,
    heightPx,
  };
}

function evenlySampleColumns(source, cap = SAMPLE_CAP) {
  const count = Math.min(source.count, cap);
  if (count === source.count) return source;
  const result = { count };
  for (const [name, column] of Object.entries(source)) {
    if (name === 'count') continue;
    const sampled = new column.constructor(count);
    for (let index = 0; index < count; index += 1) {
      const sourceIndex = Math.min(
        source.count - 1,
        Math.floor(((index + 0.5) * source.count) / count),
      );
      sampled[index] = column[sourceIndex];
    }
    result[name] = sampled;
  }
  return result;
}

function reduceAndSelect(reducer, selector, columns) {
  const startedAt = performance.now();
  const reduction = reducer.reduce({
    sceneCandidates: columns,
    identityEpoch: 1,
    viewport: VIEWPORT,
    config: REDUCER_CONFIG,
  });
  const reducedAt = performance.now();
  const target = selector.select(reduction, SELECTOR_CONFIG);
  const selectedAt = performance.now();
  return {
    reduction,
    target,
    reduceMs: reducedAt - startedAt,
    selectMs: selectedAt - reducedAt,
    totalMs: selectedAt - startedAt,
  };
}

function hashIds(ids) {
  let hash = 2166136261;
  for (const id of ids) hash = Math.imul(hash ^ (Number(id) >>> 0), 16777619) >>> 0;
  return hash.toString(16).padStart(8, '0');
}

function summarize(exact, sparse) {
  const exactIds = new Set(exact.target.ids);
  const sparseIds = new Set(sparse.target.ids);
  let overlap = 0;
  for (const id of sparseIds) if (exactIds.has(id)) overlap += 1;
  const exactUtility = exact.target.entries.reduce((sum, entry) => sum + entry.utilityBand, 0);
  const sparseUtility = sparse.target.entries.reduce((sum, entry) => sum + entry.utilityBand, 0);
  const occupiedCells = (target) => new Set(target.entries.map((entry) => (
    `${Math.floor(entry.anchorX / 96)}:${Math.floor(entry.anchorY / 96)}`
  ))).size;
  const union = new Set([...exactIds, ...sparseIds]).size;
  return {
    exact: {
      candidateCount: exact.reduction.canonicalCandidates.count,
      selectedCount: exact.target.count,
      idHash: hashIds(exact.target.ids),
      utility: exactUtility,
      occupied96PxCells: occupiedCells(exact.target),
      reduceMs: exact.reduceMs,
      selectMs: exact.selectMs,
      totalMs: exact.totalMs,
    },
    sparse: {
      candidateCount: sparse.reduction.canonicalCandidates.count,
      selectedCount: sparse.target.count,
      idHash: hashIds(sparse.target.ids),
      utility: sparseUtility,
      occupied96PxCells: occupiedCells(sparse.target),
      reduceMs: sparse.reduceMs,
      selectMs: sparse.selectMs,
      totalMs: sparse.totalMs,
    },
    quality: {
      overlapCount: overlap,
      overlapFractionOfExact: exactIds.size ? overlap / exactIds.size : 1,
      jaccard: union ? overlap / union : 1,
      utilityRatio: exactUtility ? sparseUtility / exactUtility : 1,
      occupiedCellRatio: occupiedCells(exact.target)
        ? occupiedCells(sparse.target) / occupiedCells(exact.target)
        : 1,
    },
    speedup: exact.totalMs / Math.max(sparse.totalMs, 1e-9),
  };
}

function aggregate(rows, path) {
  const values = rows.map((row) => path(row)).sort((a, b) => a - b);
  return {
    min: values[0],
    median: values[Math.floor(values.length / 2)],
    max: values.at(-1),
  };
}

const counts = parsePositiveIntegers(
  process.env.HELIOS_LABEL_QUALITY_COUNTS,
  [2_000, 20_000],
  'HELIOS_LABEL_QUALITY_COUNTS',
);
const seeds = parsePositiveIntegers(
  process.env.HELIOS_LABEL_QUALITY_SEEDS,
  [1, 2, 3, 4, 5],
  'HELIOS_LABEL_QUALITY_SEEDS',
);
const reducer = new CpuLabelCandidateReducer(REDUCER_CONFIG);
const selector = new LabelCanonicalSelector(SELECTOR_CONFIG);
const report = {
  probe: 'cpu-label-sparse-quality',
  path: 'production reducer and canonical selector; host-equivalent deterministic 4096-ID sample',
  config: { counts, seeds, sampleCap: SAMPLE_CAP, maxVisible: MAX_VISIBLE },
  cases: [],
};

for (const nodeCount of counts) {
  const rows = [];
  for (const seed of seeds) {
    const exactColumns = createScene(nodeCount, seed);
    const sparseColumns = evenlySampleColumns(exactColumns);
    const exact = reduceAndSelect(reducer, selector, exactColumns);
    const sparse = reduceAndSelect(reducer, selector, sparseColumns);
    assert.equal(exact.target.count, MAX_VISIBLE);
    assert.equal(sparse.target.count, MAX_VISIBLE);
    rows.push({ seed, sampledCount: sparseColumns.count, ...summarize(exact, sparse) });
  }
  report.cases.push({
    nodeCount,
    rows,
    summary: {
      overlapFractionOfExact: aggregate(rows, (row) => row.quality.overlapFractionOfExact),
      utilityRatio: aggregate(rows, (row) => row.quality.utilityRatio),
      occupiedCellRatio: aggregate(rows, (row) => row.quality.occupiedCellRatio),
      exactTotalMs: aggregate(rows, (row) => row.exact.totalMs),
      sparseTotalMs: aggregate(rows, (row) => row.sparse.totalMs),
      speedup: aggregate(rows, (row) => row.speedup),
    },
  });
}

const output = `${JSON.stringify(report, null, 2)}\n`;
if (process.env.HELIOS_LABEL_QUALITY_OUTPUT) {
  await writeFile(process.env.HELIOS_LABEL_QUALITY_OUTPUT, output);
}
process.stdout.write(output);
