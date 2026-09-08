import {
  LABEL_PLACEMENT_SLOTS,
  LABEL_VALIDITY_FLAGS,
  assertSceneOnlyLabelInput,
  compareStableIds,
  computeLabelPackedPriority,
  labelHandleKey,
  labelRectFitsViewport,
  labelRectanglesConflict,
  normalizeLabelBand,
  normalizeLabelHandle,
  normalizeLabelOffsetPx,
  normalizeLabelPlacementSlots,
  resolveLabelSlotRect,
} from './labelTypes.js';

export const ABSOLUTE_MAX_CANONICAL_LABELS = 2048;

export const DEFAULT_LABEL_CANONICAL_SELECTOR_OPTIONS = Object.freeze({
  maxVisible: 120,
  collisionClearancePx: 6,
  viewportPaddingPx: 0,
  offsetPx: 4,
  collisionCellPx: 64,
  allowOutsideViewport: false,
  placementSlots: LABEL_PLACEMENT_SLOTS,
});

const MAX_INDEX_CELLS_PER_RECT = 256;

function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function boundedInteger(value, minimum, maximum, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.trunc(number)));
}

function valueAt(source, row, columnName, index, fallback) {
  if (row?.[columnName] != null) return row[columnName];
  const column = source?.[columnName];
  if (column == null) return fallback;
  if (typeof column === 'function') return column(index);
  if (typeof column !== 'string' && column.length != null) return column[index] ?? fallback;
  return column;
}

function compareSelectionRecords(a, b) {
  if (a.packedPriority !== b.packedPriority) return b.packedPriority - a.packedPriority;
  if (a.semanticBand !== b.semanticBand) return b.semanticBand - a.semanticBand;
  const handleOrder = compareStableIds(a.identityEpoch, b.identityEpoch)
    || compareStableIds(a.id, b.id);
  if (handleOrder) return handleOrder;

  // A deterministic fallback for malformed duplicate-handle inputs.
  if (a.areaBand !== b.areaBand) return b.areaBand - a.areaBand;
  if (a.visibilityBand !== b.visibilityBand) return b.visibilityBand - a.visibilityBand;
  if (a.densityBand !== b.densityBand) return a.densityBand - b.densityBand;
  if (a.anchorX !== b.anchorX) return a.anchorX - b.anchorX;
  if (a.anchorY !== b.anchorY) return a.anchorY - b.anchorY;
  if (a.widthPx !== b.widthPx) return a.widthPx - b.widthPx;
  return a.heightPx - b.heightPx;
}

class LabelCollisionIndex {
  constructor(cellSizePx, clearancePx) {
    this.cellSizePx = cellSizePx;
    this.clearancePx = clearancePx;
    this.cells = new Map();
    this.rectangles = [];
    this.largeRectangleIndices = [];
  }

  conflicts(rect) {
    for (const index of this.largeRectangleIndices) {
      if (labelRectanglesConflict(rect, this.rectangles[index], this.clearancePx)) return true;
    }

    const bounds = this._cellBounds(rect, this.clearancePx);
    if (bounds.cellCount > MAX_INDEX_CELLS_PER_RECT) {
      for (const occupied of this.rectangles) {
        if (labelRectanglesConflict(rect, occupied, this.clearancePx)) return true;
      }
      return false;
    }

    for (let y = bounds.minY; y <= bounds.maxY; y += 1) {
      for (let x = bounds.minX; x <= bounds.maxX; x += 1) {
        const indices = this.cells.get(`${x}:${y}`);
        if (!indices) continue;
        for (const index of indices) {
          if (labelRectanglesConflict(rect, this.rectangles[index], this.clearancePx)) return true;
        }
      }
    }
    return false;
  }

  insert(rect) {
    const index = this.rectangles.length;
    this.rectangles.push(rect);
    const bounds = this._cellBounds(rect, 0);
    if (bounds.cellCount > MAX_INDEX_CELLS_PER_RECT) {
      this.largeRectangleIndices.push(index);
      return;
    }
    for (let y = bounds.minY; y <= bounds.maxY; y += 1) {
      for (let x = bounds.minX; x <= bounds.maxX; x += 1) {
        const key = `${x}:${y}`;
        let indices = this.cells.get(key);
        if (!indices) {
          indices = [];
          this.cells.set(key, indices);
        }
        indices.push(index);
      }
    }
  }

  _cellBounds(rect, expansionPx) {
    const minimumX = Math.floor((rect.x - expansionPx) / this.cellSizePx);
    const minimumY = Math.floor((rect.y - expansionPx) / this.cellSizePx);
    const maximumX = Math.floor((rect.x + rect.width + expansionPx) / this.cellSizePx);
    const maximumY = Math.floor((rect.y + rect.height + expansionPx) / this.cellSizePx);
    return {
      minX: minimumX,
      minY: minimumY,
      maxX: maximumX,
      maxY: maximumY,
      cellCount: (maximumX - minimumX + 1) * (maximumY - minimumY + 1),
    };
  }
}

