import test from 'node:test';
import assert from 'node:assert/strict';
import { Helios } from '../src/index.js';
import { GpuForceLayout } from '../src/layouts/GpuForceLayout.js';

test('mode defaults to 3D when no explicit mode is configured', () => {
  const helios = Object.create(Helios.prototype);
  helios.options = {};

  assert.equal(helios.mode(), '3d');

  helios.options.mode = '2d';
  assert.equal(helios.mode(), '2d');
});

test('graph-layer accessors are chainable setters and return values as getters', () => {
  const calls = { render: 0 };
  const helios = Object.create(Helios.prototype);
  helios.renderer = {
    graphLayer: {
      edgeWidthScale: 1,
      edgeWidthBase: 0,
      semanticZoomExponent: 0.25,
      edgeFastRendering: false,
      edgeWidthClampToNodeDiameter: true,
      ambientOcclusionQuality: 'medium',
    },
  };
  helios.scheduler = { requestRender: () => { calls.render += 1; } };
  helios._pendingGraphLayerProps = new Map();
  helios._pendingRendererProps = new Map();

  assert.equal(helios.edgeWidthScale(), 1);
  const result = helios.edgeWidthScale(2.5);
  assert.equal(result, helios);
  assert.equal(helios.edgeWidthScale(), 2.5);
  assert.equal(calls.render, 1);

  assert.equal(helios.semanticZoomExponent(), 0.25);
  const semanticResult = helios.semanticZoomExponent(0.65);
  assert.equal(semanticResult, helios);
  assert.equal(helios.semanticZoomExponent(), 0.65);
  assert.equal(calls.render, 2);

  assert.equal(helios.edgeFastRendering(), false);
  const fastResult = helios.edgeFastRendering(true);
  assert.equal(fastResult, helios);
  assert.equal(helios.edgeFastRendering(), true);
  assert.equal(calls.render, 3);

  assert.equal(helios.edgeWidthClampToNodeDiameter(), true);
  const clampResult = helios.edgeWidthClampToNodeDiameter(false);
  assert.equal(clampResult, helios);
  assert.equal(helios.edgeWidthClampToNodeDiameter(), false);
  assert.equal(calls.render, 4);

  assert.equal(helios.ambientOcclusionQuality(), 'medium');
  const qualityResult = helios.ambientOcclusionQuality('ultra');
  assert.equal(qualityResult, helios);
  assert.equal(helios.ambientOcclusionQuality(), 'ultra');
  helios.ambientOcclusionQuality('invalid');
  assert.equal(helios.ambientOcclusionQuality(), 'ultra');
  assert.equal(calls.render, 5);
});

test('renderer accessors store pending values before renderer exists', () => {
  const calls = { render: 0 };
  const helios = Object.create(Helios.prototype);
  helios.renderer = null;
  helios.scheduler = { requestRender: () => { calls.render += 1; } };
  helios._pendingRendererProps = new Map();
  helios._pendingGraphLayerProps = new Map();

  const result = helios.background('#ffffff');
  assert.equal(result, helios);
  assert.equal(calls.render, 0);
  assert.deepEqual(helios._pendingRendererProps.get('clearColor'), [1, 1, 1, 1]);
});

test('density weight shorthand uses the existing intensity and preserves explicit scale overrides', () => {
  const view = Object.create(Helios.prototype);
  assert.equal(view.density({ enabled: true, weight: 25 }), view);
  assert.equal(view.densityWeight(), 25);
  view.density({ qualityScale: 0.45 });
  assert.equal(view.density().weightScale, 25);
  view.density({ weight: 10, weightScale: 7 });
  assert.equal(view.densityWeight(), 7);
  view.density({ weight: -1 });
  assert.equal(view.densityWeight(), 0);
});

test('density() only keeps log-ratio mode when a comparison target is selected', () => {
  const calls = { render: 0 };
  const helios = Object.create(Helios.prototype);
  helios.scheduler = { requestRender: () => { calls.render += 1; } };
  helios._densityRuntime = { diverging: false, valueDomain: [ -3, 3 ] };
  helios._densityConfig = undefined;
  helios._applyDensityConfigToLayer = () => {};

  helios.density({ comparisonMode: 'logRatio', compareProperty: 'None' });
  assert.equal(helios.density().comparisonMode, 'difference');
  assert.equal(helios.density().valueDomain, null);

  helios.density({ compareProperty: 'baseline', comparisonMode: 'logRatio' });
  assert.equal(helios.density().comparisonMode, 'logRatio');

  helios.density({ compareProperty: 'None' });
  assert.equal(helios.density().comparisonMode, 'difference');
  assert.equal(helios.density().valueDomain, null);
  assert.equal(calls.render, 3);
});

test('density() clears compareProperty when it matches the primary property', () => {
  const helios = Object.create(Helios.prototype);
  helios.scheduler = { requestRender: () => {} };
  helios._densityRuntime = { diverging: false, valueDomain: null };
  helios._densityConfig = undefined;
  helios._applyDensityConfigToLayer = () => {};

  helios.density({ property: 'Degree', compareProperty: 'Degree', comparisonMode: 'logRatio' });

  const state = helios.density();
  assert.equal(state.property, 'Degree');
  assert.equal(state.compareProperty, 'None');
  assert.equal(state.comparisonMode, 'difference');
});

test('density() restores the difference diverging colormap after leaving log-ratio mode', () => {
  const helios = Object.create(Helios.prototype);
  helios.scheduler = { requestRender: () => {} };
  helios._densityRuntime = { diverging: true, valueDomain: [-3, 3] };
  helios._densityConfig = undefined;
  helios._applyDensityConfigToLayer = () => {};

  helios.density({
    property: 'Degree',
    compareProperty: 'Uniform',
    colormap: 'interpolateViridis',
    logRatioColormap: 'cmasher:prinsenvlag',
    divergingColormap: 'interpolateRdBu',
    comparisonMode: 'logRatio',
  });
  assert.equal(helios.density().activeColormap, 'cmasher:prinsenvlag');

  helios.density({ comparisonMode: 'difference' });
  let state = helios.density();
  assert.equal(state.activeColormap, 'interpolateViridis');
  assert.equal(state.diverging, false);
  assert.equal(state.valueDomain, null);

  helios._densityRuntime = { diverging: true, valueDomain: null };
  state = helios.density();
  assert.equal(state.activeColormap, 'interpolateRdBu');
});

