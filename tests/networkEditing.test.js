import test from 'node:test';
import assert from 'node:assert/strict';
import HeliosNetwork, { AttributeType } from 'helios-network';
import { readAttributeDescription, writeAttributeDescription } from '../src/ui/components/data/attributes.js';
import { inspectSelectedNodes, writeSelectedNodeAttribute } from '../src/editing/networkElements.js';
import { Helios } from '../src/Helios.js';
import { VisualAttributes } from '../src/pipeline/VisualAttributes.js';
import { MapperCollection, createDefaultMappers } from '../src/pipeline/Mapper.js';
import { EDGE_WIDTH_ATTRIBUTE, NODE_POSITION_ATTRIBUTE, NODE_SIZE_ATTRIBUTE } from '../src/pipeline/constants.js';

async function makeView(t) {
  const network = await HeliosNetwork.create({ directed: true });
  network.addNodes(4);
  const view = Object.create(Helios.prototype);
  const renders = { count: 0 };
  Object.assign(view, {
    network, options: { mode: '2d', layout: { type: 'static' } }, layers: { size: { width: 300, height: 300 } },
    visuals: new VisualAttributes(network), emit() {}, _markAutoFitDirty() {}, _requestLayoutReheat() {},
    scheduler: { requestGeometry: () => { renders.count++; }, requestRender() {}, requestLayout() {} },
  });
  const defaults = createDefaultMappers(network);
  view.nodeMapper = new MapperCollection('node', network);
  view.edgeMapper = new MapperCollection('edge', network);
  view.nodeMapper.setDefault(defaults.nodeMapper);
  view.edgeMapper.setDefault(defaults.edgeMapper);
  view._observeBackingNetwork();
  t.after(() => { view._stopObservingNetwork(); network.dispose(); });
  return { view, network, renders };
}

test('individual edits enforce permission, types, endpoint validity and vector atomicity', async t => {
  const { view, network } = await makeView(t);
  network.defineNodeAttribute('vector', AttributeType.Integer, 2);
  network.defineNodeAttribute('visible', AttributeType.Boolean);
  network.defineEdgeAttribute('relation', AttributeType.String);
  network.defineNodeAttribute('payload', AttributeType.Javascript);
  assert.equal(view.editing(), false);
  assert.throws(() => view.addNode(), /disabled/);
  view.editing(true);
  assert.throws(() => view.addNode({ position: [Infinity, 0] }), /position/);
  assert.equal(network.nodeCount, 4);
  const id = view.addNode({ position: [15, -5] });
  assert.deepEqual(network.withBufferAccess(() => Array.from(network.getNodeAttributeBuffer(NODE_POSITION_ATTRIBUTE).view.slice(id*3,id*3+3))), [15,-5,0]);
  view.setElementAttribute('node', id, 'vector', [3, -7]).setElementAttribute('node', id, 'visible', true);
  assert.throws(() => view.setElementAttribute('node', id, 'vector', [3, 1e12]), /Invalid/);
  network.withBufferAccess(() => network.getNodeAttributeBuffer('payload').set(id, new Uint8Array(16)));
  const fields = view.inspectElement('node', id).attributes;
  const payload = fields.find(field => field.name === 'payload');
  assert.equal(payload.editable, false);
  assert.equal(payload.value, 'Uint8Array (16 bytes)');
  assert.deepEqual(fields.find(field => field.name === 'vector').value, [3, -7]);
  assert.equal(fields.find(field => field.name === 'visible').value, true);
  assert.ok(fields.every(field => !field.name.startsWith('_helios_')));
  assert.throws(() => view.addEdge(-1, id), /endpoints/);
  assert.throws(() => view.addEdge(2 ** 32, id), /endpoints/);
  const edge = view.addEdge(id, id);
  view.setElementAttribute('edge', edge, 'relation', 'recursive');
  assert.deepEqual(view.inspectElement('edge', edge), {
    scope: 'edge', id: edge, source: id, target: id,
    attributes: [{ name: 'relation', type: 'string', editable: true, dimension: 1, value: 'recursive' }],
  });
  view.editing(false);
  assert.throws(() => view.setElementAttribute('edge', edge, 'relation', ''), /disabled/);
  network.removeNodes([id]);
  assert.equal(view.inspectElement('edge', edge), null);
});

