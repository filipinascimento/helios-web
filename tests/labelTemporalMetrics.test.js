import assert from 'node:assert/strict';
import test from 'node:test';

import {
  compareLabelTemporalReplays,
  evaluateLabelTemporalMetrics,
} from '../src/labels/LabelTemporalMetrics.js';

function resident(id, slot = 'right', utilityBand = 1) {
  return { id, identityEpoch: 0, state: 'visible', opacity: 1, slot, utilityBand };
}

function sample(now, displayed, canonical = [1, 2]) {
  return {
    now,
    displayed,
    canonical: canonical.map((id) => ({ id, identityEpoch: 0 })),
  };
}

test('temporal metrics integrate occupancy, coverage, utility, and active intervals over Scheduler time', () => {
  const metrics = evaluateLabelTemporalMetrics({
    samples: [
      sample(0, [resident(1)]),
      sample(100, [resident(1), resident(2)]),
      sample(200, [resident(2)]),
    ],
    endAt: 300,
  });

  assert.equal(metrics.durationMs, 300);
  assert.equal(metrics.occupancyTime, 200);
  assert.equal(metrics.targetCoverageTime, 200);
  assert.equal(metrics.visibleUtilityTime, 400);
  assert.equal(metrics.meanOccupancy, 2 / 3);
  assert.deepEqual(
    metrics.activationIntervals.map((entry) => ({
      key: entry.key,
      intervals: entry.intervals.map(({ start, end }) => [start, end]),
    })),
    [
      { key: '[0,1]', intervals: [[0, 200]] },
      { key: '[0,2]', intervals: [[100, 300]] },
    ],
  );
  assert.equal(metrics.totalFlickerCycles, 0);
});

test('adding render samples without state changes leaves interval metrics invariant', () => {
  const sparse = evaluateLabelTemporalMetrics({
    samples: [sample(0, [resident(1)]), sample(100, [resident(1), resident(2)])],
    endAt: 200,
  });
  const dense = evaluateLabelTemporalMetrics({
    samples: [
      sample(0, [resident(1)]),
      sample(25, [resident(1)]),
      sample(50, [resident(1)]),
      sample(75, [resident(1)]),
      sample(100, [resident(1), resident(2)]),
      sample(125, [resident(1), resident(2)]),
      sample(150, [resident(1), resident(2)]),
      sample(175, [resident(1), resident(2)]),
    ],
    endAt: 200,
  });
  for (const field of [
    'visibleUtilityTime',
    'occupancyTime',
    'targetCoverageTime',
    'meanOccupancy',
    'meanTargetCoverage',
  ]) assert.equal(dense[field], sparse[field], field);
});

test('synchronization distinguishes equal-deadline cohorts from artificial batches', () => {
  const changes = [
    { id: 1, action: 'enter', committedAt: 100, eligibleAt: 80, dueAt: 80 },
    { id: 2, action: 'replace', committedAt: 100, eligibleAt: 95, dueAt: 95 },
    { id: 3, action: 'enter', committedAt: 180, eligibleAt: 170, dueAt: 170 },
    { id: 4, action: 'enter', committedAt: 180.5, eligibleAt: 170.5, dueAt: 170.5 },
  ];
  const metrics = evaluateLabelTemporalMetrics({ changes, cohortEpsilonMs: 1 });
  assert.equal(metrics.synchronization.cohortCount, 2);
  assert.equal(metrics.synchronization.falseBatchedActions, 2);
  assert.equal(metrics.synchronization.batchedActions, 4);
  assert.equal(metrics.synchronization.falseBatchRatio, 0.5);
  assert.deepEqual(metrics.synchronization.rolling['100ms'], {
    maximumActions: 4,
    maximumEdges: 5,
  });
  assert.equal(metrics.deadlineLateness.p95Ms, 20);
  assert.equal(metrics.deadlineLateness.maxMs, 20);
});

test('synchronization separates policy deadlines from observed placement readiness', () => {
  const changes = [
    {
      id: 1,
      action: 'enter',
      committedAt: 100,
      dueAt: 20,
      proposedAt: 100,
      placementAcceptedAt: 100,
      effectiveReadyAt: 100,
    },
    {
      id: 2,
      action: 'replace',
      committedAt: 100,
      dueAt: 80,
      proposedAt: 100,
      placementAcceptedAt: 100,
      effectiveReadyAt: 100,
    },
  ];
  const metrics = evaluateLabelTemporalMetrics({
    changes,
    wakes: [{ type: 'fired', dueAt: 99, firedAt: 100 }],
    cohortEpsilonMs: 1,
  });
  assert.equal(metrics.synchronization.policyFalseBatchRatio, 1);
  assert.equal(metrics.synchronization.falseBatchRatio, 0);
  assert.equal(metrics.synchronization.cohorts[0].policyDueSpreadMs, 60);
  assert.equal(metrics.synchronization.cohorts[0].effectiveReadySpreadMs, 0);
  assert.equal(metrics.effectiveReadyLateness.maxMs, 0);
  assert.equal(metrics.wakeLateness.maxMs, 1);
});

test('quiet residuals include logical commits and visible state mutation after quiescence', () => {
  const metrics = evaluateLabelTemporalMetrics({
    samples: [
      sample(100, [resident(1)]),
      sample(110, [resident(1)]),
      sample(120, [resident(1, 'left')]),
    ],
    changes: [{ id: 2, action: 'enter', committedAt: 115, dueAt: 115 }],
    quiescentAt: 100,
  });
  assert.deepEqual(metrics.quietResiduals, {
    quiescentAt: 100,
    logicalChanges: 1,
    sampledStateMutations: 1,
    total: 2,
  });
});

test('frame-rate replay comparison uses logical actions and Scheduler timestamps', () => {
  const action = (id, committedAt) => ({ id, action: 'enter', reason: 'vacancy-fill', committedAt });
  const equivalent = compareLabelTemporalReplays({
    '30hz': { changes: [action(1, 100), action(2, 200)], finalCanonicalHash: 'same' },
    '144hz': { changes: [action(1, 100.5), action(2, 199.5)], finalCanonicalHash: 'same' },
  }, { actionToleranceMs: 1 });
  assert.equal(equivalent.equivalent, true);

  const drifted = compareLabelTemporalReplays({
    '30hz': { changes: [action(1, 100)], finalCanonicalHash: 'same' },
    irregular: { changes: [action(1, 103)], finalCanonicalHash: 'same' },
  }, { actionToleranceMs: 1 });
  assert.equal(drifted.equivalent, false);
});
