import { readFile } from 'node:fs/promises';
import {
  buildActiveComponentMetadata,
  buildComponentHaloTargets,
} from '../src/delegates/GpuForcePositionDelegate.js';

function readArgValue(names) {
  for (const name of names) {
    const index = process.argv.indexOf(name);
    if (index >= 0 && index + 1 < process.argv.length) return process.argv[index + 1];
  }
  return null;
}

const LARGE = process.argv.includes('--large');
const MILLION_ONLY = process.argv.includes('--million') || process.argv.includes('--one-million');
const GT_PATH = readArgValue(['--gt', '--real', '--real-gt']);
const GT_ONLY = process.argv.includes('--gt-only') || process.argv.includes('--real-only');
const NODE_COUNTS = MILLION_ONLY
  ? [1_000_000]
  : LARGE
    ? [100_000, 250_000, 500_000, 1_000_000]
    : [10_000, 50_000];

function now() {
  return performance.now();
}

function makeActiveIds(nodeCount) {
  const ids = new Uint32Array(nodeCount);
  for (let i = 0; i < nodeCount; i += 1) ids[i] = i;
  return ids;
}

function prefixStarts(counts) {
  const starts = new Uint32Array(counts.length);
  let cursor = 0;
  for (let i = 0; i < counts.length; i += 1) {
    starts[i] = cursor;
    cursor += counts[i];
  }
  return { starts, length: cursor };
}

function giantWithSingletons(nodeCount) {
  const giantCount = Math.max(2, Math.floor(nodeCount * 0.72));
  const counts = new Uint32Array(nodeCount);
  for (let i = 0; i < giantCount; i += 1) {
    counts[i] = (i > 0 ? 1 : 0) + (i + 1 < giantCount ? 1 : 0);
  }
  const { starts, length } = prefixStarts(counts);
  const neighbors = new Uint32Array(length);
  const cursor = new Uint32Array(starts);
  for (let i = 0; i + 1 < giantCount; i += 1) {
    neighbors[cursor[i]++] = i + 1;
    neighbors[cursor[i + 1]++] = i;
  }
  return { name: 'giant_singletons', starts, counts, neighbors };
}

function pairsAndChains(nodeCount) {
  const counts = new Uint32Array(nodeCount);
  for (let i = 0; i + 1 < nodeCount; i += 2) {
    counts[i] = 1;
    counts[i + 1] = 1;
  }
  const { starts, length } = prefixStarts(counts);
  const neighbors = new Uint32Array(length);
  for (let i = 0; i + 1 < nodeCount; i += 2) {
    neighbors[starts[i]] = i + 1;
    neighbors[starts[i + 1]] = i;
  }
  return { name: 'all_pairs', starts, counts, neighbors };
}

function allSingletons(nodeCount) {
  const counts = new Uint32Array(nodeCount);
  const starts = new Uint32Array(nodeCount);
  return { name: 'all_singletons', starts, counts, neighbors: new Uint32Array(0) };
}

function shatteredBlocks(nodeCount) {
  const blockSize = 37;
  const counts = new Uint32Array(nodeCount);
  for (let i = 0; i < nodeCount; i += 1) {
    const indexInBlock = i % blockSize;
    const hasPrev = indexInBlock > 0;
    const hasNext = indexInBlock + 1 < blockSize && i + 1 < nodeCount;
    counts[i] = (hasPrev ? 1 : 0) + (hasNext ? 1 : 0);
  }
  const { starts, length } = prefixStarts(counts);
  const neighbors = new Uint32Array(length);
  const cursor = new Uint32Array(starts);
  for (let i = 0; i + 1 < nodeCount; i += 1) {
    if ((i % blockSize) + 1 >= blockSize) continue;
    neighbors[cursor[i]++] = i + 1;
    neighbors[cursor[i + 1]++] = i;
  }
  return { name: 'filtered_shattered_blocks', starts, counts, neighbors };
}

function makeClumpedPositions(nodeCount) {
  const positions = new Float32Array(nodeCount * 3);
  for (let i = 0; i < nodeCount; i += 1) {
    const base = i * 3;
    const h1 = ((Math.imul(i + 1, 2654435761) >>> 0) / 4294967296) - 0.5;
    const h2 = ((Math.imul(i + 1, 1597334677) >>> 0) / 4294967296) - 0.5;
    positions[base] = 96 + (h1 * 8);
    positions[base + 1] = 12 + (h2 * 8);
    positions[base + 2] = 0;
  }
  return positions;
}

