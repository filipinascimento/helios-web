import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Scheduler } from '../src/scheduler/Scheduler.js';

if (typeof globalThis.requestAnimationFrame !== 'function') {
  globalThis.requestAnimationFrame = () => 0;
}
if (typeof globalThis.cancelAnimationFrame !== 'function') {
  globalThis.cancelAnimationFrame = () => {};
}

function createScheduler(options = {}) {
  const scheduler = new Scheduler(options);
  scheduler.setGeometryCallback(() => ({ frame: true }));
  scheduler.setRenderCallback(() => {});
  scheduler.running = true;
  scheduler._lastRenderTime = -Infinity;
  return scheduler;
}

test('renders once initially, then only when requested', () => {
  const scheduler = createScheduler();
  let renders = 0;
  scheduler.setRenderCallback(() => {
    renders += 1;
  });

  scheduler.tick(0);
  assert.equal(renders, 1);

  scheduler.tick(16);
  assert.equal(renders, 1, 'should not render again without request');

  scheduler.requestRender();
  scheduler.tick(32);
  assert.equal(renders, 2, 'should render when explicitly requested');
});

test('geometry updates flag rendering on next tick', () => {
  const scheduler = createScheduler();
  let renders = 0;
  let geometryRuns = 0;
  scheduler.setGeometryCallback(() => {
    geometryRuns += 1;
    return { frame: geometryRuns };
  });
  scheduler.setRenderCallback(() => {
    renders += 1;
  });

  scheduler.tick(0);
  assert.equal(renders, 1);
  assert.equal(geometryRuns, 1);

  scheduler.requestGeometry();
  scheduler.tick(16);
  assert.equal(geometryRuns, 2, 'geometry should run after request');
  assert.equal(renders, 2, 'render should follow geometry update');
});

test('render callback can keep a frame pending by returning false', () => {
  const scheduler = createScheduler();
  let attempts = 0;
  scheduler.setRenderCallback(() => {
    attempts += 1;
    return attempts > 1;
  });

  scheduler.tick(0);
  assert.equal(attempts, 1);
  assert.equal(scheduler._needsRender, true, 'suppressed render should remain pending');
  assert.equal(scheduler._renderCount, 0, 'suppressed render should not count as drawn');

  scheduler.tick(16);
  assert.equal(attempts, 2);
  assert.equal(scheduler._needsRender, false);
  assert.equal(scheduler._renderCount, 1);
});

test('render callback can request a follow-up frame without the request being swallowed', () => {
  const scheduler = createScheduler();
  let renders = 0;
  scheduler.setRenderCallback(() => {
    renders += 1;
    if (renders === 1) scheduler.requestRender();
  });

  scheduler.tick(0);
  assert.equal(renders, 1);
  assert.equal(scheduler._needsRender, true, 'request made during render must remain pending');

  scheduler.tick(16);
  assert.equal(renders, 2, 'pending follow-up request should render on the next tick');
  assert.equal(scheduler._needsRender, false);
});

test('maxFps throttles renders but preserves pending render requests', () => {
  const scheduler = createScheduler({ maxFps: 1 });
  let renders = 0;
  scheduler.setRenderCallback(() => {
    renders += 1;
  });

  scheduler.tick(0);
  assert.equal(renders, 1);

  scheduler.requestRender();
  scheduler.tick(500);
  assert.equal(renders, 1, 'should skip render before interval elapses');

  scheduler.tick(1100);
  assert.equal(renders, 2, 'should render once interval has elapsed');
});

