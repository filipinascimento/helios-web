// The ids a read in slices goes through: docs/ui/spec/09_data_and_charts.md, section 1, rule 7.
import assert from 'node:assert/strict';
import test from 'node:test';

import HeliosNetwork, { AttributeType } from 'helios-network';

import { BUILTIN_ANALYSIS_METHODS } from '../src/ui/components/data/analysis/builtinMethods.js';
import { describeAttribute } from '../src/ui/components/data/attributes.js';
import { scanCategoryCounts } from '../src/ui/components/data/categoryCounts.js';
import { elementIds } from '../src/ui/components/data/elementIds.js';
import { EXTENT_SCAN_CHUNK, readExtent, scanExtent } from '../src/ui/components/data/extent.js';
import { attributeExtent } from '../src/ui/components/editors/channelDraft.js';

// Each buffer session takes 2 ms, so that a scan needs several turns.
function slow(network) {
  const open = network.withBufferAccess.bind(network);
  network.withBufferAccess = (fn, needs) => {
    const until = performance.now() + 2;
    while (performance.now() < until);
    return open(fn, needs);
  };
  return () => { network.withBufferAccess = open; };
}

// The order the network is drawn in.
const drawn = (network, key = 'nodeIndices') => network.withBufferAccess(() => Array.from(network[key]), { [key]: true });

test('data-source-08: elementIds gives the range of the ids, their count, and which ids are elements', async () => {
  const network = await HeliosNetwork.create({ directed: false });
  try {
    assert.deepEqual({ ...elementIds(network, 'node'), has: null }, { start: 0, end: 0, count: 0, whole: true, has: null });
    const nodes = network.addNodes(10);
    network.addEdges([[0, 1], [1, 2], [2, 3], [3, 4]]);
    let ids = elementIds(network, 'node');
    assert.deepEqual({ ...ids, has: null }, { start: nodes[0], end: nodes[0] + 10, count: 10, whole: true, has: null });
    assert.equal(ids.has(3), true);
    assert.deepEqual({ ...elementIds(network, 'edge'), has: null }, { start: 0, end: 4, count: 4, whole: true, has: null });
    // Nothing is asked of the network while no element was removed.
    let asked = 0;
    const has = network.hasNodeIndex.bind(network);
    network.hasNodeIndex = (id) => { asked += 1; return has(id); };
    for (let id = ids.start; id < ids.end; id += 1) assert.equal(ids.has(id), true);
    assert.equal(asked, 0);
    // With a node removed in the middle, and the first one: the range starts later and has a gap.
    network.removeNodes([0, 4]);
    ids = elementIds(network, 'node');
    assert.equal(ids.count, 8);
    assert.equal(ids.whole, false);
    assert.equal(ids.end, 10);
    const found = [];
    for (let id = ids.start; id < ids.end; id += 1) if (ids.has(id)) found.push(id);
    assert.deepEqual(found, [1, 2, 3, 5, 6, 7, 8, 9]);
    assert.ok(asked >= 8);
    // The edges of the removed nodes went with them.
    const edges = elementIds(network, 'edge');
    assert.equal(edges.count, network.edgeCount);
    const left = [];
    for (let id = edges.start; id < edges.end; id += 1) if (edges.has(id)) left.push(id);
    assert.deepEqual(left, drawn(network, 'edgeIndices').sort((a, b) => a - b));
  } finally {
    network.dispose?.();
  }
});

test('data-source-08: the category counts and the extent are those of one session when the draw order changes between two turns', async () => {
  for (const removed of [false, true]) {
    const network = await HeliosNetwork.create();
    try {
      const size = EXTENT_SCAN_CHUNK * 40;
      const nodes = network.addNodes(size);
      const kinds = ['west', 'east', 'west', 'north', 'east', 'west', 'south', 'north'];
      network.defineNodeAttribute('kind', AttributeType.String, 1);
      nodes.forEach((node, index) => network.setNodeStringAttribute('kind', node, kinds[index % kinds.length]));
      network.categorizeNodeAttribute('kind');
      network.defineNodeAttribute('value', AttributeType.Double, 1);
      network.withBufferAccess(() => {
        const view = network.getNodeAttributeBuffer('value').view;
        for (let id = 0; id < size; id += 1) view[id] = Math.sin(id) * 1000 + (id % 13);
      });
      if (removed) network.removeNodes([0, 5, 300, 301, size - 1]);
      const attribute = describeAttribute(network, 'node', 'kind');
      // In one turn, before anything moved.
      const counts = await scanCategoryCounts(network, 'node', attribute);
      const extent = readExtent(network, 'node', 'value', { bins: true });
      assert.equal([...counts.values()].reduce((sum, count) => sum + count, 0), network.nodeCount);

      const restore = slow(network);
      // Before each turn after the first, a node that was read already is drawn last, as the engine does for a
      // node under the pointer: by position, it would be read again and the node at the place of the scan skipped.
      let turns = 0;
      let moved = 0;
      const hover = () => {
        turns += 1;
        if (turns > 1 && turns <= 12) {
          const id = 3 + (turns - 2) * 8;              // a 'north' node near the start
          const before = drawn(network).at(-1);
          network.promoteActiveNodesToRenderEnd([id]);
          if (drawn(network).at(-1) === id && before !== id) moved += 1;
        }
        return true;
      };
      const countsMoved = await scanCategoryCounts(network, 'node', attribute, { current: hover });
      assert.ok(turns > 3, `the count took ${turns} turns`);
      assert.ok(moved >= 2, `the draw order changed ${moved} times`);
      assert.deepEqual([...countsMoved].sort(), [...counts].sort());

      turns = 0;
      moved = 0;
      const extentMoved = await scanExtent(network, 'node', 'value', { bins: true, current: hover });
      assert.ok(turns > 3, `the extent took ${turns} turns`);
      assert.ok(moved >= 2, `the draw order changed ${moved} times`);
      assert.deepEqual(extentMoved, extent);
      restore();
      // The draw order is no longer the order of the ids, and one session still reads the same.
      assert.notDeepEqual(drawn(network), [...drawn(network)].sort((a, b) => a - b));
      assert.deepEqual(readExtent(network, 'node', 'value', { bins: true }), extent);
    } finally {
      network.dispose?.();
    }
  }
});

