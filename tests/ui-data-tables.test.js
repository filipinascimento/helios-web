// The parser and the builder of "Import tables", and the built-in models of "Generate network":
// docs/ui/spec/13_shell_and_documents.md, section 8 (checks shell-create-03, -04, -05; rule 7 of "Import tables").
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { decodeColumns } from '../src/ui/components/data/tables/columnarTable.js';
import { modelPreview } from '../src/ui/components/data/generators/modelPreview.js';
import { AttributeType } from 'helios-network';
import { normalizeGenerator } from '../src/ui/core/generatorSpec.js';
import { UIRegistry } from '../src/ui/core/registry.js';
import {
  BUILTIN_GENERATORS, POSITION_ATTRIBUTE, placeOnSpiral, registerBuiltinGenerators,
} from '../src/ui/components/data/generators/builtinGenerators.js';
import {
  TableError, parseTable, parseTableSliced, readTable,
} from '../src/ui/components/data/tables/parseTable.js';
import { columnType, sampleTables, tableNetwork } from '../src/ui/components/data/tables/tableNetwork.js';
import { STRINGS_EN } from '../src/ui/core/strings.en.js';

const COLUMNS = Object.freeze({ idColumn: 0, sourceColumn: 0, targetColumn: 1 });

function nodeStrings(network, name) {
  return Array.from({ length: network.nodeCount }, (_, id) => network.getNodeStringAttribute(name, id));
}

function nodeFloats(network, name) {
  return network.withBufferAccess(() => Array.from(network.getNodeAttributeBuffer(name).view.slice(0, network.nodeCount)));
}

test('shell-create-03: the sample tables import as 4 nodes and 4 edges with a Float Score and Weight and a String Name', async () => {
  const { nodes, edges } = sampleTables();
  assert.deepEqual(nodes.header, ['id', 'Name', 'Score']);
  assert.deepEqual(edges.header, ['source', 'target', 'Weight']);
  const network = await tableNetwork(nodes, edges, COLUMNS);
  try {
    assert.equal(network.nodeCount, 4);
    assert.equal(network.edgeCount, 4);
    assert.equal(network.getNodeAttributeInfo('Score').type, AttributeType.Float);
    assert.equal(network.getNodeAttributeInfo('Name').type, AttributeType.String);
    assert.equal(network.getNodeAttributeInfo('id').type, AttributeType.String);
    assert.equal(network.getEdgeAttributeInfo('Weight').type, AttributeType.Float);
    assert.equal(network.hasEdgeAttribute('source'), false);
    assert.equal(network.hasEdgeAttribute('target'), false);
    assert.deepEqual(nodeStrings(network, 'Name'), ['Library', 'Station', 'Museum', 'Park']);
    assert.deepEqual(nodeFloats(network, 'Score'), [3, 8, 5, 2]);
    const weights = network.withBufferAccess(() => Array.from(network.getEdgeAttributeBuffer('Weight').view.slice(0, 4)));
    assert.deepEqual(weights, [2, 4, 1, 3]);
    assert.equal(network.directed, false);
    // The nodes lie on the start spiral: node 0 at the centre, node 1 at radius 22.
    const position = network.withBufferAccess(() => Array.from(network.getNodeAttributeBuffer(POSITION_ATTRIBUTE).view.slice(0, 6)));
    assert.deepEqual(position.slice(0, 3), [0, 0, 0]);
    assert.ok(Math.abs(Math.hypot(position[3], position[4]) - 22) < 1e-3);
  } finally {
    network.dispose();
  }
});

test('the node id column is String even when its values are numbers; _helios_ columns are skipped; Directed', async () => {
  const nodes = parseTable('key,_helios_visuals_color,Kind\n1,x,big\n2,y,small\n3,z,big');
  const edges = parseTable('from,to\n1,2\n2,3');
  const network = await tableNetwork(nodes, edges, { ...COLUMNS, directed: true });
  try {
    assert.equal(network.getNodeAttributeInfo('key').type, AttributeType.String);
    assert.equal(network.hasNodeAttribute('_helios_visuals_color'), false);
    assert.equal(network.getNodeAttributeInfo('Kind').type, AttributeType.String);
    assert.equal(network.directed, true);
    assert.equal(network.edgeCount, 2);
  } finally {
    network.dispose();
  }
  assert.equal(columnType(['1', '2.5', '-3e2']), 'Float');
  assert.equal(columnType(['1', '', '3']), 'String');
  assert.equal(columnType(['1', 'Infinity']), 'String');
});

test('shell-create-05: a quoted field with a comma, a doubled quote and a line break is one value', () => {
  const table = parseTable('id,Note\r\na,"Hello, ""big""\r\nworld"\r\nb,plain\r\n');
  assert.deepEqual(table.header, ['id', 'Note']);
  assert.deepEqual(table.data, [['a', 'Hello, "big"\r\nworld'], ['b', 'plain']]);
  // A tab in the first line makes the tab the delimiter; a byte order mark is removed.
  const tabbed = parseTable('﻿id\tName\na\tStation, north\n\n');
  assert.deepEqual(tabbed.header, ['id', 'Name']);
  assert.deepEqual(tabbed.data, [['a', 'Station, north']]);
});

