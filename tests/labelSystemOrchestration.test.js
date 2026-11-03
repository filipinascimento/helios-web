import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LabelSystem } from '../src/labels/LabelSystem.js';
import { TrackedLabelObserver } from '../src/labels/TrackedLabelObserver.js';
import { labelHandleKey, labelRectanglesConflict } from '../src/labels/labelTypes.js';

const IDENTITY = new Float32Array([
  1, 0, 0, 0,
  0, 1, 0, 0,
  0, 0, 1, 0,
  0, 0, 0, 1,
]);

function translatedView(x) {
  const matrix = new Float32Array(IDENTITY);
  matrix[12] = x;
  return matrix;
}

// Move into the challenger field while keeping incumbents on screen. These
// tests isolate soft membership authorization from legitimate hard exits.
function challengerFieldView(host, extraTranslation = 0) {
  for (let id = 0; id < 6; id += 1) {
    host.positions[id * 3] = 0.4 + id * 0.16;
    host.positions[id * 3 + 1] = 0.6;
  }
  host.positionVersion += 1;
  return translatedView(-1.2 + extraTranslation);
}

class FakeScheduler {
  constructor() {
    this.time = 0;
    this.running = true;
    this.renderRequests = 0;
    this.scheduleCalls = 0;
    this.clearCalls = 0;
    this.frameScheduleCalls = 0;
    this.frameCancelCalls = 0;
    this._nextHandle = 1;
    this._scheduled = new Map();
    this._scheduledFrames = new Map();
    this._lifecycle = new Set();
  }

  now() {
    return this.time;
  }

  requestRender() {
    this.renderRequests += 1;
  }

  scheduleTimeout(callback, delayMs) {
    const handle = this._nextHandle++;
    this.scheduleCalls += 1;
    this._scheduled.set(handle, { callback, dueAt: this.time + delayMs });
    return handle;
  }

  clearScheduledTimeout(handle) {
    this.clearCalls += 1;
    this._scheduled.delete(handle);
  }

  flushTimeouts(timestamp, { callbackTimestamp = timestamp } = {}) {
    this.time = timestamp;
    const due = [...this._scheduled.entries()]
      .filter(([, entry]) => entry.dueAt <= timestamp);
    for (const [handle] of due) this._scheduled.delete(handle);
    for (const [, entry] of due) entry.callback(callbackTimestamp);
    return due.length;
  }

  scheduleFrame(callback) {
    const handle = this._nextHandle++;
    this.frameScheduleCalls += 1;
    this._scheduledFrames.set(handle, callback);
    return handle;
  }

  cancelScheduledFrame(handle) {
    this.frameCancelCalls += 1;
    this._scheduledFrames.delete(handle);
  }

  flushFrames(timestamp, { updateClock = true } = {}) {
    if (updateClock) this.time = timestamp;
    const pending = [...this._scheduledFrames.values()];
    this._scheduledFrames.clear();
    for (const callback of pending) callback(timestamp);
    return pending.length;
  }

  subscribeLifecycle(listener) {
    this._lifecycle.add(listener);
    return () => this._lifecycle.delete(listener);
  }

  stop() {
    if (!this.running) return;
    for (const listener of this._lifecycle) {
      listener({ type: 'stopping', timestamp: this.time, generation: 0, running: true });
    }
    this.running = false;
    this._scheduled.clear();
    this._scheduledFrames.clear();
  }

  start(at = this.time) {
    this.time = at;
    this.running = true;
    for (const listener of this._lifecycle) {
      listener({ type: 'started', timestamp: this.time, generation: 1, running: true });
    }
  }
}

class FakeLabelHost {
  constructor({ manual = false, synchronousCpu = true, deferredAsync = false } = {}) {
    this.scheduler = new FakeScheduler();
    this.svgLayer = null;
    this.manual = manual;
    this.synchronousCpu = synchronousCpu;
    this.deferredAsync = deferredAsync;
    this.rendererReady = true;
    this.identityEpoch = 1;
    this.rendererGeneration = 1;
    this.deviceGeneration = 1;
    this.topologyVersion = 1;
    this.filterVersion = 1;
    this.positionVersion = 1;
    this.cameraVersion = 1;
    this.viewportVersion = 1;
    this.cameraTransitionVersion = 0;
    this.visibilityVersion = 1;
    this.semanticDataVersion = 1;
    this.labelTextVersion = 1;
    this.labelSourceVersion = 1;
    this.styleVersion = 1;
    this.selectedSetVersion = 0;
    this.hoveredId = -1;
    this.cameraActive = false;
    this.cameraTransitionActive = false;
    this.layoutActive = false;
    this.pointerActive = false;
    this.wheelActive = false;
    this.wheelQuietAt = null;
    this.viewProjection = new Float32Array(IDENTITY);
    this.right = new Float32Array([1, 0, 0]);
    this.forward = new Float32Array([0, 0, -1]);
    this.viewport = { width: 600, height: 200, pixelRatio: 1 };
    this.distance = 100;
    this.ids = Uint32Array.from({ length: 12 }, (_, id) => id);
    this.selectedIds = new Uint32Array(0);
    this.positions = new Float32Array(this.ids.length * 3);
    this.sizes = new Float32Array(this.ids.length);
    this.outlines = new Float32Array(this.ids.length);
    this.states = new Uint32Array(this.ids.length);
    this.activeIds = new Set(this.ids);
    this.cpuSceneRequests = 0;
    this.renderResourceRequests = 0;
    this.inCpuSceneAccess = false;
    this.textResolutionDuringCpuAccess = false;
    this.transientRequests = [];
    this.projectionCalls = [];
    this.positionReadRequests = 0;
    this.positionReadOptions = [];
    this._deferred = [];
    for (let id = 0; id < 6; id += 1) {
      this.positions[id * 3] = -0.8 + id * 0.16;
      this.sizes[id] = 0.08;
    }
    for (let id = 6; id < 12; id += 1) {
      this.positions[id * 3] = 1.2 + (id - 6) * 0.16;
      this.sizes[id] = 0.3;
    }
  }

  requestRender() {
    this.scheduler.requestRender();
  }

  isManualRendering() {
    return this.manual;
  }

  isRendererReady() {
    return this.rendererReady;
  }

  getIdentityEpoch() {
    return this.identityEpoch;
  }

  getPointerScreenPoint() {
    return this.pointerPoint ?? null;
  }

  getLabelRenderResources() {
    this.renderResourceRequests += 1;
    return { backend: 'webgpu' };
  }

  handleRendererWillChange() {
    this.rendererReady = false;
  }

  handleRendererChanged() {
    this.rendererReady = true;
  }

  handleNetworkReplaced() {
    this.identityEpoch += 1;
  }

  captureFrameSnapshot(config = {}, extra = {}) {
    return {
      requestId: extra.requestId ?? 0,
      capturedAt: extra.capturedAt ?? this.scheduler.now(),
      frameId: extra.frameId ?? 0,
      rendererGeneration: extra.rendererGeneration ?? this.rendererGeneration,
      deviceGeneration: extra.deviceGeneration ?? this.deviceGeneration,
      identityEpoch: extra.identityEpoch ?? this.identityEpoch,
      topologyVersion: extra.topologyVersion ?? this.topologyVersion,
      filterVersion: extra.filterVersion ?? this.filterVersion,
      positionVersion: extra.positionVersion ?? this.positionVersion,
      cameraVersion: extra.cameraVersion ?? this.cameraVersion,
      viewportVersion: extra.viewportVersion ?? this.viewportVersion,
      cameraTransitionVersion: extra.cameraTransitionVersion ?? this.cameraTransitionVersion,
      visibilityVersion: extra.visibilityVersion ?? this.visibilityVersion,
      semanticDataVersion: extra.semanticDataVersion ?? this.semanticDataVersion,
      labelTextVersion: extra.labelTextVersion ?? this.labelTextVersion,
      labelSourceVersion: extra.labelSourceVersion ?? this.labelSourceVersion,
      fontMetricsVersion: extra.fontMetricsVersion ?? 1,
      styleVersion: extra.styleVersion ?? this.styleVersion,
      selectionModeVersion: extra.selectionModeVersion ?? 1,
      selectedSetVersion: extra.selectedSetVersion ?? this.selectedSetVersion,
      focusSetVersion: extra.focusSetVersion ?? 0,
      integratedForcedSetVersion: extra.integratedForcedSetVersion ?? 0,
      configVersion: extra.configVersion ?? 1,
      viewport: { ...(extra.viewport ?? this.viewport) },
      viewProjection: new Float32Array(extra.viewProjection ?? this.viewProjection),
      right: new Float32Array(extra.right ?? this.right),
      forward: new Float32Array(extra.forward ?? this.forward),
      mode: extra.mode ?? '3d',
      projectionType: extra.projectionType ?? 'perspective',
      zoom: extra.zoom ?? 1,
      distance: extra.distance ?? this.distance,
      style: extra.style ?? {
        nodeSizeBase: 0,
        nodeSizeScale: 1,
        nodeOutlineWidthBase: 0,
        nodeOutlineWidthScale: 0,
        semanticZoomExponent: 0,
      },
      selectedIds: config.mode === 'selected-only'
        ? new Uint32Array(this.selectedIds)
        : new Uint32Array(0),
      activeCount: this.activeIds.size,
      backend: 'webgpu',
      interaction: {
        cameraActive: this.cameraActive || this.cameraTransitionActive,
        cameraTransitionActive: this.cameraTransitionActive,
        layoutActive: this.layoutActive,
        pointerActive: this.pointerActive,
        wheelActive: this.wheelActive,
        wheelQuietAt: this.wheelQuietAt,
      },
    };
  }

  _scene(config, extra = {}) {
    const frame = this.captureFrameSnapshot(config, extra);
    return {
      ...frame,
      ids: config.mode === 'selected-only'
        ? new Uint32Array(frame.selectedIds)
        : new Uint32Array(this.ids),
      positions: new Float32Array(this.positions),
      positionAddressing: 'node-id',
      positionStride: 3,
      sourcePositions: null,
      interpolationEnabled: false,
      interpolationFactor: 1,
      sizes: new Float32Array(this.sizes),
      outlines: new Float32Array(this.outlines),
      states: new Uint32Array(this.states),
      denseVisuals: false,
      defaultNodeSize: 0.08,
      defaultNodeOutlineWidth: 0,
      resolveStateScale: () => ({ sizeMul: 1, outlineMul: 1, discard: false }),
    };
  }

  withCpuSceneSnapshot(config, callback, extra = {}) {
    this.cpuSceneRequests += 1;
    if (!this.synchronousCpu) return null;
    this.inCpuSceneAccess = true;
    try {
      return callback(this._scene(config, extra));
    } finally {
      this.inCpuSceneAccess = false;
    }
  }

  requestTransientCpuScene(config, extra = {}) {
    const scene = this._scene(config, extra);
    this.transientRequests.push({ config: { ...config }, extra: { ...extra }, scene });
    if (!this.deferredAsync) return Promise.resolve(scene);
    return new Promise((resolve, reject) => {
      this._deferred.push({ resolve, reject, scene });
    });
  }

  resolveTransient(index = 0, scene = this._deferred[index]?.scene) {
    const deferred = this._deferred[index];
    if (!deferred) throw new Error(`No deferred transient request ${index}`);
    deferred.resolve(scene);
  }

  readRenderedPositionsById(ids, options = {}) {
    this.positionReadRequests += 1;
    this.positionReadOptions.push({ ...options });
    const positions = new Float32Array(ids.length * 3);
    for (let index = 0; index < ids.length; index += 1) {
      const source = Number(ids[index]) * 3;
      positions[index * 3] = this.positions[source];
      positions[index * 3 + 1] = this.positions[source + 1];
      positions[index * 3 + 2] = this.positions[source + 2];
    }
    return Promise.resolve({ ids: new Uint32Array(ids), positions });
  }

  resolveLabelTexts(ids) {
    if (this.inCpuSceneAccess) this.textResolutionDuringCpuAccess = true;
    return new Map(Array.from(ids, (raw) => {
      const id = Number(raw);
      return [id, `Node ${id}`];
    }));
  }

  getActiveMembership(ids, { selectedOnly = false } = {}) {
    return new Set(Array.from(ids, (id) => Number(id)).filter((id) => this.activeIds.has(id)
      && (!selectedOnly || this.selectedIds.includes(id))));
  }

  projectPositions(ids, positions, snapshot) {
    this.projectionCalls.push({ count: ids.length, cameraVersion: snapshot.cameraVersion });
    const result = new Map();
    const matrix = snapshot.viewProjection;
    const width = snapshot.viewport.width;
    const height = snapshot.viewport.height;
    for (let index = 0; index < ids.length; index += 1) {
      const offset = index * 3;
      const x = positions[offset];
      const y = positions[offset + 1];
      const z = positions[offset + 2];
      const cx = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
      const cy = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
      const cz = matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14];
      const cw = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
      if (![cx, cy, cz, cw].every(Number.isFinite) || Math.abs(cw) < 1e-12) continue;
      result.set(Number(ids[index]), {
        id: Number(ids[index]),
        anchorX: (cx / cw * 0.5 + 0.5) * width,
        anchorY: (1 - (cy / cw * 0.5 + 0.5)) * height,
        ndcZ: cz / cw,
        w: cw,
      });
    }
    return result;
  }
}

test('GPU-resident displayed anchors reproject in one bounded batch per frame', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false });
  const observer = new TrackedLabelObserver(host, {
    maxTrackedObservations: 8,
    sampleIntervalMs: 0,
  });
  const handles = [0, 1, 2].map((id) => ({ id, identityEpoch: 1 }));
  let snapshot = host.captureFrameSnapshot({}, { requestId: 1, frameId: 1 });

  assert.equal(observer.prefetch({ handles, snapshot, now: 0 }), true);
  await new Promise((resolve) => setImmediate(resolve));

  host.cameraVersion += 1;
  host.viewProjection = translatedView(-0.2);
  snapshot = host.captureFrameSnapshot({}, { requestId: 2, frameId: 2 });
  const tracked = observer.observe({ handles, snapshot, config: config(), now: 16 });

  assert.equal(tracked.displayedObservations.length, 3);
  assert.equal(host.projectionCalls.length, 1);
  assert.equal(host.projectionCalls[0].count, 3, 'resident labels share one projection call');
  assert.equal(host.projectionCalls[0].cameraVersion, host.cameraVersion);
  assert.equal(host.positionReadRequests, 1, 'camera-only movement reuses current world positions');
  assert.equal(host.positionReadOptions[0].preferCached, true);
  assert.equal(host.positionReadOptions[0].deferReadback, true);
  assert.equal(host.positionReadOptions[0].allowStaleVersion, true);
  assert.equal(host.positionReadOptions[0].maxStaleAgeMs, 50);
  assert.equal(host.positionReadOptions[0].priority, 'display-tracking');
  observer.destroy();
});

test('exact synchronous rendered positions replace stale async tracking in the same frame', () => {
  const host = new FakeLabelHost({ synchronousCpu: false });
  let synchronousReads = 0;
  host.readRenderedPositionsByIdSync = (ids) => {
    synchronousReads += 1;
    const positions = new Float32Array(ids.length * 3);
    for (let index = 0; index < ids.length; index += 1) {
      positions.set(host.positions.subarray(ids[index] * 3, ids[index] * 3 + 3), index * 3);
    }
    return {
      supported: true,
      ids: new Uint32Array(ids),
      positions,
      valid: new Uint8Array(ids.length).fill(1),
      positionVersion: host.positionVersion,
      sampledAt: host.scheduler.now(),
      stale: false,
    };
  };
  const observer = new TrackedLabelObserver(host, {
    maxTrackedObservations: 8,
    sampleIntervalMs: 33,
  });
  const handles = [0, 1, 2].map((id) => ({ id, identityEpoch: 1 }));
  let snapshot = host.captureFrameSnapshot({}, { requestId: 1, frameId: 1 });
  const first = observer.observe({ residentHandles: handles, snapshot, config: config(), now: 0 });
  const firstAnchor = first.displayedObservations[0].anchorX;

  assert.equal(first.displayedObservations.length, 3);
  assert.equal(synchronousReads, 1);
  assert.equal(host.positionReadRequests, 0, 'exact same-frame tracking starts no async read');

  host.positions[0] += 0.5;
  host.positionVersion += 1;
  host.scheduler.time = 16;
  snapshot = host.captureFrameSnapshot({}, { requestId: 2, frameId: 2 });
  const second = observer.observe({ residentHandles: handles, snapshot, config: config(), now: 16 });
  assert.equal(synchronousReads, 2);
  assert.notEqual(second.displayedObservations[0].anchorX, firstAnchor);
  assert.equal(observer.getDiagnostics().inFlightReadCount, 0);
  assert.equal(observer.getDiagnostics().pendingReadCount, 0);
  observer.destroy();
});

test('a cold forced hover bypasses tracking cadence without increasing steady-state read rate', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false });
  const observer = new TrackedLabelObserver(host, {
    maxTrackedObservations: 8,
    sampleIntervalMs: 33,
  });
  const snapshot = host.captureFrameSnapshot({}, { requestId: 1, frameId: 1 });
  const resident = [{ id: 0, identityEpoch: 1 }];

  observer.observe({ residentHandles: resident, snapshot, config: config(), now: 0 });
  await new Promise((resolve) => setImmediate(resolve));
  observer.observe({ residentHandles: resident, snapshot, config: config(), now: 1 });
  assert.equal(host.positionReadRequests, 1);

  const hover = { id: 7, identityEpoch: 1 };
  const cold = observer.observe({
    residentHandles: [...resident, hover],
    urgentHandles: [hover],
    snapshot,
    config: config(),
    now: 10,
  });
  assert.deepEqual(cold.displayedObservations.map((entry) => entry.id), [0]);
  assert.equal(host.positionReadRequests, 2, 'cold hover must not wait for the 33 ms cadence gate');
  assert.equal(observer.getDiagnostics().missingUrgentWorldCount, 1);

  await new Promise((resolve) => setImmediate(resolve));
  const warm = observer.observe({
    residentHandles: [...resident, hover],
    urgentHandles: [hover],
    snapshot,
    config: config(),
    now: 11,
  });
  assert.deepEqual(warm.displayedObservations.map((entry) => entry.id), [0, 7]);
  assert.equal(observer.getDiagnostics().missingUrgentWorldCount, 0);
  assert.equal(host.positionReadRequests, 2, 'a warm hover returns to the ordinary cadence');
  observer.destroy();
});

test('a newly re-entered warm but stale hover bypasses cadence only once', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false });
  const observer = new TrackedLabelObserver(host, {
    maxTrackedObservations: 8,
    sampleIntervalMs: 33,
  });
  const resident = [{ id: 0, identityEpoch: 1 }];
  const hover = { id: 7, identityEpoch: 1 };
  let snapshot = host.captureFrameSnapshot({}, { requestId: 1, frameId: 1 });

  observer.observe({
    residentHandles: [...resident, hover],
    urgentHandles: [hover],
    snapshot,
    config: config(),
    now: 0,
  });
  await new Promise((resolve) => setImmediate(resolve));
  observer.observe({ residentHandles: resident, urgentHandles: [], snapshot, config: config(), now: 1 });
  assert.equal(host.positionReadRequests, 1);

  host.positionVersion = 2;
  snapshot = host.captureFrameSnapshot({}, { requestId: 2, frameId: 2 });
  observer.observe({
    residentHandles: [...resident, hover],
    urgentHandles: [hover],
    snapshot,
    config: config(),
    now: 10,
  });
  assert.equal(host.positionReadRequests, 2, 're-entered stale hover gets one immediate refresh');

  host.positionVersion = 3;
  snapshot = host.captureFrameSnapshot({}, { requestId: 3, frameId: 3 });
  observer.observe({
    residentHandles: [...resident, hover],
    urgentHandles: [hover],
    snapshot,
    config: config(),
    now: 11,
  });
  assert.equal(host.positionReadRequests, 2, 'same active hover returns to bounded cadence');
  observer.destroy();
});

