export const SCHEMA_VERSION = 1;
export const CHECKPOINT = '4ea4d49d811ef8ab78b5211b64fd5a223c9ec0bc';
export const CASES = Object.freeze({
  nodes3d: { mode: '3d', edgesPerNode: 0, transparency: 'alpha', density: false, labels: false, shaded: true, ao: false },
  edges3d: { mode: '3d', edgesPerNode: 2, transparency: 'alpha', density: false, labels: false, shaded: true, ao: false },
  additive2d: { mode: '2d', edgesPerNode: 2, transparency: 'additive', density: false, labels: false, shaded: false, ao: false },
  discarded2d: { mode: '2d', edgesPerNode: 2, transparency: 'alpha', density: false, labels: false, shaded: false, ao: false, hiddenFraction: 0.9 },
  discardedWeighted2d: { mode: '2d', edgesPerNode: 2, transparency: 'weighted', density: false, labels: false, shaded: false, ao: false, hiddenFraction: 0.9 },
  discardedAO3d: { mode: '3d', edgesPerNode: 2, transparency: 'weighted', density: false, labels: false, shaded: true, ao: true, aoEdges: true, hiddenFraction: 0.9 },
  discardedAdvanced3d: { mode: '3d', edgesPerNode: 2, transparency: 'weighted', density: true, labels: true, shaded: true, ao: true, aoEdges: true, hiddenFraction: 0.9 },
  moderateDiscard3d: { mode: '3d', edgesPerNode: 2, transparency: 'alpha', density: false, labels: false, shaded: true, ao: false, hiddenFraction: 0.2 },
  sharedAO3d: { mode: '3d', edgesPerNode: 2, transparency: 'weighted', density: false, labels: false, shaded: true, ao: true, aoEdges: true },
  labelKernel2d: { mode: '2d', edgesPerNode: 0, transparency: 'alpha', density: false, labels: false, shaded: false, ao: false, labelKernel: true },
  labelKernel3d: { mode: '3d', edgesPerNode: 0, transparency: 'alpha', density: false, labels: false, shaded: true, ao: false, labelKernel: true },
  labelKernelStates3d: { mode: '3d', edgesPerNode: 0, transparency: 'alpha', density: false, labels: false, shaded: true, ao: false, labelKernel: true, labelStates: true },
  labels3d: { mode: '3d', edgesPerNode: 0, transparency: 'alpha', density: false, labels: true, shaded: true, ao: false },
  stateSingle2d: { mode: '2d', edgesPerNode: 0, transparency: 'alpha', density: false, labels: false, shaded: false, ao: false, mutation: 'states', stateFraction: 0, camera: 'fixed' },
  statePercent2d: { mode: '2d', edgesPerNode: 0, transparency: 'alpha', density: false, labels: false, shaded: false, ao: false, mutation: 'states', stateFraction: 0.01, camera: 'fixed' },
  stateAll2d: { mode: '2d', edgesPerNode: 0, transparency: 'alpha', density: false, labels: false, shaded: false, ao: false, mutation: 'states', stateFraction: 1, camera: 'fixed' },
  advancedState3d: { mode: '3d', edgesPerNode: 2, transparency: 'weighted', density: true, labels: true, shaded: true, ao: true, mutation: 'states', stateFraction: 0, camera: 'fixed' },
  sourceColors2d: { mode: '2d', edgesPerNode: 2, transparency: 'alpha', density: false, labels: false, shaded: false, ao: false, mutation: 'sourceColors', camera: 'fixed' },
  variantsCold2d: { mode: '2d', edgesPerNode: 2, transparency: 'alpha', density: false, labels: false, shaded: false, ao: false, shaderExperiment: true, shaderPrewarm: false, camera: 'fixed' },
  variantsWarm2d: { mode: '2d', edgesPerNode: 2, transparency: 'alpha', density: false, labels: false, shaded: false, ao: false, shaderExperiment: true, shaderPrewarm: true, camera: 'fixed' },
  variantsCold3d: { mode: '3d', edgesPerNode: 2, transparency: 'weighted', density: false, labels: false, shaded: true, ao: true, shaderExperiment: true, shaderPrewarm: false, camera: 'fixed' },
  variantsWarm3d: { mode: '3d', edgesPerNode: 2, transparency: 'weighted', density: false, labels: false, shaded: true, ao: true, shaderExperiment: true, shaderPrewarm: true, camera: 'fixed' },
  nodes2d: { mode: '2d', edgesPerNode: 0, transparency: 'alpha', density: false, labels: false, shaded: false, ao: false },
  nodesShaded2d: { mode: '2d', edgesPerNode: 0, transparency: 'alpha', density: false, labels: false, shaded: true, ao: false },
  advanced2d: { mode: '2d', edgesPerNode: 2, transparency: 'weighted', density: true, labels: true, shaded: true, ao: false },
  positionUpdates2d: { mode: '2d', edgesPerNode: 0, transparency: 'alpha', density: false, labels: false, shaded: false, ao: false, mutation: 'positions', camera: 'fixed' },
  advancedPositionUpdates3d: { mode: '3d', edgesPerNode: 2, transparency: 'weighted', density: true, labels: true, shaded: true, ao: true, mutation: 'positions', camera: 'fixed' },
  edges2d: { mode: '2d', edgesPerNode: 2, transparency: 'alpha', density: false, labels: false, shaded: false, ao: false },
  weightedColors3d: { mode: '3d', edgesPerNode: 2, transparency: 'weighted', density: false, labels: false, shaded: true, ao: false, mutation: 'colors', camera: 'fixed' },
  weightedFilters3d: { mode: '3d', edgesPerNode: 2, transparency: 'weighted', density: false, labels: false, shaded: true, ao: false, mutation: 'filters', camera: 'fixed' },
  weighted2d: { mode: '2d', edgesPerNode: 2, transparency: 'weighted', density: false, labels: false, shaded: false, ao: false },
  weighted3d: { mode: '3d', edgesPerNode: 2, transparency: 'weighted', density: false, labels: false, shaded: true, ao: false },
  picking2d: { mode: '2d', edgesPerNode: 2, transparency: 'alpha', density: false, labels: false, shaded: false, ao: false, picking: true },
  picking3d: { mode: '3d', edgesPerNode: 2, transparency: 'weighted', density: false, labels: false, shaded: true, ao: false, picking: true },
  advancedPicking3d: { mode: '3d', edgesPerNode: 2, transparency: 'weighted', density: true, labels: true, shaded: true, ao: true, picking: true },
  density2d: { mode: '2d', edgesPerNode: 0, transparency: 'alpha', density: true, labels: false, shaded: false, ao: false },
  densityProperty2d: { mode: '2d', edgesPerNode: 0, transparency: 'alpha', density: true, labels: false, shaded: false, ao: false, mutation: 'property' },
  densityFocus2d: { mode: '2d', edgesPerNode: 0, transparency: 'alpha', density: true, labels: false, shaded: false, ao: false, mutation: 'focus' },
  densityStyle2d: { mode: '2d', edgesPerNode: 0, transparency: 'alpha', density: true, labels: false, shaded: false, ao: false, mutation: 'style', camera: 'fixed' },
  densityRatioStyle2d: { mode: '2d', edgesPerNode: 0, transparency: 'alpha', density: true, labels: false, shaded: false, ao: false, mutation: 'style', camera: 'fixed', logRatio: true },
  labels2d: { mode: '2d', edgesPerNode: 0, transparency: 'alpha', density: false, labels: true, shaded: false, ao: false },
  aoNodes3d: { mode: '3d', edgesPerNode: 0, transparency: 'alpha', density: false, labels: false, shaded: true, ao: true },
  ao3d: { mode: '3d', edgesPerNode: 2, transparency: 'weighted', density: false, labels: false, shaded: true, ao: true },
  advanced3d: { mode: '3d', edgesPerNode: 2, transparency: 'weighted', density: true, labels: true, shaded: true, ao: true },
  advancedStyle3d: { mode: '3d', edgesPerNode: 2, transparency: 'weighted', density: true, labels: true, shaded: true, ao: true, mutation: 'style', camera: 'fixed' },
});

