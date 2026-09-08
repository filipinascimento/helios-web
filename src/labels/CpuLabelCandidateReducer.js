import {
  DEFAULT_LABEL_AREA_THRESHOLDS_PX2,
  DEFAULT_LABEL_DENSITY_THRESHOLDS,
  DEFAULT_LABEL_PRIORITY_WEIGHTS,
  LABEL_VALIDITY_FLAGS,
  assertSceneOnlyLabelInput,
  compareStableIds,
  computeLabelPackedPriority,
  labelHandleKey,
  normalizeLabelBand,
  normalizeLabelPriorityWeights,
  quantizeLabelThresholdBand,
} from './labelTypes.js';

export const ABSOLUTE_MAX_REDUCED_LABEL_CANDIDATES = 8192;

export const DEFAULT_CPU_LABEL_REDUCER_OPTIONS = Object.freeze({
  tileSizePx: 48,
  perTileLimit: 3,
  globalReservoirSize: 256,
  maxReducedCandidates: 2048,
  maxTileBucketsPerGrid: 4096,
  viewportMarginPx: 0,
  minScreenRadiusPx: 0,
  priorityWeights: DEFAULT_LABEL_PRIORITY_WEIGHTS,
  areaThresholdsPx2: DEFAULT_LABEL_AREA_THRESHOLDS_PX2,
  densityThresholds: DEFAULT_LABEL_DENSITY_THRESHOLDS,
});

function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function boundedInteger(value, minimum, maximum, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.trunc(number)));
}

function isStableValue(value) {
  if (typeof value === 'number') return Number.isFinite(value);
  return typeof value === 'bigint'
    || typeof value === 'string'
    || typeof value === 'boolean';
}

function compareRecords(a, b) {
  if (a.packedPriority !== b.packedPriority) return b.packedPriority - a.packedPriority;
  if (a.semanticBand !== b.semanticBand) return b.semanticBand - a.semanticBand;
  const handleOrder = compareStableIds(a.identityEpoch, b.identityEpoch)
    || compareStableIds(a.id, b.id);
  if (handleOrder) return handleOrder;

  // Duplicate handles are invalid scene input, but a complete fallback keeps
  // malformed fixtures deterministic without putting arrival order in policy.
  if (a.areaBand !== b.areaBand) return b.areaBand - a.areaBand;
  if (a.visibilityBand !== b.visibilityBand) return b.visibilityBand - a.visibilityBand;
  if (a.densityBand !== b.densityBand) return a.densityBand - b.densityBand;
  if (a.anchorX !== b.anchorX) return a.anchorX - b.anchorX;
  if (a.anchorY !== b.anchorY) return a.anchorY - b.anchorY;
  if (a.depth !== b.depth) return a.depth - b.depth;
  if (a.widthPx !== b.widthPx) return a.widthPx - b.widthPx;
  return a.heightPx - b.heightPx;
}

function copyRecord(target, source) {
  target.id = source.id;
  target.identityEpoch = source.identityEpoch;
  target.anchorX = source.anchorX;
  target.anchorY = source.anchorY;
  target.depth = source.depth;
  target.areaBand = source.areaBand;
  target.visibilityBand = source.visibilityBand;
  target.densityBand = source.densityBand;
  target.semanticBand = source.semanticBand;
  target.validityFlags = source.validityFlags;
  target.packedPriority = source.packedPriority;
  target.widthPx = source.widthPx;
  target.heightPx = source.heightPx;
  target.payload = source.payload;
  return target;
}

function cloneRecord(source) {
  return copyRecord({}, source);
}

/** Fixed-capacity heap whose root is the worst retained candidate. */
class CandidateTopK {
  constructor(limit) {
    this.limit = limit;
    this.heap = [];
  }

  offer(candidate) {
    if (this.limit <= 0) return false;
    if (this.heap.length < this.limit) {
      this.heap.push(cloneRecord(candidate));
      this._siftUp(this.heap.length - 1);
      return true;
    }
    if (compareRecords(candidate, this.heap[0]) >= 0) return false;
    copyRecord(this.heap[0], candidate);
    this._siftDown(0);
    return true;
  }

  toSorted() {
    return this.heap.slice().sort(compareRecords);
  }

