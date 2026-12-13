// The counts of the categories of a rule's Categories list: docs/ui/spec/09_data_and_charts.md, sections 1 and 9
// (the element is in ui-data-category-counts.spec.js).
import assert from 'node:assert/strict';
import test from 'node:test';
import HeliosNetwork, { AttributeType } from 'helios-network';
import { describeAttribute } from '../src/ui/components/data/attributes.js';
import { countsByLabel, scanCategoryCounts } from '../src/ui/components/data/categoryCounts.js';
import { categoryLabels } from '../src/ui/components/data/cellText.js';
import { EXTENT_SCAN_CHUNK } from '../src/ui/components/data/extent.js';

const KINDS = ['west', 'east', 'west', 'north', 'east', 'west', 'south', 'north'];

async function fixture(size = KINDS.length) {
  const network = await HeliosNetwork.create();
  const nodes = network.addNodes(size);
  network.defineNodeAttribute('kind', AttributeType.String, 1);
  nodes.forEach((node, index) => network.setNodeStringAttribute('kind', node, KINDS[index % KINDS.length]));
  network.categorizeNodeAttribute('kind');
  return { network, nodes };
}

// The count of each label as a test may compute it: from the text of every element, once.
function expected(network, nodes, name) {
  const labels = categoryLabels(network, 'node', name);
  const counts = new Map();
  network.withBufferAccess(() => {
    const view = network.getNodeAttributeBuffer(name).view;
    for (const node of nodes) {
      const label = labels.get(view[node]);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
  });
  return counts;
}

test('a Category attribute: each label counts the elements that have it', async () => {
  const { network, nodes } = await fixture();
  const attribute = describeAttribute(network, 'node', 'kind');
  const labelsById = categoryLabels(network, 'node', 'kind');
  const counts = await scanCategoryCounts(network, 'node', attribute);
  const labels = [...new Set(labelsById.values())];
  const byLabel = countsByLabel(labelsById, counts, labels);
  const truth = expected(network, nodes, 'kind');
  assert.deepEqual(byLabel, labels.map((label) => truth.get(label) ?? 0));
  assert.equal(byLabel.reduce((sum, count) => sum + count, 0), nodes.length);
  assert.deepEqual(Object.fromEntries(labels.map((label, index) => [label, byLabel[index]])), { west: 3, east: 2, north: 2, south: 1 });
});

test('removed nodes are not counted; a label nobody has counts zero', async () => {
  const { network, nodes } = await fixture();
  network.removeNodes([nodes[6]]);
  const attribute = describeAttribute(network, 'node', 'kind');
  const labelsById = categoryLabels(network, 'node', 'kind');
  const counts = await scanCategoryCounts(network, 'node', attribute);
  const labels = [...new Set(labelsById.values())];
  const byLabel = Object.fromEntries(labels.map((label, index) => [label, countsByLabel(labelsById, counts, labels)[index]]));
  assert.equal(byLabel.south ?? 0, 0);
  assert.equal(byLabel.west, 3);
});

test('a MultiCategory attribute: an element counts once for each of its categories, also when one is listed twice', async () => {
  const network = await HeliosNetwork.create();
  const nodes = network.addNodes(4);
  network.defineNodeMultiCategoryAttribute('tags');
  network.setNodeMultiCategoryEntry('tags', nodes[0], ['alpha', 'beta']);
  network.setNodeMultiCategoryEntry('tags', nodes[1], []);
  network.setNodeMultiCategoryEntry('tags', nodes[2], ['beta', 'gamma', 'beta']);
  network.setNodeMultiCategoryEntry('tags', nodes[3], ['alpha']);
  const attribute = describeAttribute(network, 'node', 'tags');
  assert.equal(attribute.type, 'MultiCategory');
  const labelsById = categoryLabels(network, 'node', 'tags');
  const counts = await scanCategoryCounts(network, 'node', attribute);
  const labels = [...new Set(labelsById.values())];
  const byLabel = Object.fromEntries(labels.map((label, index) => [label, countsByLabel(labelsById, counts, labels)[index]]));
  assert.deepEqual(byLabel, { alpha: 2, beta: 2, gamma: 1 });
});

test('the count works in slices of 256 elements, in turns, and stops when asked', async () => {
  const size = EXTENT_SCAN_CHUNK * 40;
  const { network, nodes } = await fixture(size);
  const attribute = describeAttribute(network, 'node', 'kind');
  let sessions = 0;
  const open = network.withBufferAccess.bind(network);
  network.withBufferAccess = (fn, needs) => { sessions += 1; return open(fn, needs); };
  const counts = await scanCategoryCounts(network, 'node', attribute);
  assert.equal(sessions, 40);
  const labelsById = categoryLabels(network, 'node', 'kind');
  const labels = [...new Set(labelsById.values())];
  const truth = expected(network, nodes, 'kind');
  assert.deepEqual(countsByLabel(labelsById, counts, labels), labels.map((label) => truth.get(label) ?? 0));

  // Stopped before its first turn, and by a signal.
  assert.equal(await scanCategoryCounts(network, 'node', attribute, { current: () => false }), null);
  const controller = new AbortController();
  controller.abort();
  assert.equal(await scanCategoryCounts(network, 'node', attribute, { signal: controller.signal }), null);
  // Slow sessions (2 ms each) need several turns; a count replaced after its first turn gives nothing.
  network.withBufferAccess = (fn, needs) => {
    const until = performance.now() + 2;
    while (performance.now() < until);
    return open(fn, needs);
  };
  let turns = 0;
  const stopped = await scanCategoryCounts(network, 'node', attribute, { current: () => { turns += 1; return turns < 2; } });
  assert.equal(stopped, null);
  assert.equal(turns, 2);
});
