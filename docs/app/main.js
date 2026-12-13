import HeliosNetwork, { AttributeType } from 'helios-network';
// When consuming the published package use `import { Helios } from 'helios-web';`
import { Helios, EVENTS } from '../../src/index.js';

// Set this to an object like { helios: true, mapper: true, scheduler: true } to re-enable debug logs.
const DEFAULT_NODE_COUNT = 10_000;
const DEBUG_CONFIG = null;
const DEFAULT_ADAPTIVE_DURATION_SAMPLES = 5;
const DEFAULT_ADAPTIVE_DURATION_WINDOW_MS = 5000;
const UMAP_EXPORTED_CASES = Object.freeze([
  { nodeCount: 200, path: '/assets/umap/gaussian-200.zxnet', label: 'gaussian-200' },
  { nodeCount: 2000, path: '/assets/umap/gaussian-2000.zxnet', label: 'gaussian-2000' },
  { nodeCount: 20000, path: '/assets/umap/gaussian-20000.zxnet', label: 'gaussian-20000' },
]);

function resolveRendererPreference() {
  const params = new URLSearchParams(window.location.search);
  const renderer = params.get('renderer');
  if (renderer === 'webgl') return 'webgl';
  if (renderer === 'webgpu') return 'webgpu';
  return null;
}

function resolveDebugPanelEnabled() {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('debugPanel') ?? params.get('debugStats');
  if (raw == null) return false;
  const normalized = raw.trim().toLowerCase();
  return normalized !== '0' && normalized !== 'false' && normalized !== 'off';
}

/**
 * The standalone app starts a browser session unless the URL contains
 * `session=0` or `session=false`. An explicit opt-out also overrides a saved ID.
 */
function resolveSessionOptions() {
  const params = new URLSearchParams(window.location.search);
  const sessionAlias = params.get('session');
  const normalizedSessionAlias = String(sessionAlias ?? '').trim().toLowerCase();
  if (normalizedSessionAlias === '0' || normalizedSessionAlias === 'false') return false;
  const sessionId = params.get('sessionId')
    || params.get('heliosSessionId')
    || (
      normalizedSessionAlias
      && normalizedSessionAlias !== '1'
      && normalizedSessionAlias !== 'true'
        ? sessionAlias
        : undefined
    );
  const maxSessions = params.has('maxSessions') ? Number(params.get('maxSessions')) : NaN;
  const maxSessionBytes = params.has('maxSessionBytes') ? Number(params.get('maxSessionBytes')) : NaN;
  return {
    id: sessionId || undefined,
    url: true,
    autosave: params.get('autosave') !== '0',
    restore: params.get('restore') !== '0',
    restoreNetwork: params.get('restoreNetwork') !== '0',
    maxJournalEntries: 200,
    retention: {
      maxSessions: Number.isFinite(maxSessions)
        ? Math.max(1, Math.floor(maxSessions))
        : 20,
      maxBytes: Number.isFinite(maxSessionBytes)
        ? Math.max(0, Math.floor(maxSessionBytes))
        : undefined,
    },
    networkPersistence: {
      enabled: params.get('networkPersistence') !== '0',
      format: params.get('networkFormat') || 'zxnet',
    },
  };
}

function resolvePersistenceOptions(defaultWorkspaceId = 'network') {
  const params = new URLSearchParams(window.location.search);
  const workspaceId = params.get('workspaceId') || defaultWorkspaceId;
  return {
    workspaceId,
    networkPersistence: {
      enabled: params.get('networkPersistence') !== '0',
      autosave: params.get('networkAutosave') !== '0',
    },
    positionPersistence: {
      enabled: params.get('positionPersistence') !== '0',
      autosave: params.get('positionAutosave') !== '0',
    },
  };
}

function resolveMode() {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('mode');
  if (mode && mode.toLowerCase() === '2d') return '2d';
  return '3d';
}

function resolveLayoutType() {
  const params = new URLSearchParams(window.location.search);
  const layout = params.get('layout');
  if (!layout) return 'gpuforce';
  const normalized = layout.toLowerCase();
  if (normalized === 'none' || normalized === 'static') return 'none';
  if (normalized === 'jitter' || normalized === 'legacy') return 'jitter';
  if (normalized === 'd3force3d' || normalized === 'd3-force-3d') return 'd3force3d';
  if (
    normalized === 'gpuforce-webgl'
    || normalized === 'gpuforce-webgl2'
    || normalized === 'gpu-force-webgl'
    || normalized === 'gpu-webgl'
  ) return 'gpuforce-webgl2';
  if (
    normalized === 'gpuforce-webgpu'
    || normalized === 'gpu-force-webgpu'
    || normalized === 'gpu-webgpu'
  ) return 'gpuforce-webgpu';
  if (normalized === 'gpuforce' || normalized === 'gpu-force' || normalized === 'gpu') return 'gpuforce';
  return 'gpuforce';
}

function isGpuForceLayoutType(layoutType) {
  return layoutType === 'gpuforce' || layoutType === 'gpuforce-webgl2' || layoutType === 'gpuforce-webgpu';
}

function resolveInterpolationEnabled() {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('interpolationEnabled') ?? params.get('interpolate');
  if (raw == null) return true;
  const normalized = String(raw).trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on';
}

function resolveInterpolationDurationMs() {
  const params = new URLSearchParams(window.location.search);
  const value = Number(
    params.get('interpolationFixedDurationMs')
    ?? params.get('interpolationDurationMs')
    ?? params.get('interpolationDuration'),
  );
  if (Number.isFinite(value) && value >= 0) {
    return Math.floor(value);
  }
  return 160;
}

function resolveInterpolationAdaptiveDuration() {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('interpolationAdaptive') ?? params.get('adaptiveInterpolationDuration');
  if (raw == null) return true;
  const normalized = String(raw).trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes' || normalized === 'on';
}

function normalizeInterpolationDurationMode(value, fallback = 'adaptive') {
  const raw = String(value ?? fallback).trim().toLowerCase();
  if (raw === 'adaptive' || raw === 'auto' || raw === 'dynamic') return 'adaptive';
  if (raw === 'fixed' || raw === 'manual' || raw === 'constant') return 'fixed';
  return fallback;
}

function resolveInterpolationDurationMode() {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('interpolationDurationMode')
    ?? params.get('interpolationDurationStrategy')
    ?? params.get('interpolationTiming');
  if (raw != null) {
    return normalizeInterpolationDurationMode(raw, 'adaptive');
  }
  return resolveInterpolationAdaptiveDuration() ? 'adaptive' : 'fixed';
}

function resolveEdgeTransparencyMode() {
  const params = new URLSearchParams(window.location.search);
  const mode = params.get('edgeTransparency');
  if (!mode) return 'weighted';
  const normalized = mode.toLowerCase();
  switch (normalized) {
    case 'weighted':
    case 'additive':
    case 'screen':
    case 'max':
    case 'additive-normalized':
    case 'additive-tonemapped':
    case 'additive-normalized-bright':
      return normalized;
    default:
      return 'alpha';
  }
}

function resolveGpuForceNormalizationType() {
  const params = new URLSearchParams(window.location.search);
  const raw = params.get('forceNormalizationType')
    ?? params.get('forceNormalization')
    ?? params.get('gpuForceNormalization');
  const normalized = String(raw ?? '').trim().toLowerCase();
  if (normalized === 'degree') return 'degree';
  if (normalized === 'strength') return 'strength';
  if (normalized === 'none') return 'none';
  return 'local-degree';
}