  _siftUp(startIndex) {
    let index = startIndex;
    while (index > 0) {
      const parent = (index - 1) >>> 1;
      if (compareRecords(this.heap[index], this.heap[parent]) <= 0) break;
      [this.heap[index], this.heap[parent]] = [this.heap[parent], this.heap[index]];
      index = parent;
    }
  }

  _siftDown(startIndex) {
    let index = startIndex;
    for (;;) {
      const left = index * 2 + 1;
      if (left >= this.heap.length) return;
      const right = left + 1;
      let worse = left;
      if (right < this.heap.length && compareRecords(this.heap[right], this.heap[left]) > 0) {
        worse = right;
      }
      if (compareRecords(this.heap[worse], this.heap[index]) <= 0) return;
      [this.heap[index], this.heap[worse]] = [this.heap[worse], this.heap[index]];
      index = worse;
    }
  }
}

function hashTile(x, y, seed) {
  let hash = Math.imul(x | 0, 0x45d9f3b) ^ Math.imul(y | 0, 0x119de1f3) ^ seed;
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  hash = Math.imul(hash ^ (hash >>> 16), 0x45d9f3b);
  return (hash ^ (hash >>> 16)) >>> 0;
}

function compareTileSamplingRank(a, b) {
  if (a.hash !== b.hash) return a.hash < b.hash ? -1 : 1;
  if (a.y !== b.y) return a.y - b.y;
  return a.x - b.x;
}

/**
 * A deterministic min-hash reservoir for occupied tiles. This prevents the
 * reducer's scratch state from growing with an extreme viewport/node count.
 */
class BoundedTileGrid {
  constructor({ limit, perTileLimit, seed }) {
    this.limit = limit;
    this.perTileLimit = perTileLimit;
    this.seed = seed;
    this.byRow = new Map();
    this.worstHeap = [];
    this.rejectedTileOffers = 0;
    this.replacedTiles = 0;
  }

  offer(x, y, candidate) {
    const existing = this.byRow.get(y)?.get(x);
    if (existing) {
      existing.candidates.offer(candidate);
      return;
    }

    const hash = hashTile(x, y, this.seed);
    const worst = this.worstHeap[0];
    if (this.worstHeap.length >= this.limit && (
      hash > worst.hash
      || (hash === worst.hash && (y > worst.y || (y === worst.y && x >= worst.x)))
    )) {
      // Most offers in a dense scene belong to tiles outside the reservoir.
      // Reject before allocating a tile, candidate heap, or candidate record.
      this.rejectedTileOffers += 1;
      return;
    }
    const tile = {
      x,
      y,
      hash,
      candidates: new CandidateTopK(this.perTileLimit),
    };
    tile.candidates.offer(candidate);
    let row = this.byRow.get(y);
    if (!row) {
      row = new Map();
      this.byRow.set(y, row);
    }
    row.set(x, tile);
    if (this.worstHeap.length < this.limit) {
      this.worstHeap.push(tile);
      this._siftUp(this.worstHeap.length - 1);
      return;
    }

    const retiredRow = this.byRow.get(worst.y);
    retiredRow.delete(worst.x);
    if (retiredRow.size === 0) this.byRow.delete(worst.y);
    this.worstHeap[0] = tile;
    this.replacedTiles += 1;
    this._siftDown(0);
  }

  finalize() {
    return this.worstHeap.map((tile) => ({
      x: tile.x,
      y: tile.y,
      winners: tile.candidates.toSorted(),
    })).sort((a, b) => (a.y - b.y) || (a.x - b.x));
  }

  _siftUp(startIndex) {
    let index = startIndex;
    while (index > 0) {
      const parent = (index - 1) >>> 1;
      if (compareTileSamplingRank(this.worstHeap[index], this.worstHeap[parent]) <= 0) break;
      [this.worstHeap[index], this.worstHeap[parent]] = [
        this.worstHeap[parent],
        this.worstHeap[index],
      ];
      index = parent;
    }
  }

  _siftDown(startIndex) {
    let index = startIndex;
    for (;;) {
      const left = index * 2 + 1;
      if (left >= this.worstHeap.length) return;
      const right = left + 1;
      let worse = left;
      if (
        right < this.worstHeap.length
        && compareTileSamplingRank(this.worstHeap[right], this.worstHeap[left]) > 0
      ) {
        worse = right;
      }
      if (compareTileSamplingRank(this.worstHeap[worse], this.worstHeap[index]) <= 0) return;
      [this.worstHeap[index], this.worstHeap[worse]] = [
        this.worstHeap[worse],
        this.worstHeap[index],
      ];
      index = worse;
    }
  }
}

