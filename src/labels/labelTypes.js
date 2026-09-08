/**
 * Shared, state-free contracts for the label selection pipeline.
 *
 * Nothing in this module depends on displayed membership or previous frames.
 * Keep helpers here usable by CPU and GPU reducer conformance tests.
 */

export const LABEL_BAND_MAX = 255;
export const DEFAULT_LABEL_OFFSET_PX = 4;
export const MAX_LABEL_OFFSET_PX = 32;

export const LABEL_VALIDITY_FLAGS = Object.freeze({
  NONE: 0,
  PROJECTED: 1 << 0,
  ANCHOR_IN_VIEWPORT: 1 << 1,
  HAS_TEXT: 1 << 2,
  VISIBLE: 1 << 3,
  HARD_INVALID: 0x80000000,
});

export const DEFAULT_LABEL_PRIORITY_WEIGHTS = Object.freeze({
  semantic: 1 << 20,
  area: 1 << 12,
  visibility: 1 << 4,
  density: 1,
});

export const DEFAULT_LABEL_AREA_THRESHOLDS_PX2 = Object.freeze([
  1,
  2,
  4,
  8,
  16,
  32,
  64,
  128,
  256,
  512,
  1024,
  2048,
  4096,
  8192,
  16384,
]);

export const DEFAULT_LABEL_DENSITY_THRESHOLDS = Object.freeze([
  1,
  2,
  4,
  8,
  16,
  32,
  64,
  128,
  256,
  512,
  1024,
]);

export const LABEL_PLACEMENT_SLOTS = Object.freeze([
  'above',
  'below',
  'upper-right',
  'upper-left',
  'lower-right',
  'lower-left',
  'right',
  'left',
]);

export const TEMPORAL_LABEL_INPUT_KEYS = Object.freeze([
  'displayedIds',
  'displayedState',
  'currentDisplay',
  'previousTarget',
  'priorSlots',
  'history',
  'incumbents',
  'trackedObservations',
  'retentionBonus',
  'fades',
  'evidence',
]);

const SLOT_SET = new Set(LABEL_PLACEMENT_SLOTS);
const INT32_MIN = -0x80000000;
const INT32_MAX = 0x7fffffff;

function finiteNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

/** One bounded CSS-pixel gap contract for every ordinary label placement. */
export function normalizeLabelOffsetPx(value, fallback = DEFAULT_LABEL_OFFSET_PX) {
  const fallbackValue = Number.isFinite(Number(fallback))
    ? Math.min(MAX_LABEL_OFFSET_PX, Math.max(0, Number(fallback)))
    : DEFAULT_LABEL_OFFSET_PX;
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallbackValue;
  return Math.min(MAX_LABEL_OFFSET_PX, Math.max(0, numeric));
}

function clampInteger(value, minimum, maximum, fallback = minimum) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.trunc(number)));
}

function stableValueTypeRank(value) {
  if (typeof value === 'number') return 0;
  if (typeof value === 'bigint') return 1;
  if (typeof value === 'string') return 2;
  if (typeof value === 'boolean') return 3;
  return 4;
}

function isStableValue(value) {
  if (typeof value === 'number') return Number.isFinite(value);
  return typeof value === 'bigint'
    || typeof value === 'string'
    || typeof value === 'boolean';
}

function stableValueKey(value) {
  const type = typeof value;
  if (type === 'number' && Object.is(value, -0)) return ['number', '0'];
  return [type, String(value)];
}

/** Reject accidental temporal contamination at module boundaries. */
export function assertSceneOnlyLabelInput(value, name = 'label input') {
  if (!value || typeof value !== 'object') return;
  for (const key of TEMPORAL_LABEL_INPUT_KEYS) {
    if (Object.prototype.hasOwnProperty.call(value, key)) {
      throw new TypeError(`${name} cannot contain temporal field "${key}"`);
    }
  }
}

export function normalizeLabelBand(value, fallback = 0) {
  return clampInteger(value, 0, LABEL_BAND_MAX, fallback);
}

export function quantizeLabelThresholdBand(value, thresholds) {
  const number = finiteNumber(value, 0);
  const ordered = Array.isArray(thresholds) || ArrayBuffer.isView(thresholds)
    ? thresholds
    : [];
  let low = 0;
  let high = ordered.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    if (number >= finiteNumber(ordered[middle], Infinity)) low = middle + 1;
    else high = middle;
  }
  return normalizeLabelBand(low);
}

