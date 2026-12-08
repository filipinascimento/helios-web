import { NODE_SHAPES } from '../rendering/engine/shaders/nodeContour.js';
import { decorationBits, EDGE_DECORATION_MASK } from '../rendering/engine/shaders/edgeDecoration.js';
import { recordAttributeRange } from '../rendering/resources/AttributeUploadRanges.js';
import { AttributeType } from 'helios-network';
import { NODE_SHAPE_MASK, VISUAL_ATTRIBUTE_NAMES, DEFAULT_VISUALS, VISUAL_ATTRIBUTE_MAP } from './constants.js';
import { resolveEdgeMapperForNodeConstants } from './Mapper.js';

const {
  NODE_COLOR_ATTRIBUTE,
  NODE_POSITION_ATTRIBUTE,
  NODE_SIZE_ATTRIBUTE,
  NODE_RENDER_STYLE_ATTRIBUTE,
  NODE_STATE_ATTRIBUTE,
  NODE_OUTLINE_COLOR_ATTRIBUTE,
  NODE_OUTLINE_WIDTH_ATTRIBUTE,
  EDGE_COLOR_ATTRIBUTE,
  EDGE_OPACITY_ATTRIBUTE,
  EDGE_WIDTH_ATTRIBUTE,
  EDGE_STATE_ATTRIBUTE,
  EDGE_ENDPOINTS_SIZE_ATTRIBUTE,
} = VISUAL_ATTRIBUTE_NAMES;
const INDEX_ATTRIBUTE = '$index';

const {
  DEFAULT_EDGE_COLOR,
  DEFAULT_EDGE_OPACITY,
  DEFAULT_EDGE_WIDTH,
  DEFAULT_NODE_COLOR,
  DEFAULT_NODE_SIZE,
  DEFAULT_NODE_OUTLINE_COLOR,
  DEFAULT_NODE_OUTLINE_WIDTH,
} = DEFAULT_VISUALS;

const EDGE_CHANNEL_TO_ATTRIBUTE = {
  color: EDGE_COLOR_ATTRIBUTE,
  width: EDGE_WIDTH_ATTRIBUTE,
  opacity: EDGE_OPACITY_ATTRIBUTE,
  endpointSize: EDGE_ENDPOINTS_SIZE_ATTRIBUTE,
};

const EDGE_CHANNEL_DEFAULT_NODE_ATTRIBUTE = {
  color: NODE_COLOR_ATTRIBUTE,
  width: NODE_SIZE_ATTRIBUTE,
  opacity: NODE_SIZE_ATTRIBUTE,
  endpointSize: NODE_SIZE_ATTRIBUTE,
};

const LOW_DISCREPANCY_X = 0.7548776662466927;
const LOW_DISCREPANCY_Y = 0.5698402909980532;
const LOW_DISCREPANCY_Z = 0.4389596329181167;
const DEFAULT_SEED_SPREAD = 0.7;
const WARNING_KEYS_BY_OWNER = new WeakMap();

function warnOnce(owner, key, message, detail = undefined) {
  if (typeof console === 'undefined' || typeof console.warn !== 'function') return;
  const target = owner && (typeof owner === 'object' || typeof owner === 'function') ? owner : warnOnce;
  let keys = WARNING_KEYS_BY_OWNER.get(target);
  if (!keys) {
    keys = new Set();
    WARNING_KEYS_BY_OWNER.set(target, keys);
  }
  if (keys.has(key)) return;
  keys.add(key);
  if (detail === undefined) console.warn(message);
  else console.warn(message, detail);
}

function fract(value) {
  return value - Math.floor(value);
}

function normalizeEndpoints(value) {
  if (value === 'source' || value === 'from') return 'source';
  if (value === 'destination' || value === 'target' || value === 'to') return 'destination';
  return 'both';
}

function normalizeAttributeName(name) {
  if (typeof name !== 'string') return name;
  const trimmed = name.replace(/^@nodes?\./, '');
  return VISUAL_ATTRIBUTE_MAP[trimmed] ?? trimmed;
}

function validateAttribute(buffer, name, expected) {
  if (!buffer) {
    throw new Error(`Attribute ${name} is missing`);
  }
  if (typeof expected.dimension === 'number' && buffer.dimension !== expected.dimension) {
    throw new Error(
      `Attribute ${name} has dimension ${buffer.dimension ?? 'unknown'}, expected ${expected.dimension}`,
    );
  }
  if (typeof expected.type === 'number' && buffer.type != null && buffer.type !== expected.type) {
    throw new Error(`Attribute ${name} has type ${buffer.type}, expected ${expected.type}`);
  }
}

function attributeInfoMismatched(info, expected) {
  if (!info) return false;
  const dimensionMismatch =
    typeof expected.dimension === 'number' && info.dimension != null && info.dimension !== expected.dimension;
  const typeMismatch = typeof expected.type === 'number' && info.type != null && info.type !== expected.type;
  return dimensionMismatch || typeMismatch;
}

function expandAttributeData({ view, count, fromDimension, toDimension }) {
  const result = new Float32Array(count * toDimension);
  if (!view || !view.length || fromDimension <= 0 || toDimension <= 0) return result;
  const ratio = toDimension / fromDimension;
  const duplicateEach = Number.isInteger(ratio) && ratio === 2 ? 2 : 1;
  for (let i = 0; i < count; i += 1) {
    const baseFrom = i * fromDimension;
    const baseTo = i * toDimension;
    for (let k = 0; k < toDimension; k += 1) {
      if (duplicateEach === 2 && toDimension === fromDimension * 2) {
        const sourceIndex = baseFrom + Math.floor(k / 2);
        result[baseTo + k] = view[sourceIndex] ?? 0;
      } else {
        const sourceIndex = baseFrom + Math.min(k, fromDimension - 1);
        result[baseTo + k] = view[sourceIndex] ?? 0;
      }
    }
  }
  return result;
}

function computeSeedPosition(nodeId, nodeCount, bounds = {}) {
  const mode = bounds.mode === '3d' ? '3d' : '2d';
  const width = Math.max(1, Number(bounds.width) || 1);
  const height = Math.max(1, Number(bounds.height) || 1);
  const depth = Math.max(0, Number(bounds.depth) || 0);
  const side3D = mode === '3d' ? Math.max(width, height, depth, 1) : 1;
  const center = Array.isArray(bounds.center) ? bounds.center : [0, 0, 0];
  const cx = Number.isFinite(center[0]) ? center[0] : 0;
  const cy = Number.isFinite(center[1]) ? center[1] : 0;
  const cz = Number.isFinite(center[2]) ? center[2] : 0;
  const order = Math.max(0, Math.floor(Number(nodeId) || 0));
  const count = Math.max(1, Math.floor(Number(nodeCount) || 1));

  if (count <= 1) {
    return [cx, cy, cz];
  }

  const index = order + 0.5;
  const countOffset = fract(count * 0.1031);
  const xNorm = fract((index * LOW_DISCREPANCY_X) + countOffset);
  const yNorm = fract((index * LOW_DISCREPANCY_Y) + (countOffset * 0.5) + 0.33);
  const spreadX = (mode === '3d' ? side3D : width) * DEFAULT_SEED_SPREAD;
  const spreadY = (mode === '3d' ? side3D : height) * DEFAULT_SEED_SPREAD;

  if (mode === '3d') {
    const spreadZ = side3D * DEFAULT_SEED_SPREAD;
    const zNorm = fract((index * LOW_DISCREPANCY_Z) + (countOffset * 0.25) + 0.67);
    return [
      cx + ((xNorm - 0.5) * spreadX),
      cy + ((yNorm - 0.5) * spreadY),
      cz + ((zNorm - 0.5) * spreadZ),
    ];
  }

  return [
    cx + ((xNorm - 0.5) * spreadX),
    cy + ((yNorm - 0.5) * spreadY),
    cz,
  ];
}

/**
 * Ensures required visual attributes exist on the Helios network, seeds defaults,
 * and provides helpers to apply mappers into sparse buffers.
 */
export class VisualAttributes {
  /**
   * @param {import('helios-network').default} network
   */
  constructor(network, debug) {
    this.network = network;
    this.debug = debug;
    this.maxInitializedNodeId = -1;
    this._bufferAccessDepth = 0;
    this._pendingNodeAttributeBumps = new Set();
    this._pendingEdgeAttributeBumps = new Set();
    this._pendingAttributeRanges = new Map();
    this.ensureAttributes();
    this.seedMissingEdgeOpacity();
  }

  get nodePositions() {
    return this.getNodeAttributeView(NODE_POSITION_ATTRIBUTE);
  }

  get nodeColors() {
    return this.getNodeAttributeView(NODE_COLOR_ATTRIBUTE);
  }

  get nodeSizes() {
    return this.getNodeAttributeView(NODE_SIZE_ATTRIBUTE);
  }

  get nodeStates() {
    return this.getNodeAttributeView(NODE_STATE_ATTRIBUTE);
  }

  get nodeOutlineWidths() {
    return this.getNodeAttributeView(NODE_OUTLINE_WIDTH_ATTRIBUTE);
  }