test('density() exposes an explicit log-ratio support correction toggle', () => {
  const helios = Object.create(Helios.prototype);
  helios.scheduler = { requestRender: () => {} };
  helios._densityRuntime = { diverging: false, valueDomain: null };
  helios._densityConfig = undefined;
  helios._applyDensityConfigToLayer = () => {};

  helios.density({
    property: 'Degree',
    compareProperty: 'Uniform',
    comparisonMode: 'logRatio',
    logRatioSupportCorrection: false,
  });
  assert.equal(helios.density().logRatioSupportCorrection, false);

  helios.density({ logRatioSupportCorrection: true });
  assert.equal(helios.density().logRatioSupportCorrection, true);
});

test('density() exposes an explicit approximate log-ratio z-score toggle', () => {
  const helios = Object.create(Helios.prototype);
  helios.scheduler = { requestRender: () => {} };
  helios._densityRuntime = { diverging: false, valueDomain: null };
  helios._densityConfig = undefined;
  helios._applyDensityConfigToLayer = () => {};

  helios.density({
    property: 'Degree',
    compareProperty: 'Uniform',
    comparisonMode: 'logRatio',
    logRatioZScore: true,
  });
  assert.equal(helios.density().logRatioZScore, true);

  helios.density({ logRatioZScore: false });
  assert.equal(helios.density().logRatioZScore, false);
});

test('edge width scale UI binding exposes zero in the recommended slider range', () => {
  assert.equal(Helios.UI_BINDINGS.edgeWidthScale.domain.min, 0);
  assert.equal(Helios.UI_BINDINGS.edgeWidthScale.recommendedRange.min, 0);
  assert.equal(Helios.UI_BINDINGS.edgeWidthScale.domain.max, 10);
  assert.equal(Helios.UI_BINDINGS.edgeWidthScale.recommendedRange.max, 10);
});

test('node size scale UI binding exposes zero in the recommended slider range', () => {
  assert.equal(Helios.UI_BINDINGS.nodeSizeScale.domain.min, 0);
  assert.equal(Helios.UI_BINDINGS.nodeSizeScale.recommendedRange.min, 0);
  assert.equal(Helios.UI_BINDINGS.nodeSizeScale.recommendedRange.max, 10);
});

test('outline width scale UI binding exposes the full suggested slider range', () => {
  assert.equal(Helios.UI_BINDINGS.nodeOutlineWidthScale.domain.min, 0);
  assert.equal(Helios.UI_BINDINGS.nodeOutlineWidthScale.domain.max, 20);
  assert.equal(Helios.UI_BINDINGS.nodeOutlineWidthScale.recommendedRange.min, 0);
  assert.equal(Helios.UI_BINDINGS.nodeOutlineWidthScale.recommendedRange.max, 20);
});

test('fast edge rendering UI binding is exposed as a boolean toggle', () => {
  assert.equal(Helios.UI_BINDINGS.edgeFastRendering.type, 'boolean');
  assert.equal(Helios.UI_BINDINGS.edgeFastRendering.label, 'Fast Edge Lines');
});

test('edge width clamp UI binding defaults on', () => {
  assert.equal(Helios.UI_BINDINGS.edgeWidthClampToNodeDiameter.type, 'boolean');
  assert.equal(Helios.UI_BINDINGS.edgeWidthClampToNodeDiameter.defaultValue, true);
});

test('label behavior state is not duplicated in legacy Helios UI bindings', () => {
  assert.equal(
    Object.keys(Helios.UI_BINDINGS).some((key) => key.startsWith('labels')),
    false,
  );
});

test('ambient occlusion UI bindings expose the intended defaults and slider ranges', () => {
  assert.equal(Helios.UI_BINDINGS.ambientOcclusionStrength.defaultValue, 1.5);
  assert.equal(Helios.UI_BINDINGS.ambientOcclusionStrength.domain.max, 3);
  assert.deepEqual(Helios.UI_BINDINGS.ambientOcclusionStrength.recommendedRange, { min: 0.2, max: 3 });

  assert.equal(Helios.UI_BINDINGS.ambientOcclusionRadius.defaultValue, 50);
  assert.equal(Helios.UI_BINDINGS.ambientOcclusionRadius.domain.max, 100);
  assert.deepEqual(Helios.UI_BINDINGS.ambientOcclusionRadius.recommendedRange, { min: 4, max: 100 });
});

test('adaptive edge quality is disabled by default and exposes configurable thresholds', () => {
  const bindingEvents = [];
  const helios = Object.create(Helios.prototype);
  helios.options = {};
  helios.scheduler = { requestRender: () => {} };
  helios._pendingGraphLayerProps = new Map();
  helios._pendingRendererProps = new Map();
  helios._edgeAdaptiveQualityConfig = undefined;
  helios._edgeAdaptiveRuntime = {
    nextProbeAt: Number.NEGATIVE_INFINITY,
    lastRenderMs: null,
    qualityFrameSamples: [],
    qualityFrameAverageMs: null,
    reason: 'quality',
    cameraMovingUntil: Number.NEGATIVE_INFINITY,
    cameraIdleTimer: null,
    probeTimer: null,
    forceHighQuality: false,
  };
  helios._emitUIBindingChange = (name, value) => {
    bindingEvents.push({ name, value });
  };

  const defaults = helios.edgeAdaptiveQuality();
  assert.equal(defaults.enabled, false);
  assert.equal(defaults.slowFrameThresholdMs, 66);
  assert.equal(defaults.averageWindowFrames, 12);
  assert.equal(defaults.slowFrameConsecutiveFrames, 12);
  assert.equal(defaults.probeIntervalMs, 900);
  assert.equal(defaults.interactionHoldMs, 180);
  assert.equal(defaults.cameraIdleMs, 180);
  assert.equal(defaults.fastDuringCamera, true);
  assert.equal(defaults.fastDuringLayout, true);

  assert.equal(
    helios.edgeAdaptiveQuality({
      enabled: false,
      slowFrameThresholdMs: 33,
      slowFrameConsecutiveFrames: 4,
      probeIntervalMs: 1500,
      interactionHoldMs: 240,
      fastDuringCamera: false,
      fastDuringLayout: false,
    }),
    helios,
  );

  const next = helios.edgeAdaptiveQuality();
  assert.equal(next.enabled, false);
  assert.equal(next.slowFrameThresholdMs, 33);
  assert.equal(next.averageWindowFrames, 4);
  assert.equal(next.slowFrameConsecutiveFrames, 4);
  assert.equal(next.probeIntervalMs, 1500);
  assert.equal(next.interactionHoldMs, 240);
  assert.equal(next.cameraIdleMs, 240);
  assert.equal(next.fastDuringCamera, false);
  assert.equal(next.fastDuringLayout, false);
  assert.equal(bindingEvents.some((event) => event.name === 'edgeAdaptiveQuality'), true);

  helios.edgeAdaptiveQualityEnabled(true);
  helios.edgeAdaptiveQualitySlowFrameConsecutiveFrames(5);
  helios.edgeAdaptiveQualityInteractionHoldMs(120);
  assert.equal(helios.edgeAdaptiveQualityEnabled(), true);
  assert.equal(helios.edgeAdaptiveQualitySlowFrameConsecutiveFrames(), 5);
  assert.equal(helios.edgeAdaptiveQualityInteractionHoldMs(), 120);
});

