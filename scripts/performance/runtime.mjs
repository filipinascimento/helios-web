import { WebGpuLabelCandidateReducer } from '@helios-benchmark-internal/labels/WebGpuLabelCandidateReducer.js';
import { experimentProfile } from './experiments/profile.mjs';
import { readLabelCaptureState, waitForStableLabels } from './label-settle.mjs';
import { compareDiscardShaders } from './discard-oracle.mjs';
import { weightedGpuTiming } from './gpu-timing.mjs';
import HeliosNetwork, { AttributeType } from 'helios-network';
import { Helios, Mapper } from '@helios-benchmark-source';
import { CASES, coordinate, fillEdgeChunk, summarize } from './core.mjs';

const now = () => performance.now();
const assert = (condition, message) => { if (!condition) throw new Error(message); };
window.runDiscardOracle = () => compareDiscardShaders(window.__helios, WebGpuLabelCandidateReducer);

function diagnostics(device, density, graph) {
  const counts = { densitySplatPasses: 0, densityWeightUploads: 0, densityWeightUploadBytes: 0,
    buildDifferenceComputed: 0, buildLogRatioComputed: 0 };
  const restore = [];
  const densityComputeMs = [];
  const wrap = (object, name, bytes) => {
    if (!object || typeof object[name] !== 'function') return;
    const original = object[name];
    object[name] = function (...args) {
      counts[name] = (counts[name] ?? 0) + 1;
      if (bytes) counts[`${name}Bytes`] = (counts[`${name}Bytes`] ?? 0) + bytes(args);
      return original.apply(this, args);
    };
    restore.push(() => { object[name] = original; });
  };
  if (device.device) {
    const gpu = device.device;
    wrap(gpu, 'createBuffer', (args) => {
      counts.mappedAtCreationBytes = (counts.mappedAtCreationBytes ?? 0) + (args[0].mappedAtCreation ? args[0].size : 0);
      return args[0].size;
    });
    for (const name of ['createTexture', 'createBindGroup', 'createRenderPipeline', 'createComputePipeline']) wrap(gpu, name);
    wrap(globalThis.GPUTexture?.prototype, 'createView');
    wrap(globalThis.GPUBuffer?.prototype, 'mapAsync');
    wrap(gpu.queue, 'submit');
    wrap(gpu.queue, 'writeBuffer', (args) => {
      const elementBytes = args[2]?.BYTES_PER_ELEMENT ?? 1;
      const bytes = args[4] == null ? args[2].byteLength - (args[3] ?? 0) * elementBytes : args[4] * elementBytes;
      if (/^Density (node weights|log-ratio .* weights):/.test(args[0]?.label ?? '')) {
        counts.densityWeightUploads = (counts.densityWeightUploads ?? 0) + 1;
        counts.densityWeightUploadBytes = (counts.densityWeightUploadBytes ?? 0) + bytes;
      }
      return bytes;
    });
  } else {
    for (const name of ['texImage2D', 'texSubImage2D']) {
      // Count supplied typed-array bytes, not physical driver allocations.
      wrap(device.gl, name, (args) => ArrayBuffer.isView(args[8]) ? args[8].byteLength : 0);
    }
    for (const name of ['bufferData', 'bufferSubData', 'drawArraysInstanced', 'drawElementsInstanced']) wrap(device.gl, name);
    if (graph?.uploadTexture2D) {
      const upload = graph.uploadTexture2D;
      graph.uploadTexture2D = function (...args) {
        const beforeImages = counts.texImage2D ?? 0;
        const beforeSubimages = counts.texSubImage2D ?? 0;
        const result = upload.apply(this, args);
        counts.graphTextureUploadCalls = (counts.graphTextureUploadCalls ?? 0) + 1;
        counts.graphTextureRedefinitions = (counts.graphTextureRedefinitions ?? 0) + (counts.texImage2D ?? 0) - beforeImages;
        counts.graphTextureSubimageCalls = (counts.graphTextureSubimageCalls ?? 0) + (counts.texSubImage2D ?? 0) - beforeSubimages;
        return result;
      };
      restore.push(() => { graph.uploadTexture2D = upload; });
    }
    if (graph?._packTextureUpload) {
      const pack = graph._packTextureUpload;
      graph._packTextureUpload = function (view, length) {
        counts.graphTexturePackedSourceBytes = (counts.graphTexturePackedSourceBytes ?? 0)
          + Math.min(view.length, length) * view.BYTES_PER_ELEMENT;
        counts.graphTextureZeroedBytes = (counts.graphTextureZeroedBytes ?? 0) + length * view.BYTES_PER_ELEMENT;
        return pack.call(this, view, length);
      };
      restore.push(() => { graph._packTextureUpload = pack; });
    }
  }
  if (density) {
    for (const name of ['renderWebGLSplatPass', 'renderWebGPUSplatPass']) {
      const original = density[name];
      density[name] = function (...args) {
        const result = original.apply(this, args);
        // Older revisions return undefined after a draw; cached passes return false.
        if (result !== false) counts.densitySplatPasses = (counts.densitySplatPasses ?? 0) + 1;
        return result;
      };
      restore.push(() => { density[name] = original; });
    }
    for (const name of ['buildDifferenceComputed', 'buildLogRatioComputed']) wrap(density, name);
    const compute = density.computeWeightsUnsafe;
    density.computeWeightsUnsafe = function (...args) {
      const start = now();
      try { return compute.apply(this, args); }
      finally { densityComputeMs.push(now() - start); }
    };
    restore.push(() => { density.computeWeightsUnsafe = compute; });
    if (device.gl) {
      const upload = density.uploadWebGLFloatTexture;
      density.uploadWebGLFloatTexture = function (...args) {
        if (['nodeWeightsTex', 'numeratorWeightsTex', 'denominatorWeightsTex']
          .some((key) => this.webgl[key] === args[1])) {
          counts.densityWeightUploads = (counts.densityWeightUploads ?? 0) + 1;
          counts.densityWeightUploadBytes = (counts.densityWeightUploadBytes ?? 0) + args[2].byteLength;
        }
        return upload.apply(this, args);
      };
      restore.push(() => { density.uploadWebGLFloatTexture = upload; });
    }
  }
  return { counts, densityComputeMs, restore: () => restore.forEach((fn) => fn()) };
}