function firstColumn(source, names) {
  for (const name of names) {
    if (source?.[name] != null) return source[name];
  }
  return null;
}

function columnValue(column, index, fallback) {
  if (column == null) return fallback;
  if (typeof column === 'function') return column(index);
  if (typeof column !== 'string' && column.length != null) return column[index] ?? fallback;
  return column;
}

function rowValue(row, names, fallback) {
  for (const name of names) {
    if (row?.[name] != null) return row[name];
  }
  return fallback;
}

function createColumnSet(source) {
  return {
    ids: firstColumn(source, ['ids', 'id']),
    handles: firstColumn(source, ['handles', 'handle']),
    identityEpochs: firstColumn(source, ['identityEpochs', 'identityEpoch']),
    anchorX: firstColumn(source, ['anchorX', 'x']),
    anchorY: firstColumn(source, ['anchorY', 'y']),
    depth: firstColumn(source, ['depth', 'z']),
    areaBand: firstColumn(source, ['areaBand']),
    projectedArea: firstColumn(source, ['projectedAreaPx2', 'projectedArea', 'areaPx2', 'area']),
    visibilityBand: firstColumn(source, ['visibilityBand']),
    visibility: firstColumn(source, ['visibleFraction', 'visibility']),
    densityBand: firstColumn(source, ['densityBand']),
    density: firstColumn(source, ['localDensity', 'density']),
    semanticBand: firstColumn(source, ['semanticBand']),
    semantic: firstColumn(source, ['semanticPriority', 'priority']),
    validityFlags: firstColumn(source, ['validityFlags']),
    screenRadiusPx: firstColumn(source, ['screenRadiusPx', 'radiusPx']),
    widthPx: firstColumn(source, ['widthPx', 'labelWidthPx']),
    heightPx: firstColumn(source, ['heightPx', 'labelHeightPx']),
    payloads: firstColumn(source, ['payloads', 'payload']),
  };
}

function resolveOptions(baseOptions, request) {
  assertSceneOnlyLabelInput(request?.config, 'CPU label reducer config');
  const options = { ...baseOptions, ...(request?.config ?? {}) };
  for (const key of Object.keys(DEFAULT_CPU_LABEL_REDUCER_OPTIONS)) {
    if (request?.[key] != null) options[key] = request[key];
  }
  const maxReducedCandidates = boundedInteger(
    options.maxReducedCandidates,
    0,
    ABSOLUTE_MAX_REDUCED_LABEL_CANDIDATES,
    DEFAULT_CPU_LABEL_REDUCER_OPTIONS.maxReducedCandidates,
  );
  const perTileLimit = boundedInteger(options.perTileLimit, 1, 16, 3);
  const derivedTileLimit = Math.max(
    1,
    Math.ceil(Math.max(1, maxReducedCandidates) / (2 * perTileLimit)),
  );
  return {
    tileSizePx: boundedInteger(options.tileSizePx, 8, 512, 48),
    perTileLimit,
    globalReservoirSize: boundedInteger(
      options.globalReservoirSize,
      0,
      Math.max(0, maxReducedCandidates),
      Math.min(256, maxReducedCandidates),
    ),
    maxReducedCandidates,
    maxTileBucketsPerGrid: boundedInteger(
      options.maxTileBucketsPerGrid,
      1,
      derivedTileLimit,
      derivedTileLimit,
    ),
    viewportMarginPx: Math.max(0, finiteNumber(options.viewportMarginPx, 0)),
    minScreenRadiusPx: Math.max(0, finiteNumber(options.minScreenRadiusPx, 0)),
    priorityWeights: normalizeLabelPriorityWeights(options.priorityWeights),
    areaThresholdsPx2: options.areaThresholdsPx2 ?? DEFAULT_LABEL_AREA_THRESHOLDS_PX2,
    densityThresholds: options.densityThresholds ?? DEFAULT_LABEL_DENSITY_THRESHOLDS,
  };
}

