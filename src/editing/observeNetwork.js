import { highlightNewEdges, reconcileRemoved } from './editReferences.js';
import { currentAttributeRange } from '../rendering/resources/AttributeUploadRanges.js';
import { isWritingMapperOutputs } from '../pipeline/VisualAttributes.js';

const FILTER_ATTRIBUTES = ['nodeQuery', 'edgeQuery', 'orderNodesBy', 'orderEdgesBy'];

// Keep only sparse dirty IDs. A bulk write (or a very large burst) asks the
// existing mapper to traverse that scope once instead of building a JS mirror.
function markRows(changes, scope, ids) {
  const rows = changes[scope];
  if (rows === null) return;
  if (!ids || ids.length > 2048) { changes[scope] = null; return; }
  for (const id of ids) rows.add(id);
  if (rows.size > 2048) changes[scope] = null;
}

export function observeNetwork(helios, network, seedBounds) {
  if (typeof network?.on !== 'function') return null;
  let pending = null;
  let active = true;
  const batch = () => {
    if (!pending) {
      pending = { topology: false, attributes: false, node: new Set(), edge: new Set() };
      queueMicrotask(flush);
    }
    return pending;
  };
  const mapperSources = {};
  const mapped = (owner, attribute, scope = owner) => {
    const collection = owner === 'node' ? helios.nodeMapper : helios.edgeMapper;
    if (!collection) return false;
    const config = network.__heliosVisualConfig;
    let cache = mapperSources[owner];
    if (!cache || cache.collection !== collection || cache.version !== collection.revision || cache.config !== config) {
      const sources = { node: new Set(), edge: new Set(), paired: new Set() };
      for (const mapper of collection.mappers.values()) {
        if (owner === 'edge') {
          for (const channel of mapper.channels.values()) {
            if (channel.type !== 'edgeEndpoints') continue;
            for (const part of Object.values(channel.value)) {
              if (part.nodeAttribute) sources.paired.add(helios.visuals.normalizeLookupName(part.nodeAttribute));
            }
          }
        }
        const inputs = helios.visuals.collectAttributeNames(mapper, owner);
        for (const group of ['node', 'edge']) {
          for (const name of inputs[group]) sources[group].add(helios.visuals.normalizeLookupName(name));
        }
      }
      if (owner === 'edge') {
        for (const channel of Object.values(config?.edge ?? {})) {
          if (channel?.source === 'node' && channel.nodeAttribute) sources.node.add(helios.visuals.normalizeLookupName(channel.nodeAttribute));
        }
      }
      cache = mapperSources[owner] = { collection, config, version: collection.revision, sources };
    }
    return cache.sources[scope].has(attribute);
  };
  const attribute = ({ detail, type }) => {
    // Rendering and layout write their own columns and already request frames.
    const internal = detail.name?.startsWith('_helios_');
    if (detail.name === '_helios_visuals_position') helios.scheduler?.requestRender?.();
    // A paired edge buffer depends on the incident nodes. The direct shader
    // path below still needs only the original node upload.
    if (internal && (detail.scope === 'network' || isWritingMapperOutputs(network) || helios.mappersDirty)) return;
    const paired = detail.scope === 'node' && mapped('edge', detail.name, 'paired');
    if (internal) {
      if (!paired && !mapped(detail.scope, detail.name)) {
        // An endpoint map reads the node column directly on the GPU. Schedule its
        // upload without ever evaluating the edge mapper for a node edit.
        if (detail.scope === 'node' && mapped('edge', detail.name, 'node')) {
          helios.scheduler?.requestGeometry?.();
          helios.scheduler?.requestRender?.();
        }
        return;
      }
    }
    const changes = batch();
    if (paired) markRows(changes, 'edge', null);
    changes.persist ||= !internal;
    if (detail.scope === 'network') return;
    changes.attributes = true;
    if (type === 'category:changed') changes.dictionary = true;
    if (type === 'attribute:defined' || type === 'attribute:removed') changes.schema = true;
    const layout = helios._layout?.getPositionDelegate?.()?.options;
    if ((detail.scope === 'node' && layout?.nodeMassAttribute === detail.name)
      || (detail.scope === 'edge' && layout?.edgeWeightAttribute === detail.name)) changes.weights = true;
    if (mapped(detail.scope, detail.name)) {
      const range = currentAttributeRange(network, detail.scope, detail.name);
      if (detail.index != null) markRows(changes, detail.scope, [detail.index]);
      else if (range?.indices) markRows(changes, detail.scope, range.indices);
      else if (range && range.end - range.start <= 2048) {
        const rows = changes[detail.scope];
        if (rows) {
          for (let i = range.start; i < range.end; i++) rows.add(i);
          if (rows.size > 2048) changes[detail.scope] = null;
        }
      } else markRows(changes, detail.scope, null);
    }
  };
  const added = (scope, ids) => {
    if (scope === 'node') {
      helios._layout?.getPositionDelegate?.()?.queueAddedNodes?.(ids);
      helios.visuals.applyNodeDefaults(ids);
      helios.visuals.seedMissingPositions(seedBounds(), ids);
    } else {
      helios.visuals.applyEdgeDefaults(ids);
      highlightNewEdges(helios, network, ids);
    }
    markRows(batch(), scope, ids);
  };
  function flush() {
    const changes = pending;
    pending = null;
    if (!changes || !active || helios.network !== network || helios._destroyed) return;
    if (!helios.mappersDirty && network.__heliosVisualConfig && (changes.node?.size !== 0 || changes.edge?.size !== 0)) {
      const config = network.__heliosVisualConfig;
      const node = helios.nodeMapper.toCombinedMapper();
      for (const scope of ['node', 'edge']) {
        if (changes[scope]?.size === 0) continue;
        const check = scope === 'node' ? 'hasNodeIndex' : 'hasEdgeIndex';
        const rows = changes[scope] && Array.from(changes[scope]).filter(id => network[check](id));
        if (rows?.length === 0) continue;
        if (scope === 'node') {
          helios.visuals.applyNodeMapper(node, config, rows);
          // A child can read the result of a node mapper, e.g. Node · color.
          for (const name of node.channels.keys()) {
            if (mapped('edge', helios.visuals.normalizeLookupName(name), 'paired')) {
              markRows(changes, 'edge', null);
              break;
            }
          }
        } else helios.visuals.applyEdgeMapper(helios.edgeMapper.toCombinedMapper({ nodeMapper: node }), config, false, rows);
      }
    }
    if (changes.dictionary) helios._legendContentVersion += 1;
    if (changes.schema) helios._networkAttributeSchemaRevision = (helios._networkAttributeSchemaRevision ?? 0) + 1;
    const labels = helios.behaviors?.get?.('labels');
    if (changes.attributes && typeof labels?.source?.() === 'function') labels.invalidateSource();
    const filter = helios._graphFilterState;
    if (changes.attributes && filter?.enabled && FILTER_ATTRIBUTES.some(key => filter.options?.[key] != null)) {
      filter.signature = null;
    }
    if (changes.topology) {
      helios._markAutoFitDirty(false);
      helios._layout?.syncAutoSettingsForNetwork?.();
    }
    if (changes.topology || changes.weights) {
      helios._requestLayoutReheat('data');
      helios.scheduler?.requestLayout?.('data');
    }
    if (changes.persist || changes.topology) helios.storage?.markNetworkDirty?.('network-edited');
    helios.scheduler?.requestGeometry?.();
    helios.scheduler?.requestRender?.();
  }
  const off = [
    network.on('nodes:added', event => added('node', event.detail.indices)),
    network.on('edges:added', event => added('edge', event.detail.indices)),
    network.on('nodes:removed', event => {
      helios._nodeMoves?.removed(event.detail.indices);
      reconcileRemoved(helios, network, 'node', event.detail);
    }),
    network.on('edges:removed', event => reconcileRemoved(helios, network, 'edge', event.detail)),
    network.on('topology:changed', () => {
      helios._layout?.getPositionDelegate?.()?.queueTopologyEdit?.();
      batch().topology = true;
    }),
    ...['attribute:changed', 'attribute:defined', 'attribute:removed', 'category:changed'].map(type => network.on(type, attribute)),
  ];
  const stop = () => { active = false; off.forEach(unsubscribe => unsubscribe()); };
  stop.flush = flush;
  return stop;
}