test('adaptive edge quality enters fast mode when the recent HQ average exceeds the threshold during activity', () => {
  const helios = Object.create(Helios.prototype);
  helios.options = {};
  helios.scheduler = {
    requestRender() {},
    getLayoutState() { return 'running'; },
  };
  helios._pendingGraphLayerProps = new Map();
  helios._pendingRendererProps = new Map();
  helios._edgeAdaptiveQualityConfig = {
    enabled: true,
    slowFrameThresholdMs: 20,
    averageWindowFrames: 3,
    probeIntervalMs: 900,
    interactionHoldMs: 180,
    fastDuringCamera: true,
    fastDuringLayout: true,
  };
  helios._edgeAdaptiveRuntime = {
    nextProbeAt: Number.NEGATIVE_INFINITY,
    lastRenderMs: null,
    qualityFrameSamples: [],
    qualityFrameAverageMs: null,
    reason: 'quality',
    cameraMovingUntil: Number.NEGATIVE_INFINITY,
    cameraIdleTimer: null,
    probeTimer: null,
    forceHighQuality: false,
  };
  helios.renderer = {
    graphLayer: {
      edgeFastRendering: false,
      edgeAdaptiveFastRendering: false,
      shouldRenderEdges() { return true; },
      setAdaptiveEdgeFastRendering(value) {
        this.edgeAdaptiveFastRendering = value === true;
      },
    },
  };
  helios._emitUIBindingChange = () => {};
  helios._queueRenderRequest = () => {};

  helios._updateEdgeAdaptiveQualityAfterRender(24, 1100);
  helios._updateEdgeAdaptiveQualityAfterRender(23, 1110);
  helios._updateEdgeAdaptiveQualityAfterRender(22, 1120);

  assert.equal(helios.renderer.graphLayer.edgeAdaptiveFastRendering, true);
  assert.equal(helios._edgeAdaptiveRuntime.nextProbeAt, 2020);
  assert.equal(helios._edgeAdaptiveRuntime.reason, 'performance');
});

test('adaptive edge quality uses frame interval when GPU work outlives JS render submission', () => {
  const helios = Object.create(Helios.prototype);
  assert.equal(helios._resolveEdgeAdaptiveFrameCostMs(0.8, 180), 180);
  assert.equal(helios._resolveEdgeAdaptiveFrameCostMs(24, 12), 24);
  assert.equal(helios._resolveEdgeAdaptiveFrameCostMs(null, 75), 75);
});

test('adaptive edge quality stays in high quality when the recent HQ average stays below the threshold', () => {
  const helios = Object.create(Helios.prototype);
  helios.options = {};
  helios.scheduler = {
    requestRender() {},
    getLayoutState() { return 'running'; },
  };
  helios._pendingGraphLayerProps = new Map();
  helios._pendingRendererProps = new Map();
  helios._edgeAdaptiveQualityConfig = {
    enabled: true,
    slowFrameThresholdMs: 20,
    averageWindowFrames: 3,
    probeIntervalMs: 900,
    interactionHoldMs: 180,
    fastDuringCamera: true,
    fastDuringLayout: true,
  };
  helios._edgeAdaptiveRuntime = {
    nextProbeAt: Number.NEGATIVE_INFINITY,
    lastRenderMs: null,
    qualityFrameSamples: [],
    qualityFrameAverageMs: null,
    reason: 'quality',
    cameraMovingUntil: Number.NEGATIVE_INFINITY,
    cameraIdleTimer: null,
    probeTimer: null,
    forceHighQuality: false,
  };
  helios.renderer = {
    graphLayer: {
      edgeFastRendering: false,
      edgeAdaptiveFastRendering: false,
      shouldRenderEdges() { return true; },
      setAdaptiveEdgeFastRendering(value) {
        this.edgeAdaptiveFastRendering = value === true;
      },
    },
  };
  helios._emitUIBindingChange = () => {};

  helios._updateEdgeAdaptiveQualityAfterRender(12, 1100);
  helios._updateEdgeAdaptiveQualityAfterRender(13, 1110);
  helios._updateEdgeAdaptiveQualityAfterRender(14, 1120);

  assert.equal(helios.renderer.graphLayer.edgeAdaptiveFastRendering, false);
  assert.equal(helios._edgeAdaptiveRuntime.nextProbeAt, Number.NEGATIVE_INFINITY);
  assert.equal(helios._edgeAdaptiveRuntime.reason, 'quality');
  assert.equal(helios._edgeAdaptiveRuntime.qualityFrameAverageMs, 13);
});

test('camera and layout adaptive toggles do not force fast edges before a performance fallback exists', () => {
  const helios = Object.create(Helios.prototype);
  helios._edgeAdaptiveQualityConfig = {
    enabled: true,
    slowFrameThresholdMs: 20,
    averageWindowFrames: 12,
    probeIntervalMs: 900,
    interactionHoldMs: 180,
    fastDuringCamera: true,
    fastDuringLayout: true,
  };
  helios._edgeAdaptiveRuntime = {
    nextProbeAt: Number.NEGATIVE_INFINITY,
    lastRenderMs: null,
    qualityFrameSamples: [],
    qualityFrameAverageMs: null,
    reason: 'quality',
    cameraMovingUntil: 2000,
    cameraIdleTimer: null,
    probeTimer: null,
    forceHighQuality: false,
  };
  helios.renderer = {
    graphLayer: {
      edgeFastRendering: false,
      edgeAdaptiveFastRendering: false,
      shouldRenderEdges() { return true; },
    },
  };
  helios.scheduler = {
    getLayoutState() { return 'running'; },
  };

  const decision = helios._resolveEdgeAdaptiveFastState(1000);

  assert.deepEqual(decision, { fast: false, reason: 'quality' });
});