function positionsFromNodeAttribute(attribute, nodeCapacity) {
  const view = attribute?.view;
  const dimension = Math.max(0, Math.floor(Number(attribute?.dimension) || 0));
  if (!(view instanceof Float32Array) || dimension < 2) return null;
  const positions = new Float32Array(nodeCapacity * 3);
  const limit = Math.min(nodeCapacity, Math.floor(view.length / dimension));
  for (let nodeId = 0; nodeId < limit; nodeId += 1) {
    const src = nodeId * dimension;
    const dst = nodeId * 3;
    positions[dst] = Number.isFinite(view[src]) ? view[src] : 0;
    positions[dst + 1] = Number.isFinite(view[src + 1]) ? view[src + 1] : 0;
    positions[dst + 2] = dimension > 2 && Number.isFinite(view[src + 2]) ? view[src + 2] : 0;
  }
  return positions;
}

function resolvePositionAttributeInfo(network) {
  const candidateNames = [
    '_helios_visuals_position',
    '_pos',
    'pos',
    'position',
    'positions',
  ];
  for (const name of candidateNames) {
    const info = network?.getNodeAttributeInfo?.(name) ?? null;
    const dimension = Math.max(0, Math.floor(Number(info?.dimension) || 0));
    if (dimension >= 2) return { name, dimension };
  }
  return null;
}

function clonePositionAttributeView(network, attributeInfo) {
  if (!attributeInfo?.name) return null;
  const buffer = network?.getNodeAttributeBuffer?.(attributeInfo.name) ?? null;
  const dimension = Math.max(
    0,
    Math.floor(Number(buffer?.dimension ?? attributeInfo.dimension) || 0),
  );
  if (buffer?.view instanceof Float32Array && dimension >= 2) {
    return {
      name: attributeInfo.name,
      dimension,
      view: new Float32Array(buffer.view),
    };
  }
  return null;
}

function buildWeakAdjacencyFromEdges({ nodeCapacity, activeIds, edgeIndices, edgesView }) {
  const activeCount = activeIds.length;
  const activeMask = new Uint32Array(nodeCapacity);
  for (let i = 0; i < activeCount; i += 1) {
    const nodeId = activeIds[i] >>> 0;
    if (nodeId < nodeCapacity) activeMask[nodeId] = 1;
  }

  const counts = new Uint32Array(nodeCapacity);
  let usableEdges = 0;
  for (let i = 0; i < edgeIndices.length; i += 1) {
    const edgeId = edgeIndices[i] >>> 0;
    const base = edgeId * 2;
    if (base + 1 >= edgesView.length) continue;
    const source = edgesView[base] >>> 0;
    const target = edgesView[base + 1] >>> 0;
    if (source >= nodeCapacity || target >= nodeCapacity) continue;
    if (!activeMask[source] || !activeMask[target]) continue;
    if (source === target) continue;
    counts[source] += 1;
    counts[target] += 1;
    usableEdges += 1;
  }

  const { starts, length } = prefixStarts(counts);
  const neighbors = new Uint32Array(length);
  const cursor = new Uint32Array(starts);
  for (let i = 0; i < edgeIndices.length; i += 1) {
    const edgeId = edgeIndices[i] >>> 0;
    const base = edgeId * 2;
    if (base + 1 >= edgesView.length) continue;
    const source = edgesView[base] >>> 0;
    const target = edgesView[base + 1] >>> 0;
    if (source >= nodeCapacity || target >= nodeCapacity) continue;
    if (!activeMask[source] || !activeMask[target]) continue;
    if (source === target) continue;
    neighbors[cursor[source]++] = target;
    neighbors[cursor[target]++] = source;
  }
  return { activeMask, starts, counts, neighbors, usableEdges };
}

