import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LabelStageTimings } from '../src/labels/LabelStageTimings.js';

test('disabled label timings do not read a clock or retain samples', () => {
  let reads = 0;
  const timings = new LabelStageTimings({ clock: () => { reads += 1; return reads; } });
  assert.equal(timings.start(), null);
  assert.equal(timings.finish('transition', null), null);
  assert.equal(reads, 0);
  assert.equal(timings.getDiagnostics().stages.transition.count, 0);
});

test('label timings use only the injected work clock and cap retained samples', () => {
  let now = 0;
  const timings = new LabelStageTimings({
    enabled: true,
    clock: () => now,
    capacity: 3,
  });
  for (const duration of [1, 4, 2, 8]) {
    const startedAt = timings.start();
    now += duration;
    assert.equal(timings.finish('placement', startedAt), duration);
  }
  const diagnostics = timings.getDiagnostics();
  assert.equal(diagnostics.stages.placement.count, 4);
  assert.equal(diagnostics.stages.placement.retainedSamples, 3);
  assert.equal(diagnostics.stages.placement.totalMs, 15);
  assert.equal(diagnostics.stages.placement.maxMs, 8);
  assert.equal(diagnostics.stages.placement.p50Ms, 4);
  assert.equal(diagnostics.stages.placement.p95Ms, 8);
});

test('enabled label timings require a clock and reject unknown stages', () => {
  assert.throws(() => new LabelStageTimings({ enabled: true }), /injected work clock/);
  const timings = new LabelStageTimings({ enabled: true, clock: () => 0 });
  assert.throws(() => timings.finish('unknown', 0), /Unknown label timing stage/);
});