test('CPU displayed-anchor tracking reuses its bounded dense projection scratch', () => {
  const host = new FakeLabelHost({ synchronousCpu: true });
  const observer = new TrackedLabelObserver(host, {
    maxTrackedObservations: 8,
    sampleIntervalMs: 0,
  });
  const handles = [0, 1, 2].map((id) => ({ id, identityEpoch: 1 }));
  let snapshot = host.captureFrameSnapshot({}, { requestId: 1, frameId: 1 });

  const first = observer.observe({ handles, snapshot, config: config(), now: 0 });
  const scratch = observer._projectPositions;
  const firstAnchor = first.displayedObservations[0].anchorX;

  host.cameraVersion += 1;
  host.viewProjection = translatedView(-0.2);
  snapshot = host.captureFrameSnapshot({}, { requestId: 2, frameId: 2 });
  const second = observer.observe({ handles, snapshot, config: config(), now: 16 });

  assert.strictEqual(
    observer._projectPositions,
    scratch,
    'tracking frames reuse one observer-owned dense scratch array',
  );
  assert.ok(observer._projectPositions.length >= handles.length * 3);
  assert.notEqual(second.displayedObservations[0].anchorX, firstAnchor);
  assert.equal(host.projectionCalls.length, 2);
  observer.destroy();
});

test('tracking coalesces newest canonical IDs with residents without a history queue', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false });
  const calls = [];
  let releaseFirst;
  host.readRenderedPositionsById = (ids) => {
    calls.push(Array.from(ids));
    if (calls.length === 1) {
      return new Promise((resolve) => { releaseFirst = resolve; });
    }
    return Promise.resolve({
      ids: new Uint32Array(ids),
      positions: new Float32Array(ids.length * 3),
      positionVersion: host.positionVersion,
    });
  };
  const observer = new TrackedLabelObserver(host, {
    maxTrackedObservations: 8,
    sampleIntervalMs: 0,
  });
  const snapshot = host.captureFrameSnapshot({}, { requestId: 1, frameId: 1 });

  observer.prefetch({
    handles: [0, 1].map((id) => ({ id, identityEpoch: 1 })),
    snapshot,
    now: 0,
  });
  observer.observe({
    handles: [{ id: 2, identityEpoch: 1 }],
    snapshot,
    config: config(),
    now: 1,
  });
  observer.prefetch({
    handles: [3, 4].map((id) => ({ id, identityEpoch: 1 })),
    snapshot,
    now: 2,
  });

  releaseFirst({
    ids: Uint32Array.of(0, 1),
    positions: new Float32Array(6),
    positionVersion: host.positionVersion,
  });
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));

  assert.deepEqual(calls, [[0, 1], [2, 3, 4]]);
  assert.equal(observer.getDiagnostics().pendingReadCount, 0);
  observer.destroy();
});

test('deferred GPU tracking consumes the refreshed stable id cohort before a changing follow-up', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false });
  const calls = [];
  host.readRenderedPositionsById = (ids) => {
    calls.push(Array.from(ids));
    if (calls.length === 1) {
      return Promise.resolve({
        ids: new Uint32Array(ids),
        positions: null,
        deferred: true,
        reason: 'target-read-deferred',
      });
    }
    return Promise.resolve({
      ids: new Uint32Array(ids),
      positions: new Float32Array(ids.length * 3),
      positionVersion: host.positionVersion,
      sampledAt: host.scheduler.now(),
    });
  };
  const observer = new TrackedLabelObserver(host, {
    maxTrackedObservations: 8,
    sampleIntervalMs: 0,
  });
  const firstSnapshot = host.captureFrameSnapshot({}, { requestId: 1, frameId: 1 });
  observer.observe({
    residentHandles: [{ id: 0, identityEpoch: 1 }],
    snapshot: firstSnapshot,
    config: config(),
    now: 0,
  });
  await flushPromises();
  assert.equal(observer.getDiagnostics().deferredRetryCount, 1);

  host.scheduler.time = 1;
  const secondSnapshot = host.captureFrameSnapshot({}, { requestId: 2, frameId: 2 });
  observer.observe({
    residentHandles: [{ id: 0, identityEpoch: 1 }, { id: 1, identityEpoch: 1 }],
    snapshot: secondSnapshot,
    config: config(),
    now: 1,
  });
  await flushPromises();
  await flushPromises();

  assert.deepEqual(calls, [[0], [0], [0, 1]]);
  assert.equal(observer.getDiagnostics().deferredRetryCount, 0);
  observer.destroy();
});

test('tracking cache keeps residents hot while canonical generations churn', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false });
  const observer = new TrackedLabelObserver(host, {
    maxTrackedObservations: 4,
    sampleIntervalMs: 0,
  });
  const residents = [0, 1].map((id) => ({ id, identityEpoch: 1 }));
  let canonical = [4, 5].map((id) => ({ id, identityEpoch: 1 }));
  let snapshot = host.captureFrameSnapshot({}, { requestId: 1, frameId: 1 });

  observer.prefetch({ handles: canonical, snapshot, now: 0 });
  await new Promise((resolve) => setImmediate(resolve));
  observer.observe({
    residentHandles: residents,
    canonicalHandles: canonical,
    snapshot,
    config: config(),
    now: 1,
  });
  let diagnostics = observer.getDiagnostics();
  assert.equal(diagnostics.missingResidentWorldCount, 2);
  assert.equal(diagnostics.missingTargetOnlyWorldCount, 0);

  await new Promise((resolve) => setImmediate(resolve));
  observer.observe({
    residentHandles: residents,
    canonicalHandles: canonical,
    snapshot,
    config: config(),
    now: 2,
  });
  diagnostics = observer.getDiagnostics();
  assert.equal(diagnostics.missingResidentWorldCount, 0);
  assert.equal(diagnostics.cachedResidentWorldCount, 2);
  assert.equal(diagnostics.cachedTargetOnlyWorldCount, 2);

  for (const [generation, ids] of [[2, [6, 7]], [3, [8, 9]], [4, [10, 11]]]) {
    canonical = ids.map((id) => ({ id, identityEpoch: 1 }));
    snapshot = host.captureFrameSnapshot({}, {
      requestId: generation,
      frameId: generation,
    });
    observer.prefetch({ handles: canonical, snapshot, now: generation * 10 });
    await new Promise((resolve) => setImmediate(resolve));
    const tracked = observer.observe({
      residentHandles: residents,
      canonicalHandles: canonical,
      snapshot,
      config: config(),
      now: generation * 10 + 1,
    });
    diagnostics = observer.getDiagnostics();
    assert.deepEqual(
      tracked.displayedObservations.map((entry) => entry.id).sort((a, b) => a - b),
      [0, 1, ...ids],
    );
    assert.equal(diagnostics.missingResidentWorldCount, 0);
    assert.equal(diagnostics.missingTargetOnlyWorldCount, 0);
    assert.equal(diagnostics.cachedResidentWorldCount, 2);
    assert.equal(diagnostics.cachedTargetOnlyWorldCount, 2);
    assert.equal(diagnostics.cachedHistoricalWorldCount, 0);
    assert.equal(diagnostics.cachedWorldCount, 4);
  }

  assert.equal(
    host.positionReadRequests,
    5,
    'resident positions are read once and never re-read due to target-prefetch eviction',
  );
  observer.destroy();
});

function config(overrides = {}) {
  return {
    mode: 'auto',
    source: '$id',
    maxVisible: 6,
    minScreenRadiusPx: 0,
    offsetPx: 4,
    stability: 'responsive',
    responsiveness: 'responsive',
    maxChars: 20,
    maxRows: 1,
    ...overrides,
  };
}

function frame(system, host, now, frameId = Math.floor(now)) {
  host.scheduler.time = now;
  return system.onAfterRender({ frameId });
}

function activeResidentIds(system) {
  return system.transitionManager.displayedState
    .filter((state) => state.state !== 'exiting')
    .map((state) => Number(state.id))
    .sort((a, b) => a - b);
}

function sameMembership(left, right) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function targetIds(system) {
  return system._target.entries.map((entry) => Number(entry.id)).sort((a, b) => a - b);
}

function settleInitial(system, host) {
  frame(system, host, 0);
  let now = 0;
  for (let index = 0; index < 80 && !system.transitionManager.isQuiescent(); index += 1) {
    now += 25;
    host.scheduler.flushTimeouts(now);
    frame(system, host, now);
  }
  assert.equal(system.transitionManager.isQuiescent(), true, 'initial field settles in bounded Scheduler time');
  return now;
}

async function flushPromises() {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function installDeferredGpuReduction(system, host) {
  const calls = [];
  const pending = [];
  system._createWebGpuReductionWork = (snapshot) => {
    calls.push(snapshot);
    system._lastReducerBackend = 'webgpu';
    return new Promise((resolve) => {
      pending.push({
        resolve: () => resolve(system._buildTarget(host._scene(system.config, snapshot))),
      });
    });
  };
  return {
    calls,
    resolve(index = 0) {
      const request = pending[index];
      if (!request) throw new Error(`No deferred GPU reduction ${index}`);
      request.resolve();
    },
  };
}

test('off and empty selected-only modes request no candidate or position work', () => {
  const offHost = new FakeLabelHost();
  const offSystem = new LabelSystem(offHost, config({ mode: 'off' }));
  assert.equal(frame(offSystem, offHost, 0), false);
  assert.equal(offHost.cpuSceneRequests, 0);
  assert.equal(offHost.transientRequests.length, 0);
  assert.equal(offHost.renderResourceRequests, 0);
  offSystem.destroy();

  const selectedHost = new FakeLabelHost();
  const selectedSystem = new LabelSystem(selectedHost, config({ mode: 'selected-only' }));
  assert.equal(frame(selectedSystem, selectedHost, 0), true);
  assert.equal(selectedSystem.getDiagnostics().target.count, 0);
  assert.equal(selectedHost.cpuSceneRequests, 0);
  assert.equal(selectedHost.transientRequests.length, 0);
  assert.equal(selectedHost.renderResourceRequests, 0);
  selectedSystem.destroy();
});

test('usable WebGPU reduction is preferred when an exact CPU scene is also visible', async () => {
  const host = new FakeLabelHost({ synchronousCpu: true });
  const system = new LabelSystem(host, config());
  const gpu = installDeferredGpuReduction(system, host);

  frame(system, host, 0);

  assert.equal(gpu.calls.length, 1);
  assert.equal(host.cpuSceneRequests, 0, 'candidate selection does not scan the CPU-visible scene');
  assert.equal(host.transientRequests.length, 0);
  assert.equal(system.getDiagnostics().async.reducerBackend, 'webgpu');
  assert.equal(system.getDiagnostics().async.inFlightReductionCount, 1);

  gpu.resolve();
  await flushPromises();
  frame(system, host, 1);
  assert.ok(system.getDiagnostics().target.count > 0);
  system.destroy();
});

test('GPU-first target updates keep one in flight and coalesce only the newest snapshot', async () => {
  const host = new FakeLabelHost({ synchronousCpu: true });
  const system = new LabelSystem(host, config());
  const gpu = installDeferredGpuReduction(system, host);

  frame(system, host, 0);
  host.positionVersion = 2;
  host.cameraVersion = 2;
  host.viewportVersion = 2;
  host.viewProjection = translatedView(-0.2);
  frame(system, host, 100);
  host.cameraVersion = 3;
  host.viewportVersion = 3;
  host.viewProjection = translatedView(-0.4);
  frame(system, host, 200);

  assert.equal(gpu.calls.length, 1, 'the reducer is never probed while its first request is active');
  assert.equal(host.cpuSceneRequests, 0, 'an in-flight GPU request is not raced by a CPU scan');
  assert.equal(system._pendingSnapshot.cameraVersion, 3);
  assert.equal(system.getDiagnostics().async.pendingReductionCount, 1);

  gpu.resolve();
  await flushPromises();
  system.destroy();
});

test('unavailable WebGPU resources fall back to one exact CPU reduction', () => {
  const host = new FakeLabelHost({ synchronousCpu: true });
  const system = new LabelSystem(host, config());
  const productionReducer = system.reducer;
  let reductionCalls = 0;
  system.reducer = {
    reduce(request) {
      reductionCalls += 1;
      return productionReducer.reduce(request);
    },
  };

  frame(system, host, 0);

  assert.equal(host.renderResourceRequests, 1, 'WebGPU capability is probed once');
  assert.equal(reductionCalls, 1);
  assert.equal(host.transientRequests.length, 0);
  assert.equal(system.getDiagnostics().async.inFlightReductionCount, 0);
  assert.ok(system.getDiagnostics().target.count > 0);
  system.destroy();
});

test('large CPU-visible scenes skip the full scan and use the bounded sparse route', () => {
  const host = new FakeLabelHost({ synchronousCpu: true });
  const captureFrameSnapshot = host.captureFrameSnapshot.bind(host);
  host.captureFrameSnapshot = (runtimeConfig, extra) => ({
    ...captureFrameSnapshot(runtimeConfig, extra),
    activeCount: 1_000_000,
  });
  const system = new LabelSystem(host, config());
  system._gpuReducerFailed = true;

  frame(system, host, 0);

  assert.equal(host.cpuSceneRequests, 0, 'million-node fallback never enters the O(N) CPU reducer');
  assert.equal(host.transientRequests.length, 1);
  assert.ok(host.transientRequests[0].extra.maxNodes <= 4096);
  assert.equal(system.getDiagnostics().async.reducerBackend, 'cpu-sparse');
  system.destroy();
});

test('lower exact cutoff routes 1000 synchronously and 1001 through bounded sparse work', () => {
  const create = (activeCount) => {
    const host = new FakeLabelHost({ synchronousCpu: true });
    const captureFrameSnapshot = host.captureFrameSnapshot.bind(host);
    host.captureFrameSnapshot = (runtimeConfig, extra) => ({
      ...captureFrameSnapshot(runtimeConfig, extra),
      activeCount,
    });
    const system = new LabelSystem(host, config(), {
      experiments: { cpuPlanning: 'lower-exact-cutoff' },
    });
    system._gpuReducerFailed = true;
    return { host, system };
  };

  const exact = create(1000);
  frame(exact.system, exact.host, 0);
  assert.ok(exact.host.cpuSceneRequests > 0);
  assert.equal(exact.host.transientRequests.length, 0);
  assert.equal(exact.system.getDiagnostics().async.synchronousCpuNodeLimit, 1000);
  assert.equal(exact.system.getDiagnostics().async.reducerBackend, 'cpu-full');
  exact.system.destroy();

  const sparse = create(1001);
  frame(sparse.system, sparse.host, 0);
  assert.equal(sparse.host.cpuSceneRequests, 0);
  assert.equal(sparse.host.transientRequests.length, 1);
  assert.equal(sparse.system.getDiagnostics().async.reducerBackend, 'cpu-sparse');
  sparse.system.destroy();
});

test('a declined failed GPU route and unavailable exact CPU scene use bounded sparse fallback', () => {
  const host = new FakeLabelHost({ synchronousCpu: false });
  const system = new LabelSystem(host, config());
  system._gpuReducerFailed = true;

  frame(system, host, 0);

  assert.equal(host.renderResourceRequests, 0, 'a failed GPU backend is not repeatedly probed');
  assert.equal(host.cpuSceneRequests, 1);
  assert.equal(host.transientRequests.length, 1);
  assert.equal(system.getDiagnostics().async.reducerBackend, 'cpu-sparse');
  assert.equal(system.getDiagnostics().async.inFlightReductionCount, 1);
  system.destroy();
});

test('selected-only mode keeps its bounded exact CPU route when selections are nonempty', () => {
  const host = new FakeLabelHost({ synchronousCpu: true });
  host.selectedIds = Uint32Array.of(0, 1);
  host.getLabelRenderResources = () => {
    throw new Error('selected-only mode must decline WebGPU before requesting resources');
  };
  const system = new LabelSystem(host, config({ mode: 'selected-only' }));
  const productionReducer = system.reducer;
  let reducedCount = 0;
  system.reducer = {
    reduce(request) {
      reducedCount = request.sceneCandidates.count;
      return productionReducer.reduce(request);
    },
  };

  frame(system, host, 0);

  assert.equal(reducedCount, 2);
  assert.equal(host.transientRequests.length, 0);
  assert.ok(system.getDiagnostics().target.count > 0);
  system.destroy();
});

test('production CPU projection streams columnar fields without per-node row objects', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const productionReducer = system.reducer;
  let reductionRequest = null;
  system.reducer = {
    reduce(request) {
      reductionRequest = request;
      return productionReducer.reduce(request);
    },
  };

  frame(system, host, 0);

  assert.ok(reductionRequest);
  assert.equal(Object.hasOwn(reductionRequest, 'candidates'), false);
  assert.equal(reductionRequest.sceneCandidates.count, host.ids.length);
  assert.equal(reductionRequest.sceneCandidates.ids instanceof Uint32Array, true);
  assert.equal(typeof reductionRequest.sceneCandidates.anchorX, 'function');
  assert.equal(typeof reductionRequest.sceneCandidates.projectedAreaPx2, 'function');
  assert.equal(typeof reductionRequest.sceneCandidates.validityFlags, 'function');
  assert.equal(host.textResolutionDuringCpuAccess, false);
  system.destroy();
});

test('identity epoch reuse resets residents before the same numeric ids are admitted', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const settledAt = settleInitial(system, host);
  assert.equal(host.textResolutionDuringCpuAccess, false);
  assert.ok(system.transitionManager.displayedState.length > 0);
  assert.equal(
    system.transitionManager.displayedState.every((state) => state.identityEpoch === 1),
    true,
  );
  system.setHoverPolicy({ enabled: true, source: '$id' });
  system.onNodeHover({ state: 'in', index: 0, x: 100, y: 100 });
  assert.equal(system._hoverTarget?.id, 0);

  host.identityEpoch = 2;
  frame(system, host, settledAt + 69);
  assert.equal(system._hoverTarget, null, 'hover IDs never carry across identity epochs');
  assert.equal(system.getDiagnostics().hover.rendered, false);
  assert.equal(
    system.transitionManager.displayedState.some((state) => state.identityEpoch === 1),
    false,
  );
  frame(system, host, settledAt + 159);
  frame(system, host, settledAt + 160);
  frame(system, host, settledAt + 300);
  for (let now = settledAt + 325; now <= settledAt + 700
    && system.transitionManager.displayedState.length === 0; now += 25) {
    host.scheduler.flushTimeouts(now);
    frame(system, host, now);
  }
  assert.ok(system.transitionManager.displayedState.length > 0);
  assert.equal(
    system.transitionManager.displayedState.every((state) => state.identityEpoch === 2),
    true,
  );
  system.destroy();
});

test('Scheduler stop clears and restart re-arms convergence and transition deadlines without a burst', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  frame(system, host, 0);
  system.markSceneDirty();
  frame(system, host, 10);
  assert.equal(host.scheduler.scheduleCalls, 4, 'both invalidated Scheduler deadlines are replaced once');
  assert.equal(host.scheduler._scheduled.size, 2);
  const beforeTokens = system.transitionManager.tokenState;

  host.scheduler.stop();
  assert.equal(host.scheduler._scheduled.size, 0);
  host.scheduler.start(1010);
  frame(system, host, 1010);

  assert.equal(host.scheduler.scheduleCalls, 6);
  assert.equal(host.scheduler._scheduled.size, 2);
  assert.equal(system.transitionManager.tokenState.replacement, beforeTokens.replacement);
  assert.equal(system._lastCommit.additions, 0, 'the initial bounded batch already filled the target');
  assert.equal(system.transitionManager.tokenState.vacancy, beforeTokens.vacancy);
  assert.equal(
    system.transitionManager.tokenState.lastRefillAt,
    beforeTokens.lastRefillAt + 1000,
  );
  system.destroy();
});