function componentCentroidMetrics(metadata, positions, activeIds, activeCount) {
  const componentCount = metadata.componentCount;
  const sumX = new Float64Array(componentCount);
  const sumY = new Float64Array(componentCount);
  const counts = new Uint32Array(componentCount);
  for (let i = 0; i < activeCount; i += 1) {
    const nodeId = activeIds[i] >>> 0;
    const componentId = metadata.componentIds[nodeId] >>> 0;
    const base = nodeId * 3;
    sumX[componentId] += positions[base];
    sumY[componentId] += positions[base + 1];
    counts[componentId] += 1;
  }

  let angleCount = 0;
  let cosSum = 0;
  let sinSum = 0;
  let maxRadius = 0;
  let mainDistance = 0;
  for (let componentId = 0; componentId < componentCount; componentId += 1) {
    if (counts[componentId] <= 0) continue;
    const x = sumX[componentId] / counts[componentId];
    const y = sumY[componentId] / counts[componentId];
    const radius = Math.hypot(x, y);
    if (componentId === metadata.largestComponentId) {
      mainDistance = radius;
      continue;
    }
    maxRadius = Math.max(maxRadius, radius);
    if (radius > 1e-9) {
      cosSum += x / radius;
      sinSum += y / radius;
      angleCount += 1;
    }
  }
  const rayleigh = angleCount > 0
    ? Math.hypot(cosSum, sinSum) / angleCount
    : 0;
  return {
    mainDistance,
    rayleigh,
    maxRadius,
    haloComponents: angleCount,
  };
}

function runCase(nodeCount, graph, componentForces = 'auto', options = {}) {
  const nodeCapacity = Math.max(0, Math.floor(Number(options.nodeCapacity ?? nodeCount) || 0));
  const activeIds = options.activeIds ?? makeActiveIds(nodeCapacity);
  const activeCount = activeIds.length;
  const activeMask = options.activeMask ?? new Uint32Array(nodeCapacity);
  if (!options.activeMask) activeMask.fill(1);
  const scratch = {};
  const t0 = now();
  const metadata = buildActiveComponentMetadata({
    nodeCapacity,
    activeIds,
    activeCount,
    activeMask,
    neighborStarts: graph.starts,
    neighborCounts: graph.counts,
    neighbors: graph.neighbors,
    options: { componentForces },
    scratch,
  });
  const t1 = now();

  const baseline = options.positions instanceof Float32Array
    ? new Float32Array(options.positions)
    : makeClumpedPositions(nodeCapacity);
  const baselineMetrics = componentCentroidMetrics(metadata, baseline, activeIds, activeCount);
  const haloPositions = new Float32Array(baseline);
  const haloOutputPositions = new Float32Array(baseline);
  const t2 = now();
  const halo = metadata.componentForcesActive === true
    ? buildComponentHaloTargets({
      positions: haloPositions,
      outputPositions: haloOutputPositions,
      nodeCapacity,
      activeIds,
      activeCount,
      componentIds: metadata.componentIds,
      componentRanks: metadata.componentRanks,
      componentSizes: metadata.componentSizes,
      componentCount: metadata.componentCount,
      largestComponentId: metadata.largestComponentId,
      center: [0, 0, 0],
      radius: options.radius ?? 220,
      outputScale: 1,
      mode: '2d',
      scratch,
    })
    : { componentHaloEnabled: false, componentHaloRecentered: false, componentHaloTarget: new Float32Array(0) };
  const t3 = now();
  const recenteredMetrics = componentCentroidMetrics(metadata, haloPositions, activeIds, activeCount);
  const targetMetrics = halo.componentHaloTarget.length > 0
    ? componentCentroidMetrics(metadata, halo.componentHaloTarget, activeIds, activeCount)
    : recenteredMetrics;

  return {
    ...(options.extra ?? {}),
    graph: graph.name,
    componentForces,
    nodes: nodeCapacity,
    activeNodes: activeCount,
    edges2: options.edges2 ?? graph.neighbors.length,
    components: metadata.componentCount,
    largest: metadata.largestComponentSize,
    secondLargest: metadata.secondLargestComponentSize,
    singletons: metadata.singletonComponentCount,
    componentForcesActive: metadata.componentForcesActive,
    haloEnabled: halo.componentHaloEnabled,
    haloRecentered: halo.componentHaloRecentered,
    metadataMs: t1 - t0,
    haloMs: t3 - t2,
    baselineRayleigh: baselineMetrics.rayleigh,
    targetRayleigh: targetMetrics.rayleigh,
    baselineMainDistance: baselineMetrics.mainDistance,
    recenteredMainDistance: recenteredMetrics.mainDistance,
    targetMainDistance: targetMetrics.mainDistance,
    targetMaxRadius: targetMetrics.maxRadius,
  };
}

