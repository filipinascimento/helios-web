// The summaries and numbers of the charts: docs/ui/spec/09_data_and_charts.md, section 10
// (checks data-chart-01, data-chart-02, and the summaries behind data-chart-04 and -05).
import assert from 'node:assert/strict';
import test from 'node:test';
import v8 from 'node:v8';
import vm from 'node:vm';
import HeliosNetwork, { AttributeType } from 'helios-network';
import { distribution, DISTRIBUTION_MAX_BINS, histogramBars, summarizeBins } from '../src/ui/components/charts/distribution.js';
import { summarizeDimension } from '../src/ui/components/charts/dimension.js';
import { summarizeCommunities, COMMUNITY_TOP } from '../src/ui/components/charts/communities.js';
import { formatNumber, formatTick } from '../src/ui/components/charts/numbers.js';

const sum = (values) => values.reduce((total, value) => total + value, 0);

test('data-chart-01: 100 values give 10 bins whose counts sum to 100; equal values give 1 bin; none give count 0', () => {
  const values = Array.from({ length: 100 }, (_, index) => index);
  const result = distribution(values);
  assert.equal(result.count, 100);
  assert.equal(result.bins.length, 10);
  assert.equal(sum(result.bins), 100);
  assert.deepEqual(result.bins, new Array(10).fill(10));
  assert.equal(result.min, 0);
  assert.equal(result.max, 99);
  assert.equal(result.mean, 49.5);

  assert.deepEqual(distribution([3, 3, 3]), { count: 3, min: 3, max: 3, mean: 3, bins: [3] });
  assert.deepEqual(distribution([]), { count: 0, bins: [] });
  assert.deepEqual(distribution([Number.NaN, Infinity, -Infinity]), { count: 0, bins: [] });
});

test('data-chart-01: the bin rule, the greatest value in the last bin, and non-finite values skipped', () => {
  // ceil(sqrt(5)) = 3 bins over [0, 3]: 0 and 0.9 in the first, 1 in the second, 2 and 3 in the last.
  assert.deepEqual(distribution([0, 0.9, 1, 2, 3, Number.NaN]).bins, [2, 1, 2]);
  // Never more than 16 bins.
  const many = distribution(Float64Array.from({ length: 10000 }, (_, index) => index));
  assert.equal(many.bins.length, DISTRIBUTION_MAX_BINS);
  assert.equal(sum(many.bins), 10000);
  // A typed array is read as it is.
  assert.deepEqual(distribution(new Float32Array([1, 2])).bins, [1, 1]);
});

test('data-chart-02: a generator function is called once for each of the two passes', () => {
  let calls = 0;
  const values = function* () {
    calls += 1;
    for (let index = 0; index < 100; index += 1) yield index;
  };
  const result = distribution(values);
  assert.equal(calls, 2);
  assert.equal(result.count, 100);
  assert.equal(sum(result.bins), 100);

  // An object whose iterator is a generator function is iterated twice.
  let passes = 0;
  const reiterable = { *[Symbol.iterator]() { passes += 1; yield 1; yield 2; yield 4; } };
  assert.equal(distribution(reiterable).count, 3);
  assert.equal(passes, 2);

  // A generator object can be read once only: it is refused rather than giving empty bins.
  assert.throws(() => distribution(values()), TypeError);
  assert.throws(() => distribution(42), TypeError);
});

test('data-chart-02: no array of the values is allocated', () => {
  v8.setFlagsFromString('--expose-gc');
  const gc = vm.runInNewContext('gc');
  const COUNT = 2_000_000;
  const heap = [];
  const values = function* () {
    gc();
    heap.push(process.memoryUsage().heapUsed);
    for (let index = 0; index < COUNT; index += 1) yield (index * 7919) % 1000;
    // At the end of each pass: a copy kept by the summary would still be alive here.
    gc();
    heap.push(process.memoryUsage().heapUsed);
  };
  const result = distribution(values);
  assert.equal(result.count, COUNT);
  assert.equal(heap.length, 4);
  // A copy of two million numbers takes 16 MB; allow far less.
  for (let index = 1; index < heap.length; index += 1) {
    assert.ok(heap[index] - heap[0] < 4 * 1024 * 1024, `the heap grew by ${heap[index] - heap[0]} bytes during the passes`);
  }
});

test('formatNumber: four significant digits in the locale, and the missing text', () => {
  assert.equal(formatNumber(1234.5), (1235).toLocaleString());
  assert.equal(formatNumber(1 / 3), (0.3333).toLocaleString(undefined, { maximumSignificantDigits: 4 }));
  assert.equal(formatNumber(4), '4');
  assert.equal(formatNumber(Number.NaN), '—');
  assert.equal(formatNumber(Infinity), '—');
  assert.equal(formatNumber(undefined), '—');
  assert.equal(formatNumber(Number.NaN, { missing: 'n/a' }), 'n/a');
});

test('formatTick: three significant digits, or an exponent below 0.001 and from 10,000', () => {
  assert.equal(formatTick(0), '0');
  assert.equal(formatTick(0.123456), '0.123');
  assert.equal(formatTick(2.0), '2');
  assert.equal(formatTick(9999), '10000');
  assert.equal(formatTick(10000), '1e+4');
  assert.equal(formatTick(250000), '2.5e+5');
  assert.equal(formatTick(0.0001), '1e-4');
  assert.equal(formatTick(-0.00025), '-2.5e-4');
  assert.equal(formatTick(0.001), '0.001');
  assert.equal(formatTick(Number.NaN), '');
});