// Stateless generation makes graph contents independent of chunk size.
export function hash32(value) {
  let x = value >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
  return (x ^ (x >>> 15)) >>> 0;
}

export function coordinate(id, axis, seed) {
  return (hash32(id ^ hash32(seed + axis)) / 4294967296 - 0.5) * (axis === 2 ? 240 : 480);
}

export function fillEdgeChunk(target, start, count, nodes, edgesPerNode) {
  for (let j = 0; j < count; j += 1) {
    const index = start + j;
    const from = Math.floor(index / edgesPerNode);
    const stride = index % edgesPerNode === 0 ? 1 : 31;
    target[j * 2] = from;
    target[j * 2 + 1] = (from + stride) % nodes;
  }
  return target.subarray(0, count * 2);
}

export function summarize(values) {
  if (!values.length || values.some((v) => !Number.isFinite(v) || v < 0)) {
    throw new Error('Measurements must contain finite, nonnegative values');
  }
  const sorted = [...values].sort((a, b) => a - b);
  const percentile = (q) => sorted[Math.ceil(q * sorted.length) - 1];
  return { count: values.length, mean: values.reduce((a, b) => a + b, 0) / values.length,
    p50: percentile(0.5), p95: percentile(0.95), min: sorted[0], max: sorted.at(-1) };
}