function printResult(result) {
  console.log(JSON.stringify({
    ...result,
    metadataMs: Number(result.metadataMs.toFixed(3)),
    haloMs: Number(result.haloMs.toFixed(3)),
    baselineRayleigh: Number(result.baselineRayleigh.toFixed(4)),
    targetRayleigh: Number(result.targetRayleigh.toFixed(4)),
    baselineMainDistance: Number(result.baselineMainDistance.toFixed(3)),
    recenteredMainDistance: Number(result.recenteredMainDistance.toFixed(3)),
    targetMainDistance: Number(result.targetMainDistance.toFixed(3)),
    targetMaxRadius: Number(result.targetMaxRadius.toFixed(3)),
  }));
}

async function runGtPath(path) {
  const { default: HeliosNetwork } = await import('helios-network');
  const payload = new Uint8Array(await readFile(path));
  const network = await HeliosNetwork.fromGT(payload);
  try {
    const nodeCapacity = Math.max(0, Math.floor(Number(network.nodeCapacity) || 0));
    const edgeCapacity = Math.max(0, Math.floor(Number(network.edgeCapacity) || 0));
    const positionAttributeInfo = resolvePositionAttributeInfo(network);
    const snapshot = network.withBufferAccess(() => {
      const rawNodeIndices = network.nodeIndices instanceof Uint32Array
        ? network.nodeIndices
        : new Uint32Array(0);
      const rawEdgeIndices = network.edgeIndices instanceof Uint32Array
        ? network.edgeIndices
        : new Uint32Array(0);
      const rawEdges = network.edgesView instanceof Uint32Array
        ? network.edgesView
        : new Uint32Array(0);
      return {
        activeIds: rawNodeIndices.length
          ? new Uint32Array(rawNodeIndices)
          : makeActiveIds(nodeCapacity),
        edgeIndices: rawEdgeIndices.length
          ? new Uint32Array(rawEdgeIndices)
          : makeActiveIds(edgeCapacity),
        edgesView: new Uint32Array(rawEdges),
        positionAttribute: clonePositionAttributeView(network, positionAttributeInfo),
      };
    }, {
      nodeIndices: true,
      edgeIndices: true,
      edges: true,
      nodeAttributes: true,
    });
    const adjacency = buildWeakAdjacencyFromEdges({
      nodeCapacity,
      activeIds: snapshot.activeIds,
      edgeIndices: snapshot.edgeIndices,
      edgesView: snapshot.edgesView,
    });
    const positions = positionsFromNodeAttribute(snapshot.positionAttribute, nodeCapacity)
      ?? makeClumpedPositions(nodeCapacity);
    const graph = {
      name: 'real_gt',
      starts: adjacency.starts,
      counts: adjacency.counts,
      neighbors: adjacency.neighbors,
    };
    printResult(runCase(nodeCapacity, graph, 'auto', {
      activeIds: snapshot.activeIds,
      activeMask: adjacency.activeMask,
      edges2: adjacency.neighbors.length,
      positions,
      radius: 1200,
      extra: {
        path,
        directed: Boolean(network.directed),
        edges: edgeCapacity,
        activeEdges: snapshot.edgeIndices.length,
        usableEdges: adjacency.usableEdges,
        positionAttribute: snapshot.positionAttribute?.name ?? null,
      },
    }));
  } finally {
    network?.destroy?.();
  }
}

async function main() {
  if (GT_PATH) {
    await runGtPath(GT_PATH);
  }
  if (GT_ONLY) return;
  for (const nodeCount of NODE_COUNTS) {
    const graphs = [
      giantWithSingletons(nodeCount),
      pairsAndChains(nodeCount),
      allSingletons(nodeCount),
      shatteredBlocks(nodeCount),
    ];
    for (const graph of graphs) {
      const modes = graph.name === 'giant_singletons' ? ['auto'] : ['auto', 'halo'];
      for (const mode of modes) {
        printResult(runCase(nodeCount, graph, mode));
      }
    }
  }
}

await main();