test('adaptive edge quality keeps an earned fallback during layout activity by default', () => {
  const helios = Object.create(Helios.prototype);
  helios._edgeAdaptiveQualityConfig = {
    enabled: true,
    slowFrameThresholdMs: 20,
    averageWindowFrames: 12,
    probeIntervalMs: 900,
    interactionHoldMs: 180,
    fastDuringCamera: true,
    fastDuringLayout: true,
  };
  helios._edgeAdaptiveRuntime = {
    nextProbeAt: 1400,
    lastRenderMs: null,
    qualityFrameSamples: [],
    qualityFrameAverageMs: null,
    reason: 'performance',
    cameraMovingUntil: Number.NEGATIVE_INFINITY,
    cameraIdleTimer: null,
    probeTimer: null,
    forceHighQuality: false,
  };
  helios.renderer = {
    graphLayer: {
      edgeFastRendering: false,
      edgeAdaptiveFastRendering: true,
      shouldRenderEdges() { return true; },
    },
  };
  helios.scheduler = {
    getLayoutState() { return 'running'; },
  };

  assert.deepEqual(helios._resolveEdgeAdaptiveFastState(1000), { fast: true, reason: 'performance' });
});

test('camera and layout adaptive toggles keep an earned performance fallback stable', () => {
  const helios = Object.create(Helios.prototype);
  helios._edgeAdaptiveQualityConfig = {
    enabled: true,
    slowFrameThresholdMs: 20,
    averageWindowFrames: 12,
    probeIntervalMs: 900,
    interactionHoldMs: 180,
    fastDuringCamera: true,
    fastDuringLayout: true,
  };
  helios._edgeAdaptiveRuntime = {
    nextProbeAt: 1400,
    lastRenderMs: null,
    qualityFrameSamples: [],
    qualityFrameAverageMs: null,
    reason: 'performance',
    cameraMovingUntil: 2000,
    cameraIdleTimer: null,
    probeTimer: null,
    forceHighQuality: false,
  };
  helios.renderer = {
    graphLayer: {
      edgeFastRendering: false,
      edgeAdaptiveFastRendering: true,
      shouldRenderEdges() { return true; },
    },
  };
  helios.scheduler = {
    getLayoutState() { return 'running'; },
  };

  const decision = helios._resolveEdgeAdaptiveFastState(1000);

  assert.deepEqual(decision, { fast: true, reason: 'performance' });
});

test('layout adaptive quality probes HQ after cooldown and stays there when the probe is comfortably faster', () => {
  const helios = Object.create(Helios.prototype);
  helios._edgeAdaptiveQualityConfig = {
    enabled: true,
    slowFrameThresholdMs: 40,
    averageWindowFrames: 3,
    probeIntervalMs: 100,
    interactionHoldMs: 180,
    fastDuringCamera: true,
    fastDuringLayout: true,
  };
  helios._edgeAdaptiveRuntime = {
    nextProbeAt: 200,
    lastRenderMs: null,
    qualityFrameSamples: [],
    qualityFrameAverageMs: null,
    fastFrameSamples: [20, 19, 21],
    fastFrameAverageMs: 20,
    reason: 'performance',
    cameraMovingUntil: Number.NEGATIVE_INFINITY,
    cameraIdleTimer: null,
    probeTimer: null,
    failedProbeCount: 0,
    performanceFallbackAt: 100,
    performanceFallbackAlpha: 1,
    forceHighQuality: false,
  };
  helios._layout = { alpha: 0.2, options: { alphaMin: 0.001 } };
  helios.renderer = {
    graphLayer: {
      edgeFastRendering: false,
      edgeAdaptiveFastRendering: true,
      shouldRenderEdges() { return true; },
      setAdaptiveEdgeFastRendering(value) {
        this.edgeAdaptiveFastRendering = value === true;
      },
    },
  };
  helios.scheduler = {
    requestRender() {},
    getLayoutState() { return 'running'; },
  };
  helios._pendingGraphLayerProps = new Map();
  helios._pendingRendererProps = new Map();
  helios._emitUIBindingChange = () => {};
  helios._queueRenderRequest = () => {};

  const decision = helios._updateEdgeAdaptiveQualityBeforeRender(220);
  assert.deepEqual(decision, { fast: false, reason: 'probe' });
  assert.equal(helios.renderer.graphLayer.edgeAdaptiveFastRendering, false);
  assert.equal(helios._edgeAdaptiveRuntime.reason, 'probe');

  helios._updateEdgeAdaptiveQualityAfterRender(26, 220);
  helios._updateEdgeAdaptiveQualityAfterRender(24, 230);
  helios._updateEdgeAdaptiveQualityAfterRender(25, 240);
  helios._updateEdgeAdaptiveQualityAfterRender(23, 250);

  assert.equal(helios.renderer.graphLayer.edgeAdaptiveFastRendering, false);
  assert.equal(helios._edgeAdaptiveRuntime.reason, 'quality');
  assert.equal(helios._edgeAdaptiveRuntime.failedProbeCount, 0);
  assert.equal(helios._edgeAdaptiveRuntime.nextProbeAt, Number.NEGATIVE_INFINITY);
});

