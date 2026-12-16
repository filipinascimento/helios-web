// The channel model (docs/ui/spec/10_editors.md, section 3), checked against
// the engine: a real helios-network network, the real MapperCollection,
// VisualAttributes and MappersBehavior.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import HeliosNetwork, { AttributeType } from 'helios-network';
import { MapperCollection, VISUAL_ATTRIBUTES } from '../src/pipeline/Mapper.js';
import { VisualAttributes } from '../src/pipeline/VisualAttributes.js';
import { MappersBehavior } from '../src/behaviors/MappersBehavior.js';
import { buildMapperRulePredicate } from '../src/behaviors/mapperBehaviorShared.js';
import { createLabelMapping, LABEL_CHANNELS, LABEL_STYLE_VALUES } from '../src/labels/labelMappings.js';
import { NODE_SHAPES } from '../src/rendering/engine/shaders/nodeContour.js';
import { EDGE_DECORATIONS, EDGE_DECORATION_FLAGS } from '../src/rendering/engine/shaders/edgeDecoration.js';
import { VISUAL_ATTRIBUTE_NAMES } from '../src/pipeline/constants.js';
import {
  CHANNEL_SCOPES, EDGE_STATE_ATTRIBUTE, NODE_VISUAL_SOURCES, applyDraft, attributeExtent, channelInfo, channelMethods,
  configFromDraft, connectDraft, disconnectDraft, draftFromConfig, isEditableConfig, listChannels, listSources,
  rulePredicate, sourceOf, unassignedSource,
} from '../src/ui/index.js';

// ---------------------------------------------------------------------------
// The engine, as tests/mappersBehavior.test.js builds it.

class Engine extends EventTarget {
  constructor(network) {
    super();
    this.network = network;
    const changed = (change) => this.emit('mappers:changed', change ?? {});
    this.nodeMapper = new MapperCollection('node', network, changed);
    this.edgeMapper = new MapperCollection('edge', network, changed);
    this.labelMapper = new MapperCollection('label', network, changed);
    this.visuals = new VisualAttributes(network);
    this.calls = [];
    const mappers = new MappersBehavior();
    mappers.attach({
      helios: this,
      get network() { return network; },
      subscribe(target, name, handler) { return target.on(name, handler); },
      getBehavior: () => null,
    });
    this.behavior = { mappers };
  }

  on(type, handler) {
    this.addEventListener(type, handler);
    return () => this.removeEventListener(type, handler);
  }

  emit(type, detail) {
    const event = new Event(type);
    event.detail = detail;
    this.dispatchEvent(event);
  }

  startLayout() { this.calls.push('startLayout'); }
  stopLayout(reason) { this.calls.push(`stopLayout:${reason}`); }
  nodeOutlineUseAttributes(value) { this.calls.push(`outlineAttributes:${value}`); }
  nodeShape() { return 'circle'; }
  edgeDecoration() { return 'solid'; }

  apply() {
    const nodeMapper = this.nodeMapper.toCombinedMapper();
    this.visuals.applyMappers({ nodeMapper, edgeMapper: this.edgeMapper.toCombinedMapper({ nodeMapper }) });
  }
}

const NODES = 6;
const SCORE = [0, 0.2, 0.4, 0.6, 0.8, 1];
const RANK = [5, 4, 3, 2, 1, 0];
const GROUP = ['a', 'b', 'a', 'c', 'b', 'a'];
const WEIGHT = [1, 2, 3, 4, 5];
const KIND = ['p', 'q', 'p', 'q', 'p'];

async function engine() {
  const network = await HeliosNetwork.create({ directed: true });
  network.addNodes(NODES);
  network.addEdges([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]]);
  const node = (name, type, dimension) => network.defineNodeAttribute(name, type, dimension);
  const edge = (name, type, dimension) => network.defineEdgeAttribute(name, type, dimension);
  node('score', AttributeType.Float, 1);
  node('rank', AttributeType.Integer, 1);
  node('flag', AttributeType.Boolean, 1);
  node('group', AttributeType.String, 1);
  node('name', AttributeType.String, 1);
  node('place', AttributeType.Float, 3);
  node('rgba', AttributeType.Float, 4);
  node('rgb', AttributeType.Float, 3);
  edge('weight', AttributeType.Float, 1);
  edge('kind', AttributeType.String, 1);
  edge('pair', AttributeType.Float, 2);
  edge('tint', AttributeType.Float, 4);
  edge('ends', AttributeType.Float, 8);
  edge('code', AttributeType.Integer, 1);
  GROUP.forEach((value, id) => {
    network.setNodeStringAttribute('group', id, value);
    network.setNodeStringAttribute('name', id, `n${id}`);
  });
  KIND.forEach((value, id) => network.setEdgeStringAttribute('kind', id, value));
  network.categorizeNodeAttribute('group', { sortOrder: 'alphabetical' });
  network.categorizeEdgeAttribute('kind', { sortOrder: 'alphabetical' });
  network.withBufferAccess(() => {
    const view = (name) => network.getNodeAttributeBuffer(name).view;
    const edgeView = (name) => network.getEdgeAttributeBuffer(name).view;
    for (let id = 0; id < NODES; id += 1) {
      view('score')[id] = SCORE[id];
      view('rank')[id] = RANK[id];
      view('flag')[id] = id % 2 === 0 ? 1 : 0;
      view('place').set([id, 2 * id, 3 * id], 3 * id);
      view('rgba').set([id / 5, 0, 1 - id / 5, 1], 4 * id);
      view('rgb').set([0, id / 5, 0], 3 * id);
    }
    for (let id = 0; id < 5; id += 1) {
      edgeView('weight')[id] = WEIGHT[id];
      edgeView('pair').set([id, id + 10], 2 * id);
      edgeView('tint').set([1, 0, 0, id / 4], 4 * id);
      edgeView('ends').set([1, 0, 0, 1, 0, 0, 1, 1], 8 * id);
      edgeView('code')[id] = id % 4;
    }
  });
  return new Engine(network);
}

const categoryId = (helios, scope, name, label) => {
  const api = scope === 'edge' ? 'Edge' : 'Node';
  return helios.network[`get${api}AttributeCategoryDictionary`](name).entries.find((entry) => entry.label === label).id;
};

// What the engine computed, read back from the network in one session per buffer.
function readNode(helios, visual, dimension) {
  const name = NODE_VISUAL_SOURCES[visual]?.internal ?? visual;
  return helios.network.withBufferAccess(() => {
    const view = helios.network.getNodeAttributeBuffer(name).view;
    return Array.from({ length: NODES }, (_, id) => (dimension === 1 ? view[id] : Array.from(view.subarray(id * dimension, (id + 1) * dimension))));
  });
}

function readEdge(helios, name, dimension) {
  return helios.network.withBufferAccess(() => {
    const view = helios.network.getEdgeAttributeBuffer(name).view;
    return Array.from({ length: 5 }, (_, id) => Array.from(view.subarray(id * dimension, (id + 1) * dimension)));
  });
}

const config = (helios) => helios.network.__heliosVisualConfig;
const shapes = (helios) => readNode(helios, VISUAL_ATTRIBUTE_NAMES.NODE_RENDER_STYLE_ATTRIBUTE, 1).map((word) => NODE_SHAPES[word & 0xff]);
const decorations = (helios) => readEdge(helios, EDGE_STATE_ATTRIBUTE, 1)
  .map(([word]) => EDGE_DECORATIONS[Math.round((Number(word) & 0x30000000) / EDGE_DECORATION_FLAGS.DASHED)]);
