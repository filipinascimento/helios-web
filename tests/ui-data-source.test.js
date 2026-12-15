// Attribute helpers, cell text and the table source of a network:
// docs/ui/spec/09_data_and_charts.md, sections 3 and 5 (checks data-attr-01 to -03, data-source-01, -03, -05, -06).
import assert from 'node:assert/strict';
import test from 'node:test';
import HeliosNetwork, { AttributeType } from 'helios-network';
import {
  attributeTypeLabel, attributeTypeName, describeAttribute, fieldColor, fieldColorIndex, isMappable, isNumericType, listAttributes,
} from '../src/ui/components/data/attributes.js';
import { categoryLabels, cellReader, floatText, objectText } from '../src/ui/components/data/cellText.js';
import { NetworkTableSource, TABLE_ORDER_BLOCK } from '../src/ui/components/data/NetworkTableSource.js';

// What a table source needs of a Helios instance: the network, the selection and the events.
class Instance extends EventTarget {
  constructor(network) {
    super();
    this.network = network;
    const state = { selectedNodes: new Set(), selectedEdges: new Set() };
    const apply = (key) => (ids, { mode = 'add' } = {}) => {
      if (mode === 'replace') state[key].clear();
      for (const id of ids) {
        if (mode === 'remove') state[key].delete(id);
        else state[key].add(id);
      }
      this.dispatchEvent(new Event('selection:changed'));
    };
    this.behavior = { selection: { state, selectNodes: apply('selectedNodes'), selectEdges: apply('selectedEdges') } };
  }

  replace(network) {
    this.network = network;
    this.dispatchEvent(new Event('network:replaced'));
  }
}

const rowsOf = (source, ordinals) => {
  const rows = [];
  source.read(ordinals, (ordinal, id, cells) => rows.push([ordinal, id, ...cells]));
  return rows;
};

const turn = () => new Promise((resolve) => setTimeout(resolve, 0));

test('data-attr-01: the captions of the attribute types', () => {
  assert.equal(attributeTypeLabel(AttributeType.UnsignedInteger), 'U. Integer');
  assert.equal(attributeTypeLabel('UnsignedInteger'), 'U. Integer');
  assert.equal(attributeTypeLabel('unsignedInteger'), 'U. Integer');
  assert.equal(attributeTypeLabel(AttributeType.UnsignedInteger, 2), 'U. Integer × 2');
  assert.equal(attributeTypeLabel(AttributeType.BigInteger), 'Big Integer');
  assert.equal(attributeTypeLabel(AttributeType.UnsignedBigInteger), 'U. Big Integer');
  assert.equal(attributeTypeLabel(AttributeType.MultiCategory), 'Multi Category');
  assert.equal(attributeTypeLabel(AttributeType.Javascript), 'JavaScript');
  assert.equal(attributeTypeLabel(AttributeType.Float, 3), 'Float × 3');
  assert.equal(attributeTypeLabel('string'), 'String');
  assert.equal(attributeTypeName(AttributeType.Category), 'Category');
  assert.equal(attributeTypeName(77), 'Unknown');
  assert.equal(attributeTypeName(''), 'Unknown');
  assert.equal(isNumericType(AttributeType.Boolean), true);
  assert.equal(isNumericType('String'), false);
});

test('data-attr-02: an attribute has one colour, a token of the theme, by a hash of its name', () => {
  // The hash of the specification, written out: hash = (hash × 31 + codePoint) mod 2^32, colour = palette[hash mod 7].
  const reference = (name) => {
    let hash = 0n;
    for (const character of name) hash = (hash * 31n + BigInt(character.codePointAt(0))) % (2n ** 32n);
    return Number(hash % 7n) + 1;
  };
  for (const name of ['degree', 'Name', 'community', 'weight', 'a', '', 'ünïcödé 😀', 'a very long attribute name that overflows thirty-two bits several times over']) {
    assert.equal(fieldColorIndex(name), reference(name), name);
    assert.equal(fieldColor(name), `var(--helios-ui-field-${reference(name)})`);
  }
  assert.equal(fieldColor('degree'), fieldColor('degree'));
  const used = new Set(Array.from({ length: 200 }, (_, index) => fieldColorIndex(`attribute ${index}`)));
  assert.deepEqual([...used].sort(), [1, 2, 3, 4, 5, 6, 7]);
});