test('camera renders track a changed target but only a fired Scheduler timeout changes membership', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const settledAt = settleInitial(system, host);
  assert.deepEqual(targetIds(system), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(activeResidentIds(system), [0, 1, 2, 3, 4, 5]);
  assert.equal(system.transitionManager.isQuiescent(), true);

  host.viewProjection = challengerFieldView(host);
  host.cameraVersion += 1;
  host.viewportVersion += 1;
  host.cameraActive = true;
  host.pointerActive = true;
  const motionAt = settledAt + 69;
  frame(system, host, motionAt);
  assert.ok(system.getDiagnostics().lastTick.reasons.includes('camera-motion'));

  assert.deepEqual(targetIds(system), [6, 7, 8, 9, 10, 11]);
  assert.deepEqual(
    activeResidentIds(system),
    [0, 1, 2, 3, 4, 5],
    'displayed membership remains separate while target dwell starts',
  );

  for (let now = motionAt + 70; now <= motionAt + 800; now += 20) {
    frame(system, host, now);
    assert.deepEqual(
      activeResidentIds(system),
      [0, 1, 2, 3, 4, 5],
      'camera/layout renders may refresh evidence but cannot authorize membership',
    );
  }
  host.cameraActive = false;
  host.pointerActive = false;
  const releasedAt = motionAt + 801;
  frame(system, host, releasedAt);
  assert.deepEqual(activeResidentIds(system), [0, 1, 2, 3, 4, 5]);
  const dueAt = Math.max(host.scheduler.now(), Math.min(...[...host.scheduler._scheduled.values()].map((entry) => entry.dueAt)));
  assert.ok(Number.isFinite(dueAt));

  frame(system, host, dueAt + 200);
  assert.deepEqual(
    activeResidentIds(system),
    [0, 1, 2, 3, 4, 5],
    'even a render after the due time cannot replace delivery of the timeout',
  );
  assert.ok(host.scheduler.flushTimeouts(dueAt + 200) > 0);
  frame(system, host, dueAt + 200);
  assert.deepEqual(activeResidentIds(system), targetIds(system));

  let convergenceAt = dueAt + 200;
  for (let index = 0; index < 40 && !system.transitionManager.isQuiescent(); index += 1) {
    convergenceAt += 25;
    host.scheduler.flushTimeouts(convergenceAt);
    frame(system, host, convergenceAt);
  }
  assert.equal(system.transitionManager.isQuiescent(), true);
  const before = activeResidentIds(system);
  frame(system, host, convergenceAt + 300);
  assert.deepEqual(activeResidentIds(system), before);
  assert.equal(system._lastCommit.changes.length, 0, 'a stopped camera produces no post-quiescence churn');
  system.destroy();
});

test('Scheduler deadline, not intervening render density, admits a persistent changed target', () => {
  const setup = () => {
    const host = new FakeLabelHost();
    const system = new LabelSystem(host, config());
    const settledAt = settleInitial(system, host);
    host.viewProjection = challengerFieldView(host);
    host.cameraVersion += 1;
    const changedAt = settledAt + 100;
    frame(system, host, changedAt);
    assert.deepEqual(targetIds(system), [6, 7, 8, 9, 10, 11]);
    assert.deepEqual(activeResidentIds(system), [0, 1, 2, 3, 4, 5]);
    const dueAt = system.getDiagnostics({ includeHistory: false }).pipeline.transitionWakeAt;
    assert.equal(dueAt, changedAt + 150);
    return { host, system, changedAt, dueAt };
  };

  const sparse = setup();
  const dense = setup();
  for (let now = dense.changedAt + 1; now < dense.dueAt; now += 7) {
    frame(dense.system, dense.host, now);
    assert.deepEqual(
      activeResidentIds(dense.system),
      [0, 1, 2, 3, 4, 5],
      'extra render/layout frames cannot grant membership time',
    );
  }
  assert.equal(
    dense.system.getDiagnostics({ includeHistory: false }).pipeline.transitionWakeAt,
    dense.dueAt,
    'extra frames preserve the same absolute Scheduler deadline',
  );
  assert.deepEqual(activeResidentIds(sparse.system), activeResidentIds(dense.system));

  for (const scenario of [sparse, dense]) {
    const requestsBefore = scenario.host.scheduler.renderRequests;
    assert.deepEqual(activeResidentIds(scenario.system), [0, 1, 2, 3, 4, 5]);
    frame(scenario.system, scenario.host, scenario.dueAt + 50);
    assert.deepEqual(
      activeResidentIds(scenario.system),
      [0, 1, 2, 3, 4, 5],
      'a render after the absolute due time still cannot impersonate the Scheduler callback',
    );
    const transitionHandle = scenario.system._transitionWakeHandle;
    const transitionTimeout = scenario.host.scheduler._scheduled.get(transitionHandle);
    assert.ok(transitionTimeout, 'the exact transition deadline remains armed');
    scenario.host.scheduler.time = scenario.dueAt + 50;
    scenario.host.scheduler._scheduled.delete(transitionHandle);
    transitionTimeout.callback(scenario.dueAt + 50);
    assert.ok(
      scenario.host.scheduler.renderRequests > requestsBefore
        || !sameMembership(activeResidentIds(scenario.system), [0, 1, 2, 3, 4, 5]),
      'the elapsed-time wake either requests or directly runs autonomous progress',
    );
    frame(scenario.system, scenario.host, scenario.dueAt + 50);
    assert.deepEqual(activeResidentIds(scenario.system), [6, 7, 8, 9, 10, 11]);
  }
  assert.deepEqual(activeResidentIds(sparse.system), activeResidentIds(dense.system));
  sparse.system.destroy();
  dense.system.destroy();
});

test('a material stopped-camera zoom adopts its newest complete target without a nudge', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const settledAt = settleInitial(system, host);
  assert.deepEqual(activeResidentIds(system), [0, 1, 2, 3, 4, 5]);

  // Represent one already-delivered, now-idle camera interaction. The target
  // field changes by six labels and the 3x perspective distance change is
  // well beyond the accumulated 180 px material-view threshold.
  host.viewProjection = challengerFieldView(host);
  host.distance = 300;
  host.cameraVersion += 1;
  host.viewportVersion += 1;
  const motionAt = settledAt + 69;
  frame(system, host, motionAt);

  assert.deepEqual(targetIds(system), [6, 7, 8, 9, 10, 11]);
  assert.deepEqual(
    activeResidentIds(system),
    [0, 1, 2, 3, 4, 5],
    'the delivery frame cannot declare its own programmatic camera pose stable',
  );
  assert.equal(system.getDiagnostics().convergence.cameraStable, false);
  assert.equal(system.getDiagnostics().convergence.cameraStabilityDwellMs, 120);

  const renderRequestsBeforeDeadline = host.scheduler.renderRequests;
  host.scheduler.flushTimeouts(motionAt + 79);
  frame(system, host, motionAt + 79);
  assert.deepEqual(activeResidentIds(system), [0, 1, 2, 3, 4, 5]);
  assert.ok(host.scheduler.flushTimeouts(motionAt + 80) > 0);
  assert.ok(
    host.scheduler.renderRequests > renderRequestsBeforeDeadline,
    'elapsed Scheduler time autonomously requests the endpoint evaluation',
  );
  frame(system, host, motionAt + 80);

  assert.deepEqual(activeResidentIds(system), targetIds(system));
  assert.equal(system._lastCommit.replacements, 6);
  assert.equal(
    new Set(system._lastCommit.changes.map((change) => change.committedAt)).size,
    1,
    'the complete independently placeable delta commits as one spatial transaction',
  );
  assert.equal(
    system._lastCommit.changes.every((change) => change.reason === 'material-view-change'),
    true,
  );
  assert.equal(system.getDiagnostics().convergence.throughputBasis, 'spatial-delta');
  assert.equal(system.getDiagnostics().convergence.replacementRatePerSecond, null);

  // Re-rendering the identical stopped camera cannot replay an interaction
  // history or drain a hidden queue.
  frame(system, host, motionAt + 81);
  assert.equal(system._lastCommit.changes.length, 0);
  system.destroy();
});

test('wheel idle schedules the exact Scheduler wake that adopts a material endpoint', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const settledAt = settleInitial(system, host);
  const motionAt = settledAt + 70;

  host.viewProjection = challengerFieldView(host);
  host.distance = 300;
  host.cameraVersion += 1;
  host.viewportVersion += 1;
  host.wheelActive = true;
  host.wheelQuietAt = motionAt + 121;
  frame(system, host, motionAt);

  assert.equal(system.getDiagnostics().convergence.baseInteractionQuiet, false);
  assert.equal(system._convergenceWakeAt, host.wheelQuietAt);
  assert.deepEqual(activeResidentIds(system), [0, 1, 2, 3, 4, 5]);

  const rendersBefore = host.scheduler.renderRequests;
  host.scheduler.flushTimeouts(host.wheelQuietAt);
  assert.ok(host.scheduler.renderRequests > rendersBefore);
  host.wheelActive = false;
  host.wheelQuietAt = null;
  frame(system, host, motionAt + 121);

  assert.deepEqual(activeResidentIds(system), targetIds(system));
  assert.equal(system._lastCommit.replacements, 6);
  assert.equal(
    system._lastCommit.changes.every((change) => change.reason === 'material-view-change'),
    true,
  );
  system.destroy();
});

test('a large round-trip zoom repairs its final field even when net displacement is zero', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const settledAt = settleInitial(system, host);
  const motionAt = settledAt + 70;
  host.wheelActive = true;
  host.wheelQuietAt = motionAt + 300;
  host.distance = 300;
  host.cameraVersion += 1;
  frame(system, host, motionAt);
  assert.ok(system._materialViewPeakDisplacementPx >= 180);

  // The endpoint is back at the original scale, but its independently
  // placeable target differs from the retained cohort. A delayed GPU result
  // cannot assume that returning the camera restored that cohort.
  host.distance = 100;
  host.viewProjection = challengerFieldView(host);
  host.cameraVersion += 1;
  frame(system, host, motionAt + 100);
  assert.equal(system._materialViewDisplacementPx, 0);
  assert.equal(system._materialViewAdoptionTargetVersion, system._target.targetVersion);
  assert.deepEqual(activeResidentIds(system), [0, 1, 2, 3, 4, 5]);

  host.scheduler.flushTimeouts(host.wheelQuietAt);
  host.wheelActive = false;
  host.wheelQuietAt = null;
  frame(system, host, motionAt + 300);
  assert.deepEqual(activeResidentIds(system), [6, 7, 8, 9, 10, 11]);
  assert.ok(system._lastCommit.changes.every((change) => change.reason === 'material-view-change'));
  assert.equal(system._materialViewPeakDisplacementPx, 0, 'successful adoption clears the excursion');
  system.destroy();
});

test('a settled 72 px zoom remains hysteretic and rebases without material adoption', () => {
  const host = new FakeLabelHost();
  host.viewport = { width: 900, height: 720, pixelRatio: 1 };
  const system = new LabelSystem(host, config());
  const settledAt = settleInitial(system, host);
  const initialIds = activeResidentIds(system);
  const motionAt = settledAt + 70;

  // Exactly 72 CSS px of apparent scale displacement was the reported WS
  // failure boundary. It is a spatial measurement independent of how many
  // wheel events or render frames produced it.
  host.distance = 100 / Math.exp(72 / 720);
  host.cameraVersion += 1;
  host.viewportVersion += 1;
  frame(system, host, motionAt);

  assert.equal(system._materialViewAdoptionTargetVersion, null);
  assert.equal(
    system.getDiagnostics().convergence.materialViewChangeThresholdPx,
    180,
  );
  const materialChanges = [];
  for (let now = motionAt + 120; now <= motionAt + 720; now += 120) {
    host.scheduler.flushTimeouts(now);
    frame(system, host, now);
    materialChanges.push(...system._lastCommit.changes.filter(
      (change) => change.reason === 'material-view-change',
    ));
  }

  assert.deepEqual(activeResidentIds(system), initialIds);
  assert.equal(materialChanges.length, 0);
  assert.equal(
    system._materialViewAnchorToken.cameraVersion,
    host.cameraVersion,
    'the quiet sub-material endpoint becomes the next spatial anchor',
  );
  assert.equal(system._materialViewDisplacementPx, 0);
  system.destroy();
});

test('camera orientation alone cannot arm whole-field adoption at any render cadence', () => {
  const angle = Math.PI / 4;
  const measure = (extraFrames) => {
    const host = new FakeLabelHost();
    host.viewport = { width: 900, height: 720, pixelRatio: 1 };
    const system = new LabelSystem(host, config());
    const settledAt = settleInitial(system, host);
    for (let index = 1; index <= extraFrames; index += 1) {
      frame(system, host, settledAt + index * 7);
    }
    host.forward = new Float32Array([Math.sin(angle), 0, -Math.cos(angle)]);
    host.right = new Float32Array([Math.cos(angle), 0, Math.sin(angle)]);
    host.cameraVersion += 1;
    frame(system, host, settledAt + extraFrames * 7 + 70);
    const displacement = system._materialViewDisplacementPx;
    system.destroy();
    return displacement;
  };
  const sparse = measure(0);
  const dense = measure(30);

  assert.equal(sparse, 0, 'rotation must retain local hysteresis after release');
  assert.ok(Math.abs(sparse - dense) < 1e-6, `${sparse} !== ${dense}`);
});

test('running layout advances the view anchor without arming a release transaction', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const settledAt = settleInitial(system, host);

  host.layoutActive = true;
  host.viewProjection = translatedView(-1.2);
  host.distance = 200;
  host.cameraVersion += 1;
  host.viewportVersion += 1;
  frame(system, host, settledAt + 70);

  assert.equal(system._materialViewAnchorToken.cameraDistance, 200);
  assert.equal(system._materialViewAnchorToken.layoutActive, true);
  assert.equal(system._materialViewAdoptionTargetVersion, null);
  assert.equal(
    system._lastCommit.changes.some((change) => change.reason === 'material-view-change'),
    false,
  );
  system.destroy();
});

test('material field adoption cannot consume a target from an obsolete scene snapshot', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const settledAt = settleInitial(system, host);
  system._materialViewAdoptionTargetVersion = system._target.targetVersion;
  const snapshot = host.captureFrameSnapshot(system.config, {
    configVersion: system._configVersion,
    selectionModeVersion: system._selectionModeVersion,
    fontMetricsVersion: system._fontMetricsVersion,
  });
  assert.equal(system._resolveConvergenceGovernor(snapshot, settledAt).transitionConfig.forceCanonicalAdoption, true);
  for (const version of ['cameraVersion', 'cameraTransitionVersion', 'viewportVersion', 'positionVersion', 'filterVersion']) {
    const newer = { ...snapshot, [version]: snapshot[version] + 1 };
    const result = system._resolveConvergenceGovernor(newer, settledAt);
    assert.equal(result.transitionConfig.forceCanonicalAdoption, false,
      `an older ${version} cannot define the new complete field`);
    assert.equal(system._materialViewAdoptionTargetVersion, system._target.targetVersion,
      'the pending material change is preserved for a current target');
  }
  system.destroy();
});

test('programmatic camera animation cannot consume material adoption on intermediate poses', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  let now = settleInitial(system, host);

  // Establish a zoomed endpoint as the adopted field.
  host.viewProjection = translatedView(-1.2);
  host.distance = 300;
  host.cameraVersion += 1;
  host.viewportVersion += 1;
  now += 70;
  frame(system, host, now);
  host.scheduler.flushTimeouts(now + 120);
  now += 120;
  frame(system, host, now);
  assert.deepEqual(activeResidentIds(system), [6, 7, 8, 9, 10, 11]);
  const adoptedZoomCameraVersion = system._materialViewAnchorToken.cameraVersion;

  const materialCommitsDuringAnimation = [];
  const poses = [[-0.9, 175], [-0.6, 150], [-0.3, 125], [0, 100]];
  for (const [index, [translation, distance]] of poses.entries()) {
    // Each pose is far enough apart for target cadence, but still inside the
    // 120 ms elapsed-time stability interval.
    now += 110;
    host.viewProjection = translatedView(translation);
    host.distance = distance;
    host.cameraTransitionActive = index < poses.length - 1;
    host.cameraTransitionVersion += index === poses.length - 1 ? 2 : 1;
    host.cameraVersion += 1;
    host.viewportVersion += 1;
    frame(system, host, now);
    materialCommitsDuringAnimation.push(...system._lastCommit.changes.filter(
      (change) => change.reason === 'material-view-change',
    ));
    assert.equal(system.getDiagnostics().convergence.cameraStable, false);
    assert.equal(
      system._materialViewAnchorToken.cameraVersion,
      adoptedZoomCameraVersion,
      'an intermediate pose must not advance the material-view anchor',
    );
  }
  assert.equal(materialCommitsDuringAnimation.length, 0);

  const endpointAt = now;
  assert.equal(system._convergenceWakeAt, endpointAt + 120);
  host.scheduler.flushTimeouts(endpointAt + 119);
  assert.notEqual(system._convergenceWakeHandle, null);
  assert.notEqual(system._materialViewAnchorToken.cameraVersion, host.cameraVersion);
  const renderRequestsBeforeEndpoint = host.scheduler.renderRequests;
  host.scheduler.flushTimeouts(endpointAt + 120);
  assert.equal(system._convergenceWakeHandle, null);
  assert.ok(host.scheduler.renderRequests > renderRequestsBeforeEndpoint);
  frame(system, host, endpointAt + 120);

  assert.equal(system.getDiagnostics().convergence.cameraStable, true);
  assert.equal(system._materialViewAnchorToken.cameraVersion, host.cameraVersion);
  assert.deepEqual(
    activeResidentIds(system),
    targetIds(system),
    JSON.stringify({
      convergence: system.getDiagnostics().convergence,
      target: targetIds(system),
      active: activeResidentIds(system),
      commit: system._lastCommit,
      marker: system._materialViewAdoptionTargetVersion,
    }),
  );
  assert.equal(
    new Set(system._lastCommit.changes.map((change) => change.committedAt)).size,
    1,
    'the latest endpoint delta is one spatial transaction at one Scheduler timestamp',
  );
  system.destroy();
});

