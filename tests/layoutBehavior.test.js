import test from 'node:test';
import assert from 'node:assert/strict';
import { BehaviorManager, BehaviorRegistry } from '../src/behaviors/index.js';
import { LayoutBehavior } from '../src/behaviors/LayoutBehavior.js';
import { HeliosStateManager } from '../src/state/index.js';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForLayoutRunState(layout, expected, timeoutMs = 250) {
  const start = performance.now();
  while (performance.now() - start < timeoutMs) {
    if (layout.runState() === expected) {
      return;
    }
    await sleep(10);
  }
  assert.equal(layout.runState(), expected);
}

class MockLayout {
  constructor(key, {
    label = key,
    dynamic = key !== 'static',
    parameters = { strength: 1.5, recenter: true },
  } = {}) {
    this.key = key;
    this.label = label;
    this.dynamic = dynamic;
    this.parameters = { ...parameters };
    this.reheatCalls = [];
    this.seedCalls = 0;
  }

  getParameterBindings() {
    const bindings = [
      {
        key: 'alphaCurrent',
        label: 'Temp.',
        type: 'display',
        get: () => 0.25,
        history: { length: 4, sampleMs: 1000, scale: 'log', min: 0.001, max: 1 },
      },
      {
        key: 'strength',
        label: 'Strength',
        type: 'number',
        min: 0,
        max: 10,
        step: 0.1,
        get: () => this.parameters.strength,
        set: (value) => {
          this.parameters.strength = Number(value);
        },
      },
      {
        key: 'recenter',
        label: 'Recenter',
        type: 'boolean',
        get: () => this.parameters.recenter === true,
        set: (value) => {
          this.parameters.recenter = value === true;
        },
      },
    ];
    if (Object.prototype.hasOwnProperty.call(this.parameters, 'layoutScheduling')) {
      bindings.push({
        key: 'layoutScheduling',
        label: 'Scheduling',
        type: 'select',
        options: [
          { value: 'auto', label: 'Auto' },
          { value: 'full', label: 'Full' },
          { value: 'chunked', label: 'Chunked' },
        ],
        get: () => this.parameters.layoutScheduling,
        set: (value) => {
          this.parameters.layoutScheduling = value;
        },
      });
    }
    if (Object.prototype.hasOwnProperty.call(this.parameters, 'layoutChunkCount')) {
      bindings.push({
        key: 'layoutChunkCount',
        label: 'Chunks',
        type: 'number',
        min: 2,
        max: 10,
        step: 1,
        get: () => this.parameters.layoutChunkCount,
        set: (value) => {
          this.parameters.layoutChunkCount = Number(value);
        },
      });
    }
    return {
      key: this.key,
      label: this.label,
      dynamic: this.dynamic,
      bindings: this.dynamic ? bindings : [],
    };
  }

  reheat(reason = 'layout') {
    this.reheatCalls.push(reason);
    return this;
  }

  seedFromNetworkPositions() {
    this.seedCalls += 1;
    return this;
  }
}

class MockHelios extends EventTarget {
  constructor() {
    super();
    this.network = { nodeCount: 32, nodeCapacity: 32 };
    this.options = { mode: '2d' };
    this.renderer = { device: { type: 'webgpu' } };
    this.layers = { canvas: new EventTarget() };
    this.states = new HeliosStateManager();
    this.scheduler = {
      layoutEnabled: true,
      state: 'running',
      getLayoutState() {
        return this.state;
      },
      requestRender() {},
      requestLayout() {},
      setLayoutEnabled: (enabled, reason = 'user') => {
        this.scheduler.layoutEnabled = enabled !== false;
        this.scheduler.state = enabled !== false
          ? 'running'
          : (reason === 'alpha-min' || reason === 'idle' || reason === 'temperature' ? 'idle' : 'stopped');
      },
    };
    this.calls = {
      created: [],
      layoutSet: [],
      start: 0,
      stop: [],
      positionAttributes: [],
    };
    this._layout = new MockLayout('worker:force3d', { label: 'Force (worker)' });
  }

