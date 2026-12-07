import test from 'node:test';
import assert from 'node:assert/strict';
import { LabelsBehavior } from '../src/behaviors/LabelsBehavior.js';
import { HoverBehavior } from '../src/behaviors/HoverBehavior.js';
import { SelectionBehavior } from '../src/behaviors/SelectionBehavior.js';
import { applyHoverLabelConfig } from '../src/behaviors/interactionShared.js';

class FakeScheduler {
  constructor() {
    this.running = false;
    this.renderRequests = 0;
    this.time = 0;
    this.lifecycleListeners = new Set();
  }

  now() { return this.time; }

  requestRender() { this.renderRequests += 1; }

  subscribeLifecycle(listener) {
    this.lifecycleListeners.add(listener);
    return () => this.lifecycleListeners.delete(listener);
  }

  scheduleTimeout() { throw new Error('manual label tests must not schedule timeouts'); }

  clearScheduledTimeout() {}

  getLayoutState() { return 'idle'; }
}

class MockHelios extends EventTarget {
  constructor() {
    super();
    this.network = null;
    this.renderer = null;
    this.layers = { svg: null, size: { width: 800, height: 600 } };
    this.size = this.layers.size;
    this.manualRendering = true;
    this.scheduler = new FakeScheduler();
    this._rendererGeneration = 0;
    this._deviceGeneration = 0;
    this._picking = { hover: null, gesture: null };
    this._positionsConfig = { source: 'network', delegate: null };
    this.behaviors = { get: () => null };
  }

  on(type, handler, options) {
    this.addEventListener(type, handler, options);
    return () => this.removeEventListener(type, handler, options);
  }

  _getRenderNetwork() { return this.network; }

  getGraphFilter() { return null; }
}

function createContext(helios, behaviors) {
  helios.behaviors = { get: (id) => behaviors.get(id) ?? null };
  return {
    helios,
    get network() { return helios.network; },
    subscribe(target, eventName, handler, options) {
      if (typeof target?.on === 'function') return target.on(eventName, handler, options);
      target?.addEventListener?.(eventName, handler, options);
      return () => target?.removeEventListener?.(eventName, handler, options);
    },
    getBehavior(id) { return behaviors.get(id) ?? null; },
  };
}

test('LabelsBehavior owns the modular runtime and product-level configuration', () => {
  const helios = new MockHelios();
  const labels = new LabelsBehavior();
  const behaviors = new Map([['labels', labels]]);
  labels.attach(createContext(helios, behaviors));

  assert.ok(labels._host, 'behavior must own the Helios adapter');
  assert.ok(labels._system, 'behavior must own the runtime pipeline');
  assert.equal(labels._host.helios, helios);
  assert.equal(labels.mode(), 'selected-only');

  labels.labels({
    mode: 'selected-only',
    maxVisible: 24,
    minScreenRadiusPx: 3.5,
    stability: 'stable',
    responsiveness: 'responsive',
    source: 'Label',
    fontFamily: 'Menlo, monospace',
  });

  assert.deepEqual(
    {
      mode: labels.mode(),
      maxVisible: labels.maxVisible(),
      minScreenRadiusPx: labels.minScreenRadius(),
      stability: labels.stability(),
      responsiveness: labels.responsiveness(),
      source: labels.source(),
      fontFamily: labels.fontFamily(),
    },
    {
      mode: 'selected-only',
      maxVisible: 24,
      minScreenRadiusPx: 3.5,
      stability: 'stable',
      responsiveness: 'responsive',
      source: 'Label',
      fontFamily: 'Menlo, monospace',
    },
  );
  assert.equal(Object.hasOwn(labels.state, 'stabilityMotionRefreshMs'), false);
  assert.equal(Object.hasOwn(labels.stateEntries(), 'enabled'), false);
  assert.equal(Object.hasOwn(labels.getPublicState(), 'enabled'), false);
  assert.equal(Object.hasOwn(labels.getPublicState(), 'selectionMode'), false);
  assert.equal(typeof labels.enabled, 'undefined');
  const entries = labels.stateEntries();
  for (const key of [
    'mode',
    'source',
    'maxVisible',
    'minScreenRadiusPx',
    'stability',
    'responsiveness',
    'fallbackSources',
    'fontFamily',
    'fontSizeScale',
    'fill',
    'outlineColor',
    'outlineWidth',
    'offsetPx',
    'maxChars',
    'maxRows',
  ]) {
    assert.ok(entries[key], `labels.${key} must be independently tracked and restorable`);
  }
  let fillNotification = null;
  const unsubscribeFill = entries.fill.subscribe((_value, detail) => {
    fillNotification = detail;
  });
  labels.fill('#123456ff');
  assert.equal(entries.fill.getter(), '#123456ff');
  assert.ok(fillNotification.storageKeys.includes('labels.fill'));
  unsubscribeFill();
  assert.ok(helios.scheduler.renderRequests > 0);

  const sourceVersion = labels.state.sourceVersion;
  labels.invalidateSource();
  assert.equal(labels.state.sourceVersion, sourceVersion + 1);

  labels.detach();
  assert.equal(labels._system, null);
  assert.equal(labels._host, null);
  assert.equal(helios.scheduler.lifecycleListeners.size, 0);
});