test('sub-cadence camera tracking updates rendered anchors without selection or placement planning', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const rendered = [];
  system.renderer.render = (entries) => {
    rendered.push(entries.map((entry) => ({
      id: Number(entry.id),
      x: entry.x,
      y: entry.y,
      slot: entry.slot,
    })));
    return entries.length;
  };
  const settledAt = settleInitial(system, host);

  host.cameraActive = true;
  host.pointerActive = true;
  host.cameraVersion += 1;
  host.viewProjection = translatedView(-0.02);
  frame(system, host, settledAt + 69);
  const before = rendered.at(-1);
  const membershipBefore = system.transitionManager.displayedState.map((state) => ({
    key: state.key,
    slot: state.slot,
  }));

  let selectionCalls = 0;
  let transitionPlanCalls = 0;
  let placementCalls = 0;
  let textCalls = 0;
  let activeCalls = 0;
  const select = system.selector.select.bind(system.selector);
  const plan = system.transitionManager.plan.bind(system.transitionManager);
  const resolve = system.placementTracker.resolve.bind(system.placementTracker);
  const resolveTexts = host.resolveLabelTexts.bind(host);
  const getActiveMembership = host.getActiveMembership.bind(host);
  system.selector.select = (...args) => {
    selectionCalls += 1;
    return select(...args);
  };
  system.transitionManager.plan = (...args) => {
    transitionPlanCalls += 1;
    return plan(...args);
  };
  system.placementTracker.resolve = (...args) => {
    placementCalls += 1;
    return resolve(...args);
  };
  host.resolveLabelTexts = (...args) => {
    textCalls += 1;
    return resolveTexts(...args);
  };
  host.getActiveMembership = (...args) => {
    activeCalls += 1;
    return getActiveMembership(...args);
  };

  host.cameraVersion += 1;
  host.viewProjection = translatedView(-0.04);
  system._beginCanonicalAnimation();
  assert.equal(system.getDiagnostics().pipeline.canonicalAnimationActive, true);
  frame(system, host, settledAt + 85);
  const after = rendered.at(-1);

  assert.equal(system._targetDirty, true, 'camera target work remains scheduled at targetHz');
  assert.equal(system.getDiagnostics().pipeline.lastMode, 'tracking-only');
  assert.equal(system.getDiagnostics().pipeline.trackingOnlyFrames, 1);
  assert.equal(
    system.getDiagnostics().pipeline.canonicalAnimationActive,
    false,
    'a graph tracking frame retires the superseded cached animation owner',
  );
  assert.equal(selectionCalls, 0);
  assert.equal(transitionPlanCalls, 0);
  assert.equal(placementCalls, 0);
  assert.equal(textCalls, 0);
  assert.equal(activeCalls, 0);
  assert.deepEqual(
    system.transitionManager.displayedState.map((state) => ({ key: state.key, slot: state.slot })),
    membershipBefore,
    'tracking preserves membership and placement slots',
  );
  assert.deepEqual(after.map((entry) => entry.id), before.map((entry) => entry.id));
  assert.ok(
    after.some((entry, index) => Math.abs(entry.x - before[index].x) > 0.1),
    'current observer projections update the rendered transforms',
  );
  assert.equal(host.projectionCalls.at(-1).cameraVersion, host.cameraVersion);
  system.destroy();
});

test('ordinary conflict reflow uses placement dwell instead of forced canonical alignment', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const settledAt = settleInitial(system, host);
  const resident = system.transitionManager.displayedState.find((state) => (
    state.state !== 'exiting'
  ));
  assert.ok(resident);

  system._resolveConflictForcedReplacementKeys = () => {
    system._lastConflictReflowKeys = new Set([resident.key]);
    return new Set();
  };
  const resolve = system.placementTracker.resolve.bind(system.placementTracker);
  const configs = [];
  system.placementTracker.resolve = (args) => {
    configs.push(args.config ?? {});
    return resolve(args);
  };

  host.cameraActive = true;
  host.pointerActive = true;
  host.cameraVersion += 1;
  host.viewProjection = translatedView(-0.2);
  system._targetDirty = true;
  frame(system, host, settledAt + 100);

  assert.ok(configs.length > 0, 'persistent conflict reflow invokes placement');
  assert.equal(configs.at(-1).alignSharedToCanonical, false);
  assert.equal(
    configs.at(-1).alignSharedToCanonicalKeys,
    undefined,
    'ordinary conflict repair must retain per-slot dwell and cooldown',
  );
  system.destroy();
});

test('sub-cadence camera tracking keeps forced hover on the bounded fast path', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const hoverEntries = [];
  system.hoverOverlay.render = (entry) => {
    if (entry) hoverEntries.push({ id: Number(entry.id), x: entry.x, y: entry.y });
    return entry ? 1 : 0;
  };
  const settledAt = settleInitial(system, host);
  system.setHoverPolicy({ enabled: true, source: '$id' });
  system.onNodeHover({ state: 'in', index: 7, x: 300, y: 100 });

  host.cameraActive = true;
  host.pointerActive = true;
  host.cameraVersion += 1;
  host.viewProjection = translatedView(-0.02);
  frame(system, host, settledAt + 69);

  let transitionPlanCalls = 0;
  let placementCalls = 0;
  let textCalls = 0;
  let activeCalls = 0;
  const plan = system.transitionManager.plan.bind(system.transitionManager);
  const resolve = system.placementTracker.resolve.bind(system.placementTracker);
  const resolveTexts = host.resolveLabelTexts.bind(host);
  const getActiveMembership = host.getActiveMembership.bind(host);
  system.transitionManager.plan = (...args) => {
    transitionPlanCalls += 1;
    return plan(...args);
  };
  system.placementTracker.resolve = (...args) => {
    placementCalls += 1;
    return resolve(...args);
  };
  host.resolveLabelTexts = (...args) => {
    textCalls += 1;
    return resolveTexts(...args);
  };
  host.getActiveMembership = (...args) => {
    activeCalls += 1;
    return getActiveMembership(...args);
  };

  host.cameraVersion += 1;
  host.viewProjection = translatedView(-0.04);
  frame(system, host, settledAt + 85);

  assert.equal(system.getDiagnostics().pipeline.lastMode, 'tracking-only');
  assert.equal(transitionPlanCalls, 0);
  assert.equal(placementCalls, 0);
  assert.equal(activeCalls, 0);
  assert.equal(textCalls, 1, 'only the single forced hover text is resolved');
  assert.equal(hoverEntries.at(-1)?.id, 7);
  assert.equal(system.getDiagnostics().hover.rendered, true);
  system.destroy();
});

test('camera-only tracking snaps a changed slot offset instead of animating after motion', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  let rendered = [];
  system.renderer.render = (entries) => {
    rendered = entries.map((entry) => ({
      id: Number(entry.id),
      offset: { ...entry.offset },
      slot: entry.slot,
    }));
    return entries.length;
  };
  const settledAt = settleInitial(system, host);

  host.cameraActive = true;
  host.cameraVersion += 1;
  host.viewProjection = translatedView(-0.02);
  const motionAt = settledAt + 69;
  frame(system, host, motionAt);

  const resident = system.transitionManager._residents.values().next().value;
  const initialOffset = { ...resident.offset };
  resident.targetOffset = { x: initialOffset.x + 40, y: initialOffset.y };
  resident.offsetVelocity = { x: 0, y: 0 };
  resident.placementUpdatedAt = motionAt;
  system.transitionManager._lastStatus = {
    ...system.transitionManager._lastStatus,
    quiescent: false,
    needsAnotherTick: true,
    placementMovingCount: 1,
  };
  let placementCalls = 0;
  const resolve = system.placementTracker.resolve.bind(system.placementTracker);
  system.placementTracker.resolve = (...args) => {
    placementCalls += 1;
    return resolve(...args);
  };

  host.cameraVersion += 1;
  host.viewProjection = translatedView(-0.04);
  frame(system, host, motionAt + 16);
  const trackedResident = rendered.find((entry) => entry.id === Number(resident.id));

  assert.equal(system.getDiagnostics().pipeline.lastMode, 'tracking-only');
  assert.equal(placementCalls, 0);
  assert.equal(trackedResident.slot, resident.slot);
  assert.deepEqual(trackedResident.offset, resident.targetOffset);
  assert.equal(system.placementTracker.config.animateOffsets, false);
  system.destroy();
});

test('active target disagreement bypasses collision planning when transition has no action', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const rendered = [];
  system.renderer.render = (entries) => {
    rendered.push(entries.map((entry) => ({ id: Number(entry.id), x: entry.x, y: entry.y })));
    return entries.length;
  };
  const settledAt = settleInitial(system, host);

  host.cameraActive = true;
  host.pointerActive = true;
  host.cameraVersion += 1;
  host.viewProjection = challengerFieldView(host);
  frame(system, host, settledAt + 69);
  assert.ok(system.transitionManager.getDiagnostics().targetOnlyCount > 0);
  const before = rendered.at(-1);

  let planCalls = 0;
  let placementCalls = 0;
  let selectionCalls = 0;
  const plan = system.transitionManager.plan.bind(system.transitionManager);
  const resolve = system.placementTracker.resolve.bind(system.placementTracker);
  const select = system.selector.select.bind(system.selector);
  system.transitionManager.plan = (...args) => {
    planCalls += 1;
    return plan(...args);
  };
  system.placementTracker.resolve = (...args) => {
    placementCalls += 1;
    return resolve(...args);
  };
  system.selector.select = (...args) => {
    selectionCalls += 1;
    return select(...args);
  };

  host.cameraVersion += 1;
  host.positionVersion += 1;
  host.viewProjection = challengerFieldView(host, -0.02);
  frame(system, host, settledAt + 85);
  const after = rendered.at(-1);
  const diagnostics = system.getDiagnostics();

  assert.equal(system._targetDirty, true);
  assert.equal(planCalls, 1, 'the current snapshot still advances transition evidence');
  assert.equal(selectionCalls, 0, 'canonical selection remains target-rate limited');
  assert.equal(placementCalls, 0, 'no-action disagreement skips collision planning');
  assert.equal(diagnostics.pipeline.lastMode, 'transition-only');
  assert.ok(diagnostics.pipeline.placementBypassFrames >= 1);
  assert.ok(diagnostics.transition.targetOnlyCount > 0);
  assert.ok(
    after.some((entry, index) => Math.abs(entry.x - before[index].x) > 0.1),
    'resident anchors continue tracking during disagreement',
  );
  system.destroy();
});

test('canonical-current convergence never uses fast rates while camera tokens keep changing', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config({
    stability: 'balanced',
    responsiveness: 'balanced',
  }));

  frame(system, host, 0);
  for (const [now, translation] of [[100, -0.15], [200, -0.3], [300, -0.45], [400, -0.6]]) {
    host.cameraVersion += 1;
    host.viewProjection = translatedView(translation);
    frame(system, host, now);
    const convergence = system.getDiagnostics().convergence;
    assert.equal(convergence.mode, 'active');
    assert.equal(convergence.fastConvergence, false);
    assert.equal(convergence.dynamicTokenCurrent, true, 'synchronous target is current but not stable');
    assert.equal(convergence.targetWorkPending, false);
    assert.equal(convergence.stableForMs, 0, 'each new dynamic token restarts the generic dwell');
    assert.equal(convergence.replacementRatePerSecond, null);
    assert.equal(convergence.replacementBurst, null);
    assert.equal(convergence.vacancyFillRatePerSecond, null);
    assert.equal(convergence.vacancyBurst, null);
    assert.equal(convergence.reentryCooldownMs, 2400);
    assert.equal(convergence.enterDwellMs, 120);
    assert.equal(convergence.evidenceGraceMs, 250);
    assert.equal(convergence.throughputBasis, 'spatial-delta');
    assert.equal(convergence.maxReplacementBlockersPerAction, 8);
  }
  assert.deepEqual(
    system.getDiagnostics().lastTick.reasons,
    [],
    'each delivered camera generation is evaluated without queuing tick history',
  );
  system.destroy();
});

test('quiet canonical optimization preserves the active Scheduler membership envelope', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config({
    stability: 'balanced',
    responsiveness: 'balanced',
  }));

  frame(system, host, 0);
  let convergence = system.getDiagnostics().convergence;
  assert.equal(convergence.mode, 'active');
  assert.equal(convergence.dynamicTokenCurrent, true);
  assert.equal(convergence.targetWorkPending, false);
  assert.equal(convergence.stabilityDwellMs, 180);
  const membershipKeys = [
    'replacementRatePerSecond',
    'replacementBurst',
    'vacancyFillRatePerSecond',
    'vacancyBurst',
    'reentryCooldownMs',
    'placementRetryMs',
    'enterDwellMs',
    'evidenceGraceMs',
    'maxStickMs',
    'forceMaxStick',
  ];
  const activeMembershipPolicy = Object.fromEntries(
    membershipKeys.map((key) => [key, convergence[key]]),
  );

  frame(system, host, 179);
  convergence = system.getDiagnostics().convergence;
  assert.equal(convergence.mode, 'active');
  assert.equal(convergence.stableForMs, 179);
  assert.equal(convergence.replacementRatePerSecond, null);

  frame(system, host, 180);
  convergence = system.getDiagnostics().convergence;
  assert.equal(convergence.mode, 'canonical-current');
  assert.equal(convergence.fastConvergence, true);
  assert.equal(convergence.dynamicTokenCurrent, true);
  assert.equal(convergence.targetWorkPending, false);
  assert.equal(convergence.stableForMs, 180);
  assert.equal(convergence.replacementRatePerSecond, null);
  assert.equal(convergence.replacementBurst, null);
  assert.equal(convergence.vacancyFillRatePerSecond, null);
  assert.equal(convergence.vacancyBurst, null);
  assert.equal(convergence.reentryCooldownMs, 2400);
  assert.equal(convergence.enterDwellMs, 120);
  assert.equal(convergence.evidenceGraceMs, 250);
  assert.equal(convergence.throughputBasis, 'spatial-delta');
  assert.equal(convergence.maxReplacementBlockersPerAction, 8);
  assert.deepEqual(
    Object.fromEntries(membershipKeys.map((key) => [key, convergence[key]])),
    activeMembershipPolicy,
    'layout/camera activity state cannot select a different membership policy',
  );
  system.destroy();
});

test('running-layout render density cannot spend time-coherent liveness without a Scheduler wake', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config({
    stability: 'balanced',
    responsiveness: 'balanced',
  }));

  host.layoutActive = true;
  frame(system, host, 0);
  for (const now of [180, 360, 900, 1800, 3600]) {
    frame(system, host, now);
    const convergence = system.getDiagnostics().convergence;
    assert.equal(convergence.dynamicTokenCurrent, true);
    assert.equal(convergence.targetWorkPending, false);
    assert.equal(convergence.replacementRatePerSecond, null);
    assert.equal(convergence.forceMaxStick, false);
    assert.equal(convergence.allowSoftMembershipActions, false);
    assert.deepEqual(
      activeResidentIds(system),
      [],
      'layout/render frames do not fill even after the elapsed dwell has passed',
    );
  }

  host.layoutActive = false;
  frame(system, host, 3601);
  assert.equal(system.getDiagnostics().convergence.fastConvergence, true);
  assert.deepEqual(activeResidentIds(system), []);
  assert.ok(host.scheduler.flushTimeouts(3601) > 0);
  frame(system, host, 3601);
  assert.deepEqual(activeResidentIds(system), targetIds(system));
  system.destroy();
});

test('an otherwise idle exact-current target schedules both adoption and final quiet-state wakes', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config({
    stability: 'balanced',
    responsiveness: 'balanced',
  }));

  const settledAt = settleInitial(system, host);
  assert.equal(system.transitionManager.isQuiescent(), true);
  assert.equal(host.scheduler._scheduled.size, 0);

  system._invalidateConvergence();
  const renderRequestsBefore = host.scheduler.renderRequests;
  const invalidatedAt = settledAt + 100;
  frame(system, host, invalidatedAt);
  let diagnostics = system.getDiagnostics({ includeHistory: false });
  assert.equal(diagnostics.convergence.stableForMs, 0);
  assert.equal(diagnostics.pipeline.convergenceWakePending, true);
  assert.equal(host.scheduler._scheduled.size, 1);
  assert.equal(system.transitionManager.isQuiescent(), true);

  assert.equal(host.scheduler.flushTimeouts(invalidatedAt + 79), 0);
  assert.equal(host.scheduler.renderRequests, renderRequestsBefore);
  assert.equal(host.scheduler.flushTimeouts(invalidatedAt + 80), 1);
  assert.equal(host.scheduler.renderRequests, renderRequestsBefore + 1);

  frame(system, host, invalidatedAt + 80);
  diagnostics = system.getDiagnostics({ includeHistory: false });
  assert.equal(diagnostics.convergence.canonicalAdoptionEligible, true);
  assert.equal(diagnostics.pipeline.convergenceWakePending, true);
  assert.equal(host.scheduler._scheduled.size, 1);
  assert.equal(host.scheduler.flushTimeouts(invalidatedAt + 179), 0);
  assert.equal(host.scheduler.flushTimeouts(invalidatedAt + 180), 1);
  frame(system, host, invalidatedAt + 180);
  diagnostics = system.getDiagnostics({ includeHistory: false });
  assert.equal(diagnostics.convergence.fastConvergence, true);
  assert.equal(diagnostics.pipeline.convergenceWakePending, false);
  assert.equal(host.scheduler._scheduled.size, 0);
  system.destroy();
});

test('forced max-stick still waits for a Scheduler signal independent of gesture state', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config({
    stability: 'balanced',
    responsiveness: 'balanced',
  }), { experiments: { retentionLiveness: 'forced-max-stick' } });

  const settledAt = settleInitial(system, host);
  assert.deepEqual(activeResidentIds(system), [0, 1, 2, 3, 4, 5]);
  assert.equal(system.transitionManager.isQuiescent(), true);

  const calls = [];
  const supersede = system.transitionManager.supersedeToCanonical.bind(system.transitionManager);
  system.transitionManager.supersedeToCanonical = (input) => {
    calls.push(input);
    return supersede(input);
  };

  host.cameraActive = true;
  host.pointerActive = true;
  host.cameraVersion += 1;
  host.viewProjection = challengerFieldView(host);
  const motionAt = settledAt + 100;
  frame(system, host, motionAt);
  assert.deepEqual(targetIds(system), [6, 7, 8, 9, 10, 11]);
  assert.equal(system.getDiagnostics().convergence.dynamicTokenCurrent, true);

  frame(system, host, motionAt + 901);
  assert.equal(calls.length, 0);
  assert.deepEqual(
    activeResidentIds(system),
    [0, 1, 2, 3, 4, 5],
    'forced liveness cannot make a pointer/render event into a membership clock',
  );

  host.cameraActive = false;
  host.pointerActive = false;
  frame(system, host, motionAt + 902);
  assert.equal(calls.length, 0, 'release never installs an all-at-once canonical epoch');
  assert.equal(system._lastCommit.replacements, 0);
  const firstDueAt = Math.max(host.scheduler.now(), Math.min(...[...host.scheduler._scheduled.values()].map((entry) => entry.dueAt)));
  assert.ok(Number.isFinite(firstDueAt));
  assert.ok(host.scheduler.flushTimeouts(firstDueAt) > 0);
  frame(system, host, firstDueAt);
  assert.notDeepEqual(activeResidentIds(system), [0, 1, 2, 3, 4, 5]);

  let autonomousAt = firstDueAt;
  for (let index = 0; index < 80 && !sameMembership(activeResidentIds(system), targetIds(system)); index += 1) {
    autonomousAt += 25;
    host.scheduler.flushTimeouts(autonomousAt);
    frame(system, host, autonomousAt);
  }
  assert.deepEqual(activeResidentIds(system), targetIds(system));

  const postReleaseChanges = [];
  const postReleaseStartAt = Math.max(motionAt + 1002, autonomousAt + 100);
  for (let now = postReleaseStartAt; now <= postReleaseStartAt + 900; now += 100) {
    frame(system, host, now);
    const ordinary = system._lastCommit.changes.filter((change) => (
      change.reason !== 'canonical-supersession'
    ));
    if (ordinary.length > 0) postReleaseChanges.push({ now, changes: ordinary });
    assert.equal(
      system._lastCommit.changes.some((change) => change.reason === 'canonical-supersession'),
      false,
    );
  }
  assert.equal(calls.length, 0);
  frame(system, host, postReleaseStartAt + 1100);
  assert.equal(system.transitionManager.isQuiescent(), true);
  const transition = system.transitionManager.getDiagnostics();
  assert.ok(
    (transition.targetOnlyCount === 0 && transition.displayOnlyCount === 0)
      || transition.stableWithCanonicalMismatch,
    'quiet state either reaches the target or keeps a valid hysteresis-stable field',
  );
  assert.deepEqual(postReleaseChanges, [], 'release only completes fades; it does not drain membership work');
  system.destroy();
});