function resolveNodeCount() {
  const params = new URLSearchParams(window.location.search);
  const value = Number(params.get('nodes') ?? params.get('nodeCount'));
  if (Number.isFinite(value) && value > 0) {
    return Math.floor(value);
  }
  return DEFAULT_NODE_COUNT;
}

function isStartupDisabledByQuery() {
  const params = new URLSearchParams(window.location.search);
  return params.get('startup') === '0' || params.get('startupLoading') === '0';
}

function ensureStartupSpinnerStyle() {
  if (document.getElementById('helios-demo-startup-spinner-style')) return;
  const style = document.createElement('style');
  style.id = 'helios-demo-startup-spinner-style';
  style.textContent = `
    @keyframes helios-demo-startup-spin { to { transform: rotate(360deg); } }
    .helios-demo-startup-overlay {
      position: fixed;
      inset: 0;
      display: flex;
      align-items: center;
      justify-content: center;
      pointer-events: none;
      z-index: 2147483647;
    }
    .helios-demo-startup-overlay--light {
      background: #ffffff;
      color: #111827;
      --helios-demo-startup-spinner-track: rgba(94, 124, 185, 0.22);
      --helios-demo-startup-spinner-accent: #5e7cb9;
      --helios-demo-startup-spinner-shadow: rgba(31, 35, 40, 0.12);
    }
    .helios-demo-startup-overlay--dark {
      background: #050505;
      color: #fefefe;
      --helios-demo-startup-spinner-track: rgba(255, 255, 255, 0.24);
      --helios-demo-startup-spinner-accent: rgba(255, 255, 255, 0.94);
      --helios-demo-startup-spinner-shadow: rgba(0, 0, 0, 0.18);
    }
    .helios-demo-startup-spinner {
      width: 38px;
      height: 38px;
      border-radius: 50%;
      box-sizing: border-box;
      background: transparent;
      border: 3px solid var(--helios-demo-startup-spinner-track);
      border-top-color: var(--helios-demo-startup-spinner-accent);
      box-shadow: 0 0 14px var(--helios-demo-startup-spinner-shadow);
      animation: helios-demo-startup-spin 0.82s linear infinite;
    }
  `;
  document.head?.appendChild(style);
}

function normalizeDemoStartupTheme(value) {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === 'light' || normalized === 'default') return 'light';
  if (normalized === 'dark' || normalized === 'slate') return 'dark';
  return null;
}

function resolveDemoStartupTheme() {
  const roots = [document.documentElement, document.body].filter(Boolean);
  for (const root of roots) {
    const theme = normalizeDemoStartupTheme(
      root.getAttribute?.('data-helios-theme')
        ?? root.getAttribute?.('data-theme')
        ?? root.getAttribute?.('data-md-color-scheme'),
    );
    if (theme) return theme;
  }
  try {
    if (window.matchMedia?.('(prefers-color-scheme: light)')?.matches) return 'light';
    if (window.matchMedia?.('(prefers-color-scheme: dark)')?.matches) return 'dark';
  } catch (_) {
    return 'dark';
  }
  return 'dark';
}

function showDemoStartupOverlay() {
  if (isStartupDisabledByQuery()) return null;
  ensureStartupSpinnerStyle();
  const overlay = document.createElement('div');
  const theme = resolveDemoStartupTheme();
  overlay.className = `helios-demo-startup-overlay helios-demo-startup-overlay--${theme}`;
  overlay.dataset.theme = theme;
  const spinner = document.createElement('div');
  spinner.className = 'helios-demo-startup-spinner';
  spinner.setAttribute('aria-hidden', 'true');
  overlay.appendChild(spinner);
  document.body?.appendChild(overlay);
  return overlay;
}

function resolveStartupOptions() {
  const params = new URLSearchParams(window.location.search);
  const startupDisabled = isStartupDisabledByQuery();
  if (startupDisabled) {
    return false;
  }
  const hasStartupOverride = [
    'startupLayoutIterations',
    'startupIterations',
    'layoutStartupIterations',
    'startupLayoutDurationMs',
    'startupDurationMs',
    'layoutStartupDurationMs',
    'startupSpinner',
    'loadingOverlay',
    'hideCanvasUntilFirstFrame',
  ].some((name) => params.has(name));
  if (!hasStartupOverride) return undefined;
  const readNumberParam = (...names) => {
    for (const name of names) {
      const value = params.get(name);
      if (value != null) return Number(value);
    }
    return NaN;
  };
  const requestedIterations = readNumberParam('startupLayoutIterations', 'startupIterations', 'layoutStartupIterations');
  const requestedDurationMs = readNumberParam('startupLayoutDurationMs', 'startupDurationMs', 'layoutStartupDurationMs');
  const loadingOverlay = params.get('startupSpinner') !== '0' && params.get('loadingOverlay') !== '0';
  const hideCanvas = params.get('hideCanvasUntilFirstFrame') !== '0';
  const startup = {
    loadingOverlay,
    hideCanvasUntilFirstFrame: hideCanvas,
  };
  if (Number.isFinite(requestedIterations) && requestedIterations >= 0) {
    startup.layoutIterations = Math.floor(requestedIterations);
  }
  if (Number.isFinite(requestedDurationMs) && requestedDurationMs >= 0) {
    startup.layoutDurationMs = Math.floor(requestedDurationMs);
  }
  return startup;
}

function resolveCameraOptions() {
  const params = new URLSearchParams(window.location.search);
  const camera = {};
  const readNumberParam = (...names) => {
    for (const name of names) {
      const value = params.get(name);
      if (value != null) return Number(value);
    }
    return NaN;
  };
  if (params.get('largeNetworkStartupFit') === '0') {
    camera.largeNetworkStartupFit = false;
  }
  const nodeThreshold = readNumberParam('largeNetworkStartupNodeThreshold', 'startupNodeThreshold');
  const edgeThreshold = readNumberParam('largeNetworkStartupEdgeThreshold', 'startupEdgeThreshold');
  const scale = readNumberParam('largeNetworkStartupScale', 'startupCameraScale');
  const durationMs = readNumberParam('largeNetworkStartupDurationMs', 'startupCameraDurationMs');
  if (Number.isFinite(nodeThreshold) && nodeThreshold > 0) {
    camera.largeNetworkStartupNodeThreshold = Math.floor(nodeThreshold);
  }
  if (Number.isFinite(edgeThreshold) && edgeThreshold > 0) {
    camera.largeNetworkStartupEdgeThreshold = Math.floor(edgeThreshold);
  }
  if (Number.isFinite(scale) && scale >= 1) {
    camera.largeNetworkStartupScale = scale;
  }
  if (Number.isFinite(durationMs) && durationMs >= 0) {
    camera.largeNetworkStartupDurationMs = Math.floor(durationMs);
  }
  return Object.keys(camera).length ? camera : undefined;
}

function resolveDataset() {
  const params = new URLSearchParams(window.location.search);
  const dataset = params.get('dataset')?.trim().toLowerCase();
  if (!dataset) return 'small-world';
  if (dataset === 'edge-styles' || dataset === 'parallel-edges') return dataset;
  if (dataset === 'ws' || dataset === 'small-world' || dataset === 'watts-strogatz') return 'small-world';
  if (dataset === 'grid' || dataset === 'lattice' || dataset === 'lattice2d' || dataset === 'grid2d') return 'grid';
  if (dataset === 'grid3d' || dataset === 'lattice3d') return 'grid3d';
  if (dataset === 'umap') return 'umap-export';
  if (dataset === 'umap-export' || dataset === 'umap-real' || dataset === 'umap-exported') return 'umap-export';
  return 'small-world';
}