test('layout adaptive quality backs off failed HQ probes instead of oscillating every retry interval', () => {
  const helios = Object.create(Helios.prototype);
  helios._edgeAdaptiveQualityConfig = {
    enabled: true,
    slowFrameThresholdMs: 40,
    averageWindowFrames: 2,
    probeIntervalMs: 100,
    interactionHoldMs: 180,
    fastDuringCamera: true,
    fastDuringLayout: true,
  };
  helios._edgeAdaptiveRuntime = {
    nextProbeAt: 200,
    lastRenderMs: null,
    qualityFrameSamples: [],
    qualityFrameAverageMs: null,
    fastFrameSamples: [18, 20],
    fastFrameAverageMs: 19,
    reason: 'performance',
    cameraMovingUntil: Number.NEGATIVE_INFINITY,
    cameraIdleTimer: null,
    probeTimer: null,
    failedProbeCount: 0,
    performanceFallbackAt: 100,
    performanceFallbackAlpha: 1,
    forceHighQuality: false,
  };
  helios._layout = { alpha: 0.3, options: { alphaMin: 0.001 } };
  helios.renderer = {
    graphLayer: {
      edgeFastRendering: false,
      edgeAdaptiveFastRendering: true,
      shouldRenderEdges() { return true; },
      setAdaptiveEdgeFastRendering(value) {
        this.edgeAdaptiveFastRendering = value === true;
      },
    },
  };
  helios.scheduler = {
    requestRender() {},
    getLayoutState() { return 'running'; },
  };
  helios._pendingGraphLayerProps = new Map();
  helios._pendingRendererProps = new Map();
  helios._emitUIBindingChange = () => {};
  helios._queueRenderRequest = () => {};

  const decision = helios._updateEdgeAdaptiveQualityBeforeRender(220);
  assert.deepEqual(decision, { fast: false, reason: 'probe' });

  helios._updateEdgeAdaptiveQualityAfterRender(52, 220);
  helios._updateEdgeAdaptiveQualityAfterRender(54, 230);
  helios._updateEdgeAdaptiveQualityAfterRender(56, 240);

  assert.equal(helios.renderer.graphLayer.edgeAdaptiveFastRendering, true);
  assert.equal(helios._edgeAdaptiveRuntime.reason, 'performance');
  assert.equal(helios._edgeAdaptiveRuntime.failedProbeCount, 1);
  assert.equal(helios._edgeAdaptiveRuntime.nextProbeAt, 440);
  assert.deepEqual(helios._resolveEdgeAdaptiveFastState(300), { fast: true, reason: 'performance' });
});

test('camera adaptive quality stays fast until the interaction debounce window fully expires', () => {
  const helios = Object.create(Helios.prototype);
  helios._edgeAdaptiveQualityConfig = {
    enabled: true,
    slowFrameThresholdMs: 40,
    averageWindowFrames: 3,
    probeIntervalMs: 100,
    interactionHoldMs: 180,
    fastDuringCamera: true,
    fastDuringLayout: true,
  };
  helios._edgeAdaptiveRuntime = {
    nextProbeAt: 100,
    lastRenderMs: null,
    qualityFrameSamples: [],
    qualityFrameAverageMs: null,
    fastFrameSamples: [18, 20, 19],
    fastFrameAverageMs: 19,
    reason: 'performance',
    cameraMovingUntil: 500,
    cameraIdleTimer: null,
    probeTimer: null,
    failedProbeCount: 0,
    performanceFallbackAt: 100,
    performanceFallbackAlpha: 1,
    forceHighQuality: false,
  };
  helios.renderer = {
    graphLayer: {
      edgeFastRendering: false,
      edgeAdaptiveFastRendering: true,
      shouldRenderEdges() { return true; },
    },
  };
  helios.scheduler = {
    getLayoutState() { return 'idle'; },
  };

  assert.deepEqual(helios._resolveEdgeAdaptiveFastState(499), { fast: true, reason: 'performance' });
  assert.deepEqual(helios._resolveEdgeAdaptiveFastState(501), { fast: false, reason: 'quality' });
});

test('adaptive edge camera activity only follows explicit user interaction', () => {
  const calls = [];
  const helios = Object.create(Helios.prototype);
  helios._edgeAdaptiveQualityConfig = {
    enabled: true,
    slowFrameThresholdMs: 40,
    averageWindowFrames: 3,
    probeIntervalMs: 100,
    interactionHoldMs: 180,
    fastDuringCamera: true,
    fastDuringLayout: false,
  };
  helios._edgeAdaptiveRuntime = {
    nextProbeAt: Number.NEGATIVE_INFINITY,
    lastRenderMs: null,
    qualityFrameSamples: [],
    qualityFrameAverageMs: null,
    fastFrameSamples: [],
    fastFrameAverageMs: null,
    reason: 'quality',
    cameraMovingUntil: Number.NEGATIVE_INFINITY,
    cameraIdleTimer: null,
    probeTimer: null,
    failedProbeCount: 0,
    performanceFallbackAt: Number.NEGATIVE_INFINITY,
    performanceFallbackAlpha: NaN,
    forceHighQuality: false,
  };
  helios._scheduleEdgeAdaptiveCameraIdleRender = () => {
    calls.push(['schedule-idle-render']);
  };

  assert.equal(helios._markEdgeAdaptiveCameraInteraction({ origin: 'camera-follow' }, 1000), false);
  assert.equal(helios._edgeAdaptiveRuntime.cameraMovingUntil, Number.NEGATIVE_INFINITY);

  assert.equal(helios._markEdgeAdaptiveCameraInteraction({ origin: 'interaction' }, 1000), true);
  assert.equal(helios._edgeAdaptiveRuntime.cameraMovingUntil, 1180);
  assert.deepEqual(calls, [['schedule-idle-render']]);
});

test('supersampling accessor updates layer sizing mode live', () => {
  const layerCalls = [];
  const bindingEvents = [];
  const helios = Object.create(Helios.prototype);
  helios.options = {};
  helios.layers = {
    setSupersampling(value) {
      layerCalls.push(value);
    },
  };
  helios._emitUIBindingChange = (name, value) => {
    bindingEvents.push({ name, value });
  };

  assert.equal(helios.supersampling(), 'auto');

  assert.equal(helios.supersampling('off'), helios);
  assert.equal(helios.supersampling(), 'off');
  assert.equal(helios.options.supersampling, false);

  assert.equal(helios.supersampling('2x'), helios);
  assert.equal(helios.supersampling(), '2x');
  assert.equal(helios.options.supersampling, 2);

  assert.equal(helios.supersampling('auto'), helios);
  assert.equal(helios.supersampling(), 'auto');
  assert.equal(helios.options.supersampling, 'auto');

  assert.deepEqual(layerCalls, [false, 2, 'auto']);
  assert.deepEqual(bindingEvents, [
    { name: 'supersampling', value: 'off' },
    { name: 'supersampling', value: '2x' },
    { name: 'supersampling', value: 'auto' },
  ]);
});