test('large spatial changes update from Scheduler deadlines while the pointer stays held', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const settledAt = settleInitial(system, host);
  const initial = activeResidentIds(system);
  host.cameraActive = true;
  host.pointerActive = true;
  host.cameraVersion += 1;
  host.viewProjection = challengerFieldView(host);
  const motionAt = settledAt + 100;
  frame(system, host, motionAt);
  frame(system, host, motionAt + 1000);
  assert.deepEqual(activeResidentIds(system), initial, 'renders alone cannot authorize changes');
  for (let now = motionAt + 1001; now < motionAt + 3000; now += 25) {
    host.scheduler.flushTimeouts(now);
    frame(system, host, now);
  }
  assert.equal(host.pointerActive, true);
  assert.deepEqual(activeResidentIds(system), targetIds(system));
  assert.notDeepEqual(activeResidentIds(system), initial);
  host.cameraActive = false;
  host.pointerActive = false;
  for (let now = motionAt + 3000; now < motionAt + 4000; now += 25) {
    host.scheduler.flushTimeouts(now);
    frame(system, host, now);
    assert.equal(system._lastCommit.changes.length, 0, 'release has no membership backlog');
  }
  system.destroy();
});

test('quiet membership handoffs crossfade distinct node identities at their own anchors', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config({
    stability: 'responsive',
    responsiveness: 'balanced',
  }));

  const settledAt = settleInitial(system, host);
  assert.equal(system.transitionManager.isQuiescent(), true);

  const renderedEpochs = [];
  const originalRender = system.renderer.render.bind(system.renderer);
  system.renderer.render = (entries, ...args) => {
    renderedEpochs.push(entries.map((entry) => ({ ...entry })));
    return originalRender(entries, ...args);
  };

  host.cameraActive = true;
  host.pointerActive = true;
  host.cameraVersion += 1;
  host.viewProjection = translatedView(-1.2);
  const motionAt = settledAt + 100;
  frame(system, host, motionAt);
  frame(system, host, motionAt + 450);
  assert.equal(system._lastCommit.changes.length, 0);
  host.cameraActive = false;
  host.pointerActive = false;
  frame(system, host, motionAt + 451);
  assert.equal(system._lastCommit.changes.length, 0);
  assert.ok(host.scheduler.flushTimeouts(motionAt + 451) > 0);
  frame(system, host, motionAt + 451);
  const replacement = system._lastCommit.changes.find((change) => change.action === 'replace') ?? null;
  assert.ok(replacement, 'the fired Scheduler timeout begins the membership handoff');
  assert.notEqual(replacement.id, replacement.incumbentId);
  assert.notEqual(replacement.reason, 'canonical-supersession');

  const rendered = renderedEpochs.at(-1);
  const entrant = rendered.find((entry) => Number(entry.id) === Number(replacement.id));
  const incumbent = rendered.find((entry) => Number(entry.id) === Number(replacement.incumbentId));
  assert.ok(entrant && incumbent, 'both identities coexist during the crossfade');
  assert.equal(entrant.state, 'entering');
  assert.equal(incumbent.state, 'exiting');
  assert.ok(entrant.opacity <= 0.05);
  assert.ok(incumbent.opacity >= 0.95);
  assert.ok(
    entrant.anchorX !== incumbent.anchorX || entrant.anchorY !== incumbent.anchorY,
    'the two fading DOM labels remain anchored to different nodes',
  );

  const diagnostics = system.getDiagnostics({ includeHistory: false });
  assert.equal(diagnostics.pipeline.canonicalSupersessions, 0);
  assert.ok(host.scheduler.renderRequests > 0, 'the fade requests visual progress without changing identity');
  system.destroy();
});

test('async reduction keeps one request in flight and reprojects only the newest camera snapshot', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false, deferredAsync: true });
  const system = new LabelSystem(host, config());
  frame(system, host, 0);
  assert.equal(host.transientRequests.length, 1);
  assert.equal(system.getDiagnostics().async.inFlightReductionCount, 1);

  host.cameraVersion = 2;
  host.viewportVersion = 2;
  host.viewProjection = translatedView(-0.2);
  frame(system, host, 60);
  assert.equal(host.transientRequests.length, 1);
  assert.equal(system.getDiagnostics().async.pendingReductionCount, 1);
  const firstPendingCamera = system._pendingSnapshot.cameraVersion;

  host.cameraVersion = 3;
  host.viewportVersion = 3;
  host.viewProjection = translatedView(-0.4);
  frame(system, host, 120);
  assert.equal(host.transientRequests.length, 1);
  assert.equal(system._pendingSnapshot.cameraVersion, 3);
  assert.notEqual(system._pendingSnapshot.cameraVersion, firstPendingCamera);

  host.resolveTransient(0);
  await flushPromises();
  assert.equal(system.getDiagnostics().async.inFlightReductionCount, 0);
  assert.equal(system.getDiagnostics().async.pendingReductionCount, 1);

  frame(system, host, 180);
  assert.equal(system._targetDirty, false, 'the bounded scene is current after camera reprojection');
  assert.equal(host.transientRequests.length, 1, 'camera motion does not repeat the position readback');
  assert.equal(system._target.snapshotToken.cameraVersion, 3);
  assert.equal(system._target.snapshotToken.viewportVersion, 3);
  assert.equal(system.getDiagnostics().pipeline.sparseCameraReprojections, 1);
  assert.equal(system.getDiagnostics().async.pendingReductionCount, 0);
  host.cameraVersion = 4;
  host.viewportVersion = 4;
  host.viewProjection = translatedView(-0.8);
  frame(system, host, 250);
  assert.equal(host.transientRequests.length, 1, 'settlement does not queue a duplicate readback');
  assert.equal(system._target.snapshotToken.cameraVersion, 4);
  assert.equal(system.getDiagnostics().pipeline.sparseCacheReprojections, 1);

  host.positionVersion = 2;
  frame(system, host, 330);
  assert.equal(host.transientRequests.length, 2, 'a position generation change invalidates the cache');
  assert.equal(system._sparseSceneCache, null);
  system.destroy();
});

test('a coalesced async follow-up can complete synchronously without a stuck pending flag', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false, deferredAsync: true });
  const system = new LabelSystem(host, config());
  frame(system, host, 0);
  host.positionVersion = 2;
  host.cameraVersion = 2;
  host.viewportVersion = 2;
  host.viewProjection = translatedView(-1.2);
  frame(system, host, 60);
  assert.equal(system.getDiagnostics().async.pendingReductionCount, 1);

  host.resolveTransient(0);
  await flushPromises();
  host.synchronousCpu = true;
  frame(system, host, 61);
  assert.deepEqual(targetIds(system), [], 'the old position generation is not reprojected');
  assert.equal(system._coalescedReductionPending, true);
  frame(system, host, 111);

  assert.deepEqual(targetIds(system), [6, 7, 8, 9, 10, 11]);
  assert.equal(system._coalescedReductionPending, false);
  assert.equal(system.getDiagnostics().async.pendingReductionCount, 0);
  system.destroy();
});

test('a camera reprojection failure falls back without escaping the render hook', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false, deferredAsync: true });
  const system = new LabelSystem(host, config());
  const buildTarget = system._buildTarget.bind(system);
  let buildCalls = 0;
  system._buildTarget = (...args) => {
    buildCalls += 1;
    if (buildCalls === 2) throw new Error('synthetic reprojection failure');
    return buildTarget(...args);
  };

  frame(system, host, 0);
  host.cameraVersion = 2;
  host.viewportVersion = 2;
  host.viewProjection = translatedView(-1.2);
  frame(system, host, 120);
  host.resolveTransient(0);
  await flushPromises();

  assert.doesNotThrow(() => frame(system, host, 180));
  assert.deepEqual(targetIds(system), []);
  assert.equal(system.getDiagnostics().lastTick.staleDropReason, 'dynamic-version');
  assert.match(system.getDiagnostics().async.failureReason, /synthetic reprojection failure/);
  assert.equal(system.getDiagnostics().pipeline.sparseCameraReprojections, 0);
  assert.equal(host.transientRequests.length, 2, 'the newest scene is requested after fallback');
  system.destroy();
});

test('a quiet camera-only mismatch reprojects the bounded scene without replaying history', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false, deferredAsync: true });
  const system = new LabelSystem(host, config());
  host.pointerActive = true;
  host.cameraActive = true;
  frame(system, host, 0);
  assert.equal(host.transientRequests.length, 1);

  host.cameraVersion = 2;
  host.viewportVersion = 2;
  host.viewProjection = translatedView(-0.4);
  frame(system, host, 60);
  host.cameraVersion = 3;
  host.viewportVersion = 3;
  host.viewProjection = translatedView(-1.2);
  frame(system, host, 120);

  host.pointerActive = false;
  host.cameraActive = false;
  frame(system, host, 180);

  host.resolveTransient(0);
  await flushPromises();
  frame(system, host, 181);
  assert.deepEqual(targetIds(system), [6, 7, 8, 9, 10, 11]);
  assert.equal(system._target.snapshotToken.cameraVersion, 3);
  assert.equal(system._targetDirty, false);
  assert.ok(system._lastCommit.additions <= 8, 'release admits only one bounded vacancy batch');
  assert.ok(activeResidentIds(system).every((id) => targetIds(system).includes(id)));
  assert.equal(
    system._lastCommit.changes.some((change) => change.reason === 'canonical-supersession'),
    false,
  );
  assert.equal(system.getDiagnostics().lastTick.staleDropReason, null);
  assert.equal(system.getDiagnostics().pipeline.sparseCameraReprojections, 1);
  assert.equal(host.transientRequests.length, 1, 'release reuses the existing bounded positions');
  frame(system, host, 231);
  assert.equal(host.transientRequests.length, 1, 'no post-release readback is queued');
  system.destroy();
});

test('an interpolating sparse scene is not reused as camera-current geometry', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false, deferredAsync: true });
  const system = new LabelSystem(host, config());
  frame(system, host, 0);
  host.transientRequests[0].scene.renderedPositionMetadata = {
    interpolationFactor: 0.5,
    stale: false,
    positionLagged: false,
  };

  host.cameraVersion = 2;
  host.viewportVersion = 2;
  host.viewProjection = translatedView(-1.2);
  frame(system, host, 120);
  host.resolveTransient(0);
  await flushPromises();
  frame(system, host, 180);

  assert.deepEqual(targetIds(system), [], 'incomplete interpolation cannot settle after release');
  assert.equal(system.getDiagnostics().lastTick.staleDropReason, 'dynamic-version');
  assert.equal(system.getDiagnostics().pipeline.sparseCameraReprojections, 0);
  assert.equal(host.transientRequests.length, 2, 'current rendered positions are requested once');
  system.destroy();
});

test('a quiet position mismatch is rejected and requests only the newest scene', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false, deferredAsync: true });
  const system = new LabelSystem(host, config());
  host.pointerActive = true;
  host.cameraActive = true;
  frame(system, host, 0);
  assert.equal(host.transientRequests.length, 1);

  host.positionVersion = 2;
  host.cameraVersion = 2;
  host.viewportVersion = 2;
  host.viewProjection = translatedView(-1.2);
  frame(system, host, 120);
  host.pointerActive = false;
  host.cameraActive = false;

  host.resolveTransient(0);
  await flushPromises();
  frame(system, host, 180);
  assert.deepEqual(targetIds(system), [], 'old positions never become the quiet canonical target');
  assert.equal(system.getDiagnostics().lastTick.staleDropReason, 'dynamic-version');
  assert.equal(system.getDiagnostics().pipeline.sparseCameraReprojections, 0);
  assert.equal(host.transientRequests.length, 2, 'one request replaces the stale position generation');
  assert.equal(host.transientRequests[1].extra.positionVersion, 2);
  assert.equal(host.transientRequests[1].extra.cameraVersion, 2);
  system.destroy();
});

test('a recently completed position-lagged target can make hysteretic progress only while layout is active', async () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const settledAt = settleInitial(system, host);
  const initialResidents = activeResidentIds(system);
  assert.deepEqual(initialResidents, [0, 1, 2, 3, 4, 5]);

  // Make the larger second group occupy the same screen region, then force the
  // WebGL-style sparse path. The layout advances its position generation once
  // more while that bounded read is in flight.
  for (let id = 6; id < 12; id += 1) {
    host.positions[id * 3] = -0.8 + (id - 6) * 0.16;
  }
  host.synchronousCpu = false;
  host.deferredAsync = true;
  host.layoutActive = true;
  host.positionVersion = 2;
  system.markSceneDirty();
  const motionAt = settledAt + 100;
  frame(system, host, motionAt);
  assert.equal(host.transientRequests.length, 1);

  host.positionVersion = 3;
  frame(system, host, motionAt + 60);
  host.scheduler.time = motionAt + 100;
  host.resolveTransient(0);
  await flushPromises();
  frame(system, host, motionAt + 101);

  assert.deepEqual(targetIds(system), [6, 7, 8, 9, 10, 11]);
  assert.equal(system._target.snapshotToken.positionVersion, 2);
  assert.equal(system.getDiagnostics({ includeHistory: false }).target.placementLagEligible, true);
  assert.equal(
    system.getDiagnostics({ includeHistory: false }).convergence.canonicalAdoptionEligible,
    false,
    'bounded-lag geometry never qualifies canonical convergence',
  );

  const targetHandles = system._target.entries.map((entry) => entry.handle);
  const activeSnapshot = host.captureFrameSnapshot(system.config, {
    configVersion: system._configVersion,
    selectionModeVersion: system._selectionModeVersion,
    fontMetricsVersion: system._fontMetricsVersion,
  });
  const activeObservations = system._prepareObservations(
    [],
    targetHandles,
    activeSnapshot,
    motionAt + 101,
  );
  assert.equal(activeObservations.every((entry) => entry.currentProjection === false), true);
  assert.equal(activeObservations.every((entry) => entry.placementProjectionUsable === true), true);
  assert.equal(activeObservations.every((entry) => entry.projectionFreshness === 'bounded-lag'), true);

  frame(system, host, motionAt + 260);
  assert.deepEqual(
    activeResidentIds(system),
    initialResidents,
    'the target-rate/layout render after the dwell cannot authorize progress',
  );
  assert.ok(host.scheduler.flushTimeouts(motionAt + 260) > 0);
  frame(system, host, motionAt + 260);
  assert.notDeepEqual(
    activeResidentIds(system),
    initialResidents,
    'the absolute Scheduler wake can use bounded layout-lag geometry without freezing',
  );
  const ordinaryChanges = system._lastCommit.changes.filter((change) => change.hardInvalid !== true);
  assert.ok(ordinaryChanges.length > 1, 'eligible changes are not serialized by a rate queue');
  assert.equal(
    ordinaryChanges.every((change) => (
      change.reason === 'target-improvement' || change.reason === 'max-stick'
    )),
    true,
  );

  host.layoutActive = false;
  const quietSnapshot = host.captureFrameSnapshot(system.config, {
    configVersion: system._configVersion,
    selectionModeVersion: system._selectionModeVersion,
    fontMetricsVersion: system._fontMetricsVersion,
  });
  const quietObservations = system._prepareObservations([], targetHandles, quietSnapshot, motionAt + 261);
  assert.equal(
    quietObservations.some((entry) => entry.placementProjectionUsable === true),
    false,
    'release immediately disables approximate admission geometry',
  );

  host.layoutActive = true;
  const expiredObservations = system._prepareObservations(
    [],
    targetHandles,
    activeSnapshot,
    system._targetPlacementCompletedAt + 1001,
  );
  assert.equal(
    expiredObservations.some((entry) => entry.placementProjectionUsable === true),
    false,
    'completion-age expiry prevents an old target from driving later admissions',
  );
  system.destroy();
});

test('long-lag retention uses displayed scale while short-lag scores stay stable', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const settledAt = settleInitial(system, host);
  const resident = system.transitionManager.getResidentHandles()[0];
  const retainedArea = system._entryByKey.get(labelHandleKey(resident)).areaBand;
  host.layoutActive = true;
  host.positionVersion += 1;
  const snapshot = host.captureFrameSnapshot(system.config, {
    configVersion: system._configVersion,
    selectionModeVersion: system._selectionModeVersion,
    fontMetricsVersion: system._fontMetricsVersion,
  });
  const raw = { id: resident.id, anchorX: 100, anchorY: 100, w: 1,
    positionVersion: host.positionVersion - 1, sampledAt: settledAt - 1000,
    projectedAreaPx2: 1, semanticBand: 2, anchorInViewport: true };
  const observation = system._prepareObservations([raw], [resident], snapshot, settledAt + 69)[0];
  assert.ok(observation.areaBand < retainedArea,
    'a long-delayed tracking sample must not preserve old zoomed-in priority indefinitely');
  assert.equal(observation.semanticBand, 2, 'selected/highlighted priority is preserved');
  assert.equal(Number.isFinite(observation.utilityBand), true);
  assert.equal(observation.renderProjectionUsable, true);
  assert.equal(observation.currentProjection, false);
  assert.equal(observation.placementProjectionUsable, false);
  assert.equal(observation.behindCamera, false);
  assert.equal(observation.wellOutsideViewport, false);
  const shortLag = system._prepareObservations([{ ...raw, sampledAt: settledAt + 69 - 160 }],
    [resident], snapshot, settledAt + 69)[0];
  assert.equal(shortLag.areaBand, retainedArea,
    'keep the established score during the ordinary 160 ms tracking window');
  assert.equal(shortLag.utilityBand, undefined);
  assert.equal(shortLag.renderProjectionUsable, true);
  assert.equal(shortLag.currentProjection, false);
  assert.equal(shortLag.placementProjectionUsable, true);
  system.destroy();
});

test('stale resident projection cannot create a hard-invalid exit', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const settledAt = settleInitial(system, host);
  const resident = system.transitionManager.getResidentHandles()[0];
  assert.ok(resident);

  host.layoutActive = true;
  host.positionVersion += 1;
  const snapshot = host.captureFrameSnapshot(system.config, {
    configVersion: system._configVersion,
    selectionModeVersion: system._selectionModeVersion,
    fontMetricsVersion: system._fontMetricsVersion,
  });
  const observations = system._prepareObservations([
    {
      id: resident.id,
      anchorX: -10_000,
      anchorY: -10_000,
      w: -1,
      positionVersion: host.positionVersion - 1,
    },
  ], [resident], snapshot, settledAt + 69);

  assert.equal(observations[0].currentProjection, false);
  assert.equal(observations[0].behindCamera, false);
  assert.equal(observations[0].wellOutsideViewport, false);
  const proposal = system.transitionManager.plan({
    target: system._target,
    observations,
    now: settledAt + 69,
  });
  assert.equal(
    proposal.actions.some((action) => action.hardInvalid === true),
    false,
    'stale layout geometry is unknown rather than immediate removal evidence',
  );
  system.transitionManager.abort(proposal.transactionId);
  system.destroy();
});