test('automatic direct writes refresh idle geometry once and single edits remap only their rows', async t => {
  const { view, network, renders } = await makeView(t);
  network.nodeAttribute('score', [0, 1, 2, 3]);
  view.nodeMapper.channel('size').from('score').linear([0, 10], [1, 11]).done();
  view.mappersDirty = true;
  view._applyMappersSafely();
  await Promise.resolve();
  const size = id => network.withBufferAccess(() => network.getNodeAttributeBuffer(NODE_SIZE_ATTRIBUTE).view[id]);
  assert.equal(size(2), 3);
  const apply = view.visuals.applyNodeMapper.bind(view.visuals);
  const scopes = [];
  view.visuals.applyNodeMapper = (mapper, config, rows) => {
    scopes.push(rows);
    return apply(mapper, config, rows);
  };
  view.editing(true);
  const before = renders.count;
  view.setElementAttribute('node', 2, 'score', 7);
  view.setElementAttribute('node', 2, 'score', 9);
  await Promise.resolve();
  assert.deepEqual(scopes, [[2]]);
  assert.equal(size(2), 10);
  assert.equal(renders.count, before+1);
  network.nodeAttribute('score', [1,2,3,4]);
  await Promise.resolve();
  assert.equal(size(2), 4);
  network.withBufferAccess(() => { network.getNodeAttributeBuffer('score').view[1] = 7; });
  network.bumpNodeAttributeVersion('score');
  await Promise.resolve();
  assert.equal(size(1), 8);
  view.editing(false);
  const [id] = network.addNodes(1);
  network.addEdges([[0, id]]);
  await Promise.resolve();
  assert.deepEqual(scopes.at(-1), [id]);
});

test('deletion counts incident edges once and prevents a reused ID inheriting selection', async t => {
  const { view, network } = await makeView(t);
  const edges = network.addEdges([[0, 1], [1, 2], [2, 1], [3, 3]]);
  const state = { selectedNodes: new Set([1]), selectedEdges: new Set([edges[0], edges[3]]) };
  view.behaviors = { get: () => ({
    state, selectNodes(ids) { ids.forEach(id => state.selectedNodes.delete(id)); },
    selectEdges(ids) { ids.forEach(id => state.selectedEdges.delete(id)); },
  }) };
  assert.throws(() => view.deleteSelection(), /disabled/);
  view.editing(true);
  assert.deepEqual(view.deleteSelection(), { nodes: 1, edges: 4 });
  assert.equal(state.selectedEdges.size + state.selectedNodes.size, 0);
  state.selectedNodes.add(1000);
  state.selectedEdges.add(2000);
  assert.deepEqual(view.deleteSelection(), { nodes: 0, edges: 0 });
  assert.equal(state.selectedEdges.size + state.selectedNodes.size, 0);
  const replacement = view.addNode();
  assert.equal(replacement, 1);
  assert.equal(state.selectedNodes.has(replacement), false);
});

test('a large network remaps one edited row and seeds only new rows', async t => {
  const { view, network } = await makeView(t);
  network.addNodes(1_000_000 - network.nodeCount);
  network.defineNodeAttribute('score', AttributeType.Float);
  view.nodeMapper.channel('size').from('score').linear([0, 10], [1, 11]).done();
  view.mappersDirty = true;
  view._applyMappersSafely();
  await Promise.resolve();
  const applied = [];
  const apply = view.visuals.applyNodeMapper.bind(view.visuals);
  view.visuals.applyNodeMapper = (mapper, config, rows) => {
    applied.push(rows ? rows.length : network.nodeCount);
    return apply(mapper, config, rows);
  };
  const id = 999_999;
  view.editing(true);
  view.setElementAttribute('node', id, 'score', 5);
  await Promise.resolve();
  assert.deepEqual(applied, [1]);
  assert.equal(network.withBufferAccess(() => network.getNodeAttributeBuffer(NODE_SIZE_ATTRIBUTE).view[id]), 6);
  const ids = [0, id];
  const score = () => inspectSelectedNodes(network, ids).attributes.find(field => field.name === 'score');
  assert.deepEqual(score().mixed, [true]);
  assert.throws(() => writeSelectedNodeAttribute(network, ids, 'score', [Infinity], [0]), /Invalid/);
  writeSelectedNodeAttribute(network, ids, 'score', [3], [0]);
  await Promise.resolve();
  assert.deepEqual(score().mixed, [false]);
  assert.equal(score().value, 3);
  assert.deepEqual(applied, [1, 2]);
  network.removeNodes([id]);
  network.addNodes(1);
  await Promise.resolve();
  assert.deepEqual(applied, [1, 2, 1]);
});