  on(type, handler, options) {
    this.addEventListener(type, handler, options);
    return () => this.removeEventListener(type, handler, options);
  }

  emit(type, detail) {
    const event = new Event(type);
    event.detail = detail;
    this.dispatchEvent(event);
  }

  layout(value) {
    if (arguments.length === 0) return this._layout;
    this._layout = value;
    this.calls.layoutSet.push(value.key);
    this.emit('layout:changed', { key: value.key, layout: value });
    return this;
  }

  createLayout(spec = {}) {
    const key = spec?.type === 'gpu-force'
      ? 'gpu-force'
      : spec?.type === 'd3force3d'
        ? 'd3force3d'
        : spec?.type === 'worker' && spec?.options?.layout === 'jitter'
          ? 'worker:jitter'
          : spec?.type === 'static'
            ? 'static'
            : 'worker:force3d';
    const layout = new MockLayout(key, {
      label: key,
      dynamic: key !== 'static',
    });
    layout.options = { ...(spec?.options ?? {}) };
    this.calls.created.push({ type: spec?.type ?? 'static', key });
    return layout;
  }

  getLayoutPositionAttributeChoices() {
    return [
      { value: '_helios_visuals_position', label: 'Current positions', dimension: 3 },
      { value: 'embedding2d', label: 'embedding2d (2D)', dimension: 2 },
      { value: 'embedding3d', label: 'embedding3d (3D)', dimension: 3 },
    ];
  }

  setLayoutPositionsFromNodeAttribute(name) {
    this.calls.positionAttributes.push(name);
    return name !== 'missing';
  }

  startLayout() {
    this.calls.start += 1;
    this.scheduler.state = 'running';
    this.emit('layout:start', { reason: 'user' });
    return this;
  }

  stopLayout(reason = 'user') {
    this.calls.stop.push(reason);
    this.scheduler.state = reason === 'alpha-min' || reason === 'idle' || reason === 'temperature'
      ? 'idle'
      : 'stopped';
    this.emit('layout:stop', { reason });
    return this;
  }
}

function attachLayoutBehavior(helios = new MockHelios(), options = {}) {
  const manager = new BehaviorManager(helios, new BehaviorRegistry().register('layout', LayoutBehavior));
  const layout = manager.use('layout', options);
  return { helios, manager, layout };
}

function dispatchCanvasEvent(helios, type, props = {}) {
  const event = new Event(type);
  for (const [key, value] of Object.entries(props)) {
    event[key] = value;
  }
  helios.layers.canvas.dispatchEvent(event);
}

test('layout behavior registers, attaches, and exposes public lifecycle state', () => {
  const { manager, layout } = attachLayoutBehavior();

  assert.ok(layout instanceof LayoutBehavior);
  assert.equal(manager.get('layout'), layout);
  assert.equal(layout.type(), 'worker:force3d');
  assert.equal(layout.runState(), 'running');
  assert.deepEqual(layout.choices().map((entry) => entry.value), [
    'worker:force3d',
    'gpu-force',
    'd3force3d',
    'worker:jitter',
    'static',
  ]);
});

test('layout behavior updates layout config through public behavior methods', () => {
  const { helios, layout } = attachLayoutBehavior();

  layout.parameter('strength', 3.25);
  layout.parameter('recenter', false);
  layout.positionAttribute('embedding2d');
  layout.type('gpu-force');

  assert.equal(layout.parameter('strength'), 3.25);
  assert.equal(layout.positionAttribute(), 'embedding2d');
  assert.equal(layout.type(), 'gpu-force');
  assert.equal(helios.calls.layoutSet.at(-1), 'gpu-force');
});