test('data-attr-03: what can drive a colour or a size', () => {
  // The rule of the mockup (network-views.js, mapCompatible), written out.
  const numeric = ['Boolean', 'Float', 'Double', 'Integer', 'UnsignedInteger', 'BigInteger', 'UnsignedBigInteger'];
  const reference = (field) => {
    if (field.scope === 'network' || field.name.startsWith('_')) return false;
    const isNumeric = numeric.includes(field.type);
    return (field.dimension === 1 && (isNumeric || ['String', 'Category'].includes(field.type)))
      || (isNumeric && (field.scope === 'node' ? [3, 4] : [4, 8]).includes(field.dimension));
  };
  let cases = 0;
  let mappable = 0;
  for (const type of Object.keys(AttributeType)) {
    for (const dimension of [1, 2, 3, 4, 8]) {
      for (const scope of ['node', 'edge', 'network']) {
        for (const name of ['value', '_value']) {
          const field = { name, type, dimension, scope };
          assert.equal(isMappable(field), reference(field), JSON.stringify(field));
          // The code of a type is accepted as its name is.
          assert.equal(isMappable({ ...field, type: AttributeType[type] }), reference(field), JSON.stringify(field));
          cases += 1;
          if (reference(field)) mappable += 1;
        }
      }
    }
  }
  assert.ok(cases >= 40 && mappable > 20 && mappable < cases / 2, `${mappable} of ${cases}`);
  assert.equal(isMappable(null), false);
  assert.equal(isMappable({ name: 'x', type: 'Float', dimension: 3, scope: 'edge' }), false);
  assert.equal(isMappable({ name: 'x', type: 'Float', dimension: 8, scope: 'edge' }), true);
});

test('the text of floats and of objects', () => {
  assert.equal(floatText(Math.fround(0.1)), '0.1');
  assert.equal(floatText(Math.fround(2.5)), '2.5');
  assert.equal(floatText(Math.fround(1 / 3)), '0.33333334');
  assert.equal(floatText(3), '3');
  assert.equal(floatText(NaN), 'NaN');
  assert.equal(floatText(Math.fround(1e-20)), '1e-20');
  assert.equal(Math.fround(Number(floatText(Math.fround(123456.789)))), Math.fround(123456.789));
  assert.equal(objectText(null), '');
  assert.equal(objectText(undefined), '');
  assert.equal(objectText(12), '12');
  assert.equal(objectText('text'), 'text');
  assert.equal(objectText(false), 'false');
  assert.equal(objectText(new Float32Array(12)), 'Float32Array (48 bytes)');
  assert.equal(objectText([1, 2, 3]), 'Array (3 items)');
  assert.equal(objectText({ a: 1 }), 'Object');
});

async function fixture() {
  const network = await HeliosNetwork.create();
  const nodes = network.addNodes(6);
  network.addEdges([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5]]);
  network.defineNodeAttribute('Name', AttributeType.String, 1);
  for (const [index, name] of ['Myriel', 'Napoleon', 'Mlle Baptistine', 'Orchid', 'orchid house'].entries()) network.setNodeStringAttribute('Name', nodes[index], name);
  network.defineNodeAttribute('flag', AttributeType.Boolean, 1);
  network.defineNodeAttribute('score', AttributeType.Float, 1);
  network.defineNodeAttribute('exact', AttributeType.Double, 1);
  network.defineNodeAttribute('count', AttributeType.Integer, 1);
  network.defineNodeAttribute('rank', AttributeType.UnsignedInteger, 1);
  network.defineNodeAttribute('big', AttributeType.BigInteger, 1);
  network.defineNodeAttribute('ubig', AttributeType.UnsignedBigInteger, 1);
  network.defineNodeAttribute('point', AttributeType.Float, 3);
  network.defineNodeAttribute('wide', AttributeType.Integer, 10);
  network.defineNodeAttribute('kind', AttributeType.String, 1);
  for (const [index, kind] of ['west', 'east', 'west', 'north', 'east', 'west'].entries()) network.setNodeStringAttribute('kind', nodes[index], kind);
  network.categorizeNodeAttribute('kind');
  network.defineNodeMultiCategoryAttribute('tags');
  network.setNodeMultiCategoryEntry('tags', nodes[0], ['alpha', 'beta']);
  network.setNodeMultiCategoryEntry('tags', nodes[1], []);
  network.setNodeMultiCategoryEntry('tags', nodes[2], Array.from({ length: 11 }, (_, index) => `tag ${index}`));
  network.defineNodeMultiCategoryAttribute('weighted', true);
  network.setNodeMultiCategoryEntry('weighted', nodes[0], ['alpha', 'beta'], [0.5, 2]);
  network.defineNodeAttribute('object', AttributeType.Javascript, 1);
  network.defineNodeAttribute('data', AttributeType.Data, 1);
  network.defineNodeAttribute('_internal', AttributeType.Float, 1);
  network.defineEdgeAttribute('weight', AttributeType.Float, 1);
  network.defineNetworkAttribute('version', AttributeType.UnsignedInteger, 1);
  network.withBufferAccess(() => {
    network.getNodeAttributeBuffer('flag').view.set([1, 0, 1]);
    network.getNodeAttributeBuffer('score').view.set([0.1, 2.5, -3]);
    network.getNodeAttributeBuffer('exact').view.set([0.1, 1e21, 1 / 3]);
    network.getNodeAttributeBuffer('count').view.set([-4, 0, 7]);
    network.getNodeAttributeBuffer('rank').view.set([4000000000, 1]);
    network.getNodeAttributeBuffer('big').view.set([-9007199254740993n, 5n]);
    network.getNodeAttributeBuffer('ubig').view.set([18446744073709551615n]);
    network.getNodeAttributeBuffer('point').view.set([1, 2, 3, 0.5, 0.25, 0.125]);
    network.getNodeAttributeBuffer('wide').view.set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    network.getEdgeAttributeBuffer('weight').view.set([0.5, 1.5, 2.5, 3.5, 4.5]);
  });
  network.withBufferAccess(() => {
    const object = network.getNodeAttributeBuffer('object');
    object.set(nodes[0], { a: 1 });
    object.set(nodes[1], [1, 2, 3]);
    object.set(nodes[2], new Float32Array(12));
    object.set(nodes[3], 'text');
    object.set(nodes[4], 42);
    network.getNodeAttributeBuffer('data').set(nodes[0], { payload: true });
  });
  return { network, nodes };
}

