import { NodeRenderStyle } from '../resources/NodeRenderStyle.js';
import { validateEdgeDecoration, validateEdgeArrowHead, validateEdgeArrowScale } from './shaders/edgeDecoration.js';
import { validateNodeShape } from './shaders/nodeContour.js';
import { Layer } from './Layer.js';
import {
  AMBIENT_OCCLUSION_QUALITY_DEFAULT,
  normalizeAmbientOcclusionQuality,
} from './AmbientOcclusionQuality.js';
import {
  AMBIENT_OCCLUSION_MODE_DEFAULT,
  normalizeAmbientOcclusionMode,
} from './AmbientOcclusionMode.js';

export { EDGE_WIDTH_SCALE_MULTIPLIER_GLOBAL } from './GraphLayerCommon.js';

export const SHADED_LIGHT_DIRECTION_DEFAULT = Object.freeze([
  0.577350269,
  0.577350269,
  0.577350269,
]);
export const SHADED_LIGHT_COLOR_DEFAULT = Object.freeze([1, 1, 1, 1]);
export const SHADED_AMBIENT_TOP_COLOR_DEFAULT = Object.freeze([1, 1, 1, 1]);
export const SHADED_AMBIENT_BOTTOM_COLOR_DEFAULT = Object.freeze([163 / 255, 163 / 255, 163 / 255, 1]);
export const SHADED_DIFFUSE_STRENGTH_DEFAULT = 0.5;
export const SHADED_AMBIENT_STRENGTH_DEFAULT = 1;
export const SHADED_SPECULAR_COLOR_DEFAULT = Object.freeze([1, 1, 1, 1]);
export const SHADED_SPECULAR_STRENGTH_DEFAULT = 0;
export const SHADED_SHININESS_DEFAULT = 48;
export const AMBIENT_OCCLUSION_STRENGTH_DEFAULT = 1.5;
export const AMBIENT_OCCLUSION_RADIUS_DEFAULT = 50;
export const AMBIENT_OCCLUSION_BIAS_DEFAULT = 0.02;
export const AMBIENT_OCCLUSION_INTENSITY_SCALE_DEFAULT = 1.25;
export const AMBIENT_OCCLUSION_INTENSITY_SHIFT_DEFAULT = 0.05;
export { AMBIENT_OCCLUSION_QUALITY_DEFAULT } from './AmbientOcclusionQuality.js';
export { AMBIENT_OCCLUSION_MODE_DEFAULT } from './AmbientOcclusionMode.js';

function clampUnit01(value, fallback = 0) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  if (numeric <= 0) return 0;
  if (numeric >= 1) return 1;
  return numeric;
}

function normalizeShadedColor(value, fallback) {
  const source = Array.isArray(value) || ArrayBuffer.isView(value) ? value : fallback;
  return [
    clampUnit01(source?.[0], fallback[0] ?? 0),
    clampUnit01(source?.[1], fallback[1] ?? 0),
    clampUnit01(source?.[2], fallback[2] ?? 0),
    clampUnit01(source?.[3], fallback[3] ?? 1),
  ];
}

function normalizeShadedDirection(value, fallback = SHADED_LIGHT_DIRECTION_DEFAULT) {
  const source = Array.isArray(value) || ArrayBuffer.isView(value) ? value : fallback;
  const x = Number(source?.[0]);
  const y = Number(source?.[1]);
  const z = Number(source?.[2]);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
    return [...fallback];
  }
  const length = Math.hypot(x, y, z);
  if (!(length > 1e-6)) {
    return [...fallback];
  }
  return [x / length, y / length, z / length];
}

function copySmallArray(value) {
  if (!value || !Number.isFinite(value.length)) return null;
  return Object.freeze(Array.from(value, (entry) => Number(entry)));
}

function equalSmallArray(a, b) {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (!Object.is(Number(a[i]), Number(b[i]))) return false;
  }
  return true;
}