test('production cooldown history covers a rapid sweep through successive candidate populations', () => {
  for (const responsiveness of ['stable', 'balanced', 'responsive']) {
    const host = new FakeLabelHost();
    const system = new LabelSystem(host, { ...config(), maxVisible: 120, responsiveness });
    const snapshot = host.captureFrameSnapshot(system.config);
    const { transitionConfig } = system._resolveConvergenceGovernor(snapshot, 0);
    const manager = system.transitionManager;
    const runtime = { ...manager.config, ...transitionConfig };
    const cohortCount = Math.ceil(runtime.reentryCooldownMs / runtime.enterDwellMs);
    // At each elapsed admission interval an entire bounded evidence pool can
    // have matured. A two-population cache loses the earliest live exits.
    for (let cohort = 0; cohort < cohortCount; cohort += 1) {
      for (let index = 0; index < runtime.maxEvidenceEntries; index += 1) {
        manager._rememberOrdinaryExit(manager._recentExitAt, `${cohort}:${index}`,
          cohort * runtime.enterDwellMs, runtime);
      }
    }
    assert.equal(manager._isReentryCoolingDown('0:0', runtime.reentryCooldownMs - 1, runtime), true);
    assert.equal(manager._isReentryCoolingDown('0:0', runtime.reentryCooldownMs, runtime), false);
    assert.ok(manager._recentExitAt.size <= manager.config.maxRecentExitEntries);
    manager._pruneRecentExits(manager._recentExitAt, runtime.reentryCooldownMs * 2, runtime);
    assert.equal(manager._recentExitAt.size, 0);
    system.destroy();
  }
});

test('offscreen residents release slots beyond label bounds and a spatial buffer', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  settleInitial(system, host);
  const resident = system.transitionManager.getResidentHandles()[0];
  const snapshot = host.captureFrameSnapshot(system.config);
  const observe = (anchorX, anchorY, positionVersion = snapshot.positionVersion) => (
    system._prepareObservations([{
      id: resident.id, anchorX, anchorY, w: 1, positionVersion,
    }], [resident], snapshot, host.scheduler.now())[0]
  );
  const center = observe(100, 100);
  const dx = center.rect.x - 100;
  const dy = center.rect.y - 100;
  const left = -64 - dx - center.rect.width;
  const right = snapshot.viewport.width + 64 - dx;
  const top = -64 - dy - center.rect.height;
  const bottom = snapshot.viewport.height + 64 - dy;
  for (const [x, y, beyondX, beyondY] of [
    [left, 100, left - 1, 100], [right, 100, right + 1, 100],
    [100, top, 100, top - 1], [100, bottom, 100, bottom + 1],
  ]) {
    assert.equal(observe(x, y).wellOutsideViewport, false, 'edge retains spatial grace');
    assert.equal(observe(beyondX, beyondY).wellOutsideViewport, true, 'fully hidden label frees its slot');
    assert.equal(observe(beyondX, beyondY, snapshot.positionVersion - 1).wellOutsideViewport,
      false, 'stale geometry cannot prove disappearance');
  }
  system.destroy();
});

test('resident observations refresh utility from current projected node area', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  settleInitial(system, host);
  const resident = system.transitionManager.getResidentHandles()[0];
  const snapshot = host.captureFrameSnapshot(system.config, {
    configVersion: system._configVersion,
    selectionModeVersion: system._selectionModeVersion,
    fontMetricsVersion: system._fontMetricsVersion,
  });
  const prepare = (projectedAreaPx2) => system._prepareObservations([{
    id: resident.id,
    anchorX: 100,
    anchorY: 100,
    w: 1,
    anchorInViewport: true,
    projectedAreaPx2,
    positionVersion: snapshot.positionVersion,
  }], [resident], snapshot, 300)[0];

  const small = prepare(4);
  const large = prepare(4096);
  assert.ok(large.areaBand > small.areaBand, 'screen-size band follows the current projection');
  assert.ok(
    large.utilityBand > small.utilityBand,
    'current larger/closer geometry raises resident utility before replacement comparison',
  );
  system.destroy();
});

test('active layout tracking uses only the newest bounded anchor source', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  settleInitial(system, host);
  const resident = system.transitionManager.getResidentHandles()[0];
  const key = labelHandleKey(resident);
  const canonical = system._entryByKey.get(key);
  host.layoutActive = true;
  host.positionVersion = 10;
  system._target.snapshotToken = {
    ...system._target.snapshotToken,
    positionVersion: 8,
  };
  system._targetPlacementLagEligible = true;
  system._targetPlacementCompletedAt = 980;
  canonical.anchorX = 200;
  canonical.anchorY = 220;
  const snapshot = host.captureFrameSnapshot(system.config, {
    configVersion: system._configVersion,
    selectionModeVersion: system._selectionModeVersion,
    fontMetricsVersion: system._fontMetricsVersion,
  });

  const newerSparse = system._prepareObservations([{
    id: resident.id,
    anchorX: 110,
    anchorY: 120,
    positionVersion: 9,
    sampledAt: 990,
  }], [resident], snapshot, 1000)[0];
  assert.equal(newerSparse.projectionFreshness, 'bounded-lag');
  assert.equal(newerSparse.placementProjectionUsable, true);
  assert.equal(newerSparse.anchorX, 110, 'newer sparse display tracking beats an older target');

  const newerCanonical = system._prepareObservations([{
    id: resident.id,
    anchorX: 10_000,
    anchorY: 10_000,
    positionVersion: 7,
    sampledAt: 990,
  }], [resident], snapshot, 1000)[0];
  assert.equal(newerCanonical.projectionFreshness, 'bounded-lag');
  assert.equal(newerCanonical.anchorX, 200, 'newer canonical geometry beats an older sparse sample');

  const expiredSparse = system._prepareObservations([{
    id: resident.id,
    anchorX: 10_000,
    anchorY: 10_000,
    positionVersion: 9,
    sampledAt: 800,
  }], [resident], snapshot, 1000)[0];
  assert.notEqual(
    expiredSparse.anchorX,
    10_000,
    'expired sparse geometry cannot pull a label to a remote stale anchor',
  );
  system.destroy();
});

test('position-lagged sparse geometry is reprojected through the current active camera', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false, deferredAsync: true });
  const system = new LabelSystem(host, config());
  host.layoutActive = true;
  frame(system, host, 0);

  host.positionVersion = 2;
  host.cameraVersion = 2;
  host.viewportVersion = 2;
  host.viewProjection = translatedView(-0.4);
  frame(system, host, 120);
  host.scheduler.time = 180;
  host.resolveTransient(0);
  await flushPromises();
  frame(system, host, 181);

  const diagnostics = system.getDiagnostics({ includeHistory: false });
  assert.equal(diagnostics.target.positionVersion, 1, 'the old world-position token stays explicit');
  assert.equal(diagnostics.target.cameraVersion, 2, 'screen geometry uses the newest camera');
  assert.equal(diagnostics.target.viewportVersion, 2);
  assert.equal(diagnostics.target.placementLagEligible, true);
  assert.equal(diagnostics.pipeline.sparseCameraReprojections, 1);
  assert.equal(diagnostics.convergence.dynamicTokenCurrent, false);
  system.destroy();
});

test('a structurally stale async target is rejected instead of mutating canonical or displayed state', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false, deferredAsync: true });
  const system = new LabelSystem(host, config());
  frame(system, host, 0);
  assert.equal(host.transientRequests.length, 1);

  host.topologyVersion = 2;
  host.filterVersion = 2;
  frame(system, host, 60);
  host.resolveTransient(0);
  await flushPromises();

  frame(system, host, 61);
  assert.equal(system._target.count, 0);
  assert.deepEqual(activeResidentIds(system), []);
  assert.equal(system.getDiagnostics().lastTick.staleDropReason, 'structural-version');
  frame(system, host, 62);
  assert.equal(system.getDiagnostics().lastTick.staleDropReason, null, 'stale reason belongs to one tick only');
  system.destroy();
});

test('manual rendering schedules no label timeout while a rate-limited target remains dirty', () => {
  const host = new FakeLabelHost({ manual: true });
  const system = new LabelSystem(host, config());
  frame(system, host, 0);
  host.cameraVersion += 1;
  host.viewportVersion += 1;
  host.viewProjection = translatedView(-0.1);
  frame(system, host, 10);
  assert.equal(system._targetDirty, true);
  assert.equal(host.scheduler.scheduleCalls, 0);
  assert.equal(host.scheduler._scheduled.size, 0);
  system.destroy();
});

test('cold and rapidly switched GPU hover labels render immediately from the picking point', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false });
  host.resolveLabelTexts = () => new Map();
  const system = new LabelSystem(host, config({ mode: 'off' }));
  const renders = [];
  const measuredTexts = [];
  let clearCount = 0;
  system.hoverOverlay.destroy();
  system.hoverOverlay = {
    measure(candidate, text) {
      measuredTexts.push(text);
      return {
        ...candidate,
        text,
        lines: [text],
        widthPx: 36,
        heightPx: 12,
        lineHeightPx: 12,
        fontSizePx: 12,
      };
    },
    render(entry) {
      renders.push({ ...entry });
      return 1;
    },
    clear() { clearCount += 1; },
    destroy() {},
  };
  system.setHoverPolicy({ enabled: true, source: '$id' });

  system.onNodeHover({ state: 'in', index: 7, x: 20, y: 20 });
  frame(system, host, 0);
  system.onNodeHover({ state: 'in', index: 8, x: 580, y: 180 });
  frame(system, host, 10);

  assert.deepEqual(renders.map((entry) => entry.id), [7, 8]);
  assert.deepEqual(measuredTexts, ['7', '8'], 'empty sources fall back to the stable node ID');
  assert.equal(renders[0].opacity, 1);
  assert.equal(renders[1].opacity, 1);
  assert.ok(renders[0].x >= 2 && renders[0].y >= 2, 'top-left fallback stays visible');
  assert.ok(renders[1].x <= host.viewport.width - 2, 'bottom-right fallback stays visible');
  assert.equal(host.positionReadRequests, 1, 'newest hover coalesces behind one in-flight sparse read');
  assert.equal(system.getDiagnostics({ includeHistory: false }).hover.renderedId, 8);
  assert.equal(system.getDiagnostics({ includeHistory: false }).hover.anchorSource, 'pointer');
  const reservation = system.getDiagnostics({ includeHistory: false }).hover.reservation.rect;
  assert.ok(reservation.x >= 2 && reservation.y >= 2);
  assert.ok(reservation.x + reservation.width <= host.viewport.width - 2);
  assert.ok(reservation.y + reservation.height <= host.viewport.height - 2);

  await flushPromises();
  assert.ok(host.positionReadRequests <= 2, 'rapid switches keep only one newest pending read');
  frame(system, host, 10.5);
  assert.equal(renders.at(-1).id, 8);
  const center = host.projectPositions(Uint32Array.of(8), host.positions.subarray(24, 27),
    host.captureFrameSnapshot(system.config)).get(8);
  assert.equal(renders.at(-1).anchorX, center.anchorX, 'completed readback replaces the provisional picking point');
  assert.equal(
    system.getDiagnostics({ includeHistory: false }).hover.anchorSource,
    'projection',
  );
  const clearsBeforeOut = clearCount;
  system.onNodeHover({ state: 'out', index: 8, x: 580, y: 180 });
  assert.equal(
    clearCount,
    clearsBeforeOut,
    'hover-out keeps the overlay until the base-label render can restore masked space atomically',
  );
  frame(system, host, 11);
  assert.ok(clearCount > 0);
  assert.equal(system.getDiagnostics({ includeHistory: false }).hover.rendered, false);
  system.destroy();
});

test('hover invalidation cannot strand a cached canonical animation without a frame', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());

  system._beginCanonicalAnimation();
  assert.equal(system.getDiagnostics({ includeHistory: false }).pipeline.canonicalAnimationActive, true);
  system.setHoverPolicy({ enabled: true, source: '$id' });
  assert.equal(system.getDiagnostics({ includeHistory: false }).pipeline.canonicalAnimationActive, false);

  system._beginCanonicalAnimation();
  system.onNodeHover({ state: 'in', index: 7, x: 20, y: 20 });
  assert.equal(system.getDiagnostics({ includeHistory: false }).pipeline.canonicalAnimationActive, false);

  system._beginCanonicalAnimation();
  system.onNodeHover({ state: 'out', index: 7, x: 20, y: 20 });
  assert.equal(system.getDiagnostics({ includeHistory: false }).pipeline.canonicalAnimationActive, false);
  system.destroy();
});

test('forced hover rendering is independent from canonical target, base membership, and churn tokens', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const settledAt = settleInitial(system, host);
  const baseTarget = targetIds(system);
  const baseResidents = activeResidentIds(system);
  const baseTokens = system.transitionManager.tokenState;
  const hoverCalls = [];
  system.hoverOverlay.destroy();
  system.hoverOverlay = {
    measure(candidate, text) {
      return { ...candidate, text, lines: [text], widthPx: 30, heightPx: 12 };
    },
    render(entry) {
      hoverCalls.push(entry.id);
      return 1;
    },
    clear() {},
    destroy() {},
  };
  system.setHoverPolicy({ enabled: true, source: '$id' });
  system.onNodeHover({ state: 'in', index: 11, x: 120, y: 80 });
  frame(system, host, settledAt + 1);
  system.onNodeHover({ state: 'in', index: 10, x: 140, y: 80 });
  frame(system, host, settledAt + 2);

  assert.deepEqual(hoverCalls, [11, 10]);
  assert.deepEqual(targetIds(system), baseTarget);
  assert.deepEqual(activeResidentIds(system), baseResidents);
  assert.equal(system._lastCommit.changes.length, 0);
  assert.ok(
    system.transitionManager.tokenState.replacement >= baseTokens.replacement,
    'hover never spends replacement tokens (ordinary time-based refill may still advance)',
  );
  assert.ok(
    system.transitionManager.tokenState.vacancy >= baseTokens.vacancy,
    'hover never spends vacancy tokens (ordinary time-based refill may still advance)',
  );
  assert.equal(system.getDiagnostics({ includeHistory: false }).hover.renderedId, 10);
  assert.equal(system.getDiagnostics({ includeHistory: false }).hover.rendered, true);
  system.destroy();
});

test('forced hover reserves render space without mutating base membership or placement state', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  settleInitial(system, host);
  const displayed = system.transitionManager.displayedState;
  assert.ok(displayed.length > 1);
  const observations = displayed.map((state) => {
    const canonical = system._entryByKey.get(labelHandleKey(state.handle));
    return {
      handle: state.handle,
      id: state.id,
      anchorX: canonical.anchorX,
      anchorY: canonical.anchorY,
    };
  });
  const blockedState = displayed[0];
  const blockedRect = { ...blockedState.rectangle };
  const reservation = {
    id: 0xffffffff,
    rect: blockedRect,
    clearancePx: 6,
  };
  const before = {
    target: targetIds(system),
    residents: activeResidentIds(system),
    tokens: { ...system.transitionManager.tokenState },
    displayed: system.transitionManager.displayedState.map((state) => ({
      id: state.id,
      slot: state.slot,
      rectangle: { ...state.rectangle },
    })),
  };
  let rendered = [];
  const originalRender = system.renderer.render.bind(system.renderer);
  system.renderer.render = (entries) => {
    rendered = Array.from(entries);
    return rendered.length;
  };

  const suppressed = system._renderDisplayed(displayed, observations, reservation);
  assert.ok(suppressed >= 1);
  assert.equal(rendered.some((entry) => Number(entry.id) === Number(blockedState.id)), false);
  assert.equal(rendered.every((entry) => !labelRectanglesConflict(
    {
      x: entry.x - entry.widthPx * 0.5,
      y: entry.y - entry.heightPx * 0.5,
      width: entry.widthPx,
      height: entry.heightPx,
    },
    reservation.rect,
    reservation.clearancePx,
  )), true);
  assert.deepEqual(targetIds(system), before.target);
  assert.deepEqual(activeResidentIds(system), before.residents);
  assert.deepEqual(system.transitionManager.tokenState, before.tokens);
  assert.deepEqual(system.transitionManager.displayedState.map((state) => ({
    id: state.id,
    slot: state.slot,
    rectangle: { ...state.rectangle },
  })), before.displayed);

  system.renderer.render = originalRender;
  system.destroy();
});

test('a render-only disappearance cannot re-show a resident before its Scheduler deadline', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const rendered = [];
  system.renderer.render = (entries) => {
    rendered.push(Array.from(entries, (entry) => Number(entry.id)));
    return entries.length;
  };
  const settledAt = settleInitial(system, host);
  const displayed = system.transitionManager.displayedState;
  const resident = displayed[0];
  const residentId = Number(resident.id);
  const canonical = system._entryByKey.get(labelHandleKey(resident.handle));
  const valid = {
    handle: resident.handle,
    id: residentId,
    currentProjection: true,
    placementProjectionUsable: true,
    anchorX: canonical.anchorX,
    anchorY: canonical.anchorY,
  };
  const invalid = {
    ...valid,
    anchorX: -host.viewport.width * 2,
  };

  const hiddenAt = settledAt + 1;
  system._renderDisplayed(displayed, [invalid], null, host.viewport, hiddenAt);
  assert.equal(rendered.at(-1).includes(residentId), false, 'a render may hide immediately');

  system._renderDisplayed(displayed, [valid], null, host.viewport, hiddenAt + 1);
  assert.equal(
    rendered.at(-1).includes(residentId),
    false,
    'a subsequent render cannot authorize reappearance',
  );
  const dueAt = system._renderVisibilityWakeAt;
  assert.ok(Number.isFinite(dueAt) && dueAt > hiddenAt + 1);

  system._renderDisplayed(displayed, [valid], null, host.viewport, dueAt + 50);
  assert.equal(
    rendered.at(-1).includes(residentId),
    false,
    'even a render after elapsed wall time cannot replace the Scheduler signal',
  );

  const requestsBefore = host.scheduler.renderRequests;
  assert.equal(host.scheduler.flushTimeouts(dueAt), 1);
  assert.equal(host.scheduler.renderRequests, requestsBefore + 1);
  system._renderDisplayed(displayed, [valid], null, host.viewport, dueAt);
  assert.equal(
    rendered.at(-1).includes(residentId),
    true,
    'the fired absolute timeout authorizes the continuously valid resident',
  );
  assert.deepEqual(
    activeResidentIds(system),
    displayed.map((state) => Number(state.id)).sort((a, b) => a - b),
    'the visibility gate never mutates transition membership',
  );
  system.destroy();
});

test('orchestration diagnostics stay bounded through a long quiescent frame sequence', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const setRendererDiagnostics = system.renderer.setDiagnostics.bind(system.renderer);
  let latestRendererDiagnostics = null;
  system.renderer.setDiagnostics = (values) => {
    latestRendererDiagnostics = { ...values };
    return setRendererDiagnostics(values);
  };
  const settledAt = settleInitial(system, host);
  for (let index = 0; index < 300; index += 1) {
    frame(system, host, settledAt + 1 + index);
  }
  const diagnostics = system.getDiagnostics();
  assert.equal(diagnostics.ticks.length, diagnostics.caps.tickEvents);
  assert.ok(diagnostics.resourceCounts.tickEvents <= diagnostics.caps.tickEvents);
  assert.ok(diagnostics.resourceCounts.changeEvents <= diagnostics.caps.changeEvents);
  assert.ok(diagnostics.resourceCounts.wakeEvents <= diagnostics.caps.wakeEvents);
  assert.ok(diagnostics.resourceCounts.flipEntries <= diagnostics.caps.flipEntries);
  assert.ok(diagnostics.resourceCounts.reasonCounters <= diagnostics.caps.reasonCounters);
  assert.ok(system._entryByKey.size <= system.config.maxVisible * 2);
  assert.equal(system.transitionManager.isQuiescent(), true);
  assert.equal(
    latestRendererDiagnostics.replacementUnblockExitCount,
    diagnostics.placement.replacementUnblockExitCount,
  );
  const diagnosticGroup = { dataset: {} };
  system.renderer.group = diagnosticGroup;
  setRendererDiagnostics(latestRendererDiagnostics);
  assert.equal(
    diagnosticGroup.dataset.labelReplacementUnblockExitCount,
    String(diagnostics.placement.replacementUnblockExitCount),
  );
  system.renderer.group = null;
  system.destroy();
});