test('a private experiment harness is injected without entering public or persisted label state', () => {
  const helios = new MockHelios();
  let workNow = 0;
  const labels = new LabelsBehavior({
    __instrumentation: {
      experiments: { eligibilityClock: 'per-identity' },
      detailedTimings: true,
      workClock: () => workNow++,
    },
  });
  const behaviors = new Map([['labels', labels]]);
  labels.attach(createContext(helios, behaviors));

  assert.equal(labels._system.experiments.eligibilityClock, 'per-identity');
  assert.equal(labels._system.stageTimings.enabled, true);
  assert.equal(Object.hasOwn(labels.state, 'experiments'), false);
  assert.equal(Object.hasOwn(labels.getPublicState(), 'experiments'), false);
  assert.equal(JSON.stringify(labels.getPublicState()).includes('per-identity'), false);
  labels.detach();
});

test('selection and hover behaviors do not mutate base label policy', () => {
  const helios = new MockHelios();
  const labels = new LabelsBehavior();
  const hover = new HoverBehavior({ hoverLabel: true, hoverLabelSource: 'auto' });
  const selection = new SelectionBehavior();
  const behaviors = new Map([
    ['labels', labels],
    ['hover', hover],
    ['selection', selection],
  ]);
  const context = createContext(helios, behaviors);
  labels.attach(context);
  selection.attach(context);
  hover.attach(context);

  assert.equal(labels.mode(), 'selected-only');
  applyHoverLabelConfig(context);
  assert.equal(labels._hoverPolicy.enabled, true);
  assert.equal(typeof labels._hoverPolicy.source, 'function');
  assert.equal(Object.hasOwn(labels.getPublicState(), 'hoveredNodeEnabled'), false);
  assert.equal(Object.hasOwn(labels.getPublicState(), 'hoveredNodeSource'), false);
  assert.equal(labels.mode(), 'selected-only', 'hover policy must not change base membership mode');

  helios._picking.pointer = { inside: true, x: 44, y: 55 };
  helios.dispatchEvent(new CustomEvent('node:hover', {
    detail: { state: 'in', index: 7, x: 44, y: 55 },
  }));
  assert.equal(labels._system._hoverTarget?.id, 7);

  hover.update({ hoverLabel: false });
  applyHoverLabelConfig(context);
  assert.equal(labels._hoverPolicy.enabled, false);
  assert.equal(labels._system._hoverTarget, null);
  assert.equal(labels.mode(), 'selected-only');

  hover.update({ hoverLabel: true });
  assert.equal(labels._hoverPolicy.enabled, true);
  assert.equal(labels._system._hoverTarget?.id, 7, 're-enable restores the still-hovered node');
  assert.equal(labels._system._hoverTarget?.anchorX, 44);
  assert.equal(labels._system._hoverTarget?.anchorY, 55);

  hover.detach();
  selection.detach();
  labels.detach();
});

test('programmatic hover clear and restore cannot leave a forced label target behind', () => {
  const helios = new MockHelios();
  const labels = new LabelsBehavior();
  const hover = new HoverBehavior({ hoverLabel: true });
  const behaviors = new Map([
    ['labels', labels],
    ['hover', hover],
  ]);
  const context = createContext(helios, behaviors);
  labels.attach(context);
  hover.attach(context);

  helios.dispatchEvent(new CustomEvent('node:hover', {
    detail: { state: 'in', index: 9, x: 12, y: 23 },
  }));
  assert.equal(labels._system._hoverTarget?.id, 9);

  hover.clearNodeHover({ silent: true });
  assert.equal(labels._system._hoverTarget, null, 'silent clear removes the forced overlay target');

  helios.dispatchEvent(new CustomEvent('node:hover', {
    detail: { state: 'in', index: 7, x: 34, y: 45 },
  }));
  assert.equal(labels._system._hoverTarget?.id, 7);

  hover.restore({ options: { hoverLabel: true } });
  assert.equal(hover.state.hoveredNode, -1);
  assert.equal(labels._system._hoverTarget, null, 'restore clears the target it briefly re-adopted');

  hover.detach();
  labels.detach();
});