test('listAttributes and describeAttribute describe the attributes of a scope', async () => {
  const { network } = await fixture();
  try {
    const nodes = listAttributes(network, 'node');
    assert.deepEqual(nodes.map((attribute) => attribute.name), ['Name', 'flag', 'score', 'exact', 'count', 'rank', 'big', 'ubig', 'point', 'wide', 'kind', 'tags', 'weighted', 'object', 'data']);
    assert.deepEqual(nodes.find((attribute) => attribute.name === 'point'), { name: 'point', type: 'Float', dimension: 3, scope: 'node' });
    assert.equal(nodes.find((attribute) => attribute.name === 'kind').type, 'Category');
    assert.equal(nodes.find((attribute) => attribute.name === 'tags').type, 'MultiCategory');
    assert.ok(listAttributes(network, 'node', { internal: true }).some((attribute) => attribute.name === '_internal'));
    assert.deepEqual(listAttributes(network, 'edge').map((attribute) => attribute.name), ['weight']);
    assert.deepEqual(listAttributes(network, 'network'), [{ name: 'version', type: 'UnsignedInteger', dimension: 1, scope: 'network' }]);
    assert.deepEqual(listAttributes(network, 'nothing'), []);
    assert.deepEqual(listAttributes(null, 'node'), []);
    assert.deepEqual(describeAttribute(network, 'edge', 'weight'), { name: 'weight', type: 'Float', dimension: 1, scope: 'edge' });
    assert.equal(describeAttribute(network, 'edge', 'absent'), null);
    assert.equal(describeAttribute(network, 'edge', ''), null);
  } finally {
    network.dispose();
  }
});

test('data-source-01: the text of a cell, for one attribute of each type', async () => {
  const { network, nodes } = await fixture();
  try {
    const text = (name, id, options = {}) => {
      const attribute = describeAttribute(network, 'node', name);
      const labels = attribute.type === 'Category' ? categoryLabels(network, 'node', name) : null;
      return network.withBufferAccess(() => cellReader(network, attribute, { labels, ...options })(id));
    };
    // String: the string, or empty.
    assert.equal(text('Name', nodes[0]), 'Myriel');
    assert.equal(text('Name', nodes[5]), '');
    // Boolean, dimension 1.
    assert.deepEqual([text('flag', nodes[0]), text('flag', nodes[1])], ['true', 'false']);
    // Numeric, dimension 1: the number.
    assert.deepEqual([text('score', nodes[0]), text('score', nodes[1]), text('score', nodes[2])], ['0.1', '2.5', '-3']);
    assert.deepEqual([text('exact', nodes[0]), text('exact', nodes[1])], ['0.1', '1e+21']);
    assert.deepEqual([text('count', nodes[0]), text('count', nodes[2])], ['-4', '7']);
    assert.equal(text('rank', nodes[0]), '4000000000');
    assert.equal(text('big', nodes[0]), '-9007199254740993');
    assert.equal(text('ubig', nodes[0]), '18446744073709551615');
    // Numeric, dimension above 1: the first 8 components, then an ellipsis when there are more.
    assert.equal(text('point', nodes[0]), '1, 2, 3');
    assert.equal(text('point', nodes[1]), '0.5, 0.25, 0.125');
    assert.equal(text('wide', nodes[0]), '0, 1, 2, 3, 4, 5, 6, 7…');
    assert.equal(text('wide', nodes[0], { limit: 4 }), '0, 1, 2, 3…');
    // Category: the label, and without the dictionary the stored number.
    assert.deepEqual([text('kind', nodes[0]), text('kind', nodes[1]), text('kind', nodes[3])], ['west', 'east', 'north']);
    const stored = network.withBufferAccess(() => cellReader(network, describeAttribute(network, 'node', 'kind'))(nodes[3]));
    assert.match(stored, /^\d+$/);
    // MultiCategory: up to 8 entries, each the id, or `id (weight)`; then an ellipsis.
    assert.match(text('tags', nodes[0]), /^\d+, \d+$/);
    assert.equal(text('tags', nodes[1]), '');
    assert.match(text('tags', nodes[2]), /^(\d+, ){7}\d+…$/);
    assert.match(text('weighted', nodes[0]), /^\d+ \(0\.5\), \d+ \(2\)$/);
    // Javascript and Data.
    assert.deepEqual(Array.from(nodes, (id) => text('object', id)), ['Object', 'Array (3 items)', 'Float32Array (48 bytes)', 'text', '42', '']);
    assert.deepEqual([text('data', nodes[0]), text('data', nodes[1])], ['Object', '']);
  } finally {
    network.dispose();
  }
});