export function quantizeLabelFeatures(candidate = {}, options = {}) {
  const areaValue = candidate.projectedAreaPx2
    ?? candidate.projectedArea
    ?? candidate.areaPx2
    ?? candidate.area
    ?? 0;
  const visibilityValue = candidate.visibleFraction
    ?? candidate.visibility
    ?? 0;
  const densityValue = candidate.localDensity
    ?? candidate.density
    ?? 0;
  const semanticValue = candidate.semanticPriority
    ?? candidate.priority
    ?? 0;

  const areaBand = Number.isFinite(Number(candidate.areaBand))
    ? normalizeLabelBand(candidate.areaBand)
    : quantizeLabelThresholdBand(
      areaValue,
      options.areaThresholdsPx2 ?? DEFAULT_LABEL_AREA_THRESHOLDS_PX2,
    );
  const visibilityBand = Number.isFinite(Number(candidate.visibilityBand))
    ? normalizeLabelBand(candidate.visibilityBand)
    : normalizeLabelBand(Math.floor(Math.min(1, Math.max(0, finiteNumber(visibilityValue, 0))) * LABEL_BAND_MAX));
  const densityBand = Number.isFinite(Number(candidate.densityBand))
    ? normalizeLabelBand(candidate.densityBand)
    : quantizeLabelThresholdBand(
      densityValue,
      options.densityThresholds ?? DEFAULT_LABEL_DENSITY_THRESHOLDS,
    );
  const semanticBand = Number.isFinite(Number(candidate.semanticBand))
    ? normalizeLabelBand(candidate.semanticBand)
    : normalizeLabelBand(Math.round(finiteNumber(semanticValue, 0)));

  return { areaBand, visibilityBand, densityBand, semanticBand };
}

const normalizedPriorityWeights = new WeakSet([DEFAULT_LABEL_PRIORITY_WEIGHTS]);

export function normalizeLabelPriorityWeights(weights = {}) {
  if (normalizedPriorityWeights.has(weights)) return weights;
  const normalized = Object.freeze({
    semantic: clampInteger(
      weights.semantic,
      0,
      INT32_MAX,
      DEFAULT_LABEL_PRIORITY_WEIGHTS.semantic,
    ),
    area: clampInteger(
      weights.area,
      0,
      INT32_MAX,
      DEFAULT_LABEL_PRIORITY_WEIGHTS.area,
    ),
    visibility: clampInteger(
      weights.visibility,
      0,
      INT32_MAX,
      DEFAULT_LABEL_PRIORITY_WEIGHTS.visibility,
    ),
    density: clampInteger(
      weights.density,
      0,
      INT32_MAX,
      DEFAULT_LABEL_PRIORITY_WEIGHTS.density,
    ),
  });
  // Only our immutable snapshots are reusable; caller-owned options may change.
  normalizedPriorityWeights.add(normalized);
  return normalized;
}

// Persistent Helios state bits; virtual hover keeps its independent overlay.
export const LABEL_SELECTED_STATE_MASK = 1 << 1;
export const LABEL_HIGHLIGHTED_STATE_MASK = 1 << 2;

export function labelStateSemanticBand(state) {
  const bits = Number(state) >>> 0;
  return (bits & LABEL_SELECTED_STATE_MASK) !== 0 ? 2
    : (bits & LABEL_HIGHLIGHTED_STATE_MASK) !== 0 ? 1 : 0;
}

/**
 * Produces the current-scene integer utility. Stable IDs are deliberately not
 * packed into this value; they remain a separate final tie-breaker.
 */
export function computeLabelPackedPriority(bands = {}, weights = DEFAULT_LABEL_PRIORITY_WEIGHTS) {
  const resolvedWeights = weights === DEFAULT_LABEL_PRIORITY_WEIGHTS
    ? weights
    : normalizeLabelPriorityWeights(weights);
  const score = normalizeLabelBand(bands.semanticBand) * resolvedWeights.semantic
    + normalizeLabelBand(bands.areaBand) * resolvedWeights.area
    + normalizeLabelBand(bands.visibilityBand) * resolvedWeights.visibility
    - normalizeLabelBand(bands.densityBand) * resolvedWeights.density;
  return Math.min(INT32_MAX, Math.max(INT32_MIN, Math.trunc(score)));
}

export function compareStableIds(a, b) {
  if (Object.is(a, b)) return 0;
  const rankA = stableValueTypeRank(a);
  const rankB = stableValueTypeRank(b);
  if (rankA !== rankB) return rankA - rankB;
  if (rankA === 0) return a < b ? -1 : 1;
  if (rankA === 1) return a < b ? -1 : 1;
  const stringA = String(a);
  const stringB = String(b);
  return stringA < stringB ? -1 : stringA > stringB ? 1 : 0;
}