test('attribute auto-update runs after renders with optional frame skipping', () => {
  const scheduler = createScheduler({ attributeAutoUpdate: true, attributeFrameSkip: 1 });
  const attributeRuns = [];
  scheduler.setAttributeCallback((frame) => {
    attributeRuns.push(frame.frameId);
  });
  let renderId = 0;
  scheduler.setRenderCallback(() => {
    renderId += 1;
    scheduler.currentFrame.frameId = renderId;
  });

  scheduler.tick(0); // first render
  assert.deepEqual(attributeRuns, [1], 'attribute update should run on first render');

  scheduler.requestRender();
  scheduler.tick(16); // second render, should be skipped due to frameSkip=1
  assert.deepEqual(attributeRuns, [1], 'attribute update should skip one render');

  scheduler.requestRender();
  scheduler.tick(32); // third render, attribute should run
  assert.deepEqual(attributeRuns, [1, 3], 'attribute update should run after skip window');

  scheduler.stop();
});

test('attribute auto-update respects max fps when timer-driven', async () => {
  const scheduler = createScheduler({ attributeAutoUpdate: true, attributeMaxFps: 2, attributeRunWhenIdle: true });
  const attributeRuns = [];
  scheduler.setAttributeCallback((frame) => {
    attributeRuns.push({ frame: frame.frameId, time: performance.now() });
  });
  let renderId = 0;
  scheduler.setRenderCallback(() => {
    renderId += 1;
    scheduler.currentFrame.frameId = renderId;
  });

  scheduler.tick(0); // render 1 + attribute run 1
  scheduler.requestRender();
  scheduler.tick(100); // render 2, too soon for attribute (max fps 2 => 500 ms)
  assert.equal(attributeRuns.length, 1);

  await new Promise((resolve) => setTimeout(resolve, 550));
  scheduler._maybeRunAttributeUpdate('timer');
  assert.equal(attributeRuns.length, 2, 'attribute update should run after interval elapses');

  scheduler.stop();
});

test('scheduler-owned timeouts run through scheduler helpers and clear on stop', async () => {
  const scheduler = createScheduler();
  let runs = 0;

  scheduler.scheduleTimeout(() => { runs += 1; }, 0);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(runs, 1);

  scheduler.scheduleTimeout(() => { runs += 1; }, 20);
  scheduler.stop();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert.equal(runs, 1, 'stop should clear scheduler-owned pending timers');
});

test('scheduler-owned timeout deadlines use elapsed monotonic time when RAF time is stale', async () => {
  const scheduler = createScheduler();
  scheduler._lastTime = 1;
  const deliveredAt = await new Promise((resolve) => {
    scheduler.scheduleTimeout(resolve, 0);
  });
  assert.ok(deliveredAt > 1, 'timeout delivery must not reuse the last rendered-frame timestamp');
  assert.equal(scheduler._lastTime, 1, 'deadline delivery does not mutate the layout frame clock');
  scheduler.stop();
});

test('scheduler now never regresses behind an asynchronous deadline between RAF ticks', async () => {
  const scheduler = createScheduler();
  scheduler._lastTime = 1;
  const deliveredAt = await new Promise((resolve) => {
    scheduler.scheduleTimeout(resolve, 0);
  });
  const renderLifecycleAt = scheduler.now();
  assert.ok(
    renderLifecycleAt >= deliveredAt,
    'a render requested by an async deadline must observe the same or later Scheduler time',
  );
  assert.equal(scheduler._lastTime, 1, 'elapsed Scheduler time must not rewrite the RAF/layout clock');
  scheduler.stop();
});

test('scheduler lifecycle reports stop/start generations for owner re-arming', () => {
  const scheduler = createScheduler();
  const events = [];
  const unsubscribe = scheduler.subscribeLifecycle((event) => events.push({ ...event }));

  scheduler.stop();
  scheduler.start();
  scheduler.stop();
  unsubscribe();

  assert.deepEqual(events.map((event) => event.type), ['stopping', 'started', 'stopping']);
  assert.equal(events[0].generation, 0);
  assert.equal(events[1].generation, 1);
  assert.equal(events[2].generation, 1);
  assert.equal(events[1].running, true);
  assert.equal(events[2].running, true, 'stopping is emitted before handles are cleared');
});