test('the node table: columns, rows, selection', async () => {
  const { network, nodes } = await fixture();
  try {
    const helios = new Instance(network);
    const source = new NetworkTableSource(helios);
    assert.equal(source.scope, 'node');
    assert.deepEqual(source.columns.map((column) => [column.id, column.label, column.kind, column.width ?? column.minWidth]), [
      ['id', 'ID', 'id', 52],
      ['attribute:Name', 'Name', 'attribute', 108],
      ['attribute:flag', 'flag', 'attribute', 108],
      ['attribute:score', 'score', 'attribute', 108],
      ['attribute:exact', 'exact', 'attribute', 108],
    ]);
    assert.equal(source.count, 6);
    assert.equal(source.nameField, 'Name');
    assert.equal(source.searchPlaceholder, 'Find by ID or Name');
    assert.deepEqual(rowsOf(source, [0, 2, 5]), [
      [0, nodes[0], 'Myriel', 'true', '0.1', '0.1'],
      [2, nodes[2], 'Mlle Baptistine', 'true', '-3', '0.3333333333333333'],
      [5, nodes[5], '', 'false', '0', '0'],
    ]);
    // A position without a row gives nothing, and nothing is read for none.
    assert.deepEqual(rowsOf(source, [6, -1, 2.5, NaN]), []);
    assert.deepEqual(rowsOf(source, []), []);

    const named = new NetworkTableSource(helios, { columns: ['kind', 'absent', 'point', '_internal'], t: (key, params) => `${key}${params ? `:${params.name}` : ''}` });
    assert.deepEqual(named.columns.map((column) => column.label), ['table.column.id', 'kind', 'point', '_internal']);
    assert.equal(named.searchPlaceholder, 'table.search.name:Name');
    assert.deepEqual(rowsOf(named, [3]), [[3, nodes[3], 'north', '0, 0, 0', '0']]);

    assert.equal(source.isSelected(nodes[1]), false);
    source.select(nodes[1]);
    source.select(nodes[2], 'add');
    assert.deepEqual([source.isSelected(nodes[1]), source.isSelected(nodes[2])], [true, true]);
    source.select(nodes[1], 'remove');
    assert.deepEqual([...helios.behavior.selection.state.selectedNodes], [nodes[2]]);
    assert.throws(() => new NetworkTableSource(helios, { scope: 'network' }), RangeError);
  } finally {
    network.dispose();
  }
});

test('the edge table: ID, From, To, then the attributes', async () => {
  const { network } = await fixture();
  try {
    const helios = new Instance(network);
    const source = new NetworkTableSource(helios, { scope: 'edge' });
    assert.deepEqual(source.columns.map((column) => [column.id, column.label, column.kind]), [
      ['id', 'ID', 'id'], ['from', 'From', 'text'], ['to', 'To', 'text'], ['attribute:weight', 'weight', 'attribute'],
    ]);
    assert.equal(source.nameField, null);
    assert.equal(source.searchPlaceholder, 'Find by ID');
    assert.deepEqual(rowsOf(source, [0, 4]), [[0, 0, '0', '1', '0.5'], [4, 4, '4', '5', '4.5']]);
    // Without a name field a text is an id, and nothing is scanned.
    await source.setQuery({ text: '3' });
    assert.equal(source.searching, false);
    assert.deepEqual(rowsOf(source, [0, 1]), [[0, 3, '3', '4', '3.5']]);
    await source.setQuery({ text: '03' });
    assert.equal(source.count, 0);
    await source.setQuery({ text: '77' });
    assert.equal(source.count, 0);
    network.removeEdges([3]);
    await source.setQuery({ text: '3' });
    assert.equal(source.count, 0, 'an id that is no element matches nothing');
    helios.behavior.selection.selectEdges([1, 2], { mode: 'replace' });
    await source.setQuery({ text: '2', selectedOnly: true });
    assert.deepEqual(rowsOf(source, [0]), [[0, 2, '2', '3', '2.5']]);
    await source.setQuery({ text: '4', selectedOnly: true });
    assert.equal(source.count, 0);
    await source.setQuery({ text: '', selectedOnly: true });
    assert.deepEqual(rowsOf(source, [0, 1]).map((row) => row[1]), [1, 2]);
    await source.setQuery({});
    assert.equal(source.count, 4);
  } finally {
    network.dispose();
  }
});