  get nodeOutlineColors() {
    return this.getNodeAttributeView(NODE_OUTLINE_COLOR_ATTRIBUTE);
  }

  get edgeColors() {
    return this.getEdgeAttributeView(EDGE_COLOR_ATTRIBUTE);
  }

  get edgeWidths() {
    return this.getEdgeAttributeView(EDGE_WIDTH_ATTRIBUTE);
  }

  get edgeOpacities() {
    return this.getEdgeAttributeView(EDGE_OPACITY_ATTRIBUTE);
  }

  get edgeStates() {
    return this.getEdgeAttributeView(EDGE_STATE_ATTRIBUTE);
  }

  getNodeAttributeView(name) {
    if (!this.network) return null;
    return this.network.getNodeAttributeBuffer(name)?.view ?? null;
  }

  getEdgeAttributeView(name) {
    if (!this.network) return null;
    return this.network.getEdgeAttributeBuffer(name)?.view ?? null;
  }

  normalizeLookupName(name) {
    return VISUAL_ATTRIBUTE_MAP[name] ?? name;
  }

  prepareNodeAttributeLookups(names, { allowMissing = false } = {}) {
    const prepared = [];
    if (!names) return prepared;
    for (const entry of names) {
      const name = typeof entry === 'string' ? entry : entry?.name;
      if (!name) continue;
      const lookup = this.normalizeLookupName(name);
      if (lookup === INDEX_ATTRIBUTE) {
        prepared.push({ name, lookup, synthetic: 'index', dimension: 1 });
        continue;
      }
      const info = this.network?.getNodeAttributeInfo?.(lookup) ?? null;
      if (!info) {
        if (allowMissing) continue;
        throw new Error(`Unknown node attribute "${lookup}"`);
      }
      prepared.push({ name, lookup, info });
    }
    return prepared;
  }

  prepareEdgeAttributeLookups(names, { allowMissing = false } = {}) {
    const prepared = [];
    if (!names) return prepared;
    for (const entry of names) {
      const name = typeof entry === 'string' ? entry : entry?.name;
      if (!name) continue;
      const lookup = this.normalizeLookupName(name);
      if (lookup === INDEX_ATTRIBUTE) {
        prepared.push({ name, lookup, synthetic: 'index', dimension: 1 });
        continue;
      }
      const info = this.network?.getEdgeAttributeInfo?.(lookup) ?? null;
      if (!info) {
        if (allowMissing) continue;
        throw new Error(`Unknown edge attribute "${lookup}"`);
      }
      prepared.push({ name, lookup, info });
    }
    return prepared;
  }

  getPreparedNodeAttributeView(prepared, name) {
    const lookup = this.normalizeLookupName(name);
    if (lookup === INDEX_ATTRIBUTE) return null;
    if (!prepared?.some?.((entry) => entry?.lookup === lookup && entry?.synthetic !== 'index')) {
      return null;
    }
    return this.network.getNodeAttributeBuffer(lookup)?.view ?? null;
  }

  getPreparedEdgeAttributeView(prepared, name) {
    const lookup = this.normalizeLookupName(name);
    if (lookup === INDEX_ATTRIBUTE) return null;
    if (!prepared?.some?.((entry) => entry?.lookup === lookup && entry?.synthetic !== 'index')) {
      return null;
    }
    return this.network.getEdgeAttributeBuffer(lookup)?.view ?? null;
  }

  /**
   * When networks are populated before Helios is created, edge opacity buffers
   * start at zero which hides edges entirely. Seed a reasonable default for any
   * active edge that still has an uninitialized (zero/invalid) opacity.
   */
  seedMissingEdgeOpacity() {
    const preparedOpacity = this.prepareEdgeAttributeLookups([EDGE_OPACITY_ATTRIBUTE], { allowMissing: true });
    this.withBufferAccess(() => {
      const edgeIndices = this.network?.edgeIndices;
      if (!edgeIndices?.length) return;
      const opacities = this.getPreparedEdgeAttributeView(preparedOpacity, EDGE_OPACITY_ATTRIBUTE);
      if (!opacities) return;
      let touched = false;
      for (let i = 0; i < edgeIndices.length; i += 1) {
        const edgeId = edgeIndices[i];
        const offset = edgeId * 2;
        const a = opacities[offset];
        const b = opacities[offset + 1];
        const invalidA = !Number.isFinite(a) || a === 0;
        const invalidB = !Number.isFinite(b) || b === 0;
        if (invalidA && invalidB) {
          opacities[offset] = DEFAULT_EDGE_OPACITY;
          opacities[offset + 1] = DEFAULT_EDGE_OPACITY;
          touched = true;
        }
      }
      if (touched) {
        this.bumpEdgeAttributes(EDGE_OPACITY_ATTRIBUTE);
      }
    });
  }

  applyMappers({ nodeMapper, edgeMapper } = {}) {
    this.debug?.log('mapper', 'Applying mappers to visuals');
    const resolvedEdgeMapper =
      nodeMapper && edgeMapper
        ? resolveEdgeMapperForNodeConstants(edgeMapper, nodeMapper, { network: this.network, debug: this.debug })
        : edgeMapper;
    const visualConfig = this.buildVisualConstantConfig({ nodeMapper, edgeMapper: resolvedEdgeMapper });
    const releaseDecorationBits = this.network?.__heliosVisualConfig?.edge?.decoration?.writesState === true
      && visualConfig.edge.decoration?.value !== 'state-bits';
    this.ensureVisualAttributesForConfig({ nodeMapper, edgeMapper: resolvedEdgeMapper, visualConfig });
    this.setNetworkVisualConfig(visualConfig);
    if (nodeMapper) this.applyNodeMapper(nodeMapper, visualConfig);
    if (resolvedEdgeMapper || releaseDecorationBits) this.applyEdgeMapper(resolvedEdgeMapper, visualConfig, releaseDecorationBits);
    this.debug?.log('mapper', 'Finished applying mappers');
  }

  setNetworkVisualConfig(config) {
    if (!this.network) return;
    Object.defineProperty(this.network, '__heliosVisualConfig', {
      value: config,
      writable: true,
      configurable: true,
    });
  }

  buildVisualConstantConfig({ nodeMapper, edgeMapper } = {}) {
    const node = this.buildNodeConstantConfig(nodeMapper);
    return {
      node,
      edge: this.buildEdgeConstantConfig(edgeMapper, node),
    };
  }

  buildNodeConstantConfig(mapper) {
    const channels = mapper?.channels;
    const get = (name) => channels?.get?.(name);
    const normalizeNumber = (v) => (Number.isFinite(Number(v)) ? Number(v) : undefined);
    const normalizeRgba = (v) => (v != null ? this.toRgba(v) : undefined);

    const color = get('color');
    const size = get('size');
    const shape = get('shape');
    const outline = get('outline');
    const outlineColor = get('outlineColor');

    return {
      color: color?.type === 'constant' ? { mode: 'uniform', value: normalizeRgba(color.value) } : { mode: 'buffer' },
      shape: !shape ? null : (shape.type === 'constant' && !shape.rules?.length
        ? { mode: 'uniform', value: shape.value } : { mode: 'buffer' }),
      size: size?.type === 'constant' ? { mode: 'uniform', value: normalizeNumber(size.value) } : { mode: 'buffer' },
      outline: outline?.type === 'constant' ? { mode: 'uniform', value: normalizeNumber(outline.value) } : { mode: 'buffer' },
      outlineColor: outlineColor?.type === 'constant'
        ? { mode: 'uniform', value: normalizeRgba(outlineColor.value) }
        : { mode: 'buffer' },
    };
  }

  buildEdgeConstantConfig(mapper, nodeConfig = null) {
    const channels = mapper?.channels;
    const get = (name) => channels?.get?.(name);
    const normalizePair = (v) => {
      if (v == null) return undefined;
      const [a, b] = this.resolveEdgeScalarPair(v);
      if (!Number.isFinite(a) || !Number.isFinite(b)) return undefined;
      return [a, b];
    };
    const normalizeColorPair = (v) => {
      if (v == null) return undefined;
      const [start, end] = this.resolveEdgeColorPair(v);
      return [start, end];
    };

    const color = get('color');
    const width = get('width');
    const opacity = get('opacity');
    const endpointSize = get('endpointSize');
    const decoration = get('decoration');
    const directFlags = decoration?.type === 'passthrough' && decoration.attributes === EDGE_STATE_ATTRIBUTE
      && !decoration.rules?.length && !decoration.transform && !decoration.scale;
    const fixedDecoration = decoration?.type === 'constant' && !decoration.rules?.length;
    const nodeSizeFallback = nodeConfig?.size?.mode === 'uniform'
      ? normalizePair(nodeConfig?.size?.value)
      : undefined;
    const nodeSizeBufferFallback = Boolean(nodeConfig?.size && nodeConfig.size.mode !== 'uniform');

    const config = {
      color: color?.type === 'constant' ? { mode: 'uniform', value: normalizeColorPair(color.value) } : { mode: 'buffer' },
      width: width?.type === 'constant' ? { mode: 'uniform', value: normalizePair(width.value) } : { mode: 'buffer' },
      opacity: opacity?.type === 'constant'
        ? { mode: 'uniform', value: normalizePair(opacity.value) }
        : (opacity == null
          ? { mode: 'uniform', value: normalizePair(DEFAULT_EDGE_OPACITY) }
          : { mode: 'buffer' }),
      endpointSize: endpointSize?.type === 'constant'
        ? { mode: 'uniform', value: normalizePair(endpointSize.value) }
        : (endpointSize == null && nodeSizeFallback
          ? { mode: 'uniform', value: nodeSizeFallback }
          : (endpointSize == null && nodeSizeBufferFallback
            ? { mode: 'buffer', source: 'node', nodeAttribute: NODE_SIZE_ATTRIBUTE, endpoints: 'both', doubleWidth: true }
            : { mode: 'buffer' })),
    };
    if (decoration) {
      config.decoration = {
        value: fixedDecoration ? decoration.value : 'state-bits',
        writesState: !fixedDecoration && !directFlags,
      };
    }
    return this.augmentEdgeSourceConfig(config, mapper);
  }