export function normalizeLabelHandle(value, fallbackEpoch = 0) {
  const source = value?.handle && typeof value.handle === 'object'
    ? value.handle
    : value;
  const id = source?.id ?? (isStableValue(source) ? source : undefined);
  const identityEpoch = source?.identityEpoch ?? fallbackEpoch;
  if (!isStableValue(id) || !isStableValue(identityEpoch)) return null;
  return Object.freeze({
    identityEpoch: typeof identityEpoch === 'number' && Object.is(identityEpoch, -0)
      ? 0
      : identityEpoch,
    id: typeof id === 'number' && Object.is(id, -0) ? 0 : id,
  });
}

export function labelHandleKey(value, fallbackEpoch = 0) {
  const handle = normalizeLabelHandle(value, fallbackEpoch);
  if (!handle) return null;
  return JSON.stringify([
    ...stableValueKey(handle.identityEpoch),
    ...stableValueKey(handle.id),
  ]);
}

export function compareLabelHandles(a, b) {
  const handleA = normalizeLabelHandle(a);
  const handleB = normalizeLabelHandle(b);
  if (!handleA) return handleB ? 1 : 0;
  if (!handleB) return -1;
  return compareStableIds(handleA.identityEpoch, handleB.identityEpoch)
    || compareStableIds(handleA.id, handleB.id);
}

/** Canonical priority comparator: utility, semantic band, then stable handle. */
export function compareCanonicalLabelCandidates(a, b) {
  const priorityA = clampInteger(a?.packedPriority ?? a?.utilityBand, INT32_MIN, INT32_MAX, 0);
  const priorityB = clampInteger(b?.packedPriority ?? b?.utilityBand, INT32_MIN, INT32_MAX, 0);
  if (priorityA !== priorityB) return priorityB - priorityA;
  const semanticA = normalizeLabelBand(a?.semanticBand);
  const semanticB = normalizeLabelBand(b?.semanticBand);
  if (semanticA !== semanticB) return semanticB - semanticA;
  return compareLabelHandles(a?.handle ?? a, b?.handle ?? b);
}

export function normalizeLabelPlacementSlots(slots) {
  if (!Array.isArray(slots)) return LABEL_PLACEMENT_SLOTS;
  const seen = new Set();
  const normalized = [];
  for (const slot of slots) {
    const id = String(slot);
    if (!SLOT_SET.has(id) || seen.has(id)) continue;
    normalized.push(id);
    seen.add(id);
  }
  return normalized.length ? Object.freeze(normalized) : LABEL_PLACEMENT_SLOTS;
}

/**
 * Resolves a label's top-left rectangle and anchor-relative top-left offset.
 */
export function resolveLabelSlotRect({
  slot,
  anchorX,
  anchorY,
  widthPx,
  heightPx,
  offsetPx = DEFAULT_LABEL_OFFSET_PX,
}) {
  const id = SLOT_SET.has(slot) ? slot : LABEL_PLACEMENT_SLOTS[0];
  const x = finiteNumber(anchorX, 0);
  const y = finiteNumber(anchorY, 0);
  const width = Math.max(0, finiteNumber(widthPx, 0));
  const height = Math.max(0, finiteNumber(heightPx, 0));
  const gap = normalizeLabelOffsetPx(offsetPx);
  let left;
  let top;

  switch (id) {
    case 'above':
      left = x - width * 0.5;
      top = y - gap - height;
      break;
    case 'below':
      left = x - width * 0.5;
      top = y + gap;
      break;
    case 'upper-left':
      left = x - gap - width;
      top = y - gap - height;
      break;
    case 'lower-right':
      left = x + gap;
      top = y + gap;
      break;
    case 'lower-left':
      left = x - gap - width;
      top = y + gap;
      break;
    case 'right':
      left = x + gap;
      top = y - height * 0.5;
      break;
    case 'left':
      left = x - gap - width;
      top = y - height * 0.5;
      break;
    case 'upper-right':
    default:
      left = x + gap;
      top = y - gap - height;
      break;
  }

  return {
    x: left,
    y: top,
    width,
    height,
    offsetX: left - x,
    offsetY: top - y,
    gapPx: gap,
  };
}

export function labelRectanglesConflict(a, b, clearancePx = 0) {
  if (!a || !b) return false;
  const clearance = Math.max(0, finiteNumber(clearancePx, 0));
  return a.x < b.x + b.width + clearance
    && a.x + a.width + clearance > b.x
    && a.y < b.y + b.height + clearance
    && a.y + a.height + clearance > b.y;
}

export function labelRectFitsViewport(rect, viewport, paddingPx = 0) {
  if (!rect || !viewport) return true;
  const width = finiteNumber(viewport.width, 0);
  const height = finiteNumber(viewport.height, 0);
  if (width <= 0 || height <= 0) return false;
  const padding = Math.max(0, finiteNumber(paddingPx, 0));
  return rect.x >= padding
    && rect.y >= padding
    && rect.x + rect.width <= width - padding
    && rect.y + rect.height <= height - padding;
}