async function createEdgeStyleExample(parallel, loops) {
  const network = await HeliosNetwork.create({ directed: true });
  const nodes = network.addNodes(8);
  const edges = network.addEdges(parallel
    ? [[nodes[0], nodes[1]], [nodes[0], nodes[1]], [nodes[1], nodes[0]], [nodes[2], nodes[3]],
      [nodes[3], nodes[2]], [nodes[4], nodes[5]], [nodes[4], nodes[5]], [nodes[6], nodes[7]]]
    : [[nodes[0], nodes[1]], [nodes[2], nodes[3]], [nodes[4], nodes[5]], [nodes[6], nodes[7]]]);
  network.defineNodeAttribute('role', AttributeType.String);
  const roles = ['anchor', 'hub', 'branch', 'junction', 'bridge', 'leaf', 'terminal', 'anchor'];
  roles.forEach((role, i) => network.setNodeStringAttribute('role', nodes[i], role));
  network.categorizeNodeAttribute('role');
  network.defineEdgeAttribute('relationship', AttributeType.String);
  const relationships = ['peer', 'tentative', 'dependency', 'proposed dependency'];
  edges.forEach((id, row) => {
    const label = relationships[row % relationships.length];
    network.setEdgeStringAttribute('relationship', id, label);
  });
  if (loops) {
    const [first, second] = network.addEdges([[nodes[0], nodes[0]], [nodes[0], nodes[0]]]);
    network.setEdgeStringAttribute('relationship', first, 'dependency');
    network.setEdgeStringAttribute('relationship', second, 'proposed dependency');
  }
  network.categorizeEdgeAttribute('relationship');
  network.defineEdgeAttribute('weight', AttributeType.Float, 1);
  network.withBufferAccess(() => {
    const weights = network.getEdgeAttributeBuffer('weight').view;
    for (const [row, id] of network.edgeIndices.entries()) weights[id] = (row + 1) / 5;
  });
  network.defineNodeAttribute('_helios_visuals_position', AttributeType.Float, 3);
  network.withBufferAccess(() => {
    const ids = network.nodeIndices;
    const positions = network.getNodeAttributeBuffer('_helios_visuals_position').view;
    for (let row = 0; row < 4; row++) {
      const y = 60 - (parallel ? 65 : 40) * row;
      positions.set([-100, y, 0], ids[2 * row] * 3);
      positions.set([100, y, 0], ids[2 * row + 1] * 3);
    }
  }, { nodeIndices: true });
  return network;
}

function resolveSmallWorldOptions() {
  const params = new URLSearchParams(window.location.search);
  const readNumberParam = (...names) => {
    for (const name of names) {
      const value = params.get(name);
      if (value != null) return Number(value);
    }
    return NaN;
  };
  const rewiring = readNumberParam('rewiringProbability', 'rewiring', 'wsRewire');
  const neighborLevel = readNumberParam('neighborLevel', 'wsLevel');
  const seed = readNumberParam('seed', 'networkSeed');
  return {
    neighborLevel: Number.isFinite(neighborLevel) && neighborLevel > 0 ? Math.floor(neighborLevel) : 2,
    rewiringProbability: Number.isFinite(rewiring) && rewiring >= 0 ? Math.min(1, rewiring) : 0.006,
    seed: Number.isFinite(seed) && seed >= 0 ? Math.floor(seed) : 1,
  };
}

function resolveGridOptions(requestedNodeCount, dataset) {
  const params = new URLSearchParams(window.location.search);
  const readNumberParam = (...names) => {
    for (const name of names) {
      const value = params.get(name);
      if (value != null) return Number(value);
    }
    return NaN;
  };
  const neighborLevel = readNumberParam('neighborLevel', 'gridLevel', 'latticeLevel');
  const rows = readNumberParam('rows', 'gridRows', 'height');
  const columns = readNumberParam('columns', 'cols', 'gridColumns', 'width');
  const side = readNumberParam('side', 'gridSide', 'depth');
  const periodic = params.get('periodic') === '1'
    || params.get('periodic') === 'true'
    || params.get('toroidal') === '1'
    || params.get('toroidal') === 'true';
  if (dataset === 'grid3d') {
    const resolvedSide = Number.isFinite(side) && side > 0
      ? Math.floor(side)
      : Math.ceil(Math.cbrt(requestedNodeCount));
    return {
      dimensions: 3,
      side: resolvedSide,
      nodeCount: Math.max(1, requestedNodeCount),
      neighborLevel: Number.isFinite(neighborLevel) && neighborLevel > 0 ? Math.floor(neighborLevel) : 1,
      periodic,
    };
  }
  const resolvedColumns = Number.isFinite(columns) && columns > 0
    ? Math.floor(columns)
    : Math.ceil(Math.sqrt(requestedNodeCount));
  const resolvedRows = Number.isFinite(rows) && rows > 0
    ? Math.floor(rows)
    : Math.ceil(requestedNodeCount / Math.max(1, resolvedColumns));
  return {
    dimensions: 2,
    rows: resolvedRows,
    columns: resolvedColumns,
    nodeCount: Math.max(1, requestedNodeCount),
    neighborLevel: Number.isFinite(neighborLevel) && neighborLevel > 0 ? Math.floor(neighborLevel) : 1,
    periodic,
  };
}

async function generateGrid3DNetwork(options = {}) {
  const side = Math.max(1, Math.floor(Number(options.side) || 1));
  const requestedNodeCount = Math.max(1, Math.floor(Number(options.nodeCount) || side ** 3));
  const nodeCount = Math.min(requestedNodeCount, side ** 3);
  const neighborLevel = Math.max(1, Math.floor(Number(options.neighborLevel) || 1));
  const periodic = options.periodic === true;
  const edgeCountEstimate = nodeCount * 3 * neighborLevel;
  const network = await HeliosNetwork.create({
    directed: false,
    initialNodes: nodeCount,
    initialEdges: edgeCountEstimate,
  });
  const edges = new Uint32Array(edgeCountEstimate * 2);
  let edgeOffset = 0;
  const indexAt = (x, y, z) => z * side * side + y * side + x;
  const pushEdge = (from, x, y, z) => {
    let nx = x;
    let ny = y;
    let nz = z;
    if (periodic) {
      nx = (nx + side) % side;
      ny = (ny + side) % side;
      nz = (nz + side) % side;
    }
    if (nx < 0 || nx >= side || ny < 0 || ny >= side || nz < 0 || nz >= side) return;
    const to = indexAt(nx, ny, nz);
    if (to >= nodeCount) return;
    edges[edgeOffset] = from;
    edges[edgeOffset + 1] = to;
    edgeOffset += 2;
  };
  for (let z = 0; z < side; z += 1) {
    for (let y = 0; y < side; y += 1) {
      for (let x = 0; x < side; x += 1) {
        const from = indexAt(x, y, z);
        if (from >= nodeCount) break;
        for (let level = 1; level <= neighborLevel; level += 1) {
          pushEdge(from, x + level, y, z);
          pushEdge(from, x, y + level, z);
          pushEdge(from, x, y, z + level);
        }
      }
    }
  }
  if (edgeOffset > 0) network.addEdges(edges.subarray(0, edgeOffset));
  return network;
}