test('labels() is a minimal facade over LabelsBehavior product configuration', () => {
  const state = {
    mode: 'off',
    maxVisible: 120,
    minScreenRadiusPx: 0,
    stability: 'balanced',
    responsiveness: 'balanced',
  };
  let updates = 0;
  const behavior = {
    labels(options) {
      if (arguments.length === 0) return { ...state };
      updates += 1;
      if (options == null) state.mode = 'off';
      else Object.assign(state, options);
      return this;
    },
  };
  const helios = Object.create(Helios.prototype);
  helios.getBehavior = (id) => (id === 'labels' ? behavior : null);

  assert.deepEqual(helios.labels(), state);
  assert.equal(helios.labels({
    mode: 'auto',
    maxVisible: 42,
    stability: 'stable',
    responsiveness: 'responsive',
  }), helios);
  assert.equal(updates, 1);
  assert.deepEqual(helios.labels(), {
    ...state,
    mode: 'auto',
    maxVisible: 42,
    stability: 'stable',
    responsiveness: 'responsive',
  });
  assert.throws(() => helios.labels(true), /object or null/);
  helios.labels(null);
  assert.equal(helios.labels().mode, 'off');

  assert.equal(typeof helios.labelsStabilityMotionRefreshMs, 'undefined');
  assert.equal(typeof helios.labelsEnabled, 'undefined');
  assert.equal(typeof helios.labelSource, 'undefined');
  assert.equal(typeof helios.setLabels, 'undefined');
});

test('setMode() updates projection, active layout mode, and emits a mode change event', async () => {
  const calls = {
    syncDelegate: 0,
    seedMissingPositions: 0,
    cameraModes: [],
    projectionModes: [],
    updateMatrices: 0,
    requestGeometry: 0,
    requestLayout: [],
    requestRender: 0,
    refreshUI: 0,
    emitLayoutChanged: 0,
    layoutSetSettings: [],
    layoutReheat: 0,
    requestUpdate: 0,
    emitted: [],
    enforcePositionSourcePolicy: 0,
  };

  const helios = Object.create(Helios.prototype);
  helios.options = {
    mode: '2d',
    projection: 'orthographic',
    layout: {
      type: 'd3force3d',
      options: {
        mode: '2d',
        settings: { use2D: true },
      },
    },
  };
  helios.layers = { size: { width: 800, height: 600 } };
  helios.positions = () => ({ source: 'delegate', delegate: { id: 'stub' } });
  helios.syncDelegatePositionsToNetwork = async () => {
    calls.syncDelegate += 1;
    return true;
  };
  helios.visuals = {
    seedMissingPositions: () => { calls.seedMissingPositions += 1; },
  };
  helios.renderer = {
    camera: {
      mode: '2d',
      projection: 'orthographic',
      setMode: (mode) => { calls.cameraModes.push(mode); },
      setProjectionMode: (mode) => { calls.projectionModes.push(mode); },
      updateMatrices: () => { calls.updateMatrices += 1; },
    },
  };
  helios.scheduler = {
    requestGeometry: () => { calls.requestGeometry += 1; },
    requestLayout: (reason) => { calls.requestLayout.push(reason); },
    requestRender: () => { calls.requestRender += 1; },
  };
  helios._layout = {
    setSettings: (next) => { calls.layoutSetSettings.push(next); },
    reheat: () => { calls.layoutReheat += 1; },
    requestUpdate: () => { calls.requestUpdate += 1; },
  };
  helios._refreshUIBindings = () => { calls.refreshUI += 1; };
  helios._emitLayoutChanged = () => { calls.emitLayoutChanged += 1; };
  helios._enforcePositionSourcePolicy = () => { calls.enforcePositionSourcePolicy += 1; };
  helios.emit = (type, detail) => { calls.emitted.push({ type, detail }); };

  const result = await helios.setMode('3d');

  assert.equal(result, helios);
  assert.equal(helios.mode(), '3d');
  assert.equal(helios.options.projection, 'perspective');
  assert.equal(helios.options.layout.options.mode, '3d');
  assert.equal(helios.options.layout.options.settings.use2D, false);
  assert.equal(calls.syncDelegate, 1);
  assert.equal(calls.seedMissingPositions, 1);
  assert.equal(helios.renderer.camera.mode, '3d');
  assert.equal(helios.renderer.camera.projection, 'perspective');
  assert.deepEqual(calls.cameraModes, []);
  assert.deepEqual(calls.projectionModes, []);
  assert.equal(calls.updateMatrices, 1);
  assert.deepEqual(calls.layoutSetSettings, [{ mode: '3d' }]);
  assert.equal(calls.layoutReheat, 1);
  assert.equal(calls.requestUpdate, 1);
  assert.equal(calls.enforcePositionSourcePolicy, 1);
  assert.equal(calls.requestGeometry, 1);
  assert.deepEqual(calls.requestLayout, ['mode']);
  assert.ok(calls.requestRender >= 1);
  assert.equal(calls.refreshUI, 1);
  assert.equal(calls.emitLayoutChanged, 1);
  assert.deepEqual(calls.emitted, [{
    type: 'mode:changed',
    detail: {
      mode: '3d',
      previousMode: '2d',
      projection: 'perspective',
    },
  }]);
});

test('cameraBasis gives the unit right, up and forward vectors of the camera as new arrays', () => {
  const helios = Object.create(Helios.prototype);
  // Before a renderer is available: an unrotated camera.
  assert.deepEqual(helios.cameraBasis(), { right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, -1] });

  let updates = 0;
  helios.renderer = {
    camera: {
      right: new Float32Array([0, 0, -2]),
      up: new Float32Array([0, 3, 0]),
      forward: new Float32Array([-1, 0, 0]),
      updateBasis: () => { updates += 1; },
    },
  };
  const basis = helios.cameraBasis();
  // The camera brings its basis up to date first, and the vectors are of unit length.
  assert.equal(updates, 1);
  assert.deepEqual(basis, { right: [0, 0, -1], up: [0, 1, 0], forward: [-1, 0, 0] });
  // The caller's own copies: a change does not reach the camera, and the next call gives other arrays.
  basis.right[0] = 9;
  assert.equal(helios.renderer.camera.right[0], 0);
  assert.notEqual(helios.cameraBasis().right, basis.right);
  // A view direction (x right, y up, z toward the viewer) in world space: x * right + y * up - z * forward.
  const { right, up, forward } = helios.cameraBasis();
  const world = [0, 1, 2].map((index) => (0 * right[index]) + (0 * up[index]) - (1 * forward[index]));
  assert.deepEqual(world, [1, 0, 0]);
  // A vector that is not finite falls back to the unrotated one.
  helios.renderer.camera.up = [Number.NaN, 0, 0];
  assert.deepEqual(helios.cameraBasis().up, [0, 1, 0]);
});