function effectiveContract(helios, config, scenario) {
  const device = helios.renderer.device;
  const labelBackend = scenario.labels
    ? helios.getBehavior('labels').getDiagnostics({ includeHistory: false })?.async?.reducerBackend
    : null;
  const contract = {
    nodeShape: helios.renderer.graphLayer?.renderNodeShape ?? helios.nodeShape?.() ?? 'circle',
    edgeDecoration: helios.edgeDecoration?.() ?? 'solid',
    nodes: helios.network.nodeCount, edges: helios.network.edgeCount, seed: config.seed,
    labelKernel: scenario.labelKernel === true, hiddenFraction: scenario.hiddenFraction ?? 0, labelStates: scenario.labelStates === true,
    labelKernelTiming: scenario.labelKernel ? 'queue drained before request; includes bounded readback and decode' : null,
    aoEdges: helios.ambientOcclusionEdges(), profile: config.profile,
    scenario: config.case, mode: helios.renderer.camera.mode, backend: device.type,
    width: innerWidth, height: innerHeight, dpr: devicePixelRatio,
    canvasWidth: helios.layers.canvas.width, canvasHeight: helios.layers.canvas.height,
    transparency: helios.edgeTransparencyMode(), weightedSupported: scenario.transparency === 'weighted' ? helios.renderer.graphLayer.weightedSupported : null, edgeFast: helios.edgeFastRendering(),
    adaptiveEdges: helios.edgeAdaptiveQualityEnabled(), density: helios.densityEnabled(),
    labels: helios.labels().mode, shaded: helios.shadedEnabled(), ao: helios.ambientOcclusionEnabled(),
    labelBackend,
    edgeRendering: helios.renderer.graphLayer.edgeRenderingMode,
    sampleCount: device.sampleCount ?? null, supersampling: helios.options.supersampling,
    frames: config.frames, warmup: config.warmup, diagnostics: config.diagnostics, gpuTiming: config.gpuTiming,
    settleMs: 1500, labelReadinessTimeoutMs: 15000, ui: false,
    finalLabelCapture: config.settleLabels ? 'idle and unchanged for 500ms; 70s timeout' : 'nonempty',
    layout: 'static', labelBudget: helios.labels().maxVisible,
    cameraTrace: scenario.camera ?? 'moving',
    picking: scenario.picking ? { requestsPerFrame: 1,
      node: Boolean(helios.attributeTracker.nodeAttribute), edge: Boolean(helios.attributeTracker.edgeAttribute),
      trackDepth: helios.attributeTracker.options.trackDepth,
      resolutionScale: helios.attributeTracker.options.resolutionScale,
      automaticUpdates: helios.scheduler.attributeUpdateConfig.autoUpdate,
      labelDrivenExtraRenders: scenario.labels ? 'allowed-and-counted' : 'none',
      path: 'renderAttributeTracking then tracker.pick' } : null,
    stateMutation: scenario.mutation === 'states' ? {
      nodeCount: Math.max(1, Math.floor(config.nodes * scenario.stateFraction)),
      edgeCount: scenario.edgesPerNode ? Math.max(1, Math.floor(config.nodes * scenario.edgesPerNode * scenario.stateFraction)) : 0,
      bit: 8, nodeStyle: helios.nodeStateStyle(3), edgeStyle: helios.edgeStateStyle(3),
    } : null,
    sourceChannels: scenario.mutation === 'sourceColors' ? {
      node: Object.fromEntries(['color', 'size'].map((name) => [name, helios.behavior.mappers.getSerializedChannelConfig('node', name)])),
      edge: Object.fromEntries(['color', 'width', 'opacity', 'endpointSize'].map((name) => [name, helios.behavior.mappers.getSerializedChannelConfig('edge', name)])),
    } : null,
    mutation: scenario.mutation ?? 'none', mutationEveryFrames: ['style', 'positions', 'colors', 'states', 'sourceColors'].includes(scenario.mutation) ? 1 : (scenario.mutation ? 8 : null),
    densitySettings: helios.density(), labelSettings: helios.labels(),
    aoMode: helios.ambientOcclusionMode(), aoQuality: helios.ambientOcclusionQuality(),
    nodeSizeBase: helios.nodeSizeBase(), nodeSizeScale: helios.nodeSizeScale(),
    edgeWidthBase: helios.edgeWidthBase(), edgeWidthScale: helios.edgeWidthScale(),
    edgeOpacityBase: helios.edgeOpacityBase(), edgeOpacityScale: helios.edgeOpacityScale(),
  };
  assert(contract.backend === (config.renderer === 'webgpu' ? 'webgpu' : 'webgl2'), 'Backend fallback is forbidden');
  assert(contract.nodes === config.nodes && contract.edges === config.nodes * scenario.edgesPerNode,
    `Graph count mismatch: requested ${config.nodes}/${config.nodes * scenario.edgesPerNode}, got ${contract.nodes}/${contract.edges}`);
  assert(contract.mode === scenario.mode && contract.transparency === scenario.transparency, 'Rendering mode mismatch');
  if (scenario.hiddenFraction) {
    assert(helios.renderer.graphLayer.nodeStateScale[15] > 0.5 && helios.renderer.graphLayer.edgeStateScale[15] > 0.5, 'Discard state styling not enabled');
  }
  assert(contract.edgeRendering === config.edgeGeometry, 'Geometry mode changed');
  assert(!contract.edgeFast && !contract.adaptiveEdges, 'Adaptive or fast edges unexpectedly enabled');
  assert(scenario.transparency !== 'weighted' || contract.weightedSupported === true, 'Weighted transparency fallback is forbidden');
  assert(contract.density === scenario.density && contract.shaded === scenario.shaded && contract.ao === scenario.ao, 'Feature mismatch');
  assert(contract.labels === (scenario.labels ? 'auto' : 'off'), 'Label mode mismatch');
  assert(!scenario.labels || contract.labelBudget === 120, 'Label budget mismatch');
  assert(!scenario.picking || (contract.picking.node && contract.picking.edge && contract.picking.trackDepth
    && contract.picking.resolutionScale === 1 && !contract.picking.automaticUpdates), 'Picking settings mismatch');
  assert(!scenario.labels || config.renderer !== 'webgpu' || labelBackend === 'webgpu', 'WebGPU label reduction fell back to CPU');
  assert(contract.dpr === config.dpr, 'DPR mismatch');
  return contract;
}