test('data-source-07: the rows are in the order of their ids, whatever the order the network draws them in', async () => {
  const { network, nodes } = await fixture();
  try {
    const helios = new Instance(network);
    const source = new NetworkTableSource(helios, { columns: ['Name'] });
    const edges = new NetworkTableSource(helios, { scope: 'edge', columns: [] });
    const ids = (from, count = from.count) => rowsOf(from, Array.from({ length: count }, (_, index) => index)).map((row) => row[1]);
    const drawn = () => network.withBufferAccess(() => [...network.nodeIndices], { nodeIndices: true });
    assert.deepEqual(ids(source), [0, 1, 2, 3, 4, 5]);
    // The engine draws a selected, a highlighted and a hovered element last: it moves it to the end of the
    // network's list of active elements. The table does not follow that list.
    network.promoteActiveNodesToRenderEnd([nodes[1], nodes[3]]);
    network.promoteActiveEdgesToRenderEnd([0]);
    assert.deepEqual(drawn(), [0, 2, 4, 5, 1, 3], 'the network draws nodes 1 and 3 last');
    assert.deepEqual(ids(source), [0, 1, 2, 3, 4, 5]);
    assert.deepEqual(rowsOf(source, [1, 3]), [[1, 1, 'Napoleon'], [3, 3, 'Orchid']]);
    assert.deepEqual(ids(edges), [0, 1, 2, 3, 4]);
    assert.deepEqual(rowsOf(edges, [0]), [[0, 0, '0', '1']]);
    // A search answers in the order of the ids too.
    network.promoteActiveNodesToRenderEnd([nodes[3]]);
    await source.setQuery({ text: 'orchid' });
    assert.deepEqual(ids(source), [3, 4]);
    await source.setQuery({});

    // Elements that were removed leave gaps in the ids: the rows are the elements that are left, in order.
    const changes = [];
    const stop = source.subscribe((change) => changes.push(change));
    const stopEdges = edges.subscribe(() => {});
    network.removeNodes([nodes[2]]);
    assert.ok(changes.some((change) => change.rows));
    assert.equal(source.count, 5);
    assert.equal(source.searching, false, 'a small network is put in order in one slice');
    assert.deepEqual(ids(source), [0, 1, 3, 4, 5]);
    assert.deepEqual(rowsOf(source, [2, 5]), [[2, 3, 'Orchid']]);
    // Node 2 took its two edges with it.
    assert.deepEqual(ids(edges), [0, 3, 4]);
    network.promoteActiveNodesToRenderEnd([nodes[0]]);
    assert.deepEqual(drawn(), [1, 3, 4, 5, 0]);
    assert.deepEqual(ids(source), [0, 1, 3, 4, 5]);
    await source.setQuery({ text: 'o' });
    assert.deepEqual(ids(source), [1, 3, 4], 'Napoleon, Orchid, orchid house');
    await source.setQuery({});
    assert.deepEqual(ids(source), [0, 1, 3, 4, 5]);
    // A new node takes the id that was free: the ids are whole again.
    const [again] = network.addNodes(1);
    assert.equal(again, 2);
    assert.deepEqual(ids(source), [0, 1, 2, 3, 4, 5]);
    stop();
    stopEdges();

    // A source nobody listens to reads the network as it is: also after an element left.
    network.removeNodes([nodes[4]]);
    assert.equal(source.count, 5);
    assert.deepEqual(ids(source), [0, 1, 2, 3, 5]);
    const late = new NetworkTableSource(helios, { columns: [] });
    assert.deepEqual(ids(late), [0, 1, 2, 3, 5]);
    // What changed while nobody listened is read when a table listens again.
    network.removeNodes([nodes[0]]);
    const back = source.subscribe(() => {});
    assert.equal(source.count, 4);
    assert.deepEqual(ids(source), [1, 2, 3, 5]);
    back();
  } finally {
    network.dispose();
  }
});