const labels = (helios) => createLabelMapping(helios)?.resolve(Array.from({ length: NODES }, (_, id) => ({ id }))) ?? new Map();
const near = (actual, expected, message) => {
  const flat = (value) => [value].flat(Infinity);
  const a = flat(actual);
  const b = flat(expected);
  assert.equal(a.length, b.length, message);
  a.forEach((value, index) => assert.ok(Math.abs(value - b[index]) < 1e-5, `${message}: [${a}] vs [${b}]`));
};

// ---------------------------------------------------------------------------
// Every channel x every method: the draft goes to the engine, the engine's
// values are checked, and the engine's config reads back into the same draft.

const scaleOf = (domain, range, extra = {}) => ({ domain, range, transform: 'linear', exponent: 1, overrides: [], ...extra });
const colorScaleOf = (domain, extra = {}) => ({
  domain, palette: 'interpolateGreys', transform: 'linear', exponent: 1, clampMin: true, clampMax: true, alpha: 1, overrides: [], ...extra,
});

const CASES = [
  // nodes
  ['node', 'color', { source: 'fixed', fixed: { value: '#ff0000' } }, (h) => near(config(h).node.color.value, [1, 0, 0, 1], 'uniform')],
  ['node', 'color', { source: 'attribute:score', method: 'color-scale', scale: colorScaleOf([0, 1]) }, (h) => {
    const colors = readNode(h, 'color', 4);
    assert.ok(colors[0][0] > colors[5][0] + 0.5, 'greys run from light to dark');
  }],
  ['node', 'color', { source: 'index', method: 'color-scale', scale: colorScaleOf([0, 5], { clampMax: false, missing: '#00ff00ff' }) }, (h) => {
    const colors = readNode(h, 'color', 4);
    assert.ok(colors[0][0] > 0.9 && colors[5][0] < 0.1, 'index 5 is the end of the domain, not out of it');
  }],
  ['node', 'color', { source: 'attribute:group', method: 'categories', categories: { entries: [], other: '#888888ff' } }, null, (h) => ({
    entries: [{ category: categoryId(h, 'node', 'group', 'a'), value: '#ff0000' }, { category: categoryId(h, 'node', 'group', 'b'), value: '#00ff00' }],
  }), (h) => {
    const colors = readNode(h, 'color', 4);
    near(colors[0], [1, 0, 0, 1], 'a');
    near(colors[1], [0, 1, 0, 1], 'b');
    near(colors[3], [0x88 / 255, 0x88 / 255, 0x88 / 255, 1], 'c takes the others');
  }],
  ['node', 'color', { source: 'attribute:rgba', method: 'passthrough' }, (h) => near(readNode(h, 'color', 4)[5], [1, 0, 0, 1], 'rgba')],
  ['node', 'color', { source: 'attribute:rgb', method: 'passthrough' }, (h) => near(readNode(h, 'color', 4)[5], [0, 1, 0, 1], 'rgb')],
  ['node', 'color', { source: 'attribute:score', method: 'color-scale', scale: colorScaleOf([0, 1], {
    overrides: [{ condition: '≥', match: 0.8, value: '#0000ffff' }], missing: '#123456ff',
  }) }, (h) => {
    const colors = readNode(h, 'color', 4);
    near(colors[4], [0, 0, 1, 1], 'override');
    near(colors[5], [0, 0, 1, 1], 'override');
  }],
  ['node', 'size', { source: 'fixed', fixed: { value: 3 } }, (h) => assert.equal(config(h).node.size.value, 3)],
  ['node', 'size', { source: 'attribute:score', method: 'scale', scale: scaleOf([0, 1], [2, 12]) }, (h) => near(readNode(h, 'size', 1), [2, 4, 6, 8, 10, 12], 'linear')],
  ['node', 'size', { source: 'attribute:score', method: 'scale', scale: scaleOf([1, 100], [0, 2], { transform: 'log', missing: 7 }) }, (h) => {
    const sizes = readNode(h, 'size', 1);
    assert.equal(sizes[0], 0, 'the engine gives log(0) the start of the range, not the missing value');
    near(sizes[5], 0, 'log(1) is the start');
  }],
  ['node', 'size', { source: 'attribute:rank', method: 'scale', scale: scaleOf([0, 1], [0, 1], { transform: 'percentile' }) }, (h) => near(readNode(h, 'size', 1), [1, 0.8, 0.6, 0.4, 0.2, 0], 'percentile')],
  ['node', 'size', { source: 'attribute:score', method: 'scale', scale: scaleOf([0, 1], [0, 1], { transform: 'power', exponent: 2 }) }, (h) => near(readNode(h, 'size', 1)[2], 0.16, 'power')],
  ['node', 'size', { source: 'attribute:score', method: 'scale', scale: scaleOf([0, 1], [1, 2], {
    overrides: [{ condition: '=', match: 0, value: 9 }, { condition: '<', match: 0.5, value: 5 }],
  }) }, (h) => near(readNode(h, 'size', 1), [9, 5, 5, 1.6, 1.8, 2], 'overrides in order')],
  ['node', 'size', { source: 'index', method: 'scale', scale: scaleOf([0, 5], [0, 10]) }, (h) => near(readNode(h, 'size', 1), [0, 2, 4, 6, 8, 10], 'index')],
  ['node', 'size', { source: 'attribute:score', method: 'passthrough' }, (h) => near(readNode(h, 'size', 1), SCORE, 'passthrough')],
  ['node', 'size', { source: 'attribute:flag', method: 'scale', scale: scaleOf([0, 1], [1, 3]) }, (h) => near(readNode(h, 'size', 1), [3, 1, 3, 1, 3, 1], 'boolean')],
  ['node', 'size', { source: 'attribute:group', method: 'categories', categories: { entries: [], other: 1, order: 'frequency', cap: null, distribute: [2, 4], direction: 'descending' } }, null, (h) => ({
    entries: [{ category: categoryId(h, 'node', 'group', 'a'), value: 4 }, { category: categoryId(h, 'node', 'group', 'b'), value: 2 }],
  }), (h) => near(readNode(h, 'size', 1), [4, 2, 4, 1, 2, 4], 'categories')],
  ['node', 'size', { source: 'visual:outline', method: 'passthrough' }, null, null, null],
  ['node', 'opacity', { source: 'fixed', fixed: { value: 0.5 } }, (h) => assert.equal(h.nodeMapper.defaultMapper.mapItem({ attributes: {} }).opacity, 0.5)],
  ['node', 'opacity', { source: 'attribute:score', method: 'scale', scale: scaleOf([0, 1], [0, 1]) }, (h) => assert.equal(h.nodeMapper.defaultMapper.mapItem({ attributes: { score: 0.25 } }).opacity, 0.25)],
  ['node', 'opacity', { source: 'attribute:score', method: 'passthrough' }, null],
  ['node', 'opacity', { source: 'attribute:group', method: 'categories', categories: { entries: [{ category: 0, value: 0.5 }], other: 1 } }, null],
  ['node', 'shape', { source: 'fixed', fixed: { value: 'star' } }, (h) => assert.deepEqual(config(h).node.shape, { mode: 'uniform', value: 'star' })],
  ['node', 'shape', { source: 'fixed', fixed: { cycle: true } }, (h) => assert.deepEqual(config(h).node.shape, { mode: 'uniform', value: 'by-id' })],
  ['node', 'shape', { source: 'attribute:group', method: 'categories', categories: { entries: [], other: 'circle' } }, null, (h) => ({
    entries: [{ category: categoryId(h, 'node', 'group', 'b'), value: 'square' }, { category: categoryId(h, 'node', 'group', 'c'), value: 'wye' }],
  }), (h) => assert.deepEqual(shapes(h), ['circle', 'square', 'circle', 'wye', 'square', 'circle'])],
  ['node', 'shape', { source: 'attribute:score', method: 'ranges', ranges: { bounds: [0.3, 0.7], values: ['triangle', 'diamond', 'cross'], missing: 'circle' } }, (h) => {
    assert.deepEqual(shapes(h), ['triangle', 'triangle', 'diamond', 'diamond', 'cross', 'cross']);
  }],
  ['node', 'shape', { source: 'attribute:rank', method: 'ranges', ranges: { bounds: [3], values: ['star', 'square'], missing: 'circle' } }, (h) => {
    assert.deepEqual(shapes(h), ['square', 'square', 'square', 'star', 'star', 'star']);
  }],
  ['node', 'outline', { source: 'fixed', fixed: { value: 2 } }, (h) => {
    assert.equal(config(h).node.outline.value, 2);
    assert.deepEqual(h.calls, ['outlineAttributes:true'], 'the outline colour has no constant yet');
    applyDraft(h, { scope: 'node', channel: 'outlineColor', source: 'fixed', fixed: { value: '#000000' } });
    assert.equal(h.calls.at(-1), 'outlineAttributes:false', 'outline and outline colour are both constant');
  }],
  ['node', 'outline', { source: 'attribute:score', method: 'scale', scale: scaleOf([0, 1], [0, 5]) }, (h) => {
    near(readNode(h, 'outline', 1)[5], 5, 'outline');
    assert.ok(h.calls.includes('outlineAttributes:true'));
  }],
  ['node', 'outline', { source: 'attribute:score', method: 'passthrough' }, (h) => near(readNode(h, 'outline', 1), SCORE, 'outline passthrough')],
  ['node', 'outline', { source: 'attribute:group', method: 'categories', categories: { entries: [{ category: 0, value: 3 }], other: 0 } }, null],
  ['node', 'outlineColor', { source: 'fixed', fixed: { value: [0, 0, 1, 1] } }, (h) => near(config(h).node.outlineColor.value, [0, 0, 1, 1], 'outline colour')],
  ['node', 'outlineColor', { source: 'attribute:score', method: 'color-scale', scale: colorScaleOf([0, 1], { divergent: true, clampMin: true, clampMax: false }) }, (h) => {
    assert.equal(readNode(h, 'outlineColor', 4).length, NODES);
  }],
  ['node', 'outlineColor', { source: 'attribute:rgba', method: 'passthrough' }, (h) => near(readNode(h, 'outlineColor', 4)[0], [0, 0, 1, 1], 'outline passthrough')],
  ['node', 'outlineColor', { source: 'visual:color', method: 'passthrough' }, null],
  ['node', 'outlineColor', { source: 'attribute:group', method: 'categories', categories: { entries: [{ category: 0, value: '#ffffff' }], other: '#000000ff' } }, null],
  ['node', 'position', { source: 'layout' }, (h) => assert.deepEqual(h.calls, ['startLayout'])],
  ['node', 'position', { source: 'fixed', fixed: { value: [1, 2, 3] } }, (h) => {
    assert.ok(h.calls.includes('stopLayout:ui:mappers'));
    near(readNode(h, 'position', 3)[4], [1, 2, 3], 'fixed position');
  }],
  ['node', 'position', { source: 'attribute:place', method: 'passthrough' }, (h) => near(readNode(h, 'position', 3)[2], [2, 4, 6], 'position passthrough')],
  // edges
  ['edge', 'color', { source: 'fixed', fixed: { value: '#00ff00' } }, (h) => near(config(h).edge.color.value, [[0, 1, 0, 1], [0, 1, 0, 1]], 'uniform')],
  ['edge', 'color', { source: 'fixed', fixed: { split: { source: '#ff0000', target: '#0000ff' } } }, (h) => near(config(h).edge.color.value, [[1, 0, 0, 1], [0, 0, 1, 1]], 'split')],
  ['edge', 'color', { source: 'attribute:weight', method: 'color-scale', scale: colorScaleOf([1, 5]) }, (h) => {
    const colors = readEdge(h, VISUAL_ATTRIBUTE_NAMES.EDGE_COLOR_ATTRIBUTE, 8);
    assert.ok(colors[0][0] > colors[4][0] + 0.5);
  }],
  ['edge', 'color', { source: 'attribute:kind', method: 'categories', categories: { entries: [], other: '#888888ff' } }, null, (h) => ({
    entries: [{ category: categoryId(h, 'edge', 'kind', 'q'), value: '#ff0000' }],
  }), (h) => {
    const colors = readEdge(h, VISUAL_ATTRIBUTE_NAMES.EDGE_COLOR_ATTRIBUTE, 8);
    near(colors[1].slice(0, 4), [1, 0, 0, 1], 'q');
    near(colors[0].slice(0, 4), [0x88 / 255, 0x88 / 255, 0x88 / 255, 1], 'p');
  }],
  ['edge', 'color', { source: 'attribute:tint', method: 'passthrough' }, (h) => near(readEdge(h, VISUAL_ATTRIBUTE_NAMES.EDGE_COLOR_ATTRIBUTE, 8)[4], [1, 0, 0, 1, 1, 0, 0, 1], 'tint')],
  ['edge', 'color', { source: 'attribute:ends', method: 'passthrough' }, (h) => near(readEdge(h, VISUAL_ATTRIBUTE_NAMES.EDGE_COLOR_ATTRIBUTE, 8)[0], [1, 0, 0, 1, 0, 0, 1, 1], 'ends')],
  ['edge', 'color', { source: 'node:color', method: 'passthrough', endpoints: 'both' }, (h) => {
    assert.deepEqual({ ...config(h).edge.color, value: undefined }, { mode: 'buffer', source: 'node', nodeAttribute: '_helios_visuals_color', endpoints: 'both', doubleWidth: true, value: undefined });
  }],
  ['edge', 'color', { source: 'node:rgba', method: 'passthrough', endpoints: 'destination' }, (h) => {
    assert.equal(config(h).edge.color.nodeAttribute, 'rgba');
    assert.equal(config(h).edge.color.endpoints, 'destination');
  }],
  ['edge', 'width', { source: 'fixed', fixed: { value: 2 } }, (h) => assert.deepEqual(config(h).edge.width.value, [2, 2])],
  ['edge', 'width', { source: 'fixed', fixed: { split: { source: 1, target: 4 } } }, (h) => assert.deepEqual(config(h).edge.width.value, [1, 4])],
  ['edge', 'width', { source: 'attribute:weight', method: 'scale', scale: scaleOf([1, 5], [1, 9]) }, (h) => near(readEdge(h, VISUAL_ATTRIBUTE_NAMES.EDGE_WIDTH_ATTRIBUTE, 2).map(([a]) => a), [1, 3, 5, 7, 9], 'width')],
  ['edge', 'width', { source: 'attribute:weight', method: 'passthrough' }, (h) => near(readEdge(h, VISUAL_ATTRIBUTE_NAMES.EDGE_WIDTH_ATTRIBUTE, 2)[2], [3, 3], 'width passthrough')],
  ['edge', 'width', { source: 'attribute:pair', method: 'passthrough' }, (h) => near(readEdge(h, VISUAL_ATTRIBUTE_NAMES.EDGE_WIDTH_ATTRIBUTE, 2)[2], [2, 12], 'one value per end')],
  ['edge', 'width', { source: 'attribute:kind', method: 'categories', categories: { entries: [{ category: 0, value: 4 }, { category: 1, value: 1 }], other: 1 } }, null],
  ['edge', 'width', { source: 'node:size', method: 'passthrough', endpoints: 'source' }, (h) => {
    assert.equal(config(h).edge.width.nodeAttribute, '_helios_visuals_size');
    assert.equal(config(h).edge.width.endpoints, 'source');
  }],
  ['edge', 'opacity', { source: 'fixed', fixed: { value: 0.25 } }, (h) => assert.deepEqual(config(h).edge.opacity.value, [0.25, 0.25])],
  ['edge', 'opacity', { source: 'attribute:weight', method: 'scale', scale: scaleOf([1, 5], [0, 1]) }, (h) => near(readEdge(h, VISUAL_ATTRIBUTE_NAMES.EDGE_OPACITY_ATTRIBUTE, 2)[1], [0.25, 0.25], 'opacity')],
  ['edge', 'opacity', { source: 'attribute:pair', method: 'passthrough' }, null],
  ['edge', 'opacity', { source: 'attribute:kind', method: 'categories', categories: { entries: [{ category: 0, value: 0.5 }], other: 1 } }, null],
  ['edge', 'opacity', { source: 'node:score', method: 'passthrough', endpoints: 'both' }, (h) => assert.equal(config(h).edge.opacity.nodeAttribute, 'score')],
  ['edge', 'decoration', { source: 'fixed', fixed: { value: 'dashed' } }, (h) => assert.equal(config(h).edge.decoration.value, 'dashed')],
  ['edge', 'decoration', { source: 'state-flags' }, (h) => assert.deepEqual(config(h).edge.decoration, { value: 'state-bits', writesState: false })],
  ['edge', 'decoration', { source: 'attribute:kind', method: 'categories', categories: { entries: [], other: 'solid' } }, null, (h) => ({
    entries: [{ category: categoryId(h, 'edge', 'kind', 'p'), value: 'arrow' }],
  }), (h) => assert.deepEqual(decorations(h), ['arrow', 'solid', 'arrow', 'solid', 'arrow'])],
  ['edge', 'decoration', { source: 'attribute:weight', method: 'ranges', ranges: { bounds: [2.5], values: ['dashed', 'dashed-arrow'], missing: 'solid' } }, (h) => {
    assert.deepEqual(decorations(h), ['dashed', 'dashed', 'dashed-arrow', 'dashed-arrow', 'dashed-arrow']);
  }],
  ['edge', 'decoration', { source: 'attribute:code', method: 'passthrough' }, (h) => assert.deepEqual(decorations(h), ['solid', 'dashed', 'arrow', 'dashed-arrow', 'solid'])],
  // labels
  ['label', 'color', { source: 'label-settings' }, (h) => assert.equal(labels(h).size, 0)],
  ['label', 'color', { source: 'fixed', fixed: { value: '#ff0000' } }, (h) => assert.equal(labels(h).get(2).fill, '#ff0000')],
  ['label', 'color', { source: 'attribute:score', method: 'color-scale', scale: colorScaleOf([0, 1]) }, (h) => assert.match(labels(h).get(0).fill, /^rgba?\(/)],
  ['label', 'color', { source: 'attribute:name', method: 'categories', categories: { entries: [{ category: 'n1', value: '#00ff00' }], other: '#555555' } }, (h) => {
    assert.equal(labels(h).get(1).fill, '#00ff00');
    assert.equal(labels(h).get(2).fill, '#555555');
  }],
  ['label', 'color', { source: 'attribute:group', method: 'categories', categories: { entries: [], other: '#555555' } }, null, (h) => ({
    entries: [{ category: categoryId(h, 'node', 'group', 'c'), value: '#0000ff' }],
  }), (h) => assert.equal(labels(h).get(3).fill, '#0000ff')],
  ['label', 'color', { source: 'attribute:rgba', method: 'passthrough' }, (h) => assert.equal(labels(h).get(5).fill, 'rgba(255,0,0,1)')],
  ['label', 'color', { source: 'node-color' }, (h) => {
    assert.equal(createLabelMapping(h).usesNodeColor, true);
  }],
  ['label', 'size', { source: 'fixed', fixed: { value: 20 } }, (h) => assert.equal(labels(h).get(0).fontSizePx, 20)],
  ['label', 'size', { source: 'attribute:score', method: 'scale', scale: scaleOf([0, 1], [10, 20]) }, (h) => assert.equal(labels(h).get(5).fontSizePx, 20)],
  ['label', 'size', { source: 'index', method: 'scale', scale: scaleOf([0, 1], [10, 20], { transform: 'percentile' }) }, null],
  ['label', 'size', { source: 'attribute:score', method: 'passthrough' }, (h) => assert.equal(labels(h).get(5).fontSizePx, 6)],
  ['label', 'size', { source: 'attribute:group', method: 'categories', categories: { entries: [{ category: 0, value: 30 }], other: 12 } }, null],
  ['label', 'weight', { source: 'fixed', fixed: { value: '700' } }, (h) => assert.equal(labels(h).get(0).fontWeight, '700')],
  ['label', 'weight', { source: 'attribute:name', method: 'categories', categories: { entries: [{ category: 'n0', value: 'bold' }], other: 'normal' } }, (h) => {
    assert.equal(labels(h).get(0).fontWeight, 'bold');
    assert.equal(labels(h).get(1).fontWeight, 'normal');
  }],
  ['label', 'style', { source: 'fixed', fixed: { value: 'italic' } }, (h) => assert.equal(labels(h).get(0).fontStyle, 'italic')],
  ['label', 'style', { source: 'attribute:group', method: 'categories', categories: { entries: [], other: 'normal' } }, null, (h) => ({
    entries: [{ category: categoryId(h, 'node', 'group', 'a'), value: 'italic' }],
  }), (h) => assert.deepEqual([0, 1].map((id) => labels(h).get(id).fontStyle), ['italic', 'normal'])],
  ['label', 'outline', { source: 'fixed', fixed: { value: 3 } }, (h) => assert.equal(labels(h).get(0).outlineWidth, 3)],
  ['label', 'outline', { source: 'attribute:score', method: 'scale', scale: scaleOf([0, 1], [0, 4]) }, (h) => assert.equal(labels(h).get(5).outlineWidth, 4)],
  ['label', 'outline', { source: 'attribute:score', method: 'passthrough' }, (h) => assert.equal(labels(h).get(5).outlineWidth, 1)],
  ['label', 'outline', { source: 'attribute:group', method: 'categories', categories: { entries: [{ category: 0, value: 2 }], other: 0 } }, null],
  ['label', 'outlineColor', { source: 'fixed', fixed: { value: '#ffffff' } }, (h) => assert.equal(labels(h).get(0).outlineColor, '#ffffff')],
  ['label', 'outlineColor', { source: 'contrast' }, (h) => assert.equal(labels(h).size, NODES)],
  ['label', 'outlineColor', { source: 'node-color' }, null],
  ['label', 'outlineColor', { source: 'attribute:score', method: 'color-scale', scale: colorScaleOf([0, 1]) }, null],
  ['label', 'outlineColor', { source: 'attribute:rgb', method: 'passthrough' }, (h) => assert.equal(labels(h).get(5).outlineColor, 'rgba(0,255,0,1)')],
  ['label', 'outlineColor', { source: 'attribute:group', method: 'categories', categories: { entries: [{ category: 0, value: '#000000' }], other: '#ffffff' } }, null],
];

for (const [scope, channel, partial, check, extraCategories, laterCheck] of CASES) {
  const name = `${scope}.${channel} from ${partial.source}${partial.method ? ` by ${partial.method}` : ''}`;
  test(`edit-model-02: ${name}: the engine computes it and its config reads back into the same draft`, async () => {
    const helios = await engine();
    try {
      const draft = { scope, channel, ...structuredClone(partial) };
      if (extraCategories) Object.assign(draft.categories, extraCategories(helios));
      const result = applyDraft(helios, draft);
      assert.deepEqual(result.error, undefined, `refused: ${result.error}`);
      assert.equal(result.applied, true);
      if (scope !== 'label') helios.apply();
      const verify = laterCheck ?? check;
      verify?.(helios);
      const live = helios.behavior.mappers.getChannelConfig(scope, channel);
      if (draft.source !== 'layout') assert.ok(live, 'the engine has a config');
      assert.deepEqual(draftFromConfig(helios, scope, channel, live), draft, 'live config reads back');
      // The serialized form (what a saved workspace holds) reads back too.
      const saved = helios.behavior.mappers.getSerializedChannelConfig(scope, channel);
      if (saved) assert.deepEqual(draftFromConfig(helios, scope, channel, saved), draft, 'saved config reads back');
    } finally {
      helios.network.dispose();
    }
  });
}

test('edit-model-02: the matrix covers every channel and every method the model offers for it', () => {
  const covered = new Set(CASES.map(([scope, channel, draft]) => `${scope}.${channel}.${draft.method ?? draft.source}`));
  const missing = [];
  const attributes = [
    { type: 'Float', dimension: 1 }, { type: 'Category', dimension: 1 }, { type: 'Float', dimension: 3 },
    { type: 'Float', dimension: 4 }, { type: 'Float', dimension: 2 }, { type: 'Float', dimension: 8 },
  ];
  for (const scope of CHANNEL_SCOPES) {
    for (const { id } of listChannels(scope)) {
      const methods = new Set(attributes.flatMap((attribute) => channelMethods(scope, id, { ...attribute })));
      for (const method of [...methods, 'fixed']) if (!covered.has(`${scope}.${id}.${method}`)) missing.push(`${scope}.${id}.${method}`);
    }
  }
  assert.deepEqual(missing, []);
});

// ---------------------------------------------------------------------------
// The phase's done-criterion in miniature: saved configurations the 0.12
// panel writes load into drafts and are written back unchanged.

const PANEL_FIXTURE = {
  node: {
    color: { type: 'colormap', attributes: 'score', colormap: 'interpolateInferno', domain: [0, 1], transformType: 'linear', transformPower: 1, alpha: 1, clamp: true },
    size: { type: 'linear', attributes: 'score', domain: [0, 1], range: [1, 20], transformType: 'log1p', transformPower: 1, defaultValue: 4,
      rules: [{ __ui: { op: 'eq', rhs: -1, out: 0 }, value: 0 }, { __ui: { op: 'nan', rhs: -1, out: 1 }, value: 1 }] },
    opacity: { type: 'constant', value: 0.75 },
    shape: { type: 'threshold', attributes: 'score', domain: [0.5], range: ['circle', 'square'], defaultValue: 'circle' },
    outline: { type: 'constant', value: 0.5 },
    outlineColor: { type: 'colormap', attributes: '$index', colormap: 'interpolateViridis', domain: [-5, 5], transformType: 'power', transformPower: 2, alpha: 0.5,
      clamp: { min: true, max: false }, divergent: true, defaultValue: '#888888ff',
      rules: [{ __ui: { op: 'gte', rhs: 3, out: '#ff0000ff' }, value: '#ff0000ff' }] },
    position: { type: 'passthrough', attributes: 'place' },
  },
  edge: {
    color: { type: 'nodeAttribute', nodeAttribute: 'color', endpoints: 'source', attributes: ['@node.color'] },
    width: { type: 'linear', attributes: 'weight', domain: [1, 5], range: [0.5, 6], transformType: 'linear', transformPower: 1 },
    opacity: { type: 'constant', value: { source: 0.2, target: 0.9 } },
    decoration: { type: 'categorical', attributes: 'kind', domain: [1, 0], range: ['dashed', 'arrow'], defaultValue: 'solid',
      meta: { categorical: { sortOrder: 'manual', maxCategories: null, palette: 'category18', preferScheme: true } } },
  },
  label: {
    color: { type: 'categorical', attributes: 'group', domain: [2, 0, 1], range: ['#ff0000', '#00ff00', '#0000ff'], defaultValue: '#888888ff',
      meta: { categorical: { sortOrder: 'frequency', maxCategories: 2, palette: 'category18', preferScheme: false }, name: 'Groups' } },
    size: { type: 'categorical', attributes: 'group', domain: [0, 1], range: [10, 24], defaultValue: 12,
      meta: { categorical: { sortOrder: 'natural', maxCategories: null, palette: 'category18', preferScheme: true, numericRange: [10, 24], numericDirection: 'desc' } } },
    weight: { type: 'constant', value: 'bold' },
    style: { type: 'constant', value: null },
    outline: { type: 'passthrough', attributes: 'score' },
    outlineColor: { type: 'constant', value: 'auto-contrast' },
  },
};

test('P8 done-criterion: a fixture of panel configurations loads into drafts and is written back unchanged', async () => {
  const before = await engine();
  const after = await engine();
  try {
    const snapshot = (helios) => Object.fromEntries(CHANNEL_SCOPES.map((scope) => [scope,
      Object.fromEntries(Object.keys(PANEL_FIXTURE[scope]).map((channel) => [channel, helios.behavior.mappers.getSerializedChannelConfig(scope, channel)]))]));
    for (const [scope, channels] of Object.entries(PANEL_FIXTURE)) {
      for (const [channel, config] of Object.entries(channels)) {
        const live = { ...structuredClone(config), ...(config.rules ? { rules: config.rules.map((rule) => ({ ...rule, when: buildMapperRulePredicate(rule.__ui) })) } : {}) };
        assert.equal(before.behavior.mappers.setChannelConfig(scope, channel, live), true);
      }
    }
    // As a saved workspace holds it, restored into a fresh engine through the behaviour.
    const saved = before.behavior.mappers.serialize();
    after.behavior.mappers.restore(saved);
    for (const [scope, channels] of Object.entries(PANEL_FIXTURE)) {
      for (const [channel, config] of Object.entries(channels)) {
        const draft = draftFromConfig(after, scope, channel, after.behavior.mappers.getChannelConfig(scope, channel));
        assert.deepEqual(configFromDraft(after, draft), { config }, `${scope}.${channel}`);
        assert.equal(applyDraft(after, draft).applied, true, `${scope}.${channel} applies`);
      }
    }
    assert.deepEqual(snapshot(after), snapshot(before));
    before.apply();
    after.apply();
    for (const visual of ['color', 'size', 'outlineColor', 'position']) {
      const dimension = NODE_VISUAL_SOURCES[visual].dimension;
      assert.deepEqual(readNode(after, visual, dimension), readNode(before, visual, dimension), visual);
    }
    assert.deepEqual(readEdge(after, VISUAL_ATTRIBUTE_NAMES.EDGE_WIDTH_ATTRIBUTE, 2), readEdge(before, VISUAL_ATTRIBUTE_NAMES.EDGE_WIDTH_ATTRIBUTE, 2));
    assert.deepEqual([...labels(after)], [...labels(before)]);
  } finally {
    before.network.dispose();
    after.network.dispose();
  }
});

test('edit-model-02: the engine default edge colour (nodeToEdge) reads as Node · color and is written as nodeAttribute with the same result', async () => {
  const helios = await engine();
  try {
    helios.edgeMapper.channel('color').from('@node.color').nodeToEdge().done();
    helios.nodeMapper.channel('color').from('score').colormap('interpolateViridis', { domain: [0, 1] }).done();
    helios.apply();
    const firstConfig = structuredClone(config(helios).edge.color);
    const draft = draftFromConfig(helios, 'edge', 'color', helios.behavior.mappers.getChannelConfig('edge', 'color'));
    assert.deepEqual(draft, { scope: 'edge', channel: 'color', source: 'node:color', method: 'passthrough', endpoints: 'both' });
    assert.equal(applyDraft(helios, draft).applied, true);
    helios.apply();
    assert.equal(helios.behavior.mappers.getChannelConfig('edge', 'color').type, 'nodeAttribute');
    // The edge shader reads the node colour at both ends in either case.
    assert.deepEqual(config(helios).edge.color, firstConfig);
    assert.equal(firstConfig.source, 'node');
  } finally {
    helios.network.dispose();
  }
});

test('edit-model-02: a channel without a config reads as its unassigned source', () => {
  const fake = { nodeShape: () => 'by-id', edgeDecoration: () => 'state-bits' };
  assert.deepEqual(draftFromConfig(null, 'label', 'size', null), { scope: 'label', channel: 'size', source: 'label-settings' });
  assert.deepEqual(draftFromConfig(null, 'node', 'position', null), { scope: 'node', channel: 'position', source: 'layout' });
  assert.deepEqual(draftFromConfig(fake, 'node', 'shape', null), { scope: 'node', channel: 'shape', source: 'fixed', fixed: { cycle: true } });
  assert.deepEqual(draftFromConfig(fake, 'edge', 'decoration', null), { scope: 'edge', channel: 'decoration', source: 'state-flags' });
  assert.deepEqual(draftFromConfig(null, 'node', 'size', null), { scope: 'node', channel: 'size', source: 'fixed', fixed: { value: 8 } });
  assert.equal(draftFromConfig(null, 'node', 'width', null), null);
});

// ---------------------------------------------------------------------------

test('edit-model-03: connectDraft of a Float attribute to node size gives a linear config whose domain is the extent', async () => {
  const helios = await engine();
  try {
    const draft = await connectDraft(helios, 'node', 'size', 'score', { from: { fixed: { value: 5 } } });
    assert.deepEqual(draft, {
      scope: 'node', channel: 'size', source: 'attribute:score', method: 'scale', fixed: { value: 5 },
      scale: { domain: [0, 1], range: [1, 20], transform: 'linear', exponent: 1, overrides: [] },
    });
    assert.deepEqual(configFromDraft(helios, draft).config, {
      type: 'linear', attributes: 'score', domain: [0, 1], range: [1, 20], transformType: 'linear', transformPower: 1,
    });
    assert.deepEqual(disconnectDraft('node', 'size', draft), { scope: 'node', channel: 'size', source: 'fixed', fixed: { value: 5 } });
    assert.deepEqual(disconnectDraft('label', 'size', draft), { scope: 'label', channel: 'size', source: 'label-settings', fixed: { value: 5 } });
    assert.deepEqual(disconnectDraft('node', 'position'), { scope: 'node', channel: 'position', source: 'layout' });
    assert.deepEqual(await attributeExtent(helios.network, 'node', 'attribute:rank'), [0, 5]);
    assert.deepEqual(await attributeExtent(helios.network, 'node', 'index'), [0, 5]);
    assert.deepEqual(await attributeExtent(helios.network, 'edge', 'attribute:weight'), [1, 5]);
    assert.deepEqual(await attributeExtent(helios.network, 'edge', 'node:score'), [0, 1]);
    assert.equal(await attributeExtent(helios.network, 'node', 'attribute:place'), null);
    const colorDraft = await connectDraft(helios, 'node', 'color', 'attribute:score');
    assert.equal(colorDraft.method, 'color-scale');
    assert.deepEqual(colorDraft.scale.domain, [0, 1]);
    const categories = await connectDraft(helios, 'node', 'shape', 'attribute:group');
    const id = (label) => categoryId(helios, 'node', 'group', label);
    assert.deepEqual(categories.categories.entries, [{ category: id('a'), value: 'circle' }, { category: id('b'), value: 'square' }, { category: id('c'), value: 'diamond' }]);
    const sized = await connectDraft(helios, 'node', 'size', 'attribute:group');
    assert.deepEqual(sized.categories.entries.map((entry) => entry.value), [1, 10.5, 20]);
    const colored = await connectDraft(helios, 'label', 'color', 'attribute:name', { colors: ['#111111', '#222222'] });
    assert.deepEqual(colored.categories.entries.slice(0, 3).map((entry) => entry.value), ['#111111', '#222222', '#111111']);
    const ranged = await connectDraft(helios, 'edge', 'decoration', 'attribute:weight');
    assert.deepEqual(ranged.ranges, { bounds: [3], values: ['solid', 'dashed'], missing: 'solid' });
    assert.equal(applyDraft(helios, ranged).applied, true);
    assert.equal(await connectDraft(helios, 'node', 'shape', 'index'), null);
    const node = await connectDraft(helios, 'edge', 'width', 'node:score');
    assert.deepEqual(node, { scope: 'edge', channel: 'width', source: 'node:score', method: 'passthrough', endpoints: 'both' });
    const controller = new AbortController();
    controller.abort();
    assert.equal(await connectDraft(helios, 'node', 'size', 'score', { signal: controller.signal }), null);
  } finally {
    helios.network.dispose();
  }
});

test('edit-model-03: a scan over many nodes works in slices and leaves the network unchanged', async () => {
  const network = await HeliosNetwork.create();
  try {
    network.addNodes(5000);
    network.defineNodeAttribute('value', AttributeType.Double, 1);
    network.withBufferAccess(() => {
      const view = network.getNodeAttributeBuffer('value').view;
      for (let id = 0; id < 5000; id += 1) view[id] = id - 1000;
    });
    const names = network.getNodeAttributeNames();
    assert.deepEqual(await attributeExtent(network, 'node', 'attribute:value'), [-1000, 3999]);
    assert.deepEqual(network.getNodeAttributeNames(), names);
  } finally {
    network.dispose();
  }
});

test('edit-model-04: a config that holds a function reads as custom and is never written back', async () => {
  const helios = await engine();
  try {
    helios.nodeMapper.channel('size').from('score').scale((value) => value * 2).done();
    helios.nodeMapper.defaultMapper.getChannel('size').meta = { name: 'Doubled', description: 'Twice the score' };
    const live = helios.behavior.mappers.getChannelConfig('node', 'size');
    assert.equal(isEditableConfig(live), false);
    assert.equal(sourceOf(live, 'node', 'size'), 'custom');
    const draft = draftFromConfig(helios, 'node', 'size', live);
    assert.deepEqual(draft, { scope: 'node', channel: 'size', source: 'custom', custom: { name: 'Doubled', description: 'Twice the score' } });
    assert.deepEqual(configFromDraft(helios, draft), { error: 'custom' });
    assert.deepEqual(applyDraft(helios, draft), { applied: false, error: 'custom' });
    assert.equal(helios.behavior.mappers.getChannelConfig('node', 'size').scale, live.scale, 'the engine keeps the custom mapping');
    helios.nodeMapper.channel('color').from('score').colormap('interpolateViridis').rule({ when: () => true, value: '#000000' }).done();
    assert.equal(sourceOf(helios.behavior.mappers.getChannelConfig('node', 'color'), 'node', 'color'), 'custom');
    helios.nodeMapper.channel('outline').from(['score', 'rank']).linear([0, 1], [0, 1]).done();
    assert.equal(sourceOf(helios.behavior.mappers.getChannelConfig('node', 'outline'), 'node', 'outline'), 'custom');
    assert.equal(sourceOf(helios.behavior.mappers.getSerializedChannelConfig('node', 'size'), 'node', 'size'), 'custom');
  } finally {
    helios.network.dispose();
  }
});

test('configFromDraft refuses what the engine would not accept', async () => {
  const helios = await engine();
  try {
    const error = (draft) => configFromDraft(helios, draft).error;
    assert.equal(error({ scope: 'node', channel: 'width', source: 'fixed' }), 'channel');
    assert.equal(error({ scope: 'node', channel: 'size', source: 'layout' }), 'source');
    assert.equal(error({ scope: 'node', channel: 'size', source: 'contrast' }), 'source');
    assert.equal(error({ scope: 'edge', channel: 'decoration', source: 'node:color' }), 'source');
    assert.equal(error({ scope: 'edge', channel: 'width', source: 'visual:size' }), 'source');
    assert.equal(error({ scope: 'node', channel: 'size', source: 'attribute:place', method: 'scale', scale: { domain: [0, 1] } }), 'method');
    assert.equal(error({ scope: 'node', channel: 'size', source: 'attribute:score' }), 'method');
    assert.equal(error({ scope: 'node', channel: 'color', source: 'attribute:name', method: 'categories', categories: { entries: [{ category: 'n1', value: '#ff0000' }] } }), 'categorize');
    assert.equal(error({ scope: 'node', channel: 'color', source: 'attribute:group', method: 'categories', categories: { entries: [] } }), 'categories');
    assert.equal(error({ scope: 'node', channel: 'shape', source: 'attribute:score', method: 'ranges', ranges: { bounds: [2, 1], values: ['circle', 'square', 'star'] } }), 'ranges');
    assert.equal(error({ scope: 'node', channel: 'shape', source: 'attribute:score', method: 'ranges', ranges: { bounds: [1], values: ['circle'] } }), 'ranges');
    assert.equal(error({ scope: 'node', channel: 'shape', source: 'attribute:score', method: 'ranges', ranges: { bounds: [1], values: ['circle', 'hexagon'] } }), 'value');
    assert.equal(error({ scope: 'node', channel: 'shape', source: 'fixed', fixed: { value: 'hexagon' } }), 'value');
    assert.equal(error({ scope: 'node', channel: 'size', source: 'attribute:score', method: 'scale', scale: { domain: [0, NaN] } }), 'domain');
    assert.equal(error({ scope: 'label', channel: 'size', source: 'attribute:score', method: 'scale', scale: { domain: [0, 1], transform: 'percentile' } }), 'percentile');
    // What the model refuses, the engine refuses too.
    assert.throws(() => helios.behavior.mappers.setChannelConfig('node', 'shape', { type: 'threshold', attributes: 'score', domain: [2, 1], range: ['circle', 'square', 'star'] }), RangeError);
    assert.throws(() => helios.behavior.mappers.setChannelConfig('label', 'size', { type: 'linear', attributes: 'score', domain: [0, 1], transformType: 'percentile' }), RangeError);
  } finally {
    helios.network.dispose();
  }
});

test('the override predicate is the engine’s', () => {
  const inputs = [-1, 0, 0.5, 1, NaN, null, undefined, [0.5], { score: 1 }, Infinity];
  for (const op of ['eq', 'lt', 'lte', 'gt', 'gte', 'nan', 'nullish', 'other']) {
    const spec = { op, rhs: 0.5 };
    assert.deepEqual(inputs.map(rulePredicate(spec)), inputs.map(buildMapperRulePredicate(spec)), op);
  }
});

// ---------------------------------------------------------------------------
// 3.1 and 3.2: channels and sources.

test('listChannels describes the engine’s channels, in the specification’s order, with the engine’s choices', () => {
  assert.deepEqual(listChannels('node').map((channel) => channel.id), ['color', 'size', 'opacity', 'shape', 'outline', 'outlineColor', 'position']);
  assert.deepEqual(listChannels('edge').map((channel) => channel.id), ['color', 'width', 'opacity', 'decoration']);
  assert.deepEqual(listChannels('label').map((channel) => channel.id), Object.keys(LABEL_CHANNELS));
  assert.deepEqual(listChannels('label').map((channel) => channel.label), Object.values(LABEL_CHANNELS));
  assert.deepEqual(listChannels('nope'), []);
  assert.deepEqual(channelInfo('node', 'shape').choices.map((choice) => choice.value), [...NODE_SHAPES]);
  assert.deepEqual(channelInfo('edge', 'decoration').choices.map((choice) => choice.value), [...EDGE_DECORATIONS]);
  assert.deepEqual(channelInfo('label', 'weight').choices.map((choice) => choice.value), LABEL_STYLE_VALUES.weight);
  assert.deepEqual(channelInfo('label', 'style').choices.map((choice) => choice.value), LABEL_STYLE_VALUES.style);
  assert.equal(channelInfo('edge', 'width').colorToken, '--helios-ui-channel-size');
  assert.equal(channelInfo('node', 'outlineColor').colorToken, '--helios-ui-channel-outline-color');
  assert.ok(Object.isFrozen(channelInfo('node', 'color').fallback) && Object.isFrozen(listChannels('node')));
  assert.equal(EDGE_STATE_ATTRIBUTE, VISUAL_ATTRIBUTE_NAMES.EDGE_STATE_ATTRIBUTE);
  for (const [alias, { internal }] of Object.entries(NODE_VISUAL_SOURCES)) assert.equal(VISUAL_ATTRIBUTES[alias], internal);
  const tokens = readFileSync(new URL('../src/ui/theme/tokens.js', import.meta.url), 'utf8');
  for (const scope of CHANNEL_SCOPES) {
    for (const channel of listChannels(scope)) assert.ok(tokens.includes(`'${channel.colorToken.slice('--helios-ui-'.length)}'`), channel.colorToken);
  }
  assert.equal(unassignedSource('label', 'color'), 'label-settings');
  assert.equal(unassignedSource('node', 'position'), 'layout');
  assert.equal(unassignedSource('edge', 'width'), 'fixed');
});

test('listSources lists the sources in the mockup’s order', async () => {
  const helios = await engine();
  try {
    const ids = (scope, channel) => listSources(helios, scope, channel).map((source) => source.id);
    assert.deepEqual(ids('node', 'size'), ['fixed', 'index', 'attribute:score', 'attribute:rank', 'attribute:flag', 'attribute:group', 'attribute:name', 'visual:size', 'visual:outline']);
    assert.deepEqual(ids('node', 'color'), ['fixed', 'index', 'attribute:score', 'attribute:rank', 'attribute:flag', 'attribute:group', 'attribute:name',
      'attribute:place', 'attribute:rgba', 'attribute:rgb', 'visual:color', 'visual:size', 'visual:outline', 'visual:outlineColor', 'visual:position']);
    assert.deepEqual(ids('node', 'position'), ['layout', 'fixed', 'attribute:place', 'attribute:rgb', 'visual:position']);
    assert.deepEqual(ids('edge', 'decoration'), ['fixed', 'attribute:weight', 'attribute:kind', 'attribute:code', 'state-flags']);
    assert.deepEqual(ids('edge', 'color'), ['fixed', 'index', 'attribute:weight', 'attribute:kind', 'attribute:tint', 'attribute:ends', 'attribute:code',
      'node:score', 'node:rank', 'node:flag', 'node:group', 'node:name', 'node:rgba', 'node:color', 'node:size', 'node:outline', 'node:outlineColor']);
    assert.deepEqual(ids('edge', 'width'), ['fixed', 'index', 'attribute:weight', 'attribute:kind', 'attribute:pair', 'attribute:code',
      'node:score', 'node:rank', 'node:flag', 'node:group', 'node:name', 'node:size', 'node:outline']);
    assert.deepEqual(ids('label', 'outlineColor'), ['label-settings', 'fixed', 'index', 'attribute:score', 'attribute:rank', 'attribute:flag', 'attribute:group',
      'attribute:name', 'attribute:place', 'attribute:rgba', 'attribute:rgb', 'node-color', 'contrast']);
    assert.deepEqual(ids('label', 'style'), ['label-settings', 'fixed', 'attribute:group', 'attribute:name']);
    const node = listSources(helios, 'edge', 'width').at(-1);
    assert.equal(node.label, 'Node · outline');
    helios.network.defineNodeAttribute('_score', AttributeType.Float, 1);
    assert.ok(!ids('node', 'size').includes('attribute:_score'));
    assert.ok(listSources(helios, 'node', 'size', { internal: true }).some(({ id }) => id === 'attribute:_score'));
    assert.deepEqual(listSources(null, 'node', 'position').map((source) => source.id), ['layout', 'fixed', 'visual:position']);
  } finally {
    helios.network.dispose();
  }
});

// ---------------------------------------------------------------------------
// edit-model-01: channelMethods equals the mockup's `types` (style-views.js
// lines 121 to 148, f7f29cd), copied here as the oracle with its type codes.

function mockupTypes(tab, channel, info, attribute) {
  const numeric = (type) => [1, 2, 3, 4, 5, 9, 10].includes(type);
  if (!info) return [];
  const dim = info.dimension ?? 1;
  if (channel === 'position') return dim === 3 && numeric(info.type) ? ['Passthrough'] : [];
  if ((info.type === 0 || info.type === 6) && dim === 1) return ['Categories'];
  if (!numeric(info.type)) return [];
  if (channel === 'shape' || channel === 'decoration') {
    if (dim !== 1 || attribute === 'Index') return [];
    return [...(info.type !== 1 ? ['Ranges'] : []), ...(channel === 'decoration' ? ['Passthrough'] : [])];
  }
  if (channel === 'style' || channel === 'weight') return [];
  const color = ['color', 'outlineColor'].includes(channel);
  const direct = color ? (tab === 'edges' ? [4, 8] : [3, 4]).includes(dim) : dim === 1 || (tab === 'edges' && dim === 2);
  return [...(dim === 1 ? [color ? 'Color scale' : 'Scale'] : []), ...(direct ? ['Passthrough'] : [])];
}

test('edit-model-01: channelMethods equals the mockup’s types for every attribute type, dimension and channel', () => {
  const names = { Passthrough: 'passthrough', Categories: 'categories', Ranges: 'ranges', 'Color scale': 'color-scale', Scale: 'scale' };
  const tabs = { node: 'nodes', edge: 'edges', label: 'labels' };
  let pairs = 0;
  for (const [typeName, code] of Object.entries(AttributeType)) {
    if (typeName === 'Unknown') continue;
    for (const dimension of [1, 2, 3, 4, 8]) {
      for (const scope of CHANNEL_SCOPES) {
        for (const { id } of listChannels(scope)) {
          const expected = mockupTypes(tabs[scope], id, { type: code, dimension }, 'attr').map((name) => names[name]);
          assert.deepEqual(channelMethods(scope, id, { name: 'attr', type: typeName, dimension }), expected, `${typeName}×${dimension} → ${scope}.${id}`);
          pairs += 1;
        }
      }
    }
  }
  for (const scope of CHANNEL_SCOPES) {
    for (const { id } of listChannels(scope)) {
      const expected = mockupTypes(tabs[scope], id, { type: 3, dimension: 1 }, 'Index').map((name) => names[name]);
      assert.deepEqual(channelMethods(scope, id, 'index'), expected, `Index → ${scope}.${id}`);
    }
  }
  assert.ok(pairs > 1000);
});

test('edit-model-05: the model imports nothing from the DOM and nothing outside core/ and the editors’ and data folders', () => {
  for (const file of ['channels.js', 'channelSources.js', 'channelDraft.js']) {
    const source = readFileSync(new URL(`../src/ui/components/editors/${file}`, import.meta.url), 'utf8');
    for (const [, specifier] of source.matchAll(/from\s+'([^']+)'/g)) {
      assert.match(specifier, /^(\.\/(channels|channelSources)\.js|\.\.\/\.\.\/core\/strings\.en\.js|\.\.\/data\/(attributes|elementIds)\.js)$/, `${file} imports ${specifier}`);
    }
    assert.doesNotMatch(source.replace(/\/\*[\s\S]*?\*\//g, ''), /\b(document|window|HTMLElement|customElements)\b/, file);
  }
});

test('edge ends mix node scales, raw inputs and paired edge attributes across a workspace round trip', async () => {
  const h = await engine();
  const restored = await engine();
  try {
    const set = (channel, draft) => assert.equal(applyDraft(h, { scope: 'edge', channel, ...draft }).applied, true);
    set('width', { source: 'attribute:pair', method: 'passthrough' });
    set('widthFrom', await connectDraft(h, 'edge', 'widthFrom', 'node:score'));
    set('colorFrom', { source: 'node:group', method: 'categories', categories: {
      entries: [{ category: categoryId(h, 'node', 'group', 'a'), value: '#ff0000' }], other: '#00ff00',
    } });
    set('colorTo', await connectDraft(h, 'edge', 'colorTo', 'node:rgba'));
    set('opacity', { source: 'node:rank', method: 'scale', scale: scaleOf([0, 5], [0, 1]) });
    const check = (instance) => {
      instance.apply();
      near(readEdge(instance, VISUAL_ATTRIBUTE_NAMES.EDGE_WIDTH_ATTRIBUTE, 2)[2], [0.4, 12], 'mixed width');
      near(readEdge(instance, VISUAL_ATTRIBUTE_NAMES.EDGE_COLOR_ATTRIBUTE, 8)[0], [1, 0, 0, 1, 0.2, 0, 0.8, 1], 'color from and to');
      near(readEdge(instance, VISUAL_ATTRIBUTE_NAMES.EDGE_OPACITY_ATTRIBUTE, 2)[2], [0.6, 0.4], 'node scale');
    };
    check(h);
    const shared = draftFromConfig(h, 'edge', 'opacity', h.behavior.mappers.getChannelConfig('edge', 'opacity'));
    assert.equal(shared.source, 'node:rank');
    assert.deepEqual(shared.scale.domain, [0, 5]);
    assert.equal(configFromDraft(h, shared).config.value.both.nodeAttribute, 'rank');
    restored.behavior.mappers.restore(JSON.parse(JSON.stringify(h.behavior.mappers.serialize())));
    check(restored);
    set('widthTo', await connectDraft(h, 'edge', 'widthTo', 'node:$index'));
    h.apply();
    near(readEdge(h, VISUAL_ATTRIBUTE_NAMES.EDGE_WIDTH_ATTRIBUTE, 2)[4], [0.8, 6], 'node index uses the target id');
    set('colorFrom', disconnectDraft('edge', 'colorFrom'));
    h.apply();
    near(readEdge(h, VISUAL_ATTRIBUTE_NAMES.EDGE_COLOR_ATTRIBUTE, 8)[1], [0.4, 0.4, 0.9, 0.5, 0.4, 0, 0.6, 1], 'disconnect preserves target');
  } finally {
    h.network.dispose();
    restored.network.dispose();
  }
});