function createCanonicalCandidateColumns(records) {
  const count = records.length;
  const ids = new Array(count);
  const identityEpochs = new Array(count);
  const anchorX = new Float64Array(count);
  const anchorY = new Float64Array(count);
  const depth = new Float64Array(count);
  const areaBand = new Uint16Array(count);
  const visibilityBand = new Uint16Array(count);
  const densityBand = new Uint16Array(count);
  const semanticBand = new Uint16Array(count);
  const validityFlags = new Uint32Array(count);
  const packedPriorities = new Int32Array(count);
  const utilityBands = new Int32Array(count);
  const widthPx = new Float64Array(count);
  const heightPx = new Float64Array(count);
  const payloads = new Array(count);

  for (let index = 0; index < count; index += 1) {
    const record = records[index];
    ids[index] = record.id;
    identityEpochs[index] = record.identityEpoch;
    anchorX[index] = record.anchorX;
    anchorY[index] = record.anchorY;
    depth[index] = record.depth;
    areaBand[index] = record.areaBand;
    visibilityBand[index] = record.visibilityBand;
    densityBand[index] = record.densityBand;
    semanticBand[index] = record.semanticBand;
    validityFlags[index] = record.validityFlags;
    packedPriorities[index] = record.packedPriority;
    utilityBands[index] = record.packedPriority;
    widthPx[index] = record.widthPx;
    heightPx[index] = record.heightPx;
    payloads[index] = record.payload;
  }

  return {
    count,
    ids,
    identityEpochs,
    anchorX,
    anchorY,
    depth,
    areaBand,
    visibilityBand,
    densityBand,
    semanticBand,
    validityFlags,
    packedPriorities,
    utilityBands,
    widthPx,
    heightPx,
    payloads,
  };
}

function emptyReductionResult(request, viewport, metrics) {
  return {
    canonicalCandidates: createCanonicalCandidateColumns([]),
    snapshotToken: request.snapshotToken ?? null,
    viewport,
    reductionMetrics: metrics,
  };
}

/**
 * Scene-only CPU candidate reduction.
 *
 * `candidates` may be an array of row objects. `sceneCandidates` may instead be
 * a struct of arrays matching CanonicalReductionResult column names. Active
 * identities are expected to be unique within a scene snapshot.
 */
export class CpuLabelCandidateReducer {
  constructor(options = {}) {
    assertSceneOnlyLabelInput(options, 'CPU label reducer options');
    this.options = { ...DEFAULT_CPU_LABEL_REDUCER_OPTIONS, ...options };
  }

