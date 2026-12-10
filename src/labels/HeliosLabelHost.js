import { AttributeType } from 'helios-network';
import { labelStateSemanticBand } from './labelTypes.js';
import {
  DEFAULT_NODE_OUTLINE_WIDTH,
  DEFAULT_NODE_SIZE,
  VISUAL_ATTRIBUTE_NAMES,
} from '../pipeline/constants.js';

const {
  NODE_POSITION_ATTRIBUTE,
  NODE_SIZE_ATTRIBUTE,
  NODE_STATE_ATTRIBUTE,
  NODE_OUTLINE_WIDTH_ATTRIBUTE,
} = VISUAL_ATTRIBUTE_NAMES;

const INTEGER_LIKE_TYPES = new Set([
  AttributeType.Integer,
  AttributeType.UnsignedInteger,
  AttributeType.Category,
  AttributeType.BigInteger,
  AttributeType.UnsignedBigInteger,
]);

const DEFAULT_FALLBACK_SOURCES = Object.freeze(['Label', 'Name', '$id']);
const GRAPH_POSITION_FALLBACK_REASONS = new Set([
  'no-rendered-position-provider',
  'interpolation-source-unavailable',
  'target-read-unavailable',
  'unsupported-backend',
]);
const CAMERA_INTERACTION_IDLE_MS = 120;

function nextVersion(value) {
  const current = Number.isFinite(value) ? Number(value) : 0;
  return current >= Number.MAX_SAFE_INTEGER - 1 ? 1 : current + 1;
}

function safeCall(callback, fallback = null) {
  try {
    const value = callback();
    return value == null ? fallback : value;
  } catch (_) {
    return fallback;
  }
}