test('layout behavior rebaselines heuristic parameter defaults after network changes', () => {
  const { helios } = attachLayoutBehavior();

  assert.equal(helios.states.get('layout.parameters.strength'), 1.5);
  assert.equal(helios.states.status('layout.parameters.strength').state, 'default');

  helios.layout().parameters.strength = 2.25;
  helios.emit('network:replaced', { reason: 'network-size-heuristic' });

  assert.equal(helios.states.get('layout.parameters.strength'), 2.25);
  assert.equal(helios.states.status('layout.parameters.strength').state, 'default');
  assert.deepEqual(helios.states.getOverrides(), {});

  helios.states.set('layout.parameters.strength', 3, { source: 'ui' });
  helios.layout().parameters.strength = 2.5;
  helios.emit('network:replaced', { reason: 'network-size-heuristic' });

  assert.equal(helios.states.get('layout.parameters.strength'), 3);
  assert.equal(helios.states.status('layout.parameters.strength').state, 'changed');
});

test('layout behavior defaults pause-on-interaction from active network size', () => {
  const small = attachLayoutBehavior();
  assert.equal(small.layout.pauseOnInteraction(), false);
  assert.equal(small.helios.states.get('layout.pauseOnInteraction'), false);

  const largeHelios = new MockHelios();
  largeHelios.network = { nodeCount: 1_000_000, nodeCapacity: 1_000_000 };
  const large = attachLayoutBehavior(largeHelios);
  assert.equal(large.layout.pauseOnInteraction(), true);
  assert.equal(largeHelios.states.get('layout.pauseOnInteraction'), true);
});

test('layout behavior temporarily pauses running dynamic layout on manual camera moves when enabled', async () => {
  const helios = new MockHelios();
  helios.network = { nodeCount: 1_000_000, nodeCapacity: 1_000_000 };
  const { layout } = attachLayoutBehavior(helios, { pauseOnInteractionResumeDelayMs: 40 });

  helios.emit('camera:move', { origin: 'program', action: 'pan' });
  assert.equal(layout.runState(), 'running');

  helios.emit('camera:move', { origin: 'interaction', action: 'pan' });
  assert.equal(layout.runState(), 'idle');
  assert.equal(helios.scheduler.layoutEnabled, false);

  await sleep(20);
  helios.emit('camera:move', { origin: 'interaction', action: 'pan' });
  await sleep(25);
  assert.equal(layout.runState(), 'idle');

  await waitForLayoutRunState(layout, 'running');
  assert.equal(helios.scheduler.layoutEnabled, true);
});

test('layout behavior waits for pointer interaction to end before debounced resume', async () => {
  const helios = new MockHelios();
  helios.network = { nodeCount: 1_000_000, nodeCapacity: 1_000_000 };
  const { layout } = attachLayoutBehavior(helios, { pauseOnInteractionResumeDelayMs: 40 });

  dispatchCanvasEvent(helios, 'pointerdown', { pointerId: 1 });
  helios.emit('camera:move', { origin: 'interaction', action: 'rotate' });
  assert.equal(layout.runState(), 'idle');

  await sleep(70);
  assert.equal(layout.runState(), 'idle');

  dispatchCanvasEvent(helios, 'pointerup', { pointerId: 1 });
  await waitForLayoutRunState(layout, 'running');
});

test('layout behavior respects explicit pause-on-interaction choices across network replacement', () => {
  const helios = new MockHelios();
  const { layout } = attachLayoutBehavior(helios);

  helios.network = { nodeCount: 1_200_000, nodeCapacity: 1_200_000 };
  helios.emit('network:replaced', { reason: 'large-network' });
  assert.equal(layout.pauseOnInteraction(), true);
  assert.equal(helios.states.get('layout.pauseOnInteraction'), true);
  assert.equal(helios.states.status('layout.pauseOnInteraction').state, 'default');

  layout.pauseOnInteraction(false);
  assert.equal(helios.states.status('layout.pauseOnInteraction').state, 'changed');
  helios.scheduler.state = 'running';
  helios.emit('camera:move', { origin: 'interaction', action: 'zoom' });
  assert.equal(layout.runState(), 'running');

  helios.emit('network:replaced', { reason: 'large-network-again' });
  assert.equal(layout.pauseOnInteraction(), false);

  layout.pauseOnInteraction(true);
  helios.emit('camera:move', { origin: 'interaction', action: 'zoom' });
  assert.equal(layout.runState(), 'idle');
  layout.pauseOnInteraction(false);
  assert.equal(layout.runState(), 'running');
});

