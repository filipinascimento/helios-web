import { AttributeType } from 'helios-network';
import { VISUAL_ATTRIBUTE_NAMES, DEFAULT_NODE_SIZE, DEFAULT_NODE_OUTLINE_WIDTH } from '../pipeline/constants.js';
import { LabelStabilityEngine } from './LabelStabilityEngine.js';

const {
  NODE_POSITION_ATTRIBUTE,
  NODE_SIZE_ATTRIBUTE,
  NODE_STATE_ATTRIBUTE,
  NODE_OUTLINE_WIDTH_ATTRIBUTE,
} = VISUAL_ATTRIBUTE_NAMES;

const SVG_NS = 'http://www.w3.org/2000/svg';

const INTEGER_LIKE_TYPES = new Set([
  AttributeType.Integer,
  AttributeType.UnsignedInteger,
  AttributeType.Category,
  AttributeType.BigInteger,
  AttributeType.UnsignedBigInteger,
]);

const DEFAULT_CONFIG = Object.freeze({
  enabled: false,
  source: null,
  selectionMode: 'ranked',
  pinnedNodes: [],
  selectedOnlySpaceAware: true,
  hoveredNodeEnabled: false,
  hoveredNodeSource: null,
  fallbackSources: ['Label', 'Name', '$id'],
  maxVisible: 120,
  minScreenRadiusPx: 0,
  maxUpdateFps: 20,
  keepBoost: 1.08,
  selectedBoost: 2.0,
  hoveredBoost: 3.0,
  stabilityEnabled: true,
  stabilityDuringInteraction: true,
  stabilityMotionRefreshMs: 250,
  stabilityInteractionHoldMs: 700,
  stabilityEnterHysteresis: 2.0,
  stabilityMotionHysteresis: 1.0,
  stabilityMotionReplacementRatio: 0.025,
  stabilityScoreHalfLifeMs: 1200,
  stabilityTemporalHysteresis: 0.035,
  stabilityPreserveLayoutMembership: true,
  stabilityRetainedPriority: true,
  stabilityExitGraceMs: 1800,
  stabilityFadeMs: 220,
  stabilityTransitionPoolFactor: 3,
  stabilityTransitionPoolRefillRatio: 0.5,
  stabilityTransitionPoolRefillMs: 1500,
  fontFamily: 'ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif',
  illustratorCompatible: false,
  fontSizeScale: 1,
  fill: '#f4f7ff',
  outlineColor: '#001426cc',
  outlineWidth: 2,
  offsetRadiusFactor: 1,
  offsetPx: 4,
  maxChars: 45,
  maxRows: 2,
  collisionPaddingPx: 2,
  collisionCellPx: 18,
  delegateSnapshotMaxFps: 4,
});

const LARGE_GRAPH_LABEL_RANK_NODE_THRESHOLD = 100_000;
const LARGE_GRAPH_LABEL_INTERACTION_FULL_FPS = 2;
const LARGE_GRAPH_LABEL_PROGRESSIVE_CHUNK_SIZE = 20_000;
const WARNING_KEYS_BY_OWNER = new WeakMap();

function warnOnce(owner, key, message, detail = undefined) {
  if (typeof console === 'undefined' || typeof console.warn !== 'function') return;
  const target = owner && (typeof owner === 'object' || typeof owner === 'function') ? owner : warnOnce;
  let keys = WARNING_KEYS_BY_OWNER.get(target);
  if (!keys) {
    keys = new Set();
    WARNING_KEYS_BY_OWNER.set(target, keys);
  }
  const normalizedKey = String(key ?? message);
  if (keys.has(normalizedKey)) return;
  keys.add(normalizedKey);
  if (detail === undefined) console.warn(message);
  else console.warn(message, detail);
}

function clamp(value, min, max) {
  const v = Number(value);
  if (!Number.isFinite(v)) return min;
  if (v < min) return min;
  if (v > max) return max;
  return v;
}

function clampInt(value, min, max) {
  return Math.floor(clamp(value, min, max));
}

function clamp01(value) {
  return clamp(value, 0, 1);
}

function toFinite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function quantize(value, step = 1e-3) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n / step) * step;
}

function normalizeColorString(value, fallback) {
  if (Array.isArray(value) || ArrayBuffer.isView(value)) {
    const r = Math.round(clamp01(value[0]) * 255);
    const g = Math.round(clamp01(value[1]) * 255);
    const b = Math.round(clamp01(value[2]) * 255);
    const a = clamp01(value?.[3] ?? 1);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }
  if (typeof value === 'string' && value.trim()) return value.trim();
  return fallback;
}

function normalizePinnedNodes(value) {
  return Array.from(new Set(Array.from(value ?? [], (entry) => Number(entry))
    .filter((entry) => Number.isInteger(entry) && entry >= 0)));
}

function colorStringToSvgPaint(value, fallback = '#000000') {
  const raw = String(value ?? '').trim();
  if (!raw) return { color: fallback, opacity: null };
  if (raw.startsWith('#')) {
    const hex = raw.slice(1);
    if (hex.length === 8) {
      const color = `#${hex.slice(0, 6)}`;
      const alpha = Number.parseInt(hex.slice(6, 8), 16) / 255;
      return { color, opacity: Number.isFinite(alpha) && alpha < 1 ? alpha : null };
    }
    if (hex.length === 4) {
      const color = `#${hex.slice(0, 3)}`;
      const alpha = Number.parseInt(`${hex[3]}${hex[3]}`, 16) / 255;
      return { color, opacity: Number.isFinite(alpha) && alpha < 1 ? alpha : null };
    }
    return { color: raw, opacity: null };
  }
  const rgba = /^rgba?\(([^)]+)\)$/iu.exec(raw);
  if (rgba) {
    const parts = rgba[1].split(',').map((part) => part.trim());
    if (parts.length >= 3) {
      const r = clampInt(parts[0], 0, 255);
      const g = clampInt(parts[1], 0, 255);
      const b = clampInt(parts[2], 0, 255);
      const a = parts.length >= 4 ? clamp01(parts[3]) : 1;
      return {
        color: `rgb(${r}, ${g}, ${b})`,
        opacity: a < 1 ? a : null,
      };
    }
  }
  return { color: raw, opacity: null };
}

function composeViewSignature(uniforms) {
  const viewport = uniforms?.viewport ?? {};
  const vp = uniforms?.viewProjection;
  if (!vp) return 'na';
  const parts = [
    `${Math.floor(viewport.width ?? 0)}x${Math.floor(viewport.height ?? 0)}`,
    uniforms?.mode ?? '',
    uniforms?.projectionType ?? '',
  ];
  for (let i = 0; i < 16; i += 1) {
    parts.push(String(quantize(vp[i] ?? 0, 1e-4)));
  }
  return parts.join('|');
}

function projectPointInto(out, viewProjection, width, height, x, y, z) {
  const cx = viewProjection[0] * x + viewProjection[4] * y + viewProjection[8] * z + viewProjection[12];
  const cy = viewProjection[1] * x + viewProjection[5] * y + viewProjection[9] * z + viewProjection[13];
  const cz = viewProjection[2] * x + viewProjection[6] * y + viewProjection[10] * z + viewProjection[14];
  const cw = viewProjection[3] * x + viewProjection[7] * y + viewProjection[11] * z + viewProjection[15];
  if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(cz) || !Number.isFinite(cw)) return null;
  if (Math.abs(cw) < 1e-12) return null;
  const invW = 1 / cw;
  const ndcX = cx * invW;
  const ndcY = cy * invW;
  const ndcZ = cz * invW;
  const screenX = (ndcX * 0.5 + 0.5) * width;
  const screenY = (1 - (ndcY * 0.5 + 0.5)) * height;
  out.ndcX = ndcX;
  out.ndcY = ndcY;
  out.ndcZ = ndcZ;
  out.w = cw;
  out.screenX = screenX;
  out.screenY = screenY;
  return out;
}

function readPositionInto(positions, id, out) {
  if (!positions) return null;
  if (typeof positions.getInto === 'function') return positions.getInto(id, out);
  const point = positions.get?.(id);
  if (!point) return null;
  out[0] = point[0];
  out[1] = point[1];
  out[2] = point[2];
  return out;
}

function estimateTextWidthPx(text, fontSizePx) {
  const len = typeof text === 'string' ? text.length : 0;
  return Math.max(6, len * fontSizePx * 0.58 + 4);
}

function pushMinHeap(heap, entry) {
  heap.push(entry);
  let i = heap.length - 1;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heap[parent].score < heap[i].score) break;
    if (heap[parent].score === heap[i].score && heap[parent].id <= heap[i].id) break;
    const tmp = heap[parent];
    heap[parent] = heap[i];
    heap[i] = tmp;
    i = parent;
  }
}

function replaceHeapRoot(heap, entry) {
  if (!heap.length) return;
  heap[0] = entry;
  let i = 0;
  const n = heap.length;
  while (true) {
    const left = i * 2 + 1;
    const right = left + 1;
    let next = i;
    if (left < n) {
      if (heap[left].score < heap[next].score || (heap[left].score === heap[next].score && heap[left].id < heap[next].id)) {
        next = left;
      }
    }
    if (right < n) {
      if (heap[right].score < heap[next].score || (heap[right].score === heap[next].score && heap[right].id < heap[next].id)) {
        next = right;
      }
    }
    if (next === i) break;
    const tmp = heap[i];
    heap[i] = heap[next];
    heap[next] = tmp;
    i = next;
  }
}

function maskHasSelected(view, id, selectedMask) {
  if (!view) return false;
  const raw = view[id];
  if (typeof raw === 'bigint') {
    return (raw & BigInt(selectedMask)) !== 0n;
  }
  return ((Number(raw ?? 0) >>> 0) & selectedMask) !== 0;
}

function normalizeFallbackSources(value) {
  if (Array.isArray(value)) {
    return value
      .map((entry) => String(entry ?? '').trim())
      .filter(Boolean);
  }
  return [...DEFAULT_CONFIG.fallbackSources];
}

function normalizeSelectionMode(value, fallback = DEFAULT_CONFIG.selectionMode) {
  const raw = String(value ?? fallback).trim().toLowerCase();
  if (raw === 'hover' || raw === 'hovered' || raw === 'hovered-node' || raw === 'hovered_node') {
    return 'hovered-node';
  }
  if (raw === 'selected' || raw === 'selected-only' || raw === 'selected_only') {
    return 'selected-only';
  }
  return 'ranked';
}

export class SvgLabelController {
  constructor(helios, options = {}) {
    this.helios = helios ?? null;
    this._config = { ...DEFAULT_CONFIG };
    this._needsFullReselect = true;
    this._viewSignature = '';
    this._dataSignature = '';
    this._stableDataSignature = '';
    this._hoverDataSignature = '';
    this._lastFullUpdateAt = -Infinity;
    this._lastCameraMoveAt = -Infinity;
    this._lastRankedCandidateCount = 0;
    this._progressiveRankJob = null;
    this._progressiveRankTimer = null;
    this._progressiveRankSerial = 0;
    this._lastVisibleSet = new Set();
    this._visibleEntries = [];
    this._candidateEntries = [];
    this._hoverEntries = [];
    this._stabilityEngine = new LabelStabilityEngine();
    this._pool = [];
    this._scratchCollision = new Map();
    this._scratchBlockerCollision = new Map();
    this._lastReason = 'init';
    this._delegateSnapshot = null;
    this._delegateSnapshotAt = -Infinity;
    this._delegateSnapshotPending = false;
    this._sparsePositionSnapshot = null;
    this._sparsePositionSignature = '';
    this._sparsePositionAt = -Infinity;
    this._sparsePositionPending = false;
    this._sparsePositionSnapshots = new Map();
    this._sparsePositionPendingSignatures = new Set();
    this._fallbackNameCache = { key: '', values: ['Label', 'Name'] };
    this._hoveredNode = -1;
    this._recentLabelEntries = new Map();
    this._labelNodeById = new Map();
    this._freeTextNodes = [];
    this._fadeTimers = new Map();

    const svg = this.helios?.layers?.svg ?? null;
    if (!svg || typeof document === 'undefined') {
      this.svg = null;
      this.group = null;
      return;
    }
    this.svg = svg;
    this.group = document.createElementNS(SVG_NS, 'g');
    this.group.setAttribute('class', 'helios-label-layer');
    this.group.setAttribute('pointer-events', 'none');
    this.svg.appendChild(this.group);
    this.setConfig(options);
  }

  destroy() {
    this._cancelProgressiveRankJob();
    this._visibleEntries.length = 0;
    this._candidateEntries.length = 0;
    this._hoverEntries.length = 0;
    this._stabilityEngine.reset();
    this._lastVisibleSet.clear();
    this._recentLabelEntries.clear();
    for (const timer of this._fadeTimers.values()) this._clearTimer(timer);
    this._fadeTimers.clear();
    this._labelNodeById.clear();
    this._freeTextNodes.length = 0;
    this._pool.length = 0;
    this._delegateSnapshot = null;
    this._sparsePositionSnapshot = null;
    this._sparsePositionSignature = '';
    this._sparsePositionPending = false;
    this._sparsePositionSnapshots?.clear?.();
    this._sparsePositionPendingSignatures?.clear?.();
    if (this.group) {
      this.group.remove();
    }
    this.group = null;
    this.svg = null;
  }

  requestFullReselect(reason = 'manual') {
    this._cancelProgressiveRankJob();
    if (this._isExternalHoverReselectReason(reason) && !this._usesHoveredNodeSelectionMode()) {
      return;
    }
    if (
      this._needsFullReselect === true
      && this._lastReason === 'transition-pool-refill'
      && this._isSoftLabelReselectReason(reason)
    ) {
      return;
    }
    this._needsFullReselect = true;
    this._lastReason = reason;
  }

  getConfig() {
    return {
      ...this._config,
      pinnedNodes: [...this._config.pinnedNodes],
      fallbackSources: [...this._config.fallbackSources],
    };
  }

  debugStats() {
    return this._stabilityEngine?.debugSnapshot?.() ?? null;
  }

  resetDebugStats() {
    this._stabilityEngine?.resetDebug?.();
    return this;
  }

