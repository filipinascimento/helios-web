import assert from 'node:assert/strict';
import test from 'node:test';

import { compareLabelTemporalReplays } from '../src/labels/LabelTemporalMetrics.js';
import {
  createLabelInteractionTraceRecorder,
  createRenderOpportunitySchedule,
  replayLabelInteractionTrace,
} from './helpers/labelInteractionTrace.js';

function deadlineRuntime() {
  const pending = [];
  const active = new Set();
  return {
    onInput(event) {
      if (event.type === 'eligible') pending.push({ id: event.id, dueAt: event.dueAt });
      pending.sort((left, right) => left.dueAt - right.dueAt || left.id - right.id);
      return [];
    },
    nextDeadline() {
      return pending[0]?.dueAt ?? Number.POSITIVE_INFINITY;
    },
    onDeadline(now) {
      const due = pending.filter((entry) => Math.abs(entry.dueAt - now) <= 1e-9);
      pending.splice(0, due.length);
      for (const entry of due) active.add(entry.id);
      return due.map((entry) => ({
        id: entry.id,
        action: 'enter',
        reason: 'deadline',
        eligibleAt: entry.dueAt,
        dueAt: entry.dueAt,
        committedAt: now,
      }));
    },
    sample(now) {
      return { now, ids: [...active].sort((left, right) => left - right) };
    },
    finalCanonicalHash() { return 'canonical'; },
    finalDisplayedHash() { return [...active].sort().join(','); },
  };
}

test('bounded trace recorder hashes resident state without retaining graph-scale arrays', () => {
  const recorder = createLabelInteractionTraceRecorder({ seed: 7 }, {
    maxInputEvents: 2,
    maxOutputSamples: 2,
    maxResidentsPerSample: 2,
  });
  recorder.recordInput({ at: 0, type: 'camera', matrix: [1, 0, 0, 1] });
  recorder.recordOutput({
    at: 0,
    canonical: [{ id: 1 }, { id: 2 }, { id: 3 }],
    residents: [{ id: 1, state: 'visible' }, { id: 2, state: 'visible' }, { id: 3 }],
  });
  const trace = recorder.finalize();
  assert.equal(trace.metadata.seed, 7);
  assert.equal(trace.outputs[0].residents.length, 2);
  assert.equal(trace.outputs[0].canonicalKeys.length, 2);
  assert.match(trace.outputs[0].displayedHash, /^[0-9a-f]{8}$/);
  assert.throws(() => recorder.recordInput({ at: -1, type: 'camera' }), /backwards/);
});

test('30, 60, 144, and irregular render schedules preserve exact logical deadlines', () => {
  const recorder = createLabelInteractionTraceRecorder({ fixture: 'deadline' });
  recorder.recordInput({ at: 0, type: 'eligible', id: 1, dueAt: 125 });
  recorder.recordInput({ at: 50, type: 'eligible', id: 2, dueAt: 275 });
  const trace = recorder.finalize();
  const schedules = {
    '30hz': createRenderOpportunitySchedule({ endAt: 400, hz: 30 }),
    '60hz': createRenderOpportunitySchedule({ endAt: 400, hz: 60 }),
    '144hz': createRenderOpportunitySchedule({ endAt: 400, hz: 144 }),
    irregular: createRenderOpportunitySchedule({ endAt: 400, irregular: [0, 17, 91, 240, 399] }),
  };
  const replays = Object.fromEntries(Object.entries(schedules).map(([name, renderOpportunities]) => [
    name,
    replayLabelInteractionTrace(trace, { createRuntime: deadlineRuntime, renderOpportunities }),
  ]));
  for (const replay of Object.values(replays)) {
    assert.deepEqual(replay.actions.map((action) => action.committedAt), [125, 275]);
    assert.equal(replay.finalDisplayedHash, '1,2');
  }
  assert.equal(compareLabelTemporalReplays(replays, { actionToleranceMs: 1e-9 }).equivalent, true);
});