// One fixture per message: the code of the error and the text of its key.
const PARSE_FIXTURES = Object.freeze([
  ['unclosedQuote', 'id,Name\na,"Library\n', 'Unclosed quoted field.'],
  ['tooFewRows', 'id,Name\n\n', 'Each table needs a header and at least one row.'],
  ['columns', 'id,\na,b', 'Check the column names and number of fields.'],
  ['columns', 'id,id\na,b', 'Check the column names and number of fields.'],
  ['columns', 'id,Name\na,b,c', 'Check the column names and number of fields.'],
]);

test('shell-create-04: each parsing message for its fixture', async () => {
  for (const [code, text, message] of PARSE_FIXTURES) {
    assert.throws(() => parseTable(text), (error) => error instanceof TableError && error.code === code, `${code}: ${JSON.stringify(text)}`);
    await assert.rejects(parseTableSliced(text), (error) => error instanceof TableError && error.code === code);
    assert.equal(STRINGS_EN[`tables.error.${code}`], message);
  }
});

test('shell-create-04: each validation message for its fixture', async () => {
  const edges = parseTable('source,target\na,b');
  const fixtures = [
    ['nodeIds', parseTable('id,Name\na,x\na,y'), edges, COLUMNS, 'Each node ID must be present and unique.'],
    ['nodeIds', parseTable('id,Name\na,x\n,y'), edges, COLUMNS, 'Each node ID must be present and unique.'],
    ['sameColumns', parseTable('id\na\nb'), edges, { ...COLUMNS, targetColumn: 0 }, 'Choose different source and target columns.'],
    ['unknownEndpoint', parseTable('id\na\nc'), edges, COLUMNS, 'Unknown endpoint: b'],
  ];
  for (const [code, nodes, table, columns, message] of fixtures) {
    await assert.rejects(tableNetwork(nodes, table, columns), (error) => {
      assert.ok(error instanceof TableError);
      assert.equal(error.code, code);
      assert.equal(STRINGS_EN[error.key].replace('{value}', error.params.value ?? ''), message);
      return true;
    });
  }
});

test('rule 7: the sliced parser gives what the one-pass parser gives on a 6 MB table, and yields between slices', async () => {
  const rows = ['id,Name,Score,Note'];
  let index = 0;
  let length = rows[0].length;
  while (length < 6 * 1024 * 1024) {
    const row = `n${index},"Name ${index}, ""quoted""",${(index * 0.37).toFixed(3)},"line\nbreak ${index}"`;
    rows.push(row);
    length += row.length + 1;
    index += 1;
  }
  const text = rows.join('\r\n');
  assert.ok(text.length > 6 * 1024 * 1024);
  const once = parseTable(text);
  let turns = 0;
  const fractions = [];
  const sliced = await parseTableSliced(text, {
    budgetMs: 2,
    onProgress: (fraction) => fractions.push(fraction),
    yieldTurn: () => { turns += 1; return new Promise((resolve) => { setTimeout(resolve, 0); }); },
  });
  assert.deepEqual(sliced, once);
  assert.equal(once.data.length, index);
  assert.deepEqual(once.data[1], ['n1', 'Name 1, "quoted"', '0.370', 'line\nbreak 1']);
  assert.ok(turns >= 2, `yielded ${turns} times`);
  assert.equal(fractions.at(-1), 1);
  assert.ok(fractions.every((fraction, i) => i === 0 || fraction >= fractions[i - 1]));
  // readTable slices above the threshold, and stops when its signal aborts.
  const controller = new AbortController();
  const reading = readTable(text, { signal: controller.signal, budgetMs: 1, onProgress: () => controller.abort() });
  await assert.rejects(reading, (error) => error.name === 'AbortError');
  assert.deepEqual(await readTable('id\na'), { header: ['id'], data: [['a']] });
});

test('normalizeGenerator checks the spec and freezes a copy', () => {
  const spec = { id: 'ring', label: 'Ring', parameters: [{ key: 'nodes', label: 'Nodes', type: 'number', initial: 6 }], generate: () => null };
  const normal = normalizeGenerator(spec);
  assert.notEqual(normal, spec);
  assert.ok(Object.isFrozen(normal) && Object.isFrozen(normal.parameters) && Object.isFrozen(normal.parameters[0]));
  assert.equal(normal.generate, spec.generate);
  assert.throws(() => normalizeGenerator(null), TypeError);
  assert.throws(() => normalizeGenerator({ ...spec, id: '' }), /needs an id/);
  assert.throws(() => normalizeGenerator({ ...spec, label: '' }), /needs a label/);
  assert.throws(() => normalizeGenerator({ ...spec, parameters: null }), /list of parameters/);
  assert.throws(() => normalizeGenerator({ ...spec, generate: 1 }), /generate\(values, context\)/);
  assert.throws(() => normalizeGenerator({ ...spec, parameters: [{ label: 'x', type: 'number' }] }), /needs a key/);
  assert.throws(() => normalizeGenerator({ ...spec, parameters: [{ key: 'a', label: 'A', type: 'slider' }] }), /type "slider"/);
  assert.throws(() => normalizeGenerator({ ...spec, parameters: [spec.parameters[0], spec.parameters[0]] }), /two parameters/);
});