test('camera pose helpers expose capture, apply, and transition through Helios', async () => {
  const calls = { requestRender: 0, updateMatrices: 0 };
  const helios = Object.create(Helios.prototype);
  helios.scheduler = {
    requestRender: () => { calls.requestRender += 1; },
  };
  helios.renderer = {
    camera: {
      mode: '2d',
      projection: 'orthographic',
      zoom: 2,
      distance: 800,
      fov: 60,
      near: 0.1,
      far: 100000,
      near2D: -1,
      far2D: 1,
      viewport: { width: 800, height: 600, devicePixelRatio: 1 },
      target: new Float32Array([0, 0, 0]),
      pan2D: new Float32Array([12, -8, 0]),
      pan3D: new Float32Array([0, 0, 0]),
      rotation: new Float32Array([0, 0, 0, 1]),
      updateMatrices: () => { calls.updateMatrices += 1; },
    },
  };

  const pose = helios.cameraPose();
  assert.equal(pose.mode, '2d');
  assert.equal(pose.projection, 'orthographic');
  assert.equal(pose.pan2D[0], 12);

  helios.setCameraPose({ mode: '3d', projection: 'perspective', distance: 320, target: [5, 6, 7] });
  assert.equal(helios.renderer.camera.mode, '3d');
  assert.equal(helios.renderer.camera.projection, 'perspective');
  assert.equal(helios.renderer.camera.distance, 320);
  assert.deepEqual(Array.from(helios.renderer.camera.target), [5, 6, 7]);

  await helios.transitionCamera(
    { distance: 640, target: [9, 10, 11] },
    { durationMs: 0 },
  );
  assert.equal(helios.renderer.camera.distance, 640);
  assert.deepEqual(Array.from(helios.renderer.camera.target), [9, 10, 11]);
  assert.ok(calls.updateMatrices >= 2);
  assert.ok(calls.requestRender >= 2);

  assert.equal(helios.stopCameraTransition(), helios);
});

test('setMode() collapses node depth when landing in 2D', async () => {
  const positions = new Float32Array([
    0, 0, -5,
    1, 2, 7,
  ]);
  const helios = Object.create(Helios.prototype);
  helios.options = {
    mode: '3d',
    projection: 'perspective',
    layout: { type: 'static', options: {} },
  };
  helios.network = {
    nodeIndices: new Uint32Array([0, 1]),
    getNodeAttributeBuffer: () => ({ view: positions }),
  };
  helios.visuals = {
    seedMissingPositions: () => {},
    markPositionsDirty: () => {},
  };
  helios.scheduler = {
    requestGeometry: () => {},
    requestLayout: () => {},
    requestRender: () => {},
  };
  helios.renderer = {
    camera: {
      mode: '3d',
      projection: 'perspective',
      zoom: 1,
      distance: 800,
      fov: 60,
      near: 0.1,
      far: 100000,
      near2D: -1,
      far2D: 1,
      viewport: { width: 800, height: 600, devicePixelRatio: 1 },
      target: new Float32Array([0, 0, 0]),
      pan2D: new Float32Array([0, 0, 0]),
      pan3D: new Float32Array([0, 0, 0]),
      rotation: new Float32Array([0, 0, 0, 1]),
      updateMatrices: () => {},
    },
  };
  helios._layout = { requestUpdate: () => {} };
  helios._refreshUIBindings = () => {};
  helios._emitLayoutChanged = () => {};
  helios._enforcePositionSourcePolicy = () => {};
  helios.emit = () => {};
  helios.positions = () => ({ source: 'network', delegate: null });

  await helios.setMode('2d', { animate: false });
  assert.deepEqual(Array.from(positions), [
    0, 0, 0,
    1, 2, 0,
  ]);
});

test('setMode() also collapses active delegate depth when landing in 2D', async () => {
  const positions = new Float32Array([
    0, 0, -5,
    1, 2, 7,
  ]);
  const calls = {
    delegateFlatten: [],
    markPositionsDirty: 0,
    requestGeometry: 0,
    requestRender: 0,
  };
  const helios = Object.create(Helios.prototype);
  helios.options = {
    mode: '3d',
    projection: 'perspective',
    layout: { type: 'static', options: {} },
  };
  helios.network = {
    nodeIndices: new Uint32Array([0, 1]),
    getNodeAttributeBuffer: () => ({ view: positions }),
  };
  helios.visuals = {
    seedMissingPositions: () => {},
    markPositionsDirty: () => { calls.markPositionsDirty += 1; },
  };
  helios.scheduler = {
    requestGeometry: () => { calls.requestGeometry += 1; },
    requestLayout: () => {},
    requestRender: () => { calls.requestRender += 1; },
  };
  helios.renderer = {
    camera: {
      mode: '3d',
      projection: 'perspective',
      zoom: 1,
      distance: 800,
      fov: 60,
      near: 0.1,
      far: 100000,
      near2D: -1,
      far2D: 1,
      viewport: { width: 800, height: 600, devicePixelRatio: 1 },
      target: new Float32Array([0, 0, 0]),
      pan2D: new Float32Array([0, 0, 0]),
      pan3D: new Float32Array([0, 0, 0]),
      rotation: new Float32Array([0, 0, 0, 1]),
      updateMatrices: () => {},
    },
  };
  helios._layout = { requestUpdate: () => {} };
  helios._refreshUIBindings = () => {};
  helios._emitLayoutChanged = () => {};
  helios._enforcePositionSourcePolicy = () => {};
  helios.emit = () => {};
  const delegate = {
    flattenNodeDepthToPlane: async (context, zValue) => {
      calls.delegateFlatten.push({
        zValue,
        networkMatches: context.network === helios.network,
      });
      return true;
    },
  };
  helios.positions = () => ({ source: 'delegate', delegate });

  await helios.setMode('2d', { animate: false });
  assert.deepEqual(Array.from(positions), [
    0, 0, 0,
    1, 2, 0,
  ]);
  assert.deepEqual(calls.delegateFlatten, [{
    zValue: 0,
    networkMatches: true,
  }]);
  assert.equal(calls.markPositionsDirty, 2);
  assert.equal(calls.requestGeometry, 2);
  assert.ok(calls.requestRender >= 2);
});