test('optional experiment timings use an independent work clock without changing Scheduler time', () => {
  const host = new FakeLabelHost();
  let workNow = 100;
  const system = new LabelSystem(host, config(), {
    experiments: { placementGeometry: 'unified-gap' },
    detailedTimings: true,
    workClock: () => workNow++,
    timingCapacity: 8,
  });

  frame(system, host, 0);

  const diagnostics = system.getDiagnostics({ includeHistory: false });
  assert.equal(host.scheduler.time, 0, 'instrumentation cannot advance Scheduler membership time');
  assert.equal(diagnostics.experiments.placementGeometry, 'unified-gap');
  assert.equal(diagnostics.timings.enabled, true);
  assert.ok(diagnostics.timings.stages.snapshot.count > 0);
  assert.ok(diagnostics.timings.stages.reduction.count > 0);
  assert.ok(diagnostics.timings.stages.canonical.count > 0);
  assert.ok(diagnostics.timings.stages.transition.count > 0);
  assert.ok(diagnostics.timings.stages.placement.count > 0);
  assert.ok(diagnostics.timings.stages.reconcileDom.count > 0);
  system.destroy();
});

test('continuous-service experimentation selects an absolute replacement timeline only', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config(), {
    experiments: { eligibilityClock: 'continuous-service' },
  });
  assert.equal(system.transitionManager.config.continuousReplacementService, true);
  assert.equal(system.transitionManager.config.replacementServiceCatchUp, true);
  assert.equal(system.transitionManager.config.rebaseReplacementTokensOnBacklog, true);
  assert.equal(system.transitionManager.config.rebaseVacancyTokensOnBacklog, true);
  system.destroy();
});

test('per-identity experimentation consumes elapsed Scheduler service without idle stockpiling', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config(), {
    experiments: {
      eligibilityClock: 'per-identity',
      retentionLiveness: 'material-only',
    },
  });
  assert.equal(system.transitionManager.config.continuousReplacementService, true);
  assert.equal(system.transitionManager.config.replacementServiceCatchUp, true);
  assert.equal(
    system.transitionManager.config.replacementServiceWindowMs,
    0,
    'per-identity service cannot pre-commit future-deadline replacements',
  );
  frame(system, host, 0);
  assert.equal(system.getDiagnostics().convergence.forceMaxStick, false);
  system.destroy();
});

test('forced max-stick experimentation restores age-forced replacement independently', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config(), {
    experiments: {
      eligibilityClock: 'baseline',
      retentionLiveness: 'forced-max-stick',
    },
  });
  assert.equal(system.transitionManager.config.continuousReplacementService, false);
  frame(system, host, 0);
  assert.equal(system.getDiagnostics().convergence.forceMaxStick, true);
  system.destroy();
});

test('persistent conflicts repair during motion without a post-release replacement wave', () => {
  const makeSystem = () => {
    const host = new FakeLabelHost();
    const system = new LabelSystem(host, config());
    const targetHandle = { identityEpoch: 1, id: 1 };
    const retainedHandle = { identityEpoch: 1, id: 2 };
    system._target = {
      ...system._target,
      entries: [{ handle: targetHandle, id: 1 }],
    };
    Object.defineProperty(system.transitionManager, 'displayedState', {
      configurable: true,
      value: [
        {
          handle: targetHandle,
          id: 1,
          state: 'visible',
          currentUtilityBand: 20,
          offset: { x: 0, y: 0 },
          rectangle: { x: 10, y: 10, width: 40, height: 16 },
        },
        {
          handle: retainedHandle,
          id: 2,
          state: 'visible',
          currentUtilityBand: 10,
          offset: { x: 0, y: 0 },
          rectangle: { x: 20, y: 10, width: 40, height: 16 },
        },
      ],
    });
    const observations = [
      {
        handle: targetHandle,
        currentProjection: true,
        anchorX: 10,
        anchorY: 10,
        widthPx: 40,
        heightPx: 16,
      },
      {
        handle: retainedHandle,
        currentProjection: true,
        anchorX: 20,
        anchorY: 10,
        widthPx: 40,
        heightPx: 16,
      },
    ];
    return { system, observations, retainedHandle };
  };

  const active = makeSystem();
  assert.equal(active.system._resolveConflictForcedReplacementKeys(active.observations, {
    now: 0,
    interactionQuiet: false,
    gestureDisplacementPx: 100,
  }).size, 0);
  const activeForced = active.system._resolveConflictForcedReplacementKeys(active.observations, {
    now: 300,
    interactionQuiet: false,
    gestureDisplacementPx: 100,
  });
  assert.equal(activeForced.size, 0);
  assert.deepEqual(
    [...active.system._lastConflictReflowKeys],
    [labelHandleKey({ identityEpoch: 1, id: 1 })],
  );
  assert.deepEqual([...active.system._resolveConflictForcedReplacementKeys(active.observations, {
    now: 780, interactionQuiet: false,
  })], [labelHandleKey(active.retainedHandle)], 'unresolved overlap makes the obsolete member eligible during interaction');
  active.system.destroy();

  const released = makeSystem();
  released.system._resolveConflictForcedReplacementKeys(released.observations, {
    now: 0,
    interactionQuiet: false,
    gestureDisplacementPx: 100,
  });
  const releasedForced = released.system._resolveConflictForcedReplacementKeys(
    released.observations,
    {
      now: 300,
      interactionQuiet: true,
      gestureDisplacementPx: 0,
    },
  );
  assert.equal(releasedForced.size, 0, 'release cannot drain a gesture conflict as membership');
  assert.deepEqual(
    [...released.system._lastConflictReflowKeys],
    [labelHandleKey({ identityEpoch: 1, id: 1 })],
    'released conflict gets one identity-preserving slot repair',
  );
  assert.equal(released.system._lastConflictNextUpdateAt, null);
  released.system._resolveConflictForcedReplacementKeys(released.observations, {
    now: 400,
    interactionQuiet: true,
    gestureDisplacementPx: 0,
  });
  assert.equal(released.system._lastConflictReflowKeys.size, 0, 'repair is not queued repeatedly');
  assert.deepEqual([...released.system._resolveConflictForcedReplacementKeys(released.observations, {
    now: 780, interactionQuiet: true,
  })], [], 'release cannot turn an unresolved slot repair into deferred membership changes');
  assert.deepEqual([...released.system._resolveConflictForcedReplacementKeys(released.observations, {
    now: 781, interactionQuiet: true, allowQuietRepair: true,
  })], [labelHandleKey(released.retainedHandle)],
  'an exact stable endpoint can finish persistent local repair without whole-field adoption');
  const stale = released.observations.map(o => ({ ...o, currentProjection: false, renderProjectionUsable: true,
    renderAnchorX: o.anchorX, renderAnchorY: o.anchorY }));
  assert.equal(released.system._resolveConflictForcedReplacementKeys(stale, {
    now: 782, interactionQuiet: true, allowQuietRepair: true,
  }).size, 0, 'quiet repair cannot use lagged world positions as current endpoint geometry');
  released.system.destroy();
});

test('continuously overlapping moving rectangles retain elapsed evidence until separated or stale', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const targetHandle = { identityEpoch: 1, id: 1 };
  const retainedHandle = { identityEpoch: 1, id: 2 };
  system._target = {
    ...system._target,
    entries: [{ handle: targetHandle, id: 1 }],
  };
  Object.defineProperty(system.transitionManager, 'displayedState', {
    configurable: true,
    value: [
      {
        handle: targetHandle,
        id: 1,
        state: 'visible',
        currentUtilityBand: 20,
        offset: { x: 0, y: 0 },
      },
      {
        handle: retainedHandle,
        id: 2,
        state: 'visible',
        currentUtilityBand: 10,
        offset: { x: 0, y: 0 },
      },
    ],
  });
  const observationsAt = (x) => [
    {
      handle: targetHandle,
      currentProjection: true,
      anchorX: x,
      anchorY: 10,
      widthPx: 40,
      heightPx: 16,
    },
    {
      handle: retainedHandle,
      currentProjection: true,
      anchorX: x + 10,
      anchorY: 10,
      widthPx: 40,
      heightPx: 16,
    },
  ];

  for (const [now, x] of [[0, 10], [100, 20], [200, 30], [300, 40]]) {
    const forced = system._resolveConflictForcedReplacementKeys(observationsAt(x), {
      now,
      interactionQuiet: false,
      gestureDisplacementPx: 100,
    });
    assert.equal(forced.size, 0, `repair must precede replacement eligibility at ${now}ms`);
  }
  assert.equal(system._lastConflictNextUpdateAt, 780);

  const beforeDeadline = system._resolveConflictForcedReplacementKeys(observationsAt(40), {
    now: 779,
    interactionQuiet: false,
    gestureDisplacementPx: 100,
  });
  assert.equal(beforeDeadline.size, 0);
  const atDeadline = system._resolveConflictForcedReplacementKeys(observationsAt(40), {
    now: 780,
    interactionQuiet: false,
    gestureDisplacementPx: 100,
  });
  assert.deepEqual([...atDeadline], [labelHandleKey(retainedHandle)]);
  assert.equal(system._lastConflictReflowKeys.size, 0);
  const separated = observationsAt(40);
  separated[1].anchorX += 200;
  system._resolveConflictForcedReplacementKeys(separated, { now: 781 });
  assert.equal(system._retainedConflictSince.size, 0, 'separation breaks the continuous interval');
  assert.equal(system._resolveConflictForcedReplacementKeys(observationsAt(50), { now: 800 }).size, 0);
  assert.equal(system._lastConflictNextUpdateAt, 1040);
  system._resolveConflictForcedReplacementKeys(observationsAt(50).map(observation => ({
    ...observation, currentProjection: false, placementProjectionUsable: false,
  })), { now: 900 });
  assert.equal(system._retainedConflictSince.size, 0, 'stale geometry cannot retain collision credit');
  const edgeOverlap = observationsAt(50);
  edgeOverlap[1].anchorX = edgeOverlap[0].anchorX + 38;
  system._resolveConflictForcedReplacementKeys(edgeOverlap, { now: 1000 });
  assert.equal(system._resolveConflictForcedReplacementKeys(edgeOverlap, { now: 1240 }).size, 0);
  system._resolveConflictForcedReplacementKeys(observationsAt(50), { now: 1300 });
  assert.equal(system._resolveConflictForcedReplacementKeys(observationsAt(50), { now: 1779 }).size, 0,
    'a significant overlap cannot inherit time from harmless edge contact');
  assert.equal(system._resolveConflictForcedReplacementKeys(observationsAt(50), {
    now: 1780, allowReplacement: false,
  }).size, 0, 'programmatic camera animation cannot start collision membership repair');
  assert.equal(system._resolveConflictForcedReplacementKeys(observationsAt(50), { now: 1780 }).size, 1);
  system.destroy();
});


test('a recent manual drag publishes its quiet deadline before the final render stops', () => {
  for (const finalOffset of [119.8, 120]) {
    const host = new FakeLabelHost();
    const system = new LabelSystem(host, config());
    const settledAt = settleInitial(system, host);
    const lastManualAt = settledAt + 100;
    const dueAt = lastManualAt + 121;
    host.scheduler.time = lastManualAt + finalOffset;
    system._lastManualCameraActivityAt = lastManualAt;
    const snapshot = host.captureFrameSnapshot(system.config);
    snapshot.interaction.manualCameraRecent = true;
    snapshot.interaction.manualCameraQuietAt = dueAt;
    system._resolveConvergenceGovernor(snapshot, host.scheduler.now());
    assert.equal(system._convergenceWakeAt, dueAt);
    const rendersBefore = host.scheduler.renderRequests;
    host.scheduler.flushTimeouts(dueAt);
    assert.ok(host.scheduler.renderRequests > rendersBefore,
      'elapsed Scheduler time must request settlement without another input');
    assert.equal(system._softMembershipWakeAuthorizedAt, dueAt,
      'only the fired Scheduler deadline authorizes the next evaluation');
    system.destroy();
  }
});

test('SVG visibility rejects camera-plane crossings even on tracking and lagged-layout paths', () => {
  for (const currentProjection of [true, false]) {
    const host = new FakeLabelHost();
    const system = new LabelSystem(host, config());
    settleInitial(system, host);
    const states = system.transitionManager.displayedState;
    const state = states[0];
    let rendered;
    system.renderer.render = (entries) => { rendered = entries; };
    for (const projection of [{ w: -1, ndcZ: 1.1 }, { w: 0, ndcZ: NaN }, { w: 1, ndcZ: -1.1 }, { w: 1, ndcZ: 1.1 }]) {
      system._renderDisplayed(states, [{
        id: state.id, handle: state.handle,
        anchorX: 200, anchorY: 200,
        currentProjection, placementProjectionUsable: true,
        ...projection,
      }], null, host.viewport, host.scheduler.now());
      assert.equal(rendered.some(entry => entry.id === state.id), false,
        `unsafe projected anchor must never reach SVG: ${JSON.stringify(projection)}, current=${currentProjection}`);
    }
    assert.equal(system.transitionManager.displayedState.length, states.length,
      'visual rejection of lagged geometry does not invent hard membership evidence');
    system.destroy();
  }
});

test('a visually suppressed resident fades back in after Scheduler authorization', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  settleInitial(system, host);
  const states = system.transitionManager.displayedState;
  const state = states[0];
  let rendered;
  system.renderer.render = entries => { rendered = entries; };
  const observation = { id: state.id, handle: state.handle, anchorX: 200, anchorY: 200, currentProjection: true, w: 1 };
  const render = (observation, at) => system._renderDisplayed(states, [observation], null, host.viewport, at);
  const at = host.scheduler.now();
  render({ ...observation, anchorX: -host.viewport.width * 3 }, at);
  render(observation, at + 1);
  const due = system._renderVisibilityWakeAt;
  host.scheduler.flushTimeouts(due);
  render(observation, due);
  assert.equal(rendered.find(entry => entry.id === state.id)?.opacity, 0, 'authorization starts a fade instead of popping to full opacity');
  const duration = system.transitionManager.config.fadeDurationMs;
  render(observation, due + duration / 2);
  assert.ok(Math.abs(rendered.find(entry => entry.id === state.id)?.opacity - 0.5) < 0.01);
  render(observation, due + duration);
  assert.equal(rendered.find(entry => entry.id === state.id)?.opacity, 1);
  system.destroy();
});

test('tracking a resident never rolls back its anchor when layout sample age crosses the placement cutoff', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  settleInitial(system, host);
  host.layoutActive = true;
  host.positionVersion = 20;
  const snapshot = host.captureFrameSnapshot(system.config);
  const states = system.transitionManager.displayedState;
  const state = states[0];
  let rendered;
  system.renderer.render = entries => { rendered = entries; };
  for (const [now, x] of [[1000, 400], [1161, 402], [1200, 405]]) {
    const observations = system._prepareObservations([{
      id: state.id, anchorX: x, anchorY: 250, w: 1,
      positionVersion: 19, sampledAt: 1000,
    }], [state.handle], snapshot, now);
    system._renderDisplayed(states, observations, null, host.viewport, now);
    assert.equal(rendered.find(entry => entry.id === state.id)?.anchorX, x,
      'latest world sample remains projected through the current camera; placement expiry cannot teleport the text');
    if (now > 1160) assert.equal(observations[0].placementProjectionUsable, false,
      'render tracking must not relax placement or membership freshness');
  }
  system.destroy();
});

test('CPU canonical selection excludes nodes outside the near and far depth planes', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  host.positions[2] = -2;
  host.positions[5] = 2;
  frame(system, host, 0);
  assert.ok(targetIds(system).length > 0);
  assert.equal(targetIds(system).includes(0), false);
  assert.equal(targetIds(system).includes(1), false);
  system.destroy();
});

test('an old hover hit cannot keep a label visible after a current camera clip rejection', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  settleInitial(system, host);
  system.setHoverPolicy({ enabled: true });
  system.onNodeHover({ state: 'in', index: 0, x: 200, y: 200 });
  host.cameraVersion += 1;
  const snapshot = host.captureFrameSnapshot(system.config);
  for (const projection of [{ w: -1, ndcZ: 1.1 }, { w: 1, ndcZ: -1.1 }]) {
    const hover = system._prepareHover(system._hoverTarget, [{
      id: 0, anchorX: 200, anchorY: 200,
      positionVersion: snapshot.positionVersion, ...projection,
    }], snapshot);
    assert.equal(hover.entry, null, 'an outdated pointer location cannot override current camera clipping');
    assert.equal(hover.reservation, null);
  }
  system.destroy();
});

test('automatic tracking scales GPU read cadence by active graph size', async () => {
  for (const [activeCount, interval, fresh] of [
    [1000, 8, true], [4096, 8, true], [4097, 16, true],
    [32768, 16, true], [32769, 33, true], [1000000, 33, true],
    [undefined, 33, true],
  ]) {
    const host = new FakeLabelHost({ synchronousCpu: false });
    const observer = new TrackedLabelObserver(host, { maxTrackedObservations: 8 });
    let snapshot = { ...host.captureFrameSnapshot({}), activeCount };
    const handles = [{ id: 0, identityEpoch: 1 }];
    observer.observe({ handles, snapshot, config: config(), now: 0 });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(observer.getDiagnostics().sampleIntervalMs, interval);
    assert.equal(host.positionReadOptions[0].preferCached, !fresh);
    assert.equal(host.positionReadOptions[0].deferReadback, !fresh);
    snapshot = { ...snapshot, positionVersion: snapshot.positionVersion + 1 };
    host.scheduler.time = interval - 1;
    observer.observe({ handles, snapshot, config: config(), now: interval - 1 });
    assert.equal(host.positionReadRequests, 1, 'renders before the time deadline do not add reads');
    host.scheduler.time = interval;
    observer.observe({ handles, snapshot, config: config(), now: interval });
    assert.equal(host.positionReadRequests, 2);
    observer.destroy();
  }
});

test('automatic tracking adapts to graph replacement and preserves an explicit fixed cadence', () => {
  const host = new FakeLabelHost();
  const observer = new TrackedLabelObserver(host);
  const sample = activeCount => observer.observe({
    handles: [], snapshot: { ...host.captureFrameSnapshot({}), activeCount }, now: 0,
  });
  sample(1000);
  assert.equal(observer.getDiagnostics().sampleIntervalMs, 8);
  sample(1000000);
  assert.equal(observer.getDiagnostics().sampleIntervalMs, 33);
  observer.configure({ sampleIntervalMs: 25 });
  sample(1000);
  assert.equal(observer.getDiagnostics().sampleIntervalMs, 25);
  observer.configure({ sampleIntervalMs: null });
  sample(1000);
  assert.equal(observer.getDiagnostics().sampleIntervalMs, 8);
  observer.destroy();
});