test('the built-in models: registered once, with the defaults of the spec', () => {
  const registry = new UIRegistry();
  registerBuiltinGenerators(registry);
  registerBuiltinGenerators(registry);
  assert.deepEqual(registry.generators.list().map((entry) => entry.label), ['Small world', 'Preferential attachment', 'Random geometric', 'Waxman', '2D lattice', 'Stochastic block', 'Erdős–Rényi']);
  for (const entry of BUILTIN_GENERATORS) {
    const params = Object.fromEntries(entry.parameters.map((param) => [param.key, param.initial]));
    if (entry.id !== 'lattice') {
      assert.equal(params.seed, 1);
      assert.deepEqual([entry.parameters[0].min, entry.parameters[0].max], [6, 10000]);
    }
    const graph = modelPreview(entry.id, params);
    assert.equal(graph.nodes.length, 120);
    assert.ok(graph.edges.length);
    assert.deepEqual(graph, modelPreview(entry.id, params));
    const large = modelPreview(entry.id, { ...params, nodes: 10000, rows: 100, columns: 100 });
    assert.equal(large.total, 10000);
    assert.ok(large.nodes.length <= 500);
  }
});

test('Erdős–Rényi samples each unordered pair once, including the probability extremes', async () => {
  const generator = BUILTIN_GENERATORS.find((entry) => entry.id === 'erdos-renyi');
  for (const [probability, expected] of [[0, 0], [1, 15]]) {
    const params = { nodes: 6, seed: 1, probability };
    assert.equal(modelPreview(generator.id, params).edges.length, expected);
    const network = await generator.generate(params);
    try {
      assert.equal(network.nodeCount, 6);
      assert.equal(network.edgeCount, expected);
    } finally {
      network.dispose();
    }
  }
});

test('larger geometric radius adds links without moving nodes', () => {
  const graph = (radius) => modelPreview('random-geometric', { nodes: 120, seed: 9, radius });
  const positions = ({ nodes }) => nodes.map(({ x, y }) => [x, y]);
  assert.deepEqual(positions(graph(0.1)), positions(graph(0.2)));
  assert.ok(graph(0.1).edges.length < graph(0.2).edges.length);
});

test('Parquet and compressed Feather preserve distinct int64 IDs', async () => {
  for (const name of ['nodes.parquet', 'nodeszstd.feather', 'edgeslz4.feather']) {
    const file = await readFile(new URL('./fixtures/tables/' + name, import.meta.url));
    const table = await decodeColumns(await new Blob([file]).arrayBuffer(), name.split('.')[1]);
    const a = '9223372036854775806';
    const b = '9223372036854775807';
    assert.deepEqual(table, name.startsWith('nodes')
      ? { header: ['id', 'label'], data: [[a, 'Alfa'], [b, 'Beta'], ['3', 'Γ']] }
      : { header: ['source', 'target'], data: [[a, b], ['3', a]] });
  }
});

test('the built-in models make the asked node count, the same network for a seed, and start positions', async () => {
  for (const generator of BUILTIN_GENERATORS) {
    const values = Object.fromEntries(generator.parameters.map((param) => [param.key, param.initial]));
    const make = (seed) => generator.generate({ ...values, nodes: 60, rows: 6, columns: 10, seed }, { signal: new AbortController().signal, t: (key) => key });
    const first = await make(7);
    const second = await make(7);
    try {
      assert.equal(first.nodeCount, 60, generator.id);
      assert.ok(first.edgeCount > 0, generator.id);
      assert.equal(second.edgeCount, first.edgeCount, `${generator.id} is deterministic`);
      const edges = (network) => network.withBufferAccess(() => Array.from(network.edgesView.slice(0, network.edgeCount * 2)), { edgesView: true });
      assert.deepEqual(edges(second), edges(first), `${generator.id} gives the same edges`);
      const position = first.withBufferAccess(() => Array.from(first.getNodeAttributeBuffer(POSITION_ATTRIBUTE).view.slice(0, 9)));
      const angle = 2 * 2.39996323;
      assert.ok(Math.abs(position[6] - 22 * Math.sqrt(2) * Math.cos(angle)) < 1e-3);
      assert.ok(Math.abs(position[7] - 22 * Math.sqrt(2) * Math.sin(angle)) < 1e-3);
    } finally {
      first.dispose();
      second.dispose();
    }
  }
  assert.equal(placeOnSpiral(null), null);
});