test('late LabelsBehavior activation adopts the existing hover policy and target', () => {
  const helios = new MockHelios();
  const hover = new HoverBehavior({ hoverLabel: true, hoverLabelSource: 'auto' });
  const behaviors = new Map([['hover', hover]]);
  const context = createContext(helios, behaviors);
  hover.attach(context);
  helios._picking.pointer = { inside: true, x: 31, y: 42 };
  helios.dispatchEvent(new CustomEvent('node:hover', {
    detail: { state: 'in', index: 5, x: 31, y: 42 },
  }));
  assert.equal(hover.state.hoveredNode, 5);

  const labels = new LabelsBehavior();
  behaviors.set('labels', labels);
  labels.attach(context);

  assert.equal(labels._hoverPolicy.enabled, true);
  assert.equal(typeof labels._hoverPolicy.source, 'function');
  assert.equal(labels._system._hoverTarget?.id, 5);
  assert.equal(labels._system._hoverTarget?.anchorX, 31);
  assert.equal(labels._system._hoverTarget?.anchorY, 42);

  labels.detach();
  hover.detach();
});

test('serialization stores only product configuration and callback sources require invalidation', () => {
  const helios = new MockHelios();
  const labels = new LabelsBehavior();
  const behaviors = new Map([['labels', labels]]);
  labels.attach(createContext(helios, behaviors));

  const callback = (id) => `node ${id}`;
  labels.update({
    mode: 'auto',
    source: callback,
    maxVisible: 31,
    fill: '#ff00ffaa',
    stability: 'stable',
    responsiveness: 'balanced',
  });
  labels.setHoverPolicy({ enabled: true, source: '$id' });
  const beforeInvalidation = labels.state.sourceVersion;
  labels.invalidateSource();

  const snapshot = labels.serialize();
  assert.equal(snapshot.options.source, null, 'functions are runtime-only');
  assert.equal(snapshot.options.sourceVersion, beforeInvalidation + 1);
  assert.equal(Object.hasOwn(snapshot.options, 'hoveredNodeEnabled'), false);
  assert.equal(Object.hasOwn(snapshot.options, 'canonicalTarget'), false);

  const restoredHelios = new MockHelios();
  const restored = new LabelsBehavior();
  const restoredBehaviors = new Map([['labels', restored]]);
  restored.attach(createContext(restoredHelios, restoredBehaviors));
  restored.restore(snapshot);

  assert.equal(restored.mode(), 'auto');
  assert.equal(restored.maxVisible(), 31);
  assert.equal(restored.fill(), '#ff00ffaa');
  assert.equal(restored.stability(), 'stable');
  assert.equal(restored.responsiveness(), 'balanced');
  assert.equal(restored.source(), null);
  assert.equal(Object.hasOwn(restored.getPublicState(), 'hoveredNodeEnabled'), false);

  restored.detach();
  labels.detach();
});

test('legacy label policy aliases are ignored instead of translated', () => {
  const labels = new LabelsBehavior({
    enabled: false,
    selectionMode: 'selected-only',
    mode: 'auto',
  });
  assert.equal(labels.mode(), 'auto');
  labels.update({ enabled: false, selectionMode: 'selected-only' });
  assert.equal(labels.mode(), 'auto');
  labels.mode('selected');
  assert.equal(labels.mode(), 'auto');
  labels.mode('selected-only');
  assert.equal(labels.mode(), 'selected-only');
});

test('renderer and network lifecycle events route through the behavior-owned system', () => {
  const helios = new MockHelios();
  const labels = new LabelsBehavior({ mode: 'auto' });
  const behaviors = new Map([['labels', labels]]);
  labels.attach(createContext(helios, behaviors));

  const calls = [];
  labels._system.onRendererWillChange = (detail) => calls.push(['will', detail.reason]);
  labels._system.onRendererChanged = (detail) => calls.push(['changed', detail.reason]);
  labels._system.onNetworkReplaced = () => calls.push(['network']);
  labels._system.markSceneDirty = () => calls.push(['dirty']);
  labels._system.onNodeHover = (detail) => calls.push(['hover', detail.state, detail.index]);

  helios.dispatchEvent(new CustomEvent('renderer:will-change', { detail: { reason: 'test' } }));
  helios.dispatchEvent(new CustomEvent('renderer:changed', { detail: { reason: 'test' } }));
  helios.dispatchEvent(new Event('network:replaced'));
  helios.dispatchEvent(new Event('graph:filter-changed'));
  helios.dispatchEvent(new CustomEvent('node:hover', {
    detail: { state: 'in', index: 7, x: 10, y: 20 },
  }));

  assert.deepEqual(calls, [
    ['will', 'test'],
    ['changed', 'test'],
    ['network'],
    ['dirty'],
    ['hover', 'in', 7],
  ]);

  labels.detach();
  helios.dispatchEvent(new Event('network:replaced'));
  assert.equal(calls.length, 5, 'detach must remove all Helios subscriptions');
});