function finiteNumber(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

export class GraphLayer extends Layer {
  static NO_HOVER_INDEX = 0xffffffff;
  static FORCE_VISIBILITY_BOOST = 1000.0;
  static MAX_SPARSE_RENDERED_POSITION_IDS = 4096;

  get renderNodeShape() {
    if (this.nodeShapeMapping?.mode === 'buffer') return 'mapped';
    return this.nodeShapeMapping?.value ?? this.nodeShape;
  }

  prepareNodeRenderStyle(network) {
    this.nodeShapeMapping = network?.__heliosVisualConfig?.node?.shape;
    if (this.nodeShapeMapping?.mode === 'buffer') {
      this.nodeRenderStyle ??= new NodeRenderStyle(this.device);
      this.nodeRenderStyle.update(network);
    } else if (this.nodeRenderStyle) {
      this.nodeRenderStyle.destroy();
      this.nodeRenderStyle = null;
    }
  }

  get edgeRouting() { return this._edgeRouting; }

  set edgeRouting(mode) {
    this._edgeRouting = mode;
    if (mode === 'off' && !this.edgeSelfLoops) this.releaseEdgeRouting();
  }

  get edgeSelfLoops() { return this._edgeSelfLoops === true; }

  set edgeSelfLoops(enabled) {
    this._edgeSelfLoops = enabled === true;
    if (!enabled && this.edgeRouting === 'off') this.releaseEdgeRouting();
  }

  get activeLoopMode() {
    if (!this.edgeSelfLoops) return '';
    const snapshot = this._edgeLaneNetwork?.__heliosEdgeLaneSnapshot;
    if (!snapshot?.hasLoops) return '';
    return snapshot.repeatedLoops ? 'ranked' : 'single';
  }

  releaseEdgeRouting() {
    this._unsubscribeRoutedTopology?.();
    this._unsubscribeRoutedTopology = null;
    this._edgeLaneNetwork?.__heliosReleaseEdgeLanes?.(this);
    this._edgeLaneNetwork = null;
    this.edgeLaneBase = 0;
  }

  prepareEdgeRouting(network) {
    this.edgeLaneBase = 0;
    if ((!this.edgeRouting || this.edgeRouting === 'off') && !this.edgeSelfLoops) return;
    const base = network.__heliosBaseNetwork ?? network;
    const parallel = this.edgeRouting !== 'off' && (this.edgeRouting !== 'clockwise' || base.directed);
    if (!parallel && !this.edgeSelfLoops) {
      if (this._edgeLaneNetwork) this.releaseEdgeRouting();
      return;
    }
    if (!base.__heliosPrepareEdgeLanes) throw new Error('Parallel edge routing requires a Helios Network build with edge lanes');
    if (this._edgeLaneNetwork !== base) {
      this.releaseEdgeRouting();
      this._edgeLaneNetwork = base;
      if (this.onRoutedTopologyChange) {
        this._unsubscribeRoutedTopology = base.on?.('topology:changed', this.onRoutedTopologyChange);
      }
    }
    this.edgeLaneBase = base.__heliosPrepareEdgeLanes(this, parallel, this.edgeSelfLoops);
  }

  get activeEdgeRouting() {
    const parallel = this._edgeLaneNetwork?.__heliosEdgeLaneSnapshot?.parallel ?? Boolean(this.edgeLaneBase);
    if (this.edgeRouting === 'clockwise') {
      if (!this._edgeLaneNetwork?.directed) return 'off';
      return parallel ? 'clockwise-lanes' : 'clockwise';
    }
    return parallel ? this.edgeRouting : 'off';
  }

  get edgeDecoration() {
    return this.getMappedEdgeDecoration?.() ?? this.baseEdgeDecoration;
  }

  set edgeDecoration(value) {
    this.baseEdgeDecoration = value;
  }

  isSupportedTransparencyMode(mode) {
    switch (mode) {
      case 'alpha':
      case 'weighted':
      case 'additive':
      case 'screen':
      case 'max':
      case 'additive-normalized':
      case 'additive-tonemapped':
      case 'additive-normalized-bright':
        return true;
      default:
        return false;
    }
  }

  isWeightedTransparencyMode(mode) {
    switch (mode) {
      case 'weighted':
      case 'additive-normalized':
      case 'additive-tonemapped':
      case 'additive-normalized-bright':
        return true;
      default:
        return false;
    }
  }

  normalizeEdgeTransparencyMode(mode) {
    const raw = typeof mode === 'string' ? mode : '';
    const fallback = raw ? 'alpha' : 'weighted';
    const resolved = this.isSupportedTransparencyMode(raw) ? raw : fallback;
    if (this.isWeightedTransparencyMode(resolved) && this.weightedSupported === false) {
      return 'alpha';
    }
    return resolved;
  }

  constructor(options = {}) {
    super('graph-layer');
    const requestedSlots = Number(options.stateSlots);
    const clampedSlots = Number.isFinite(requestedSlots) ? Math.floor(requestedSlots) : 4;
    this.stateSlotCount = Math.min(32, Math.max(0, clampedSlots));
    this.edgeRenderingMode = options.edgeRendering === 'line' ? 'line' : 'quad';
    this.weightedSupported = null;
    this.edgeTransparencyMode = this.normalizeEdgeTransparencyMode(options.transparencyModeEdges);
    this.nodeOpacityBase = 0;
    this.nodeOpacityScale = 1;
    this.nodeSizeBase = 0;
    this.nodeSizeScale = 1;
    this.semanticZoomExponent = Number.isFinite(options.semanticZoomExponent)
      ? options.semanticZoomExponent
      : 0;
    this.nodeOutlineWidthBase = 0;
    this.nodeOutlineWidthScale = 0;
    this.nodeOutlineColor = options.nodeOutlineColor ?? [0, 0, 0, 1];
    this.edgeRouting = options.edgeRouting ?? 'off';
    this.edgeSelfLoops = options.edgeSelfLoops;
    this.edgeDecoration = validateEdgeDecoration(options.edgeDecoration ?? 'solid');
    this.edgeArrowHead = validateEdgeArrowHead(options.edgeArrowHead ?? 'triangle');
    this.edgeArrowScale = validateEdgeArrowScale(options.edgeArrowScale ?? 1);
    this.nodeShape = validateNodeShape(options.nodeShape ?? 'circle');
    this.nodeOutlineUseAttributes = options.nodeOutlineUseAttributes === true;
    this.edgeOpacityBase = 0;
    this.edgeOpacityScale = 0.5;
    this.edgeWidthBase = 0;
    this.edgeWidthScale = 1;
    this.edgeEndpointTrim = Number.isFinite(options.edgeEndpointTrim) ? options.edgeEndpointTrim : 0.8;
    this.edgeWidthClampToNodeDiameter = options.edgeWidthClampToNodeDiameter !== false;
    this.nodeBlendWithEdges = options.nodeBlendWithEdges === true;
    this.edgeDepthWrite = options.edgeDepthWrite === true;
    this.edgeFastRendering = options.edgeFastRendering === true;
    this.edgeAdaptiveFastRendering = options.edgeAdaptiveFastRendering === true;
    this.lastRenderDurationMs = null;
    this.loggedWeightedActive = false;
    this.shadedEnabled = options.shadedEnabled === true;
    this.shadedNodes = options.shadedNodes !== false;
    this.shadedEdges = options.shadedEdges === true;
    this.shadedLightDirection = normalizeShadedDirection(options.shadedLightDirection);
    this.shadedLightColor = normalizeShadedColor(options.shadedLightColor, SHADED_LIGHT_COLOR_DEFAULT);
    this.shadedAmbientTopColor = normalizeShadedColor(
      options.shadedAmbientTopColor,
      SHADED_AMBIENT_TOP_COLOR_DEFAULT,
    );
    this.shadedAmbientBottomColor = normalizeShadedColor(
      options.shadedAmbientBottomColor,
      SHADED_AMBIENT_BOTTOM_COLOR_DEFAULT,
    );
    this.shadedDiffuseStrength = Number.isFinite(Number(options.shadedDiffuseStrength))
      ? Math.max(0, Number(options.shadedDiffuseStrength))
      : SHADED_DIFFUSE_STRENGTH_DEFAULT;
    this.shadedAmbientStrength = Number.isFinite(Number(options.shadedAmbientStrength))
      ? Math.max(0, Number(options.shadedAmbientStrength))
      : SHADED_AMBIENT_STRENGTH_DEFAULT;
    this.shadedSpecularColor = normalizeShadedColor(
      options.shadedSpecularColor,
      SHADED_SPECULAR_COLOR_DEFAULT,
    );
    this.shadedSpecularStrength = Number.isFinite(Number(options.shadedSpecularStrength))
      ? Math.max(0, Number(options.shadedSpecularStrength))
      : SHADED_SPECULAR_STRENGTH_DEFAULT;
    this.shadedShininess = Number.isFinite(Number(options.shadedShininess))
      ? Math.max(1, Number(options.shadedShininess))
      : SHADED_SHININESS_DEFAULT;
    this.ambientOcclusionEnabled = options.ambientOcclusionEnabled === true;
    this.ambientOcclusionNodes = options.ambientOcclusionNodes !== false;
    this.ambientOcclusionEdges = options.ambientOcclusionEdges === true;
    this.ambientOcclusionStrength = Number.isFinite(Number(options.ambientOcclusionStrength))
      ? Math.max(0, Number(options.ambientOcclusionStrength))
      : AMBIENT_OCCLUSION_STRENGTH_DEFAULT;
    this.ambientOcclusionRadius = Number.isFinite(Number(options.ambientOcclusionRadius))
      ? Math.max(1, Number(options.ambientOcclusionRadius))
      : AMBIENT_OCCLUSION_RADIUS_DEFAULT;
    this.ambientOcclusionBias = Number.isFinite(Number(options.ambientOcclusionBias))
      ? Math.max(0, Number(options.ambientOcclusionBias))
      : AMBIENT_OCCLUSION_BIAS_DEFAULT;
    this.ambientOcclusionMode = normalizeAmbientOcclusionMode(
      options.ambientOcclusionMode,
      AMBIENT_OCCLUSION_MODE_DEFAULT,
    );
    this.ambientOcclusionIntensityScale = Number.isFinite(Number(options.ambientOcclusionIntensityScale))
      ? Math.max(0, Number(options.ambientOcclusionIntensityScale))
      : AMBIENT_OCCLUSION_INTENSITY_SCALE_DEFAULT;
    this.ambientOcclusionIntensityShift = Number.isFinite(Number(options.ambientOcclusionIntensityShift))
      ? Math.max(0, Number(options.ambientOcclusionIntensityShift))
      : AMBIENT_OCCLUSION_INTENSITY_SHIFT_DEFAULT;
    this.ambientOcclusionQuality = normalizeAmbientOcclusionQuality(
      options.ambientOcclusionQuality,
      AMBIENT_OCCLUSION_QUALITY_DEFAULT,
    );
    const slots = this.stateSlotCount;
    this.nodeStateScale = new Float32Array(slots * 4);
    this.nodeStateColorMul = new Float32Array(slots * 4);
    this.nodeStateColorAdd = new Float32Array(slots * 4);
    this.nodeStateForceMaxAlphaMask = 0;
    this.nodeNoStateScale = new Float32Array(4);
    this.nodeNoStateColorMul = new Float32Array(4);
    this.nodeNoStateColorAdd = new Float32Array(4);
    this.nodeNoStateStyleEnabled = true;
    this.edgeStateScale = new Float32Array(slots * 4);
    this.edgeStateColorMul = new Float32Array(slots * 4);
    this.edgeStateColorAdd = new Float32Array(slots * 4);
    this.edgeStateForceMaxAlphaMask = 0;
    this.edgeNoStateScale = new Float32Array(4);
    this.edgeNoStateColorMul = new Float32Array(4);
    this.edgeNoStateColorAdd = new Float32Array(4);
    this.edgeNoStateStyleEnabled = true;
    this.propagateHoveredNodeToEdges = options.propagateHoveredNodeToEdges === true;
    this.propagateSelectedNodesToEdges = options.propagateSelectedNodesToEdges === true;

    this.hoveredNodeIndex = GraphLayer.NO_HOVER_INDEX;
    this.hoveredNodeState = 0;
    this.hoveredNodeIsVirtual = false;
    this.hoveredEdgeIndex = GraphLayer.NO_HOVER_INDEX;
    this.hoveredEdgeState = 0;
    this.hoveredEdgeIsVirtual = false;
    this.nodeHoverScale = new Float32Array([1.35, 1, 1.1, 0]);
    this.nodeHoverColorMul = new Float32Array([1, 1, 1, 1]);
    this.nodeHoverColorAdd = new Float32Array([0.08, 0.08, 0.08, 0]);
    this.nodeHoverForceMaxAlpha = false;
    this.edgeHoverScale = new Float32Array([1.35, 50, 1, 0]);
    this.edgeHoverColorMul = new Float32Array([1, 1, 1, 1]);
    this.edgeHoverColorAdd = new Float32Array([0.08, 0.08, 0.08, 0]);
    this.edgeHoverForceMaxAlpha = false;
    this.positionDelegate = null;
    this.positionInterpolation = {
      enabled: false,
      factor: 1,
      sourceVersion: 0,
      sourceCount: 0,
      sourceView: null,
      sourceWebGPUBuffer: null,
      sourceWebGLTexture: null,
      sourceTextureMeta: null,
    };
    // Label reducers consume a committed, backend-neutral snapshot instead of
    // reaching into renderer-private caches. backendGeneration identifies a
    // device initialization; resourceGeneration changes when an exposed GPU
    // handle changes.
    this._labelRenderBackend = null;
    this._labelBackendGeneration = 0;
    this._labelResourceGeneration = 0;
    this._labelFrameRevision = 0;
    this._labelRenderResources = null;
    this._labelResourceHandles = null;
    this._labelVisualStyleRevision = 0;
    this._labelVisualStyleSnapshot = null;
    this._labelRenderedPositionProvider = null;
    this._labelSparseSnapshotChain = Promise.resolve();
    this._labelDisplayTrackingSnapshotChain = Promise.resolve();
    this._labelSparseTargetScratch = new Float32Array(0);
    this.resetStateStyles();
  }

  /**
   * Return the last complete graph-render resource snapshot for label work.
   * The object contains GPU handles but never owns them.
   *
   * @returns {object|null} Last committed resource snapshot.
   */
  getLabelRenderResources() {
    return this._labelRenderResources ?? null;
  }

  /** Raw compute device capability for bounded label reducers; WebGL returns null. */
  getLabelComputeDevice() {
    return null;
  }

  _beginLabelBackendGeneration(backend) {
    this._labelRenderBackend = backend ?? null;
    this._labelBackendGeneration = (this._labelBackendGeneration + 1) >>> 0;
    this._labelResourceGeneration = (this._labelResourceGeneration + 1) >>> 0;
    this._labelRenderResources = null;
    this._labelResourceHandles = null;
    this._labelRenderedPositionProvider = null;
  }

  _invalidateLabelRenderResources() {
    this._labelRenderResources = null;
    this._labelResourceHandles = null;
    this._labelRenderedPositionProvider = null;
  }

  _normalizeSparseRenderedNodeIds(nodeIds) {
    const maxIds = GraphLayer.MAX_SPARSE_RENDERED_POSITION_IDS;
    if (nodeIds == null) return new Uint32Array(0);
    const length = Number(nodeIds?.length);
    if (Number.isFinite(length)) {
      const count = Math.max(0, Math.floor(length));
      if (count > maxIds) {
        throw new RangeError(`Rendered-position snapshots are capped at ${maxIds} node ids.`);
      }
      const ids = new Uint32Array(count);
      for (let i = 0; i < count; i += 1) ids[i] = Number(nodeIds[i]) >>> 0;
      return ids;
    }
    if (typeof nodeIds?.[Symbol.iterator] !== 'function') {
      throw new TypeError('nodeIds must be array-like or iterable.');
    }
    const collected = [];
    for (const value of nodeIds) {
      if (collected.length >= maxIds) {
        throw new RangeError(`Rendered-position snapshots are capped at ${maxIds} node ids.`);
      }
      collected.push(Number(value) >>> 0);
    }
    return Uint32Array.from(collected);
  }

  _resolveSparsePositionOutput(out, length) {
    if (out == null) return new Float32Array(length);
    if (!(out instanceof Float32Array) || out.length < length) {
      throw new TypeError(`out must be a Float32Array with at least ${length} entries.`);
    }
    return out;
  }

  _resolveSparseValidityOutput(out, length) {
    if (out == null) return new Uint8Array(length);
    if (!(out instanceof Uint8Array) || out.length < length) {
      throw new TypeError(`validOut must be a Uint8Array with at least ${length} entries.`);
    }
    return out;
  }

  _ensureSparseTargetScratch(length) {
    if (this._labelSparseTargetScratch.length < length) {
      this._labelSparseTargetScratch = new Float32Array(length);
    }
    return this._labelSparseTargetScratch;
  }

  _copySparsePositionsFromView(view, ids, nodeCapacity, out) {
    const count = ids.length;
    out.fill(0, 0, count * 3);
    if (!view) return out;
    const readableCapacity = Math.min(
      Math.max(0, Math.floor(Number(nodeCapacity) || 0)),
      Math.floor((view.length ?? 0) / 3),
    );
    for (let i = 0; i < count; i += 1) {
      const id = ids[i] >>> 0;
      if (id >= readableCapacity) continue;
      const sourceOffset = id * 3;
      const targetOffset = i * 3;
      out[targetOffset] = Number(view[sourceOffset]);
      out[targetOffset + 1] = Number(view[sourceOffset + 1]);
      out[targetOffset + 2] = Number(view[sourceOffset + 2]);
    }
    return out;
  }

  _createNetworkSparsePositionReader(network, attributeName) {
    if (!network || !attributeName) return null;
    return (ids, options = {}) => {
      const required = ids.length * 3;
      const out = this._resolveSparsePositionOutput(options.out, required);
      out.fill(0, 0, required);
      let version = null;
      let nodeCapacity = 0;
      let readable = false;
      const read = () => {
        const buffer = network.getNodeAttributeBuffer?.(attributeName) ?? null;
        const view = buffer?.view ?? null;
        version = Number.isFinite(buffer?.version) ? Number(buffer.version) : null;
        nodeCapacity = Math.floor((view?.length ?? 0) / 3);
        if (!view) return;
        readable = true;
        this._copySparsePositionsFromView(view, ids, nodeCapacity, out);
      };
      if (typeof network.withBufferAccess === 'function') {
        network.withBufferAccess(read);
      } else {
        read();
      }
      return {
        positions: readable ? out : null,
        version,
        nodeCapacity,
        source: 'network-sparse',
      };
    };
  }

  _createSparseActiveMaskReader(network) {
    if (!network) return null;
    if (typeof network.hasNodeIndices === 'function') {
      return (ids) => network.hasNodeIndices(ids);
    }
    if (typeof network.hasNodeIndex === 'function') {
      return (ids) => {
        const result = new Uint8Array(ids.length);
        for (let i = 0; i < ids.length; i += 1) {
          result[i] = network.hasNodeIndex(ids[i]) ? 1 : 0;
        }
        return result;
      };
    }
    return null;
  }

  _setLabelRenderedPositionProvider(provider = null) {
    this._labelRenderedPositionProvider = provider?.readTargetPositionsById
      ? Object.freeze({ ...provider })
      : null;
    return this._labelRenderedPositionProvider;
  }

  _areSparsePositionProvidersStructurallyCompatible(a, b) {
    if (a === b) return Boolean(a);
    const same = (left, right) => Object.is(left, right);
    return Boolean(
      a
      && b
      && same(a.backend, b.backend)
      && same(a.backendGeneration, b.backendGeneration)
      && same(a.resourceGeneration, b.resourceGeneration)
      && same(a.topologyVersion, b.topologyVersion)
      && same(a.activeIdsVersion, b.activeIdsVersion)
      && same(a.nodeCapacity, b.nodeCapacity)
    );
  }

  getRenderedPositionSnapshotCapabilities() {
    const provider = this._labelRenderedPositionProvider;
    const exactInterpolation = Boolean(
      provider
      && (
        provider.interpolationEnabled !== true
        || provider.sourceView
        || provider.sourceUsesTarget === true
      )
    );
    return Object.freeze({
      supported: Boolean(provider && exactInterpolation),
      backend: provider?.backend ?? this._labelRenderBackend ?? null,
      maxIds: GraphLayer.MAX_SPARSE_RENDERED_POSITION_IDS,
      exactInterpolation,
      targetSource: provider?.targetSource ?? null,
      readbackMode: provider?.readbackMode ?? null,
      reason: provider
        ? (exactInterpolation ? null : 'interpolation-source-unavailable')
        : 'no-rendered-position-provider',
    });
  }

  /**
   * Capture a bounded rendered-position set in the same task as the completed
   * graph render. Only backends with an exact synchronous sparse provider
   * participate (currently WebGL2 and CPU-backed delegates).
   */
  snapshotRenderedNodePositionsByIdSync(nodeIds, options = {}) {
    const ids = this._normalizeSparseRenderedNodeIds(nodeIds);
    const provider = this._labelRenderedPositionProvider;
    const resources = this._labelRenderResources;
    const count = ids.length;
    if (!provider || !resources || typeof provider.readTargetPositionsByIdSync !== 'function') {
      return null;
    }
    if (!this._areSparsePositionProvidersStructurallyCompatible(
      provider,
      this._labelRenderedPositionProvider,
    )) return null;
    if (
      provider.interpolationEnabled === true
      && !provider.sourceView
      && provider.sourceUsesTarget !== true
    ) return null;

    const required = count * 3;
    const out = this._resolveSparsePositionOutput(options.out, required);
    const valid = this._resolveSparseValidityOutput(options.validOut, count);
    out.fill(0, 0, required);
    valid.fill(0, 0, count);
    if (count === 0) {
      return {
        supported: true,
        ids,
        positions: out,
        valid,
        count: 0,
        validCount: 0,
        backend: provider.backend,
        positionVersion: provider.positionVersion,
        capturedPositionVersion: provider.positionVersion,
        positionLagged: false,
        sampledAt: null,
        stale: false,
        source: provider.targetSource,
      };
    }

    const needsMix = provider.interpolationEnabled === true;
    const targetOut = needsMix ? this._ensureSparseTargetScratch(required) : out;
    targetOut.fill(0, 0, required);
    let targetResult;
    try {
      targetResult = provider.readTargetPositionsByIdSync(ids, {
        ...options,
        out: targetOut,
      });
    } catch (_) {
      return null;
    }
    const targetPositions = targetResult?.positions instanceof Float32Array
      ? targetResult.positions
      : (targetResult instanceof Float32Array ? targetResult : null);
    if (!targetPositions || targetPositions.length < required) return null;

    let activeMask = null;
    if (typeof provider.readActiveMask === 'function') {
      try {
        activeMask = provider.readActiveMask(ids) ?? null;
      } catch (_) {
        activeMask = null;
      }
    }
    const factor = needsMix
      ? Math.max(0, Math.min(1, Number(provider.interpolationFactor ?? 1)))
      : 1;
    const sourceView = provider.sourceView;
    const nodeCapacity = Math.max(0, Math.floor(Number(provider.nodeCapacity) || 0));
    let validCount = 0;
    for (let i = 0; i < count; i += 1) {
      const id = ids[i] >>> 0;
      const offset = i * 3;
      const targetX = Number(targetPositions[offset]);
      const targetY = Number(targetPositions[offset + 1]);
      const targetZ = Number(targetPositions[offset + 2]);
      let readable = id < nodeCapacity
        && (activeMask == null || Boolean(activeMask[i]))
        && Number.isFinite(targetX)
        && Number.isFinite(targetY)
        && Number.isFinite(targetZ);
      let sourceX = targetX;
      let sourceY = targetY;
      let sourceZ = targetZ;
      if (readable && needsMix && sourceView) {
        const sourceOffset = id * 3;
        sourceX = Number(sourceView[sourceOffset]);
        sourceY = Number(sourceView[sourceOffset + 1]);
        sourceZ = Number(sourceView[sourceOffset + 2]);
        readable = sourceOffset + 2 < sourceView.length
          && Number.isFinite(sourceX)
          && Number.isFinite(sourceY)
          && Number.isFinite(sourceZ);
      }
      if (!readable) continue;
      out[offset] = sourceX + ((targetX - sourceX) * factor);
      out[offset + 1] = sourceY + ((targetY - sourceY) * factor);
      out[offset + 2] = sourceZ + ((targetZ - sourceZ) * factor);
      valid[i] = 1;
      validCount += 1;
    }
    const positionVersion = Number.isFinite(targetResult?.version)
      ? Number(targetResult.version)
      : provider.positionVersion;
    return {
      supported: true,
      ids,
      positions: out,
      valid,
      count,
      validCount,
      backend: provider.backend,
      backendGeneration: provider.backendGeneration,
      resourceGeneration: provider.resourceGeneration,
      frameRevision: provider.frameRevision,
      topologyVersion: provider.topologyVersion,
      activeIdsVersion: provider.activeIdsVersion,
      positionVersion,
      capturedPositionVersion: provider.positionVersion,
      positionLagged: positionVersion !== provider.positionVersion,
      sourceVersion: provider.sourceVersion,
      sampledAt: Number.isFinite(targetResult?.sampledAt)
        ? Number(targetResult.sampledAt)
        : null,
      interpolationFactor: factor,
      stale: false,
      staleReason: null,
      source: targetResult?.source ?? provider.targetSource,
    };
  }

  async snapshotRenderedNodePositionsById(nodeIds, options = {}) {
    const ids = this._normalizeSparseRenderedNodeIds(nodeIds);
    const execute = async () => {
      // A sparse lane may already contain an in-flight GPU readback. Capture
      // the provider when this request actually starts, not when it is queued;
      // otherwise normal WebGPU ping-pong resource advances can make a bounded
      // tracking request stale before it has performed any work.
      const capturedProvider = this._labelRenderedPositionProvider;
      const capturedResources = this._labelRenderResources;
      const count = ids.length;
      const unsupported = (reason, extra = {}) => ({
        supported: false,
        reason,
        ids,
        positions: null,
        valid: null,
        count,
        validCount: 0,
        backend: capturedProvider?.backend ?? capturedResources?.backend ?? null,
        ...extra,
      });
      if (!capturedProvider || !capturedResources) {
        return unsupported('no-rendered-position-provider');
      }
      if (!this._areSparsePositionProvidersStructurallyCompatible(
        capturedProvider,
        this._labelRenderedPositionProvider,
      )) {
        return unsupported('provider-changed', { stale: true });
      }
      if (
        capturedProvider.interpolationEnabled === true
        && !capturedProvider.sourceView
        && capturedProvider.sourceUsesTarget !== true
      ) {
        return unsupported('interpolation-source-unavailable');
      }

      const required = count * 3;
      const out = this._resolveSparsePositionOutput(options.out, required);
      const valid = this._resolveSparseValidityOutput(options.validOut, count);
      out.fill(0, 0, required);
      valid.fill(0, 0, count);
      if (count === 0) {
        return {
          supported: true,
          ids,
          positions: out,
          valid,
          count: 0,
          validCount: 0,
          backend: capturedProvider.backend,
          backendGeneration: capturedProvider.backendGeneration,
          resourceGeneration: capturedProvider.resourceGeneration,
          frameRevision: capturedProvider.frameRevision,
          topologyVersion: capturedProvider.topologyVersion,
          activeIdsVersion: capturedProvider.activeIdsVersion,
          positionVersion: capturedProvider.positionVersion,
          capturedPositionVersion: capturedProvider.positionVersion,
          positionLagged: false,
          sourceVersion: capturedProvider.sourceVersion,
          interpolationFactor: capturedProvider.interpolationFactor,
          stale: false,
          staleReason: null,
          source: capturedProvider.targetSource,
        };
      }

      const needsMix = capturedProvider.interpolationEnabled === true;
      const targetOut = needsMix ? this._ensureSparseTargetScratch(required) : out;
      targetOut.fill(0, 0, required);
      let targetResult;
      try {
        targetResult = await capturedProvider.readTargetPositionsById(ids, {
          ...options,
          out: targetOut,
        });
      } catch (error) {
        return unsupported('target-read-failed', { error });
      }
      const targetPositions = targetResult?.positions instanceof Float32Array
        ? targetResult.positions
        : (targetResult instanceof Float32Array ? targetResult : null);
      if (!targetPositions || targetPositions.length < required) {
        return unsupported(targetResult?.deferred ? 'target-read-deferred' : 'target-read-unavailable', {
          deferred: targetResult?.deferred === true,
        });
      }

      let activeMask = null;
      if (typeof capturedProvider.readActiveMask === 'function') {
        try {
          activeMask = capturedProvider.readActiveMask(ids) ?? null;
        } catch (_) {
          activeMask = null;
        }
      }
      const factor = capturedProvider.interpolationEnabled === true
        ? Math.max(0, Math.min(1, Number(capturedProvider.interpolationFactor ?? 1)))
        : 1;
      const sourceView = capturedProvider.sourceView;
      const nodeCapacity = Math.max(0, Math.floor(Number(capturedProvider.nodeCapacity) || 0));
      let validCount = 0;
      for (let i = 0; i < count; i += 1) {
        const id = ids[i] >>> 0;
        const offset = i * 3;
        const targetX = Number(targetPositions[offset]);
        const targetY = Number(targetPositions[offset + 1]);
        const targetZ = Number(targetPositions[offset + 2]);
        let readable = id < nodeCapacity
          && (activeMask == null || Boolean(activeMask[i]))
          && Number.isFinite(targetX)
          && Number.isFinite(targetY)
          && Number.isFinite(targetZ);
        let sourceX = targetX;
        let sourceY = targetY;
        let sourceZ = targetZ;
        if (readable && needsMix && sourceView) {
          const sourceOffset = id * 3;
          sourceX = Number(sourceView[sourceOffset]);
          sourceY = Number(sourceView[sourceOffset + 1]);
          sourceZ = Number(sourceView[sourceOffset + 2]);
          readable = sourceOffset + 2 < sourceView.length
            && Number.isFinite(sourceX)
            && Number.isFinite(sourceY)
            && Number.isFinite(sourceZ);
        }
        if (!readable) {
          out[offset] = 0;
          out[offset + 1] = 0;
          out[offset + 2] = 0;
          continue;
        }
        out[offset] = sourceX + ((targetX - sourceX) * factor);
        out[offset + 1] = sourceY + ((targetY - sourceY) * factor);
        out[offset + 2] = sourceZ + ((targetZ - sourceZ) * factor);
        valid[i] = 1;
        validCount += 1;
      }

      const currentProvider = this._labelRenderedPositionProvider;
      const structurallyStale = !this._areSparsePositionProvidersStructurallyCompatible(
        capturedProvider,
        currentProvider,
      );
      const resolvedPositionVersion = Number.isFinite(targetResult?.version)
        ? Number(targetResult.version)
        : capturedProvider.positionVersion;
      return {
        supported: true,
        ids,
        positions: out,
        valid,
        count,
        validCount,
        backend: capturedProvider.backend,
        backendGeneration: capturedProvider.backendGeneration,
        resourceGeneration: capturedProvider.resourceGeneration,
        frameRevision: capturedProvider.frameRevision,
        topologyVersion: capturedProvider.topologyVersion,
        activeIdsVersion: capturedProvider.activeIdsVersion,
        positionVersion: resolvedPositionVersion,
        capturedPositionVersion: capturedProvider.positionVersion,
        positionLagged: resolvedPositionVersion !== capturedProvider.positionVersion,
        sourceVersion: capturedProvider.sourceVersion,
        sampledAt: Number.isFinite(targetResult?.sampledAt)
          ? Number(targetResult.sampledAt)
          : null,
        interpolationFactor: factor,
        stale: structurallyStale,
        staleReason: structurallyStale ? 'structural-generation-changed' : null,
        source: targetResult?.source ?? capturedProvider.targetSource,
      };
    };

    const chainKey = options.priority === 'display-tracking'
      ? '_labelDisplayTrackingSnapshotChain'
      : '_labelSparseSnapshotChain';
    const previous = this[chainKey] ?? Promise.resolve();
    const current = previous.catch(() => {}).then(execute);
    this[chainKey] = current.catch(() => {});
    return current;
  }

  _captureLabelFrameGeometry(cameraUniforms = null, context = null) {
    if (!cameraUniforms) return { camera: null, viewport: null };

    const logicalWidth = finiteNumber(cameraUniforms.viewport?.width, finiteNumber(this.size?.width, 1));
    const logicalHeight = finiteNumber(cameraUniforms.viewport?.height, finiteNumber(this.size?.height, 1));
    const devicePixelRatio = Math.max(
      0,
      finiteNumber(cameraUniforms.viewport?.devicePixelRatio, finiteNumber(this.size?.devicePixelRatio, 1)),
    );
    const contextViewport = Array.isArray(context?.viewport) || ArrayBuffer.isView(context?.viewport)
      ? context.viewport
      : null;
    const rasterWidth = Math.max(
      0,
      finiteNumber(contextViewport?.[2], finiteNumber(context?.width, logicalWidth * devicePixelRatio)),
    );
    const rasterHeight = Math.max(
      0,
      finiteNumber(contextViewport?.[3], finiteNumber(context?.height, logicalHeight * devicePixelRatio)),
    );
    const viewport = Object.freeze({
      width: logicalWidth,
      height: logicalHeight,
      devicePixelRatio,
      rasterX: finiteNumber(contextViewport?.[0], 0),
      rasterY: finiteNumber(contextViewport?.[1], 0),
      rasterWidth,
      rasterHeight,
    });
    const camera = Object.freeze({
      mode: cameraUniforms.mode ?? null,
      projectionType: cameraUniforms.projectionType ?? null,
      viewProjection: copySmallArray(cameraUniforms.viewProjection),
      view: copySmallArray(cameraUniforms.view),
      position: copySmallArray(cameraUniforms.position),
      up: copySmallArray(cameraUniforms.up),
      right: copySmallArray(cameraUniforms.right),
    });
    return { camera, viewport };
  }

  _captureLabelVisualStyle(options = {}) {
    // Match the effective value uploaded by GraphLayerWebGPUBase. A disabled
    // no-state style must not leak its retained scale/discard values into a
    // label reducer that borrows the renderer's state buffer.
    const noStateScale = this.nodeNoStateStyleEnabled === true
      ? this.nodeNoStateScale
      : [1, 1, 1, 0];
    const candidate = {
      sizeMode: options.sizeMode === 'uniform' ? 'uniform' : 'buffer',
      sizeUniformValue: finiteNumber(options.sizeUniformValue, 0),
      outlineMode: options.outlineMode === 'uniform' ? 'uniform' : 'buffer',
      outlineUniformValue: finiteNumber(options.outlineUniformValue, 0),
      nodeOpacityBase: finiteNumber(this.nodeOpacityBase, 0),
      nodeOpacityScale: finiteNumber(this.nodeOpacityScale, 1),
      nodeSizeBase: finiteNumber(this.nodeSizeBase, 0),
      nodeSizeScale: finiteNumber(this.nodeSizeScale, 1),
      outlineWidthBase: finiteNumber(this.nodeOutlineWidthBase, 0),
      outlineWidthScale: finiteNumber(this.nodeOutlineWidthScale, 0),
      semanticZoomExponent: finiteNumber(this.semanticZoomExponent, 0),
      stateSlotCount: Math.max(0, Math.floor(finiteNumber(this.stateSlotCount, 0))),
      noStateStyleEnabled: this.nodeNoStateStyleEnabled === true,
      hoveredNodeIndex: this.hoveredNodeIndex >>> 0,
      hoveredNodeState: this.hoveredNodeState >>> 0,
      hoveredNodeIsVirtual: this.hoveredNodeIsVirtual === true,
      noStateScale,
      stateScale: this.nodeStateScale,
      hoverScale: this.nodeHoverScale,
    };
    const previous = this._labelVisualStyleSnapshot;
    const unchanged = Boolean(
      previous
      && previous.sizeMode === candidate.sizeMode
      && Object.is(previous.sizeUniformValue, candidate.sizeUniformValue)
      && previous.outlineMode === candidate.outlineMode
      && Object.is(previous.outlineUniformValue, candidate.outlineUniformValue)
      && Object.is(previous.nodeOpacityBase, candidate.nodeOpacityBase)
      && Object.is(previous.nodeOpacityScale, candidate.nodeOpacityScale)
      && Object.is(previous.nodeSizeBase, candidate.nodeSizeBase)
      && Object.is(previous.nodeSizeScale, candidate.nodeSizeScale)
      && Object.is(previous.outlineWidthBase, candidate.outlineWidthBase)
      && Object.is(previous.outlineWidthScale, candidate.outlineWidthScale)
      && Object.is(previous.semanticZoomExponent, candidate.semanticZoomExponent)
      && previous.stateSlotCount === candidate.stateSlotCount
      && previous.noStateStyleEnabled === candidate.noStateStyleEnabled
      && previous.hoveredNodeIndex === candidate.hoveredNodeIndex
      && previous.hoveredNodeState === candidate.hoveredNodeState
      && previous.hoveredNodeIsVirtual === candidate.hoveredNodeIsVirtual
      && equalSmallArray(previous.noStateScale, candidate.noStateScale)
      && equalSmallArray(previous.stateScale, candidate.stateScale)
      && equalSmallArray(previous.hoverScale, candidate.hoverScale)
    );
    if (unchanged) return previous;

    this._labelVisualStyleRevision = (this._labelVisualStyleRevision + 1) >>> 0;
    const snapshot = Object.freeze({
      revision: this._labelVisualStyleRevision,
      stateStyleVersion: this._labelVisualStyleRevision,
      sizeMode: candidate.sizeMode,
      sizeUniformValue: candidate.sizeUniformValue,
      outlineMode: candidate.outlineMode,
      outlineUniformValue: candidate.outlineUniformValue,
      nodeOpacityBase: candidate.nodeOpacityBase,
      nodeOpacityScale: candidate.nodeOpacityScale,
      nodeSizeBase: candidate.nodeSizeBase,
      nodeSizeScale: candidate.nodeSizeScale,
      outlineWidthBase: candidate.outlineWidthBase,
      outlineWidthScale: candidate.outlineWidthScale,
      semanticZoomExponent: candidate.semanticZoomExponent,
      stateSlotCount: candidate.stateSlotCount,
      noStateStyleEnabled: candidate.noStateStyleEnabled,
      hoveredNodeIndex: candidate.hoveredNodeIndex,
      hoveredNodeState: candidate.hoveredNodeState,
      hoveredNodeIsVirtual: candidate.hoveredNodeIsVirtual,
      noStateScale: copySmallArray(candidate.noStateScale),
      stateScale: copySmallArray(candidate.stateScale),
      hoverScale: copySmallArray(candidate.hoverScale),
    });
    this._labelVisualStyleSnapshot = snapshot;
    return snapshot;
  }

  _commitLabelRenderResources(snapshot) {
    if (!snapshot || snapshot.backend !== this._labelRenderBackend) return null;
    const handles = [
      snapshot.activeIds?.resource ?? null,
      snapshot.positions?.targetResource ?? null,
      snapshot.positions?.sourceResource ?? null,
      snapshot.sizes?.resource ?? null,
      snapshot.outlines?.resource ?? null,
      snapshot.states?.resource ?? null,
    ];
    const previousHandles = this._labelResourceHandles;
    if (
      previousHandles
      && (
        previousHandles.length !== handles.length
        || handles.some((handle, index) => previousHandles[index] !== handle)
      )
    ) {
      this._labelResourceGeneration = (this._labelResourceGeneration + 1) >>> 0;
    }
    this._labelResourceHandles = handles;
    this._labelFrameRevision = (this._labelFrameRevision + 1) >>> 0;
    this._labelRenderResources = Object.freeze({
      ...snapshot,
      backendGeneration: this._labelBackendGeneration,
      resourceGeneration: this._labelResourceGeneration,
      frameRevision: this._labelFrameRevision,
    });
    return this._labelRenderResources;
  }

  getCameraUniforms(camera, context = null) {
    if (camera?.getUniforms) {
      const uniforms = camera.getUniforms();
      if (!this.ensureFinite(uniforms?.viewProjection) || !this.ensureFinite(uniforms?.view)) {
        return null;
      }
      const exportViewport = context?.target?.exportFigureLogicalViewport ?? null;
      if (!exportViewport) {
        return uniforms;
      }
      return {
        ...uniforms,
        viewport: {
          ...(uniforms.viewport ?? {}),
          ...exportViewport,
        },
      };
    }
    return null;
  }

  ensureFinite(array) {
    if (!array) return false;
    for (let i = 0; i < array.length; i += 1) {
      if (!Number.isFinite(array[i])) return false;
    }
    return true;
  }

  shouldRenderEdges() {
    const edgeWidthBase = Number(this.edgeWidthBase);
    const edgeWidthScale = Number(this.edgeWidthScale);
    if (edgeWidthBase === 0 && edgeWidthScale === 0) return false;

    const edgeOpacityBase = Number(this.edgeOpacityBase);
    const edgeOpacityScale = Number(this.edgeOpacityScale);
    if (edgeOpacityBase === 0 && edgeOpacityScale === 0) return false;

    return true;
  }

  hasSemanticZoom() {
    return Number.isFinite(this.semanticZoomExponent) && this.semanticZoomExponent > 0;
  }

  hasEdgeTrim() {
    return Number.isFinite(this.edgeEndpointTrim) && this.edgeEndpointTrim !== 0;
  }

  hasEdgeWidthClampToNodeDiameter(options = {}) {
    return options.fastPath === true ? false : this.edgeWidthClampToNodeDiameter !== false;
  }

  isNodeShadingEnabled() {
    return this.shadedEnabled === true && this.shadedNodes !== false;
  }

  isEdgeShadingEnabled() {
    return this.shadedEnabled === true && this.shadedEdges === true;
  }

  isAmbientOcclusionEnabled() {
    return this.ambientOcclusionEnabled === true;
  }

  isAmbientOcclusionNodesEnabled() {
    return this.isAmbientOcclusionEnabled() && this.ambientOcclusionNodes !== false;
  }

  isAmbientOcclusionEdgesEnabled() {
    return this.isAmbientOcclusionEnabled() && this.ambientOcclusionEdges === true;
  }

  getAmbientOcclusionSelection() {
    return {
      nodes: this.isAmbientOcclusionNodesEnabled(),
      edges: this.isAmbientOcclusionEdgesEnabled(),
    };
  }

  hasAmbientOcclusionSelection() {
    const selection = this.getAmbientOcclusionSelection();
    return selection.nodes || selection.edges;
  }

  hasActiveEdgeStateStyling() {
    if ((this.hoveredEdgeState >>> 0) !== 0) return true;
    if (
      this.edgeNoStateScale[0] !== 1
      || this.edgeNoStateScale[1] !== 1
      || this.edgeNoStateScale[3] !== 0
      || this.edgeNoStateColorMul[0] !== 1
      || this.edgeNoStateColorMul[1] !== 1
      || this.edgeNoStateColorMul[2] !== 1
      || this.edgeNoStateColorAdd[0] !== 0
      || this.edgeNoStateColorAdd[1] !== 0
      || this.edgeNoStateColorAdd[2] !== 0
    ) {
      return true;
    }
    for (let i = 0; i < this.stateSlotCount; i += 1) {
      const o = i * 4;
      if (
        this.edgeStateScale[o + 0] !== 1
        || this.edgeStateScale[o + 1] !== 1
        || this.edgeStateScale[o + 3] !== 0
        || this.edgeStateColorMul[o + 0] !== 1
        || this.edgeStateColorMul[o + 1] !== 1
        || this.edgeStateColorMul[o + 2] !== 1
        || this.edgeStateColorAdd[o + 0] !== 0
        || this.edgeStateColorAdd[o + 1] !== 0
        || this.edgeStateColorAdd[o + 2] !== 0
      ) {
        return true;
      }
    }
    return false;
  }

  hasActiveNodeStateStyling() {
    if ((this.hoveredNodeState >>> 0) !== 0) return true;
    if (
      this.nodeNoStateScale[0] !== 1
      || this.nodeNoStateScale[1] !== 1
      || this.nodeNoStateScale[2] !== 1
      || this.nodeNoStateScale[3] !== 0
      || this.nodeNoStateColorMul[0] !== 1
      || this.nodeNoStateColorMul[1] !== 1
      || this.nodeNoStateColorMul[2] !== 1
      || this.nodeNoStateColorAdd[0] !== 0
      || this.nodeNoStateColorAdd[1] !== 0
      || this.nodeNoStateColorAdd[2] !== 0
    ) {
      return true;
    }
    for (let i = 0; i < this.stateSlotCount; i += 1) {
      const o = i * 4;
      if (
        this.nodeStateScale[o + 0] !== 1
        || this.nodeStateScale[o + 1] !== 1
        || this.nodeStateScale[o + 2] !== 1
        || this.nodeStateScale[o + 3] !== 0
        || this.nodeStateColorMul[o + 0] !== 1
        || this.nodeStateColorMul[o + 1] !== 1
        || this.nodeStateColorMul[o + 2] !== 1
        || this.nodeStateColorAdd[o + 0] !== 0
        || this.nodeStateColorAdd[o + 1] !== 0
        || this.nodeStateColorAdd[o + 2] !== 0
      ) {
        return true;
      }
    }
    return false;
  }

  hasActiveEndpointStateStyling() {
    if (this.nodeNoStateScale[0] !== 1) return true;
    for (let i = 0; i < this.stateSlotCount; i += 1) {
      if (this.nodeStateScale[i * 4] !== 1) return true;
    }
    return false;
  }

  resolveEdgeSpecialization(options = {}) {
    const is2D = options.is2D === true;
    const trim = options.fastPath !== true && (this.hasEdgeTrim() || this.activeEdgeRouting !== 'off' || Boolean(this.activeLoopMode) || (this.edgeDecoration ?? 'solid') !== 'solid');
    const widthClampToNodeDiameter = this.hasEdgeWidthClampToNodeDiameter(options);
    const propagateHoveredNodeToEdges = options.fastPath === true
      ? false
      : this.propagateHoveredNodeToEdges === true;
    const propagateSelectedNodesToEdges = options.fastPath === true
      ? false
      : this.propagateSelectedNodesToEdges === true;
    const edgeState = options.fastPath === true
      ? false
      : (this.edgeDecoration === 'state-bits' || this.hasActiveEdgeStateStyling() || this.edgeDiscardEnabled || propagateHoveredNodeToEdges || propagateSelectedNodesToEdges);
    const endpointState = options.fastPath === true
      ? false
      : (((trim || widthClampToNodeDiameter) && this.hasActiveEndpointStateStyling()) || propagateSelectedNodesToEdges);
    return {
      cameraMode: is2D ? '2d' : '3d',
      semanticZoom: options.fastPath === true ? false : (is2D && this.hasSemanticZoom()),
      trim,
      widthClampToNodeDiameter,
      edgeState,
      endpointState,
      propagateHoveredNodeToEdges,
      propagateSelectedNodesToEdges,
      selectedEdgeDirection: propagateSelectedNodesToEdges ? this.selectedEdgeDirection ?? 'both' : 'both',
    };
  }


  setHoveredNodeState(index, mask) {
    const nextIndex =
      index == null || Number(index) < 0
        ? GraphLayer.NO_HOVER_INDEX
        : (Number(index) >>> 0);
    this.hoveredNodeIndex = nextIndex;
    this.hoveredNodeState = (Number(mask) >>> 0);
    this.hoveredNodeIsVirtual = false;
    return this;
  }

  setHoveredEdgeState(index, mask) {
    const nextIndex =
      index == null || Number(index) < 0
        ? GraphLayer.NO_HOVER_INDEX
        : (Number(index) >>> 0);
    this.hoveredEdgeIndex = nextIndex;
    this.hoveredEdgeState = (Number(mask) >>> 0);
    this.hoveredEdgeIsVirtual = false;
    return this;
  }

  setNodeHoverStyle(style = {}) {
    if (style.sizeMul != null) this.nodeHoverScale[0] = Number(style.sizeMul);
    if (style.opacityMul != null) this.nodeHoverScale[1] = Number(style.opacityMul);
    if (style.outlineMul != null) this.nodeHoverScale[2] = Number(style.outlineMul);
    if (style.discard != null) this.nodeHoverScale[3] = style.discard ? 1 : 0;
    if (style.colorMul != null) {
      const v = style.colorMul;
      this.nodeHoverColorMul[0] = v[0] ?? this.nodeHoverColorMul[0];
      this.nodeHoverColorMul[1] = v[1] ?? this.nodeHoverColorMul[1];
      this.nodeHoverColorMul[2] = v[2] ?? this.nodeHoverColorMul[2];
      this.nodeHoverColorMul[3] = v[3] ?? this.nodeHoverColorMul[3];
    }
    if (style.colorAdd != null) {
      const v = style.colorAdd;
      this.nodeHoverColorAdd[0] = v[0] ?? this.nodeHoverColorAdd[0];
      this.nodeHoverColorAdd[1] = v[1] ?? this.nodeHoverColorAdd[1];
      this.nodeHoverColorAdd[2] = v[2] ?? this.nodeHoverColorAdd[2];
      this.nodeHoverColorAdd[3] = v[3] ?? this.nodeHoverColorAdd[3];
    }
    if (style.forceMaxAlpha != null) this.nodeHoverForceMaxAlpha = style.forceMaxAlpha === true;
    this._hoverLast = null;
  }

  setEdgeHoverStyle(style = {}) {
    if (style.widthMul != null) this.edgeHoverScale[0] = Number(style.widthMul);
    if (style.opacityMul != null) this.edgeHoverScale[1] = Number(style.opacityMul);
    if (style.discard != null) this.edgeHoverScale[3] = style.discard ? 1 : 0;
    if (style.colorMul != null) {
      const v = style.colorMul;
      this.edgeHoverColorMul[0] = v[0] ?? this.edgeHoverColorMul[0];
      this.edgeHoverColorMul[1] = v[1] ?? this.edgeHoverColorMul[1];
      this.edgeHoverColorMul[2] = v[2] ?? this.edgeHoverColorMul[2];
      this.edgeHoverColorMul[3] = v[3] ?? this.edgeHoverColorMul[3];
    }
    if (style.colorAdd != null) {
      const v = style.colorAdd;
      this.edgeHoverColorAdd[0] = v[0] ?? this.edgeHoverColorAdd[0];
      this.edgeHoverColorAdd[1] = v[1] ?? this.edgeHoverColorAdd[1];
      this.edgeHoverColorAdd[2] = v[2] ?? this.edgeHoverColorAdd[2];
      this.edgeHoverColorAdd[3] = v[3] ?? this.edgeHoverColorAdd[3];
    }
    if (style.forceMaxAlpha != null) this.edgeHoverForceMaxAlpha = style.forceMaxAlpha === true;
    this._hoverLast = null;
  }

  resetStateStyles() {
    const slots = this.stateSlotCount;
    this.nodeDiscardMask = 0;
    this.edgeDiscardMask = 0;
    this.nodeStateForceMaxAlphaMask = 0;
    this.edgeStateForceMaxAlphaMask = 0;
    for (let i = 0; i < slots; i += 1) {
      const o = i * 4;
      this.nodeStateScale[o + 0] = 1;
      this.nodeStateScale[o + 1] = 1;
      this.nodeStateScale[o + 2] = 1;
      this.nodeStateScale[o + 3] = 0;
      this.nodeStateColorMul[o + 0] = 1;
      this.nodeStateColorMul[o + 1] = 1;
      this.nodeStateColorMul[o + 2] = 1;
      this.nodeStateColorMul[o + 3] = 1;
      this.nodeStateColorAdd[o + 0] = 0;
      this.nodeStateColorAdd[o + 1] = 0;
      this.nodeStateColorAdd[o + 2] = 0;
      this.nodeStateColorAdd[o + 3] = 0;

      this.edgeStateScale[o + 0] = 1;
      this.edgeStateScale[o + 1] = 1;
      this.edgeStateScale[o + 2] = 1;
      this.edgeStateScale[o + 3] = 0;
      this.edgeStateColorMul[o + 0] = 1;
      this.edgeStateColorMul[o + 1] = 1;
      this.edgeStateColorMul[o + 2] = 1;
      this.edgeStateColorMul[o + 3] = 1;
      this.edgeStateColorAdd[o + 0] = 0;
      this.edgeStateColorAdd[o + 1] = 0;
      this.edgeStateColorAdd[o + 2] = 0;
      this.edgeStateColorAdd[o + 3] = 0;
    }

    // NO_STATE styles (applied when state bitmask is 0).
    this.nodeNoStateScale[0] = 1;
    this.nodeNoStateScale[1] = 1;
    this.nodeNoStateScale[2] = 1;
    this.nodeNoStateScale[3] = 0;
    this.nodeNoStateColorMul[0] = 1;
    this.nodeNoStateColorMul[1] = 1;
    this.nodeNoStateColorMul[2] = 1;
    this.nodeNoStateColorMul[3] = 1;
    this.nodeNoStateColorAdd[0] = 0;
    this.nodeNoStateColorAdd[1] = 0;
    this.nodeNoStateColorAdd[2] = 0;
    this.nodeNoStateColorAdd[3] = 0;

    this.edgeNoStateScale[0] = 1;
    this.edgeNoStateScale[1] = 1;
    this.edgeNoStateScale[2] = 1;
    this.edgeNoStateScale[3] = 0;
    this.edgeNoStateColorMul[0] = 1;
    this.edgeNoStateColorMul[1] = 1;
    this.edgeNoStateColorMul[2] = 1;
    this.edgeNoStateColorMul[3] = 1;
    this.edgeNoStateColorAdd[0] = 0;
    this.edgeNoStateColorAdd[1] = 0;
    this.edgeNoStateColorAdd[2] = 0;
    this.edgeNoStateColorAdd[3] = 0;
  }

  setNodeStateStyle(slot, style = {}) {
    const index = Number(slot);
    if (!Number.isInteger(index) || index < 0 || index >= this.stateSlotCount) return;
    const o = index * 4;
    if (style.sizeMul != null) this.nodeStateScale[o + 0] = Number(style.sizeMul);
    if (style.opacityMul != null) this.nodeStateScale[o + 1] = Number(style.opacityMul);
    if (style.outlineMul != null) this.nodeStateScale[o + 2] = Number(style.outlineMul);
    if (style.discard != null) {
      this.nodeStateScale[o + 3] = style.discard ? 1 : 0;
      const bit = 1 << index;
      this.nodeDiscardMask = (style.discard ? this.nodeDiscardMask | bit : this.nodeDiscardMask & ~bit) >>> 0;
    }
    if (style.colorMul != null) {
      const v = style.colorMul;
      this.nodeStateColorMul[o + 0] = v[0] ?? this.nodeStateColorMul[o + 0];
      this.nodeStateColorMul[o + 1] = v[1] ?? this.nodeStateColorMul[o + 1];
      this.nodeStateColorMul[o + 2] = v[2] ?? this.nodeStateColorMul[o + 2];
      this.nodeStateColorMul[o + 3] = v[3] ?? this.nodeStateColorMul[o + 3];
    }
    if (style.colorAdd != null) {
      const v = style.colorAdd;
      this.nodeStateColorAdd[o + 0] = v[0] ?? this.nodeStateColorAdd[o + 0];
      this.nodeStateColorAdd[o + 1] = v[1] ?? this.nodeStateColorAdd[o + 1];
      this.nodeStateColorAdd[o + 2] = v[2] ?? this.nodeStateColorAdd[o + 2];
      this.nodeStateColorAdd[o + 3] = v[3] ?? this.nodeStateColorAdd[o + 3];
    }
    if (style.forceMaxAlpha != null) {
      const bit = (1 << index) >>> 0;
      if (style.forceMaxAlpha) {
        this.nodeStateForceMaxAlphaMask = (this.nodeStateForceMaxAlphaMask | bit) >>> 0;
      } else {
        this.nodeStateForceMaxAlphaMask = (this.nodeStateForceMaxAlphaMask & (~bit)) >>> 0;
      }
    }
  }

  setNodeNoStateStyle(style = {}) {
    if (style.sizeMul != null) this.nodeNoStateScale[0] = Number(style.sizeMul);
    if (style.opacityMul != null) this.nodeNoStateScale[1] = Number(style.opacityMul);
    if (style.outlineMul != null) this.nodeNoStateScale[2] = Number(style.outlineMul);
    if (style.discard != null) this.nodeNoStateScale[3] = style.discard ? 1 : 0;
    if (style.colorMul != null) {
      const v = style.colorMul;
      this.nodeNoStateColorMul[0] = v[0] ?? this.nodeNoStateColorMul[0];
      this.nodeNoStateColorMul[1] = v[1] ?? this.nodeNoStateColorMul[1];
      this.nodeNoStateColorMul[2] = v[2] ?? this.nodeNoStateColorMul[2];
      this.nodeNoStateColorMul[3] = v[3] ?? this.nodeNoStateColorMul[3];
    }
    if (style.colorAdd != null) {
      const v = style.colorAdd;
      this.nodeNoStateColorAdd[0] = v[0] ?? this.nodeNoStateColorAdd[0];
      this.nodeNoStateColorAdd[1] = v[1] ?? this.nodeNoStateColorAdd[1];
      this.nodeNoStateColorAdd[2] = v[2] ?? this.nodeNoStateColorAdd[2];
      this.nodeNoStateColorAdd[3] = v[3] ?? this.nodeNoStateColorAdd[3];
    }
  }

  setEdgeStateStyle(slot, style = {}) {
    const index = Number(slot);
    if (!Number.isInteger(index) || index < 0 || index >= this.stateSlotCount) return;
    const o = index * 4;
    if (style.widthMul != null) this.edgeStateScale[o + 0] = Number(style.widthMul);
    if (style.opacityMul != null) this.edgeStateScale[o + 1] = Number(style.opacityMul);
    if (style.discard != null) {
      this.edgeStateScale[o + 3] = style.discard ? 1 : 0;
      const bit = 1 << index;
      this.edgeDiscardMask = (style.discard ? this.edgeDiscardMask | bit : this.edgeDiscardMask & ~bit) >>> 0;
    }
    if (style.colorMul != null) {
      const v = style.colorMul;
      this.edgeStateColorMul[o + 0] = v[0] ?? this.edgeStateColorMul[o + 0];
      this.edgeStateColorMul[o + 1] = v[1] ?? this.edgeStateColorMul[o + 1];
      this.edgeStateColorMul[o + 2] = v[2] ?? this.edgeStateColorMul[o + 2];
      this.edgeStateColorMul[o + 3] = v[3] ?? this.edgeStateColorMul[o + 3];
    }
    if (style.colorAdd != null) {
      const v = style.colorAdd;
      this.edgeStateColorAdd[o + 0] = v[0] ?? this.edgeStateColorAdd[o + 0];
      this.edgeStateColorAdd[o + 1] = v[1] ?? this.edgeStateColorAdd[o + 1];
      this.edgeStateColorAdd[o + 2] = v[2] ?? this.edgeStateColorAdd[o + 2];
      this.edgeStateColorAdd[o + 3] = v[3] ?? this.edgeStateColorAdd[o + 3];
    }
    if (style.forceMaxAlpha != null) {
      const bit = (1 << index) >>> 0;
      if (style.forceMaxAlpha) {
        this.edgeStateForceMaxAlphaMask = (this.edgeStateForceMaxAlphaMask | bit) >>> 0;
      } else {
        this.edgeStateForceMaxAlphaMask = (this.edgeStateForceMaxAlphaMask & (~bit)) >>> 0;
      }
    }
  }

  setEdgeNoStateStyle(style = {}) {
    if (style.widthMul != null) this.edgeNoStateScale[0] = Number(style.widthMul);
    if (style.opacityMul != null) this.edgeNoStateScale[1] = Number(style.opacityMul);
    if (style.discard != null) this.edgeNoStateScale[3] = style.discard ? 1 : 0;
    if (style.colorMul != null) {
      const v = style.colorMul;
      this.edgeNoStateColorMul[0] = v[0] ?? this.edgeNoStateColorMul[0];
      this.edgeNoStateColorMul[1] = v[1] ?? this.edgeNoStateColorMul[1];
      this.edgeNoStateColorMul[2] = v[2] ?? this.edgeNoStateColorMul[2];
      this.edgeNoStateColorMul[3] = v[3] ?? this.edgeNoStateColorMul[3];
    }
    if (style.colorAdd != null) {
      const v = style.colorAdd;
      this.edgeNoStateColorAdd[0] = v[0] ?? this.edgeNoStateColorAdd[0];
      this.edgeNoStateColorAdd[1] = v[1] ?? this.edgeNoStateColorAdd[1];
      this.edgeNoStateColorAdd[2] = v[2] ?? this.edgeNoStateColorAdd[2];
      this.edgeNoStateColorAdd[3] = v[3] ?? this.edgeNoStateColorAdd[3];
    }
  }

  setEdgeRenderingMode(mode) {
    if (mode === 'line' || mode === 'quad') {
      this.edgeRenderingMode = mode;
    }
  }

  get nodeDiscardEnabled() {
    return Boolean(this.nodeDiscardMask || (this.nodeNoStateStyleEnabled && this.nodeNoStateScale[3]) || this.nodeHoverScale[3]);
  }

  get edgeDiscardEnabled() {
    return Boolean(this.edgeDiscardMask || (this.edgeNoStateStyleEnabled && this.edgeNoStateScale[3]) || this.edgeHoverScale[3]);
  }

  getEffectiveEdgeRenderingMode() {
    if (this.activeEdgeRouting !== 'off' || Boolean(this.activeLoopMode) || (this.edgeDecoration ?? 'solid') !== 'solid') return 'quad';
    return this.edgeFastRendering || this.edgeAdaptiveFastRendering ? 'line' : this.edgeRenderingMode;
  }

  setEdgeFastRendering(enabled) {
    this.edgeFastRendering = enabled === true;
  }

  setAdaptiveEdgeFastRendering(enabled) {
    this.edgeAdaptiveFastRendering = enabled === true;
  }

  isFastEdgeRenderingActive() {
    return (this.edgeFastRendering === true || this.edgeAdaptiveFastRendering === true) && !this.edgeDiscardEnabled
      && !this.activeLoopMode && this.activeEdgeRouting === 'off' && (this.edgeDecoration ?? 'solid') === 'solid';
  }

  setEdgeTransparencyMode(mode) {
    this.edgeTransparencyMode = this.normalizeEdgeTransparencyMode(mode);
  }

  setPositionDelegate(delegate = null) {
    this.positionDelegate = delegate ?? null;
    return this;
  }

  setPositionInterpolationState(state = null) {
    const enabled = state?.enabled === true;
    const factor = Number.isFinite(state?.factor) ? Math.max(0, Math.min(1, Number(state.factor))) : 1;
    this.positionInterpolation = {
      enabled,
      factor,
      sourceVersion: Number.isFinite(state?.sourceVersion) ? Number(state.sourceVersion) : 0,
      sourceCount: Number.isFinite(state?.sourceCount) ? Math.max(0, Math.floor(Number(state.sourceCount))) : 0,
      sourceView: state?.sourceView ?? null,
      sourceWebGPUBuffer: state?.sourceWebGPUBuffer ?? null,
      sourceWebGLTexture: state?.sourceWebGLTexture ?? null,
      sourceTextureMeta: state?.sourceTextureMeta ?? null,
    };
    return this;
  }

  getPositionInterpolationState() {
    return this.positionInterpolation ?? null;
  }

  preparePositionDelegateTopology(network, backendContext) {
    const delegate = this.positionDelegate;
    delegate?.prepareTopologyForBufferAccess?.({
      ...backendContext,
      network: delegate._context?.network ?? network,
      graphLayer: this,
    });
  }

  resolvePositionSourceOverride(network, backendContext = {}) {
    const delegate = this.positionDelegate;
    if (!delegate || !network) return null;
    const delegateNetwork = delegate?._context?.network ?? network;

    const context = {
      network: delegateNetwork,
      graphLayer: this,
      backend: backendContext.backend ?? null,
      device: backendContext.device ?? null,
      gl: backendContext.gl ?? null,
    };

    const ensureSynchronized = (reason = 'delegate-access') => {
      if (typeof delegate.ensureSynchronized !== 'function') return;
      try {
        delegate.ensureSynchronized({ ...context, reason });
      } catch (error) {
        console.warn('GraphLayer: position delegate synchronization failed', error);
      }
    };

    const pickValue = (...fns) => {
      for (const fn of fns) {
        if (typeof fn !== 'function') continue;
        ensureSynchronized(`before:${fn.name || 'callback'}`);
        try {
          const value = fn.call(delegate, context);
          if (value != null) return value;
        } catch (error) {
          console.warn('GraphLayer: position delegate callback failed', error);
        }
      }
      return null;
    };

    ensureSynchronized('resolve-position-override');
    const gpuShared = pickValue(delegate.getGpuPositionResource, delegate.getPositionResource);
    const webgpuRaw = pickValue(delegate.getWebGPUPositionBuffer);
    const webglRaw = pickValue(delegate.getWebGLPositionTexture);
    const versionRaw = pickValue(delegate.getVersion);
    const hasGpuResource = Boolean(gpuShared || webgpuRaw || webglRaw);
    const view = hasGpuResource
      ? null
      : pickValue(delegate.getNodePositionView, delegate.getPositionView);

    const normalizeBuffer = (raw) => {
      if (!raw) return null;
      if (raw.buffer) return raw.buffer;
      return raw;
    };

    const normalizeTexture = (raw) => {
      if (!raw) return null;
      if (raw.texture) return raw.texture;
      return raw;
    };

    const version =
      Number.isFinite(versionRaw)
        ? Number(versionRaw)
        : (Number.isFinite(delegate.version) ? Number(delegate.version) : 0);
    const countFromView = view && Number.isFinite(view.length)
      ? Math.floor((view.length ?? 0) / 3)
      : 0;
    const countFromActiveIndices = (() => {
      try {
        return Math.max(0, Math.floor(Number(network?.nodeCount ?? 0)));
      } catch (_) {
        return 0;
      }
    })();
    const count = Number.isFinite(gpuShared?.count)
      ? Math.max(0, Math.floor(Number(gpuShared.count)))
      : (Number.isFinite(webgpuRaw?.count)
        ? Math.max(0, Math.floor(Number(webgpuRaw.count)))
        : (Number.isFinite(webglRaw?.count)
          ? Math.max(0, Math.floor(Number(webglRaw.count)))
          : (countFromView || countFromActiveIndices)));
    const webgpuBuffer = normalizeBuffer(webgpuRaw) ?? normalizeBuffer(gpuShared);
    const webglTexture = normalizeTexture(webglRaw) ?? normalizeTexture(gpuShared);
    const webglTextureVersion = Number.isFinite(webglRaw?.version)
      ? Number(webglRaw.version)
      : (Number.isFinite(gpuShared?.version) ? Number(gpuShared.version) : version);
    const webglTextureCount = Number.isFinite(webglRaw?.count)
      ? Math.max(0, Math.floor(Number(webglRaw.count)))
      : count;
    const webglTextureMeta = webglRaw?.meta ?? null;
    let readPositionsById = null;
    let readPositionsByIdSync = null;
    let sparseReadbackMode = null;
    if (typeof delegate.snapshotNodePositionsById === 'function') {
      readPositionsById = async (nodeIds, options = {}) => {
        const result = await delegate.snapshotNodePositionsById(context, nodeIds, options);
        if (result instanceof Float32Array) {
          return { positions: result, version, source: 'delegate-sparse' };
        }
        return result ?? { positions: null, version, source: 'delegate-sparse' };
      };
      sparseReadbackMode = 'delegate-sparse';
      if (typeof delegate.snapshotNodePositionsByIdSync === 'function') {
        readPositionsByIdSync = (nodeIds, options = {}) => (
          delegate.snapshotNodePositionsByIdSync(context, nodeIds, options)
        );
      }
    } else if (!hasGpuResource && (
      typeof delegate.getNodePositionView === 'function'
      || typeof delegate.getPositionView === 'function'
    )) {
      readPositionsById = (nodeIds, options = {}) => {
        const out = this._resolveSparsePositionOutput(options.out, nodeIds.length * 3);
        const currentView = pickValue(delegate.getNodePositionView, delegate.getPositionView);
        const currentCapacity = Math.floor((currentView?.length ?? 0) / 3);
        this._copySparsePositionsFromView(currentView, nodeIds, currentCapacity, out);
        return {
          positions: currentView ? out : null,
          version: Number.isFinite(delegate.version) ? Number(delegate.version) : version,
          nodeCapacity: currentCapacity,
          source: 'delegate-cpu-sparse',
        };
      };
      sparseReadbackMode = 'delegate-cpu-sparse';
    }

    if (!view && !webgpuBuffer && !webglTexture) return null;
    return {
      view: view ?? null,
      version,
      count,
      webgpuBuffer: webgpuBuffer ?? null,
      webglTexture: webglTexture ?? null,
      webglTextureVersion,
      webglTextureCount,
      webglTextureMeta,
      readPositionsById,
      readPositionsByIdSync,
      sparseReadbackMode,
    };
  }
}