  augmentEdgeSourceConfig(edgeConfig, mapper) {
    if (!edgeConfig) return edgeConfig;
    const passthroughs = typeof this.network?.getNodeToEdgePassthroughs === 'function'
      ? this.network.getNodeToEdgePassthroughs()
      : null;
    const passthroughMap = new Map();
    if (Array.isArray(passthroughs)) {
      for (const entry of passthroughs) {
        if (!entry?.edgeName) continue;
        passthroughMap.set(entry.edgeName, entry);
      }
    }

    const inferNodeAttributeFromConfig = (config) => {
      if (!config) return null;
      if (typeof config.nodeAttribute === 'string') {
        return normalizeAttributeName(config.nodeAttribute);
      }
      const attrs = config.attributes ?? config.from;
      const list = Array.isArray(attrs) ? attrs : (attrs ? [attrs] : []);
      for (const attr of list) {
        if (typeof attr !== 'string') continue;
        if (!/^@nodes?\\./.test(attr)) continue;
        return normalizeAttributeName(attr);
      }
      return null;
    };

    const inferNodeSourceFromMapper = (channelName) => {
      const channel = mapper?.channels?.get?.(channelName);
      if (!channel) return null;
      const type = channel.type ?? channel.mode;
      if (type !== 'passthrough' && type !== 'nodeToEdge' && type !== 'nodeAttribute') return null;
      return {
        source: 'node',
        endpoints: normalizeEndpoints(channel.endpoints ?? channel.endpoint),
        doubleWidth: channel.doubleWidth !== false,
        nodeAttribute: inferNodeAttributeFromConfig(channel),
      };
    };

    const channels = ['color', 'width', 'opacity', 'endpointSize'];
    for (const channelName of channels) {
      const entry = edgeConfig[channelName];
      if (!entry || typeof entry !== 'object') continue;
      const mode = entry.mode ?? 'buffer';
      if (mode === 'uniform') {
        entry.source = entry.source ?? 'uniform';
        continue;
      }
      const edgeAttr = EDGE_CHANNEL_TO_ATTRIBUTE[channelName];
      const passthrough = edgeAttr ? passthroughMap.get(edgeAttr) : null;
      if (passthrough) {
        entry.source = 'node';
        entry.nodeAttribute = passthrough.sourceName ?? entry.nodeAttribute;
        entry.endpoints = normalizeEndpoints(passthrough.endpoints);
        entry.doubleWidth = passthrough.doubleWidth !== false;
      } else {
        const inferred = inferNodeSourceFromMapper(channelName);
        if (inferred) {
          entry.source = inferred.source;
          entry.nodeAttribute = inferred.nodeAttribute ?? entry.nodeAttribute;
          entry.endpoints = inferred.endpoints;
          entry.doubleWidth = inferred.doubleWidth;
        } else if (!entry.source) {
          entry.source = 'edge';
        }
      }
      if (entry.source === 'node') {
        entry.endpoints = normalizeEndpoints(entry.endpoints);
        if (entry.doubleWidth == null) entry.doubleWidth = true;
        if (!entry.nodeAttribute) {
          entry.nodeAttribute = EDGE_CHANNEL_DEFAULT_NODE_ATTRIBUTE[channelName] ?? null;
        } else if (typeof entry.nodeAttribute === 'string') {
          entry.nodeAttribute = normalizeAttributeName(entry.nodeAttribute);
        }
      }
    }

    return edgeConfig;
  }

  applyNodeMapper(mapper, visualConfig) {
    if (!mapper?.channels?.size) return;
    const nodeCount = this.network?.nodeCount ?? 0;
    const nodeChannels = [...mapper.channels.keys()];
    const attributes = this.collectAttributeNames(mapper, 'node');
    const preparedInputNodeBuffers = this.prepareNodeAttributeLookups(attributes.node, { allowMissing: true });
    const preparedNodeVisualBuffers = this.prepareNodeAttributeLookups([
      NODE_POSITION_ATTRIBUTE,
      ...(visualConfig?.node?.color?.mode === 'uniform' ? [] : [NODE_COLOR_ATTRIBUTE]),
      ...(visualConfig?.node?.shape?.mode === 'buffer' ? [NODE_RENDER_STYLE_ATTRIBUTE] : []),
      ...(visualConfig?.node?.size?.mode === 'uniform' ? [] : [NODE_SIZE_ATTRIBUTE]),
      ...(visualConfig?.node?.outline?.mode === 'uniform' ? [] : [NODE_OUTLINE_WIDTH_ATTRIBUTE]),
      ...(visualConfig?.node?.outlineColor?.mode === 'uniform' ? [] : [NODE_OUTLINE_COLOR_ATTRIBUTE]),
    ]);
    this.debug?.log('mapper', 'Applying node mapper', {
      nodes: nodeCount,
      channels: mapper.channels.size,
      channelNames: nodeChannels,
    });
    for (const channel of nodeChannels) {
      this.debug?.log('mapper', 'Applying node channel start', {
        channel,
        nodes: nodeCount,
      });
    }
    this.withBufferAccess(() => {
      const nodeIndices = this.network?.nodeIndices;
      const buffers = this.resolveNodeAttributeBuffers(preparedInputNodeBuffers);
      const visuals = {
        color: this.getPreparedNodeAttributeView(preparedNodeVisualBuffers, NODE_COLOR_ATTRIBUTE),
        size: this.getPreparedNodeAttributeView(preparedNodeVisualBuffers, NODE_SIZE_ATTRIBUTE),
        outline: this.getPreparedNodeAttributeView(preparedNodeVisualBuffers, NODE_OUTLINE_WIDTH_ATTRIBUTE),
        outlineColor: this.getPreparedNodeAttributeView(preparedNodeVisualBuffers, NODE_OUTLINE_COLOR_ATTRIBUTE),
        position: this.getPreparedNodeAttributeView(preparedNodeVisualBuffers, NODE_POSITION_ATTRIBUTE),
      };
      const renderStyles = this.getPreparedNodeAttributeView(preparedNodeVisualBuffers, NODE_RENDER_STYLE_ATTRIBUTE);
      let firstShape = Infinity;
      let lastShape = -1;
      if (!nodeIndices?.length) return;
      for (let i = 0; i < nodeIndices.length; i += 1) {
        const nodeId = nodeIndices[i];
        const inputs = this.buildAttributeObject(buffers, nodeId);
        const mapped = mapper.mapItem({ attributes: inputs }, { index: nodeId });
        this.writeNodeVisuals(nodeId, mapped, visuals);
        if (renderStyles) {
          const index = Math.max(0, NODE_SHAPES.indexOf(mapped.shape));
          const word = renderStyles[nodeId];
          if ((word & NODE_SHAPE_MASK) !== index) {
            renderStyles[nodeId] = (word & ~NODE_SHAPE_MASK) | index;
            firstShape = Math.min(firstShape, nodeId);
            lastShape = Math.max(lastShape, nodeId);
          }
        }
      }

      if (lastShape >= 0) this._bumpAttributeRange('node', NODE_RENDER_STYLE_ATTRIBUTE, firstShape, lastShape + 1);
      const bumpNode = [NODE_POSITION_ATTRIBUTE];
      if (visuals.color) bumpNode.push(NODE_COLOR_ATTRIBUTE);
      if (visuals.size) bumpNode.push(NODE_SIZE_ATTRIBUTE);
      if (visuals.outline) bumpNode.push(NODE_OUTLINE_WIDTH_ATTRIBUTE);
      if (visuals.outlineColor) bumpNode.push(NODE_OUTLINE_COLOR_ATTRIBUTE);
      this.bumpNodeAttributes(...bumpNode);
    });
    for (const channel of nodeChannels) {
      this.debug?.log('mapper', 'Applying node channel finish', {
        channel,
        nodes: nodeCount,
      });
    }
    this.debug?.log('mapper', 'Node mapper applied', { nodes: nodeCount });
  }