export function parseOptions(args) {
  const options = { baseline: CHECKPOINT, candidate: 'WORKTREE', suite: 'smoke', renderer: 'webgpu',
    repetitions: 3, frames: 120, warmup: 30, width: 1280, height: 720, dpr: 1, seed: 1212501065,
    timeout: 240000, channel: 'chrome', headed: true, diagnostics: false, gpuTiming: false, profile: false, settleLabels: false, discardOracle: false, experiment: 'none', edgeGeometry: 'quad', nodeShape: 'circle', candidateNodeShape: null, edgeDecoration: 'solid', candidateEdgeDecoration: null, output: null };
  const boolean = new Set(['headed', 'diagnostics', 'gpuTiming', 'profile', 'settleLabels', 'discardOracle']);
  const numeric = new Set(['repetitions', 'frames', 'warmup', 'width', 'height', 'dpr', 'seed', 'timeout']);
  const known = new Set([...Object.keys(options), 'nodes', 'cases', 'help']);
  for (let i = 0; i < args.length; i += 1) {
    const key = args[i].replace(/^--/, '');
    if (!args[i].startsWith('--') || !known.has(key)) throw new Error(`Unknown option: ${args[i]}`);
    if (key === 'help') return { help: true };
    const value = args[++i];
    if (value == null || value.startsWith('--')) throw new Error(`Missing value for --${key}`);
    if (boolean.has(key)) {
      if (!['true', 'false'].includes(value)) throw new Error(`--${key} expects true or false`);
      options[key] = value === 'true';
    } else options[key] = numeric.has(key) ? Number(value) : value;
  }
  if (!['none', 'discard-vertex', 'edge-frames', 'label-atomics'].includes(options.experiment)) throw new Error('Unknown experiment');
  if (!['circle', 'square', 'diamond', 'triangle', 'cross', 'star', 'wye', 'by-id', 'mapped'].includes(options.nodeShape)) throw new Error('Invalid nodeShape');
  if (options.candidateNodeShape != null && options.candidateNodeShape !== 'mapped') throw new Error('Invalid candidateNodeShape');
  const decorations = ['solid', 'dashed', 'arrow', 'dashed-arrow', 'by-id', 'state-bits'];
  if (!decorations.includes(options.edgeDecoration)) throw new Error('Invalid edgeDecoration');
  if (options.candidateEdgeDecoration != null && !decorations.includes(options.candidateEdgeDecoration)) {
    throw new Error('Invalid candidateEdgeDecoration');
  }
  if (!['line', 'quad'].includes(options.edgeGeometry)) throw new Error('Invalid edgeGeometry');
  if (options.renderer !== 'webgpu' && ['edge-frames', 'label-atomics'].includes(options.experiment)) throw new Error('This experiment requires WebGPU');
  if (options.discardOracle && (options.renderer !== 'webgpu' || options.experiment !== 'discard-vertex')) throw new Error('Discard oracle requires the WebGPU discard-vertex experiment');
  if (!['smoke', 'scale', 'capacity'].includes(options.suite)) throw new Error('suite must be smoke, scale, or capacity');
  if (!['webgpu', 'webgl'].includes(options.renderer)) throw new Error('renderer must be webgpu or webgl');
  for (const key of numeric) {
    const min = key === 'seed' ? 0 : 1;
    if (!Number.isSafeInteger(options[key]) || options[key] < min) throw new Error(`Invalid --${key}`);
  }
  options.nodes = options.nodes ? options.nodes.split(',').map(Number)
    : options.suite === 'smoke' ? [10000] : options.suite === 'scale' ? [100000, 1000000, 2000000] : [5000000];
  if (!options.nodes.length || options.nodes.some((n) => !Number.isSafeInteger(n) || n < 32 || n > 10000000)) {
    throw new Error('nodes must be a comma-separated list of integers between 32 and 10000000');
  }
  options.cases = options.cases ? options.cases.split(',')
    : Object.keys(CASES).filter(name => options.renderer === 'webgpu' || !CASES[name].labelKernel);
  if (!options.cases.length || options.cases.some((name) => !Object.hasOwn(CASES, name))) throw new Error('Unknown benchmark case');
  if (options.renderer !== 'webgpu' && options.cases.some(name => CASES[name].labelKernel)) throw new Error('Label-kernel cases require WebGPU');
  if (new Set(options.cases).size !== options.cases.length || new Set(options.nodes).size !== options.nodes.length) {
    throw new Error('Duplicate cases or node counts');
  }
  if (options.candidate.startsWith('-') || options.baseline.startsWith('-')) throw new Error('Invalid revision');
  if (options.seed > 0xffffffff) throw new Error('seed must fit uint32');
  if (options.frames < 2) throw new Error('At least two measured frames are required');
  return options;
}