test('summarizeDimension: plain arrays, the global maximum, the nodes and the last distance', () => {
  const result = {
    globalDimension: new Float64Array([0, 1.5, 2.25, Number.NaN]),
    averageNodeDimension: new Float32Array([0, 1, 2, 2.5]),
    selectedCount: 34,
    maxLevel: 3,
  };
  const summary = summarizeDimension(result);
  assert.ok(Array.isArray(summary.global) && Array.isArray(summary.local));
  assert.deepEqual(summary.global.slice(0, 3), [0, 1.5, 2.25]);
  assert.ok(Number.isNaN(summary.global[3]));
  assert.deepEqual(summary.local, [0, 1, 2, 2.5]);
  assert.equal(summary.max, 2.25);
  assert.equal(summary.nodes, 34);
  assert.equal(summary.level, 3);
  // The summary is stored as JSON with a result.
  assert.doesNotThrow(() => JSON.stringify(summary));
});

test('summarizeCommunities: one pass over a real network keeps the six largest groups, ties to the lower id', async () => {
  const network = await HeliosNetwork.create();
  try {
    // Groups 0 to 8 with sizes 5, 3, 7, 3, 1, 3, 2, 3, 1 and two removed nodes that must not count.
    const sizes = [5, 3, 7, 3, 1, 3, 2, 3, 1];
    const total = sum(sizes) + 2;
    const nodes = network.addNodes(total);
    network.defineNodeAttribute('group', AttributeType.Integer, 1);
    network.withBufferAccess(() => {
      const view = network.getNodeAttributeBuffer('group').view;
      let at = 0;
      sizes.forEach((size, group) => {
        for (let count = 0; count < size; count += 1) view[nodes[at++]] = group;
      });
      view[nodes[at++]] = 2;
      view[nodes[at++]] = 2;
    });
    network.removeNodes([nodes[total - 1], nodes[total - 2]]);
    const summary = summarizeCommunities(network, 'group', { communityCount: 9, modularity: 0.42 });
    assert.equal(summary.groups, 9);
    assert.equal(summary.modularity, 0.42);
    assert.equal(summary.top.length, COMMUNITY_TOP);
    assert.deepEqual(summary.top, [
      { id: 2, size: 7 }, { id: 0, size: 5 }, { id: 1, size: 3 }, { id: 3, size: 3 }, { id: 5, size: 3 }, { id: 7, size: 3 },
    ]);
    // Without a count from the method, the groups are those counted.
    assert.equal(summarizeCommunities(network, 'group').groups, 9);
    assert.doesNotThrow(() => JSON.stringify(summary));
  } finally {
    network.dispose?.();
  }
});

test('summarizeCommunities: the communities of Leiden, as category codes', async () => {
  const network = await HeliosNetwork.create();
  try {
    const nodes = network.addNodes(8);
    // Two cliques of four joined by one edge.
    const edges = [];
    for (const base of [0, 4]) {
      for (let a = 0; a < 4; a += 1) for (let b = a + 1; b < 4; b += 1) edges.push([nodes[base + a], nodes[base + b]]);
    }
    edges.push([nodes[3], nodes[4]]);
    network.addEdges(edges);
    const result = network.leidenModularity({ outNodeCommunityAttribute: 'community', seed: 1 });
    const summary = summarizeCommunities(network, 'community', result);
    assert.equal(summary.groups, result.communityCount);
    assert.equal(summary.groups, 2);
    assert.deepEqual(summary.top.map((item) => item.size), [4, 4]);
    assert.ok(summary.top[0].id < summary.top[1].id);
    assert.ok(summary.modularity > 0);
  } finally {
    network.dispose?.();
  }
});

test('equal axis steps use probability per original unit and preserve the counts', () => {
  const log = summarizeBins([1, 9, 10, 99, 100, 1000], { count: 3, scale: 'log' });
  assert.deepEqual(log.bins, [2, 2, 2]);
  const bars = histogramBars(log, 'log');
  assert.deepEqual(bars.map(({ from, to }) => [from, to]), [[1, 10], [10, 100], [100, 1000]]);
  assert.ok(Math.abs(bars[0].density / bars[1].density - 10) < 1e-10);
  for (const scale of ['linear', 'sqrt', 'square', 'symlog', 'log']) {
    const summary = summarizeBins([1, 1, 2, 7, 9, 16, 61, 65], { count: 4, scale });
    const areas = histogramBars(summary, scale).map(({ from, to, density }) => (to - from) * density);
    assert.ok(Math.abs(sum(areas) - 1) < 1e-10);
    areas.forEach((area, index) => assert.ok(Math.abs(area - summary.bins[index] / summary.count) < 1e-10));
  }
  const square = summarizeBins([-4, -3, -2, 0, 1, 2, 3, 4], { count: 4, scale: 'square' });
  assert.deepEqual(square.bins, [2, 1, 3, 2]);
  assert.deepEqual(histogramBars(square, 'square').map(bar => bar.to), [-Math.sqrt(8), 0, Math.sqrt(8), 4]);
  const flat = summarizeBins([0, 1, 2, 4], { count: 2, scale: 'sqrt' });
  assert.deepEqual(flat.bins, [1, 3]);
  assert.deepEqual(histogramBars(flat, 'sqrt').map((bar) => bar.density), [0.25, 0.25]);
  assert.equal(histogramBars(distribution([2, 2]), 'log')[0].density, 1);
});