  applyEdgeMapper(mapper, visualConfig, releaseDecorationBits = false) {
    if (!mapper?.channels?.size) {
      if (releaseDecorationBits) this.withBufferAccess(() => {
        const view = this.network.getEdgeAttributeBuffer(EDGE_STATE_ATTRIBUTE).view;
        for (const id of this.network.edgeIndices) {
          view[id] &= typeof view[id] === 'bigint' ? ~BigInt(EDGE_DECORATION_MASK) : ~EDGE_DECORATION_MASK;
        }
        this.bumpEdgeAttributes(EDGE_STATE_ATTRIBUTE);
      });
      return;
    }
    const edgeCount = this.network?.edgeCount ?? 0;
    const edgeChannels = [...mapper.channels.keys()];
    const attributes = this.collectAttributeNames(mapper, 'edge');
    const nodeToEdgeRegistrations = mapper?.nodeToEdgeRegistrations ?? new Set();
    const skipColor = nodeToEdgeRegistrations.has(EDGE_COLOR_ATTRIBUTE);
    const skipOpacity = nodeToEdgeRegistrations.has(EDGE_OPACITY_ATTRIBUTE);
    const skipEndpointSize = nodeToEdgeRegistrations.has(EDGE_ENDPOINTS_SIZE_ATTRIBUTE)
      || visualConfig?.edge?.endpointSize?.source === 'node';
    const preparedEdgeBuffers = this.prepareEdgeAttributeLookups(attributes.edge, { allowMissing: true });
    const preparedNodeBuffers = this.prepareNodeAttributeLookups(attributes.node, { allowMissing: true });
    const preparedEdgeVisualBuffers = this.prepareEdgeAttributeLookups([
      ...((visualConfig?.edge?.decoration?.writesState || releaseDecorationBits) ? [EDGE_STATE_ATTRIBUTE] : []),
      ...(skipColor || visualConfig?.edge?.color?.mode === 'uniform' ? [] : [EDGE_COLOR_ATTRIBUTE]),
      ...(skipOpacity || visualConfig?.edge?.opacity?.mode === 'uniform' ? [] : [EDGE_OPACITY_ATTRIBUTE]),
      ...(visualConfig?.edge?.width?.mode === 'uniform' ? [] : [EDGE_WIDTH_ATTRIBUTE]),
      ...(skipEndpointSize || visualConfig?.edge?.endpointSize?.mode === 'uniform' ? [] : [EDGE_ENDPOINTS_SIZE_ATTRIBUTE]),
    ]);
    this.debug?.log('mapper', 'Applying edge mapper', {
      edges: edgeCount,
      channels: mapper.channels.size,
      channelNames: edgeChannels,
    });
    for (const channel of edgeChannels) {
      this.debug?.log('mapper', 'Applying edge channel start', {
        channel,
        edges: edgeCount,
      });
    }
    this.withBufferAccess(() => {
      const edgeIndices = this.network?.edgeIndices;
      const edgeBuffers = this.resolveEdgeAttributeBuffers(preparedEdgeBuffers);
      const nodeBuffers = this.resolveNodeAttributeBuffers(preparedNodeBuffers);
      const visuals = {
        color: this.getPreparedEdgeAttributeView(preparedEdgeVisualBuffers, EDGE_COLOR_ATTRIBUTE),
        opacity: this.getPreparedEdgeAttributeView(preparedEdgeVisualBuffers, EDGE_OPACITY_ATTRIBUTE),
        width: this.getPreparedEdgeAttributeView(preparedEdgeVisualBuffers, EDGE_WIDTH_ATTRIBUTE),
        endpointSize: this.getPreparedEdgeAttributeView(preparedEdgeVisualBuffers, EDGE_ENDPOINTS_SIZE_ATTRIBUTE),
      };
      const states = this.getPreparedEdgeAttributeView(preparedEdgeVisualBuffers, EDGE_STATE_ATTRIBUTE);
      let firstChanged = Infinity;
      let lastChanged = -1;
      const edgesView = this.network?.edgesView;
      if (!edgeIndices?.length) return;
      for (let i = 0; i < edgeIndices.length; i += 1) {
        const edgeId = edgeIndices[i];
        const edgeInputs = this.buildEdgeAttributeObject(edgeBuffers, edgeId);
        const sourceId = edgesView ? edgesView[edgeId * 2] : null;
        const targetId = edgesView ? edgesView[edgeId * 2 + 1] : null;
        const sourceAttributes = sourceId != null ? this.buildAttributeObject(nodeBuffers, sourceId) : {};
        const targetAttributes = targetId != null ? this.buildAttributeObject(nodeBuffers, targetId) : {};
        const mapped = mapper.mapItem(
          { attributes: edgeInputs, source: { attributes: sourceAttributes }, target: { attributes: targetAttributes } },
          { index: edgeId },
        );
        this.writeEdgeVisuals(edgeId, mapped, visuals);
        if (states) {
          const current = states[edgeId];
          const bits = releaseDecorationBits ? 0 : decorationBits(mapped.decoration);
          const next = typeof current === 'bigint'
            ? (current & ~BigInt(EDGE_DECORATION_MASK)) | BigInt(bits)
            : ((current & ~EDGE_DECORATION_MASK) | bits) >>> 0;
          if (next !== current) {
            states[edgeId] = next;
            firstChanged = Math.min(firstChanged, edgeId);
            lastChanged = Math.max(lastChanged, edgeId);
          }
        }
      }

      if (lastChanged >= 0) this._bumpAttributeRange('edge', EDGE_STATE_ATTRIBUTE, firstChanged, lastChanged + 1);
      const bumpEdge = [];
      if (visuals.color) bumpEdge.push(EDGE_COLOR_ATTRIBUTE);
      if (visuals.opacity) bumpEdge.push(EDGE_OPACITY_ATTRIBUTE);
      if (visuals.width) bumpEdge.push(EDGE_WIDTH_ATTRIBUTE);
      if (visuals.endpointSize) bumpEdge.push(EDGE_ENDPOINTS_SIZE_ATTRIBUTE);
      if (bumpEdge.length) this.bumpEdgeAttributes(...bumpEdge);
    });
    for (const channel of edgeChannels) {
      this.debug?.log('mapper', 'Applying edge channel finish', {
        channel,
        edges: edgeCount,
      });
    }
    this.debug?.log('mapper', 'Edge mapper applied', { edges: edgeCount });
  }


  ensureVisualAttributesForConfig({ nodeMapper, edgeMapper, visualConfig } = {}) {
    if (!this.network) return;
    const nodeCfg = visualConfig?.node ?? null;
    const edgeCfg = visualConfig?.edge ?? null;
    const nodeSizeBuffer = nodeCfg?.size?.mode !== 'uniform';
    const edgeEndpointSizeBuffer = edgeCfg?.endpointSize?.mode !== 'uniform';
    const edgeEndpointSizeFromEdge = edgeEndpointSizeBuffer && edgeCfg?.endpointSize?.source !== 'node';
    const endpointSizeChannel = edgeMapper?.channels?.get?.('endpointSize') ?? null;
    const nodeToEdgeRegistrations = edgeMapper?.nodeToEdgeRegistrations ?? new Set();

    const edgeUsesNodeColor = edgeCfg?.color?.source === 'node';
    const edgeUsesNodeSize = edgeCfg?.width?.source === 'node'
      || edgeCfg?.opacity?.source === 'node'
      || edgeCfg?.endpointSize?.source === 'node';

    if (nodeCfg?.color?.mode !== 'uniform') {
      this.ensureNodeAttribute(NODE_COLOR_ATTRIBUTE, AttributeType.Float, 4);
    }
    if (edgeUsesNodeColor) {
      this.ensureNodeAttribute(NODE_COLOR_ATTRIBUTE, AttributeType.Float, 4);
    }
    if (nodeCfg?.shape?.mode === 'buffer') this.ensureNodeAttribute(NODE_RENDER_STYLE_ATTRIBUTE, AttributeType.UnsignedInteger, 1);
    if (nodeSizeBuffer) {
      this.ensureNodeAttribute(NODE_SIZE_ATTRIBUTE, AttributeType.Float, 1);
    }
    if (edgeUsesNodeSize) {
      this.ensureNodeAttribute(NODE_SIZE_ATTRIBUTE, AttributeType.Float, 1);
    }
    if (nodeCfg?.outline?.mode !== 'uniform') {
      this.ensureNodeAttribute(NODE_OUTLINE_WIDTH_ATTRIBUTE, AttributeType.Float, 1);
    }
    if (nodeCfg?.outlineColor?.mode !== 'uniform') {
      this.ensureNodeAttribute(NODE_OUTLINE_COLOR_ATTRIBUTE, AttributeType.Float, 4);
    }

    if (edgeCfg?.color?.mode !== 'uniform' && !nodeToEdgeRegistrations.has(EDGE_COLOR_ATTRIBUTE)) {
      this.ensureEdgeAttribute(EDGE_COLOR_ATTRIBUTE, AttributeType.Float, 8);
    }
    if (edgeCfg?.opacity?.mode !== 'uniform') {
      this.ensureEdgeAttribute(EDGE_OPACITY_ATTRIBUTE, AttributeType.Float, 2);
    }
    if (edgeCfg?.width?.mode !== 'uniform') {
      this.ensureEdgeAttribute(EDGE_WIDTH_ATTRIBUTE, AttributeType.Float, 2);
    }

    if (edgeEndpointSizeFromEdge && endpointSizeChannel) {
      this.ensureEdgeAttribute(EDGE_ENDPOINTS_SIZE_ATTRIBUTE, AttributeType.Float, 2);
    }
  }