function normalizeOptions(baseOptions, overrideOptions) {
  assertSceneOnlyLabelInput(overrideOptions, 'canonical selector options');
  const options = { ...baseOptions, ...(overrideOptions ?? {}) };
  return {
    maxVisible: boundedInteger(options.maxVisible, 0, ABSOLUTE_MAX_CANONICAL_LABELS, 120),
    collisionClearancePx: Math.max(
      0,
      finiteNumber(options.collisionClearancePx ?? options.collisionPaddingPx, 6),
    ),
    viewportPaddingPx: Math.max(0, finiteNumber(options.viewportPaddingPx, 0)),
    offsetPx: normalizeLabelOffsetPx(options.offsetPx),
    collisionCellPx: boundedInteger(options.collisionCellPx, 16, 512, 64),
    allowOutsideViewport: options.allowOutsideViewport === true,
    placementSlots: normalizeLabelPlacementSlots(options.placementSlots),
    viewport: options.viewport ?? null,
    targetVersion: options.targetVersion,
  };
}

function materializeSelectionRecords(source, snapshotToken, metrics) {
  assertSceneOnlyLabelInput(source, 'canonical candidate columns');
  const rows = Array.isArray(source) ? source : null;
  const count = rows
    ? rows.length
    : boundedInteger(source?.count ?? source?.ids?.length, 0, Number.MAX_SAFE_INTEGER, 0);
  const fallbackEpoch = snapshotToken?.identityEpoch ?? 0;
  const records = [];

  metrics.inputCandidateCount = count;
  for (let index = 0; index < count; index += 1) {
    const row = rows?.[index] ?? null;
    const rawHandle = valueAt(source, row, 'handle', index, null)
      ?? valueAt(source, row, 'handles', index, null);
    const id = rawHandle?.id ?? valueAt(source, row, 'id', index,
      valueAt(source, row, 'ids', index, undefined));
    const identityEpoch = rawHandle?.identityEpoch ?? valueAt(
      source,
      row,
      'identityEpoch',
      index,
      valueAt(source, row, 'identityEpochs', index, fallbackEpoch),
    );
    const handle = normalizeLabelHandle({ id, identityEpoch });
    if (!handle) {
      metrics.invalidIdentityCount += 1;
      continue;
    }

    const anchorX = Number(valueAt(source, row, 'anchorX', index, NaN));
    const anchorY = Number(valueAt(source, row, 'anchorY', index, NaN));
    if (!Number.isFinite(anchorX) || !Number.isFinite(anchorY)) {
      metrics.invalidProjectionCount += 1;
      continue;
    }
    const widthPx = Number(valueAt(source, row, 'widthPx', index, NaN));
    const heightPx = Number(valueAt(source, row, 'heightPx', index, NaN));
    if (!Number.isFinite(widthPx) || widthPx <= 0 || !Number.isFinite(heightPx) || heightPx <= 0) {
      metrics.invalidDimensionsCount += 1;
      continue;
    }
    const validityFlags = Number(valueAt(source, row, 'validityFlags', index, 0)) >>> 0;
    if ((validityFlags & LABEL_VALIDITY_FLAGS.HARD_INVALID) !== 0) {
      metrics.hardInvalidCount += 1;
      continue;
    }

    const areaBand = normalizeLabelBand(valueAt(source, row, 'areaBand', index, 0));
    const visibilityBand = normalizeLabelBand(valueAt(source, row, 'visibilityBand', index, 0));
    const densityBand = normalizeLabelBand(valueAt(source, row, 'densityBand', index, 0));
    const semanticBand = normalizeLabelBand(valueAt(source, row, 'semanticBand', index, 0));
    const suppliedPriority = valueAt(source, row, 'packedPriority', index,
      valueAt(source, row, 'packedPriorities', index, NaN));
    const packedPriority = Number.isFinite(Number(suppliedPriority))
      ? Math.min(0x7fffffff, Math.max(-0x80000000, Math.trunc(Number(suppliedPriority))))
      : computeLabelPackedPriority({
        areaBand,
        visibilityBand,
        densityBand,
        semanticBand,
      });

    records.push({
      handle,
      id: handle.id,
      identityEpoch: handle.identityEpoch,
      anchorX,
      anchorY,
      depth: finiteNumber(valueAt(source, row, 'depth', index, 0), 0),
      widthPx,
      heightPx,
      areaBand,
      visibilityBand,
      densityBand,
      semanticBand,
      validityFlags,
      packedPriority,
      utilityBand: packedPriority,
      payload: valueAt(source, row, 'payload', index,
        valueAt(source, row, 'payloads', index, null)),
    });
  }
  return records;
}