test('scheduler-owned intervals run through scheduler helpers and clear on stop', async () => {
  const scheduler = createScheduler();
  let runs = 0;

  const handle = scheduler.scheduleInterval(() => { runs += 1; }, 5);
  await new Promise((resolve) => setTimeout(resolve, 18));
  assert.ok(runs >= 1, 'interval should run before explicit clear');

  scheduler.clearScheduledInterval(handle);
  const clearedAt = runs;
  await new Promise((resolve) => setTimeout(resolve, 18));
  assert.equal(runs, clearedAt, 'cleared scheduler interval should stop running');

  scheduler.scheduleInterval(() => { runs += 1; }, 5);
  scheduler.stop();
  const stoppedAt = runs;
  await new Promise((resolve) => setTimeout(resolve, 18));
  assert.equal(runs, stoppedAt, 'stop should clear scheduler-owned pending intervals');
});

test('scheduler-owned animation frames are cancellable and cleared on stop', () => {
  const originalRaf = globalThis.requestAnimationFrame;
  const originalCancel = globalThis.cancelAnimationFrame;
  const pending = new Map();
  let nextId = 1;
  globalThis.requestAnimationFrame = (callback) => {
    const id = nextId;
    nextId += 1;
    pending.set(id, callback);
    return id;
  };
  globalThis.cancelAnimationFrame = (id) => {
    pending.delete(id);
  };

  try {
    const scheduler = createScheduler();
    let frameTimestamp = null;
    const handle = scheduler.scheduleFrame((timestamp) => {
      frameTimestamp = timestamp;
    });
    assert.equal(pending.has(handle), true);
    const callback = pending.get(handle);
    pending.delete(handle);
    callback(1_000_000_000);
    assert.equal(frameTimestamp, 1_000_000_000);
    assert.equal(
      scheduler.now(),
      1_000_000_000,
      'a Scheduler-owned RAF timestamp remains the lower bound for later elapsed-time reads',
    );
    assert.equal(pending.has(handle), false);

    const cancelled = scheduler.scheduleFrame(() => {
      throw new Error('cancelled scheduler frame should not run');
    });
    scheduler.cancelScheduledFrame(cancelled);
    assert.equal(pending.has(cancelled), false);

    const stopped = scheduler.scheduleFrame(() => {
      throw new Error('stopped scheduler frame should not run');
    });
    assert.equal(pending.has(stopped), true);
    scheduler.stop();
    assert.equal(pending.has(stopped), false);
  } finally {
    globalThis.requestAnimationFrame = originalRaf;
    globalThis.cancelAnimationFrame = originalCancel;
  }
});

test('layout state distinguishes idle auto-stop from manual pause', () => {
  const scheduler = createScheduler();

  assert.equal(scheduler.getLayoutState(), 'running');

  scheduler.setLayoutEnabled(false, 'alpha-min');
  assert.equal(scheduler.layoutEnabled, false);
  assert.equal(scheduler.getLayoutState(), 'idle');

  scheduler.setLayoutEnabled(false, 'user');
  assert.equal(scheduler.getLayoutState(), 'stopped');

  scheduler.setLayoutEnabled(true, 'filter');
  assert.equal(scheduler.layoutEnabled, true);
  assert.equal(scheduler.getLayoutState(), 'running');
});

test('an external display advances layout and interpolation once per frame and restores the desktop on exit', () => {
  const scheduler = createScheduler();
  let draws = 0, steps = 0, pumps = 0;
  scheduler.setLayout({ step() { steps++; return true; }, shouldRun: () => true });
  scheduler.setRenderPump(() => { pumps++; });
  scheduler.setRenderCallback(() => { draws++; });
  const controller = new AbortController();
  const advance = scheduler.useExternalFrames(controller.signal);
  scheduler.tick(1);
  advance(2);
  advance(3);
  assert.deepEqual([steps, pumps, draws], [2, 2, 0]);
  controller.abort();
  advance(4);
  scheduler.tick(5);
  assert.deepEqual([steps, pumps, draws], [3, 3, 1]);
});