test('layout behavior registers gpu-force chunk scheduling parameters as state entries', () => {
  const helios = new MockHelios();
  helios._layout = new MockLayout('gpu-force', {
    label: 'Force (GPU)',
    parameters: {
      strength: 1.5,
      recenter: true,
      layoutScheduling: 'auto',
      layoutChunkCount: 2,
    },
  });
  const { layout } = attachLayoutBehavior(helios);

  assert.equal(helios.states.get('layout.parameters.layoutScheduling'), 'auto');
  assert.equal(helios.states.status('layout.parameters.layoutScheduling').state, 'default');
  assert.equal(helios.states.get('layout.parameters.layoutChunkCount'), 2);
  assert.equal(helios.states.status('layout.parameters.layoutChunkCount').state, 'default');

  helios.states.set('layout.parameters.layoutScheduling', 'chunked', { source: 'ui' });
  helios.states.set('layout.parameters.layoutChunkCount', 6, { source: 'ui' });

  assert.equal(layout.parameter('layoutScheduling'), 'chunked');
  assert.equal(layout.parameter('layoutChunkCount'), 6);
  assert.equal(helios.states.status('layout.parameters.layoutScheduling').state, 'changed');
  assert.equal(helios.states.status('layout.parameters.layoutChunkCount').state, 'changed');
});

test('layout behavior start stop reheat and reset delegate to lower layers without owning engines', () => {
  const { helios, layout } = attachLayoutBehavior();

  layout.stop('manual-pause');
  layout.start();
  layout.reheat('manual-reheat');
  layout.positionAttribute('embedding3d');
  const resetResult = layout.reset({ reason: 'manual-reset' });

  assert.equal(resetResult, true);
  assert.deepEqual(helios.calls.stop, ['manual-pause']);
  assert.equal(helios.calls.start >= 2, true);
  assert.deepEqual(helios.calls.positionAttributes, ['embedding3d']);
  assert.deepEqual(helios.layout().reheatCalls, ['manual-reheat', 'manual-reset']);
  assert.equal(helios.layout().seedCalls >= 1, true);
});

test('layout behavior serializes and restores public layout config', () => {
  const { layout } = attachLayoutBehavior();
  layout.type('gpu-force', { preserveRunState: false });
  layout.parameter('strength', 4.5);
  layout.parameter('recenter', false);
  layout.positionAttribute('embedding2d');
  layout.stop('serialize-test');
  const snapshot = layout.serialize();

  const { helios: restoredHelios, layout: restored } = attachLayoutBehavior();
  restored.restore(snapshot);

  assert.equal(restored.type(), 'gpu-force');
  assert.equal(restored.positionAttribute(), '_helios_visuals_position');
  assert.equal(restored.parameter('strength'), 4.5);
  assert.equal(restored.parameter('recenter'), false);
  assert.equal(restored.runState(), 'stopped');
  assert.deepEqual(restoredHelios.calls.stop, ['restore']);
});

test('layout position source is an action input, not a tracked state entry', () => {
  const { helios, layout } = attachLayoutBehavior();

  assert.equal(helios.states.entry('layout.positionAttribute'), null);
  layout.positionAttribute('embedding2d');

  assert.equal(layout.positionAttribute(), 'embedding2d');
  assert.equal(helios.states.entry('layout.positionAttribute'), null);
  assert.equal(helios.states.status('layout.positionAttribute').state, 'default');
  assert.equal(Object.hasOwn(helios.states.getOverrides({ aliases: 'preferred' }), 'layout.positionAttribute'), false);
});