test('state aliases and dictionary remaps update mapped node and edge values', async t => {
  const { network, view } = await makeView(t);
  const [edge] = network.addEdges([[0, 1]]);
  network.defineEdgeAttribute('group', AttributeType.Category);
  network.setEdgeAttributeCategoryDictionary('group', [{ id: 1, label: 'A' }]);
  network.edgeAttribute('group', [1]);
  view.nodeMapper.channel('size').from('state').linear([0, 128], [1, 9]).done();
  view.edgeMapper.channel('width').from('group').categorical([1, 2], [2, 5]).done();
  view.mappersDirty = true;
  view._applyMappersSafely();
  await Promise.resolve();
  view.nodeState([1], 128);
  network.setEdgeAttributeCategoryDictionary('group', [{ id: 2, label: 'A' }]);
  await Promise.resolve();
  assert.equal(network.withBufferAccess(() => network.getNodeAttributeBuffer(NODE_SIZE_ATTRIBUTE).view[1]), 9);
  assert.equal(network.withBufferAccess(() => network.getEdgeAttributeBuffer('_helios_visuals_edge_width').view[edge]), 5);
  const group = view.inspectElement('edge', edge).attributes.find(f => f.name === 'group');
  assert.equal(group.value, 2);
  assert.equal(group.choices.find(choice => choice.id === 2).label, 'A');
});

test('removal clears highlights, hover and camera references before ID reuse', async t => {
  const { network, view } = await makeView(t);
  const [edge] = network.addEdges([[1, 2]]);
  view._highlightSources = new Map();
  view._highlightUnion = { nodes: new Set(), edges: new Set() };
  view._setHighlightSource('legend:click', { nodes: [1], edges: [edge] });
  view._highlightConnectedEdges = true;
  const [extra] = network.addEdges([[1, 3]]);
  assert.ok(view._highlightUnion.edges.has(extra));
  view._cameraControlConfig = { targetNodeIndices: [0, 1], followTarget: true };
  view.cameraControls = options => Object.assign(view._cameraControlConfig, options);
  view.renderer = { graphLayer: { hoveredNodeIndex: 1, hoveredEdgeIndex: edge } };
  network.removeNodes([1]);
  const [replacement] = network.addNodes(1);
  assert.equal(replacement, 1);
  assert.deepEqual([...view._highlightUnion.nodes], []);
  assert.deepEqual([...view._highlightUnion.edges], []);
  assert.deepEqual([...view._highlightSources.get('legend:click').nodes], []);
  assert.deepEqual(view._cameraControlConfig.targetNodeIndices, [0]);
  assert.equal(view._cameraControlConfig.followTarget, true);
  assert.equal(view.renderer.graphLayer.hoveredNodeIndex, 0xffffffff);
  assert.equal(view.renderer.graphLayer.hoveredEdgeIndex, 0xffffffff);
  assert.equal(network.withBufferAccess(() => network.getNodeAttributeBuffer('_helios_visuals_state').view[replacement]), 0);
});

test('saving immediately after a mixed batch persists mapped values and the surviving topology', async t => {
  const { network, view } = await makeView(t);
  let dirty = 0;
  view.storage = { markNetworkDirty() { dirty++; } };
  network.nodeAttribute('score', [1, 2, 3, 4]);
  view.nodeMapper.channel('size').from('score').linear([0, 10], [1, 11]).done();
  view.mappersDirty = true;
  view._applyMappersSafely();
  network.addEdges([[0, 1], [1, 2]]);
  await Promise.resolve();
  const before = dirty;
  network.removeNodes([2]);
  view.editing(true).setElementAttribute('node', 0, 'score', 8);
  const saved = await view.saveNetwork('bxnet', { output: 'blob' });
  const restored = await HeliosNetwork.fromBXNet(await saved.arrayBuffer());
  t.after(() => restored.dispose());
  assert.equal(restored.nodeCount, 3);
  assert.equal(restored.edgeCount, 1);
  assert.ok(restored.getNodeAttributeInfo(NODE_SIZE_ATTRIBUTE));
  assert.equal(restored.withBufferAccess(() => restored.getNodeAttributeBuffer(NODE_SIZE_ATTRIBUTE).view[0]), 9);
  assert.equal(dirty, before + 1);
});

test('paired edge widths follow edits to node inputs and mapped node visuals', async t => {
  const { network, view } = await makeView(t);
  network.addEdges([[0, 1], [1, 0]]);
  network.nodeAttribute('score', [1, 2, 3, 4]);
  network.nodeAttribute('capacity', [4, 5, 6, 7]);
  view.nodeMapper.channel('size').from('score').linear([0, 10], [1, 11]).done();
  view.edgeMapper.defaultMapper.setChannel('width', { type: 'edgeEndpoints', value: {
    source: { type: 'nodeAttribute', nodeAttribute: 'capacity' },
    target: { type: 'nodeAttribute', nodeAttribute: 'size' },
  } });
  view.edgeMapper.touch();
  view.mappersDirty = true;
  view._applyMappersSafely();
  const values = () => network.withBufferAccess(() => Array.from(network.getEdgeAttributeBuffer(EDGE_WIDTH_ATTRIBUTE).view.subarray(0, 4)));
  await Promise.resolve();
  assert.deepEqual(values(), [4, 3, 5, 2]);
  view.editing(true).setElementAttribute('node', 1, 'score', 8);
  await Promise.resolve();
  assert.deepEqual(values(), [4, 9, 5, 2]);
  view.setElementAttribute('node', 0, 'capacity', 7);
  await Promise.resolve();
  assert.deepEqual(values(), [7, 9, 5, 2]);
});