  setConfig(options = {}) {
    if (options == null) options = {};
    const next = { ...this._config };
    if (Object.prototype.hasOwnProperty.call(options, 'enabled')) {
      next.enabled = options.enabled === true;
    }
    if (Object.prototype.hasOwnProperty.call(options, 'source')) {
      const value = options.source;
      next.source = typeof value === 'function'
        ? value
        : (value == null || String(value).trim() === '' ? null : String(value).trim());
    }
    if (Object.prototype.hasOwnProperty.call(options, 'selectionMode')) {
      next.selectionMode = normalizeSelectionMode(options.selectionMode, this._config.selectionMode);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'selectedOnlySpaceAware')) {
      next.selectedOnlySpaceAware = options.selectedOnlySpaceAware === true;
    }
    if (Object.prototype.hasOwnProperty.call(options, 'pinnedNodes')) {
      next.pinnedNodes = normalizePinnedNodes(options.pinnedNodes);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'hoveredNodeEnabled')) {
      next.hoveredNodeEnabled = options.hoveredNodeEnabled === true;
    }
    if (Object.prototype.hasOwnProperty.call(options, 'hoveredNodeSource')) {
      const value = options.hoveredNodeSource;
      next.hoveredNodeSource = typeof value === 'function'
        ? value
        : (value == null || String(value).trim() === '' ? null : String(value).trim());
    }
    if (Object.prototype.hasOwnProperty.call(options, 'fallbackSources')) {
      next.fallbackSources = normalizeFallbackSources(options.fallbackSources);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'maxVisible')) {
      next.maxVisible = clampInt(options.maxVisible, 0, 5000);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'minScreenRadiusPx')) {
      next.minScreenRadiusPx = clamp(options.minScreenRadiusPx, 0, 500);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'maxUpdateFps')) {
      next.maxUpdateFps = clamp(options.maxUpdateFps, 1, 120);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'keepBoost')) {
      next.keepBoost = clamp(options.keepBoost, 1, 4);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'selectedBoost')) {
      next.selectedBoost = clamp(options.selectedBoost, 1, 8);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'hoveredBoost')) {
      next.hoveredBoost = clamp(options.hoveredBoost, 1, 16);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'stabilityEnabled')) {
      next.stabilityEnabled = options.stabilityEnabled !== false;
    }
    if (Object.prototype.hasOwnProperty.call(options, 'stabilityDuringInteraction')) {
      next.stabilityDuringInteraction = options.stabilityDuringInteraction !== false;
    }
    if (Object.prototype.hasOwnProperty.call(options, 'stabilityMotionRefreshMs')) {
      next.stabilityMotionRefreshMs = clamp(options.stabilityMotionRefreshMs, 0, 5000);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'stabilityInteractionHoldMs')) {
      next.stabilityInteractionHoldMs = clamp(options.stabilityInteractionHoldMs, 0, 2000);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'stabilityEnterHysteresis')) {
      next.stabilityEnterHysteresis = clamp(options.stabilityEnterHysteresis, 1, 4);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'stabilityMotionHysteresis')) {
      next.stabilityMotionHysteresis = clamp(options.stabilityMotionHysteresis, 1, 4);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'stabilityMotionReplacementRatio')) {
      next.stabilityMotionReplacementRatio = clamp(options.stabilityMotionReplacementRatio, 0, 1);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'stabilityScoreHalfLifeMs')) {
      next.stabilityScoreHalfLifeMs = clamp(options.stabilityScoreHalfLifeMs, 100, 10000);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'stabilityTemporalHysteresis')) {
      next.stabilityTemporalHysteresis = clamp(options.stabilityTemporalHysteresis, 0, 1);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'stabilityPreserveLayoutMembership')) {
      next.stabilityPreserveLayoutMembership = options.stabilityPreserveLayoutMembership !== false;
    }
    if (Object.prototype.hasOwnProperty.call(options, 'stabilityRetainedPriority')) {
      next.stabilityRetainedPriority = options.stabilityRetainedPriority !== false;
    }
    if (Object.prototype.hasOwnProperty.call(options, 'stabilityExitGraceMs')) {
      next.stabilityExitGraceMs = clamp(options.stabilityExitGraceMs, 0, 5000);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'stabilityFadeMs')) {
      next.stabilityFadeMs = clamp(options.stabilityFadeMs, 0, 2000);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'stabilityTransitionPoolFactor')) {
      next.stabilityTransitionPoolFactor = clamp(options.stabilityTransitionPoolFactor, 1, 6);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'stabilityTransitionPoolRefillRatio')) {
      next.stabilityTransitionPoolRefillRatio = clamp(options.stabilityTransitionPoolRefillRatio, 0, 1);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'stabilityTransitionPoolRefillMs')) {
      next.stabilityTransitionPoolRefillMs = clamp(options.stabilityTransitionPoolRefillMs, 0, 5000);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'fontFamily')) {
      const family = String(options.fontFamily ?? '').trim();
      next.fontFamily = family || DEFAULT_CONFIG.fontFamily;
    }
    if (Object.prototype.hasOwnProperty.call(options, 'illustratorCompatible')) {
      next.illustratorCompatible = options.illustratorCompatible === true;
    }
    if (Object.prototype.hasOwnProperty.call(options, 'fontSizeScale')) {
      next.fontSizeScale = clamp(options.fontSizeScale, 0.25, 8);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'fill')) {
      next.fill = normalizeColorString(options.fill, DEFAULT_CONFIG.fill);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'outlineColor')) {
      next.outlineColor = normalizeColorString(options.outlineColor, DEFAULT_CONFIG.outlineColor);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'outlineWidth')) {
      next.outlineWidth = clamp(options.outlineWidth, 0, 16);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'offsetRadiusFactor')) {
      next.offsetRadiusFactor = clamp(options.offsetRadiusFactor, -8, 8);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'offsetPx')) {
      next.offsetPx = clamp(options.offsetPx, -256, 256);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'maxChars')) {
      next.maxChars = clampInt(options.maxChars, 0, 512);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'maxRows')) {
      next.maxRows = clampInt(options.maxRows, 1, 8);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'collisionPaddingPx')) {
      next.collisionPaddingPx = clamp(options.collisionPaddingPx, 0, 32);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'collisionCellPx')) {
      next.collisionCellPx = clamp(options.collisionCellPx, 4, 128);
    }
    if (Object.prototype.hasOwnProperty.call(options, 'delegateSnapshotMaxFps')) {
      next.delegateSnapshotMaxFps = clamp(options.delegateSnapshotMaxFps, 1, 60);
    }
    this._config = next;
    this._applyGroupStyles();
    this.requestFullReselect('config');
  }

  update({ timestamp } = {}) {
    if (!this.group || !this.helios) return false;
    const now = Number.isFinite(timestamp) ? Number(timestamp) : this._now();
    if (!this._usesBaseLabels() && !this._usesHoveredNodeOverlay()) {
      this._hideAll();
      return false;
    }
    const renderer = this.helios.renderer ?? null;
    const camera = renderer?.camera ?? null;
    if (!renderer || !camera) {
      this._hideAll();
      return false;
    }
    const uniforms = camera.getUniforms?.() ?? null;
    const viewProjection = uniforms?.viewProjection ?? null;
    const viewport = uniforms?.viewport ?? null;
    if (!viewProjection || !viewport) {
      this._hideAll();
      return false;
    }

    const hoveredNode = this._currentHoveredNode();
    let hoverChanged = false;
    if (hoveredNode !== this._hoveredNode) {
      this._hoveredNode = hoveredNode;
      hoverChanged = this._hoverStateAffectsLabels();
      if (this._usesHoveredNodeSelectionMode()) {
        this.requestFullReselect('hover');
      }
    }

    const viewSignature = composeViewSignature(uniforms);
    const dataSignature = this._composeDataSignature();
    const stableDataSignature = this._composeDataSignature({ includePosition: false });
    const hoverDataSignature = this._composeHoverDataSignature();
    const viewChanged = viewSignature !== this._viewSignature;
    const dataChanged = dataSignature !== this._dataSignature;
    const stableDataChanged = stableDataSignature !== this._stableDataSignature;
    const hoverDataChanged = hoverDataSignature !== this._hoverDataSignature;
    const positionOnlyDataChanged = dataChanged && !stableDataChanged;
    const softReselectPending = this._needsFullReselect && this._isSoftLabelReselectReason(this._lastReason);
    const hardReselectPending = this._needsFullReselect && !softReselectPending;
    if (this._progressiveRankJob) {
      const cancelForView = viewChanged && this._progressiveRankJob.allowViewDrift !== true;
      if (cancelForView || dataChanged || this._needsFullReselect) {
        this._cancelProgressiveRankJob();
      }
    }
    const network = this._getRenderNetwork();
    const useStableViewHold = this._shouldHoldLabelsDuringViewChange(network, {
      viewChanged,
      stableDataChanged,
      positionOnlyDataChanged,
      softReselectPending,
      hardReselectPending,
    });
    const useAdaptiveViewUpdates = this._shouldUseAdaptiveViewUpdates(network, viewChanged, dataChanged && !positionOnlyDataChanged);
    const fullIntervalMs = this._resolveFullUpdateIntervalMs(useAdaptiveViewUpdates);
    const canRunPeriodicFull = (now - this._lastFullUpdateAt) >= fullIntervalMs;
    const runFull = (
      (this._needsFullReselect && !useStableViewHold)
      || (dataChanged && !useStableViewHold)
      || (viewChanged && canRunPeriodicFull && !useStableViewHold)
    );

    let changed = false;
    if (runFull) {
      changed = this._runFullUpdate(uniforms, now, {
        immediateExit: dataChanged || this._isImmediateLabelExitReason(this._lastReason),
      }) || changed;
      this._lastFullUpdateAt = now;
      this._needsFullReselect = false;
    } else if (
      this._usesHoveredNodeOverlay()
      && !viewChanged
      && !positionOnlyDataChanged
      && (
        hoverChanged
        || hoverDataChanged
        || (softReselectPending && this._isExternalHoverReselectReason(this._lastReason))
      )
    ) {
      changed = this._updateHoverOverlay(uniforms, now) || changed;
      if (this._isExternalHoverReselectReason(this._lastReason)) {
        this._needsFullReselect = false;
      }
    } else if (viewChanged || positionOnlyDataChanged || softReselectPending) {
      changed = this._reprojectVisible(uniforms, now) || changed;
      if (useStableViewHold || useAdaptiveViewUpdates) {
        const hardReselectAfterReproject = this._needsFullReselect
          && !this._isSoftLabelReselectReason(this._lastReason);
        if (!hardReselectAfterReproject) {
          this._needsFullReselect = false;
        }
      }
    }

    this._viewSignature = viewSignature;
    this._dataSignature = dataSignature;
    this._stableDataSignature = stableDataSignature;
    this._hoverDataSignature = hoverDataSignature;
    return changed;
  }

  _resolveFullUpdateIntervalMs(useAdaptiveViewUpdates = false) {
    const maxUpdateFps = Math.max(1, this._config.maxUpdateFps);
    const fps = useAdaptiveViewUpdates
      ? Math.min(maxUpdateFps, LARGE_GRAPH_LABEL_INTERACTION_FULL_FPS)
      : maxUpdateFps;
    return 1000 / Math.max(1, fps);
  }

  _shouldUseAdaptiveViewUpdates(network, viewChanged, dataChanged) {
    if (!viewChanged || dataChanged || this._needsFullReselect) return false;
    if (!this._visibleEntries.length) return false;
    if (!this._usesBaseLabels()) return false;
    return this._isLargeGraphLabelRanking(network);
  }

  _shouldHoldLabelsDuringViewChange(network, {
    viewChanged = false,
    stableDataChanged = false,
    positionOnlyDataChanged = false,
    softReselectPending = false,
    hardReselectPending = false,
  } = {}) {
    if (this._config.stabilityEnabled !== true || this._config.stabilityDuringInteraction !== true) return false;
    if (hardReselectPending) return false;
    if (!viewChanged && !positionOnlyDataChanged && !softReselectPending) return false;
    if (stableDataChanged) return false;
    if (!this._visibleEntries.length) return false;
    if (!this._usesBaseLabels()) return false;
    if (this._usesHoveredNodeSelectionMode()) return false;
    return Boolean(network);
  }

  _isSoftLabelReselectReason(reason) {
    const value = String(reason ?? '');
    if (
      value === 'layout-update'
      || value === 'delegate-snapshot'
      || value === 'delegate-sparse-position'
      || (value.startsWith('delegate-') && value.endsWith('-readback-cache'))
    ) {
      return true;
    }
    if (value === 'hover-reset' || value === 'hover-change') {
      if (this._usesHoveredNodeOverlay() === true) return true;
      return value === 'hover-reset' && this._usesHoveredNodeSelectionMode() !== true;
    }
    return false;
  }

  _isExternalHoverReselectReason(reason) {
    const value = String(reason ?? '');
    return value === 'hover-change' || value === 'hover-reset';
  }

  _hoverStateAffectsLabels() {
    return this._usesHoveredNodeOverlay() === true || this._usesHoveredNodeSelectionMode() === true;
  }

  _isImmediateLabelExitReason(reason) {
    const value = String(reason ?? '');
    return value.startsWith('graph-filter:')
      || value.startsWith('network-')
      || value === 'network-changed'
      || value === 'node-state';
  }

  _isLargeGraphLabelRanking(network) {
    if (this._usesSelectedOnlySelectionMode() && this._hasSparseSelectedNodeSource()) return false;
    const nodeCount = toFinite(network?.nodeCount, 0);
    const rankedCount = toFinite(this._lastRankedCandidateCount, 0);
    return Math.max(nodeCount, rankedCount) >= LARGE_GRAPH_LABEL_RANK_NODE_THRESHOLD;
  }

  _now() {
    const schedulerNow = this.helios?.scheduler?.now?.();
    if (Number.isFinite(schedulerNow)) return Number(schedulerNow);
    return performance.now();
  }

  _scheduleTimer(callback, delayMs = 0) {
    const scheduler = this.helios?.scheduler;
    if (typeof scheduler?.scheduleTimeout === 'function') {
      return scheduler.scheduleTimeout(callback, delayMs);
    }
    const timer = setTimeout(() => callback(this._now()), Math.max(0, Number(delayMs) || 0));
    timer?.unref?.();
    return timer;
  }

  _clearTimer(timer) {
    if (timer == null) return;
    const scheduler = this.helios?.scheduler;
    if (typeof scheduler?.clearScheduledTimeout === 'function') {
      scheduler.clearScheduledTimeout(timer);
      return;
    }
    clearTimeout(timer);
  }

  _scheduleFrame(callback) {
    const scheduler = this.helios?.scheduler;
    if (typeof scheduler?.scheduleFrame === 'function') return scheduler.scheduleFrame(callback);
    if (typeof requestAnimationFrame === 'function') return requestAnimationFrame(callback);
    return this._scheduleTimer(callback, 0);
  }

  _isLabelInteractionActive(now = this._now()) {
    const holdMs = Math.max(0, Number(this._config.stabilityInteractionHoldMs) || 0);
    const recentWindowMs = Math.max(holdMs, 250);
    if (Number.isFinite(this._lastCameraMoveAt) && now - this._lastCameraMoveAt < recentWindowMs) return true;
    const picking = this.helios?._picking ?? null;
    const gesture = picking?.gesture ?? null;
    if (gesture?.active === true || picking?.suppressHover === true) return true;
    if (Number.isFinite(gesture?.lastCameraMoveAt) && now - gesture.lastCameraMoveAt < recentWindowMs) return true;
    if (Number.isFinite(gesture?.lastWheelAt) && now - gesture.lastWheelAt < recentWindowMs) return true;
    const edgeAdaptiveRuntime = this.helios?._edgeAdaptiveRuntime ?? null;
    if (Number.isFinite(edgeAdaptiveRuntime?.cameraMovingUntil) && now < edgeAdaptiveRuntime.cameraMovingUntil) return true;
    if (this.helios?._cameraControlRuntime?.controlPoseActive === true) return true;
    return false;
  }

  _isLabelCameraInteractionActive(now = this._now()) {
    const holdMs = Math.max(0, Number(this._config.stabilityInteractionHoldMs) || 0);
    const recentWindowMs = Math.max(holdMs, 250);
    if (Number.isFinite(this._lastCameraMoveAt) && now - this._lastCameraMoveAt < recentWindowMs) return true;
    const gesture = this.helios?._picking?.gesture ?? null;
    if (Number.isFinite(gesture?.lastCameraMoveAt) && now - gesture.lastCameraMoveAt < recentWindowMs) return true;
    if (Number.isFinite(gesture?.lastWheelAt) && now - gesture.lastWheelAt < recentWindowMs) return true;
    const edgeAdaptiveRuntime = this.helios?._edgeAdaptiveRuntime ?? null;
    if (Number.isFinite(edgeAdaptiveRuntime?.cameraMovingUntil) && now < edgeAdaptiveRuntime.cameraMovingUntil) return true;
    return this.helios?._cameraControlRuntime?.controlPoseActive === true;
  }

  _isLabelCameraMotionActive(now = this._now()) {
    const gesture = this.helios?._picking?.gesture ?? null;
    if (gesture?.active === true) return true;
    if (Number.isFinite(gesture?.lastWheelAt) && now - gesture.lastWheelAt < 32) return true;
    return this.helios?._cameraControlRuntime?.controlPoseActive === true;
  }

  notifyCameraMove(detail = null, now = this._now()) {
    this._lastCameraMoveAt = now;
    return false;
  }

  _cancelProgressiveRankJob() {
    if (this._progressiveRankTimer != null) {
      this._clearTimer(this._progressiveRankTimer);
      this._progressiveRankTimer = null;
    }
    if (this._progressiveRankJob) {
      this._progressiveRankJob.cancelled = true;
      this._progressiveRankJob = null;
    }
  }

  createSnapshot(options = {}) {
    if (!this.helios || typeof document === 'undefined') return null;
    const renderer = this.helios.renderer ?? null;
    const camera = renderer?.camera ?? null;
    const uniforms = options.uniforms ?? camera?.getUniforms?.() ?? null;
    if (!renderer || !camera || !uniforms?.viewProjection || !uniforms?.viewport) return null;

    const previousConfig = this._config;
    if (options.config && typeof options.config === 'object') {
      this._config = { ...this._config, ...options.config };
    }

    try {
      if (!this._usesBaseLabels() && !this._usesHoveredNodeOverlay()) return null;
      const now = Number.isFinite(options.timestamp) ? Number(options.timestamp) : this._now();
      const network = this._getRenderNetwork();
      if (!network) return null;
      const run = () => this._runFullUpdateUnsafe(uniforms, now, { render: false, progressive: false });
      if (typeof network.withBufferAccess === 'function') {
        try {
          network.withBufferAccess(run, { nodeIndices: this._needsNodeIndicesForFullUpdate() });
        } catch (error) {
          warnOnce(
            this,
            'snapshot-buffer-access',
            'SvgLabelController: failed to create label snapshot inside buffer access; skipping snapshot.',
            { error },
          );
          return null;
        }
      } else {
        run();
      }
      if (!this._visibleEntries.length) return null;
      return this._buildSnapshotGroup(this._visibleEntries);
    } finally {
      this._config = previousConfig;
    }
  }

  _currentHoveredNode() {
    const hover = this.helios?._picking?.hover ?? null;
    if (hover?.kind === 'node' && Number.isInteger(hover.index) && hover.index >= 0) {
      return hover.index;
    }
    return -1;
  }

  _getRenderNetwork() {
    return this.helios?._getRenderNetwork?.() ?? this.helios?.network ?? null;
  }

  _composeDataSignature(options = {}) {
    const includePosition = options.includePosition !== false;
    const network = this._getRenderNetwork();
    const source = this.helios?.positions?.() ?? { source: 'network', delegate: null };
    const topology = this._safe(() => network?.getTopologyVersions?.()) ?? {};
    const topoNode = toFinite(topology.node, 0);
    const topoEdge = toFinite(topology.edge, 0);
    const sizeVersion = this._safe(() => network?.getNodeAttributeVersion?.(NODE_SIZE_ATTRIBUTE), 0);
    const stateVersion = this._safe(() => network?.getNodeAttributeVersion?.(NODE_STATE_ATTRIBUTE), 0);
    const labelVersion = this._resolveLabelSourceVersion();
    const hoverSignature = this._usesHoveredNodeSelectionMode() === true ? this._hoveredNode : -1;
    const positionVersion = includePosition
      ? (source.source === 'delegate'
        ? toFinite(source?.delegate?.version ?? 0, 0)
        : this._safe(() => network?.getNodeAttributeVersion?.(NODE_POSITION_ATTRIBUTE), 0))
      : 0;
    const nodeCount = toFinite(network?.nodeCount, 0);
    return [
      topoNode,
      topoEdge,
      nodeCount,
      positionVersion,
      sizeVersion,
      stateVersion,
      labelVersion,
      hoverSignature,
      this._config.pinnedNodes.join(','),
    ].join('|');
  }

  _composeHoverDataSignature() {
    if (this._usesHoveredNodeOverlay() !== true) return '';
    const network = this._getRenderNetwork();
    if (!network) return `${this._hoveredNode}|0`;
    return [
      this._hoveredNode,
      this._sumLabelSourceVersion(network, this._config.hoveredNodeSource),
    ].join('|');
  }

  _usesHoveredNodeSelectionMode() {
    return this._config.selectionMode === 'hovered-node' && this._usesHoveredNodeOverlay() !== true;
  }

  _usesBaseLabels() {
    if (this._config.enabled !== true) return false;
    if (this._usesHoveredNodeSelectionMode()) return true;
    return this._config.maxVisible > 0;
  }

  _usesSelectedOnlySelectionMode() {
    return this._config.selectionMode === 'selected-only';
  }

  _getSelectionSelectedNodes() {
    const selection = this.helios?.behaviors?.get?.('selection') ?? this.helios?.behavior?.selection ?? null;
    const selectedNodes = selection?.state?.selectedNodes ?? null;
    if (!selectedNodes || typeof selectedNodes[Symbol.iterator] !== 'function') return null;
    return selectedNodes;
  }

  _hasSparseSelectedNodeSource() {
    return this._getSelectionSelectedNodes() != null;
  }

  _filterSparseNodeIdsForRenderNetwork(network, ids) {
    if (!ids.length) return ids;
    if (typeof network?.hasNodeIndices === 'function') {
      const visible = this._safe(() => network.hasNodeIndices(ids), null);
      if (Array.isArray(visible) || ArrayBuffer.isView(visible)) {
        return ids.filter((id, index) => visible[index] === true);
      }
    }
    return ids.filter((id) => this._isNodeVisibleInRenderNetwork(network, id));
  }

  _isNodeVisibleInRenderNetwork(network, id) {
    const nodeId = Number(id);
    if (!Number.isInteger(nodeId) || nodeId < 0) return false;
    if (typeof network?.hasNodeIndex === 'function') {
      const visible = this._safe(() => network.hasNodeIndex(nodeId), null);
      if (typeof visible === 'boolean') return visible;
    }
    if (typeof network?.hasNodeIndices === 'function') {
      const visible = this._safe(() => network.hasNodeIndices([nodeId]), null);
      if (Array.isArray(visible) || ArrayBuffer.isView(visible)) return visible[0] === true;
    }
    const nodeIndices = this._safe(() => network?.nodeIndices, null);
    if (nodeIndices && Number.isFinite(nodeIndices.length)) {
      for (let i = 0; i < nodeIndices.length; i += 1) {
        if (Number(nodeIndices[i]) === nodeId) return true;
      }
      return false;
    }
    return true;
  }

  _collectSparseSelectedNodeIds(network, pinnedNodes) {
    const selectedNodes = this._getSelectionSelectedNodes();
    if (!selectedNodes) return null;
    const ids = [];
    const seen = new Set();
    const selectedSet = new Set();
    const add = (raw, selected = false) => {
      const id = Number(raw);
      if (!Number.isInteger(id) || id < 0) return;
      if (selected) selectedSet.add(id);
      if (seen.has(id)) return;
      seen.add(id);
      ids.push(id);
    };
    for (const id of selectedNodes) add(id, true);
    for (const id of pinnedNodes) add(id, false);
    return {
      ids: this._filterSparseNodeIdsForRenderNetwork(network, ids),
      selectedSet,
    };
  }

  _usesHoveredNodeOverlay() {
    return this._config.hoveredNodeEnabled === true;
  }

  _resolveLabelSourceVersion() {
    const network = this._getRenderNetwork();
    if (!network) return 0;
    return this._sumLabelSourceVersion(network, this._config.source);
  }

  _sumLabelSourceVersion(network, configuredSource) {
    const resolved = this._resolveCandidateSourceNames(network, configuredSource);
    let sum = 0;
    for (let i = 0; i < resolved.length; i += 1) {
      const name = resolved[i];
      if (!name || name === '$id') continue;
      sum += toFinite(this._safe(() => network.getNodeAttributeVersion?.(name), 0), 0);
    }
    return sum;
  }

  _runFullUpdate(uniforms, now, options = {}) {
    const network = this._getRenderNetwork();
    const viewport = uniforms?.viewport ?? null;
    if (!network || !viewport) {
      this._hideAll();
      return false;
    }
    const run = () => this._runFullUpdateUnsafe(uniforms, now, options);
    if (typeof network.withBufferAccess === 'function') {
      try {
        return Boolean(network.withBufferAccess(run, { nodeIndices: this._needsNodeIndicesForFullUpdate() }));
      } catch (error) {
        warnOnce(
          this,
          'full-update-buffer-access',
          'SvgLabelController: full label update failed inside buffer access; hiding labels until the next valid update.',
          { error },
        );
        this._hideAll();
        return false;
      }
    }
    return Boolean(run());
  }

  _needsNodeIndicesForFullUpdate() {
    if (!this._usesBaseLabels() || this._usesHoveredNodeSelectionMode()) return false;
    return !(this._usesSelectedOnlySelectionMode() && this._hasSparseSelectedNodeSource());
  }

  _runHoveredNodeUpdate(uniforms, now, options = {}) {
    const network = this._getRenderNetwork();
    const viewport = uniforms?.viewport ?? null;
    if (!network || !viewport) {
      this._hideAll();
      return false;
    }
    const run = () => this._runHoveredNodeUpdateUnsafe(uniforms, now, options);
    if (typeof network.withBufferAccess === 'function') {
      try {
        return Boolean(network.withBufferAccess(run));
      } catch (error) {
        warnOnce(
          this,
          'hovered-update-buffer-access',
          'SvgLabelController: hovered-label update failed inside buffer access.',
          { error },
        );
        return false;
      }
    }
    return Boolean(run());
  }

  _runHoveredNodeUpdateUnsafe(uniforms, now, options = {}) {
    const network = this._getRenderNetwork();
    if (!network) return false;
    const entries = this._collectHoveredNodeEntriesUnsafe(network, uniforms, now);
    if (!entries.length) {
      this._hideAll();
      return false;
    }
    this._visibleEntries = entries;
    this._candidateEntries = entries;
    this._hoverEntries = [];
    this._lastVisibleSet = new Set(entries.map((entry) => entry.id));
    if (options.render !== false) this._renderVisible();
    return true;
  }

  _updateHoverOverlay(uniforms, now, options = {}) {
    const network = this._getRenderNetwork();
    const viewport = uniforms?.viewport ?? null;
    if (!network || !viewport || this._usesHoveredNodeOverlay() !== true) {
      if (!this._hoverEntries.length) return false;
      this._hoverEntries = [];
      if (options.render !== false) this._renderVisible({ immediate: options.immediateExit === true });
      return true;
    }
    const run = () => {
      const entries = this._collectHoveredNodeEntriesUnsafe(network, uniforms, now, {
        source: this._config.hoveredNodeSource,
      });
      if (this._sameOverlayEntries(this._hoverEntries, entries)) return false;
      this._hoverEntries = entries;
      if (options.render !== false) this._renderVisible({ immediate: options.immediateExit === true });
      return true;
    };
    if (typeof network.withBufferAccess === 'function') {
      try {
        return Boolean(network.withBufferAccess(run));
      } catch (error) {
        warnOnce(
          this,
          'hover-overlay-buffer-access',
          'SvgLabelController: hover label overlay update failed inside buffer access.',
          { error },
        );
        return false;
      }
    }
    return Boolean(run());
  }

  _sameOverlayEntries(a, b) {
    if (a === b) return true;
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      const left = a[i];
      const right = b[i];
      if (left?.id !== right?.id) return false;
      if (left?.text !== right?.text) return false;
      if (left?.x !== right?.x || left?.y !== right?.y) return false;
      if (left?.widthPx !== right?.widthPx || left?.heightPx !== right?.heightPx) return false;
    }
    return true;
  }

  _collectHoveredNodeEntriesUnsafe(network, uniforms, now, options = {}) {
    const entry = this._resolveHoveredNodeEntry(network, uniforms, now, options);
    return entry ? [entry] : [];
  }

  _resolveHoveredNodeEntry(network, uniforms, now, options = {}) {
    const hoveredNode = this._hoveredNode;
    if (!Number.isInteger(hoveredNode) || hoveredNode < 0) return null;
    if (!this._isNodeVisibleInRenderNetwork(network, hoveredNode)) return null;

    const context = this.helios?._buildPositionDelegateContext?.() ?? {};
    const positions = this._resolvePositionAccessor(context, now, [hoveredNode], { allowFullSnapshot: false });
    const scratchPoint = [0, 0, 0];
    const point = readPositionInto(positions, hoveredNode, scratchPoint);
    if (!point) return null;
    const x = point[0];
    const y = point[1];
    const z = point[2];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null;

    const viewProjection = uniforms.viewProjection;
    const width = Math.max(1, Math.floor(uniforms.viewport?.width ?? this.helios?.size?.width ?? 1));
    const height = Math.max(1, Math.floor(uniforms.viewport?.height ?? this.helios?.size?.height ?? 1));
    const projectionType = uniforms.projectionType ?? 'perspective';
    const right = uniforms.right ?? [1, 0, 0];
    const cameraMode = uniforms.mode ?? '2d';
    const zoom = toFinite(this.helios?.renderer?.camera?.zoom, 1);
    const semanticZoomExponent = toFinite(this.helios?.semanticZoomExponent?.(), 0);
    const semanticScale = (cameraMode === '2d' && semanticZoomExponent > 0)
      ? (1 / Math.pow(Math.max(zoom, 1e-3), semanticZoomExponent))
      : 1;

    const center = projectPointInto({}, viewProjection, width, height, x, y, z);
    if (!center) return null;
    if (projectionType !== 'orthographic' && center.w <= 1e-6) return null;
    if (center.ndcZ < -1.05 || center.ndcZ > 1.05) return null;
    if (center.ndcX < -1.2 || center.ndcX > 1.2 || center.ndcY < -1.2 || center.ndcY > 1.2) return null;

    const nodeSizes = this._safe(() => network.getNodeAttributeBuffer(NODE_SIZE_ATTRIBUTE)?.view, null);
    const nodeOutlines = this._safe(() => network.getNodeAttributeBuffer(NODE_OUTLINE_WIDTH_ATTRIBUTE)?.view, null);
    const nodeSizeBase = toFinite(this.helios?.nodeSizeBase?.(), 0);
    const nodeSizeScale = toFinite(this.helios?.nodeSizeScale?.(), 1);
    const nodeOutlineBase = toFinite(this.helios?.nodeOutlineWidthBase?.(), 0);
    const nodeOutlineScale = toFinite(this.helios?.nodeOutlineWidthScale?.(), 0);
    const rawSize = toFinite(nodeSizes?.[hoveredNode], DEFAULT_NODE_SIZE);
    const rawOutline = toFinite(nodeOutlines?.[hoveredNode], DEFAULT_NODE_OUTLINE_WIDTH);
    const outlineWidth = Math.max(0, nodeOutlineBase + nodeOutlineScale * rawOutline);
    const fullSize = Math.max(0, (nodeSizeBase + nodeSizeScale * rawSize) + outlineWidth) * semanticScale;
    const worldRadius = Math.max(0, fullSize * 0.5);

    const edgePoint = projectPointInto(
      {},
      viewProjection,
      width,
      height,
      x + right[0] * worldRadius,
      y + right[1] * worldRadius,
      z + right[2] * worldRadius,
    );
    if (!edgePoint) return null;
    const radiusPx = Math.max(0, Math.hypot(edgePoint.screenX - center.screenX, edgePoint.screenY - center.screenY));
    const minRadiusPx = Math.max(0, this._config.minScreenRadiusPx);
    if (radiusPx < minRadiusPx) return null;

    const sourceAccessors = this._buildLabelSourceAccessors(network, options.source ?? this._config.source);
    const text = this._resolveLabelText(sourceAccessors, hoveredNode);
    if (!text) return null;
    const fontSizePx = 12 * this._config.fontSizeScale;
    const formatted = this._formatLabelText(text, fontSizePx);
    if (!formatted) return null;

    const labelX = center.screenX;
    const labelY = this._computeLabelScreenY(center.screenY, radiusPx);
    if (
      labelX + formatted.widthPx * 0.5 < 0
      || labelX - formatted.widthPx * 0.5 > width
      || labelY + formatted.heightPx * 0.5 < 0
      || labelY - formatted.heightPx * 0.5 > height
    ) {
      return null;
    }

    return {
      id: hoveredNode,
      text: formatted.text,
      lines: formatted.lines,
      x: labelX,
      y: labelY,
      widthPx: formatted.widthPx,
      heightPx: formatted.heightPx,
      worldRadius,
      score: radiusPx * radiusPx,
      role: 'hover',
    };
  }

  _runFullUpdateUnsafe(uniforms, now, options = {}) {
    const network = this._getRenderNetwork();
    if (!network) return false;
    let nextVisible = [];
    let nextCandidates = [];
    const hoverEntries = this._usesHoveredNodeOverlay()
      ? this._collectHoveredNodeEntriesUnsafe(network, uniforms, now, {
        source: this._config.hoveredNodeSource,
      })
      : [];
    const baseBlockerEntries = [];
    if (this._usesBaseLabels()) {
      if (this._usesHoveredNodeSelectionMode()) {
        nextVisible = this._collectHoveredNodeEntriesUnsafe(network, uniforms, now, {
          source: this._config.source,
        });
        nextCandidates = nextVisible;
      } else {
        const nodeIndices = this._needsNodeIndicesForFullUpdate()
          ? this._safe(() => network.nodeIndices, null)
          : null;
        if (nodeIndices?.length || (this._usesSelectedOnlySelectionMode() && this._hasSparseSelectedNodeSource())) {
          const candidateLimit = this._resolveTransitionPoolLimit();
          const useFreshMotionPool = this._usesFreshMotionCandidatePool();
          if (
            options.progressive !== false
            && this._maybeStartProgressiveRankJob(network, uniforms, now, nodeIndices, {
              blockerEntries: baseBlockerEntries,
              candidateLimit,
              ignoreRetainedPriority: useFreshMotionPool,
              includePreviousVisible: useFreshMotionPool,
              allowViewDrift: true,
            })
          ) {
            this._hoverEntries = hoverEntries;
            if (options.render !== false) this._renderVisible({ immediate: options.immediateExit === true });
            return false;
          }
          nextCandidates = this._collectRankedEntriesUnsafe(network, uniforms, now, nodeIndices, {
            blockerEntries: baseBlockerEntries,
            limit: candidateLimit,
            ignoreRetainedPriority: useFreshMotionPool,
            includePreviousVisible: useFreshMotionPool,
          });
          nextVisible = this._selectDisplayEntriesForFullUpdate(nextCandidates, baseBlockerEntries, now, {
            immediateExit: options.immediateExit === true,
          });
        }
      }
    }
    if (!nextVisible.length) {
      if (this._visibleEntries.length && this._hasPendingPositionReadback()) {
        const retainedVisible = (this._candidateEntries.length ? this._candidateEntries : this._visibleEntries)
          .filter((entry) => this._isNodeVisibleInRenderNetwork(network, entry.id));
        const retained = this._filterEntriesAgainstBlockers(
          retainedVisible,
          baseBlockerEntries,
          Math.max(4, this._config.collisionCellPx),
        );
        if (!retained.length && !hoverEntries.length) {
          this._hideAll();
          return false;
        }
        this._candidateEntries = retained;
        this._visibleEntries = this._selectDisplayEntriesForFullUpdate(retained, baseBlockerEntries, now, {
          immediateExit: options.immediateExit === true,
        });
        this._lastVisibleSet = new Set(this._visibleEntries.map((entry) => entry.id));
        this._hoverEntries = hoverEntries;
        if (options.render !== false) this._renderVisible({ immediate: options.immediateExit === true });
        return false;
      }
      if (!hoverEntries.length) {
        if (this._config.stabilityEnabled === true && (this._visibleEntries.length || this._candidateEntries.length || nextCandidates.length)) {
          this._candidateEntries = nextCandidates;
          this._visibleEntries = nextVisible;
          this._lastVisibleSet = new Set();
          this._hoverEntries = [];
          this._recordVisibleEntries([], now);
          if (options.render !== false) this._renderVisible({ immediate: options.immediateExit === true });
          return true;
        }
        this._hideAll();
        return false;
      }
    }
    this._candidateEntries = nextCandidates;
    this._visibleEntries = nextVisible;
    this._lastVisibleSet = new Set(nextVisible.map((entry) => entry.id));
    this._hoverEntries = hoverEntries;
    this._recordVisibleEntries(nextVisible, now);
    if (options.render !== false) this._renderVisible({ immediate: options.immediateExit === true });
    return true;
  }

  _hasPendingPositionReadback() {
    return this._delegateSnapshotPending === true || this._sparsePositionPending === true;
  }

  _maybeStartProgressiveRankJob(network, uniforms, now, nodeIndices, options = {}) {
    if (!this._shouldUseProgressiveRankJob(network, nodeIndices)) return false;
    const count = Number(nodeIndices?.length ?? 0);
    const viewProjection = uniforms?.viewProjection ?? null;
    if (!viewProjection || count <= 0) return false;
    const blockerEntries = this._normalizeCollisionBlockers(options.blockerEntries);
    const blockerIds = new Set(blockerEntries.map((entry) => entry.id));
    const candidateLimit = Math.max(0, Math.floor(Number(options.candidateLimit ?? this._config.maxVisible) || 0));
    if (candidateLimit <= 0) return false;

    this._cancelProgressiveRankJob();
    const width = Math.max(1, Math.floor(uniforms.viewport?.width ?? this.helios?.size?.width ?? 1));
    const height = Math.max(1, Math.floor(uniforms.viewport?.height ?? this.helios?.size?.height ?? 1));
    const cameraMode = uniforms.mode ?? '2d';
    const zoom = toFinite(this.helios?.renderer?.camera?.zoom, 1);
    const semanticZoomExponent = toFinite(this.helios?.semanticZoomExponent?.(), 0);
    const serial = this._progressiveRankSerial + 1;
    this._progressiveRankSerial = serial;
    this._lastRankedCandidateCount = count;
    this._progressiveRankJob = {
      serial,
      cancelled: false,
      cursor: 0,
      count,
      viewSignature: composeViewSignature(uniforms),
      dataSignature: this._composeDataSignature(),
      viewProjection: Float32Array.from(viewProjection),
      width,
      height,
      cameraMode,
      projectionType: uniforms.projectionType ?? 'perspective',
      right: Array.from(uniforms.right ?? [1, 0, 0]),
      semanticScale: (cameraMode === '2d' && semanticZoomExponent > 0)
        ? (1 / Math.pow(Math.max(zoom, 1e-3), semanticZoomExponent))
        : 1,
      nodeSizeBase: toFinite(this.helios?.nodeSizeBase?.(), 0),
      nodeSizeScale: toFinite(this.helios?.nodeSizeScale?.(), 1),
      nodeOutlineBase: toFinite(this.helios?.nodeOutlineWidthBase?.(), 0),
      nodeOutlineScale: toFinite(this.helios?.nodeOutlineWidthScale?.(), 0),
      selectedMask: toFinite(this.helios?.constructor?.STATES?.SELECTED, 1 << 1) >>> 0,
      hoveredNode: this._usesHoveredNodeOverlay() === true ? -1 : this._hoveredNode,
      pinnedNodes: new Set(this._config.pinnedNodes),
      blockerEntries,
      blockerIds,
      prevVisible: new Set(this._lastVisibleSet),
      selectedBoost: this._config.selectedBoost,
      hoveredBoost: this._config.hoveredBoost,
      keepBoost: this._config.keepBoost,
      minRadiusPx: Math.max(0, this._config.minScreenRadiusPx),
      maxVisible: this._config.maxVisible,
      candidateLimit,
      heapCap: Math.max(candidateLimit * 6, candidateLimit + 24),
      spatialReservoir: this._createSpatialRankReservoir(width, height, candidateLimit),
      ignoreRetainedPriority: options.ignoreRetainedPriority === true,
      includePreviousVisible: options.includePreviousVisible === true,
      allowViewDrift: options.allowViewDrift === true,
      heap: [],
      mustInclude: [],
      source: this._config.source,
      fontSizePx: 12 * this._config.fontSizeScale,
      collisionCellPx: Math.max(4, this._config.collisionCellPx),
      startedAt: now,
    };
    this._scheduleProgressiveRankStep(this._progressiveRankJob);
    return true;
  }

  _shouldUseProgressiveRankJob(network, nodeIndices) {
    if (!network || !nodeIndices?.length) return false;
    if (!this._usesBaseLabels() || this._usesHoveredNodeSelectionMode()) return false;
    if (this._usesSelectedOnlySelectionMode()) return false;
    const source = this.helios?.positions?.() ?? { source: 'network', delegate: null };
    if (source.source === 'delegate') return false;
    return nodeIndices.length >= LARGE_GRAPH_LABEL_RANK_NODE_THRESHOLD;
  }

  _scheduleProgressiveRankStep(job) {
    if (!job || job.cancelled || this._progressiveRankJob !== job) return;
    this._progressiveRankTimer = this._scheduleTimer(() => {
      this._progressiveRankTimer = null;
      this._runProgressiveRankStep(job);
    }, 0);
  }

  _runProgressiveRankStep(job) {
    if (!this._isProgressiveRankJobCurrent(job)) return;
    const network = this._getRenderNetwork();
    if (!network) {
      this._cancelProgressiveRankJob();
      return;
    }
    const currentDataSignature = this._composeDataSignature();
    const currentUniforms = this.helios?.renderer?.camera?.getUniforms?.() ?? null;
    const currentViewSignature = currentUniforms ? composeViewSignature(currentUniforms) : job.viewSignature;
    if (currentDataSignature !== job.dataSignature || (currentViewSignature !== job.viewSignature && job.allowViewDrift !== true)) {
      this._cancelProgressiveRankJob();
      this.requestFullReselect('progressive-rank-stale');
      this.helios?.scheduler?.requestRender?.();
      return;
    }

    const run = () => {
      const nodeIndices = this._safe(() => network.nodeIndices, null);
      if (!nodeIndices?.length || nodeIndices.length !== job.count) {
        job.cancelled = true;
        return;
      }
      const context = this.helios?._buildPositionDelegateContext?.() ?? {};
      const positions = this._resolvePositionAccessor(context, this._now(), null, { allowFullSnapshot: true });
      if (!positions) {
        job.cancelled = true;
        return;
      }
      const nodeSizes = this._safe(() => network.getNodeAttributeBuffer(NODE_SIZE_ATTRIBUTE)?.view, null);
      const nodeOutlines = this._safe(() => network.getNodeAttributeBuffer(NODE_OUTLINE_WIDTH_ATTRIBUTE)?.view, null);
      const nodeStates = this._safe(() => network.getNodeAttributeBuffer(NODE_STATE_ATTRIBUTE)?.view, null);
      const start = job.cursor;
      const end = Math.min(job.count, start + LARGE_GRAPH_LABEL_PROGRESSIVE_CHUNK_SIZE);
      this._processProgressiveRankRange(job, nodeIndices, positions, nodeSizes, nodeOutlines, nodeStates, start, end);
      job.cursor = end;
    };

    if (typeof network.withBufferAccess === 'function') {
      try {
        network.withBufferAccess(run, { nodeIndices: true });
      } catch (error) {
        warnOnce(
          this,
          'progressive-rank-buffer-access',
          'SvgLabelController: progressive label ranking failed inside buffer access; canceling the current rank job.',
          { error },
        );
        job.cancelled = true;
      }
    } else {
      run();
    }

    if (this._progressiveRankJob !== job || job.serial !== this._progressiveRankSerial) return;
    if (job.cancelled) {
      this._cancelProgressiveRankJob();
      this.requestFullReselect('progressive-rank-cancelled');
      this.helios?.scheduler?.requestRender?.();
      return;
    }
    if (job.cursor < job.count) {
      this._scheduleProgressiveRankStep(job);
      return;
    }
    this._finishProgressiveRankJob(job);
  }

  _isProgressiveRankJobCurrent(job) {
    return !!job && !job.cancelled && this._progressiveRankJob === job && job.serial === this._progressiveRankSerial;
  }

  _processProgressiveRankRange(job, nodeIndices, positions, nodeSizes, nodeOutlines, nodeStates, start, end) {
    const scratchPoint = [0, 0, 0];
    const scratchCenter = {};
    const scratchOffset = {};
    const right = job.right;
    for (let i = start; i < end; i += 1) {
      const id = Number(nodeIndices[i]);
      if (!Number.isInteger(id) || id < 0) continue;
      if (job.blockerIds?.has?.(id)) continue;

      const selected = maskHasSelected(nodeStates, id, job.selectedMask);
      const pinned = job.pinnedNodes.has(id);
      const point = readPositionInto(positions, id, scratchPoint);
      if (!point) continue;
      const x = point[0];
      const y = point[1];
      const z = point[2];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;

      const center = projectPointInto(scratchCenter, job.viewProjection, job.width, job.height, x, y, z);
      if (!center) continue;
      if (job.projectionType !== 'orthographic' && center.w <= 1e-6) continue;
      if (center.ndcZ < -1.05 || center.ndcZ > 1.05) continue;
      if (center.ndcX < -1.2 || center.ndcX > 1.2 || center.ndcY < -1.2 || center.ndcY > 1.2) continue;

      const rawSize = toFinite(nodeSizes?.[id], DEFAULT_NODE_SIZE);
      const rawOutline = toFinite(nodeOutlines?.[id], DEFAULT_NODE_OUTLINE_WIDTH);
      const outlineWidth = Math.max(0, job.nodeOutlineBase + job.nodeOutlineScale * rawOutline);
      const fullSize = Math.max(0, (job.nodeSizeBase + job.nodeSizeScale * rawSize) + outlineWidth) * job.semanticScale;
      const worldRadius = Math.max(0, fullSize * 0.5);
      const offset = projectPointInto(
        scratchOffset,
        job.viewProjection,
        job.width,
        job.height,
        x + right[0] * worldRadius,
        y + right[1] * worldRadius,
        z + right[2] * worldRadius,
      );
      if (!offset) continue;
      const radiusPx = Math.max(0, Math.hypot(offset.screenX - center.screenX, offset.screenY - center.screenY));
      const hovered = job.hoveredNode === id;
      if (!selected && !pinned && !hovered && radiusPx < job.minRadiusPx) continue;

      let score = radiusPx * radiusPx;
      if (selected) score *= job.selectedBoost;
      if (hovered) score *= job.hoveredBoost;
      if (job.prevVisible.has(id)) score *= job.keepBoost;
      score = Math.round(score * 1000) / 1000;

      const entry = {
        id,
        score,
        x: center.screenX,
        y: center.screenY,
        radiusPx,
        worldRadius,
        text: null,
        selected,
        pinned,
        hovered,
      };
      if (selected || pinned || hovered || (job.includePreviousVisible === true && job.prevVisible.has(id))) {
        job.mustInclude.push(entry);
        continue;
      }
      this._recordSpatialRankCandidate(job.spatialReservoir, entry);
      if (job.heap.length < job.heapCap) {
        pushMinHeap(job.heap, entry);
      } else if (
        score > job.heap[0].score
        || (score === job.heap[0].score && id < job.heap[0].id)
      ) {
        replaceHeapRoot(job.heap, entry);
      }
    }
  }

  _finishProgressiveRankJob(job) {
    if (!this._isProgressiveRankJobCurrent(job)) return;
    const network = this._getRenderNetwork();
    if (!network) {
      this._cancelProgressiveRankJob();
      return;
    }
    const currentUniforms = this.helios?.renderer?.camera?.getUniforms?.() ?? null;
    const currentViewSignature = currentUniforms ? composeViewSignature(currentUniforms) : job.viewSignature;
    const viewDrifted = currentViewSignature !== job.viewSignature;
    if (this._composeDataSignature() !== job.dataSignature || (viewDrifted && job.allowViewDrift !== true)) {
      this._cancelProgressiveRankJob();
      this.requestFullReselect('progressive-rank-stale');
      this.helios?.scheduler?.requestRender?.();
      return;
    }

    const now = this._now();
    const ordered = this._composeSpatiallySeededCandidateOrder(
      job.mustInclude,
      job.spatialReservoir,
      job.heap,
      now,
      {
        ignoreRetainedPriority: job.ignoreRetainedPriority === true,
      },
    );
    const sourceAccessors = this._buildLabelSourceAccessors(network, job.source);
    const blockerEntries = this._normalizeCollisionBlockers(job.blockerEntries);
    const nextCandidates = this._buildSpatiallyDiverseCandidatePool(ordered, {
      sourceAccessors,
      pinnedNodes: job.pinnedNodes,
      blockerEntries,
      candidateLimit: job.candidateLimit,
      visibleTarget: job.maxVisible,
      width: job.width,
      height: job.height,
      fontSizePx: job.fontSizePx,
      collisionCellPx: job.collisionCellPx,
    });

    this._progressiveRankJob = null;
    this._candidateEntries = nextCandidates;
    this._lastFullUpdateAt = now;
    this._needsFullReselect = false;
    if (viewDrifted && currentUniforms) {
      if (this._reprojectVisible(currentUniforms, now)) return;
    }
    const nextVisible = this._selectDisplayEntriesForFullUpdate(nextCandidates, blockerEntries, now);
    this._visibleEntries = nextVisible;
    this._lastVisibleSet = new Set(nextVisible.map((entry) => entry.id));
    this._recordVisibleEntries(nextVisible, now);
    if (nextVisible.length || this._hoverEntries.length || this._config.stabilityEnabled === true) {
      this._renderVisible();
    } else {
      this._hideAll();
    }
  }

  _composeStableCandidateOrder(mustInclude, heap, now, options = {}) {
    mustInclude.sort((a, b) => (b.score - a.score) || (a.id - b.id));
    heap.sort((a, b) => (b.score - a.score) || (a.id - b.id));
    const useRetainedPriority = options.ignoreRetainedPriority !== true
      && this._config.stabilityEnabled === true
      && this._config.stabilityRetainedPriority === true;
    if (!useRetainedPriority || heap.length <= 1) {
      return mustInclude.concat(heap);
    }
    const hysteresis = this._resolveRetainedHysteresis(now);
    const stableScore = (entry) => {
      const id = Number(entry?.id);
      const retained = this._lastVisibleSet.has(id);
      return retained ? entry.score * hysteresis : entry.score;
    };
    heap.sort((a, b) => {
      const scoreA = stableScore(a);
      const scoreB = stableScore(b);
      return (scoreB - scoreA) || (b.score - a.score) || (a.id - b.id);
    });
    return mustInclude.concat(heap);
  }

  _createSpatialRankReservoir(width, height, candidateLimit) {
    const viewportWidth = Math.max(1, Number(width) || 1);
    const viewportHeight = Math.max(1, Number(height) || 1);
    const limit = Math.max(1, Math.floor(Number(candidateLimit) || 1));
    const targetCells = Math.min(4096, Math.max(64, limit * 4));
    const aspect = viewportWidth / viewportHeight;
    const columns = Math.max(1, Math.ceil(Math.sqrt(targetCells * aspect)));
    const rows = Math.max(1, Math.ceil(targetCells / columns));
    return {
      width: viewportWidth,
      height: viewportHeight,
      columns,
      rows,
      entries: new Array(columns * rows),
    };
  }

  _recordSpatialRankCandidate(reservoir, entry) {
    if (!reservoir || !entry) return;
    const x = Number(entry.x);
    const y = Number(entry.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < 0 || x > reservoir.width || y < 0 || y > reservoir.height) return;
    const column = Math.min(
      reservoir.columns - 1,
      Math.max(0, Math.floor((x / reservoir.width) * reservoir.columns)),
    );
    const row = Math.min(
      reservoir.rows - 1,
      Math.max(0, Math.floor((y / reservoir.height) * reservoir.rows)),
    );
    const index = row * reservoir.columns + column;
    const current = reservoir.entries[index];
    if (
      !current
      || entry.score > current.score
      || (entry.score === current.score && entry.id < current.id)
    ) {
      reservoir.entries[index] = entry;
    }
  }

  _composeSpatiallySeededCandidateOrder(mustInclude, reservoir, heap, now, options = {}) {
    const spatialEntries = reservoir?.entries?.filter(Boolean) ?? [];
    if (!spatialEntries.length) {
      return this._composeStableCandidateOrder(mustInclude, heap, now, options);
    }
    const primary = this._composeStableCandidateOrder(mustInclude, spatialEntries, now, options);
    const secondary = this._composeStableCandidateOrder([], heap, now, options);
    const seen = new Set(primary.map((entry) => Number(entry?.id)));
    for (const entry of secondary) {
      const id = Number(entry?.id);
      if (!Number.isInteger(id) || id < 0 || seen.has(id)) continue;
      primary.push(entry);
      seen.add(id);
    }
    return primary;
  }

  _buildSpatiallyDiverseCandidatePool(ordered, options = {}) {
    const candidateLimit = Math.max(0, Math.floor(Number(options.candidateLimit) || 0));
    if (!candidateLimit || !Array.isArray(ordered) || !ordered.length) return [];
    const visibleTarget = Math.min(
      candidateLimit,
      Math.max(0, Math.floor(Number(options.visibleTarget) || 0)),
    );
    const width = Math.max(1, Number(options.width) || 1);
    const height = Math.max(1, Number(options.height) || 1);
    const fontSizePx = Math.max(1, Number(options.fontSizePx) || 12);
    const collisionCellPx = Math.max(4, Number(options.collisionCellPx) || 4);
    const sourceAccessors = options.sourceAccessors;
    const pinnedNodes = options.pinnedNodes instanceof Set ? options.pinnedNodes : new Set();
    const blockerEntries = this._normalizeCollisionBlockers(options.blockerEntries);
    const blockerIds = new Set(blockerEntries.map((entry) => entry.id));
    const selectedOnlySpaceAware = this._usesSelectedOnlySelectionMode()
      && this._config.selectedOnlySpaceAware === true;
    const coverage = [];
    const overflow = [];
    const seen = new Set();
    const occupied = this._scratchCollision;
    const blockerOccupied = this._scratchBlockerCollision;
    occupied.clear();
    blockerOccupied.clear();
    for (const blocker of blockerEntries) {
      this._occupy(blockerOccupied, blocker.x, blocker.y, blocker.widthPx, blocker.heightPx, collisionCellPx);
    }

    for (let i = 0; i < ordered.length; i += 1) {
      const entry = ordered[i];
      const id = Number(entry?.id);
      if (!Number.isInteger(id) || id < 0 || seen.has(id) || blockerIds.has(id)) continue;
      seen.add(id);
      const text = this._resolveLabelText(sourceAccessors, id);
      if (!text) continue;
      const formatted = this._formatLabelText(text, fontSizePx);
      if (!formatted) continue;
      const x = Number(entry.x);
      const y = this._computeLabelScreenY(entry.y, entry.radiusPx);
      const labelW = formatted.widthPx;
      const labelH = formatted.heightPx;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (x + labelW * 0.5 < 0 || x - labelW * 0.5 > width || y + labelH * 0.5 < 0 || y - labelH * 0.5 > height) {
        continue;
      }
      if (
        blockerEntries.length
        && this._collides(blockerOccupied, x, y, labelW, labelH, collisionCellPx)
      ) {
        continue;
      }
      const candidate = {
        id,
        text: formatted.text,
        lines: formatted.lines,
        x,
        y,
        widthPx: labelW,
        heightPx: labelH,
        worldRadius: entry.worldRadius,
        score: entry.score,
        selected: entry.selected === true,
        pinned: entry.pinned === true || pinnedNodes.has(id),
        hovered: entry.hovered === true,
        role: 'base',
      };
      const forceVisible = ((candidate.selected || candidate.pinned) && !selectedOnlySpaceAware)
        || candidate.hovered;
      const expandsCoverage = forceVisible || (
        coverage.length < visibleTarget
        && !this._collides(occupied, x, y, labelW, labelH, collisionCellPx)
      );
      if (expandsCoverage && coverage.length < candidateLimit) {
        coverage.push(candidate);
        this._occupy(occupied, x, y, labelW, labelH, collisionCellPx);
      } else if (overflow.length < candidateLimit) {
        overflow.push(candidate);
      }
      if (coverage.length >= visibleTarget && coverage.length + overflow.length >= candidateLimit) break;
    }
    return coverage.concat(overflow).slice(0, candidateLimit);
  }

  _recordVisibleEntries(entries, now) {
    if (!Array.isArray(entries) || !entries.length) {
      this._pruneRecentLabelEntries(now);
      return;
    }
    for (const entry of entries) {
      const id = Number(entry?.id);
      if (!Number.isInteger(id) || id < 0) continue;
      this._recentLabelEntries.set(id, {
        lastVisibleAt: now,
        score: Number.isFinite(entry.score) ? entry.score : 0,
      });
    }
    this._pruneRecentLabelEntries(now);
  }

  _pruneRecentLabelEntries(now) {
    const maxAge = Math.max(
      Number(this._config.stabilityExitGraceMs) || 0,
      Number(this._config.stabilityFadeMs) || 0,
      Number(this._config.stabilityInteractionHoldMs) || 0,
      250,
    ) + 1000;
    for (const [id, meta] of this._recentLabelEntries) {
      if (!meta || now - meta.lastVisibleAt > maxAge) this._recentLabelEntries.delete(id);
    }
    const maxEntries = Math.max(256, Math.floor(Number(this._config.maxVisible) || 0) * 4);
    if (this._recentLabelEntries.size <= maxEntries) return;
    const ordered = Array.from(this._recentLabelEntries.entries())
      .sort((a, b) => (b[1]?.lastVisibleAt ?? 0) - (a[1]?.lastVisibleAt ?? 0));
    this._recentLabelEntries.clear();
    for (let i = 0; i < Math.min(maxEntries, ordered.length); i += 1) {
      this._recentLabelEntries.set(ordered[i][0], ordered[i][1]);
    }
  }

  _resolveTransitionPoolLimit() {
    const maxVisible = Math.max(0, Math.floor(Number(this._config.maxVisible) || 0));
    if (maxVisible <= 0) return 0;
    if (this._config.stabilityEnabled !== true || this._usesHoveredNodeSelectionMode()) return maxVisible;
    const factor = Math.max(1, Number(this._config.stabilityTransitionPoolFactor) || 1);
    return Math.max(maxVisible, Math.min(5000, Math.ceil(maxVisible * factor)));
  }

  _selectDisplayEntriesForFullUpdate(candidateEntries, blockerEntries = [], now = this._now(), options = {}) {
    const maxVisible = Math.max(0, Math.floor(Number(this._config.maxVisible) || 0));
    const collisionCellPx = Math.max(4, this._config.collisionCellPx);
    const uniforms = this.helios?.renderer?.camera?.getUniforms?.() ?? null;
    const width = Math.max(1, Math.floor(uniforms?.viewport?.width ?? this.helios?.size?.width ?? 1));
    const height = Math.max(1, Math.floor(uniforms?.viewport?.height ?? this.helios?.size?.height ?? 1));
    if (this._config.stabilityEnabled !== true || !this._stabilityEngine) {
      const ordered = this._composeMotionCandidateOrder(candidateEntries, now);
      return this._placeMotionCandidateEntries(ordered, blockerEntries, width, height, collisionCellPx, maxVisible);
    }
    this._stabilityEngine.seedVisible(this._visibleEntries, now);
    return this._stabilityEngine.reconcile({
      candidateEntries,
      blockerEntries,
      now,
      config: this._config,
      width,
      height,
      collisionCellPx,
      maxVisible,
      reason: this._lastReason,
      phase: 'full',
      immediateExit: options.immediateExit === true,
      placeEntries: (entries, blockers) => this._placeMotionCandidateEntries(
        entries,
        blockers,
        width,
        height,
        collisionCellPx,
        maxVisible,
      ),
    });
  }

  _selectDisplayEntriesFromPool(candidateEntries, blockerEntries = [], now = this._now(), options = {}) {
    if (!Array.isArray(candidateEntries) || !candidateEntries.length) return [];
    const maxVisible = Math.max(0, Math.floor(Number(this._config.maxVisible) || 0));
    if (maxVisible <= 0) return [];
    const collisionCellPx = Math.max(4, this._config.collisionCellPx);
    const uniforms = this.helios?.renderer?.camera?.getUniforms?.() ?? null;
    const width = Math.max(1, Math.floor(uniforms?.viewport?.width ?? this.helios?.size?.width ?? 1));
    const height = Math.max(1, Math.floor(uniforms?.viewport?.height ?? this.helios?.size?.height ?? 1));
    const ordered = this._composeMotionCandidateOrder(candidateEntries, now, options);
    return this._placeMotionCandidateEntries(ordered, blockerEntries, width, height, collisionCellPx, maxVisible);
  }

  _shouldBlendMotionVisibleSet(stableEntries) {
    if (this._lastReason !== 'motion-pool-refresh' && this._lastReason !== 'transition-pool-refill') return false;
    if (this._config.stabilityEnabled !== true || this._config.stabilityDuringInteraction !== true) return false;
    if (!Array.isArray(stableEntries) || !stableEntries.length) return false;
    if (!this._lastVisibleSet?.size) return false;
    return this._resolveMotionReplacementRatio() > 0;
  }

  _resolveMotionReplacementRatio() {
    return Math.max(0, Math.min(1, Number(this._config.stabilityMotionReplacementRatio) || 0));
  }

  _usesFreshMotionCandidatePool() {
    return (this._lastReason === 'motion-pool-refresh' || this._lastReason === 'transition-pool-refill')
      && this._config.stabilityEnabled === true
      && this._config.stabilityDuringInteraction === true
      && this._resolveMotionReplacementRatio() > 0;
  }

  _blendMotionVisibleEntries(stableEntries, freshEntries, blockerEntries = []) {
    if (!Array.isArray(freshEntries) || !freshEntries.length) return stableEntries;
    const maxVisible = Math.max(0, Math.floor(Number(this._config.maxVisible) || 0));
    if (maxVisible <= 0) return [];
    const previousIds = this._lastVisibleSet instanceof Set ? this._lastVisibleSet : new Set();
    const freshNew = freshEntries.filter((entry) => {
      const id = Number(entry?.id);
      return Number.isInteger(id) && !previousIds.has(id);
    });
    if (!freshNew.length) return stableEntries;

    const ratio = this._resolveMotionReplacementRatio();
    const baseReplacementBudget = Math.max(1, Math.ceil(maxVisible * ratio));
    const vacancyBudget = Math.max(0, maxVisible - previousIds.size);
    const replacementBudget = Math.min(
      freshNew.length,
      vacancyBudget + Math.min(baseReplacementBudget, previousIds.size),
    );
    const pinnedNodes = new Set(this._config.pinnedNodes);
    const isForced = (entry) => {
      const id = Number(entry?.id);
      return entry?.selected === true
        || entry?.pinned === true
        || entry?.hovered === true
        || (Number.isInteger(id) && pinnedNodes.has(id));
    };
    const order = [];
    const seen = new Set();
    const add = (entry) => {
      const id = Number(entry?.id);
      if (!Number.isInteger(id) || id < 0 || seen.has(id)) return false;
      order.push(entry);
      seen.add(id);
      return true;
    };

    for (const entry of stableEntries) if (isForced(entry)) add(entry);
    for (const entry of freshEntries) if (isForced(entry)) add(entry);
    let admittedFresh = 0;
    for (const entry of freshNew) {
      if (admittedFresh >= replacementBudget) break;
      if (isForced(entry)) continue;
      if (add(entry)) admittedFresh += 1;
    }
    const preservedBudget = Math.max(0, maxVisible - seen.size);
    let preserved = 0;
    for (const entry of stableEntries) {
      if (preserved >= preservedBudget) break;
      const id = Number(entry?.id);
      if (!previousIds.has(id) || isForced(entry)) continue;
      if (add(entry)) preserved += 1;
    }
    for (const entry of freshEntries) {
      const id = Number(entry?.id);
      if (previousIds.has(id)) add(entry);
    }
    for (const entry of stableEntries) add(entry);

    const collisionCellPx = Math.max(4, this._config.collisionCellPx);
    const uniforms = this.helios?.renderer?.camera?.getUniforms?.() ?? null;
    const width = Math.max(1, Math.floor(uniforms?.viewport?.width ?? this.helios?.size?.width ?? 1));
    const height = Math.max(1, Math.floor(uniforms?.viewport?.height ?? this.helios?.size?.height ?? 1));
    return this._placeMotionCandidateEntries(order, blockerEntries, width, height, collisionCellPx, maxVisible);
  }

  _selectDisplayEntriesForReproject(candidateEntries, blockerEntries, width, height, collisionCellPx, maxVisible, now) {
    if ((!Array.isArray(candidateEntries) || !candidateEntries.length || maxVisible <= 0) && this._config.stabilityEnabled !== true) {
      return [];
    }
    if (this._config.stabilityEnabled !== true || this._config.stabilityDuringInteraction !== true) {
      const ordered = this._composeMotionCandidateOrder(candidateEntries, now);
      return this._placeMotionCandidateEntries(ordered, blockerEntries, width, height, collisionCellPx, maxVisible);
    }
    this._stabilityEngine.seedVisible(this._visibleEntries, now);
    const cameraMotionActive = this._isLabelCameraMotionActive(now);
    const preserveSoftLayoutMembership = this._config.stabilityPreserveLayoutMembership !== false
      && this._isSoftLabelReselectReason(this._lastReason);
    const stickyRetainedIds = (this._isLabelCameraInteractionActive(now) || preserveSoftLayoutMembership)
      ? new Set(this._visibleEntries.map((entry) => Number(entry?.id)).filter((id) => Number.isInteger(id) && id >= 0))
      : null;
    return this._stabilityEngine.reconcile({
      candidateEntries,
      blockerEntries,
      now,
      config: this._config,
      width,
      height,
      collisionCellPx,
      maxVisible,
      reason: cameraMotionActive ? 'camera-motion' : this._lastReason,
      phase: 'reproject',
      placeEntries: (entries, blockers) => {
        const forceIds = stickyRetainedIds ? new Set(stickyRetainedIds) : null;
        for (const id of entries?.replacementIds ?? []) forceIds?.delete(id);
        for (const id of entries?.replacementChallengerIds ?? []) forceIds?.add(id);
        return this._placeMotionCandidateEntries(
          entries,
          blockers,
          width,
          height,
          collisionCellPx,
          maxVisible,
          { forceIds },
        );
      },
    });
  }

  _composeReprojectCandidateOrder(entries, now) {
    if (!Array.isArray(entries) || entries.length <= 1) return entries ?? [];
    const previousOrder = new Map();
    for (let i = 0; i < this._visibleEntries.length; i += 1) {
      const id = Number(this._visibleEntries[i]?.id);
      if (Number.isInteger(id) && id >= 0 && !previousOrder.has(id)) previousOrder.set(id, i);
    }
    if (!previousOrder.size) return this._composeMotionCandidateOrder(entries, now);

    const pinnedNodes = new Set(this._config.pinnedNodes);
    const isForceVisible = (entry) => {
      const id = Number(entry?.id);
      return entry?.selected === true
        || entry?.pinned === true
        || entry?.hovered === true
        || (Number.isInteger(id) && pinnedNodes.has(id));
    };
    return [...entries].sort((a, b) => {
      const forceA = isForceVisible(a);
      const forceB = isForceVisible(b);
      if (forceA !== forceB) return forceA ? -1 : 1;
      const idA = Number(a?.id);
      const idB = Number(b?.id);
      const prevA = previousOrder.has(idA);
      const prevB = previousOrder.has(idB);
      if (prevA !== prevB) return prevA ? -1 : 1;
      if (prevA && prevB) return previousOrder.get(idA) - previousOrder.get(idB);
      return ((Number(b?.score) || 0) - (Number(a?.score) || 0))
        || ((Number(a?.id) || 0) - (Number(b?.id) || 0));
    });
  }

  _composeMotionCandidateOrder(entries, now, options = {}) {
    if (!Array.isArray(entries) || entries.length <= 1) return entries ?? [];
    const useRetainedPriority = options.ignoreRetainedPriority !== true
      && this._config.stabilityEnabled === true
      && this._config.stabilityRetainedPriority === true;
    const hysteresis = useRetainedPriority
      ? this._resolveRetainedHysteresis(now)
      : 1;
    const stableScore = (entry) => {
      const id = Number(entry?.id);
      const score = Number.isFinite(entry?.score) ? entry.score : 0;
      const retained = useRetainedPriority && this._lastVisibleSet.has(id);
      return retained ? score * hysteresis : score;
    };
    return [...entries].sort((a, b) => {
      const forceA = a?.selected === true || a?.pinned === true || a?.hovered === true;
      const forceB = b?.selected === true || b?.pinned === true || b?.hovered === true;
      if (forceA !== forceB) return forceA ? -1 : 1;
      const scoreA = stableScore(a);
      const scoreB = stableScore(b);
      return (scoreB - scoreA)
        || ((Number(b?.score) || 0) - (Number(a?.score) || 0))
        || ((Number(a?.id) || 0) - (Number(b?.id) || 0));
    });
  }

  _placeMotionCandidateEntries(entries, blockerEntries, width, height, collisionCellPx, maxVisible, options = {}) {
    if (!Array.isArray(entries) || !entries.length || maxVisible <= 0) return [];
    const nextVisible = [];
    const occupied = this._scratchCollision;
    const blockerOccupied = this._scratchBlockerCollision;
    const normalizedBlockers = this._normalizeCollisionBlockers(blockerEntries);
    occupied.clear();
    blockerOccupied.clear();
    this._seedCollisionBlockers(occupied, blockerOccupied, normalizedBlockers, collisionCellPx);
    const pinnedNodes = new Set(this._config.pinnedNodes);
    const forceIds = options.forceIds instanceof Set ? options.forceIds : null;
    const selectedOnlySpaceAware = this._usesSelectedOnlySelectionMode() && this._config.selectedOnlySpaceAware === true;
    for (const entry of entries) {
      if (nextVisible.length >= maxVisible) break;
      const id = Number(entry?.id);
      if (!Number.isInteger(id) || id < 0) continue;
      const x = Number(entry?.x);
      const y = Number(entry?.y);
      const labelW = this._entryWidthPx(entry);
      const labelH = this._entryHeightPx(entry);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      if (x + labelW * 0.5 < 0 || x - labelW * 0.5 > width || y + labelH * 0.5 < 0 || y - labelH * 0.5 > height) {
        continue;
      }
      if (
        normalizedBlockers.length
        && this._collides(blockerOccupied, x, y, labelW, labelH, collisionCellPx)
      ) {
        continue;
      }
      const forceVisible = forceIds?.has(id) === true
        || ((entry.selected === true || entry.pinned === true || pinnedNodes.has(id)) && !selectedOnlySpaceAware)
        || entry.hovered === true;
      if (!forceVisible && this._collides(occupied, x, y, labelW, labelH, collisionCellPx)) continue;
      this._occupy(occupied, x, y, labelW, labelH, collisionCellPx);
      nextVisible.push({
        ...entry,
        id,
        x,
        y,
        widthPx: labelW,
        heightPx: labelH,
        role: 'base',
      });
    }
    return nextVisible;
  }

  _maybeRequestTransitionPoolRefill(now, visibleCount) {
    if (this._config.stabilityEnabled !== true || this._config.stabilityDuringInteraction !== true) return;
    if (this._config.stabilityPreserveLayoutMembership !== false) return;
    if (!this._usesBaseLabels() || this._usesHoveredNodeSelectionMode()) return;
    const maxVisible = Math.max(0, Math.floor(Number(this._config.maxVisible) || 0));
    if (maxVisible <= 0) return;
    if (!this._isSoftLabelReselectReason(this._lastReason)) return;
    if (this._isLabelInteractionActive(now)) return;
    const refillRatio = Math.max(0, Math.min(
      1,
      Number(this._config.stabilityTransitionPoolRefillRatio) || 0,
    ));
    const visibleFloor = Math.max(
      this._stabilityEngine?.minimumVisibleFloor?.(maxVisible) ?? 0,
      Math.ceil(maxVisible * refillRatio),
    );
    if (visibleFloor <= 0 || visibleCount >= visibleFloor) return;
    const configuredIntervalMs = Math.max(0, Number(this._config.stabilityTransitionPoolRefillMs) || 0);
    const minIntervalMs = Math.max(300, configuredIntervalMs);
    if (now - this._lastFullUpdateAt < minIntervalMs) return;
    if (this._needsFullReselect && this._lastReason === 'transition-pool-refill') return;
    this.requestFullReselect('transition-pool-refill');
    this.helios?.scheduler?.requestRender?.();
  }

  _resolveRetainedHysteresis(now = this._now(), reason = this._lastReason) {
    const base = Math.max(1, Number(this._config.stabilityEnterHysteresis) || 1);
    if (
      this._config.stabilityDuringInteraction === true
      && (reason === 'motion-pool-refresh' || reason === 'transition-pool-refill' || this._isLabelInteractionActive(now))
    ) {
      return Math.max(1, Number(this._config.stabilityMotionHysteresis) || 1);
    }
    return base;
  }

  _entryWidthPx(entry) {
    const widthPx = Number(entry?.widthPx);
    if (Number.isFinite(widthPx) && widthPx > 0) return widthPx;
    const lines = Array.isArray(entry?.lines) && entry.lines.length
      ? entry.lines
      : [String(entry?.text ?? '')];
    const maxLength = lines.reduce((max, line) => Math.max(max, String(line ?? '').length), 0);
    return Math.max(1, maxLength * 12 * this._config.fontSizeScale * 0.58);
  }

  _entryHeightPx(entry) {
    const heightPx = Number(entry?.heightPx);
    if (Number.isFinite(heightPx) && heightPx > 0) return heightPx;
    const lines = Array.isArray(entry?.lines) && entry.lines.length ? entry.lines.length : 1;
    return Math.max(1, lines * 12 * this._config.fontSizeScale * 1.1);
  }

  _normalizeCollisionBlockers(entries) {
    if (!Array.isArray(entries) || !entries.length) return [];
    const blockers = [];
    const seen = new Set();
    for (const entry of entries) {
      const id = Number(entry?.id);
      const x = Number(entry?.x);
      const y = Number(entry?.y);
      if (!Number.isInteger(id) || id < 0 || seen.has(id)) continue;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      blockers.push({
        ...entry,
        id,
        x,
        y,
        widthPx: this._entryWidthPx(entry),
        heightPx: this._entryHeightPx(entry),
      });
      seen.add(id);
    }
    return blockers;
  }

  _seedCollisionBlockers(occupied, blockerOccupied, blockerEntries, collisionCellPx) {
    const blockers = this._normalizeCollisionBlockers(blockerEntries);
    for (const blocker of blockers) {
      this._occupy(occupied, blocker.x, blocker.y, blocker.widthPx, blocker.heightPx, collisionCellPx);
      this._occupy(blockerOccupied, blocker.x, blocker.y, blocker.widthPx, blocker.heightPx, collisionCellPx);
    }
    return blockers;
  }

  _filterEntriesAgainstBlockers(entries, blockerEntries, collisionCellPx) {
    if (!Array.isArray(entries) || !entries.length) return [];
    const blockers = this._normalizeCollisionBlockers(blockerEntries);
    if (!blockers.length) return entries;
    const blockerIds = new Set(blockers.map((entry) => entry.id));
    const occupied = this._scratchBlockerCollision;
    occupied.clear();
    for (const blocker of blockers) {
      this._occupy(occupied, blocker.x, blocker.y, blocker.widthPx, blocker.heightPx, collisionCellPx);
    }
    return entries.filter((entry) => {
      const id = Number(entry?.id);
      if (!Number.isInteger(id) || blockerIds.has(id)) return false;
      return !this._collides(
        occupied,
        entry.x,
        entry.y,
        this._entryWidthPx(entry),
        this._entryHeightPx(entry),
        collisionCellPx,
      );
    });
  }

  _collectRankedEntriesUnsafe(network, uniforms, now, nodeIndices, options = {}) {
    const context = this.helios?._buildPositionDelegateContext?.() ?? {};
    const viewProjection = uniforms.viewProjection;
    const width = Math.max(1, Math.floor(uniforms.viewport?.width ?? this.helios?.size?.width ?? 1));
    const height = Math.max(1, Math.floor(uniforms.viewport?.height ?? this.helios?.size?.height ?? 1));
    const cameraMode = uniforms.mode ?? '2d';
    const projectionType = uniforms.projectionType ?? 'perspective';
    const right = uniforms.right ?? [1, 0, 0];
    const zoom = toFinite(this.helios?.renderer?.camera?.zoom, 1);
    const semanticZoomExponent = toFinite(this.helios?.semanticZoomExponent?.(), 0);
    const semanticScale = (cameraMode === '2d' && semanticZoomExponent > 0)
      ? (1 / Math.pow(Math.max(zoom, 1e-3), semanticZoomExponent))
      : 1;

    const nodeSizeBase = toFinite(this.helios?.nodeSizeBase?.(), 0);
    const nodeSizeScale = toFinite(this.helios?.nodeSizeScale?.(), 1);
    const nodeOutlineBase = toFinite(this.helios?.nodeOutlineWidthBase?.(), 0);
    const nodeOutlineScale = toFinite(this.helios?.nodeOutlineWidthScale?.(), 0);
    const selectedMask = toFinite(this.helios?.constructor?.STATES?.SELECTED, 1 << 1) >>> 0;
    const pinnedNodes = new Set(this._config.pinnedNodes);
    const prevVisible = this._lastVisibleSet;
    const selectedOnly = this._usesSelectedOnlySelectionMode();
    const selectedOnlySpaceAware = selectedOnly && this._config.selectedOnlySpaceAware === true;
    const sparseSelectedOnly = selectedOnly && this._hasSparseSelectedNodeSource();
    const blockerEntries = this._normalizeCollisionBlockers(options.blockerEntries);
    const blockerIds = new Set(blockerEntries.map((entry) => entry.id));

    const nodeSizes = this._safe(() => network.getNodeAttributeBuffer(NODE_SIZE_ATTRIBUTE)?.view, null);
    const nodeOutlines = this._safe(() => network.getNodeAttributeBuffer(NODE_OUTLINE_WIDTH_ATTRIBUTE)?.view, null);
    const nodeStates = sparseSelectedOnly ? null : this._safe(() => network.getNodeAttributeBuffer(NODE_STATE_ATTRIBUTE)?.view, null);
    let iterationNodeIndices = nodeIndices;
    let positions = null;
    let sparseSelectedSet = null;
    if (selectedOnly) {
      const sparseSelected = this._collectSparseSelectedNodeIds(network, pinnedNodes);
      const selectedIds = [];
      if (sparseSelected) {
        selectedIds.push(...sparseSelected.ids);
        sparseSelectedSet = sparseSelected.selectedSet;
      } else {
        if (!nodeIndices?.length) return [];
        for (let i = 0; i < nodeIndices.length; i += 1) {
          const id = Number(nodeIndices[i]);
          if (!Number.isInteger(id) || id < 0) continue;
          if (maskHasSelected(nodeStates, id, selectedMask) || pinnedNodes.has(id)) selectedIds.push(id);
        }
      }
      if (!selectedIds.length) return [];
      iterationNodeIndices = selectedIds;
      positions = this._resolvePositionAccessor(context, now, selectedIds, { allowFullSnapshot: false });
    } else {
      positions = this._resolvePositionAccessor(context, now, null, { allowFullSnapshot: true });
    }
    this._lastRankedCandidateCount = Number(iterationNodeIndices?.length ?? 0);
    if (!positions) return [];

    const fontSizePx = 12 * this._config.fontSizeScale;
    const maxVisible = Math.max(0, Math.floor(Number(options.limit ?? this._config.maxVisible) || 0));
    const heapCap = Math.max(maxVisible * 6, maxVisible + 24);
    const heap = [];
    const mustInclude = [];
    const spatialReservoir = this._createSpatialRankReservoir(width, height, maxVisible);
    const sourceAccessors = this._buildLabelSourceAccessors(network, this._config.source);
    const collisionCellPx = Math.max(4, this._config.collisionCellPx);
    const minRadiusPx = Math.max(0, this._config.minScreenRadiusPx);
    const scratchPoint = [0, 0, 0];
    const scratchCenter = {};
    const scratchOffset = {};

    for (let i = 0; i < iterationNodeIndices.length; i += 1) {
      const id = Number(iterationNodeIndices[i]);
      if (!Number.isInteger(id) || id < 0) continue;
      if (blockerIds.has(id)) continue;

      const selected = sparseSelectedSet ? sparseSelectedSet.has(id) : maskHasSelected(nodeStates, id, selectedMask);
      const pinned = pinnedNodes.has(id);
      if (selectedOnly && !selected && !pinned) continue;

      const point = readPositionInto(positions, id, scratchPoint);
      if (!point) continue;
      const x = point[0];
      const y = point[1];
      const z = point[2];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;

      const center = projectPointInto(scratchCenter, viewProjection, width, height, x, y, z);
      if (!center) continue;
      if (projectionType !== 'orthographic' && center.w <= 1e-6) continue;
      if (center.ndcZ < -1.05 || center.ndcZ > 1.05) continue;
      if (center.ndcX < -1.2 || center.ndcX > 1.2 || center.ndcY < -1.2 || center.ndcY > 1.2) continue;

      const rawSize = toFinite(nodeSizes?.[id], DEFAULT_NODE_SIZE);
      const rawOutline = toFinite(nodeOutlines?.[id], DEFAULT_NODE_OUTLINE_WIDTH);
      const outlineWidth = Math.max(0, nodeOutlineBase + nodeOutlineScale * rawOutline);
      const fullSize = Math.max(0, (nodeSizeBase + nodeSizeScale * rawSize) + outlineWidth) * semanticScale;
      const worldRadius = Math.max(0, fullSize * 0.5);

      const offset = projectPointInto(
        scratchOffset,
        viewProjection,
        width,
        height,
        x + right[0] * worldRadius,
        y + right[1] * worldRadius,
        z + right[2] * worldRadius,
      );
      if (!offset) continue;
      const radiusPx = Math.max(0, Math.hypot(offset.screenX - center.screenX, offset.screenY - center.screenY));

      const hovered = false;
      if (selectedOnlySpaceAware) {
        if (radiusPx < minRadiusPx) continue;
      } else if (!selected && !pinned && !hovered && radiusPx < minRadiusPx) {
        continue;
      }

      let score = radiusPx * radiusPx;
      if (selected) score *= this._config.selectedBoost;
      if (hovered) score *= this._config.hoveredBoost;
      if (prevVisible.has(id)) score *= this._config.keepBoost;
      score = Math.round(score * 1000) / 1000;

      const entry = {
        id,
        score,
        x: center.screenX,
        y: center.screenY,
        radiusPx,
        worldRadius,
        text: null,
        selected,
        pinned,
        hovered,
      };
      if (
        ((selected || pinned) && !selectedOnlySpaceAware)
        || (!selectedOnly && hovered)
        || (!selectedOnly && options.includePreviousVisible === true && prevVisible.has(id))
      ) {
        mustInclude.push(entry);
        continue;
      }
      this._recordSpatialRankCandidate(spatialReservoir, entry);
      if (heap.length < heapCap) {
        pushMinHeap(heap, entry);
      } else if (
        score > heap[0].score
        || (score === heap[0].score && id < heap[0].id)
      ) {
        replaceHeapRoot(heap, entry);
      }
    }

    const ordered = this._composeSpatiallySeededCandidateOrder(
      mustInclude,
      spatialReservoir,
      heap,
      now,
      {
        ignoreRetainedPriority: options.ignoreRetainedPriority === true,
      },
    );

    return this._buildSpatiallyDiverseCandidatePool(ordered, {
      sourceAccessors,
      pinnedNodes,
      blockerEntries,
      candidateLimit: maxVisible,
      visibleTarget: this._config.maxVisible,
      width,
      height,
      fontSizePx,
      collisionCellPx,
    });
  }

  _reprojectVisible(uniforms, now) {
    if (!this._candidateEntries.length && !this._visibleEntries.length && !this._usesHoveredNodeOverlay()) return false;
    const network = this._getRenderNetwork();
    if (!network) return false;
    const run = () => this._reprojectVisibleUnsafe(uniforms, now);
    if (typeof network.withBufferAccess === 'function') {
      try {
        return Boolean(network.withBufferAccess(run));
      } catch (error) {
        warnOnce(
          this,
          'reproject-buffer-access',
          'SvgLabelController: label reprojection failed inside buffer access.',
          { error },
        );
        return false;
      }
    }
    return Boolean(run());
  }

  _reprojectVisibleUnsafe(uniforms, now) {
    const context = this.helios?._buildPositionDelegateContext?.() ?? {};
    const network = this._getRenderNetwork();
    const hoverEntries = this._usesHoveredNodeOverlay()
      ? this._collectHoveredNodeEntriesUnsafe(network, uniforms, now, {
        source: this._config.hoveredNodeSource,
      })
      : [];
    const sourceEntries = this._candidateEntries.length ? this._candidateEntries : this._visibleEntries;
    const candidateEntries = sourceEntries
      .filter((entry) => this._isNodeVisibleInRenderNetwork(network, entry.id));
    const visibleIds = candidateEntries.map((entry) => entry.id);
    if (!visibleIds.length) {
      if (!hoverEntries.length) {
        if (this._config.stabilityEnabled === true && (this._visibleEntries.length || this._candidateEntries.length)) {
          const maxVisible = Math.max(0, Math.floor(Number(this._config.maxVisible) || 0));
          this._candidateEntries = [];
          this._visibleEntries = this._selectDisplayEntriesForReproject(
            [],
            [],
            Math.max(1, Math.floor(uniforms.viewport?.width ?? this.helios?.size?.width ?? 1)),
            Math.max(1, Math.floor(uniforms.viewport?.height ?? this.helios?.size?.height ?? 1)),
            Math.max(4, this._config.collisionCellPx),
            maxVisible,
            now,
          );
          this._lastVisibleSet = new Set();
          this._hoverEntries = [];
          this._renderVisible();
          return true;
        }
        this._hideAll();
        return false;
      }
      this._candidateEntries = [];
      this._visibleEntries = this._selectDisplayEntriesForReproject(
        [],
        [],
        Math.max(1, Math.floor(uniforms.viewport?.width ?? this.helios?.size?.width ?? 1)),
        Math.max(1, Math.floor(uniforms.viewport?.height ?? this.helios?.size?.height ?? 1)),
        Math.max(4, this._config.collisionCellPx),
        Math.max(0, Math.floor(Number(this._config.maxVisible) || 0)),
        now,
      );
      this._lastVisibleSet = new Set(this._visibleEntries.map((entry) => entry.id));
      this._hoverEntries = hoverEntries;
      this._renderVisible();
      return true;
    }
    const positions = this._resolvePositionAccessor(context, now, visibleIds, { allowFullSnapshot: false });
    if (!positions) {
      this._hoverEntries = hoverEntries;
      this._renderVisible();
      return false;
    }
    const width = Math.max(1, Math.floor(uniforms.viewport?.width ?? this.helios?.size?.width ?? 1));
    const height = Math.max(1, Math.floor(uniforms.viewport?.height ?? this.helios?.size?.height ?? 1));
    const viewProjection = uniforms.viewProjection;
    const right = uniforms.right ?? [1, 0, 0];
    const projectionType = uniforms.projectionType ?? 'perspective';

    const next = [];
    const nextById = new Map();
    const scratchPoint = [0, 0, 0];
    const scratchCenter = {};
    const scratchOffset = {};
    for (let i = 0; i < candidateEntries.length; i += 1) {
      const entry = candidateEntries[i];
      const id = entry.id;
      const point = readPositionInto(positions, id, scratchPoint);
      if (!point) continue;
      const x = point[0];
      const y = point[1];
      const z = point[2];
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      const center = projectPointInto(scratchCenter, viewProjection, width, height, x, y, z);
      if (!center) continue;
      if (projectionType !== 'orthographic' && center.w <= 1e-6) continue;
      if (center.ndcZ < -1.05 || center.ndcZ > 1.05) continue;
      const offset = projectPointInto(
        scratchOffset,
        viewProjection,
        width,
        height,
        x + right[0] * entry.worldRadius,
        y + right[1] * entry.worldRadius,
        z + right[2] * entry.worldRadius,
      );
      if (!offset) continue;
      const radiusPx = Math.max(0, Math.hypot(offset.screenX - center.screenX, offset.screenY - center.screenY));
      let score = radiusPx * radiusPx;
      if (entry.selected === true) score *= this._config.selectedBoost;
      if (entry.hovered === true) score *= this._config.hoveredBoost;
      const projected = {
        ...entry,
        score: Math.round(score * 1000) / 1000,
        x: center.screenX,
        y: this._computeLabelScreenY(center.screenY, radiusPx),
      };
      next.push(projected);
      nextById.set(id, projected);
    }
    const collisionCellPx = Math.max(4, this._config.collisionCellPx);
    const maxVisible = Math.max(0, Math.floor(Number(this._config.maxVisible) || 0));
    this._candidateEntries = candidateEntries.map((entry) => nextById.get(entry.id) ?? entry);
    const placementEntries = next;
    this._visibleEntries = this._selectDisplayEntriesForReproject(
      placementEntries,
      [],
      width,
      height,
      collisionCellPx,
      maxVisible,
      now,
    );
    this._lastVisibleSet = new Set(this._visibleEntries.map((entry) => entry.id));
    this._hoverEntries = hoverEntries;
    this._recordVisibleEntries(this._visibleEntries, now);
    this._renderVisible();
    this._maybeRequestTransitionPoolRefill(now, this._visibleEntries.length);
    return true;
  }

  _resolvePositionView(context, now) {
    const source = this.helios?.positions?.() ?? { source: 'network', delegate: null };
    const network = this._getRenderNetwork();
    if (source.source !== 'delegate') {
      const view = this._safe(() => network?.getNodeAttributeBuffer?.(NODE_POSITION_ATTRIBUTE)?.view, null);
      return { source: 'network', view };
    }
    const delegate = source.delegate ?? null;
    if (!delegate) return { source: 'delegate', view: null };
    let view = null;
    if (typeof delegate.getNodePositionView === 'function') {
      view = this._safe(() => delegate.getNodePositionView(context), null);
    } else if (typeof delegate.getPositionView === 'function') {
      view = this._safe(() => delegate.getPositionView(context), null);
    }
    if (view && Number.isFinite(view.length) && view.length > 0) {
      return { source: 'delegate-view', view };
    }
    this._scheduleDelegateSnapshot(delegate, now);
    if (this._delegateSnapshot && Number.isFinite(this._delegateSnapshot.length) && this._delegateSnapshot.length > 0) {
      return { source: 'delegate-snapshot', view: this._delegateSnapshot };
    }
    return { source: 'delegate', view: null };
  }

  _positionIdSignature(nodeIds) {
    if (!nodeIds?.length) return '';
    return Array.from(nodeIds, (id) => Math.max(0, Math.floor(Number(id) || 0))).join(',');
  }

  _resolvePositionAccessor(context, now, nodeIds = null, options = {}) {
    const source = this.helios?.positions?.() ?? { source: 'network', delegate: null };
    const network = this._getRenderNetwork();
    if (source.source !== 'delegate') {
      const view = this._safe(() => network?.getNodeAttributeBuffer?.(NODE_POSITION_ATTRIBUTE)?.view, null);
      if (!view) return null;
      return {
        source: 'network',
        getInto: (id, out) => {
          const offset = id * 3;
          if (offset + 2 >= view.length) return null;
          out[0] = view[offset];
          out[1] = view[offset + 1];
          out[2] = view[offset + 2];
          return out;
        },
        get(id) {
          return this.getInto(id, [0, 0, 0]);
        },
      };
    }

    const delegate = source.delegate ?? null;
    if (!delegate) return null;
    let view = null;
    if (typeof delegate.getNodePositionView === 'function') {
      view = this._safe(() => delegate.getNodePositionView(context), null);
    } else if (typeof delegate.getPositionView === 'function') {
      view = this._safe(() => delegate.getPositionView(context), null);
    }
    if (view && Number.isFinite(view.length) && view.length > 0) {
      return {
        source: 'delegate-view',
        getInto: (id, out) => {
          const offset = id * 3;
          if (offset + 2 >= view.length) return null;
          out[0] = view[offset];
          out[1] = view[offset + 1];
          out[2] = view[offset + 2];
          return out;
        },
        get(id) {
          return this.getInto(id, [0, 0, 0]);
        },
      };
    }

    if (nodeIds?.length) {
      const signature = this._positionIdSignature(nodeIds);
      this._scheduleSparsePositionSnapshot(delegate, nodeIds, signature, now);
      const snapshot = this._sparsePositionSnapshots?.get?.(signature) ?? (
        this._sparsePositionSignature === signature ? this._sparsePositionSnapshot : null
      );
      if (snapshot?.positions instanceof Float32Array) {
        const positions = snapshot.positions;
        const offsets = snapshot.offsets;
        return {
          source: 'delegate-sparse',
          getInto: (id, out) => {
            const packedIndex = offsets.get(id);
            if (packedIndex == null) return null;
            const offset = packedIndex * 3;
            if (offset + 2 >= positions.length) return null;
            out[0] = positions[offset];
            out[1] = positions[offset + 1];
            out[2] = positions[offset + 2];
            return out;
          },
          get(id) {
            return this.getInto(id, [0, 0, 0]);
          },
        };
      }
      return null;
    }

    if (options.allowFullSnapshot !== false) {
      const resolved = this._resolvePositionView(context, now);
      const fullView = resolved?.view ?? null;
      if (!fullView) return null;
      return {
        source: resolved.source,
        getInto: (id, out) => {
          const offset = id * 3;
          if (offset + 2 >= fullView.length) return null;
          out[0] = fullView[offset];
          out[1] = fullView[offset + 1];
          out[2] = fullView[offset + 2];
          return out;
        },
        get(id) {
          return this.getInto(id, [0, 0, 0]);
        },
      };
    }
    return null;
  }

  _scheduleSparsePositionSnapshot(delegate, nodeIds, signature, now) {
    if (!delegate || !nodeIds?.length || !signature) return;
    if (this._sparsePositionPendingSignatures?.has?.(signature)) return;
    const maxFps = Math.max(1, this._config.delegateSnapshotMaxFps);
    const minIntervalMs = 1000 / Math.max(maxFps, 12);
    const cached = this._sparsePositionSnapshots?.get?.(signature) ?? (
      this._sparsePositionSignature === signature ? this._sparsePositionSnapshot : null
    );
    if (cached && now - (cached.at ?? this._sparsePositionAt) < minIntervalMs) return;
    if (!this.helios || typeof this.helios.snapshotNodePositions !== 'function') return;
    const ids = Array.from(nodeIds);
    this._sparsePositionPending = true;
    this._sparsePositionSignature = signature;
    this._sparsePositionPendingSignatures.add(signature);
    Promise.resolve()
      .then(() => this.helios.snapshotNodePositions(ids, {
        delegate,
        preferCached: true,
        allowStaleVersion: true,
        deferReadback: this.helios?._shouldDeferDelegateReadbacks?.() === true,
      }))
      .then((result) => {
        const positions = result?.positions ?? null;
        if (!(positions instanceof Float32Array)) return;
        const offsets = new Map();
        for (let i = 0; i < ids.length; i += 1) {
          if (!offsets.has(ids[i])) offsets.set(ids[i], i);
        }
        const at = this._now();
        const snapshot = { positions, offsets, at };
        this._sparsePositionSnapshot = snapshot;
        this._sparsePositionSnapshots.set(signature, snapshot);
        this._pruneSparsePositionSnapshots();
        this._sparsePositionAt = this._now();
        this.requestFullReselect('delegate-sparse-position');
        this.helios?.scheduler?.requestRender?.();
      })
      .catch((error) => {
        warnOnce(
          this,
          `delegate-sparse-position:${signature}`,
          'SvgLabelController: failed to resolve sparse delegate label positions.',
          { error },
        );
      })
      .finally(() => {
        this._sparsePositionPendingSignatures.delete(signature);
        this._sparsePositionPending = this._sparsePositionPendingSignatures.size > 0;
      });
  }

  _pruneSparsePositionSnapshots() {
    const snapshots = this._sparsePositionSnapshots;
    if (!snapshots || snapshots.size <= 8) return;
    const entries = Array.from(snapshots.entries())
      .sort((a, b) => (b[1]?.at ?? 0) - (a[1]?.at ?? 0));
    snapshots.clear();
    for (let i = 0; i < Math.min(8, entries.length); i += 1) {
      snapshots.set(entries[i][0], entries[i][1]);
    }
  }

  _scheduleDelegateSnapshot(delegate, now) {
    if (this._delegateSnapshotPending) return;
    const maxFps = Math.max(1, this._config.delegateSnapshotMaxFps);
    const minIntervalMs = 1000 / maxFps;
    if (now - this._delegateSnapshotAt < minIntervalMs) return;
    if (!this.helios || typeof this.helios.snapshotDelegatePositions !== 'function') return;
    this._delegateSnapshotPending = true;
    Promise.resolve()
      .then(() => this.helios.snapshotDelegatePositions({ delegate }))
      .then((snapshot) => {
        if (snapshot && Number.isFinite(snapshot.length) && snapshot.length > 0) {
          this._delegateSnapshot = snapshot;
          this._delegateSnapshotAt = this._now();
          this.requestFullReselect('delegate-snapshot');
          this.helios?.scheduler?.requestRender?.();
        }
      })
      .catch((error) => {
        warnOnce(
          this,
          'delegate-position-snapshot',
          'SvgLabelController: failed to snapshot delegate label positions.',
          { error },
        );
      })
      .finally(() => {
        this._delegateSnapshotPending = false;
      });
  }

  _resolveCandidateSourceNames(network, configuredSource = this._config.source) {
    const configured = typeof configuredSource === 'string' ? configuredSource.trim() : configuredSource;
    if (typeof configured === 'string' && configured && configured.toLowerCase() !== 'auto') {
      return [configured, '$id'];
    }
    const topology = this._safe(() => network.getTopologyVersions?.(), null) ?? {};
    const key = `${toFinite(topology.node, 0)}|${toFinite(topology.edge, 0)}`;
    if (this._fallbackNameCache.key === key) {
      return this._fallbackNameCache.values;
    }
    const names = this._safe(() => network.getNodeAttributeNames?.(), []) ?? [];
    const available = new Set(Array.isArray(names) ? names : []);
    const lowered = new Map();
    for (const name of available) {
      lowered.set(String(name).toLowerCase(), name);
    }
    const resolved = [];
    const fallback = this._config.fallbackSources?.length ? this._config.fallbackSources : DEFAULT_CONFIG.fallbackSources;
    for (let i = 0; i < fallback.length; i += 1) {
      const entry = fallback[i];
      if (entry === '$id') {
        resolved.push('$id');
        continue;
      }
      if (available.has(entry)) {
        resolved.push(entry);
        continue;
      }
      const lower = lowered.get(String(entry).toLowerCase());
      if (lower) resolved.push(lower);
    }
    if (!resolved.includes('$id')) resolved.push('$id');
    this._fallbackNameCache = { key, values: resolved };
    return resolved;
  }

  _buildLabelSourceAccessors(network, configured = this._config.source) {
    if (typeof configured === 'function') {
      return [{ key: '$fn', type: 'function', get: configured }];
    }
    const names = this._resolveCandidateSourceNames(network, configured);
    const accessors = [];
    for (let i = 0; i < names.length; i += 1) {
      const name = names[i];
      if (name === '$id') {
        accessors.push({ key: '$id', type: 'id', get: (id) => String(id) });
        continue;
      }
      const info = this._safe(() => network.getNodeAttributeInfo?.(name), null);
      if (!info) continue;
      if (info.type === AttributeType.String) {
        accessors.push({
          key: name,
          type: 'string',
          get: (id) => {
            const value = this._safe(() => network.getNodeStringAttribute?.(name, id), null);
            return value == null || value === '' ? null : String(value);
          },
        });
        continue;
      }
      if (!INTEGER_LIKE_TYPES.has(info.type)) continue;
      const buffer = this._safe(() => network.getNodeAttributeBuffer?.(name), null);
      const view = buffer?.view ?? null;
      if (!view) continue;
      let categoryMap = null;
      if (info.type === AttributeType.Category) {
        const dict = this._safe(() => network.getNodeAttributeCategoryDictionary?.(name), null);
        if (dict?.entries?.length) {
          categoryMap = new Map(dict.entries.map((entry) => [Number(entry.id), String(entry.label)]));
        }
      }
      accessors.push({
        key: name,
        type: 'integer',
        get: (id) => {
          const raw = view[id];
          if (raw == null) return null;
          if (typeof raw === 'bigint') {
            if (raw === 0n) return null;
            return String(raw);
          }
          if (!Number.isFinite(raw)) return null;
          if (categoryMap) {
            const mapped = categoryMap.get(Number(raw));
            if (mapped != null) return mapped;
          }
          return String(Math.trunc(raw));
        },
      });
    }
    if (!accessors.length) {
      accessors.push({ key: '$id', type: 'id', get: (id) => String(id) });
    }
    return accessors;
  }

  _resolveLabelText(accessors, id) {
    const network = this._getRenderNetwork();
    for (let i = 0; i < accessors.length; i += 1) {
      const accessor = accessors[i];
      let value = null;
      try {
        value = accessor.get(id, network);
      } catch {
        value = null;
      }
      if (value == null) continue;
      const text = String(value).trim();
      if (!text) continue;
      return text;
    }
    return null;
  }

  _computeLabelScreenY(centerY, radiusPx) {
    const center = Number(centerY);
    const radius = Number(radiusPx);
    const factor = Number(this._config.offsetRadiusFactor);
    const offsetPx = Number(this._config.offsetPx);
    const safeCenter = Number.isFinite(center) ? center : 0;
    const safeRadius = Number.isFinite(radius) ? radius : 0;
    const safeFactor = Number.isFinite(factor) ? factor : 1;
    const safeOffsetPx = Number.isFinite(offsetPx) ? offsetPx : 0;
    // +factor moves label above node, -factor moves below, 0 stays centered.
    return safeCenter - (safeRadius * safeFactor) - safeOffsetPx;
  }

  _formatLabelText(value, fontSizePx) {
    const text = String(value ?? '').trim();
    if (!text) return null;
    const maxChars = clampInt(this._config.maxChars, 0, 512);
    const maxRows = clampInt(this._config.maxRows, 1, 8);
    const lines = this._wrapLabelLines(text, { maxChars, maxRows });
    if (!lines.length) return null;
    const maxLineChars = lines.reduce((acc, line) => Math.max(acc, String(line ?? '').length), 0);
    const lineHeightPx = Math.max(8, Number(fontSizePx) * 1.25);
    return {
      text: lines.join('\n'),
      lines,
      widthPx: estimateTextWidthPx('W'.repeat(maxLineChars || 1), Number(fontSizePx)),
      heightPx: Math.max(8, lineHeightPx * lines.length),
    };
  }

  _wrapLabelLines(text, options = {}) {
    const raw = String(text ?? '').trim();
    if (!raw) return [];
    const maxChars = clampInt(options.maxChars, 0, 512);
    const maxRows = clampInt(options.maxRows, 1, 8);
    if (maxRows <= 1) {
      return [this._truncateLabelLine(raw, maxChars)];
    }
    if (maxChars <= 0) {
      return [raw];
    }

    const tokens = raw.split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];

    const lines = [];
    let index = 0;
    let current = '';
    let overflowed = false;

    const pushCurrent = () => {
      if (!current) return;
      lines.push(current);
      current = '';
    };

    while (index < tokens.length && lines.length < maxRows) {
      let token = tokens[index];
      if (!token) {
        index += 1;
        continue;
      }

      if (!current) {
        if (token.length <= maxChars) {
          current = token;
          index += 1;
          continue;
        }
        if (lines.length >= maxRows - 1) {
          lines.push(this._appendEllipsis(token.slice(0, maxChars), maxChars));
          overflowed = true;
          current = '';
          index = tokens.length;
          break;
        }
        lines.push(token.slice(0, maxChars));
        token = token.slice(maxChars);
        tokens[index] = token;
        continue;
      }

      const next = `${current} ${token}`;
      if (next.length <= maxChars) {
        current = next;
        index += 1;
      } else {
        pushCurrent();
      }
    }

    if (current && lines.length < maxRows) {
      pushCurrent();
    }

    if (index < tokens.length) {
      overflowed = true;
    }

    if (overflowed && lines.length) {
      lines[lines.length - 1] = this._appendEllipsis(lines[lines.length - 1], maxChars);
    }
    return lines.slice(0, maxRows);
  }

  _truncateLabelLine(text, maxChars) {
    const raw = String(text ?? '');
    if (maxChars <= 0 || raw.length <= maxChars) return raw;
    return this._appendEllipsis(raw.slice(0, maxChars), maxChars);
  }

  _appendEllipsis(text, maxChars) {
    const raw = String(text ?? '');
    if (!raw) return '...';
    if (!Number.isFinite(maxChars) || maxChars <= 0) return `${raw}...`;
    if (maxChars <= 3) return '.'.repeat(maxChars);
    if (raw.length >= maxChars) return `${raw.slice(0, maxChars - 3)}...`;
    return `${raw}...`;
  }

  _collides(occupied, x, y, width, height, cellSize) {
    const pad = this._config.collisionPaddingPx;
    const rectMinX = x - width * 0.5 - pad;
    const rectMaxX = x + width * 0.5 + pad;
    const rectMinY = y - height * 0.5 - pad;
    const rectMaxY = y + height * 0.5 + pad;
    const minCellX = Math.floor(rectMinX / cellSize);
    const maxCellX = Math.floor(rectMaxX / cellSize);
    const minCellY = Math.floor(rectMinY / cellSize);
    const maxCellY = Math.floor(rectMaxY / cellSize);
    for (let cy = minCellY; cy <= maxCellY; cy += 1) {
      for (let cx = minCellX; cx <= maxCellX; cx += 1) {
        const cell = occupied.get(`${cx},${cy}`);
        if (!cell) continue;
        for (const other of cell) {
          if (
            rectMinX <= other.maxX
            && rectMaxX >= other.minX
            && rectMinY <= other.maxY
            && rectMaxY >= other.minY
          ) {
            return true;
          }
        }
      }
    }
    return false;
  }

  _occupy(occupied, x, y, width, height, cellSize) {
    const pad = this._config.collisionPaddingPx;
    const rect = {
      minX: x - width * 0.5 - pad,
      maxX: x + width * 0.5 + pad,
      minY: y - height * 0.5 - pad,
      maxY: y + height * 0.5 + pad,
    };
    const minCellX = Math.floor(rect.minX / cellSize);
    const maxCellX = Math.floor(rect.maxX / cellSize);
    const minCellY = Math.floor(rect.minY / cellSize);
    const maxCellY = Math.floor(rect.maxY / cellSize);
    for (let cy = minCellY; cy <= maxCellY; cy += 1) {
      for (let cx = minCellX; cx <= maxCellX; cx += 1) {
        const key = `${cx},${cy}`;
        const cell = occupied.get(key);
        if (cell) cell.push(rect);
        else occupied.set(key, [rect]);
      }
    }
  }

  _composeRenderEntries() {
    const entries = [];
    for (const entry of this._visibleEntries) {
      entries.push({
        key: `base:${entry.id}`,
        role: 'base',
        entry,
      });
    }
    for (const entry of this._hoverEntries) {
      entries.push({
        key: `hover:${entry.id}`,
        role: 'hover',
        entry,
      });
    }
    return entries;
  }

  _renderVisible(options = {}) {
    if (!this.group) return;
    this._applyGroupStyles(this.group);
    const entries = this._composeRenderEntries();
    const nextKeys = new Set();
    const fadeMs = options.immediate === true ? 0 : this._labelFadeDurationMs();
    for (let i = 0; i < entries.length; i += 1) {
      const { key, role, entry } = entries[i];
      const id = Number(entry.id);
      if (!Number.isInteger(id) || id < 0) continue;
      nextKeys.add(key);
      let node = this._labelNodeById.get(key);
      const isNew = !node;
      if (!node) {
        node = this._acquireTextNode();
        this._labelNodeById.set(key, node);
        if (fadeMs > 0) node.style.opacity = '0';
      }
      this._clearFadeTimer(node);
      node.style.transition = fadeMs > 0 ? `opacity ${fadeMs}ms ease` : '';
      node.style.display = '';
      node.style.opacity = isNew && fadeMs > 0 ? '0' : '1';
      node.dataset.nodeId = String(entry.id);
      node.dataset.labelRole = role;
      node.setAttribute('class', role === 'hover' ? 'helios-label helios-label--hover' : 'helios-label');
      node.setAttribute('x', `${entry.x}`);
      node.setAttribute('y', `${entry.y}`);
      this._syncTextContent(node, entry);
      this.group.appendChild(node);
      if (isNew && fadeMs > 0) {
        const reveal = () => {
          if (this._labelNodeById.get(key) === node) node.style.opacity = '1';
        };
        this._scheduleFrame(reveal);
      }
    }
    for (const [key, node] of Array.from(this._labelNodeById.entries())) {
      if (nextKeys.has(key)) continue;
      this._labelNodeById.delete(key);
      this._releaseTextNode(node, fadeMs);
    }
  }

  _labelFadeDurationMs() {
    if (this._config.stabilityEnabled !== true) return 0;
    return Math.max(0, Number(this._config.stabilityFadeMs) || 0);
  }

  _createTextNode() {
    const text = document.createElementNS(SVG_NS, 'text');
    text.setAttribute('class', 'helios-label');
    text.setAttribute('text-anchor', 'middle');
    text.setAttribute('dominant-baseline', 'middle');
    this.group.appendChild(text);
    this._pool.push(text);
    return text;
  }

  _acquireTextNode() {
    const node = this._freeTextNodes.pop() ?? this._createTextNode();
    this._clearFadeTimer(node);
    return node;
  }

  _releaseTextNode(node, fadeMs) {
    if (!node) return;
    this._clearFadeTimer(node);
    const finish = () => {
      this._fadeTimers.delete(node);
      if (this._labelNodeByIdHasNode(node)) return;
      node.style.display = 'none';
      node.style.opacity = '';
      node.style.transition = '';
      node.dataset.nodeId = '';
      node.dataset.labelRole = '';
      this._storeFreeTextNode(node);
    };
    if (fadeMs > 0) {
      node.style.transition = `opacity ${fadeMs}ms ease`;
      node.style.opacity = '0';
      const timer = this._scheduleTimer(finish, fadeMs);
      this._fadeTimers.set(node, timer);
    } else {
      finish();
    }
  }

  _maxFreeTextNodes() {
    const maxVisible = Math.max(0, Math.floor(Number(this._config.maxVisible) || 0));
    return Math.max(8, Math.min(512, maxVisible * 3 + 8));
  }

  _storeFreeTextNode(node) {
    if (!node) return;
    if (this._freeTextNodes.length < this._maxFreeTextNodes()) {
      this._freeTextNodes.push(node);
      return;
    }
    const index = this._pool.indexOf(node);
    if (index >= 0) this._pool.splice(index, 1);
    node.remove?.();
  }

  _labelNodeByIdHasNode(node) {
    for (const candidate of this._labelNodeById.values()) {
      if (candidate === node) return true;
    }
    return false;
  }

  _clearFadeTimer(node) {
    const timer = this._fadeTimers.get(node);
    if (timer != null) this._clearTimer(timer);
    this._fadeTimers.delete(node);
  }

  _buildSnapshotGroup(entries) {
    const group = document.createElementNS(SVG_NS, 'g');
    group.setAttribute('class', 'helios-label-layer');
    group.setAttribute('pointer-events', 'none');
    if (this._config.illustratorCompatible === true) {
      const outlineLayer = document.createElementNS(SVG_NS, 'g');
      const fillLayer = document.createElementNS(SVG_NS, 'g');
      outlineLayer.setAttribute('class', 'helios-label-layer__outline');
      fillLayer.setAttribute('class', 'helios-label-layer__fill');
      const fillPaint = colorStringToSvgPaint(this._config.fill, '#ffffff');
      const outlinePaint = colorStringToSvgPaint(this._config.outlineColor, '#000000');
      outlineLayer.setAttribute('font-family', this._config.fontFamily);
      outlineLayer.setAttribute('font-size', `${12 * this._config.fontSizeScale}`);
      outlineLayer.setAttribute('fill', outlinePaint.color);
      outlineLayer.setAttribute('stroke', outlinePaint.color);
      outlineLayer.setAttribute('stroke-width', `${this._config.outlineWidth}`);
      outlineLayer.setAttribute('stroke-linejoin', 'round');
      outlineLayer.setAttribute('stroke-linecap', 'round');
      if (outlinePaint.opacity != null) {
        outlineLayer.setAttribute('fill-opacity', `${outlinePaint.opacity}`);
        outlineLayer.setAttribute('stroke-opacity', `${outlinePaint.opacity}`);
      }
      fillLayer.setAttribute('font-family', this._config.fontFamily);
      fillLayer.setAttribute('font-size', `${12 * this._config.fontSizeScale}`);
      fillLayer.setAttribute('fill', fillPaint.color);
      fillLayer.setAttribute('stroke', 'none');
      if (fillPaint.opacity != null) fillLayer.setAttribute('fill-opacity', `${fillPaint.opacity}`);
      group.appendChild(outlineLayer);
      group.appendChild(fillLayer);
      for (const entry of entries) {
        const outlineNode = document.createElementNS(SVG_NS, 'text');
        outlineNode.setAttribute('class', 'helios-label helios-label--outline');
        outlineNode.setAttribute('text-anchor', 'middle');
        outlineNode.setAttribute('dominant-baseline', 'middle');
        outlineNode.dataset.nodeId = String(entry.id);
        outlineNode.setAttribute('x', `${entry.x}`);
        outlineNode.setAttribute('y', `${entry.y}`);
        this._syncTextContent(outlineNode, entry);
        outlineLayer.appendChild(outlineNode);

        const fillNode = document.createElementNS(SVG_NS, 'text');
        fillNode.setAttribute('class', 'helios-label helios-label--fill');
        fillNode.setAttribute('text-anchor', 'middle');
        fillNode.setAttribute('dominant-baseline', 'middle');
        fillNode.dataset.nodeId = String(entry.id);
        fillNode.setAttribute('x', `${entry.x}`);
        fillNode.setAttribute('y', `${entry.y}`);
        this._syncTextContent(fillNode, entry);
        fillLayer.appendChild(fillNode);
      }
      return group;
    }
    this._applyGroupStyles(group);
    for (const entry of entries) {
      const node = document.createElementNS(SVG_NS, 'text');
      node.setAttribute('class', 'helios-label');
      node.setAttribute('text-anchor', 'middle');
      node.setAttribute('dominant-baseline', 'middle');
      node.dataset.nodeId = String(entry.id);
      node.setAttribute('x', `${entry.x}`);
      node.setAttribute('y', `${entry.y}`);
      this._syncTextContent(node, entry);
      group.appendChild(node);
    }
    return group;
  }

  _hideAll() {
    this._visibleEntries.length = 0;
    this._candidateEntries.length = 0;
    this._hoverEntries.length = 0;
    this._lastVisibleSet.clear();
    this._stabilityEngine?.reset?.();
    this._labelNodeById.clear();
    for (const timer of this._fadeTimers.values()) this._clearTimer(timer);
    this._fadeTimers.clear();
    this._freeTextNodes.length = 0;
    const nodes = this._pool.slice();
    this._pool.length = 0;
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      node.style.display = 'none';
      node.style.opacity = '';
      node.style.transition = '';
      node.dataset.nodeId = '';
      node.dataset.labelRole = '';
      node.setAttribute('class', 'helios-label');
      if (this._freeTextNodes.length < this._maxFreeTextNodes()) {
        this._pool.push(node);
        this._freeTextNodes.push(node);
      } else {
        node.remove?.();
      }
    }
  }

  _syncTextContent(node, entry) {
    const lines = Array.isArray(entry?.lines) && entry.lines.length
      ? entry.lines.map((line) => String(line ?? ''))
      : [String(entry?.text ?? '')];
    if (lines.length <= 1) {
      if (node.childElementCount > 0) node.replaceChildren();
      const nextText = lines[0] ?? '';
      if (node.textContent !== nextText) node.textContent = nextText;
      node.dataset.multiline = '0';
      node.dataset.multilineSig = '';
      return;
    }

    const signature = lines.join('\n');
    const x = node.getAttribute('x') ?? '0';
    const lineHeightEm = 1.2;
    const firstDy = -((lines.length - 1) * lineHeightEm) / 2;
    if (
      node.dataset.multiline === '1'
      && node.dataset.multilineSig === signature
      && node.childElementCount === lines.length
    ) {
      let idx = 0;
      for (const child of node.children) {
        child.setAttribute('x', x);
        child.setAttribute('dy', `${idx === 0 ? firstDy : lineHeightEm}em`);
        idx += 1;
      }
      return;
    }

    node.textContent = '';
    for (let i = 0; i < lines.length; i += 1) {
      const tspan = document.createElementNS(SVG_NS, 'tspan');
      tspan.setAttribute('x', x);
      tspan.setAttribute('dy', `${i === 0 ? firstDy : lineHeightEm}em`);
      tspan.textContent = lines[i];
      node.appendChild(tspan);
    }
    node.dataset.multiline = '1';
    node.dataset.multilineSig = signature;
  }

  _applyGroupStyles(group = this.group) {
    if (!group) return;
    const fillPaint = colorStringToSvgPaint(this._config.fill, '#ffffff');
    const outlinePaint = colorStringToSvgPaint(this._config.outlineColor, '#000000');
    group.setAttribute('font-family', this._config.fontFamily);
    group.setAttribute('font-size', `${12 * this._config.fontSizeScale}`);
    group.setAttribute('fill', fillPaint.color);
    group.setAttribute('stroke', outlinePaint.color);
    group.setAttribute('stroke-width', `${this._config.outlineWidth}`);
    group.setAttribute('stroke-linejoin', 'round');
    group.setAttribute('stroke-linecap', 'round');
    if (fillPaint.opacity != null) group.setAttribute('fill-opacity', `${fillPaint.opacity}`);
    else group.removeAttribute('fill-opacity');
    if (outlinePaint.opacity != null) group.setAttribute('stroke-opacity', `${outlinePaint.opacity}`);
    else group.removeAttribute('stroke-opacity');
    if (this._config.illustratorCompatible === true) group.removeAttribute('paint-order');
    else group.setAttribute('paint-order', this._config.outlineWidth > 0 ? 'stroke fill' : 'fill');
  }

  _safe(fn, fallback = null) {
    try {
      const value = fn();
      return value == null ? fallback : value;
    } catch {
      return fallback;
    }
  }
}

export default SvgLabelController;
