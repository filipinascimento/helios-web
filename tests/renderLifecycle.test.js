import test from 'node:test';
import assert from 'node:assert/strict';
import { Helios } from '../src/Helios.js';

function renderHarness() {
  const calls = [];
  const helios = Object.create(Helios.prototype);
  Object.assign(helios, {
    firstGeometryUpdateComplete: true,
    size: { width: 640, height: 480 },
    _lastRenderTime: 84,
    _frameId: 0,
    counters: { renderFrames: 0 },
    renderer: {
      render(frame, size) { calls.push(['render', frame, { ...size }]); },
    },
    _legends: { update(detail) { calls.push(['legend', detail]); } },
    _updateEdgeAdaptiveQualityBeforeRender(now) { calls.push(['quality-before', now]); },
    _updateEdgeAdaptiveQualityAfterRender(cost) { calls.push(['quality-after', cost]); },
    _resolveEdgeAdaptiveFrameCostMs(cost) { return cost; },
    emit(type, detail) { calls.push([type, detail]); },
  });
  return { helios, calls };
}

test('scheduled and manual frames share one generic render lifecycle', () => {
  const { helios, calls } = renderHarness();
  const scheduledFrame = { network: { id: 'scheduled' } };
  const manualFrame = { network: { id: 'manual' } };

  assert.equal(helios._renderPreparedFrame(scheduledFrame, 100, { manual: false }), true);
  assert.equal(helios._renderPreparedFrame(manualFrame, 116, { manual: true }), true);

  const before = calls.filter(([type]) => type === 'render:before').map(([, detail]) => detail);
  const after = calls.filter(([type]) => type === 'render:after').map(([, detail]) => detail);
  assert.equal(before.length, 2);
  assert.equal(after.length, 2);
  assert.deepEqual(before.map(({ timestamp, frameId, dt, frame, size, manual }) => ({
    timestamp, frameId, dt, frame, size, manual,
  })), [
    { timestamp: 100, frameId: 1, dt: 16, frame: scheduledFrame, size: { width: 640, height: 480 }, manual: false },
    { timestamp: 116, frameId: 2, dt: 16, frame: manualFrame, size: { width: 640, height: 480 }, manual: true },
  ]);
  assert.deepEqual(after, before, 'before/after expose the same immutable frame detail contract');

  const lifecycleOrder = calls
    .filter(([type]) => type === 'render:before' || type === 'render' || type === 'render:after')
    .map(([type]) => type);
  assert.deepEqual(lifecycleOrder, [
    'render:before', 'render', 'render:after',
    'render:before', 'render', 'render:after',
  ]);
});

test('performRendering delegates the prepared manual frame to the shared lifecycle', () => {
  const helios = Object.create(Helios.prototype);
  const calls = [];
  Object.assign(helios, {
    manualRendering: true,
    firstGeometryUpdateComplete: true,
    renderer: { camera: { id: 'camera' } },
    _shouldSuppressStartupRender: () => false,
    _refreshLargeNetworkStartupFit: (options) => calls.push(['fit', options]),
    _runInterpolationRenderPump: () => calls.push(['interpolation']),
    _finishStartupFirstVisibleFrame: () => calls.push(['finish']),
    _getRenderNetwork: () => ({ id: 'network' }),
    attributeTracker: { render: (frame, manual) => calls.push(['tracking', frame, manual]) },
    _renderPreparedFrame: (frame, timestamp, options) => calls.push(['prepared', frame, timestamp, options]),
  });

  helios.performRendering();

  const prepared = calls.find(([type]) => type === 'prepared');
  assert.ok(prepared);
  assert.equal(prepared[1].network.id, 'network');
  assert.equal(prepared[1].camera.id, 'camera');
  assert.equal(prepared[3].manual, true);
  assert.equal(calls.find(([type]) => type === 'tracking')[2], true);
});

test('renderer lifecycle events bracket replacement and advance generations', () => {
  const helios = Object.create(Helios.prototype);
  const events = [];
  Object.assign(helios, {
    _anyListeners: new Set(),
    _rendererGeneration: 4,
    _deviceGeneration: 7,
    renderer: { device: { type: 'webgpu' } },
    emit(type, detail) { events.push({ type, detail }); },
  });

  helios._emitRendererWillChange('replace');
  helios._emitRendererChanged('replace');

  assert.deepEqual(events.map(({ type }) => type), ['renderer:will-change', 'renderer:changed']);
  assert.equal(events[0].detail.rendererGeneration, 4);
  assert.equal(events[0].detail.deviceGeneration, 7);
  assert.equal(events[1].detail.rendererGeneration, 5);
  assert.equal(events[1].detail.deviceGeneration, 8);
  assert.equal(events[1].detail.backend, 'webgpu');
});