  ensureAttributes() {
    this.ensureNodeAttribute(NODE_POSITION_ATTRIBUTE, AttributeType.Float, 3);
    this.ensureNodeAttribute(NODE_STATE_ATTRIBUTE, AttributeType.UnsignedInteger, 1);
    this.ensureEdgeAttribute(EDGE_STATE_ATTRIBUTE, AttributeType.UnsignedInteger, 1);
  }

  bumpNodeAttributes(...names) {
    const targets =
      names && names.length
        ? names
        : [
            NODE_POSITION_ATTRIBUTE,
            NODE_COLOR_ATTRIBUTE,
            NODE_SIZE_ATTRIBUTE,
            NODE_STATE_ATTRIBUTE,
            NODE_OUTLINE_WIDTH_ATTRIBUTE,
            NODE_OUTLINE_COLOR_ATTRIBUTE,
          ];
    for (const name of targets) {
      const hasAttribute = this.network?._nodeAttributes?.has?.(name)
        ?? Boolean(this.network?.getNodeAttributeInfo?.(name));
      if (!hasAttribute) {
        continue;
      }
      if (this._bufferAccessDepth > 0) {
        this._pendingAttributeRanges.delete(`node:${name}`);
        this._pendingNodeAttributeBumps.add(name);
        continue;
      }
      this.network?.bumpNodeAttributeVersion?.(name);
    }
  }

  bumpEdgeAttributes(...names) {
    const targets =
      names && names.length
        ? names
        : [
            EDGE_COLOR_ATTRIBUTE,
            EDGE_OPACITY_ATTRIBUTE,
            EDGE_WIDTH_ATTRIBUTE,
            EDGE_STATE_ATTRIBUTE,
            EDGE_ENDPOINTS_SIZE_ATTRIBUTE,
          ];
    for (const name of targets) {
      const hasAttribute = this.network?._edgeAttributes?.has?.(name)
        ?? Boolean(this.network?.getEdgeAttributeInfo?.(name));
      if (!hasAttribute) {
        continue;
      }
      if (this._bufferAccessDepth > 0) {
        this._pendingAttributeRanges.delete(`edge:${name}`);
        this._pendingEdgeAttributeBumps.add(name);
        continue;
      }
      this.network?.bumpEdgeAttributeVersion?.(name);
    }
  }

  // Internal producer hint: bounds come from the existing state-write loop.
  // Unknown/bulk writes still use bumpNode/EdgeAttributes and a full upload.
  _bumpAttributeRange(scope, name, start, end) {
    const valid = Number.isSafeInteger(start) && Number.isSafeInteger(end) && start >= 0 && end > start;
    if (!valid) {
      if (scope === 'node') this.bumpNodeAttributes(name); else this.bumpEdgeAttributes(name);
      return;
    }
    if (this._bufferAccessDepth > 0) {
      const pending = scope === 'node' ? this._pendingNodeAttributeBumps : this._pendingEdgeAttributeBumps;
      const key = `${scope}:${name}`, previous = this._pendingAttributeRanges.get(key);
      if (pending.has(name) && !previous) return; // A full write dominates.
      pending.add(name);
      this._pendingAttributeRanges.set(key, {
        start: Math.min(start, previous?.start ?? start), end: Math.max(end, previous?.end ?? end),
      });
      return;
    }
    const version = scope === 'node'
      ? this.network?.bumpNodeAttributeVersion?.(name)
      : this.network?.bumpEdgeAttributeVersion?.(name);
    recordAttributeRange(this.network, scope, name, version, start, end - start);
  }

  markPositionsDirty() {
    this.bumpNodeAttributes(NODE_POSITION_ATTRIBUTE, NODE_SIZE_ATTRIBUTE);
  }

  /**
   * Initializes basic node visuals. Can be re-used whenever nodes are added.
   * @param {Iterable<number>} [indices]
   */
  applyNodeDefaults(indices) {
    const preparedNodeVisualBuffers = this.prepareNodeAttributeLookups([
      NODE_POSITION_ATTRIBUTE,
      NODE_COLOR_ATTRIBUTE,
      NODE_SIZE_ATTRIBUTE,
      NODE_STATE_ATTRIBUTE,
      NODE_OUTLINE_WIDTH_ATTRIBUTE,
      NODE_OUTLINE_COLOR_ATTRIBUTE,
    ], { allowMissing: true });
    this.withBufferAccess(() => {
      const targetIndices = indices ?? this.network?.nodeIndices;
      const color = DEFAULT_NODE_COLOR;
      const size = DEFAULT_NODE_SIZE;
      const outlineWidth = DEFAULT_NODE_OUTLINE_WIDTH;
      const outlineColor = DEFAULT_NODE_OUTLINE_COLOR;
      const positionView = this.getPreparedNodeAttributeView(preparedNodeVisualBuffers, NODE_POSITION_ATTRIBUTE);
      const colorView = this.getPreparedNodeAttributeView(preparedNodeVisualBuffers, NODE_COLOR_ATTRIBUTE);
      const sizeView = this.getPreparedNodeAttributeView(preparedNodeVisualBuffers, NODE_SIZE_ATTRIBUTE);
      const stateView = this.getPreparedNodeAttributeView(preparedNodeVisualBuffers, NODE_STATE_ATTRIBUTE);
      const outlineWidthView = this.getPreparedNodeAttributeView(preparedNodeVisualBuffers, NODE_OUTLINE_WIDTH_ATTRIBUTE);
      const outlineColorView = this.getPreparedNodeAttributeView(preparedNodeVisualBuffers, NODE_OUTLINE_COLOR_ATTRIBUTE);

      if (targetIndices) {
        for (const index of targetIndices) {
          this.writeNodeDefaults(
            index,
            color,
            size,
            outlineWidth,
            outlineColor,
            positionView,
            colorView,
            sizeView,
            outlineWidthView,
            outlineColorView,
          );
          if (stateView) {
            stateView[index] = typeof stateView[0] === 'bigint' ? 0n : 0;
          }
        }
      }

      const bumpNode = [];
      if (positionView) bumpNode.push(NODE_POSITION_ATTRIBUTE);
      if (colorView) bumpNode.push(NODE_COLOR_ATTRIBUTE);
      if (sizeView) bumpNode.push(NODE_SIZE_ATTRIBUTE);
      if (stateView) bumpNode.push(NODE_STATE_ATTRIBUTE);
      if (outlineWidthView) bumpNode.push(NODE_OUTLINE_WIDTH_ATTRIBUTE);
      if (outlineColorView) bumpNode.push(NODE_OUTLINE_COLOR_ATTRIBUTE);
      if (bumpNode.length) this.bumpNodeAttributes(...bumpNode);
    });
  }

  /**
   * Initializes basic edge visuals. Can be re-used whenever edges are added.
   * @param {Iterable<number>} [indices]
   */
  applyEdgeDefaults(indices) {
    const preparedEdgeVisualBuffers = this.prepareEdgeAttributeLookups([
      EDGE_COLOR_ATTRIBUTE,
      EDGE_OPACITY_ATTRIBUTE,
      EDGE_WIDTH_ATTRIBUTE,
      EDGE_STATE_ATTRIBUTE,
    ], { allowMissing: true });
    this.withBufferAccess(() => {
      const targetIndices = indices ?? this.network?.edgeIndices;
      const color = DEFAULT_EDGE_COLOR;
      const opacity = DEFAULT_EDGE_OPACITY;
      const width = DEFAULT_EDGE_WIDTH;
      const colorView = this.getPreparedEdgeAttributeView(preparedEdgeVisualBuffers, EDGE_COLOR_ATTRIBUTE);
      const opacityView = this.getPreparedEdgeAttributeView(preparedEdgeVisualBuffers, EDGE_OPACITY_ATTRIBUTE);
      const widthView = this.getPreparedEdgeAttributeView(preparedEdgeVisualBuffers, EDGE_WIDTH_ATTRIBUTE);
      const stateView = this.getPreparedEdgeAttributeView(preparedEdgeVisualBuffers, EDGE_STATE_ATTRIBUTE);

      if (targetIndices) {
        for (const index of targetIndices) {
          this.writeEdgeDefaults(index, color, width, opacity, colorView, widthView, opacityView);
          if (stateView) {
            stateView[index] = typeof stateView[0] === 'bigint' ? 0n : 0;
          }
        }
      }

      const bumpEdge = [];
      if (colorView) bumpEdge.push(EDGE_COLOR_ATTRIBUTE);
      if (opacityView) bumpEdge.push(EDGE_OPACITY_ATTRIBUTE);
      if (widthView) bumpEdge.push(EDGE_WIDTH_ATTRIBUTE);
      if (stateView) bumpEdge.push(EDGE_STATE_ATTRIBUTE);
      if (bumpEdge.length) this.bumpEdgeAttributes(...bumpEdge);
    });
  }