function finite(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function copyMatrix(value) {
  if (!value || value.length < 16) return null;
  const copy = new Float32Array(16);
  for (let i = 0; i < 16; i += 1) copy[i] = finite(value[i], 0);
  return copy;
}

function copyVector(value, fallback) {
  if (!value || value.length < fallback.length) return new Float32Array(fallback);
  const copy = new Float32Array(fallback.length);
  for (let i = 0; i < fallback.length; i += 1) copy[i] = finite(value[i], fallback[i]);
  return copy;
}

function matrixSignature(matrix, viewport, mode, projection) {
  if (!matrix) return 'invalid';
  const parts = [
    Math.floor(finite(viewport?.width, 0)),
    Math.floor(finite(viewport?.height, 0)),
    mode ?? '',
    projection ?? '',
  ];
  for (let i = 0; i < 16; i += 1) parts.push(Math.round(finite(matrix[i], 0) * 100000));
  return parts.join('|');
}

function copyUintIds(values, maxCount = Number.MAX_SAFE_INTEGER) {
  if (!values || !Number.isFinite(values.length)) return new Uint32Array(0);
  const count = Math.min(values.length, Math.max(0, Math.floor(maxCount)));
  const out = new Uint32Array(count);
  for (let i = 0; i < count; i += 1) out[i] = Number(values[i]) >>> 0;
  return out;
}

function stateStyleSnapshot(layer) {
  const copy = (value) => (value && Number.isFinite(value.length) ? new Float32Array(value) : new Float32Array(0));
  return {
    nodeSizeBase: finite(layer?.nodeSizeBase, 0),
    nodeSizeScale: finite(layer?.nodeSizeScale, 1),
    nodeOutlineWidthBase: finite(layer?.nodeOutlineWidthBase, 0),
    nodeOutlineWidthScale: finite(layer?.nodeOutlineWidthScale, 0),
    semanticZoomExponent: Math.max(0, finite(layer?.semanticZoomExponent, 0)),
    stateSlotCount: Math.max(0, Math.floor(finite(layer?.stateSlotCount, 0))),
    nodeStateScale: copy(layer?.nodeStateScale),
    nodeNoStateScale: copy(layer?.nodeNoStateScale),
  };
}

function styleSignature(style) {
  const parts = [
    style.nodeSizeBase,
    style.nodeSizeScale,
    style.nodeOutlineWidthBase,
    style.nodeOutlineWidthScale,
    style.semanticZoomExponent,
    style.stateSlotCount,
  ];
  for (const value of style.nodeNoStateScale) parts.push(finite(value, 0));
  for (const value of style.nodeStateScale) parts.push(finite(value, 0));
  return parts.join('|');
}

function resolveStateScale(state, style) {
  const raw = Number(state ?? 0) >>> 0;
  const noState = style?.nodeNoStateScale;
  const stateScale = style?.nodeStateScale;
  if (raw === 0) {
    return {
      sizeMul: finite(noState?.[0], 1),
      outlineMul: finite(noState?.[2], 1),
      discard: finite(noState?.[3], 0) !== 0,
    };
  }
  let sizeMul = 1;
  let outlineMul = 1;
  let discard = false;
  const slots = Math.min(32, Math.max(0, style?.stateSlotCount ?? 0));
  for (let slot = 0; slot < slots; slot += 1) {
    if ((raw & ((1 << slot) >>> 0)) === 0) continue;
    const offset = slot * 4;
    sizeMul *= finite(stateScale?.[offset], 1);
    outlineMul *= finite(stateScale?.[offset + 2], 1);
    discard ||= finite(stateScale?.[offset + 3], 0) !== 0;
  }
  return { sizeMul, outlineMul, discard };
}

/**
 * Narrow adapter between the behavior-owned label system and Helios internals.
 * This is the only new label module allowed to retain a Helios reference.
 */
export class HeliosLabelHost {
  constructor(helios) {
    if (!helios) throw new Error('HeliosLabelHost requires a Helios instance');
    this.helios = helios;
    this.scheduler = helios.scheduler ?? null;
    this._identityEpoch = 0;
    this._networkRef = null;
    this._topologyNodeVersion = null;
    this._cameraVersion = 0;
    this._cameraSignature = '';
    this._styleVersion = 0;
    this._styleSignature = '';
    this._positionSourceRef = null;
    this._positionSourceVersion = 0;
    this._positionSourceRevision = null;
    this._sourceNameCache = { network: null, key: '', names: ['$id'] };
    this._categoryLabelCache = { network: null, entries: new Map() };
    this._prioritySample = null;
    this._rendererGeneration = finite(helios._rendererGeneration, 0);
    this._deviceGeneration = finite(helios._deviceGeneration, 0);
    this._rendererReady = Boolean(helios.renderer);
    this._destroyed = false;
    this._refreshIdentity();
  }

  destroy() {
    this._destroyed = true;
    this._prioritySample = null;
    this._positionSourceRef = null;
    this.helios = null;
    this.scheduler = null;
    this._sourceNameCache = { network: null, key: '', names: ['$id'] };
    this._categoryLabelCache = { network: null, entries: new Map() };
  }

  get svgLayer() {
    return this.helios?.layers?.svg ?? null;
  }

  isManualRendering() {
    return this.helios?.manualRendering === true;
  }

  isRendererReady() {
    return this._rendererReady && Boolean(this.helios?.renderer);
  }

  handleRendererWillChange(detail = {}) {
    this._rendererReady = false;
    this._rendererGeneration = finite(detail.rendererGeneration, this._rendererGeneration);
    this._deviceGeneration = finite(detail.deviceGeneration, this._deviceGeneration);
  }

  handleRendererChanged(detail = {}) {
    this._rendererReady = Boolean(this.helios?.renderer);
    this._rendererGeneration = finite(
      detail.rendererGeneration,
      finite(this.helios?._rendererGeneration, this._rendererGeneration),
    );
    this._deviceGeneration = finite(
      detail.deviceGeneration,
      finite(this.helios?._deviceGeneration, this._deviceGeneration),
    );
  }

  handleNetworkReplaced() {
    this._identityEpoch = nextVersion(this._identityEpoch);
    this._networkRef = this.helios?.network ?? null;
    this._topologyNodeVersion = this._readTopologyVersion(this._networkRef);
    this._sourceNameCache = { network: null, key: '', names: ['$id'] };
    this._categoryLabelCache = { network: null, entries: new Map() };
  }

  requestRender() {
    this.scheduler?.requestRender?.();
  }

  getIdentityEpoch() {
    this._refreshIdentity();
    return this._identityEpoch;
  }

  getPointerScreenPoint() {
    const pointer = this.helios?._picking?.pointer ?? null;
    const x = Number(pointer?.x);
    const y = Number(pointer?.y);
    if (pointer?.inside !== true || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    return { x, y };
  }

  _getSelectedNodeSet() {
    const selection = this.helios?.behaviors?.get?.('selection') ?? this.helios?.behavior?.selection ?? null;
    return selection?.state?.selectedNodes ?? null;
  }

  getSelectedNodeIds(maxCount = Number.MAX_SAFE_INTEGER) {
    const selected = this._getSelectedNodeSet();
    if (!selected || typeof selected[Symbol.iterator] !== 'function') return new Uint32Array(0);
    const values = [];
    for (const raw of selected) {
      const id = Number(raw);
      if (!Number.isInteger(id) || id < 0) continue;
      values.push(id >>> 0);
      if (values.length >= maxCount) break;
    }
    values.sort((a, b) => a - b);
    return Uint32Array.from(values);
  }

  getActiveMembership(ids, { selectedOnly = false } = {}) {
    let requested = copyUintIds(ids, 4096);
    if (selectedOnly) {
      // Test only the bounded tracked IDs against the authoritative selection.
      // The capped candidate prefix is not the complete selection membership.
      const selected = this._getSelectedNodeSet();
      requested = requested.filter(id => selected?.has(id) === true);
    }
    const active = new Set();
    const network = this._getRenderNetwork();
    if (!network || !requested.length) return active;
    const direct = safeCall(() => network.hasNodeIndices?.(requested), null);
    if (direct && Number.isFinite(direct.length)) {
      for (let i = 0; i < requested.length; i += 1) {
        if (direct[i] === true || direct[i] === 1) active.add(requested[i]);
      }
      return active;
    }
    const run = () => {
      const nodeIds = network.nodeIndices ?? null;
      if (!nodeIds) return;
      const wanted = new Set(requested);
      for (let i = 0; i < nodeIds.length && wanted.size; i += 1) {
        const id = Number(nodeIds[i]) >>> 0;
        if (!wanted.has(id)) continue;
        active.add(id);
        wanted.delete(id);
      }
    };
    if (typeof network.withBufferAccess === 'function') network.withBufferAccess(run, { nodeIndices: true });
    else run();
    return active;
  }

  getLabelRenderResources(frameId = null) {
    const layer = this.helios?.renderer?.graphLayer ?? null;
    if (!layer) return null;
    if (typeof layer.getLabelRenderResources === 'function') {
      return layer.getLabelRenderResources({
        frameId,
        rendererGeneration: this._rendererGeneration,
        deviceGeneration: this._deviceGeneration,
        camera: this.helios?.renderer?.camera ?? null,
        logicalViewport: this.helios?.size ?? this.helios?.layers?.size ?? null,
      });
    }
    return null;
  }

  getLabelComputeDevice() {
    return this.helios?.renderer?.graphLayer?.getLabelComputeDevice?.() ?? null;
  }

  captureFrameSnapshot(config = {}, extra = {}) {
    this._refreshIdentity();
    const camera = this._captureCamera();
    const renderNetwork = this._getRenderNetwork();
    const topologyVersion = this._readTopologyVersion(renderNetwork);
    const style = stateStyleSnapshot(this.helios?.renderer?.graphLayer ?? null);
    const nextStyleSignature = styleSignature(style);
    if (nextStyleSignature !== this._styleSignature) {
      this._styleSignature = nextStyleSignature;
      this._styleVersion = nextVersion(this._styleVersion);
    }
    const position = this._resolvePositionInfo({ allowView: false });
    // Position revisions belong to their network/delegate. A new layout can
    // start at the same or a lower revision without recreating the renderer.
    const positionSourceRef = position.source === 'delegate'
      ? this.helios?._positionsConfig?.delegate : renderNetwork;
    if (positionSourceRef !== this._positionSourceRef
      || position.version < this._positionSourceRevision) {
      this._positionSourceVersion = nextVersion(this._positionSourceVersion);
      this._positionSourceRef = positionSourceRef;
    }
    this._positionSourceRevision = position.version;
    const selectedIds = config.mode === 'selected-only'
      ? this.getSelectedNodeIds(Math.max(0, Math.floor(config.maxVisible ?? 0)) * 16 + 256)
      : new Uint32Array(0);
    const selectedSetVersion = selectedIds.length
      ? selectedIds.reduce((hash, id) => (((hash * 16777619) ^ id) >>> 0), 2166136261)
      : 0;
    const labelTextVersion = this._resolveLabelSourceVersion(renderNetwork, config);
    const filterState = this.helios?.getGraphFilter?.() ?? null;
    const capturedAt = extra.capturedAt ?? this.scheduler?.now?.() ?? 0;
    const gesture = this.helios?._picking?.gesture ?? null;
    const wheelActive = Number.isFinite(gesture?.lastWheelAt)
      && capturedAt - gesture.lastWheelAt <= CAMERA_INTERACTION_IDLE_MS;
    const wheelQuietAt = wheelActive
      ? gesture.lastWheelAt + CAMERA_INTERACTION_IDLE_MS + 1
      : null;
    const lastManualCameraAt = Math.max(
      Number.isFinite(gesture?.lastManualCameraMoveAt)
        ? Number(gesture.lastManualCameraMoveAt)
        : Number.NEGATIVE_INFINITY,
      Number.isFinite(gesture?.lastWheelAt)
        ? Number(gesture.lastWheelAt)
        : Number.NEGATIVE_INFINITY,
    );
    const manualCameraRecent = Number.isFinite(lastManualCameraAt)
      && capturedAt - lastManualCameraAt <= CAMERA_INTERACTION_IDLE_MS;
    const cameraTransitionActive = this.helios?._cameraTransitionController?.active === true;
    const cameraTransitionVersion = finite(
      this.helios?._cameraTransitionController?.version,
      0,
    );
    return {
      requestId: extra.requestId ?? 0,
      capturedAt,
      frameId: extra.frameId ?? 0,
      rendererGeneration: this._rendererGeneration,
      deviceGeneration: this._deviceGeneration,
      identityEpoch: this._identityEpoch,
      topologyVersion,
      filterVersion: finite(filterState?.version, topologyVersion),
      positionVersion: position.version,
      positionSourceVersion: this._positionSourceVersion,
      cameraVersion: camera.version,
      viewportVersion: camera.version,
      cameraTransitionVersion,
      visibilityVersion: 0,
      semanticDataVersion: finite(safeCall(() => renderNetwork?.getNodeAttributeVersion?.(NODE_STATE_ATTRIBUTE), 0), 0),
      labelTextVersion,
      labelSourceVersion: finite(config.sourceVersion, 0),
      fontMetricsVersion: finite(extra.fontMetricsVersion, 0),
      styleVersion: this._styleVersion,
      selectionModeVersion: finite(extra.selectionModeVersion, 0),
      selectedSetVersion,
      focusSetVersion: finite(extra.focusSetVersion, 0),
      integratedForcedSetVersion: finite(extra.integratedForcedSetVersion, 0),
      configVersion: finite(extra.configVersion, 0),
      viewport: camera.viewport,
      viewProjection: camera.viewProjection,
      right: camera.right,
      forward: camera.forward,
      mode: camera.mode,
      projectionType: camera.projectionType,
      zoom: camera.zoom,
      distance: camera.distance,
      style,
      selectedIds,
      activeCount: Math.max(0, Math.floor(finite(renderNetwork?.nodeCount, 0))),
      backend: this.helios?.renderer?.device?.type ?? null,
      interaction: {
        cameraActive: Boolean(
          (gesture?.active && gesture?.cameraMoved)
          || cameraTransitionActive,
        ),
        manualCameraRecent,
        manualCameraQuietAt: manualCameraRecent
          ? lastManualCameraAt + CAMERA_INTERACTION_IDLE_MS + 1
          : null,
        lastManualCameraAt: Number.isFinite(lastManualCameraAt)
          ? lastManualCameraAt
          : null,
        cameraTransitionActive,
        layoutActive: this.scheduler?.getLayoutState?.() === 'running',
        pointerActive: Boolean(gesture?.active),
        wheelActive,
        wheelQuietAt,
        gestureDisplacementPx: gesture?.active
          ? Math.max(0, finite(gesture?.maxDisplacementPx, 0))
          : 0,
      },
    };
  }

  withCpuSceneSnapshot(config, callback, extra = {}) {
    if (typeof callback !== 'function') throw new TypeError('withCpuSceneSnapshot requires a callback');
    const renderNetwork = this._getRenderNetwork();
    if (!renderNetwork) return null;
    const frame = this.captureFrameSnapshot(config, extra);
    if (!frame.viewProjection) return null;
    // Allocate/resolve every WASM-side cache before acquiring any position or
    // attribute view. HeliosNetwork views may be invalidated by metadata/index
    // preparation when the WASM heap grows.
    if (config.mode !== 'selected-only' && typeof renderNetwork.withBufferAccess === 'function') {
      renderNetwork.withBufferAccess(() => {}, { nodeIndices: true });
    }
    const attributeInfo = {
      positions: renderNetwork.getNodeAttributeInfo?.(NODE_POSITION_ATTRIBUTE) ?? null,
      sizes: renderNetwork.getNodeAttributeInfo?.(NODE_SIZE_ATTRIBUTE) ?? null,
      outlines: renderNetwork.getNodeAttributeInfo?.(NODE_OUTLINE_WIDTH_ATTRIBUTE) ?? null,
      states: renderNetwork.getNodeAttributeInfo?.(NODE_STATE_ATTRIBUTE) ?? null,
    };
    const positionInfo = this._resolvePositionInfo({ allowView: true });
    if (this.helios?._positionsConfig?.source === 'delegate' && !positionInfo.view) return null;
    const interpolation = this.helios?.renderer?.graphLayer?.getPositionInterpolationState?.()
      ?? this.helios?.renderer?.graphLayer?.positionInterpolation
      ?? null;
    const run = () => {
      const ids = config.mode === 'selected-only'
        ? frame.selectedIds
        : (renderNetwork.nodeIndices ?? null);
      if (!ids || !Number.isFinite(ids.length)) return null;
      const positions = positionInfo.view
        ?? (attributeInfo.positions
          ? renderNetwork.getNodeAttributeBuffer?.(NODE_POSITION_ATTRIBUTE)?.view
          : null)
        ?? null;
      if (!positions) return null;
      const sizes = attributeInfo.sizes
        ? (renderNetwork.getNodeAttributeBuffer?.(NODE_SIZE_ATTRIBUTE)?.view ?? null)
        : null;
      const outlines = attributeInfo.outlines
        ? (renderNetwork.getNodeAttributeBuffer?.(NODE_OUTLINE_WIDTH_ATTRIBUTE)?.view ?? null)
        : null;
      const states = attributeInfo.states
        ? (renderNetwork.getNodeAttributeBuffer?.(NODE_STATE_ATTRIBUTE)?.view ?? null)
        : null;
      return callback({
        ...frame,
        ids,
        positions,
        positionAddressing: 'node-id',
        positionStride: 3,
        positionVersion: positionInfo.version,
        sourcePositions: interpolation?.enabled === true ? (interpolation.sourceView ?? null) : null,
        sourcePositionVersion: finite(interpolation?.sourceVersion, 0),
        interpolationEnabled: interpolation?.enabled === true,
        interpolationFactor: interpolation?.enabled === true ? Math.max(0, Math.min(1, finite(interpolation.factor, 1))) : 1,
        sizes,
        outlines,
        states,
        defaultNodeSize: DEFAULT_NODE_SIZE,
        defaultNodeOutlineWidth: DEFAULT_NODE_OUTLINE_WIDTH,
        resolveStateScale: (state) => resolveStateScale(state, frame.style),
      });
    };
    if (typeof renderNetwork.withBufferAccess === 'function') {
      return renderNetwork.withBufferAccess(run);
    }
    return run();
  }

  async requestTransientCpuScene(config, extra = {}) {
    // GPU-backed scenes must never require a full position snapshot. Select a
    // deterministic, evenly distributed active-ID sample first, then gather
    // only those rendered positions through the graph layer's bounded sparse
    // provider. The production GPU reducer can replace this fallback without
    // changing the downstream canonical contract.
    const requestedMax = Math.max(0, Math.floor(finite(extra.maxNodes, 4096)));
    const maxNodes = Math.min(4096, requestedMax);
    const renderNetwork = this._getRenderNetwork();
    if (!renderNetwork || maxNodes === 0) return null;
    const frame = this.captureFrameSnapshot(config, extra);
    let ids = new Uint32Array(0);
    let sizes = null;
    let outlines = null;
    let states = null;
    // Resolve all optional WASM metadata before borrowing the active-ID view.
    // The sampled JS arrays below remain bounded by maxNodes.
    if (config.mode !== 'selected-only' && typeof renderNetwork.withBufferAccess === 'function') {
      renderNetwork.withBufferAccess(() => {}, { nodeIndices: true });
    }
    const visualInfo = {
      sizes: renderNetwork.getNodeAttributeInfo?.(NODE_SIZE_ATTRIBUTE) ?? null,
      outlines: renderNetwork.getNodeAttributeInfo?.(NODE_OUTLINE_WIDTH_ATTRIBUTE) ?? null,
      states: renderNetwork.getNodeAttributeInfo?.(NODE_STATE_ATTRIBUTE) ?? null,
    };
    const copySample = () => {
      const sourceIds = config.mode === 'selected-only' ? frame.selectedIds : renderNetwork.nodeIndices;
      const sourceCount = Math.max(0, Math.floor(finite(sourceIds?.length, 0)));
      const count = Math.min(sourceCount, maxNodes);
      ids = new Uint32Array(count);
      sizes = new Float32Array(count);
      outlines = new Float32Array(count);
      states = new Uint32Array(count);
      sizes.fill(DEFAULT_NODE_SIZE);
      outlines.fill(DEFAULT_NODE_OUTLINE_WIDTH);
      const sizeView = visualInfo.sizes
        ? (renderNetwork.getNodeAttributeBuffer?.(NODE_SIZE_ATTRIBUTE)?.view ?? null)
        : null;
      const outlineView = visualInfo.outlines
        ? (renderNetwork.getNodeAttributeBuffer?.(NODE_OUTLINE_WIDTH_ATTRIBUTE)?.view ?? null)
        : null;
      const stateView = visualInfo.states
        ? (renderNetwork.getNodeAttributeBuffer?.(NODE_STATE_ATTRIBUTE)?.view ?? null)
        : null;
      let priorityIds = null;
      if (config.mode !== 'selected-only' && sourceCount > count && stateView) {
        const key = [frame.identityEpoch, frame.topologyVersion, frame.filterVersion, frame.semanticDataVersion, count].join(':');
        if (this._prioritySample?.key !== key) {
          // Only persistent state/topology changes require this scan. Keep both
          // tiers bounded; camera/layout updates reuse these IDs without it.
          const selected = [];
          const highlighted = [];
          for (let i = 0; i < sourceCount && selected.length < count; i += 1) {
            const id = Number(sourceIds[i]) >>> 0;
            const tier = labelStateSemanticBand(stateView[id]);
            if (tier === 2) selected.push(id);
            else if (tier === 1 && highlighted.length < count) highlighted.push(id);
          }
          this._prioritySample = { key, ids: selected.concat(highlighted).slice(0, count) };
        }
        priorityIds = this._prioritySample.ids;
      }
      const sampleIds = priorityIds?.length ? [...priorityIds] : null;
      if (sampleIds) {
        const seen = new Set(sampleIds);
        for (let i = 0; i < count && sampleIds.length < count; i += 1) {
          const id = Number(sourceIds[Math.floor(((i + 0.5) * sourceCount) / count)]) >>> 0;
          if (seen.has(id)) continue;
          seen.add(id);
          sampleIds.push(id);
        }
      }
      for (let i = 0; i < count; i += 1) {
        const sourceIndex = sourceCount <= count
          ? i
          : Math.min(sourceCount - 1, Math.floor(((i + 0.5) * sourceCount) / count));
        const id = sampleIds ? sampleIds[i] : Number(sourceIds[sourceIndex]) >>> 0;
        ids[i] = id;
        sizes[i] = finite(sizeView?.[id], DEFAULT_NODE_SIZE);
        outlines[i] = finite(outlineView?.[id], DEFAULT_NODE_OUTLINE_WIDTH);
        states[i] = Number(stateView?.[id] ?? 0) >>> 0;
      }
    };
    if (typeof renderNetwork.withBufferAccess === 'function') {
      renderNetwork.withBufferAccess(copySample);
    } else {
      copySample();
    }
    if (!ids.length) {
      return {
        ...frame,
        ids,
        positions: new Float32Array(0),
        positionAddressing: 'dense',
        positionStride: 3,
        sizes,
        outlines,
        states,
        denseVisuals: true,
      };
    }

    const graphLayer = this.helios?.renderer?.graphLayer ?? null;
    let result = null;
    const capabilities = graphLayer?.getRenderedPositionSnapshotCapabilities?.() ?? null;
    if (capabilities?.supported === true && ids.length <= finite(capabilities.maxIds, 0)) {
      result = await graphLayer.snapshotRenderedNodePositionsById(ids);
    }
    if (result?.supported !== true) {
      result = await this.helios?.snapshotNodePositions?.(ids);
    }
    const positions = result?.positions instanceof Float32Array
      ? result.positions
      : (result?.positions ? new Float32Array(result.positions) : null);
    if (!positions || positions.length < ids.length * 3) return null;
    const valid = result?.valid ?? null;
    if (valid) {
      for (let i = 0; i < ids.length; i += 1) {
        if (valid[i]) continue;
        const offset = i * 3;
        positions[offset] = Number.NaN;
        positions[offset + 1] = Number.NaN;
        positions[offset + 2] = Number.NaN;
      }
    }
    return {
      ...frame,
      ids,
      positions,
      positionAddressing: 'dense',
      positionStride: 3,
      positionVersion: finite(result?.positionVersion ?? result?.version, frame.positionVersion),
      interpolationEnabled: false,
      interpolationFactor: 1,
      sizes,
      outlines,
      states,
      denseVisuals: true,
      defaultNodeSize: DEFAULT_NODE_SIZE,
      defaultNodeOutlineWidth: DEFAULT_NODE_OUTLINE_WIDTH,
      resolveStateScale: (state) => resolveStateScale(state, frame.style),
      renderedPositionMetadata: result,
    };
  }


  resolveLabelTexts(ids, config = {}) {
    const renderNetwork = this._getRenderNetwork();
    const values = new Map();
    if (!renderNetwork || !ids?.length) return values;
    if (typeof config.source === 'function') {
      for (const raw of ids) {
        const id = Number(raw) >>> 0;
        const value = safeCall(() => config.source(id, renderNetwork), null);
        const text = value == null ? '' : String(value).trim();
        if (text) values.set(id, text);
      }
      return values;
    }

    const sourceNames = this._resolveSourceNames(renderNetwork, config.source, config.fallbackSources);
    const accessors = [];
    for (const name of sourceNames) {
      if (name === '$id') {
        accessors.push({ get: (id) => String(id) });
        continue;
      }
      const info = safeCall(() => renderNetwork.getNodeAttributeInfo?.(name), null);
      if (!info) continue;
      if (info.type === AttributeType.String) {
        accessors.push({
          get: (id) => safeCall(() => renderNetwork.getNodeStringAttribute?.(name, id), null),
        });
        continue;
      }
      if (!INTEGER_LIKE_TYPES.has(info.type)) continue;
      let categoryMap = null;
      if (info.type === AttributeType.Category) {
        categoryMap = this._resolveCategoryLabels(renderNetwork, name, info);
      } else if (this._categoryLabelCache.network === renderNetwork) {
        this._categoryLabelCache.entries.delete(name);
      }
      let copied = null;
      const read = () => {
        const view = renderNetwork.getNodeAttributeBuffer?.(name)?.view ?? null;
        copied = new Map();
        if (!view) return;
        for (const raw of ids) {
          const id = Number(raw) >>> 0;
          copied.set(id, view[id]);
        }
      };
      if (typeof renderNetwork.withBufferAccess === 'function') renderNetwork.withBufferAccess(read);
      else read();
      accessors.push({
        get: (id) => {
          const raw = copied?.get(id);
          if (raw == null) return null;
          if (typeof raw === 'bigint') return raw === 0n ? null : String(raw);
          if (!Number.isFinite(raw)) return null;
          return categoryMap?.get(Number(raw)) ?? String(Math.trunc(raw));
        },
      });
    }

    for (const raw of ids) {
      const id = Number(raw) >>> 0;
      for (const accessor of accessors) {
        const value = safeCall(() => accessor.get(id), null);
        const text = value == null ? '' : String(value).trim();
        if (!text) continue;
        values.set(id, text);
        break;
      }
    }
    return values;
  }

  async readRenderedPositionsById(ids, options = {}) {
    const requested = copyUintIds(ids, options.maxCount ?? 512);
    if (!requested.length) {
      return {
        ids: requested,
        positions: new Float32Array(0),
        valid: new Uint8Array(0),
        count: 0,
        validCount: 0,
        supported: true,
        approximate: false,
        renderedPositionPath: 'empty',
        rendererGeneration: this._rendererGeneration,
        deviceGeneration: this._deviceGeneration,
      };
    }
    const layer = this.helios?.renderer?.graphLayer ?? null;
    const graphReader = layer?.snapshotRenderedNodePositionsById;
    let graphFallbackReason = null;
    if (typeof graphReader === 'function') {
      const capabilities = safeCall(() => layer.getRenderedPositionSnapshotCapabilities?.(), null);
      if (capabilities?.supported === false && GRAPH_POSITION_FALLBACK_REASONS.has(capabilities.reason)) {
        graphFallbackReason = capabilities.reason;
      } else {
        let graphResult;
        try {
          graphResult = await graphReader.call(layer, requested, options);
        } catch (error) {
          return {
            ids: requested,
            positions: null,
            valid: null,
            count: requested.length,
            validCount: 0,
            supported: false,
            reason: 'graph-layer-read-failed',
            error,
            approximate: false,
            renderedPositionPath: 'graph-layer',
            rendererGeneration: this._rendererGeneration,
            deviceGeneration: this._deviceGeneration,
          };
        }
        if (graphResult?.supported === false) {
          if (GRAPH_POSITION_FALLBACK_REASONS.has(graphResult.reason)) {
            graphFallbackReason = graphResult.reason;
          } else {
            return {
              ...graphResult,
              ids: graphResult.ids ?? requested,
              renderedPositionPath: 'graph-layer',
              rendererGeneration: this._rendererGeneration,
              deviceGeneration: this._deviceGeneration,
            };
          }
        } else if (graphResult?.positions) {
          const positions = graphResult.positions instanceof Float32Array
            ? graphResult.positions
            : new Float32Array(graphResult.positions);
          const resultIds = graphResult.ids instanceof Uint32Array
            ? graphResult.ids
            : requested;
          const valid = graphResult.valid instanceof Uint8Array
            ? graphResult.valid
            : null;
          return {
            ...graphResult,
            ids: resultIds,
            positions,
            valid,
            count: Number.isFinite(graphResult.count) ? Number(graphResult.count) : resultIds.length,
            validCount: Number.isFinite(graphResult.validCount)
              ? Number(graphResult.validCount)
              : (valid ? valid.reduce((sum, entry) => sum + (entry ? 1 : 0), 0) : resultIds.length),
            supported: true,
            approximate: graphResult.approximate === true,
            renderedPositionPath: 'graph-layer',
            rendererGeneration: this._rendererGeneration,
            deviceGeneration: this._deviceGeneration,
          };
        } else {
          return {
            ...graphResult,
            ids: graphResult?.ids ?? requested,
            positions: null,
            valid: graphResult?.valid ?? null,
            count: Number.isFinite(graphResult?.count) ? Number(graphResult.count) : requested.length,
            validCount: Number.isFinite(graphResult?.validCount) ? Number(graphResult.validCount) : 0,
            supported: graphResult?.supported === true,
            reason: graphResult?.reason ?? 'graph-layer-result-missing-positions',
            approximate: false,
            renderedPositionPath: 'graph-layer',
            rendererGeneration: this._rendererGeneration,
            deviceGeneration: this._deviceGeneration,
          };
        }
      }
    } else {
      graphFallbackReason = 'no-rendered-position-provider';
    }

    return this._readRenderedPositionsFallback(requested, options, graphFallbackReason);
  }

  /**
   * Exact same-task sparse read for backends that expose one. This is kept
   * separate from the asynchronous fallback so callers never accidentally
   * treat a Promise or an old cache entry as current rendered geometry.
   */
  readRenderedPositionsByIdSync(ids, options = {}) {
    const requested = copyUintIds(ids, options.maxCount ?? 512);
    const layer = this.helios?.renderer?.graphLayer ?? null;
    const graphReader = layer?.snapshotRenderedNodePositionsByIdSync;
    if (typeof graphReader !== 'function') return null;
    let graphResult;
    try {
      graphResult = graphReader.call(layer, requested, options);
    } catch (_) {
      return null;
    }
    if (!graphResult?.positions) return null;
    const resultIds = graphResult.ids instanceof Uint32Array
      ? graphResult.ids
      : requested;
    const positions = graphResult.positions instanceof Float32Array
      ? graphResult.positions
      : new Float32Array(graphResult.positions);
    const valid = graphResult.valid instanceof Uint8Array
      ? graphResult.valid
      : null;
    return {
      ...graphResult,
      ids: resultIds,
      positions,
      valid,
      count: Number.isFinite(graphResult.count) ? Number(graphResult.count) : resultIds.length,
      validCount: Number.isFinite(graphResult.validCount)
        ? Number(graphResult.validCount)
        : (valid ? valid.reduce((sum, entry) => sum + (entry ? 1 : 0), 0) : resultIds.length),
      supported: true,
      approximate: graphResult.approximate === true,
      renderedPositionPath: 'graph-layer-sync',
      rendererGeneration: this._rendererGeneration,
      deviceGeneration: this._deviceGeneration,
    };
  }

  async _readRenderedPositionsFallback(requested, options = {}, graphFallbackReason = null) {
    const result = await this.helios?.snapshotNodePositions?.(requested, options);
    if (!result?.positions) {
      return {
        ...result,
        ids: requested,
        positions: null,
        valid: null,
        count: requested.length,
        validCount: 0,
        supported: false,
        reason: result?.reason ?? 'fallback-read-unavailable',
        approximate: false,
        renderedPositionPath: 'helios-snapshot-fallback',
        fallbackReason: graphFallbackReason,
        rendererGeneration: this._rendererGeneration,
        deviceGeneration: this._deviceGeneration,
      };
    }
    const positions = result.positions instanceof Float32Array
      ? result.positions
      : new Float32Array(result.positions);
    const interpolation = this.helios?.renderer?.graphLayer?.getPositionInterpolationState?.()
      ?? this.helios?.renderer?.graphLayer?.positionInterpolation
      ?? null;
    const active = this.getActiveMembership(requested);
    const valid = new Uint8Array(requested.length);
    const refreshValidity = () => {
      let validCount = 0;
      for (let i = 0; i < requested.length; i += 1) {
        const offset = i * 3;
        const readable = active.has(requested[i])
          && offset + 2 < positions.length
          && Number.isFinite(Number(positions[offset]))
          && Number.isFinite(Number(positions[offset + 1]))
          && Number.isFinite(Number(positions[offset + 2]));
        if (!readable) {
          if (offset + 2 < positions.length) {
            positions[offset] = 0;
            positions[offset + 1] = 0;
            positions[offset + 2] = 0;
          }
          continue;
        }
        valid[i] = 1;
        validCount += 1;
      }
      return validCount;
    };
    if (interpolation?.enabled !== true || finite(interpolation.factor, 1) >= 0.999999) {
      const validCount = refreshValidity();
      return {
        ...result,
        ids: requested,
        positions,
        valid,
        count: requested.length,
        validCount,
        supported: true,
        approximate: false,
        interpolationFactor: 1,
        renderedPositionPath: 'helios-snapshot-fallback',
        fallbackReason: graphFallbackReason,
        rendererGeneration: this._rendererGeneration,
        deviceGeneration: this._deviceGeneration,
      };
    }
    const sourceView = interpolation.sourceView ?? null;
    if (!sourceView) {
      const validCount = refreshValidity();
      return {
        ...result,
        ids: requested,
        positions,
        valid,
        count: requested.length,
        validCount,
        supported: true,
        approximate: true,
        interpolationFactor: finite(interpolation.factor, 1),
        renderedPositionPath: 'helios-snapshot-fallback',
        fallbackReason: graphFallbackReason,
        rendererGeneration: this._rendererGeneration,
        deviceGeneration: this._deviceGeneration,
      };
    }
    const factor = Math.max(0, Math.min(1, finite(interpolation.factor, 1)));
    for (let i = 0; i < requested.length; i += 1) {
      const id = requested[i];
      const sourceOffset = id * 3;
      const outOffset = i * 3;
      if (sourceOffset + 2 >= sourceView.length || outOffset + 2 >= positions.length) continue;
      positions[outOffset] = finite(sourceView[sourceOffset], positions[outOffset]) * (1 - factor) + positions[outOffset] * factor;
      positions[outOffset + 1] = finite(sourceView[sourceOffset + 1], positions[outOffset + 1]) * (1 - factor) + positions[outOffset + 1] * factor;
      positions[outOffset + 2] = finite(sourceView[sourceOffset + 2], positions[outOffset + 2]) * (1 - factor) + positions[outOffset + 2] * factor;
    }
    const validCount = refreshValidity();
    return {
      ...result,
      ids: requested,
      positions,
      valid,
      count: requested.length,
      validCount,
      supported: true,
      approximate: false,
      interpolationFactor: factor,
      renderedPositionPath: 'helios-snapshot-fallback',
      fallbackReason: graphFallbackReason,
      rendererGeneration: this._rendererGeneration,
      deviceGeneration: this._deviceGeneration,
    };
  }

  projectPositions(ids, positions, frameSnapshot, suppliedVisuals = null) {
    const out = new Map();
    const matrix = frameSnapshot?.viewProjection;
    const width = Math.max(1, finite(frameSnapshot?.viewport?.width, 1));
    const height = Math.max(1, finite(frameSnapshot?.viewport?.height, 1));
    if (!matrix || !positions) return out;
    // A caller already inside withCpuSceneSnapshot owns valid WASM-backed
    // visual views. Reuse them directly; asking for attribute metadata again
    // from inside buffer access is both unnecessary and forbidden. Standalone
    // sparse/GPU projection still takes the bounded O(B) copy path.
    const visuals = suppliedVisuals ?? this._copySparseNodeVisuals(ids);
    const visualsByNodeId = suppliedVisuals?.addressing === 'node-id';
    const right = frameSnapshot?.right ?? [1, 0, 0];
    const rightLength = Math.hypot(
      finite(right[0], 1),
      finite(right[1], 0),
      finite(right[2], 0),
    );
    const rightX = rightLength > 1e-8 ? finite(right[0], 1) / rightLength : 1;
    const rightY = rightLength > 1e-8 ? finite(right[1], 0) / rightLength : 0;
    const rightZ = rightLength > 1e-8 ? finite(right[2], 0) / rightLength : 0;
    const style = frameSnapshot?.style ?? {};
    const semanticScale = frameSnapshot?.mode === '2d'
      && finite(style.semanticZoomExponent, 0) > 0
      ? 1 / Math.pow(
          Math.max(1e-3, finite(frameSnapshot?.zoom, 1)),
          finite(style.semanticZoomExponent, 0),
        )
      : 1;
    for (let i = 0; i < ids.length; i += 1) {
      const id = Number(ids[i]) >>> 0;
      const offset = i * 3;
      if (offset + 2 >= positions.length) break;
      const x = finite(positions[offset], NaN);
      const y = finite(positions[offset + 1], NaN);
      const z = finite(positions[offset + 2], NaN);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      const cx = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
      const cy = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
      const cz = matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14];
      const cw = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
      if (!Number.isFinite(cw) || Math.abs(cw) < 1e-12) {
        // Preserve the invalid observation so tracking cannot keep an old
        // visible rectangle when a resident crosses the camera plane.
        out.set(id, { id, worldX: x, worldY: y, worldZ: z,
          anchorX: NaN, anchorY: NaN, ndcZ: NaN, w: cw, hardInvalid: true });
        continue;
      }
      const invW = 1 / cw;
      const visualIndex = visualsByNodeId ? id : i;
      const stateScale = resolveStateScale(visuals.states?.[visualIndex], style);
      const diameter = Math.max(
        0,
        finite(style.nodeSizeBase, 0)
          + finite(style.nodeSizeScale, 1)
            * finite(visuals.sizes?.[visualIndex], DEFAULT_NODE_SIZE),
      ) * Math.max(0, stateScale.sizeMul) * semanticScale;
      const outline = Math.max(
        0,
        finite(style.nodeOutlineWidthBase, 0)
          + finite(style.nodeOutlineWidthScale, 0)
            * finite(visuals.outlines?.[visualIndex], DEFAULT_NODE_OUTLINE_WIDTH),
      ) * Math.max(0, stateScale.outlineMul) * semanticScale;
      const worldRadius = Math.max(0, (diameter + outline) * 0.5);
      const anchorX = (cx * invW * 0.5 + 0.5) * width;
      const anchorY = (1 - (cy * invW * 0.5 + 0.5)) * height;
      const edgeX = x + rightX * worldRadius;
      const edgeY = y + rightY * worldRadius;
      const edgeZ = z + rightZ * worldRadius;
      const edgeClipX = matrix[0] * edgeX + matrix[4] * edgeY + matrix[8] * edgeZ + matrix[12];
      const edgeClipY = matrix[1] * edgeX + matrix[5] * edgeY + matrix[9] * edgeZ + matrix[13];
      const edgeClipW = matrix[3] * edgeX + matrix[7] * edgeY + matrix[11] * edgeZ + matrix[15];
      let screenRadiusPx = 0;
      if (
        Number.isFinite(edgeClipX)
        && Number.isFinite(edgeClipY)
        && Number.isFinite(edgeClipW)
        && Math.abs(edgeClipW) >= 1e-12
      ) {
        const edgeInvW = 1 / edgeClipW;
        const edgeAnchorX = (edgeClipX * edgeInvW * 0.5 + 0.5) * width;
        const edgeAnchorY = (1 - (edgeClipY * edgeInvW * 0.5 + 0.5)) * height;
        screenRadiusPx = Math.hypot(edgeAnchorX - anchorX, edgeAnchorY - anchorY);
      }
      out.set(id, {
        id,
        worldX: x,
        worldY: y,
        worldZ: z,
        anchorX,
        anchorY,
        ndcZ: cz * invW,
        w: cw,
        screenRadiusPx,
        projectedAreaPx2: Math.PI * screenRadiusPx * screenRadiusPx,
        semanticBand: labelStateSemanticBand(visuals.states?.[visualIndex]),
        anchorInViewport: anchorX >= 0 && anchorX <= width && anchorY >= 0 && anchorY <= height,
        hardInvalid: cw <= 1e-6 || cz < -cw || cz > cw || stateScale.discard,
      });
    }
    return out;
  }

  _copySparseNodeVisuals(ids) {
    const count = Math.max(0, Math.floor(finite(ids?.length, 0)));
    const sizes = new Float32Array(count);
    const outlines = new Float32Array(count);
    const states = new Uint32Array(count);
    sizes.fill(DEFAULT_NODE_SIZE);
    outlines.fill(DEFAULT_NODE_OUTLINE_WIDTH);
    const network = this._getRenderNetwork();
    if (!network || count === 0) return { sizes, outlines, states };

    // Resolve allocation-prone WASM metadata before borrowing any views. Only
    // O(B) scalar values are copied, where B is the bounded resident/target
    // label set, so camera tracking never duplicates graph-scale attributes.
    const visualInfo = {
      sizes: network.getNodeAttributeInfo?.(NODE_SIZE_ATTRIBUTE) ?? null,
      outlines: network.getNodeAttributeInfo?.(NODE_OUTLINE_WIDTH_ATTRIBUTE) ?? null,
      states: network.getNodeAttributeInfo?.(NODE_STATE_ATTRIBUTE) ?? null,
    };
    const copy = () => {
      const sizeView = visualInfo.sizes
        ? (network.getNodeAttributeBuffer?.(NODE_SIZE_ATTRIBUTE)?.view ?? null)
        : null;
      const outlineView = visualInfo.outlines
        ? (network.getNodeAttributeBuffer?.(NODE_OUTLINE_WIDTH_ATTRIBUTE)?.view ?? null)
        : null;
      const stateView = visualInfo.states
        ? (network.getNodeAttributeBuffer?.(NODE_STATE_ATTRIBUTE)?.view ?? null)
        : null;
      for (let i = 0; i < count; i += 1) {
        const id = Number(ids[i]) >>> 0;
        sizes[i] = finite(sizeView?.[id], DEFAULT_NODE_SIZE);
        outlines[i] = finite(outlineView?.[id], DEFAULT_NODE_OUTLINE_WIDTH);
        states[i] = Number(stateView?.[id] ?? 0) >>> 0;
      }
    };
    if (typeof network.withBufferAccess === 'function') network.withBufferAccess(copy);
    else copy();
    return { sizes, outlines, states };
  }

  _getRenderNetwork() {
    return this.helios?._getRenderNetwork?.() ?? this.helios?.network ?? null;
  }

  _readTopologyVersion(network) {
    return finite(safeCall(() => network?.getTopologyVersions?.()?.node, 0), 0);
  }

  _refreshIdentity() {
    const network = this.helios?.network ?? null;
    const topology = this._readTopologyVersion(network);
    if (network !== this._networkRef || (this._topologyNodeVersion != null && topology !== this._topologyNodeVersion)) {
      this._identityEpoch = nextVersion(this._identityEpoch);
      this._sourceNameCache = { network: null, key: '', names: ['$id'] };
      if (network !== this._networkRef) {
        this._categoryLabelCache = { network: null, entries: new Map() };
      }
    }
    this._networkRef = network;
    this._topologyNodeVersion = topology;
  }

  _captureCamera() {
    const camera = this.helios?.renderer?.camera ?? null;
    const uniforms = safeCall(() => camera?.getUniforms?.(), null);
    const viewport = {
      width: Math.max(1, finite(uniforms?.viewport?.width, this.helios?.size?.width ?? 1)),
      height: Math.max(1, finite(uniforms?.viewport?.height, this.helios?.size?.height ?? 1)),
      pixelRatio: Math.max(1e-6, finite(uniforms?.viewport?.pixelRatio, globalThis.devicePixelRatio ?? 1)),
    };
    const viewProjection = copyMatrix(uniforms?.viewProjection);
    const signature = matrixSignature(viewProjection, viewport, uniforms?.mode, uniforms?.projectionType);
    if (signature !== this._cameraSignature) {
      this._cameraSignature = signature;
      this._cameraVersion = nextVersion(this._cameraVersion);
    }
    return {
      version: this._cameraVersion,
      viewport,
      viewProjection,
      right: copyVector(uniforms?.right, [1, 0, 0]),
      forward: copyVector(camera?.forward, [0, 0, -1]),
      mode: uniforms?.mode ?? camera?.mode ?? '2d',
      projectionType: uniforms?.projectionType ?? camera?.projection ?? 'orthographic',
      zoom: finite(camera?.zoom, 1),
      distance: Math.max(1e-6, finite(camera?.distance, 1)),
    };
  }

  _resolvePositionInfo(options = {}) {
    const config = this.helios?._positionsConfig ?? { source: 'network', delegate: null };
    if (config.source === 'delegate' && config.delegate) {
      const context = this.helios?._buildPositionDelegateContext?.({ reason: 'labels' }) ?? {};
      const delegate = config.delegate;
      const version = finite(safeCall(() => delegate.getVersion?.(context), delegate.version ?? 0), 0);
      let view = null;
      if (options.allowView === true) {
        view = safeCall(
          () => delegate.getNodePositionView?.(context) ?? delegate.getPositionView?.(context),
          null,
        );
      }
      return { source: 'delegate', version, view };
    }
    const network = this._getRenderNetwork();
    return {
      source: 'network',
      version: finite(safeCall(() => network?.getNodeAttributeVersion?.(NODE_POSITION_ATTRIBUTE), 0), 0),
      view: null,
    };
  }

  _resolveLabelSourceVersion(network, config) {
    if (!network) return 0;
    if (typeof config.source === 'function') return finite(config.sourceVersion, 0);
    let version = 0;
    for (const name of this._resolveSourceNames(network, config.source, config.fallbackSources)) {
      if (name === '$id') continue;
      version += finite(safeCall(() => network.getNodeAttributeVersion?.(name), 0), 0);
    }
    return version;
  }

  _resolveCategoryLabels(network, name, info) {
    if (this._categoryLabelCache.network !== network) {
      this._categoryLabelCache = { network, entries: new Map() };
    }
    const attributeIdentity = [
      String(name),
      Number(info?.type),
      Number(info?.dimension ?? 1),
      info?.complex === true ? 1 : 0,
    ].join('|');
    const version = safeCall(() => network.getNodeAttributeVersion?.(name), null);
    const cached = this._categoryLabelCache.entries.get(name);
    if (
      version != null
      && cached?.attributeIdentity === attributeIdentity
      && cached.version === version
    ) {
      return cached.labels;
    }

    const dictionary = safeCall(
      () => network.getNodeAttributeCategoryDictionary?.(name),
      null,
    );
    const labels = new Map();
    for (const entry of dictionary?.entries ?? []) {
      labels.set(Number(entry.id), String(entry.label));
    }
    if (version != null && dictionary) {
      this._categoryLabelCache.entries.set(name, {
        attributeIdentity,
        version,
        labels,
      });
    } else {
      this._categoryLabelCache.entries.delete(name);
    }
    return labels;
  }

  _resolveSourceNames(network, configuredSource, fallbackSources = DEFAULT_FALLBACK_SOURCES) {
    const configured = typeof configuredSource === 'string' ? configuredSource.trim() : configuredSource;
    if (typeof configured === 'string' && configured && configured.toLowerCase() !== 'auto') {
      return [configured, '$id'];
    }
    const topology = this._readTopologyVersion(network);
    const fallback = Array.isArray(fallbackSources) && fallbackSources.length
      ? fallbackSources
      : DEFAULT_FALLBACK_SOURCES;
    const key = `${topology}|${this.helios?._networkAttributeSchemaRevision ?? 0}|${fallback.join('\u0000')}`;
    if (this._sourceNameCache.network === network && this._sourceNameCache.key === key) {
      return this._sourceNameCache.names;
    }
    const names = safeCall(() => network.getNodeAttributeNames?.(), []) ?? [];
    const exact = new Set(Array.from(names));
    const lowered = new Map(Array.from(names, (name) => [String(name).toLowerCase(), name]));
    const resolved = [];
    for (const raw of fallback) {
      const name = String(raw ?? '').trim();
      if (!name) continue;
      if (name === '$id') resolved.push(name);
      else if (exact.has(name)) resolved.push(name);
      else if (lowered.has(name.toLowerCase())) resolved.push(lowered.get(name.toLowerCase()));
    }
    if (!resolved.includes('$id')) resolved.push('$id');
    this._sourceNameCache = { network, key, names: resolved };
    return resolved;
  }
}

export default HeliosLabelHost;