function createCanonicalTarget(entries, reductionResult, targetVersion, metrics) {
  const count = entries.length;
  const ids = new Array(count);
  const handles = new Array(count);
  const packedPriorities = new Int32Array(count);
  const utilityBands = new Int32Array(count);
  const slots = new Array(count);
  const offsets = new Float64Array(count * 2);
  const rectangles = new Float64Array(count * 4);

  for (let index = 0; index < count; index += 1) {
    const entry = entries[index];
    ids[index] = entry.id;
    handles[index] = entry.handle;
    packedPriorities[index] = entry.packedPriority;
    utilityBands[index] = entry.utilityBand;
    slots[index] = entry.slot;
    offsets[index * 2] = entry.offsetX;
    offsets[index * 2 + 1] = entry.offsetY;
    rectangles[index * 4] = entry.rect.x;
    rectangles[index * 4 + 1] = entry.rect.y;
    rectangles[index * 4 + 2] = entry.rect.width;
    rectangles[index * 4 + 3] = entry.rect.height;
  }

  return {
    count,
    ids,
    handles,
    packedPriorities,
    utilityBands,
    slots,
    offsets,
    rectangles,
    entries,
    snapshotToken: reductionResult?.snapshotToken ?? null,
    targetVersion,
    metrics,
  };
}

/** Stateless, deterministic canonical membership and placement selection. */
export class LabelCanonicalSelector {
  constructor(options = {}) {
    assertSceneOnlyLabelInput(options, 'canonical selector options');
    this.options = { ...DEFAULT_LABEL_CANONICAL_SELECTOR_OPTIONS, ...options };
  }

  select(reductionResult = {}, overrideOptions = {}) {
    assertSceneOnlyLabelInput(reductionResult, 'canonical reduction result');
    const options = normalizeOptions(this.options, overrideOptions);
    const metrics = {
      inputCandidateCount: 0,
      rankedCandidateCount: 0,
      invalidIdentityCount: 0,
      invalidProjectionCount: 0,
      invalidDimensionsCount: 0,
      hardInvalidCount: 0,
      duplicateIdentityCount: 0,
      slotAttemptCount: 0,
      viewportRejectedSlotCount: 0,
      collisionRejectedSlotCount: 0,
      unplacedCandidateCount: 0,
      selectedCount: 0,
      maxVisible: options.maxVisible,
    };
    const source = reductionResult.canonicalCandidates ?? reductionResult;
    const records = materializeSelectionRecords(
      source,
      reductionResult.snapshotToken,
      metrics,
    ).sort(compareSelectionRecords);
    metrics.rankedCandidateCount = records.length;

    const targetVersion = options.targetVersion
      ?? reductionResult.targetVersion
      ?? reductionResult.snapshotToken
      ?? null;
    if (options.maxVisible <= 0 || records.length <= 0) {
      return createCanonicalTarget([], reductionResult, targetVersion, metrics);
    }

    const viewport = options.viewport ?? reductionResult.viewport ?? null;
    const collisionIndex = new LabelCollisionIndex(
      options.collisionCellPx,
      options.collisionClearancePx,
    );
    const seen = new Set();
    const entries = [];

    for (const record of records) {
      const key = labelHandleKey(record.handle);
      if (seen.has(key)) {
        metrics.duplicateIdentityCount += 1;
        continue;
      }
      seen.add(key);
      if (entries.length >= options.maxVisible) break;

      let placement = null;
      for (const slot of options.placementSlots) {
        metrics.slotAttemptCount += 1;
        const rect = resolveLabelSlotRect({
          slot,
          anchorX: record.anchorX,
          anchorY: record.anchorY,
          widthPx: record.widthPx,
          heightPx: record.heightPx,
          offsetPx: options.offsetPx,
        });
        if (
          !options.allowOutsideViewport
          && !labelRectFitsViewport(rect, viewport, options.viewportPaddingPx)
        ) {
          metrics.viewportRejectedSlotCount += 1;
          continue;
        }
        if (collisionIndex.conflicts(rect)) {
          metrics.collisionRejectedSlotCount += 1;
          continue;
        }
        placement = { slot, rect };
        break;
      }

      if (!placement) {
        metrics.unplacedCandidateCount += 1;
        continue;
      }

      const entry = {
        rank: entries.length,
        handle: record.handle,
        id: record.id,
        identityEpoch: record.identityEpoch,
        packedPriority: record.packedPriority,
        utilityBand: record.utilityBand,
        semanticBand: record.semanticBand,
        areaBand: record.areaBand,
        visibilityBand: record.visibilityBand,
        densityBand: record.densityBand,
        validityFlags: record.validityFlags,
        anchorX: record.anchorX,
        anchorY: record.anchorY,
        depth: record.depth,
        widthPx: record.widthPx,
        heightPx: record.heightPx,
        slot: placement.slot,
        gapPx: placement.rect.gapPx,
        offsetX: placement.rect.offsetX,
        offsetY: placement.rect.offsetY,
        rect: {
          x: placement.rect.x,
          y: placement.rect.y,
          width: placement.rect.width,
          height: placement.rect.height,
        },
        payload: record.payload,
      };
      entries.push(entry);
      collisionIndex.insert(entry.rect);
    }

    metrics.selectedCount = entries.length;
    return createCanonicalTarget(entries, reductionResult, targetVersion, metrics);
  }
}

export function selectCanonicalLabels(reductionResult, options = {}) {
  return new LabelCanonicalSelector(options).select(reductionResult);
}