  /**
   * Seeds missing node positions with random values so downstream layouts/renderers
   * always have finite coordinates to start with.
   * @param {{width?: number, height?: number, depth?: number, mode?: string, center?: number[]}} [bounds]
   */
  seedMissingPositions(bounds = {}) {
    const preparedNodePositions = this.prepareNodeAttributeLookups([NODE_POSITION_ATTRIBUTE], { allowMissing: true });
    this.withBufferAccess(() => {
      const nodeIndices = this.network?.nodeIndices;
      const width = Math.max(1, bounds.width ?? 1);
      const height = Math.max(1, bounds.height ?? 1);
      const depth = Math.max(0, bounds.depth ?? 0);
      const mode = bounds.mode === '3d' ? '3d' : '2d';
      const center = Array.isArray(bounds.center) ? bounds.center : null;
      const cx = Number.isFinite(center?.[0]) ? center[0] : 0;
      const cy = Number.isFinite(center?.[1]) ? center[1] : 0;
      const cz = Number.isFinite(center?.[2]) ? center[2] : 0;
      const pos = this.getPreparedNodeAttributeView(preparedNodePositions, NODE_POSITION_ATTRIBUTE);
      if (!pos || !nodeIndices?.length) return;
      let touched = false;
      const previousMaxNodeId = this.maxInitializedNodeId ?? -1;
      let maxNodeId = previousMaxNodeId;
      let hasAnyNonZero = false;

      for (let i = 0; i < nodeIndices.length; i += 1) {
        const nodeId = nodeIndices[i];
        const offset = nodeId * 3;
        const missing =
          !Number.isFinite(pos[offset]) ||
          !Number.isFinite(pos[offset + 1]) ||
          !Number.isFinite(pos[offset + 2]);
        const zeroVector = pos[offset] === 0 && pos[offset + 1] === 0 && pos[offset + 2] === 0;
        if (!missing && !zeroVector) {
          hasAnyNonZero = true;
        }
        if (nodeId > maxNodeId) {
          maxNodeId = nodeId;
        }
      }

      const seedCount = Math.max(1, maxNodeId + 1);
      const seedBounds = {
        width,
        height,
        depth,
        mode,
        center: [cx, cy, cz],
      };
      const seededNodeIds = [];
      const assignSeededPosition = (nodeId, offset) => {
        const [x, y, z] = computeSeedPosition(nodeId, seedCount, seedBounds);
        pos[offset] = x;
        pos[offset + 1] = y;
        pos[offset + 2] = z;
        seededNodeIds.push(nodeId);
        touched = true;
      };

      for (let i = 0; i < nodeIndices.length; i += 1) {
        const nodeId = nodeIndices[i];
        const offset = nodeId * 3;
        const missing =
          !Number.isFinite(pos[offset]) ||
          !Number.isFinite(pos[offset + 1]) ||
          !Number.isFinite(pos[offset + 2]);
        if (missing) {
          assignSeededPosition(nodeId, offset);
          hasAnyNonZero = true;
        }
      }

      const zeroSeedBaseline = hasAnyNonZero
        ? (previousMaxNodeId >= 0 ? previousMaxNodeId : maxNodeId)
        : -1;
      for (let i = 0; i < nodeIndices.length; i += 1) {
        const nodeId = nodeIndices[i];
        const offset = nodeId * 3;
        const zeroVector = pos[offset] === 0 && pos[offset + 1] === 0 && pos[offset + 2] === 0;
        const isNewNode = nodeId > zeroSeedBaseline;
        if (zeroVector && (!hasAnyNonZero || isNewNode)) {
          assignSeededPosition(nodeId, offset);
        }
      }

      if (seededNodeIds.length > 1) {
        let sumX = 0;
        let sumY = 0;
        let sumZ = 0;
        for (const nodeId of seededNodeIds) {
          const offset = nodeId * 3;
          sumX += pos[offset];
          sumY += pos[offset + 1];
          sumZ += pos[offset + 2];
        }
        const shiftX = (sumX / seededNodeIds.length) - cx;
        const shiftY = (sumY / seededNodeIds.length) - cy;
        const shiftZ = mode === '3d' ? ((sumZ / seededNodeIds.length) - cz) : 0;
        for (const nodeId of seededNodeIds) {
          const offset = nodeId * 3;
          pos[offset] -= shiftX;
          pos[offset + 1] -= shiftY;
          pos[offset + 2] = mode === '3d' ? (pos[offset + 2] - shiftZ) : cz;
        }
      }
      this.maxInitializedNodeId = Math.max(maxNodeId, this.maxInitializedNodeId ?? -1);
      if (touched) {
        this.bumpNodeAttributes(NODE_POSITION_ATTRIBUTE);
      }
    });
  }

  ensureNodeAttribute(name, type, dimension) {
    const expected = { dimension, type };
    const info = this.network.getNodeAttributeInfo(name);
    const hasAttribute = this.network.hasNodeAttribute(name);

    if (!hasAttribute) {
      try {
        this.network.defineNodeAttribute(name, type, dimension);
      } catch (error) {
        const msg = error instanceof Error ? error.message : '';
        if (!/already/i.test(msg)) throw error;
      }
    } else if (attributeInfoMismatched(info, expected)) {
      const currentDim = info?.dimension ?? dimension;
      const shouldExpand = currentDim > 0 && currentDim < dimension;
      const hasExistingRows = (this.network.nodeCapacity ?? this.network.nodeCount ?? 0) > 0;
      let preserved = null;
      if (shouldExpand && hasExistingRows) {
        try {
          const buffer = this.network.getNodeAttributeBuffer(name);
          const view = buffer?.view ?? null;
          const count = view ? Math.floor(view.length / currentDim) : 0;
          preserved = this.withBufferAccess(() => {
            return expandAttributeData({
              view,
              count,
              fromDimension: currentDim,
              toDimension: dimension,
            });
          });
        } catch (error) {
          warnOnce(this, `node-preserve:${name}`, `VisualAttributes: failed to preserve node attribute "${name}" while expanding metadata; aborting redefinition.`, { error });
          throw error;
        }
      }
      console.warn(
        `Attribute ${name} metadata mismatch: redefining with dimension ${dimension} type ${type} (saw dimension ${info?.dimension ?? 'unknown'}, type ${info?.type ?? 'unknown'}).` +
          (shouldExpand ? ' Existing data was expanded and padded to the new dimension.' : ''),
      );
      this.network.removeNodeAttribute(name);
      this.network.defineNodeAttribute(name, type, dimension);
      if (preserved) {
        this.withBufferAccess(() => {
          const buffer = this.network.getNodeAttributeBuffer(name);
          if (buffer?.view) {
            buffer.view.set(preserved.subarray(0, buffer.view.length));
          }
        });
      }
    }

    try {
      this.withBufferAccess(() => {
        const buffer = this.network.getNodeAttributeBuffer(name);
        validateAttribute(buffer, name, expected);
      });
    } catch (error) {
      // If no node capacity is allocated yet, buffer pointers may be unavailable; defer validation.
      if (this.network.nodeCapacity > 0) throw error;
    }
  }

  ensureEdgeAttribute(name, type, dimension) {
    const expected = { dimension, type };
    const info = this.network.getEdgeAttributeInfo(name);
    const hasAttribute = this.network.hasEdgeAttribute(name, true);

    if (!hasAttribute) {
      try {
        this.network.defineEdgeAttribute(name, type, dimension);
      } catch (error) {
        const msg = error instanceof Error ? error.message : '';
        if (!/already/i.test(msg)) throw error;
      }
    } else if (attributeInfoMismatched(info, expected)) {
      const currentDim = info?.dimension ?? dimension;
      const shouldExpand = currentDim > 0 && currentDim < dimension;
      const hasExistingRows = (this.network.edgeCapacity ?? this.network.edgeCount ?? 0) > 0;
      let preserved = null;
      if (shouldExpand && hasExistingRows) {
        try {
          const buffer = this.network.getEdgeAttributeBuffer(name);
          const view = buffer?.view ?? null;
          const count = view ? Math.floor(view.length / currentDim) : 0;
          preserved = this.withBufferAccess(() => {
            return expandAttributeData({
              view,
              count,
              fromDimension: currentDim,
              toDimension: dimension,
            });
          });
        } catch (error) {
          warnOnce(this, `edge-preserve:${name}`, `VisualAttributes: failed to preserve edge attribute "${name}" while expanding metadata; aborting redefinition.`, { error });
          throw error;
        }
      }
      console.warn(
        `Edge attribute ${name} metadata mismatch: redefining with dimension ${dimension} type ${type} (saw dimension ${info?.dimension ?? 'unknown'}, type ${info?.type ?? 'unknown'}).` +
          (shouldExpand ? ' Existing data was expanded and padded to the new dimension.' : ''),
      );
      this.network.removeEdgeAttribute(name);
      this.network.defineEdgeAttribute(name, type, dimension);
      if (preserved) {
        this.withBufferAccess(() => {
          const buffer = this.network.getEdgeAttributeBuffer(name);
          if (buffer?.view) {
            buffer.view.set(preserved.subarray(0, buffer.view.length));
          }
        });
      }
    }

    try {
      this.withBufferAccess(() => {
        const buffer = this.network.getEdgeAttributeBuffer(name);
        validateAttribute(buffer, name, expected);
      });
    } catch (error) {
      // If no edge capacity is allocated yet, buffer pointers may be unavailable; defer validation.
      if (this.network.edgeCapacity > 0) throw error;
    }
  }