test('a network that elements were removed from: every position has its row, near and far, forwards and backwards', async () => {
  const network = await HeliosNetwork.create();
  try {
    const nodes = network.addNodes(5000);
    network.defineNodeAttribute('name', AttributeType.String, 1);
    // Gaps of every kind: single ids, a run across several blocks of the source, the first ids and the last.
    const gone = new Set([0, 1, 2, 4999]);
    for (let id = 5; id < 5000; id += 7) gone.add(id);
    for (let id = 1000; id < 1400; id += 1) gone.add(id);
    network.removeNodes([...gone]);
    const left = Array.from(nodes).filter((id) => !gone.has(id));
    const source = new NetworkTableSource(new Instance(network), { columns: [] });
    assert.equal(source.count, left.length);
    // Building the row order for these gaps can take more than one scan slice.
    await source.setQuery({});
    const idsAt = (ordinals) => rowsOf(source, ordinals).map((row) => row[1]);
    const all = Array.from({ length: left.length }, (_, index) => index);
    assert.deepEqual(idsAt(all), left);
    assert.deepEqual(idsAt([...all].reverse()), [...left].reverse());
    assert.ok(left.length > 3900);
    const far = [0, left.length - 1, 1, 857, 858, 3000, 2, 856, 3900, 3901, 3902, 12];
    assert.deepEqual(idsAt(far), far.map((ordinal) => left[ordinal]));
    assert.deepEqual(rowsOf(source, [left.length, left.length + 5]), [], 'a position after the last row has none');
    // A search goes through the ids, not through the removed ones.
    network.setNodeStringAttribute('name', 3, 'first');
    network.setNodeStringAttribute('name', 4998, 'last first');
    await source.setQuery({ text: 'first' });
    assert.deepEqual(idsAt([0, 1, 2]), [3, 4998]);
    await source.setQuery({});
    assert.deepEqual(idsAt([0, 1]), [3, 4]);
    // No list of the ids is kept: only one count for each block of ids.
    assert.ok(TABLE_ORDER_BLOCK >= 32);
  } finally {
    network.dispose();
  }
});

test('a large network that an element was removed from is put in order in slices, and reads few ids for a row', async () => {
  const network = await HeliosNetwork.create();
  try {
    network.addNodes(600_000);
    network.removeNodes([123_456]);
    const asked = { count: 0 };
    const has = network.hasNodeIndex.bind(network);
    network.hasNodeIndex = (id) => { asked.count += 1; return has(id); };
    // The list of active elements is the order the network draws in: the source does not read it.
    Object.defineProperty(network, 'nodeIndices', { get() { throw new Error('the order of drawing was read'); } });
    const source = new NetworkTableSource(new Instance(network), { columns: [] });
    const changes = [];
    const stop = source.subscribe((change) => changes.push(change));
    const rows = () => rowsOf(source, [0, 123_455, 123_456, 599_998]).map((row) => row[1]);
    // The first read starts the scan: no row is shown while it runs.
    assert.deepEqual(rows(), []);
    assert.equal(source.searching, true);
    assert.equal(source.count, 0);
    while (source.searching) await turn();
    assert.ok(changes.some((change) => change.rows));
    assert.equal(source.count, 599_999);
    assert.equal(asked.count, 600_000, 'one pass over the ids');
    asked.count = 0;
    assert.deepEqual(rows(), [0, 123_455, 123_457, 599_999]);
    assert.ok(asked.count <= 4 * TABLE_ORDER_BLOCK, `four rows far from one another asked about ${asked.count} ids`);
    // Twenty rows in a row: the ids of the block, or of the two blocks, they are in.
    asked.count = 0;
    const window = Array.from({ length: 20 }, (_, index) => 300_000 + index);
    assert.deepEqual(rowsOf(source, window).map((row) => row[1]), window.map((ordinal) => ordinal + 1));
    assert.ok(asked.count <= 2 * TABLE_ORDER_BLOCK, `twenty rows asked about ${asked.count} ids`);
    stop();

    // The last listener leaves while the ids are gone through: the scan ends, and no row is shown.
    const again = source.subscribe(() => {});
    assert.equal(source.searching, false);
    network.removeNodes([42]);
    assert.equal(source.searching, true, 'the removal was told, and the ids are gone through again');
    assert.equal(source.count, 599_998, 'the rows of the last answer stay meanwhile');
    await source.setQuery({ text: '7' });
    const cleared = source.setQuery({});
    assert.equal(source.searching, true);
    assert.equal(source.count, 0, 'no row of an older answer is shown for a new query');
    again();
    assert.equal(source.searching, false);
    await cleared;
    asked.count = 0;
    await turn();
    assert.equal(asked.count, 0, 'nothing is asked of the network after the last listener');
    // A listener comes back: the scan runs again, and the rows are those of the network.
    const back = source.subscribe(() => {});
    assert.equal(source.searching, true);
    while (source.searching) await turn();
    assert.equal(source.count, 599_998);
    assert.deepEqual(rowsOf(source, [41, 42, 123_454, 123_455]).map((row) => row[1]), [41, 43, 123_455, 123_457]);
    // The places stay true for a search and after it, while the network does not change: nothing is gone through.
    await source.setQuery({ text: '599999' });
    assert.deepEqual(rowsOf(source, [0, 1]).map((row) => row[1]), [599_999]);
    asked.count = 0;
    const whole = source.setQuery({});
    assert.equal(source.searching, false);
    assert.equal(source.count, 599_998);
    await whole;
    assert.equal(asked.count, 0);
    back();
    // A source nobody listens to finds the places itself when it is read after a removal.
    network.removeNodes([7]);
    assert.equal(source.searching, false);
    rowsOf(source, [7]);
    assert.equal(source.searching, true);
    while (source.searching) await turn();
    assert.deepEqual(rowsOf(source, [6, 7, 41]).map((row) => row[1]), [6, 8, 43]);
  } finally {
    network.dispose();
  }
});