export function comparePair(baseline, candidate) {
  if (baseline?.status !== 'ok' || candidate?.status !== 'ok') {
    return { comparable: false, reason: 'Both runs must succeed; failed or unsupported runs are not speedups.' };
  }
  if (JSON.stringify(baseline.contract) !== JSON.stringify(candidate.contract)) {
    return { comparable: false, reason: 'Effective workload/backend/quality contracts differ.' };
  }
  if (baseline.contract.picking && (baseline.raw?.pickResults?.length !== baseline.contract.frames
    || JSON.stringify(baseline.raw?.pickResults) !== JSON.stringify(candidate.raw?.pickResults))) {
    return { comparable: false, reason: 'Scripted picking IDs, depths, coordinates, or request counts differ.' };
  }
  if (baseline.contract.mutation === 'states' && (baseline.raw?.mutationStates?.length !== baseline.contract.frames
    || JSON.stringify(baseline.raw?.mutationStates) !== JSON.stringify(candidate.raw?.mutationStates))) {
    return { comparable: false, reason: 'State mutation counts, rows, or values differ.' };
  }
  if (baseline.contract.labelKernel && (baseline.raw?.labelKernelTrace?.length !== baseline.contract.frames
    || JSON.stringify(baseline.raw?.labelKernelTrace) !== JSON.stringify(candidate.raw?.labelKernelTrace))) {
    return { comparable: false, reason: 'GPU label candidates differ.' };
  }
  const change = (name, percentile) => baseline.metrics[name]?.[percentile] > 0
    ? (candidate.metrics[name][percentile] / baseline.metrics[name][percentile] - 1) * 100 : null;
  const before = baseline.metrics.renderIntervalMs.p95;
  const after = candidate.metrics.renderIntervalMs.p95;
  return { comparable: true, p95IntervalChangePercent: before > 0 ? (after / before - 1) * 100 : null,
    completedWindowChangePercent: baseline.metrics.completedWindowMsPerFrame > 0
      ? (candidate.metrics.completedWindowMsPerFrame / baseline.metrics.completedWindowMsPerFrame - 1) * 100 : null,
    cpuSubmissionChangePercent: baseline.metrics.cpuSubmissionMs.p50 > 0
      ? (candidate.metrics.cpuSubmissionMs.p50 / baseline.metrics.cpuSubmissionMs.p50 - 1) * 100 : null,
    pickingRequestP50ChangePercent: change('pickRequestMs', 'p50'),
    pickingRequestP95ChangePercent: change('pickRequestMs', 'p95'),
    pickingReadbackP50ChangePercent: change('pickReadbackMs', 'p50'),
    labelKernelP50ChangePercent: change('labelKernelMs', 'p50'),
    trackingSubmitP50ChangePercent: change('trackingSubmitMs', 'p50') };
}
