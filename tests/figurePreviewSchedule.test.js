import test from 'node:test';
import assert from 'node:assert/strict';
import { createFigurePreviewSchedule } from '../src/ui/controls/figurePreviewSchedule.js';

function harness() {
  let now = 0;
  let running = true;
  const timers = new Map();
  const calls = [];
  const scheduler = createFigurePreviewSchedule({
    now: () => now,
    layoutRunning: () => running,
    schedule: (callback, delay) => {
      const id = Symbol();
      timers.set(id, { callback, at: now + delay });
      return id;
    },
    cancel: id => timers.delete(id),
    capture: async () => {
      calls.push(now);
    },
  });
  const advance = async target => {
    while (timers.size) {
      const [id, timer] = [...timers].sort((a, b) => a[1].at - b[1].at)[0];
      if (timer.at > target) break;
      timers.delete(id);
      now = timer.at;
      await timer.callback();
    }
    now = target;
  };
  return { scheduler, calls, advance, stop() { running = false; scheduler.layoutStopped(); } };
}

test('moving layout samples every five seconds and refreshes when stopped', async () => {
  const { scheduler, calls, advance, stop } = harness();
  scheduler.setVisible(true);
  await advance(0);
  scheduler.invalidate();
  await advance(4999);
  assert.deepEqual(calls, [0]);
  await advance(5000);
  await advance(5100);
  stop();
  await advance(5100);
  assert.deepEqual(calls, [0, 5000, 5100]);
  await advance(20000);
  assert.equal(calls.length, 3);
});

test('waits for every pointer and the last wheel event, then resumes layout cadence', async () => {
  const { scheduler, calls, advance } = harness();
  scheduler.setVisible(true);
  await advance(0);
  scheduler.hold(1);
  scheduler.hold(2);
  scheduler.release(1);
  scheduler.invalidate();
  await advance(6000);
  assert.deepEqual(calls, [0]);
  scheduler.release(2);
  await advance(6210);
  scheduler.input();
  await advance(6459);
  assert.deepEqual(calls, [0]);
  await advance(6460);
  scheduler.invalidate();
  await advance(11460);
  assert.deepEqual(calls, [0, 6460, 11460]);
});