  ensureNodeToEdgeAttribute(sourceName, edgeName, sourceDimension) {
    const targetDimension = sourceDimension * 2;
    const expected = { dimension: targetDimension, type: AttributeType.Float };
    const info = this.network.getEdgeAttributeInfo(edgeName);
    const hasAttribute = this.network.hasEdgeAttribute(edgeName);

    if (!hasAttribute) {
      this.network.defineNodeToEdgeAttribute(sourceName, edgeName, 'both');
    } else if (attributeInfoMismatched(info, expected)) {
      const currentDim = info?.dimension ?? targetDimension;
      const shouldExpand = currentDim > 0 && currentDim < targetDimension;
      const hasExistingRows = (this.network.edgeCapacity ?? this.network.edgeCount ?? 0) > 0;
      let preserved = null;
      if (shouldExpand && hasExistingRows) {
        try {
          const buffer = this.network.getEdgeAttributeBuffer(edgeName);
          const view = buffer?.view ?? null;
          const count = view ? Math.floor(view.length / currentDim) : 0;
          preserved = this.withBufferAccess(() => {
            return expandAttributeData({
              view,
              count,
              fromDimension: currentDim,
              toDimension: targetDimension,
            });
          });
        } catch (error) {
          warnOnce(this, `node-to-edge-preserve:${edgeName}`, `VisualAttributes: failed to preserve edge attribute "${edgeName}" while expanding node-to-edge metadata; aborting redefinition.`, { error });
          throw error;
        }
      }
      console.warn(
        `Edge attribute ${edgeName} metadata mismatch: redefining with dimension ${targetDimension} type ${AttributeType.Float} (saw dimension ${info?.dimension ?? 'unknown'}, type ${info?.type ?? 'unknown'})` +
          (shouldExpand ? ' Existing data was expanded and padded to the new dimension.' : ''),
      );
      this.network.removeEdgeAttribute(edgeName);
      this.network.defineNodeToEdgeAttribute(sourceName, edgeName, 'both');
      if (preserved) {
        this.withBufferAccess(() => {
          const buffer = this.network.getEdgeAttributeBuffer(edgeName);
          if (buffer?.view) {
            buffer.view.set(preserved.subarray(0, buffer.view.length));
          }
        });
      }
    }

    try {
      this.withBufferAccess(() => {
        const buffer = this.network.getEdgeAttributeBuffer(edgeName);
        validateAttribute(buffer, edgeName, expected);
      });
    } catch (error) {
      // If no edge capacity is allocated yet, buffer pointers may be unavailable; defer validation.
      if (this.network.edgeCapacity > 0) throw error;
    }
  }

  collectAttributeNames(mapper, mode) {
    const node = new Set();
    const edge = new Set();
    const add = (attr) => {
      if (!attr) return;
      const list = Array.isArray(attr) ? attr : [attr];
      for (const entry of list) {
        if (typeof entry !== 'string') continue;
        if (entry.startsWith('@node.') || entry.startsWith('@nodes.')) {
          node.add(entry.replace('@nodes.', '').replace('@node.', ''));
        } else {
          (mode === 'edge' ? edge : node).add(entry);
        }
      }
    };
    for (const config of mapper.channels.values()) {
      add(config.attributes ?? config.from);
      if (config.rules) {
        for (const rule of config.rules) {
          add(rule.attributes);
        }
      }
    }
    return { node, edge };
  }

  resolveNodeAttributeBuffers(names) {
    const buffers = new Map();
    if (!names?.length && !names?.size) return buffers;
    for (const entry of names) {
      const name = typeof entry === 'string' ? entry : entry?.name;
      const lookup = typeof entry === 'string' ? this.normalizeLookupName(entry) : entry?.lookup;
      const synthetic = typeof entry === 'string' ? (lookup === INDEX_ATTRIBUTE ? 'index' : null) : entry?.synthetic;
      if (synthetic === 'index') {
        buffers.set(name, { synthetic: 'index', dimension: 1 });
        continue;
      }
      const buffer = this.network.getNodeAttributeBuffer(lookup);
      if (buffer?.view) {
        const dimension = buffer.dimension ?? 1;
        buffers.set(name, { view: buffer.view, dimension: dimension > 0 ? dimension : 1 });
      }
    }
    return buffers;
  }

  resolveEdgeAttributeBuffers(names) {
    const buffers = new Map();
    if (!names?.length && !names?.size) return buffers;
    for (const entry of names) {
      const name = typeof entry === 'string' ? entry : entry?.name;
      const lookup = typeof entry === 'string' ? this.normalizeLookupName(entry) : entry?.lookup;
      const synthetic = typeof entry === 'string' ? (lookup === INDEX_ATTRIBUTE ? 'index' : null) : entry?.synthetic;
      if (synthetic === 'index') {
        buffers.set(name, { synthetic: 'index', dimension: 1 });
        continue;
      }
      const buffer = this.network.getEdgeAttributeBuffer(lookup);
      if (buffer?.view) {
        buffers.set(name, { view: buffer.view, dimension: buffer.dimension ?? 1 });
      }
    }
    return buffers;
  }

  buildAttributeObject(buffers, index) {
    const result = {};
    for (const [name, info] of buffers.entries()) {
      const { view, dimension, synthetic } = info;
      if (synthetic === 'index') {
        result[name] = index;
        continue;
      }
      if (!view) continue;
      if (dimension === 1) {
        result[name] = view[index];
      } else {
        const start = index * dimension;
        // Expose a view into the buffer to avoid per-item copies; callers should treat as read-only.
        result[name] = view.subarray(start, start + dimension);
      }
    }
    return result;
  }

  buildEdgeAttributeObject(buffers, edgeId) {
    return this.buildAttributeObject(buffers, edgeId);
  }

  writeNodeVisuals(nodeId, mapped, visuals) {
    if (!mapped) return;
    if (mapped.color && visuals.color) {
      const rgba = this.toRgba(mapped.color);
      const offset = nodeId * 4;
      visuals.color[offset + 0] = rgba[0];
      visuals.color[offset + 1] = rgba[1];
      visuals.color[offset + 2] = rgba[2];
      visuals.color[offset + 3] = rgba[3];
    }
    if (Number.isFinite(mapped.size) && visuals.size) {
      visuals.size[nodeId] = mapped.size;
    }
    if (Number.isFinite(mapped.outline) && visuals.outline) {
      visuals.outline[nodeId] = mapped.outline;
    }
    if (mapped.outlineColor && visuals.outlineColor) {
      const rgba = this.toRgba(mapped.outlineColor);
      const offset = nodeId * 4;
      visuals.outlineColor[offset + 0] = rgba[0];
      visuals.outlineColor[offset + 1] = rgba[1];
      visuals.outlineColor[offset + 2] = rgba[2];
      visuals.outlineColor[offset + 3] = rgba[3];
    }
    const isArrayLikePosition = Array.isArray(mapped.position) || ArrayBuffer.isView(mapped.position);
    if (isArrayLikePosition && visuals.position) {
      const offset = nodeId * 3;
      visuals.position[offset + 0] = mapped.position[0] ?? visuals.position[offset + 0];
      visuals.position[offset + 1] = mapped.position[1] ?? visuals.position[offset + 1];
      visuals.position[offset + 2] = mapped.position[2] ?? visuals.position[offset + 2];
    }
  }

  writeEdgeVisuals(edgeId, mapped, visuals) {
    if (!mapped) return;
    if (mapped.color && visuals.color) {
      const [startColor, endColor] = this.resolveEdgeColorPair(mapped.color);
      const offset = edgeId * 8;
      visuals.color[offset + 0] = startColor[0];
      visuals.color[offset + 1] = startColor[1];
      visuals.color[offset + 2] = startColor[2];
      visuals.color[offset + 3] = startColor[3];
      visuals.color[offset + 4] = endColor[0];
      visuals.color[offset + 5] = endColor[1];
      visuals.color[offset + 6] = endColor[2];
      visuals.color[offset + 7] = endColor[3];
    }
    if (mapped.width != null && visuals.width) {
      const [startWidth, endWidth] = this.resolveEdgeScalarPair(mapped.width);
      const offset = edgeId * 2;
      visuals.width[offset + 0] = startWidth;
      visuals.width[offset + 1] = endWidth;
    }
    if (mapped.opacity != null && visuals.opacity) {
      const [startOpacity, endOpacity] = this.resolveEdgeScalarPair(mapped.opacity);
      const offset = edgeId * 2;
      visuals.opacity[offset + 0] = startOpacity;
      visuals.opacity[offset + 1] = endOpacity;
    }
    if (mapped.endpointSize && visuals.endpointSize) {
      const value = Array.isArray(mapped.endpointSize)
        ? mapped.endpointSize
        : [mapped.endpointSize?.source, mapped.endpointSize?.target];
      const offset = edgeId * 2;
      visuals.endpointSize[offset + 0] = value?.[0] ?? visuals.endpointSize[offset + 0];
      visuals.endpointSize[offset + 1] = value?.[1] ?? visuals.endpointSize[offset + 1];
    }
  }