test('setMode() injects tiny delegate depth jitter without reseeding when gpu-force switches from 2D to 3D', async () => {
  const positions = new Float32Array([
    -10, -5, 0,
    0, 5, 0,
    12, -4, 0,
    20, 8, 0,
  ]);
  const calls = {
    syncDelegate: 0,
    seedMissingPositions: 0,
    requestGeometry: 0,
    requestLayout: [],
    requestRender: 0,
    requestUpdate: 0,
    layoutSetSettings: [],
    layoutReheat: 0,
    layoutSeedFromNetworkPositions: 0,
    delegateJitter: [],
    enforcePositionSourcePolicy: 0,
    refreshUI: 0,
    emitLayoutChanged: 0,
    emitted: [],
  };

  const helios = Object.create(Helios.prototype);
  helios.options = {
    mode: '2d',
    projection: 'orthographic',
    layout: {
      type: 'gpu-force',
      options: {
        mode: '2d',
        forceModel: 'linear',
        center: [0, 0, 0],
        radius: 220,
        depth: 140,
      },
    },
  };
  helios.layers = { size: { width: 800, height: 600 } };
  helios.network = {
    nodeIndices: new Uint32Array([0, 1, 2, 3]),
    withBufferAccess: (fn) => fn(),
    getNodeAttributeBuffer: (name) => (name === '_helios_visuals_position' ? { view: positions } : null),
  };
  const delegate = {
    id: 'stub',
    injectPlanarDepthJitter: async (context, amplitude) => {
      calls.delegateJitter.push({
        amplitude,
        scope: context?.scope ?? null,
        hasNetwork: context?.network === helios.network,
      });
      return true;
    },
  };
  helios.positions = () => ({ source: 'delegate', delegate });
  helios.syncDelegatePositionsToNetwork = async () => {
    calls.syncDelegate += 1;
    return true;
  };
  helios.visuals = {
    seedMissingPositions: () => { calls.seedMissingPositions += 1; },
  };
  helios.renderer = {
    camera: {
      mode: '2d',
      projection: 'orthographic',
      zoom: 1,
      distance: 800,
      fov: 60,
      near: 0.1,
      far: 100000,
      near2D: -1,
      far2D: 1,
      viewport: { width: 800, height: 600, devicePixelRatio: 1 },
      target: new Float32Array([0, 0, 0]),
      pan2D: new Float32Array([0, 0, 0]),
      pan3D: new Float32Array([0, 0, 0]),
      rotation: new Float32Array([0, 0, 0, 1]),
      updateMatrices: () => {},
    },
  };
  helios.scheduler = {
    requestGeometry: () => { calls.requestGeometry += 1; },
    requestLayout: (reason) => { calls.requestLayout.push(reason); },
    requestRender: () => { calls.requestRender += 1; },
  };
  helios._refreshUIBindings = () => { calls.refreshUI += 1; };
  helios._emitLayoutChanged = () => { calls.emitLayoutChanged += 1; };
  helios._enforcePositionSourcePolicy = () => { calls.enforcePositionSourcePolicy += 1; };
  helios.emit = (type, detail) => { calls.emitted.push({ type, detail }); };
  helios._layout = Object.create(GpuForceLayout.prototype);
  helios._layout.options = {
    forceModel: 'linear',
    center: [0, 0, 0],
    radius: 220,
    depth: 140,
  };
  helios._layout.positionDelegate = delegate;
  helios._layout.setSettings = (next) => { calls.layoutSetSettings.push(next); };
  helios._layout.reheat = () => { calls.layoutReheat += 1; };
  helios._layout.requestUpdate = () => { calls.requestUpdate += 1; };
  helios._layout.seedFromNetworkPositions = () => { calls.layoutSeedFromNetworkPositions += 1; };

  await helios.setMode('3d', { animate: false });

  const zValues = [positions[2], positions[5], positions[8], positions[11]];
  const minZ = Math.min(...zValues);
  const maxZ = Math.max(...zValues);
  assert.equal(calls.syncDelegate, 1);
  assert.equal(calls.seedMissingPositions, 1);
  assert.deepEqual(calls.layoutSetSettings, [{ mode: '3d' }]);
  assert.equal(calls.layoutSeedFromNetworkPositions, 0);
  assert.equal(calls.delegateJitter.length, 1);
  assert.equal(calls.delegateJitter[0].scope, 'layout');
  assert.equal(calls.delegateJitter[0].hasNetwork, true);
  assert.ok(calls.delegateJitter[0].amplitude > 0);
  assert.ok(calls.layoutReheat >= 1);
  assert.equal(calls.requestUpdate, 1);
  assert.equal(maxZ - minZ, 0);
  assert.equal(zValues.reduce((sum, value) => sum + value, 0), 0);
});

test('3D to 2D transition plan matches the orthographic landing scale before projection switch', () => {
  const helios = Object.create(Helios.prototype);
  helios.renderer = {
    camera: {
      mode: '3d',
      projection: 'perspective',
      zoom: 1,
      distance: 420,
      fov: 60,
      near: 0.1,
      far: 100000,
      near2D: -1,
      far2D: 1,
      minZoom: 0.001,
      maxZoom: 10,
      minDistance: 10,
      maxDistance: 25000,
      viewport: { width: 900, height: 600, devicePixelRatio: 1 },
      target: new Float32Array([10, 20, 30]),
      pan2D: new Float32Array([0, 0, 0]),
      pan3D: new Float32Array([0, 0, 0]),
      rotation: new Float32Array([0.1, 0.2, 0.3, 0.9]),
      updateMatrices: () => {},
    },
  };
  helios.size = { width: 900, height: 600 };

  const plan = helios._build2DModeTransitionPoses({
    minX: -120,
    maxX: 180,
    minY: -60,
    maxY: 140,
    minZ: -80,
    maxZ: 90,
    sumX: 30,
    sumY: 60,
    sumZ: 15,
    count: 3,
  });

  assert.ok(plan);
  assert.equal(plan.pre2D3D.mode, '3d');
  assert.equal(plan.pre2D3D.projection, 'perspective');
  assert.equal(plan.start2DPose.mode, '2d');
  assert.equal(plan.start2DPose.projection, 'orthographic');
  assert.ok(Math.abs(plan.pre2D3D.rotation[0]) < 1e-6);
  assert.ok(Math.abs(plan.pre2D3D.rotation[1]) < 1e-6);
  assert.ok(Math.abs(plan.pre2D3D.rotation[2]) < 1e-6);
  assert.ok(Math.abs(plan.pre2D3D.rotation[3] - 1) < 1e-6);
  assert.ok(Math.abs(plan.start2DPose.zoom - plan.endPose.zoom) < 1e-9);
  assert.ok(Math.abs(plan.start2DPose.pan2D[0] - plan.endPose.pan2D[0]) < 1e-9);
  assert.ok(Math.abs(plan.start2DPose.pan2D[1] - plan.endPose.pan2D[1]) < 1e-9);
});