async function generateGrid2DNetwork(options = {}) {
  const columns = Math.max(1, Math.floor(Number(options.columns) || 1));
  const rows = Math.max(1, Math.floor(Number(options.rows) || 1));
  const requestedNodeCount = Math.max(1, Math.floor(Number(options.nodeCount) || rows * columns));
  const nodeCount = Math.min(requestedNodeCount, rows * columns);
  const neighborLevel = Math.max(1, Math.floor(Number(options.neighborLevel) || 1));
  const periodic = options.periodic === true;
  const edgeCountEstimate = nodeCount * 2 * neighborLevel;
  const network = await HeliosNetwork.create({
    directed: false,
    initialNodes: nodeCount,
    initialEdges: edgeCountEstimate,
  });
  const edges = new Uint32Array(edgeCountEstimate * 2);
  let edgeOffset = 0;
  const indexAt = (x, y) => y * columns + x;
  const pushEdge = (from, x, y) => {
    let nx = x;
    let ny = y;
    if (periodic) {
      nx = (nx + columns) % columns;
      ny = (ny + rows) % rows;
    }
    if (nx < 0 || nx >= columns || ny < 0 || ny >= rows) return;
    const to = indexAt(nx, ny);
    if (to >= nodeCount) return;
    edges[edgeOffset] = from;
    edges[edgeOffset + 1] = to;
    edgeOffset += 2;
  };
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < columns; x += 1) {
      const from = indexAt(x, y);
      if (from >= nodeCount) break;
      for (let level = 1; level <= neighborLevel; level += 1) {
        pushEdge(from, x + level, y);
        pushEdge(from, x, y + level);
      }
    }
  }
  if (edgeOffset > 0) network.addEdges(edges.subarray(0, edgeOffset));
  return network;
}

function resolveExportedUmapCase(requestedNodeCount) {
  let bestCase = UMAP_EXPORTED_CASES[0];
  let bestDistance = Math.abs(requestedNodeCount - bestCase.nodeCount);
  for (let index = 1; index < UMAP_EXPORTED_CASES.length; index += 1) {
    const candidate = UMAP_EXPORTED_CASES[index];
    const distance = Math.abs(requestedNodeCount - candidate.nodeCount);
    if (distance < bestDistance) {
      bestCase = candidate;
      bestDistance = distance;
    }
  }
  return bestCase;
}

function summarizeWattsStrogatzNetwork(network, options = {}) {
  if (!network || typeof network.withBufferAccess !== 'function') return null;
  const nodeCount = network.nodeCount ?? 0;
  const edgeCount = network.edgeCount ?? 0;
  const neighborLevel = Math.max(0, Math.floor(Number(options.neighborLevel) || 0));
  return network.withBufferAccess(() => {
    const edges = network.edgesView;
    let localEdges = 0;
    let shortcutEdges = 0;
    for (let edge = 0; edge < edgeCount; edge += 1) {
      const from = edges[edge * 2] >>> 0;
      const to = edges[edge * 2 + 1] >>> 0;
      const forward = (to - from + nodeCount) % nodeCount;
      const backward = (from - to + nodeCount) % nodeCount;
      const ringDistance = Math.min(forward, backward);
      if (ringDistance > neighborLevel) shortcutEdges += 1;
      else localEdges += 1;
    }
    return {
      nodeCount,
      edgeCount,
      neighborLevel,
      localEdges,
      shortcutEdges,
      rewiringProbability: options.rewiringProbability,
      expectedShortcutEdges: Math.round(edgeCount * Number(options.rewiringProbability ?? 0)),
      seed: options.seed,
    };
  }, { edgesView: true });
}

async function fetchExportedUmapNetwork(requestedNodeCount) {
  const selectedCase = resolveExportedUmapCase(requestedNodeCount);
  const response = await fetch(selectedCase.path, { cache: 'no-store' });
  if (!response.ok) {
    throw new Error(`Failed to load exported UMAP dataset ${selectedCase.label}: HTTP ${response.status}`);
  }
  const network = await HeliosNetwork.fromZXNet(response);
  return { network, selectedCase };
}