async function drain(device) {
  const start = now();
  if (device.device) await device.device.queue.onSubmittedWorkDone();
  else device.gl.finish();
  return now() - start;
}

window.runBenchmark = async (config) => {
  const scenario = CASES[config.case];
  const startup = now();
  let adapter = null;
  if (config.renderer === 'webgpu') {
    adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) return { status: 'unsupported', reason: 'No WebGPU adapter available' };
    // Conservative known lower bound only; allocation failure remains a failed run.
    const largestKnownAttribute = Math.max(config.nodes * 16, config.nodes * scenario.edgesPerNode * 32);
    if (largestKnownAttribute > adapter.limits.maxStorageBufferBindingSize) {
      return { status: 'unsupported', reason: 'Known graph attribute exceeds adapter storage binding limit',
        largestKnownAttribute, limit: adapter.limits.maxStorageBufferBindingSize };
    }
  }
  const network = await HeliosNetwork.create({ directed: false, initialNodes: 0,
    initialEdges: Math.max(1, config.nodes * scenario.edgesPerNode) });
  for (let start = 0; start < config.nodes; start += 65536) {
    network.addNodes(Math.min(65536, config.nodes - start));
  }
  const edgeCount = config.nodes * scenario.edgesPerNode;
  const edgeChunk = new Uint32Array(65536 * 2);
  for (let start = 0; start < edgeCount; start += 65536) {
    network.addEdges(fillEdgeChunk(edgeChunk, start, Math.min(65536, edgeCount - start), config.nodes, scenario.edgesPerNode));
  }
  for (const [name, dimensions] of [['_helios_visuals_position', 3], ['_helios_visuals_color', 4],
    ['_helios_visuals_size', 1], ['benchmark_weight', 1]]) {
    network.defineNodeAttribute(name, AttributeType.Float, dimensions);
  }
  for (const [name, dimensions] of [['_helios_visuals_edge_color', 8],
    ['_helios_visuals_edge_opacity', 2], ['_helios_visuals_edge_width', 2]]) {
    network.defineEdgeAttribute(name, AttributeType.Float, dimensions);
  }
  const shaderPreparation = scenario.shaderExperiment ? { calls: [], firstConfiguredRenderCpuMs: null } : null;
  const restoreShaderInstrumentation = [];
  let shaderPhase = 'initialization';
  if (shaderPreparation) {
    for (const [object, name] of [[globalThis.GPUDevice?.prototype, 'createRenderPipeline'],
      [globalThis.GPUDevice?.prototype, 'createRenderPipelineAsync'], [globalThis.WebGL2RenderingContext?.prototype, 'linkProgram']]) {
      if (!object?.[name]) continue;
      const original = object[name];
      object[name] = function (...args) {
        const start = now(), phase = shaderPhase;
        const result = original.apply(this, args);
        if (name.endsWith('Async')) return result.then((pipeline) => {
          shaderPreparation.calls.push({ name, phase, ms: now() - start }); return pipeline;
        });
        shaderPreparation.calls.push({ name, phase, ms: now() - start }); return result;
      };
      restoreShaderInstrumentation.push(() => { object[name] = original; });
    }
  }
  const profile = config.profile ? experimentProfile() : null;
  const helios = new Helios(network, {
    container: document.querySelector('#graph'), renderer: config.renderer, mode: scenario.mode,
    clearColor: [0.063, 0.075, 0.102, 1], layout: { type: 'static' }, mappers: null,
    ui: false, quickControls: false,
    antialias: false, supersampling: 1, edgeRendering: config.edgeGeometry, edgeFastRendering: false,
    transparencyModeEdges: scenario.transparency, powerPreference: 'high-performance',
    ...(config.gpuTiming && adapter?.features.has('timestamp-query')
      ? { webgpuDeviceDescriptor: { requiredFeatures: ['timestamp-query'] } } : {}),
  });
  window.__helios = helios;
  await helios.ready;
  helios.stopLayout('benchmark-static');
  helios.cameraControls({ autoFit: false, orbit: false, followTarget: false });
  helios.edgeAdaptiveQualityEnabled(false);
  helios.edgeFastRendering(false);
  // Earlier revisions support circles only. Requiring the accessor for any
  // other contour prevents an older snapshot from silently timing circles.
  if (config.nodeShape === 'mapped') {
    const shapes = ['circle', 'square', 'diamond', 'triangle', 'cross', 'star', 'wye'];
    helios.nodeMapper.channel('shape').from('$index').transform(id => id % shapes.length)
      .categorical([0, 1, 2, 3, 4, 5, 6], shapes).done();
    helios._applyMappersSafely();
  } else if (config.nodeShape && config.nodeShape !== 'circle') helios.nodeShape(config.nodeShape);
  helios.nodeSizeBase(0);
  helios.nodeSizeScale(1);
  helios.nodeOpacityBase(0);
  helios.nodeOpacityScale(1);
  helios.edgeWidthBase(0.6);
  helios.edgeWidthScale(0);
  helios.edgeOpacityBase(0.3);
  helios.edgeOpacityScale(0);
  helios.shadedEnabled(scenario.shaded);
  helios.shadedNodes(scenario.shaded);
  helios.shadedEdges(scenario.shaded);
  helios.ambientOcclusionEnabled(scenario.ao);
  if (scenario.aoEdges) helios.ambientOcclusionEdges(true);
  network.withBufferAccess(() => {
    const position = network.getNodeAttributeBuffer('_helios_visuals_position').view;
    const color = network.getNodeAttributeBuffer('_helios_visuals_color').view;
    const size = network.getNodeAttributeBuffer('_helios_visuals_size').view;
    const weights = network.getNodeAttributeBuffer('benchmark_weight').view;
    const edgeColors = network.getEdgeAttributeBuffer('_helios_visuals_edge_color').view;
    const edgeOpacities = network.getEdgeAttributeBuffer('_helios_visuals_edge_opacity').view;
    const edgeWidths = network.getEdgeAttributeBuffer('_helios_visuals_edge_width').view;
    for (let id = 0; id < config.nodes; id += 1) {
      position[id * 3] = coordinate(id, 0, config.seed);
      position[id * 3 + 1] = coordinate(id, 1, config.seed);
      position[id * 3 + 2] = scenario.mode === '3d' ? coordinate(id, 2, config.seed) : 0;
      color[id * 4] = 0.25 + (id % 7) * 0.1;
      color[id * 4 + 1] = 0.4;
      color[id * 4 + 2] = 0.85;
      color[id * 4 + 3] = 1;
      size[id] = 2;
      weights[id] = 0.2 + (id % 101) / 100;
    }
    for (let id = 0; id < edgeCount * 2; id += 1) {
      edgeColors[id * 4] = 0.55;
      edgeColors[id * 4 + 1] = 0.7;
      edgeColors[id * 4 + 2] = 1;
      edgeColors[id * 4 + 3] = 1;
      edgeOpacities[id] = 1;
      edgeWidths[id] = 1;
    }
  });
  helios.visuals.bumpNodeAttributes('_helios_visuals_position', '_helios_visuals_color', '_helios_visuals_size', 'benchmark_weight');
  helios.visuals.bumpEdgeAttributes('_helios_visuals_edge_color', '_helios_visuals_edge_opacity', '_helios_visuals_edge_width');
  helios.visuals.markPositionsDirty();
  if (scenario.hiddenFraction || scenario.labelStates) {
    helios.nodeStateStyle(3, { discard: true }); helios.edgeStateStyle(3, { discard: true });
    network.withBufferAccess(() => {
      const nodes = network.getNodeAttributeBuffer('_helios_visuals_state').view;
      const edges = network.getEdgeAttributeBuffer('_helios_visuals_edge_state').view;
      for (let id = 0; id < config.nodes; id++) nodes[id] = scenario.hiddenFraction
        ? ((id % 10) < scenario.hiddenFraction * 10 ? 8 : 0)
        : ((id % 17 === 0 ? 2 : 0) | (id % 23 === 0 ? 4 : 0) | (id % 29 === 0 ? 8 : 0));
      for (let id = 0; id < edgeCount; id++) edges[id] = (id % 10) < scenario.hiddenFraction * 10 ? 8 : 0;
    });
    helios.visuals.bumpNodeAttributes('_helios_visuals_state');
    helios.visuals.bumpEdgeAttributes('_helios_visuals_edge_state');
  }
  if (config.edgeDecoration && config.edgeDecoration !== 'solid') {
    helios.edgeDecoration(config.edgeDecoration);
    if (config.edgeDecoration === 'state-bits') {
      // Assign styles once in the fixture's existing WASM state words, outside timing.
      const { DASHED, ARROW } = Helios.EDGE_DECORATION_FLAGS;
      network.withBufferAccess(() => {
        const states = network.getEdgeAttributeBuffer('_helios_visuals_edge_state').view;
        for (let id = 0; id < edgeCount; id++) {
          states[id] |= (id & 1 ? DASHED : 0) | (id & 2 ? ARROW : 0);
        }
      });
      helios.visuals.bumpEdgeAttributes('_helios_visuals_edge_state');
    }
  }
  helios.scheduler.requestGeometry();
  helios.density({ enabled: scenario.density, property: 'benchmark_weight', qualityScale: 1 });
  if (scenario.logRatio) helios.density({ compareProperty: 'Uniform', comparisonMode: 'logRatio' });
  helios.labels(scenario.labels ? { mode: 'auto', source: '$index', maxVisible: 120, minScreenRadiusPx: 0 } : null);
  if (scenario.picking) {
    // Isolate one explicit node/edge/depth request per measured frame. The normal
    // renderer and enabled density/label passes still run through the scheduler.
    helios.disableNodePicking(); helios.disableEdgePicking();
    helios.enableAttributeTracking('$index', '$index', { resolutionScale: 1, trackDepth: true, autoUpdate: false });
  }

  // Caller-owned mutation inputs are prepared outside timing. Production never
  // keeps a second graph-sized attribute array or scans for changed values.
  const stateCount = scenario.mutation === 'states' ? Math.max(1, Math.floor(config.nodes * scenario.stateFraction)) : 0;
  const stateEdgeCount = scenario.mutation === 'states' && edgeCount ? Math.max(1, Math.floor(edgeCount * scenario.stateFraction)) : 0;
  const stateIds = stateCount > 1 ? Uint32Array.from({ length: stateCount }, (_, i) => i) : 0;
  const stateEdgeIds = stateEdgeCount > 1 ? Uint32Array.from({ length: stateEdgeCount }, (_, i) => i) : 0;
  if (scenario.mutation === 'states') {
    helios.nodeStateStyle(3, { colorMul: [0, 0, 0, 1], colorAdd: [0.85, 0.25, 0.3, 0] });
    helios.edgeStateStyle(3, { colorMul: [0, 0, 0, 1], colorAdd: [0.2, 0.8, 0.3, 0] });
  }
  const sourceColors = (alternate) => {
    assert(helios.behavior.mappers.setChannelConfig('node', 'color', { type: 'colormap', attributes: '$index',
      domain: [0, Math.max(1, config.nodes - 1)], colormap: alternate ? 'interpolateViridis' : 'interpolateInferno', clamp: true }), 'Node source color mapper unavailable');
  };
  if (scenario.mutation === 'sourceColors') {
    helios.mappers({ nodeMapper: new Mapper({ mode: 'node', network }), edgeMapper: new Mapper({ mode: 'edge', network }) });
    sourceColors(false);
    assert(helios.behavior.mappers.setChannelConfig('node', 'size', { type: 'linear', attributes: '$index',
      domain: [0, Math.max(1, config.nodes - 1)], range: [1, 2], clamp: true }), 'Node size source mapper unavailable');
    for (const [channel, source] of [['color', 'color'], ['width', 'size'], ['opacity', 'size'], ['endpointSize', 'size']]) {
      assert(helios.behavior.mappers.setChannelConfig('edge', channel, { type: 'nodeAttribute', nodeAttribute: source, endpoints: 'both' }), `Edge ${channel} source mapper unavailable`);
    }
  }

  const changeColors = (alternate) => {
    for (const mode of ['node', 'edge']) {
      assert(helios.behavior.mappers.setChannelConfig(mode, 'color', { type: 'constant',
        value: alternate ? [0.8, 0.25, 0.4, 1] : [0.55, 0.7, 1, 1] }), 'Color mapper unavailable');
    }
  };
  if (scenario.mutation === 'colors') {
    helios.mappers({ nodeMapper: new Mapper({ mode: 'node', network }), edgeMapper: new Mapper({ mode: 'edge', network }) });
    changeColors(false);
  }
  const device = helios.renderer.device;
  const gpuErrors = [];
  device.device?.addEventListener('uncapturederror', (event) => gpuErrors.push(event.error.message));
  device.device?.lost.then((info) => gpuErrors.push(`Device lost: ${info.reason}: ${info.message}`));
  const hardware = device.device ? {
    adapter: Object.fromEntries(['vendor', 'architecture', 'device', 'description', 'isFallbackAdapter']
      .map((key) => [key, device.adapter.info?.[key] ?? null])),
    limits: Object.fromEntries(['maxBufferSize', 'maxStorageBufferBindingSize', 'maxStorageBuffersPerShaderStage',
      'maxTextureDimension2D'].map((key) => [key, device.device.limits[key]])),
    features: [...device.device.features],
  } : (() => {
    const gl = device.gl;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return { renderer: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER),
      vendor: gl.getParameter(info ? info.UNMASKED_VENDOR_WEBGL : gl.VENDOR),
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) };
  })();
  profile?.attach(helios);
  const labelReducer = scenario.labelKernel ? new WebGpuLabelCandidateReducer(device.device) : null;
  const labelKernelMs = [], labelKernelTrace = [];
  let completion = null;
  let recording = false;
  const submittedAt = [];
  const cpu = [];
  const pickRequestMs = [], pickReadbackMs = [], trackingSubmitMs = [], pickResults = [];
  const originalRender = helios.renderer.render;
  helios.renderer.render = function (...args) {
    const start = now();
    const result = originalRender.apply(this, args);
    const end = now();
    if (shaderPreparation && shaderPreparation.firstConfiguredRenderCpuMs == null) shaderPreparation.firstConfiguredRenderCpuMs = end - start;
    if (recording) { submittedAt.push(start); cpu.push(end - start); }
    if (completion) { const resolve = completion; completion = null; resolve(); }
    return result;
  };
  const pose = (step, total) => {
    const phase = 2 * Math.PI * step / total;
    helios.setCameraPose({ mode: scenario.mode, target: [0, 0, 0], distance: 800,
      zoom: 1.2 + 0.15 * Math.sin(phase), pan2D: [30 * Math.sin(phase), 20 * Math.cos(phase)],
      rotation: scenario.mode === '3d' ? [0, Math.sin(phase / 8), 0, Math.cos(phase / 8)] : [0, 0, 0, 1],
    }, { source: 'test', applyState: false });
  };
  const step = async (index, total, updatePose = true) => {
    // The previous render resolves this promise in a microtask after the scheduler
    // clears its dirty flag. Request the next pose immediately, without inserting
    // an extra RAF that would artificially halve the measured submission cadence.
    const rendered = new Promise((resolve) => { completion = resolve; });
    if (updatePose) pose(index, total);
    helios.requestRender();
    await rendered;
    if (labelReducer) {
      // Separate reducer latency from graph work submitted by the render above.
      // The complete application window still includes this queue drain.
      await drain(device);
      const begin = now();
      const result = await labelReducer.reduce({ renderResources: helios.renderer.graphLayer.getLabelRenderResources(), identityEpoch: 1,
        config: { tileSizePx: 48, statePriority: true, globalReservoirSize: 480, maxReducedCandidates: 2880 } });
      const duration = now() - begin;
      if (recording) {
        labelKernelMs.push(duration);
        const c = result.canonicalCandidates;
        // Bounded correctness trace, outside the measured reduction call.
        const text = JSON.stringify(['ids', 'identityEpochs', 'anchorX', 'anchorY', 'depth', 'areaBand', 'semanticBand', 'utilityBands'].map(k => Array.from(c[k])));
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
        const hash = Array.from(new Uint8Array(digest), x => x.toString(16).padStart(2, '0')).join('');
        labelKernelTrace.push({ count: c.count, hash, readbackBytes: result.reductionMetrics.readbackBytes });
      }
    }
    if (scenario.picking) {
      const x = innerWidth * (0.25 + 0.5 * ((index % 7) / 6));
      const y = innerHeight * (0.25 + 0.5 * ((index % 5) / 4));
      const beforeRenders = helios.attributeTracker.counters.renders;
      const began = now();
      await helios.renderAttributeTracking();
      const submitted = now();
      const picked = await helios.attributeTracker.pick(x, y);
      const ended = now();
      assert(helios.attributeTracker.counters.renders === beforeRenders + 1, 'Picking must render exactly once per request');
      assert(picked.node >= -1 && picked.node < config.nodes && picked.edge >= -1 && picked.edge < edgeCount, 'Invalid picking ID');
      assert(['nodeDepth', 'edgeDepth'].every((key) => Number.isFinite(picked[key]) && picked[key] >= 0 && picked[key] <= 1), 'Invalid picking depth');
      if (recording) {
        pickRequestMs.push(ended - began); pickReadbackMs.push(ended - submitted); trackingSubmitMs.push(submitted - began);
        pickResults.push({ x, y, ...picked });
      }
    }
  };
  if (shaderPreparation) {
    const start = now(); await step(0, config.warmup); await drain(device);
    shaderPreparation.firstConfiguredRequestAndDrainMs = now() - start;
  }
  for (let i = 0; i < config.warmup; i += 1) await step(i, config.warmup);
  if (shaderPreparation) {
    shaderPhase = 'prewarm'; const before = now();
    if (scenario.shaderPrewarm) await helios.prewarm({ edgeGeometries: ['line'] });
    shaderPreparation.prewarmMs = now() - before;
    shaderPhase = 'first-line-toggle';
    const beforeToggle = now(); helios.renderer.setEdgeRenderingMode('line');
    await step(0, 1, false); await drain(device);
    shaderPreparation.firstLineRequestAndDrainMs = now() - beforeToggle;
    shaderPhase = 'restore-quad'; helios.renderer.setEdgeRenderingMode('quad');
    await step(0, 1, false); await drain(device);
    for (const restore of restoreShaderInstrumentation) restore();
  }

  const settle = async () => {
    // Keep camera revisions stable while asynchronous label candidates settle.
    // Reapplying the same pose on every frame would continuously invalidate them.
    pose(0, 1);
    const began = now();
    do { await step(0, 1, false); } while (now() - began < 1500);
  };
  await settle();
  await drain(device);
  const waitForLabels = async () => {
    if (!scenario.labels) return;
    const deadline = now() + 15000;
    while (!document.querySelector('.helios-label-layer text[data-node-id]') && now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };
  await waitForLabels();
  const initialLabelCount = document.querySelectorAll('.helios-label-layer text[data-node-id]').length;
  assert(!scenario.labels || initialLabelCount > 0, 'Labels did not become visible during warm-up');
  await drain(device);
  const startupMs = now() - startup;
  const instrumentation = config.diagnostics ? diagnostics(device, helios._densityLayer, helios.renderer.graphLayer) : null;
  const contract = effectiveContract(helios, config, scenario);
  const graphLayer = helios.renderer.graphLayer;
  const weightedAttachments = device.device
    ? [graphLayer.weightedTextures?.color, graphLayer.weightedTextures?.weight].filter(Boolean)
      .map((texture) => ({ format: texture.format, width: texture.width, height: texture.height,
        estimatedBytes: texture.width * texture.height * (texture.format === 'r16float' ? 2 : 8) }))
    : [graphLayer.weightedColor, graphLayer.weightedWeight].filter(Boolean)
      .map(() => ({ format: 'rgba16float', ...graphLayer.weightedSize,
        estimatedBytes: graphLayer.weightedSize.width * graphLayer.weightedSize.height * 8 }));
  const mutationMs = [];
  const mutationStates = [];
  const mutate = (index) => {
    if (!scenario.mutation || (!['style', 'positions', 'colors', 'states', 'sourceColors'].includes(scenario.mutation) && index % 8 !== 0)) return;
    const began = now();
    if (scenario.mutation === 'colors') {
      changeColors(index % 2 === 0);
    } else if (scenario.mutation === 'filters') {
      helios.setGraphFilter({ nodeQuery: `benchmark_weight >= ${index % 16 === 0 ? 0.5 : 0.9}`, scope: 'render' });
      const state = helios.getGraphFilter();
      assert(state.nodeCount > 0 && state.nodeCount < state.baseNodeCount && state.edgeCount < state.baseEdgeCount, 'Filter did not reduce geometry');
      mutationStates.push({ frame: index, nodes: state.nodeCount, edges: state.edgeCount });
    } else if (scenario.mutation === 'property') {
      network.withBufferAccess(() => {
        network.getNodeAttributeBuffer('benchmark_weight').view[0] = index % 16 === 0 ? 8 : 0.2;
      });
      network.bumpNodeAttributeVersion('benchmark_weight');
    } else if (scenario.mutation === 'positions') {
      // Exercise the existing CPU-backed input path; GPU layout stays GPU-backed.
      network.withBufferAccess(() => {
        network.getNodeAttributeBuffer('_helios_visuals_position').view[0] = coordinate(0, 0, config.seed) + (index % 2 === 0 ? 10 : -10);
      });
      helios.visuals.bumpNodeAttributes('_helios_visuals_position');
      helios.visuals.markPositionsDirty();
      helios.scheduler.requestGeometry();
    } else if (scenario.mutation === 'states') {
      const value = index % 2 === 0 ? 8 : 0;
      helios.nodeState(stateIds, value);
      if (stateEdgeCount) helios.edgeState(stateEdgeIds, value);
      mutationStates.push({ index, stateCount, stateEdgeCount, value });
    } else if (scenario.mutation === 'sourceColors') {
      sourceColors(index % 2 === 0);
    } else if (scenario.mutation === 'style') {
      helios.density({ topographic: index % 2 === 0 });
    } else {
      helios.behavior.selection.selectNodes([index % 16 === 0 ? 0 : 1], { mode: 'replace' });
    }
    mutationMs.push(now() - began);
  };
  const gpuTimer = config.gpuTiming ? weightedGpuTiming(device, helios.renderer.graphLayer, config.frames) : null;
  profile?.start();
  recording = true;
  const start = now();
  for (let i = 0; i < config.frames; i += 1) {
    mutate(i);
    await step(i, config.frames, scenario.camera !== 'fixed');
  }
  recording = false;
  profile?.stop();
  const elapsedMs = now() - start;
  const queueDrainMs = await drain(device);
  if (instrumentation && device.gl) {
    instrumentation.counts.graphTextureScratchBytes = [...(helios.renderer.graphLayer._uploadScratch?.values() ?? [])]
      .reduce((sum, view) => sum + view.byteLength, 0);
  }
  instrumentation?.restore();
  const gpuTiming = await gpuTimer?.finish() ?? null;
  const allowExtraRenders = scenario.picking && scenario.labels;
  assert(allowExtraRenders ? submittedAt.length >= config.frames : submittedAt.length === config.frames,
    'Measured render count differs from requested camera steps');
  assert(!scenario.picking || pickResults.length === config.frames, 'Picking request count mismatch');
  if (scenario.mutation === 'colors') {
    changeColors(false);
  } else if (scenario.mutation === 'filters') {
    helios.clearGraphFilter();
  } else if (scenario.mutation === 'property') {
    network.withBufferAccess(() => { network.getNodeAttributeBuffer('benchmark_weight').view[0] = 0.2; });
    network.bumpNodeAttributeVersion('benchmark_weight');
  } else if (scenario.mutation === 'focus') {
    helios.behavior.selection.selectNodes([], { mode: 'replace' });
  } else if (scenario.mutation === 'positions') {
    network.withBufferAccess(() => { network.getNodeAttributeBuffer('_helios_visuals_position').view[0] = coordinate(0, 0, config.seed); });
    helios.visuals.bumpNodeAttributes('_helios_visuals_position');
    helios.visuals.markPositionsDirty();
    helios.scheduler.requestGeometry();
  } else if (scenario.mutation === 'states') {
    helios.nodeState(stateIds, 0);
    if (stateEdgeCount) helios.edgeState(stateEdgeIds, 0);
  } else if (scenario.mutation === 'sourceColors') {
    sourceColors(false);
  } else if (scenario.mutation === 'style') {
    helios.density({ topographic: false });
  }
  // Settle at one fixed pose outside measurement before screenshots.
  await settle();
  await drain(device);
  await waitForLabels();
  const labelCapture = config.settleLabels && scenario.labels
    ? await waitForStableLabels(() => readLabelCaptureState(helios)) : null;
  const labelSnapshot = [...document.querySelectorAll('.helios-label-layer text[data-node-id]')]
    .map((node) => ({ id: node.dataset.nodeId, text: node.textContent, x: node.getAttribute('x'),
      y: node.getAttribute('y'), transform: node.getAttribute('transform'),
      parentTransform: node.parentElement?.getAttribute('transform') ?? null }))
    .sort((a, b) => Number(a.id) - Number(b.id));
  const labelCount = labelSnapshot.length;
  assert(!scenario.labels || labelCount > 0, 'Labels requested but none rendered');
  assert(gpuErrors.length === 0, gpuErrors.join('\n'));
  assert(JSON.stringify(contract) === JSON.stringify(effectiveContract(helios, config, scenario)), 'Settings changed during measurement');
  const intervals = submittedAt.slice(1).map((time, index) => time - submittedAt[index]);
  assert(intervals.length > 0, 'Need at least two render submissions');
  labelReducer?.destroy();
  return {
    status: 'ok', contract, hardware, startupMs, queueDrainMs, elapsedMs, labelCount, initialLabelCount, labelSnapshot, labelCapture,
    experimentProfile: profile?.finish() ?? null,
    experimentGeometryBytes: graphLayer._geometryCache?.capacity ?? 0,
    counters: instrumentation?.counts ?? null, gpuTiming, weightedAttachments, shaderPreparation,
    aoAttachments: device.device && scenario.ao ? Object.fromEntries(
      ['prepassColor', 'prepassDepth', 'aoRaw', 'aoPing', 'aoPong'].map((name) => {
        const texture = helios.renderer.graphLayer.ambientOcclusion?.[name];
        return [name, texture ? { width: texture.width, height: texture.height, format: texture.format } : null];
      })) : null,
    metrics: { renderIntervalMs: summarize(intervals), cpuSubmissionMs: summarize(cpu),
      renderSubmissions: submittedAt.length,
      extraRenderSubmissions: submittedAt.length - config.frames,
      completedWindowMsPerSubmission: (elapsedMs + queueDrainMs) / submittedAt.length,
      completedWindowMsPerPick: scenario.picking ? (elapsedMs + queueDrainMs) / pickResults.length : null,
      densityComputeMs: instrumentation?.densityComputeMs.length ? summarize(instrumentation.densityComputeMs) : null,
      labelKernelMs: labelKernelMs.length ? summarize(labelKernelMs) : null,
      mutationMs: mutationMs.length ? summarize(mutationMs) : null,
      pickRequestMs: pickRequestMs.length ? summarize(pickRequestMs) : null,
      pickReadbackMs: pickReadbackMs.length ? summarize(pickReadbackMs) : null,
      trackingSubmitMs: trackingSubmitMs.length ? summarize(trackingSubmitMs) : null,
      submittedFps: (submittedAt.length - 1) * 1000 / (submittedAt.at(-1) - submittedAt[0]),
      completedWindowMsPerFrame: (elapsedMs + queueDrainMs) / config.frames,
      completedWindowFps: config.frames * 1000 / (elapsedMs + queueDrainMs) },
    raw: { renderIntervalMs: intervals, cpuSubmissionMs: cpu, labelKernelMs, labelKernelTrace,
      densityComputeMs: instrumentation?.densityComputeMs ?? null, mutationMs, mutationStates,
      pickRequestMs, pickReadbackMs, trackingSubmitMs, pickResults }, gpuErrors,
    timingScope: 'CPU renderer.render duration and actual submission intervals; GPU pass execution is reported separately when gpuTiming is enabled; not presentation time',
  };
};