test('editing a direct node-sourced edge channel keeps the original node storage', async t => {
  const { network, view, renders } = await makeView(t);
  network.addEdges([[0, 1], [0, 2], [0, 3]]);
  network.nodeAttribute('capacity', [1, 2, 3, 4]);
  view.edgeMapper.channel('width').nodeAttribute('capacity', 'source').done();
  view.mappersDirty = true;
  view._applyMappersSafely();
  await Promise.resolve();
  let mappedEdges = 0;
  const apply = view.visuals.applyEdgeMapper.bind(view.visuals);
  view.visuals.applyEdgeMapper = (...args) => { mappedEdges++; return apply(...args); };
  const before = renders.count;
  view.editing(true).setElementAttribute('node', 0, 'capacity', 5);
  await Promise.resolve();
  assert.equal(renders.count, before + 1);
  assert.equal(mappedEdges, 0);
  assert.equal(network.__heliosVisualConfig.edge.width.source, 'node');
  assert.equal(network.__heliosVisualConfig.edge.width.nodeAttribute, 'capacity');
  assert.equal(network.hasEdgeAttribute('_helios_visuals_edge_width'), false);
});

test('selected node inspection compares multi-category entries and their weights', async t => {
  const { network } = await makeView(t);
  network.defineNodeMultiCategoryAttribute('tags', true);
  network.setNodeMultiCategoryEntry('tags', 0, ['A', 'B'], [1, 0.5]);
  network.setNodeMultiCategoryEntry('tags', 3, ['A', 'B'], [1, 0.5]);
  const mixed = () => inspectSelectedNodes(network, [0, 3]).attributes.find(field => field.name === 'tags').mixed;
  assert.deepEqual(mixed(), [false]);
  network.setNodeMultiCategoryEntry('tags', 3, ['A', 'B'], [1, 0.25]);
  assert.deepEqual(mixed(), [true]);
});

test('attribute descriptions are optional scoped metadata and round-trip with the graph', async t => {
  const { view, network } = await makeView(t);
  const store = '_helios_attribute_descriptions';
  const node = { scope: 'node', name: 'a.b' };
  const edge = { scope: 'edge', name: 'a.b' };
  const graph = { scope: 'network', name: 'title' };
  network.addEdges([[0, 1]]);
  network.defineNodeAttribute(node.name, AttributeType.Float);
  network.defineEdgeAttribute(edge.name, AttributeType.Integer, 2);
  network.networkAttribute('title', 'Example');
  await Promise.resolve();
  let dirty = 0;
  view.storage = { markNetworkDirty() { dirty++; } };
  writeAttributeDescription(view, node, 'Read only');
  view.editing(true);
  writeAttributeDescription(view, edge, ' ');
  assert.equal(network.hasNetworkAttribute(store), false);
  const note = 'Weight in µg.\nIncludes “other” and <sample> values.';
  writeAttributeDescription(view, node, note);
  writeAttributeDescription(view, edge, 'Pair');
  writeAttributeDescription(view, graph, 'Network name');
  assert.equal(dirty, 3);
  assert.equal(network.getNetworkStringAttribute('title'), 'Example');
  for (const [format, load] of [['bxnet', 'fromBXNet'], ['zxnet', 'fromZXNet'], ['xnet', 'fromXNet']]) {
    const saved = await view.saveNetwork(format, { output: 'blob' });
    const restored = await HeliosNetwork[load](await saved.arrayBuffer());
    t.after(() => restored.dispose());
    assert.equal(readAttributeDescription(restored, node), note, format);
    assert.equal(readAttributeDescription(restored, edge), 'Pair', format);
    assert.equal(readAttributeDescription(restored, graph), 'Network name', format);
  }
  writeAttributeDescription(view, node, '');
  assert.equal(readAttributeDescription(network, edge), 'Pair');
  writeAttributeDescription(view, graph, '');
  const before = dirty;
  writeAttributeDescription(view, edge, '');
  assert.equal(dirty, before + 1);
  assert.equal(network.hasNetworkAttribute(store), false);
});

test('attribute descriptions preserve an unrecognised network metadata field', async t => {
  const { view, network } = await makeView(t);
  const store = '_helios_attribute_descriptions';
  const attribute = { scope: 'node', name: 'name' };
  view.editing(true);
  network.networkAttribute(store, 'unrelated text');
  assert.equal(readAttributeDescription(network, attribute), null);
  writeAttributeDescription(view, attribute, 'test');
  assert.equal(network.getNetworkStringAttribute(store), 'unrelated text');
});