test('data-source-08: the extent a channel editor reads is the same when the draw order changes during the scan', async () => {
  const network = await HeliosNetwork.create();
  try {
    network.addNodes(5000);
    network.defineNodeAttribute('value', AttributeType.Double, 1);
    // The least value is at the first id that the second slice reads, and the node with the greatest is removed.
    network.withBufferAccess(() => {
      const view = network.getNodeAttributeBuffer('value').view;
      for (let id = 0; id < 5000; id += 1) view[id] = id === EXTENT_SCAN_CHUNK ? -99999 : id - 1000;
    });
    network.removeNodes([4999]);
    // After the first slice, node 0 is drawn last. By position, every node after it would be one place earlier:
    // the second slice would start one node late and never read the least value.
    let sessions = 0;
    const open = network.withBufferAccess.bind(network);
    network.withBufferAccess = (fn, needs) => {
      sessions += 1;
      const result = open(fn, needs);
      if (sessions === 1) network.promoteActiveNodesToRenderEnd([0]);
      return result;
    };
    assert.deepEqual(await attributeExtent(network, 'node', 'attribute:value'), [-99999, 3998]);
    network.withBufferAccess = open;
    assert.ok(sessions > 4, `the scan took ${sessions} sessions`);
    assert.equal(drawn(network).at(-1), 0);
    assert.equal(drawn(network)[EXTENT_SCAN_CHUNK], EXTENT_SCAN_CHUNK + 1);
  } finally {
    network.dispose?.();
  }
});

test('data-source-08: betweenness in steps takes every node as a source once when the draw order changes between two steps', async () => {
  let state = 11;
  const next = () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
  const size = 120;
  const network = await HeliosNetwork.create({ directed: false, initialNodes: size });
  try {
    const pairs = [];
    for (let index = 1; index < size; index += 1) pairs.push([index, Math.floor(next() * index)]);
    while (pairs.length < 300) {
      const a = Math.floor(next() * size);
      const b = Math.floor(next() * size);
      if (a !== b) pairs.push([a, b]);
    }
    network.addEdges(pairs);
    // Two nodes are gone, so the ids have gaps.
    network.removeNodes([17, 60]);
    const direct = network.measureBetweennessCentrality({ normalize: true });
    const truth = new Map(Array.from(direct.nodeIndices, (id) => [id, direct.valuesByNode[id]]));

    const method = BUILTIN_ANALYSIS_METHODS.find((entry) => entry.id === 'betweenness');
    const params = { ...Object.fromEntries(method.parameters.map((parameter) => [parameter.key, parameter.initial])), sourceChunk: 5 };
    let steps = 0;
    let moved = 0;
    const context = {
      check() {},
      progress() {},
      strings: null,
      // Between two steps a node that was a source already is drawn last.
      async yield() {
        steps += 1;
        const id = steps;
        if (id !== 17 && id < 40) {
          network.promoteActiveNodesToRenderEnd([id]);
          if (drawn(network).at(-1) === id) moved += 1;
        }
      },
    };
    const result = await method.run(network, params, context);
    assert.ok(steps > 5, `the run took ${steps} steps`);
    assert.ok(moved > 5, `the draw order changed ${moved} times`);
    assert.deepEqual(result.extra, [['Sources', size - 2]]);
    const saved = network.withBufferAccess(() => {
      const view = network.getNodeAttributeBuffer('betweenness_centrality').view;
      return new Map([...truth.keys()].map((id) => [id, view[id]]));
    });
    let delta = 0;
    for (const [id, value] of truth) delta = Math.max(delta, Math.abs(value - saved.get(id)));
    assert.ok(delta <= 1e-6, `largest difference ${delta}`);
  } finally {
    network.dispose?.();
  }
});