test('completed resident readbacks survive a canonical read completing before the next render', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false });
  const observer = new TrackedLabelObserver(host, { maxTrackedObservations: 8 });
  let resolveResident;
  let calls = 0;
  host.readRenderedPositionsById = ids => {
    calls++;
    if (calls === 1) return new Promise(resolve => { resolveResident = resolve; });
    return Promise.resolve({ ids, positions: Float32Array.of(0.5, 0, 0), positionVersion: 1 });
  };
  const snapshot = host.captureFrameSnapshot({});
  const handles = [{ id: 0, identityEpoch: 1 }];
  observer.observe({ handles, snapshot, config: config(), now: 0 });
  observer.prefetch({ handles: [{ id: 1, identityEpoch: 1 }], snapshot, now: 1 });
  resolveResident({ ids: Uint32Array.of(0), positions: Float32Array.of(-0.5, 0, 0), positionVersion: 1 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(calls, 2);
  const result = observer.observe({ handles, snapshot, config: config(), now: 2 });
  assert.ok(result.displayedObservations.some(observation => observation.id === 0),
    'the completed resident sample must not be overwritten by the canonical result');
  assert.equal(observer._worldById.get(0).x, -0.5);
  observer.destroy();
});

test('draining consecutive readbacks rejects a sample from an obsolete scene', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false });
  const observer = new TrackedLabelObserver(host, { maxTrackedObservations: 8 });
  let resolveResident;
  let resolveCanonical;
  let calls = 0;
  host.readRenderedPositionsById = () => new Promise(resolve => {
    if (++calls === 1) resolveResident = resolve;
    else resolveCanonical = resolve;
  });
  const snapshot = host.captureFrameSnapshot({});
  observer.observe({ handles: [{ id: 0 }], snapshot, config: config(), now: 0 });
  observer.prefetch({ handles: [{ id: 1 }], snapshot, now: 1 });
  // Change the scene while both old reads are pending, without relying on an
  // explicit invalidation call to protect the cache.
  observer.observe({ handles: [], snapshot: { ...snapshot, identityEpoch: 2 }, now: 2 });
  resolveResident({ ids: Uint32Array.of(0), positions: Float32Array.of(-0.5, 0, 0) });
  await new Promise(resolve => setImmediate(resolve));
  resolveCanonical({ ids: Uint32Array.of(1), positions: Float32Array.of(0.5, 0, 0) });
  await new Promise(resolve => setImmediate(resolve));
  observer.observe({ handles: [], snapshot: { ...snapshot, identityEpoch: 2 }, now: 3 });
  assert.equal(observer._worldById.size, 0);
  observer.destroy();
});


test('compact canonical tokens preserve the current graph tracking cadence', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false });
  const observer = new TrackedLabelObserver(host);
  const snapshot = { ...host.captureFrameSnapshot({}), activeCount: 1000 };
  observer.observe({ handles: [], snapshot, now: 0 });
  const { activeCount, ...token } = snapshot;
  observer.prefetch({ handles: [{ id: 0 }], snapshot: token, now: 1 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(observer.getDiagnostics().sampleIntervalMs, 8);
  assert.equal(host.positionReadOptions[0].preferCached, false);
  observer.prefetch({ handles: [{ id: 1 }], snapshot: { ...token, identityEpoch: 2 }, now: 2 });
  assert.equal(observer.getDiagnostics().sampleIntervalMs, 33, 'unknown-size replacement remains conservative');
  observer.destroy();
});

test('hover uses the projected node center across entry points and moving-layout sample lag', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config({ mode: 'off' }));
  system.setHoverPolicy({ enabled: true });
  const snapshot = host.captureFrameSnapshot(system.config);
  const observation = { id: 0, anchorX: 300, anchorY: 100, w: 1, ndcZ: 0,
    positionVersion: snapshot.positionVersion };
  for (const point of [{ x: 200, y: 105 }, { x: 400, y: 95 }]) {
    const target = { id: 0, anchorX: point.x, anchorY: point.y,
      cameraVersion: snapshot.cameraVersion, positionVersion: snapshot.positionVersion };
    const hover = system._prepareHover(target, [observation], snapshot);
    assert.equal(hover.anchorSource, 'projection');
    assert.equal(hover.entry.anchorX, 300, 'entry at either edge must anchor to the node center');
    assert.equal(hover.entry.x, 300, 'the preferred above slot stays horizontally centered');
    const moved = system._prepareHover(target, [{ ...observation, anchorX: 310 }],
      { ...snapshot, positionVersion: snapshot.positionVersion + 1 });
    assert.equal(moved.entry.anchorX, 310, 'a lagged world sample still uses its current-camera projection');
    const clipped = system._prepareHover(target, [{ ...observation, w: -1 }], snapshot);
    assert.equal(clipped.entry, null, 'a picking point cannot override a clipped node center');
  }
  const missing = system._prepareHover({ id: 100, anchorX: null, anchorY: null }, [], snapshot);
  assert.equal(missing.entry, null, 'missing coordinates must not invent an anchor at the origin');
  system.destroy();
});

test('selected-only hard-excludes old residents on mode and selection changes without a membership deadline', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const now = settleInitial(system, host);
  const residents = activeResidentIds(system);
  assert.ok(residents.length > 2);
  host.selectedIds = Uint32Array.of(residents[0]);
  system.setConfig(config({ mode: 'selected-only' }));
  // Do not flush Scheduler deadlines: exclusions are hard eligibility changes.
  frame(system, host, now + 1);
  assert.deepEqual(activeResidentIds(system), [residents[0]]);
  host.selectedIds = new Uint32Array();
  host.cameraVersion++;
  frame(system, host, now + 2);
  assert.deepEqual(activeResidentIds(system), []);
  system.destroy();
});

test('CPU canonical priority prefers selected then highlighted even over larger ordinary nodes', () => {
  const host = new FakeLabelHost();
  host.sizes[0] = 0.5;
  host.states[4] = 4;
  host.states[5] = 6; // Both bits: selected wins.
  const system = new LabelSystem(host, config({ maxVisible: 1 }));
  settleInitial(system, host);
  assert.deepEqual(targetIds(system), [5]);
  assert.deepEqual(activeResidentIds(system), [5]);
  assert.equal(system._target.entries[0].semanticBand, 2);
  system.destroy();
  host.states[5] = 0;
  const next = new LabelSystem(host, config({ maxVisible: 1 }));
  settleInitial(next, host);
  assert.deepEqual(targetIds(next), [4]);
  assert.equal(next._target.entries[0].semanticBand, 1);
  next.destroy();
});

test('resident remeasurement restores the source text rather than rewrapping truncated output', () => {
  const host = new FakeLabelHost();
  host.resolveLabelTexts = ids => new Map(Array.from(ids, id => [id, `node-${id}`]));
  const system = new LabelSystem(host, config({ maxChars: 2, maxRows: 2 }));
  const now = settleInitial(system, host);
  const entry = system._target.entries[0];
  assert.deepEqual(entry.lines, ['no', 'd…']);
  const key = labelHandleKey(entry.handle);
  system.setConfig(config({ maxChars: 45, maxRows: 2 }));
  // Re-measure a retained label before a new canonical target is evaluated.
  system._prepareObservations([], [entry.handle], host.captureFrameSnapshot(system.config), now + 1);
  assert.deepEqual(system._entryByKey.get(key).lines, [`node-${entry.id}`]);
  system.destroy();
});

test('displayed overlap retains repair evidence without granting stale samples placement authority', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const handles = [1, 2].map(id => ({ id, identityEpoch: 1 }));
  system._target = { ...system._target, entries: [{ handle: handles[0], id: 1 }] };
  const states = handles.map(handle => ({ handle, id: handle.id, state: 'visible',
    currentUtilityBand: 20 - handle.id, offset: { x: 0, y: 0 } }));
  Object.defineProperty(system.transitionManager, 'displayedState', { configurable: true, value: states });
  const observations = handles.map((handle, i) => ({ handle,
    currentProjection: false, placementProjectionUsable: false,
    renderProjectionUsable: true, renderAnchorX: 10 + i * 10, renderAnchorY: 10,
    widthPx: 40, heightPx: 16 }));
  const audit = now => system._resolveConflictForcedReplacementKeys(observations,
    { now, interactionQuiet: false, allowReplacement: true });
  assert.equal(audit(0).size, 0);
  assert.equal(audit(240).size, 0, 'try local repair before replacement');
  assert.equal(audit(719).size, 0);
  assert.deepEqual([...audit(720)], [labelHandleKey(handles[1])]);
  assert.equal(observations.some(o => o.currentProjection || o.placementProjectionUsable), false);
  states[1].offset.x = 100;
  assert.equal(audit(721).size, 0, 'post-commit audit uses the new offset, not a pre-commit rectangle');
  assert.equal(system._retainedConflictSince.size, 0);
  observations[1].renderProjectionUsable = false;
  states[1].offset.x = 0;
  assert.equal(audit(2000).size, 0, 'unknown undisplayed geometry cannot establish overlap');
  system.destroy();
});

test('offscreen displayed residents become softly replaceable after dwell while layout runs', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const settledAt = settleInitial(system, host);
  const resident = system.transitionManager.getResidentHandles()[0];
  host.layoutActive = true;
  host.positionVersion += 1;
  const snapshot = host.captureFrameSnapshot(system.config, {
    configVersion: system._configVersion,
    selectionModeVersion: system._selectionModeVersion,
    fontMetricsVersion: system._fontMetricsVersion,
  });
  system._target = { ...system._target, entries: [] };
  const raw = { id: resident.id, anchorX: -1000, anchorY: 100, w: 1,
    positionVersion: host.positionVersion - 1, sampledAt: settledAt - 1000,
    projectedAreaPx2: 1, anchorInViewport: false };
  const observations = system._prepareObservations([raw], [resident], snapshot, settledAt);
  assert.equal(observations[0].renderOutsideViewport, true);
  assert.equal(observations[0].currentProjection, false);
  assert.equal(observations[0].placementProjectionUsable, false);
  assert.equal(observations[0].wellOutsideViewport, false, 'stale display is never hard disappearance');
  const audit = (time, quiet = false) => system._resolveConflictForcedReplacementKeys(observations,
    { now: settledAt + time, interactionQuiet: quiet, allowReplacement: !quiet });
  assert.equal(audit(0).size, 0);
  assert.equal(system._lastConflictNextUpdateAt, settledAt + 720);
  assert.equal(audit(719).size, 0);
  assert.deepEqual([...audit(720)], [labelHandleKey(resident)]);
  assert.equal(audit(721, true).size, 0, 'no post-layout cleanup wave');
  assert.equal(system._retainedConflictSince.size, 0);
  observations[0].renderOutsideViewport = false;
  assert.equal(audit(2000).size, 0, 'returning to the viewport clears offscreen evidence');
  system.destroy();
});

test('GPU canonical world samples warm tracking without a duplicate read or stale overwrite', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false });
  const observer = new TrackedLabelObserver(host, { maxTrackedObservations: 8 });
  const snapshot = { ...host.captureFrameSnapshot({}), activeCount: 1000000, positionVersion: 10 };
  const handles = [{ id: 0, identityEpoch: snapshot.identityEpoch }];
  const candidates = [{ id: 0, worldX: 0.25, worldY: -0.5, worldZ: 0.75 }];
  observer.observe({ handles: [], snapshot, config: config(), now: 0 });
  assert.equal(observer.prefetch({ handles, candidates, snapshot, sampledAt: 25, now: 30 }), false);
  assert.equal(host.positionReadRequests, 0);
  assert.deepEqual(observer._worldById.get(0), {
    x: 0.25, y: -0.5, z: 0.75, positionVersion: 10, sampledAt: 25,
  });
  observer._readyResult = {
    token: { ...snapshot, positionVersion: 9 },
    result: { ids: new Uint32Array([0]), positions: new Float32Array([9, 9, 9]),
      positionVersion: 9, sampledAt: 35 },
  };
  observer._applyReady(snapshot, 35);
  assert.equal(observer._worldById.get(0).x, 0.25, 'a late older read cannot roll tracking backward');
  observer.prefetch({ handles, candidates: [{ id: 0, worldX: 8, worldY: 8, worldZ: 8 }],
    snapshot: { ...snapshot, positionVersion: 9 }, sampledAt: 40, now: 40 });
  assert.equal(observer._worldById.get(0).positionVersion, 10);
  const observed = observer.observe({ handles, snapshot, config: config(), now: 41 });
  assert.equal(observed.displayedObservations.length, 1);
  assert.equal(host.positionReadRequests, 0, 'the selected cohort needs no independent GPU gather');
  observer.invalidateRenderer();
  const recreated = { ...snapshot, rendererGeneration: snapshot.rendererGeneration + 1, positionVersion: 1 };
  observer.prefetch({ handles, candidates: [{ id: 0, worldX: 0.5, worldY: 0, worldZ: 0 }],
    snapshot: recreated, sampledAt: 50, now: 50 });
  assert.equal(observer._worldById.get(0).positionVersion, 1, 'position versions may restart on renderer recreation');
  assert.equal(observer._worldById.get(0).x, 0.5);
  observer.destroy();
});

test('position-source changes accept restarted revisions and reject old readbacks and selections', async () => {
  let completeOldRead;
  const observer = new TrackedLabelObserver({
    readRenderedPositionsById: () => new Promise(resolve => { completeOldRead = resolve; }),
  });
  const snapshot = { rendererGeneration: 1, deviceGeneration: 1, identityEpoch: 1,
    topologyVersion: 1, filterVersion: 1, positionSourceVersion: 1,
    positionVersion: 10, activeCount: 1000000 };
  const handles = [{ id: 1, identityEpoch: 1 }];
  const candidates = [{ id: 1, worldX: 10, worldY: 0, worldZ: 0 }];
  observer.observe({ handles: [], snapshot, now: 0 });
  observer.prefetch({ handles, candidates, snapshot, sampledAt: 0, now: 0 });
  observer._startRead(Uint32Array.of(1), snapshot);
  const pending = observer._inFlight;
  const restarted = { ...snapshot, positionSourceVersion: 2, positionVersion: 1 };
  observer.observe({ handles: [], snapshot: restarted, now: 100 });
  observer.prefetch({ handles, candidates: [{ id: 1, worldX: 1, worldY: 0, worldZ: 0 }],
    snapshot: restarted, sampledAt: 100, now: 100 });
  assert.equal(observer._worldById.get(1).x, 1);
  completeOldRead({ ids: Uint32Array.of(1), positions: Float32Array.of(10, 0, 0),
    positionVersion: 10, sampledAt: 101 });
  await pending;
  observer.prefetch({ handles, candidates, snapshot, sampledAt: 102, now: 102 });
  assert.equal(observer._worldById.get(1).x, 1);
  assert.equal(observer._worldById.get(1).positionVersion, 1);
  assert.equal(observer._readyResult, null);
  assert.equal(observer._latestSnapshot.positionSourceVersion, 2);
  observer.destroy();
});

test('a completed target from a replaced position source cannot enter the current label field', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const settledAt = settleInitial(system, host);
  const previousTarget = system._target;
  const snapshot = host.captureFrameSnapshot(system.config, {
    configVersion: system._configVersion,
    selectionModeVersion: system._selectionModeVersion,
    fontMetricsVersion: system._fontMetricsVersion,
  });
  snapshot.positionSourceVersion = 2;
  snapshot.interaction.layoutActive = true;
  system._readyTarget = { target: { ...previousTarget, snapshotToken: {
    ...previousTarget.snapshotToken, requestId: system._lastAppliedRequestId + 1,
    capturedAt: settledAt, positionSourceVersion: 1,
  } }, completedAt: settledAt };
  system._applyReadyTarget(snapshot, settledAt + 1);
  assert.equal(system._staleDropReason, 'structural-version');
  assert.equal(system._target, previousTarget);
  system.destroy();
});


test('persistently clipped lagged residents become replaceable without a screen rectangle', () => {
  for (const clipping of [{ w: -1, ndcZ: NaN, anchorX: NaN, anchorY: NaN },
    { w: 1, ndcZ: -1.1, anchorX: 100, anchorY: 100 },
    { w: 1, ndcZ: 1.1, anchorX: 100, anchorY: 100 }]) {
    const host = new FakeLabelHost();
    const system = new LabelSystem(host, config());
    const at = settleInitial(system, host);
    const resident = system.transitionManager.getResidentHandles()[0];
    host.layoutActive = true;
    host.positionVersion += 1;
    const snapshot = host.captureFrameSnapshot(system.config);
    system._target = { ...system._target, entries: [] };
    const raw = { id: resident.id, ...clipping,
      positionVersion: host.positionVersion - 1, sampledAt: at - 1000 };
    const observations = system._prepareObservations([raw], [resident], snapshot, at);
    const observation = observations[0];
    assert.equal(observation.renderClipped, true);
    assert.equal(observation.currentProjection, false);
    assert.equal(observation.placementProjectionUsable, false);
    assert.equal(observation.behindCamera, false, 'lagged clipping never becomes hard disappearance');
    const audit = t => system._resolveConflictForcedReplacementKeys(observations,
      { now: at + t, interactionQuiet: false, allowReplacement: true });
    assert.equal(audit(0).size, 0);
    assert.equal(audit(719).size, 0);
    assert.deepEqual([...audit(720)], [labelHandleKey(resident)]);
    observation.renderClipped = false;
    assert.equal(audit(721).size, 0, 'a usable sample cancels clipping evidence');
    const unknown = system._prepareObservations([], [resident], snapshot, at + 1000);
    assert.equal(unknown[0].renderClipped, false, 'missing data never proves clipping');
    system.destroy();
  }
});

test('large-graph tracking consumes one bounded read directly and coalesces newer cohorts', async () => {
  const host = new FakeLabelHost({ synchronousCpu: false });
  const observer = new TrackedLabelObserver(host, { maxTrackedObservations: 8 });
  const pending = [];
  host.readRenderedPositionsById = (ids, options) => new Promise(resolve => {
    pending.push({ ids: Array.from(ids), options, resolve });
  });
  const snapshot = { ...host.captureFrameSnapshot({}), activeCount: 1000000 };
  const observe = (time, ids) => {
    host.scheduler.time = time;
    observer.observe({ residentHandles: ids.map(id => ({ id, identityEpoch: 1 })),
      snapshot: { ...snapshot, positionVersion: time + 1 }, config: config(), now: time });
  };
  observe(0, [0, 1]);
  for (let time = 33; time <= 330; time += 33) observe(time, [2, time / 33 + 2]);
  assert.equal(pending.length, 1, 'slow GPU completion cannot queue a read per frame');
  assert.equal(pending[0].options.deferReadback, false);
  assert.equal(pending[0].options.preferCached, false);
  pending[0].resolve({ ids: Uint32Array.of(0, 1), positions: new Float32Array(6), positionVersion: 1 });
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(pending.length, 2);
  assert.deepEqual(pending[1].ids, [2, 12], 'only the newest desired resident set follows');
  pending[1].resolve({ ids: Uint32Array.of(2, 12), positions: new Float32Array(6), positionVersion: 331 });
  await new Promise(resolve => setImmediate(resolve));
  observer.destroy();
});

test('unchanged placement reuses its conflict audit but membership actions are audited after commit', () => {
  const host = new FakeLabelHost();
  const system = new LabelSystem(host, config());
  const at = settleInitial(system, host);
  let calls = 0;
  const audit = system._resolveConflictForcedReplacementKeys;
  system._resolveConflictForcedReplacementKeys = function (...args) {
    calls += 1;
    return audit.apply(this, args);
  };
  host.layoutActive = true;
  host.positionVersion += 1;
  host.scheduler.time = at + 20;
  system.onAfterRender();
  assert.equal(calls, 1, 'an unchanged live anchor/offset field is checked once');
  calls = 0;
  host.activeIds.clear();
  host.filterVersion += 1;
  host.scheduler.time += 20;
  system.onAfterRender();
  assert.equal(calls, 2, 'hard exclusions cannot reuse the pre-commit field');
  assert.ok(system._lastCommit.hardInvalid > 0);
  assert.ok(system.transitionManager.displayedState.every(state => state.state === 'exiting'));
  system.destroy();
});