test('data-source-03: a search finds a name without regard to case, and an id', async () => {
  const { network, nodes } = await fixture();
  try {
    const helios = new Instance(network);
    const source = new NetworkTableSource(helios, { columns: ['Name'] });
    const changes = [];
    const stop = source.subscribe((change) => changes.push(change));
    const done = source.setQuery({ text: ' ORCHID ' });
    // While the scan runs the source says so, and shows no row of an older answer.
    assert.equal(source.searching, false, 'a small scan ends in its first slice');
    await done;
    assert.deepEqual(rowsOf(source, [0, 1, 2]), [[0, nodes[3], 'Orchid'], [1, nodes[4], 'orchid house']]);
    assert.equal(source.count, 2);
    assert.ok(changes.some((change) => change.rows && change.reset));
    await source.setQuery({ text: String(nodes[1]) });
    assert.deepEqual(rowsOf(source, [0]), [[0, nodes[1], 'Napoleon']]);
    await source.setQuery({ text: 'nothing like this' });
    assert.equal(source.count, 0);
    // Only the selected rows, in the order they were selected.
    helios.behavior.selection.selectNodes([nodes[4], nodes[0]], { mode: 'replace' });
    await source.setQuery({ text: '', selectedOnly: true });
    assert.deepEqual(rowsOf(source, [0, 1]).map((row) => row[1]), [nodes[4], nodes[0]]);
    await source.setQuery({ text: 'orchid', selectedOnly: true });
    assert.deepEqual(rowsOf(source, [0, 1]).map((row) => row[1]), [nodes[4]]);
    // The query follows the selection.
    changes.length = 0;
    helios.behavior.selection.selectNodes([nodes[3]], { mode: 'add' });
    await turn();
    assert.deepEqual(rowsOf(source, [0, 1]).map((row) => row[1]), [nodes[4], nodes[3]]);
    assert.ok(changes.some((change) => change.selection));
    // A selected element that is removed leaves the rows.
    network.removeNodes([nodes[4]]);
    await turn();
    assert.deepEqual(rowsOf(source, [0, 1]).map((row) => row[1]), [nodes[3]]);
    // A changed name runs the search again.
    network.setNodeStringAttribute('Name', nodes[3], 'Rose');
    await turn();
    assert.equal(source.count, 0);
    await source.setQuery({ text: '' });
    assert.equal(source.count, 5);
    stop();
  } finally {
    network.dispose();
  }
});

test('a search of a category name field matches its labels', async () => {
  const network = await HeliosNetwork.create();
  try {
    const nodes = network.addNodes(4);
    network.defineNodeAttribute('label', AttributeType.String, 1);
    for (const [index, label] of ['Red', 'green', 'red', 'Blue'].entries()) network.setNodeStringAttribute('label', nodes[index], label);
    network.categorizeNodeAttribute('label');
    const source = new NetworkTableSource(new Instance(network));
    assert.equal(source.nameField, 'label');
    await source.setQuery({ text: 'RED' });
    assert.deepEqual(rowsOf(source, [0, 1, 2]), [[0, nodes[0], 'Red'], [1, nodes[2], 'red']]);
  } finally {
    network.dispose();
  }
});