// The sample networks the studio's list of workspaces offers until each is opened (the option `ui.examples`).
// The records are those of NetworkX's `karate_club_graph` (W. Zachary, 1977) and `les_miserables_graph`
// (D. Knuth, The Stanford GraphBase); the positions were computed for this page. They are written here, not in
// files beside this one, because the website publishes this file alone.
//
// NetworkX is distributed with the 3-clause BSD license.
//
// Copyright (C) 2004-2024, NetworkX Developers
// Aric Hagberg <hagberg@lanl.gov>
// Dan Schult <dschult@colgate.edu>
// Pieter Swart <swart@lanl.gov>
// All rights reserved.
//
// Redistribution and use in source and binary forms, with or without
// modification, are permitted provided that the following conditions are
// met:
//
//   * Redistributions of source code must retain the above copyright
//     notice, this list of conditions and the following disclaimer.
//
//   * Redistributions in binary form must reproduce the above
//     copyright notice, this list of conditions and the following
//     disclaimer in the documentation and/or other materials provided
//     with the distribution.
//
//   * Neither the name of the NetworkX Developers nor the names of its
//     contributors may be used to endorse or promote products derived
//     from this software without specific prior written permission.
//
// THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
// "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
// LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
// A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
// OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
// SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
// LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
// DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
// THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
// (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
// OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.
const WORKSPACE_EXAMPLES = Object.freeze([
  {
    id: 'example-karate',
    name: 'Karate club',
    icon: 'club',
    field: 'Club',
    colors: ['#f3a26f', '#7bbce6'],
    names: Array.from({ length: 34 }, (_, index) => `Member ${index + 1}`),
    // One character per member: the club the member joined after the split.
    groups: Array.from('0000000001000011001010111111111111', (club) => (club === '0' ? 'Mr. Hi' : 'Officer')),
    // x and y of each member, then the two ends of each tie.
    positions: [
      -55.62, -13.53, -27.24, -24.02, -0.77, 11.57, -45.46, 4.62, -106.85, -19.34, -118.3, -47.33, -124.76,
      -30.36, -39.58, 15.46, 13.63, -10.82, 39.46, 33.44, -98.46, -42.78, -108.94, 14.93, -80.49, 21.5, -11.51,
      -4.21, 93.15, 34.1, 73.43, -37.66, -160, -53.54, -47.43, -59.67, 89.24, -30.53, -1.55, -28.73, 100.43,
      -18.43, -63.16, -49.4, 102.27, -2.07, 69.83, 45.35, 22.53, 85.8, 46.31, 80.81, 119.15, 19.28, 36.4, 52.15,
      27.63, 19.83, 94.5, 20.28, 29.77, -27.32, 14.53, 34.92, 62.46, 0.6, 55.39, 5.09,
    ],
    edges: [
      0, 1, 0, 2, 0, 3, 0, 4, 0, 5, 0, 6, 0, 7, 0, 8, 0, 10, 0, 11, 0, 12, 0, 13, 0, 17, 0, 19, 0, 21, 0, 31, 1,
      2, 1, 3, 1, 7, 1, 13, 1, 17, 1, 19, 1, 21, 1, 30, 2, 3, 2, 7, 2, 8, 2, 9, 2, 13, 2, 27, 2, 28, 2, 32, 3,
      7, 3, 12, 3, 13, 4, 6, 4, 10, 5, 6, 5, 10, 5, 16, 6, 16, 8, 30, 8, 32, 8, 33, 9, 33, 13, 33, 14, 32, 14,
      33, 15, 32, 15, 33, 18, 32, 18, 33, 19, 33, 20, 32, 20, 33, 22, 32, 22, 33, 23, 25, 23, 27, 23, 29, 23,
      32, 23, 33, 24, 25, 24, 27, 24, 31, 25, 31, 26, 29, 26, 33, 27, 33, 28, 31, 28, 33, 29, 32, 29, 33, 30,
      32, 30, 33, 31, 32, 31, 33, 32, 33,
    ],
  },
  {
    id: 'example-characters',
    name: 'Les Misérables',
    icon: 'cast',
    field: 'Community',
    colors: [
      '#d18fb7', '#7bbce6', '#99c49d', '#e0b16d', '#ab98d8', '#76b6ac',
      '#df8b82', '#99aede', '#e4bf82', '#a9cba3', '#c69db4', '#72b3cb',
    ],
    names: `
      Napoleon Myriel MlleBaptistine MmeMagloire CountessDeLo Geborand Champtercier Cravatte Count OldMan
      Valjean Labarre Marguerite MmeDeR Isabeau Gervais Listolier Tholomyes Fameuil Blacheville Favourite Dahlia
      Zephine Fantine MmeThenardier Thenardier Cosette Javert Fauchelevent Bamatabois Perpetue Simplice
      Scaufflaire Woman1 Judge Champmathieu Brevet Chenildieu Cochepaille Pontmercy Boulatruelle Eponine Anzelma
      Woman2 MotherInnocent Gribier MmeBurgon Jondrette Gavroche Gillenormand Magnon MlleGillenormand
      MmePontmercy MlleVaubois LtGillenormand Marius BaronessT Mabeuf Enjolras Combeferre Prouvaire Feuilly
      Courfeyrac Bahorel Bossuet Joly Grantaire MotherPlutarch Gueulemer Babet Claquesous Montparnasse Toussaint
      Child1 Child2 Brujon MmeHucheloup
    `.trim().split(/\s+/),
    groups: [
      0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 2, 2, 1, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 4, 4, 2, 2, 2, 3, 1, 1, 2, 2, 3,
      3, 3, 3, 3, 2, 4, 4, 4, 2, 2, 2, 5, 5, 5, 2, 4, 2, 2, 2, 2, 2, 2, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 4, 4,
      4, 4, 2, 5, 5, 4, 5,
    ].map((group) => `Group ${group + 1}`),
    positions: [
      -216.1, 169.3, -157.6, 61.4, -112, 47.5, -124.1, 39.5, -306.6, 58.9, -276.6, 138.5, -304.2, 88.2, -294.9,
      114.7, -234.6, 103.7, -249.8, 156.6, -23.1, -11.4, -177.5, -71.7, -90.6, -104.8, -90.8, 105.3, -156.4,
      -97.8, -189.8, 1.3, -24.2, -161.5, -8.5, -123.6, -9.5, -156.9, -38.5, -157.5, -33.1, -141, -46.4, -144.6,
      -16.6, -144.2, -25.2, -85.6, 21.6, -3.6, 20.5, 21.2, 20, -23, 6.1, -10, 12.5, -67.6, -81.2, -37.2, -113.6,
      -144.1, -66, -77.3, -191.2, -40, -61.8, 41.5, -99.9, -22.6, -96.5, -7, -121.8, -3.7, -129.1, -19.7,
      -120.6, -35.6, 156.2, -39.1, 12.9, 153.5, 59, 41.7, 51, 85.4, -43.9, -36.9, 36.4, -102.7, 66.4, -155.3,
      222, 137.4, 325, 211.5, 108.1, 55.8, 71.4, -36, 117.8, -95.4, 90.2, -49.9, 222.4, -91.4, 206.9, -142,
      111.5, -69.3, 59.9, -4.3, 174.6, -63.7, 163.1, 58.3, 89, 21.1, 112.1, 34.5, 152.1, 40.4, 135.6, 20.9,
      110.9, 26.8, 132.1, 45.6, 114, 19.1, 132.5, 31.7, 162.5, 23.7, 252.9, 85.3, 23.1, 52.4, 24.9, 41.2, 4,
      43.2, 8.1, 66, -10, -57.8, 177.2, 129.1, 155.5, 140.9, 31.9, 77.2, 188.8, 45.7,
    ],
    edges: [
      0, 1, 1, 2, 1, 3, 1, 4, 1, 5, 1, 6, 1, 7, 1, 8, 1, 9, 1, 10, 2, 3, 2, 10, 3, 10, 10, 11, 10, 12, 10, 13,
      10, 14, 10, 15, 10, 23, 10, 24, 10, 25, 10, 26, 10, 27, 10, 28, 10, 29, 10, 31, 10, 32, 10, 33, 10, 34,
      10, 35, 10, 36, 10, 37, 10, 38, 10, 43, 10, 44, 10, 48, 10, 49, 10, 51, 10, 55, 10, 58, 10, 64, 10, 68,
      10, 69, 10, 70, 10, 71, 10, 72, 12, 23, 16, 17, 16, 18, 16, 19, 16, 20, 16, 21, 16, 22, 16, 23, 17, 18,
      17, 19, 17, 20, 17, 21, 17, 22, 17, 23, 17, 26, 17, 55, 18, 19, 18, 20, 18, 21, 18, 22, 18, 23, 19, 20,
      19, 21, 19, 22, 19, 23, 20, 21, 20, 22, 20, 23, 21, 22, 21, 23, 22, 23, 23, 24, 23, 25, 23, 27, 23, 29,
      23, 30, 23, 31, 24, 25, 24, 26, 24, 27, 24, 41, 24, 42, 24, 50, 24, 68, 24, 69, 24, 70, 25, 26, 25, 27,
      25, 39, 25, 40, 25, 41, 25, 42, 25, 48, 25, 55, 25, 68, 25, 69, 25, 70, 25, 71, 25, 75, 26, 27, 26, 43,
      26, 49, 26, 51, 26, 54, 26, 55, 26, 72, 27, 28, 27, 29, 27, 31, 27, 33, 27, 43, 27, 48, 27, 58, 27, 68,
      27, 69, 27, 70, 27, 71, 27, 72, 28, 44, 28, 45, 29, 34, 29, 35, 29, 36, 29, 37, 29, 38, 30, 31, 34, 35,
      34, 36, 34, 37, 34, 38, 35, 36, 35, 37, 35, 38, 36, 37, 36, 38, 37, 38, 39, 52, 39, 55, 41, 42, 41, 55,
      41, 57, 41, 62, 41, 68, 41, 69, 41, 70, 41, 71, 41, 75, 46, 47, 46, 48, 48, 55, 48, 57, 48, 58, 48, 59,
      48, 60, 48, 61, 48, 62, 48, 63, 48, 64, 48, 65, 48, 66, 48, 68, 48, 69, 48, 71, 48, 73, 48, 74, 48, 75,
      48, 76, 49, 50, 49, 51, 49, 54, 49, 55, 49, 56, 51, 52, 51, 53, 51, 54, 51, 55, 54, 55, 55, 56, 55, 57,
      55, 58, 55, 59, 55, 61, 55, 62, 55, 63, 55, 64, 55, 65, 57, 58, 57, 59, 57, 61, 57, 62, 57, 63, 57, 64,
      57, 65, 57, 67, 58, 59, 58, 60, 58, 61, 58, 62, 58, 63, 58, 64, 58, 65, 58, 66, 58, 70, 58, 76, 59, 60,
      59, 61, 59, 62, 59, 63, 59, 64, 59, 65, 59, 66, 60, 61, 60, 62, 60, 63, 60, 64, 60, 65, 60, 66, 61, 62,
      61, 63, 61, 64, 61, 65, 61, 66, 62, 63, 62, 64, 62, 65, 62, 66, 62, 76, 63, 64, 63, 65, 63, 66, 63, 76,
      64, 65, 64, 66, 64, 76, 65, 66, 65, 76, 66, 76, 68, 69, 68, 70, 68, 71, 68, 75, 69, 70, 69, 71, 69, 75,
      70, 71, 70, 75, 71, 75, 73, 74,
    ],
  },
].map((example) => Object.freeze({
  id: example.id,
  name: example.name,
  icon: example.icon,
  nodes: example.names.length,
  edges: example.edges.length / 2,
  load: () => loadWorkspaceExample(example),
})));