  toRgba(value) {
    const fallback = [0, 0, 0, 1];
    const isArrayLike = Array.isArray(value) || ArrayBuffer.isView(value);
    if (isArrayLike) {
      if (value.length === 4) {
        const eps = 1e-6;
        const maxRgb = Math.max(Number(value[0] ?? 0), Number(value[1] ?? 0), Number(value[2] ?? 0));
        const needsScale = Number.isFinite(maxRgb) && maxRgb > 1 + eps;
        if (needsScale) {
          const a = Number(value[3] ?? 1);
          return [
            (Number(value[0] ?? 0) || 0) / 255,
            (Number(value[1] ?? 0) || 0) / 255,
            (Number(value[2] ?? 0) || 0) / 255,
            a > 1 + eps ? a / 255 : a,
          ].map((v) => Math.min(1, Math.max(0, v)));
        }
        return [
          Math.min(1, Math.max(0, Number(value[0] ?? 0) || 0)),
          Math.min(1, Math.max(0, Number(value[1] ?? 0) || 0)),
          Math.min(1, Math.max(0, Number(value[2] ?? 0) || 0)),
          Math.min(1, Math.max(0, Number(value[3] ?? 1) || 0)),
        ];
      }
      if (value.length === 3) {
        const eps = 1e-6;
        const maxRgb = Math.max(Number(value[0] ?? 0), Number(value[1] ?? 0), Number(value[2] ?? 0));
        const needsScale = Number.isFinite(maxRgb) && maxRgb > 1 + eps;
        const scale = needsScale ? 1 / 255 : 1;
        return [
          Math.min(1, Math.max(0, (Number(value[0] ?? 0) || 0) * scale)),
          Math.min(1, Math.max(0, (Number(value[1] ?? 0) || 0) * scale)),
          Math.min(1, Math.max(0, (Number(value[2] ?? 0) || 0) * scale)),
          1,
        ];
      }
    }
    if (typeof value === 'string') {
      const hex = value.trim();
      if (/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(hex)) {
        const raw = hex.slice(1);
        const expand =
          raw.length === 3 || raw.length === 4
            ? raw
                .split('')
                .map((c) => c + c)
                .join('')
            : raw;
        const hasAlpha = expand.length === 8;
        const rgb = expand.slice(0, 6);
        const int = parseInt(rgb, 16);
        const r = (int >> 16) & 255;
        const g = (int >> 8) & 255;
        const b = int & 255;
        const a = hasAlpha ? parseInt(expand.slice(6, 8), 16) / 255 : 1;
        return [r / 255, g / 255, b / 255, a];
      }
    }
    if (typeof value === 'number') {
      const v = value > 1 ? value / 255 : value;
      return [v, v, v, 1];
    }
    if (value && typeof value === 'object' && 'source' in value) {
      return this.toRgba(value.source);
    }
    return fallback;
  }

  resolveEdgeColorPair(value) {
    if (Array.isArray(value) || ArrayBuffer.isView(value)) {
      if (value.length >= 8) {
        const start = [value[0], value[1], value[2], value[3]];
        const end = [value[4], value[5], value[6], value[7]];
        return [this.toRgba(start), this.toRgba(end)];
      }
      if (value.length === 4) {
        const rgba = this.toRgba(value);
        return [rgba, rgba];
      }
    }
    if (value && typeof value === 'object') {
      const start = 'source' in value ? this.toRgba(value.source) : this.toRgba(value);
      const end = 'target' in value ? this.toRgba(value.target) : start;
      return [start, end];
    }
    const rgba = this.toRgba(value);
    return [rgba, rgba];
  }

  resolveEdgeScalarPair(value) {
    if (Array.isArray(value) || ArrayBuffer.isView(value)) {
      if (value.length >= 2) {
        const start = Number.isFinite(value[0]) ? Number(value[0]) : 0;
        const end = Number.isFinite(value[1]) ? Number(value[1]) : start;
        return [start, end];
      }
      if (value.length === 1) {
        const v = Number(value[0]) ?? 0;
        return [v, v];
      }
    }
    if (value && typeof value === 'object') {
      const start = 'source' in value ? Number(value.source) : Number(value);
      const end = 'target' in value ? Number(value.target) : start;
      const startSafe = Number.isFinite(start) ? start : 0;
      const endSafe = Number.isFinite(end) ? end : startSafe;
      return [startSafe, endSafe];
    }
    const scalar = Number.isFinite(value) ? value : 0;
    return [scalar, scalar];
  }

  writeNodeDefaults(
    index,
    color,
    size,
    outlineWidth,
    outlineColor,
    positionView,
    colorView,
    sizeView,
    outlineWidthView,
    outlineColorView,
  ) {
    if (colorView) {
      const colorOffset = index * 4;
      colorView[colorOffset + 0] = color[0];
      colorView[colorOffset + 1] = color[1];
      colorView[colorOffset + 2] = color[2];
      colorView[colorOffset + 3] = color[3];
    }

    if (sizeView) {
      const sizeOffset = index;
      sizeView[sizeOffset] = size;
    }

    if (outlineWidthView) {
      const sizeOffset = index;
      outlineWidthView[sizeOffset] = outlineWidth;
    }
    if (outlineColorView) {
      const outlineOffset = index * 4;
      outlineColorView[outlineOffset + 0] = outlineColor[0];
      outlineColorView[outlineOffset + 1] = outlineColor[1];
      outlineColorView[outlineOffset + 2] = outlineColor[2];
      outlineColorView[outlineOffset + 3] = outlineColor[3];
    }

    if (positionView) {
      const posOffset = index * 3;
      if (!Number.isFinite(positionView[posOffset])) {
        positionView[posOffset] = 0;
      }
      if (!Number.isFinite(positionView[posOffset + 1])) {
        positionView[posOffset + 1] = 0;
      }
      if (!Number.isFinite(positionView[posOffset + 2])) {
        positionView[posOffset + 2] = 0;
      }
    }
  }

  writeEdgeDefaults(index, color, width, opacity, colorView, widthView, opacityView) {
    if (colorView) {
      const colorOffset = index * 8;
      const rgba = this.toRgba(color);
      colorView[colorOffset + 0] = rgba[0];
      colorView[colorOffset + 1] = rgba[1];
      colorView[colorOffset + 2] = rgba[2];
      colorView[colorOffset + 3] = rgba[3];
      colorView[colorOffset + 4] = rgba[0];
      colorView[colorOffset + 5] = rgba[1];
      colorView[colorOffset + 6] = rgba[2];
      colorView[colorOffset + 7] = rgba[3];
    }

    if (widthView) {
      const widthOffset = index * 2;
      widthView[widthOffset] = width;
      widthView[widthOffset + 1] = width;
    }

    if (opacityView) {
      const opacityOffset = index * 2;
      opacityView[opacityOffset] = opacity;
      opacityView[opacityOffset + 1] = opacity;
    }
  }

  withBufferAccess(fn) {
    this._bufferAccessDepth += 1;
    let result;
    let completed = false;
    try {
      if (typeof this.network?.withBufferAccess === 'function') {
        result = this.network.withBufferAccess(fn);
      } else {
        result = fn();
      }
      completed = true;
      return result;
    } finally {
      this._bufferAccessDepth = Math.max(0, this._bufferAccessDepth - 1);
      if (completed && this._bufferAccessDepth === 0) {
        this.flushPendingAttributeBumps();
      }
    }
  }

  flushPendingAttributeBumps() {
    if (!this.network) return;
    const nodeNames = Array.from(this._pendingNodeAttributeBumps);
    const edgeNames = Array.from(this._pendingEdgeAttributeBumps);
    for (const name of nodeNames) {
      const version = this.network.bumpNodeAttributeVersion?.(name);
      const key = `node:${name}`, range = this._pendingAttributeRanges.get(key);
      if (range) recordAttributeRange(this.network, 'node', name, version, range.start, range.end - range.start);
      this._pendingAttributeRanges.delete(key);
      this._pendingNodeAttributeBumps.delete(name);
    }
    for (const name of edgeNames) {
      const version = this.network.bumpEdgeAttributeVersion?.(name);
      const key = `edge:${name}`, range = this._pendingAttributeRanges.get(key);
      if (range) recordAttributeRange(this.network, 'edge', name, version, range.start, range.end - range.start);
      this._pendingAttributeRanges.delete(key);
      this._pendingEdgeAttributeBumps.delete(name);
    }
  }
}

export default VisualAttributes;