test('data-source-05: the columns and the rows follow the network while a table listens, and not after', async () => {
  const { network, nodes } = await fixture();
  const other = await HeliosNetwork.create();
  try {
    other.addNodes(2);
    other.defineNodeAttribute('title', AttributeType.String, 1);
    const helios = new Instance(network);
    const source = new NetworkTableSource(helios);
    let changes = [];
    const stop = source.subscribe((change) => changes.push(change));
    // An attribute that is shown is removed: the columns are described again, and the rows can be read.
    network.removeNodeAttribute('flag');
    assert.ok(changes.some((change) => change.columns));
    assert.deepEqual(source.columns.map((column) => column.label), ['ID', 'Name', 'score', 'exact', 'count']);
    assert.deepEqual(rowsOf(source, [0]), [[0, nodes[0], 'Myriel', '0.1', '0.1', '-4']]);
    // An attribute of another scope, or one of the library's own, changes nothing.
    changes = [];
    network.defineEdgeAttribute('other', AttributeType.Float, 1);
    network.defineNodeAttribute('_private', AttributeType.Float, 1);
    assert.deepEqual(changes, []);
    // A value of a shown column changes: its cells are told; one of a column that is not shown is not.
    network.setNodeStringAttribute('Name', nodes[0], 'Bishop');
    assert.deepEqual(changes, [{ cells: ['attribute:Name'] }]);
    network.defineNodeAttribute('note', AttributeType.String, 1);
    changes = [];
    network.setNodeStringAttribute('note', nodes[0], 'not shown');
    assert.deepEqual(changes, []);
    // Nodes are added: the rows changed.
    network.addNodes(3);
    assert.ok(changes.some((change) => change.rows));
    assert.equal(source.count, 9);
    // Another network: other columns and other rows, from the top.
    changes = [];
    helios.replace(other);
    assert.ok(changes.some((change) => change.columns) && changes.some((change) => change.rows && change.reset));
    assert.deepEqual(source.columns.map((column) => column.label), ['ID', 'title']);
    assert.equal(source.count, 2);
    assert.equal(source.nameField, null);
    // The first network is no longer followed, the second is.
    changes = [];
    network.addNodes(1);
    assert.deepEqual(changes, []);
    other.setNodeStringAttribute('title', 0, 'A title');
    assert.deepEqual(changes, [{ cells: ['attribute:title'] }]);
    // After the last listener nothing is followed.
    stop();
    changes = [];
    other.addNodes(1);
    other.setNodeStringAttribute('title', 1, 'Another');
    assert.deepEqual(changes, []);
    // A source nobody listens to still reads the network as it is.
    assert.equal(source.count, 3);
    assert.deepEqual(rowsOf(source, [1]), [[1, 1, 'Another']]);
  } finally {
    network.dispose();
    other.dispose();
  }
});

test('data-source-06: no view of the network is kept between two reads; a scan is cancelled by a newer query, a signal and the last listener', async () => {
  const network = await HeliosNetwork.create();
  try {
    const nodes = network.addNodes(20_000);
    network.defineNodeAttribute('name', AttributeType.String, 1);
    network.defineNodeAttribute('value', AttributeType.Float, 1);
    network.setNodeStringAttribute('name', nodes[0], 'first');
    network.setNodeStringAttribute('name', nodes[19_999], 'last first');
    network.withBufferAccess(() => { network.getNodeAttributeBuffer('value').view[nodes[19_999]] = 7.5; });
    const helios = new Instance(network);
    const source = new NetworkTableSource(helios);
    assert.deepEqual(rowsOf(source, [0, 19_999]), [[0, nodes[0], 'first', '0'], [19_999, nodes[19_999], 'last first', '7.5']]);
    // The memory grows between the two reads: every view taken before is detached.
    const before = network.module.HEAPU8.buffer;
    network.addNodes(3_000_000);
    network.defineNodeAttribute('grown', AttributeType.Double, 4);
    assert.notEqual(network.module.HEAPU8.buffer, before, 'the heap grew');
    assert.deepEqual(rowsOf(source, [0, 19_999]), [[0, nodes[0], 'first', '0'], [19_999, nodes[19_999], 'last first', '7.5']]);
    assert.equal(source.count, 3_020_000);

    // A scan of three million rows takes several slices.
    const stop = source.subscribe(() => {});
    const slow = source.setQuery({ text: 'first' });
    assert.equal(source.searching, true);
    assert.equal(source.count, 0, 'no row of an older answer is shown for a new query');
    await slow;
    assert.equal(source.searching, false);
    assert.deepEqual(rowsOf(source, [0, 1]).map((row) => row[1]), [nodes[0], nodes[19_999]]);

    // A newer query replaces a running scan.
    const replaced = source.setQuery({ text: 'last' });
    const newer = source.setQuery({ text: String(nodes[5]) });
    await Promise.all([replaced, newer]);
    assert.deepEqual(rowsOf(source, [0, 1]).map((row) => row[1]), [nodes[5]]);

    // A signal stops a scan: the rows stay those of the scan's start.
    const controller = new AbortController();
    const aborted = source.setQuery({ text: 'last' }, controller.signal);
    controller.abort();
    await aborted;
    assert.equal(source.count, 0);

    // The last listener leaves during a scan: the scan ends at its next slice.
    const left = source.setQuery({ text: 'first' });
    stop();
    assert.equal(source.searching, false);
    await left;
    assert.equal(source.count, 0);
  } finally {
    network.dispose();
  }
});