/**
 * Builds the network of one sample of `WORKSPACE_EXAMPLES` and says how to show it: its groups as colours, the
 * degree as size, the names as labels of what is selected.
 * @param {object} example - One record of the list above, before it is turned into an example of the interface.
 * @returns {Promise<{ network: object, configure: (helios: object) => void }>}
 */
async function loadWorkspaceExample(example) {
  const count = example.names.length;
  const edges = [];
  const degree = new Uint16Array(count);
  for (let index = 0; index < example.edges.length; index += 2) {
    const from = example.edges[index];
    const to = example.edges[index + 1];
    edges.push([from, to]);
    degree[from] += 1;
    degree[to] += 1;
  }
  const network = await HeliosNetwork.create({ directed: false, initialNodes: count, initialEdges: edges.length });
  try {
    network.networkAttribute('title', example.name, { type: 'string' });
    network.addEdges(edges);
    network.nodeAttribute('Name', example.names, { type: 'string' });
    network.nodeAttribute(example.field, example.groups, { type: 'string' });
    network.categorizeNodeAttribute(example.field);
    network.nodeAttribute('Degree', degree);
    network.nodeAttribute(
      '_helios_visuals_position',
      example.names.map((_, index) => [example.positions[index * 2], example.positions[index * 2 + 1], 0]),
      { type: 'float', dimension: 3 },
    );
  } catch (error) {
    network.dispose();
    throw error;
  }
  return {
    network,
    configure(helios) {
      const categories = network.getNodeAttributeCategoryDictionary(example.field).entries;
      helios.behavior.mappers.setChannelConfig('node', 'color', {
        type: 'categorical',
        attributes: example.field,
        domain: categories.map((item) => item.id),
        range: categories.map((_, index) => example.colors[index % example.colors.length]),
      });
      helios.nodeMapper.channel('size').from('Degree').linear([1, Math.max(...degree)], [5, 13]).done();
      helios.edgeMapper.channel('width').constant(1).done();
      helios.labels({ mode: 'selected-only', source: 'Name', fallbackSources: [] });
      helios.legends({ showNodeColor: true, showEdgeWidth: false, showNodeSize: false });
      helios.frameNetwork({ animate: false, paddingRatio: 0.1 });
    },
  };
}