  reduce(request = {}) {
    if (Array.isArray(request)) request = { candidates: request };
    assertSceneOnlyLabelInput(request, 'CPU label reducer request');
    const options = resolveOptions(this.options, request);
    const viewport = Object.freeze({
      width: finiteNumber(request.viewport?.width, 0),
      height: finiteNumber(request.viewport?.height, 0),
      pixelRatio: Math.max(0, finiteNumber(request.viewport?.pixelRatio, 1)),
    });
    if (viewport.width <= 0 || viewport.height <= 0) {
      throw new RangeError('CPU label reduction requires a positive logical viewport');
    }

    const source = request.sceneCandidates ?? request.candidates ?? [];
    const rows = Array.isArray(source) ? source : null;
    const columns = rows ? null : createColumnSet(source);
    const count = rows
      ? rows.length
      : boundedInteger(source?.count ?? columns?.ids?.length, 0, Number.MAX_SAFE_INTEGER, 0);
    const metrics = {
      scannedCount: count,
      eligibleCount: 0,
      invalidIdentityCount: 0,
      invalidProjectionCount: 0,
      hardInvalidCount: 0,
      outsideViewportCount: 0,
      belowRadiusCount: 0,
      normalTileCount: 0,
      shiftedTileCount: 0,
      normalTileRejectedOffers: 0,
      shiftedTileRejectedOffers: 0,
      globalReservoirCount: 0,
      coverageWinnerCount: 0,
      duplicateMergeCount: 0,
      capDropCount: 0,
      candidateCount: 0,
      maxReducedCandidates: options.maxReducedCandidates,
      capped: false,
    };

    if (options.maxReducedCandidates <= 0 || count <= 0) {
      return emptyReductionResult(request, viewport, metrics);
    }

    const normalGrid = new BoundedTileGrid({
      limit: options.maxTileBucketsPerGrid,
      perTileLimit: options.perTileLimit,
      seed: 0x6d2b79f5,
    });
    const shiftedGrid = new BoundedTileGrid({
      limit: options.maxTileBucketsPerGrid,
      perTileLimit: options.perTileLimit,
      seed: 0x1b873593,
    });
    const reservoir = new CandidateTopK(options.globalReservoirSize);
    const fallbackEpoch = request.identityEpoch ?? request.snapshotToken?.identityEpoch ?? 0;
    const tileSize = options.tileSizePx;
    const halfTile = tileSize * 0.5;
    const margin = options.viewportMarginPx;
    const scratch = {};

    for (let index = 0; index < count; index += 1) {
      const row = rows?.[index] ?? null;
      const handle = row
        ? rowValue(row, ['handle'], null)
        : columnValue(columns.handles, index, null);
      const id = handle?.id ?? (row
        ? rowValue(row, ['id'], undefined)
        : columnValue(columns.ids, index, undefined));
      const identityEpoch = handle?.identityEpoch ?? (row
        ? rowValue(row, ['identityEpoch'], fallbackEpoch)
        : columnValue(columns.identityEpochs, index, fallbackEpoch));
      if (!isStableValue(id) || !isStableValue(identityEpoch)) {
        metrics.invalidIdentityCount += 1;
        continue;
      }

      const anchorX = Number(row
        ? rowValue(row, ['anchorX', 'x'], NaN)
        : columnValue(columns.anchorX, index, NaN));
      const anchorY = Number(row
        ? rowValue(row, ['anchorY', 'y'], NaN)
        : columnValue(columns.anchorY, index, NaN));
      if (!Number.isFinite(anchorX) || !Number.isFinite(anchorY)) {
        metrics.invalidProjectionCount += 1;
        continue;
      }

      const validityFlags = Number(row
        ? rowValue(row, ['validityFlags'], 0)
        : columnValue(columns.validityFlags, index, 0)) >>> 0;
      if ((validityFlags & LABEL_VALIDITY_FLAGS.HARD_INVALID) !== 0) {
        metrics.hardInvalidCount += 1;
        continue;
      }
      if (
        anchorX < -margin
        || anchorY < -margin
        || anchorX > viewport.width + margin
        || anchorY > viewport.height + margin
      ) {
        metrics.outsideViewportCount += 1;
        continue;
      }

      const screenRadiusPx = Number(row
        ? rowValue(row, ['screenRadiusPx', 'radiusPx'], Infinity)
        : columnValue(columns.screenRadiusPx, index, Infinity));
      if (Number.isFinite(screenRadiusPx) && screenRadiusPx < options.minScreenRadiusPx) {
        metrics.belowRadiusCount += 1;
        continue;
      }

      const suppliedAreaBand = row
        ? rowValue(row, ['areaBand'], NaN)
        : columnValue(columns.areaBand, index, NaN);
      const suppliedVisibilityBand = row
        ? rowValue(row, ['visibilityBand'], NaN)
        : columnValue(columns.visibilityBand, index, NaN);
      const suppliedDensityBand = row
        ? rowValue(row, ['densityBand'], NaN)
        : columnValue(columns.densityBand, index, NaN);
      const suppliedSemanticBand = row
        ? rowValue(row, ['semanticBand'], NaN)
        : columnValue(columns.semanticBand, index, NaN);
      const areaBand = Number.isFinite(Number(suppliedAreaBand))
        ? normalizeLabelBand(suppliedAreaBand)
        : quantizeLabelThresholdBand(
          row
            ? rowValue(row, ['projectedAreaPx2', 'projectedArea', 'areaPx2', 'area'], 0)
            : columnValue(columns.projectedArea, index, 0),
          options.areaThresholdsPx2,
        );
      const visibilityBand = Number.isFinite(Number(suppliedVisibilityBand))
        ? normalizeLabelBand(suppliedVisibilityBand)
        : normalizeLabelBand(Math.floor(
          Math.min(1, Math.max(0, finiteNumber(
            row
              ? rowValue(row, ['visibleFraction', 'visibility'], 0)
              : columnValue(columns.visibility, index, 0),
            0,
          ))) * 255,
        ));
      const densityBand = Number.isFinite(Number(suppliedDensityBand))
        ? normalizeLabelBand(suppliedDensityBand)
        : quantizeLabelThresholdBand(
          row
            ? rowValue(row, ['localDensity', 'density'], 0)
            : columnValue(columns.density, index, 0),
          options.densityThresholds,
        );
      const semanticBand = Number.isFinite(Number(suppliedSemanticBand))
        ? normalizeLabelBand(suppliedSemanticBand)
        : normalizeLabelBand(Math.round(finiteNumber(
          row
            ? rowValue(row, ['semanticPriority', 'priority'], 0)
            : columnValue(columns.semantic, index, 0),
          0,
        )));

      scratch.id = typeof id === 'number' && Object.is(id, -0) ? 0 : id;
      scratch.identityEpoch = typeof identityEpoch === 'number' && Object.is(identityEpoch, -0)
        ? 0
        : identityEpoch;
      scratch.anchorX = anchorX;
      scratch.anchorY = anchorY;
      scratch.depth = finiteNumber(
        row ? rowValue(row, ['depth', 'z'], 0) : columnValue(columns.depth, index, 0),
        0,
      );
      scratch.areaBand = areaBand;
      scratch.visibilityBand = visibilityBand;
      scratch.densityBand = densityBand;
      scratch.semanticBand = semanticBand;
      scratch.validityFlags = validityFlags;
      scratch.packedPriority = computeLabelPackedPriority(scratch, options.priorityWeights);
      scratch.widthPx = finiteNumber(
        row
          ? rowValue(row, ['widthPx', 'labelWidthPx'], NaN)
          : columnValue(columns.widthPx, index, NaN),
        NaN,
      );
      scratch.heightPx = finiteNumber(
        row
          ? rowValue(row, ['heightPx', 'labelHeightPx'], NaN)
          : columnValue(columns.heightPx, index, NaN),
        NaN,
      );
      scratch.payload = row
        ? rowValue(row, ['payload'], row)
        : columnValue(columns.payloads, index, null);

      normalGrid.offer(
        Math.floor(anchorX / tileSize),
        Math.floor(anchorY / tileSize),
        scratch,
      );
      shiftedGrid.offer(
        Math.floor((anchorX - halfTile) / tileSize),
        Math.floor((anchorY - halfTile) / tileSize),
        scratch,
      );
      reservoir.offer(scratch);
      metrics.eligibleCount += 1;
    }

    const normalTiles = normalGrid.finalize();
    const shiftedTiles = shiftedGrid.finalize();
    const reservoirWinners = reservoir.toSorted();
    metrics.normalTileCount = normalTiles.length;
    metrics.shiftedTileCount = shiftedTiles.length;
    metrics.normalTileRejectedOffers = normalGrid.rejectedTileOffers;
    metrics.shiftedTileRejectedOffers = shiftedGrid.rejectedTileOffers;
    metrics.globalReservoirCount = reservoirWinners.length;

    const records = [];
    const seen = new Set();
    const appendStage = (stage) => {
      stage.sort(compareRecords);
      for (const record of stage) {
        const key = labelHandleKey(record);
        if (seen.has(key)) {
          metrics.duplicateMergeCount += 1;
          continue;
        }
        seen.add(key);
        if (records.length >= options.maxReducedCandidates) {
          metrics.capDropCount += 1;
          continue;
        }
        records.push(record);
      }
    };

    const coverage = [];
    for (const tile of normalTiles) if (tile.winners[0]) coverage.push(tile.winners[0]);
    for (const tile of shiftedTiles) if (tile.winners[0]) coverage.push(tile.winners[0]);
    metrics.coverageWinnerCount = coverage.length;
    appendStage(coverage);
    appendStage(reservoirWinners);
    for (let rank = 1; rank < options.perTileLimit; rank += 1) {
      const ranked = [];
      for (const tile of normalTiles) if (tile.winners[rank]) ranked.push(tile.winners[rank]);
      for (const tile of shiftedTiles) if (tile.winners[rank]) ranked.push(tile.winners[rank]);
      appendStage(ranked);
    }

    metrics.candidateCount = records.length;
    metrics.capped = metrics.capDropCount > 0
      || normalGrid.rejectedTileOffers > 0
      || shiftedGrid.rejectedTileOffers > 0;
    return {
      canonicalCandidates: createCanonicalCandidateColumns(records),
      snapshotToken: request.snapshotToken ?? null,
      viewport,
      reductionMetrics: metrics,
    };
  }
}

export function reduceCpuLabelCandidates(request, options = {}) {
  return new CpuLabelCandidateReducer(options).reduce(request);
}