async function bootstrap() {
  const demoStartupOverlay = showDemoStartupOverlay();
  const diagnostics = {
    ready: false,
    renderer: 'pending',
    nodeCount: 0,
    edgeCount: 0,
  };
  window.__HELIOS_DIAGNOSTICS__ = diagnostics;
  window.__HELIOS_SYNTHETIC_DATASET__ = null;
  window.__HELIOS_DATASET_INFO__ = null;
  const dataset = resolveDataset();
  const parallel = dataset === 'parallel-edges';
  const loops = parallel && new URLSearchParams(location.search).get('loops') === '1';
  const edgeExample = parallel || dataset === 'edge-styles';
  const nodeCount = edgeExample ? 8 : resolveNodeCount();
  const usingExportedUmapDataset = dataset === 'umap-export';
  const usingGridDataset = dataset === 'grid' || dataset === 'grid3d';
  let exportedUmapCase = null;
  console.log("Creating Helios network...");
  const smallWorldOptions = resolveSmallWorldOptions();
  const gridOptions = resolveGridOptions(nodeCount, dataset);
  const network = edgeExample ? await createEdgeStyleExample(parallel, loops) : usingExportedUmapDataset
    ? (({ network: loadedNetwork, selectedCase }) => {
        exportedUmapCase = selectedCase;
        return loadedNetwork;
      })(await fetchExportedUmapNetwork(nodeCount))
    : usingGridDataset
      ? (dataset === 'grid3d'
        ? await generateGrid3DNetwork(gridOptions)
        : await generateGrid2DNetwork(gridOptions))
      : await HeliosNetwork.generateWattsStrogatz({
          nodeCount,
          neighborLevel: smallWorldOptions.neighborLevel,
          rewiringProbability: smallWorldOptions.rewiringProbability,
          seed: smallWorldOptions.seed,
          directed: false,
        });

  const nodeAttribute = 'weight';
  const edgeAttribute = 'intensity';
  const categoryAttribute = 'category';
  const labelAttribute = 'label';

  if (!usingExportedUmapDataset) {
    console.log("Defining attributes...");
    network.defineNodeAttribute(nodeAttribute, AttributeType.Float);
    const fillStringAttributes = network.nodeCount <= 50_000;
    if (fillStringAttributes) {
      network.defineNodeAttribute(categoryAttribute, AttributeType.String);
      network.defineNodeAttribute(labelAttribute, AttributeType.String);
    }
    network.defineEdgeAttribute(edgeAttribute, AttributeType.Float);
    console.log("Filling node attributes...");
    network.withBufferAccess(() => {
      const ids = network.nodeIndices;
      const view = network.getNodeAttributeBuffer(nodeAttribute).view;
      for (let i = 0; i < ids.length; i += 1) {
        const value = Math.random();
        view[ids[i]] = value;
      }
    }, { nodeIndices: true });

    if (fillStringAttributes) {
      let nodes = [];
      network.withBufferAccess(() => {
        nodes = Uint32Array.from(network.nodeIndices);
      }, { nodeIndices: true });
      console.log("Assigning categorical buckets...");
      const categoryCount = 8;
      const total = Math.max(1, nodes.length);
      for (let i = 0; i < nodes.length; i += 1) {
        const bucket = Math.min(categoryCount - 1, Math.floor((i / total) * categoryCount));
        const label = `category${bucket + 1}`;
        network.setNodeStringAttribute(categoryAttribute, nodes[i], label);
        network.setNodeStringAttribute(labelAttribute, nodes[i], `node-${i}`);
      }
      network.categorizeNodeAttribute(categoryAttribute, { sortOrder: 'frequency' });
    }
  }

  function seedGridPositions() {
    // Predefine node positions so we can disable layout and still render nicely.
    // Allocate visuals buffers in case they are not already present.
    network.defineNodeAttribute('_helios_visuals_position', AttributeType.Float, 3);
    network.withBufferAccess(() => {
      const pos = network.getNodeAttributeBuffer('_helios_visuals_position').view;

      const is3D = mode === '3d';
      let minX = Infinity; let maxX = -Infinity;
      let minY = Infinity; let maxY = -Infinity;
      let minZ = Infinity; let maxZ = -Infinity;

      if (is3D) {
        const side = Math.ceil(Math.cbrt(nodeCount));
        const spacing = 10;
        for (let i = 0; i < nodeCount; i += 1) {
          const z = Math.floor(i / (side * side));
          const rem = i - z * side * side;
          const y = Math.floor(rem / side);
          const x = rem - y * side;
          const offset = i * 3;
          pos[offset] = x * spacing;
          pos[offset + 1] = y * spacing;
          pos[offset + 2] = z * spacing;
          if (pos[offset] < minX) minX = pos[offset]; if (pos[offset] > maxX) maxX = pos[offset];
          if (pos[offset + 1] < minY) minY = pos[offset + 1]; if (pos[offset + 1] > maxY) maxY = pos[offset + 1];
          if (pos[offset + 2] < minZ) minZ = pos[offset + 2]; if (pos[offset + 2] > maxZ) maxZ = pos[offset + 2];
        }
      } else {
        const side = Math.ceil(Math.sqrt(nodeCount));
        const spacing = 8; // Keep density reasonable even with many nodes.
        for (let i = 0; i < nodeCount; i += 1) {
          const row = Math.floor(i / side);
          const col = i - row * side;
          const offset = i * 3;
          pos[offset] = col * spacing;
          pos[offset + 1] = row * spacing;
          pos[offset + 2] = 0;
          if (pos[offset] < minX) minX = pos[offset]; if (pos[offset] > maxX) maxX = pos[offset];
          if (pos[offset + 1] < minY) minY = pos[offset + 1]; if (pos[offset + 1] > maxY) maxY = pos[offset + 1];
          if (pos[offset + 2] < minZ) minZ = pos[offset + 2]; if (pos[offset + 2] > maxZ) maxZ = pos[offset + 2];
        }
      }

      // Center the cloud around the origin so 2D/3D views stay balanced.
      const centerX = (minX + maxX) / 2;
      const centerY = (minY + maxY) / 2;
      const centerZ = (minZ + maxZ) / 2;
      for (let i = 0; i < nodeCount; i += 1) {
        const offset = i * 3;
        pos[offset] -= centerX;
        pos[offset + 1] -= centerY;
        pos[offset + 2] -= centerZ;
      }
    });
  }

  // const edges = [];
  // const expectedDegree = 3;
  // const probability = expectedDegree / nodeCount;
  // for (let i = 0; i < nodeCount; i += 1) {
  //   for (let j = i + 1; j < nodeCount; j += 1) {
  //     if (Math.random() < probability) {
  //       edges.push([nodes[i], nodes[j]]);
  //     }
  //   }
  // }

  const is3D = resolveMode() === '3d';
  let datasetInfo = {
    name: dataset,
    requestedNodeCount: nodeCount,
    resolvedNodeCount: usingExportedUmapDataset ? (exportedUmapCase?.nodeCount ?? 0) : network.nodeCount,
    source: usingExportedUmapDataset ? 'exported' : 'generated',
    path: usingExportedUmapDataset ? (exportedUmapCase?.path ?? null) : null,
    label: usingExportedUmapDataset
      ? (exportedUmapCase?.label ?? null)
      : usingGridDataset
        ? `${dataset === 'grid3d' ? 'Grid3D' : 'Grid'} ${network.nodeCount}`
        : edgeExample ? (parallel ? 'Parallel edges' : 'Four edge styles') : `WS ${nodeCount}`,
  };
  let syntheticDataset = null;

  if (!usingExportedUmapDataset) {
    syntheticDataset = {
      name: dataset,
      model: edgeExample || usingGridDataset ? dataset : 'watts-strogatz',
      ...(edgeExample ? {} : usingGridDataset ? gridOptions : smallWorldOptions),
      summary: edgeExample ? { nodeCount: 8, edgeCount: network.edgeCount } : usingGridDataset
        ? {
            nodeCount: network.nodeCount,
            edgeCount: network.edgeCount,
            ...gridOptions,
          }
        : summarizeWattsStrogatzNetwork(network, smallWorldOptions),
    };
    window.__HELIOS_SYNTHETIC_DATASET__ = syntheticDataset;
    console.log(
      "Created a network with nodes:",
      network.nodeCount,
      "edges:",
      network.edgeCount,
      "shortcut edges:",
      syntheticDataset.summary?.shortcutEdges ?? null,
    );

    console.log("Filling edge attribute...");
    if (network.edgeCount > 0) {
      network.withBufferAccess(() => {
        const ids = network.edgeIndices;
        const edgeBuffer = network.getEdgeAttributeBuffer(edgeAttribute).view;
        for (const id of ids) {
          edgeBuffer[id] = Math.random();
        }
      }, { edgeIndices: true });
    }
  }

  console.log("Defining helios options...");
  const target = document.getElementById('app');
  const mode = resolveMode();
  const layoutType = edgeExample ? 'none' : resolveLayoutType();
  const usingUmapDataset = usingExportedUmapDataset;
  const startupOptions = resolveStartupOptions();
  const cameraOptions = resolveCameraOptions();
  let interpolationEnabled = resolveInterpolationEnabled();
  let interpolationDurationMs = resolveInterpolationDurationMs();
  let interpolationDurationMode = resolveInterpolationDurationMode();
  const edgeTransparency = resolveEdgeTransparencyMode();
  const forceNormalizationType = resolveGpuForceNormalizationType();
  const gpuForceLayoutOptions = {
    mode,
    center: [0, 0, 0],
    radius: 220 * Math.sqrt(nodeCount / 1000),
    depth: mode === '3d' ? 140 : 0,
    outputScale: 6.5,
    rotationDamping: 0.6,
    ...(usingUmapDataset
      ? {
          eta: 0.4,
          damping: 0.82,
          maxStep: 2.5,
          kRepulsion: 1,
          kAttraction: 1,
          kGravity: 0,
        }
      : {
          eta: 0.4,
          damping: 0.82,
          maxStep: 2.5,
          linkDistance: 1,
          kRepulsion: 1,
          kAttraction: 0.62,
          kGravity: 0.001,
        }),
    forceNormalizationType,
    ...(!usingUmapDataset && forceNormalizationType === 'strength'
      ? { edgeWeightAttribute: edgeAttribute }
      : {}),
  };
  const appParams = new URLSearchParams(window.location.search);
  // The interface of the app is the workspace of `helios-web/ui` with the `studio` preset: a rail, docks, a
  // canvas toolbar and the registered views. `?interface=<preset>` chooses another preset (`viewer`, `panels`,
  // `none` or a registered one), and `?interface=off` builds no interface at all.
  const interfaceParam = appParams.get('interface')?.trim().toLowerCase() || 'studio';
  const interfacePreset = interfaceParam === 'off' ? null : interfaceParam;
  const heliosOptions = {
    editing: appParams.get('editing') === '1',
    quickControls: { areaSelection: appParams.get('areaSelection') !== '0' },
    container: target,
    layout: layoutType === 'none'
      ? { type: 'static', options: { bounds: [-500, -500, 500, 500] } }
      : isGpuForceLayoutType(layoutType)
        ? {
            type: 'gpu-force',
            options: gpuForceLayoutOptions,
          }
      : layoutType === 'd3force3d'
        ? {
            type: 'd3force3d',
            options: {
              settings: {
                use2D: mode !== '3d',
              },
            },
          }
        : {
            type: 'worker',
            options: {
              layout: layoutType,
              mode,
              center: [0, 0, 0],
              radius: 220*Math.sqrt(nodeCount/1000),
              depth: mode === '3d' ? 140 : 0,
              // Slightly stronger forces for the demo; tweak via query params if needed.
              kRepulsion: 3,
              kAttraction: 0.003,
              kGravity: 0.0008,
              repulsionStrategy: 'barnes-hut',
              negativesPerNode: 64,
              negativeSampling: true,
            },
          },
    mode,
    projection: 'perspective',
    transparencyModeEdges: edgeTransparency,
    interpolation: {
      enabled: interpolationEnabled,
      mode: 'gpu',
      durationMode: interpolationDurationMode,
      fixedDurationMs: interpolationDurationMs,
      durationMs: interpolationDurationMs,
      adaptiveDuration: interpolationDurationMode === 'adaptive',
      adaptiveDurationSamples: DEFAULT_ADAPTIVE_DURATION_SAMPLES,
      adaptiveDurationWindowMs: DEFAULT_ADAPTIVE_DURATION_WINDOW_MS,
      easing: 'linear',
      smoothing: 6,
      minDisplacementRatio: 0.0005,
    },
    debug: DEBUG_CONFIG,
    // The engine loads the code of the interface only when one is asked for.
    // The studio keeps the sessions of this browser as its documents: the list of workspaces at the top of the
    // rail, a save state, "Save workspace" and the offer to resume an earlier visit. `&documents=0` turns that
    // off, and so does `session=0`, since there is no session then.
    // `&debugPanel=1` adds the Diagnostics of the Workspace panel.
    ui: interfacePreset
      ? {
        preset: interfacePreset,
        examples: WORKSPACE_EXAMPLES,
        capabilities: { debug: resolveDebugPanelEnabled() },
        ...(appParams.get('documents') === '0' ? { documents: false } : {}),
      }
      : false,
    fileDrop: true,
    networkSource: {
      name: datasetInfo?.label ?? datasetInfo?.name ?? 'network',
      baseName: datasetInfo?.label ?? datasetInfo?.name ?? 'network',
      format: usingExportedUmapDataset ? 'zxnet' : null,
    },
    // Warm up mapper application so first render is quick on large graphs.
    // prewarm: true,
  };
  if (edgeExample) heliosOptions.cameraControls = { autoFit: false };
  if (startupOptions !== undefined) {
    heliosOptions.startup = startupOptions;
  }
  if (cameraOptions !== undefined) {
    heliosOptions.camera = cameraOptions;
  }
  const sessionOptions = resolveSessionOptions();
  if (sessionOptions === false) {
    heliosOptions.storage = false;
  } else {
    Object.assign(heliosOptions, resolvePersistenceOptions(datasetInfo?.label ?? datasetInfo?.name ?? 'network'));
  }
  const rendererPreference = resolveRendererPreference();
  if (rendererPreference) {
    heliosOptions.renderer = rendererPreference;
  }
  heliosOptions.session = sessionOptions;

  if (layoutType === 'none' && !usingExportedUmapDataset && !edgeExample) {
    console.log("No layout selected, seeding grid positions...");
    seedGridPositions();
  }
  
  console.log("Creating helios-web instance...");
  const helios = new Helios(network, heliosOptions);
  window.__helios = helios;
  demoStartupOverlay?.remove?.();

  console.log("Waiting for helios to be ready...");
  await helios.ready;
  if (edgeExample) {
    const styles = { peer: 'solid', tentative: 'dashed', dependency: 'arrow', 'proposed dependency': 'dashed-arrow' };
    const categories = network.getEdgeAttributeCategoryDictionary('relationship').entries;
    helios.edgeMapper.channel('decoration').from('relationship')
      .categorical(categories.map(({ id }) => id), categories.map(({ label }) => styles[label] ?? 'solid')).done();
    const shapes = { anchor: 'circle', hub: 'square', branch: 'diamond', junction: 'triangle',
      bridge: 'cross', leaf: 'star', terminal: 'wye' };
    const roles = network.getNodeAttributeCategoryDictionary('role').entries;
    helios.nodeMapper.channel('shape').from('role')
      .categorical(roles.map(({ id }) => id), roles.map(({ label }) => shapes[label])).done();
    const params = new URLSearchParams(window.location.search);
    const head = params.get('arrowHead');
    if (Helios.EDGE_ARROW_HEADS.includes(head)) helios.edgeArrowHead(head);
    const scale = params.get('arrowScale');
    if (scale?.trim() && Number.isFinite(Number(scale)) && Number(scale) >= 0) helios.edgeArrowScale(Number(scale));
    helios.enableEdgePicking({ resolutionScale: 1 });
    if (loops) helios.edgeSelfLoops(true);
    if (parallel) helios.edgeRouting(new URLSearchParams(location.search).get('routing') ?? 'offset');
    helios.nodeSizeBase(parallel ? 22 : 12).nodeSizeScale(0).edgeWidthBase(2).edgeWidthScale(0);
    helios.requestFrameNetwork({ paddingPx: 70, animate: false });
  }
  if (new URLSearchParams(window.location.search).get('nodeShape') === 'by-id') {
    helios.nodeShape('by-id');
    if (edgeExample) helios.nodeMapper.channel('shape').constant('by-id').done();
  }
  window.__snapshotDelegatePositions = () => helios.snapshotDelegatePositions();
  window.__syncDelegatePositionsToNetwork = () => helios.syncDelegatePositionsToNetwork();

  console.log("Helios is ready!");

  // The engine made the interface for the `ui` option above.
  await helios.ui?.ready;
  window.__heliosUI = helios.ui ?? null;

  helios.on(EVENTS.NETWORK_REPLACED, () => {
    helios.requestFrameNetwork?.({ paddingPx: 24 });
  });
  

  console.log("Misc diagnostics...");
  const activeNetwork = helios.network;
  const rendererType = helios.renderer?.device?.type ?? helios.renderer?.constructor?.name ?? 'unknown';
  diagnostics.ready = true;
  diagnostics.renderer = rendererType;
  diagnostics.dataset = dataset;
  diagnostics.nodeCount = activeNetwork?.nodeCount ?? nodeCount;
  diagnostics.edgeCount = activeNetwork?.edgeCount ?? 0;
  diagnostics.datasetInfo = datasetInfo;
  window.__HELIOS_DIAGNOSTICS__ = diagnostics;
  window.__HELIOS_DATASET_INFO__ = datasetInfo;
  window.__helios = helios;
  console.log("Done! Helios instance is available as window.__helios", helios);
}

bootstrap().catch((error) => {
  console.error('Failed to bootstrap Helios', error);
  const message = error?.message ?? String(error);
  const alert = document.createElement('p');
  alert.setAttribute('role', 'alert');
  alert.textContent = `Helios could not start. ${message}`;
  (document.getElementById('app') ?? document.body).replaceChildren(alert);
  window.__HELIOS_DIAGNOSTICS__ = {
    ready: false,
    error: message,
  };
});
