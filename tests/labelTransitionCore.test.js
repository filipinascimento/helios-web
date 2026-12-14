import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LabelDiagnostics } from '../src/labels/LabelDiagnostics.js';
import {
  LabelPlacementTracker,
  rectanglesConflict,
  stepCriticallyDampedOffset,
} from '../src/labels/LabelPlacementTracker.js';
import {
  getReliableHardInvalidReason,
  LabelTransitionManager,
} from '../src/labels/LabelTransitionManager.js';
import { labelHandleKey, normalizeLabelHandle } from '../src/labels/labelTypes.js';

function label(id, utilityBand, x = 0, identityEpoch = 1) {
  return {
    handle: { id, identityEpoch },
    id,
    identityEpoch,
    utilityBand,
    slot: 'upper-right',
    offset: { x: 4, y: -14 },
    rect: { x, y: 0, width: 10, height: 10 },
  };
}

function target(version, entries) {
  return {
    entries,
    count: entries.length,
    targetVersion: version,
    snapshotToken: `snapshot:${version}`,
  };
}

function resolveAndCommit(manager, tracker, input) {
  const proposal = manager.plan(input);
  const resolution = tracker.resolve({
    proposal,
    target: input.target,
    observations: input.observations,
    config: input.placementConfig,
    now: input.now,
  });
  return { proposal, resolution, result: manager.commit(resolution, input.now) };
}

test('sorted membership deadlines match exhaustive pair eligibility across seeded band fields', () => {
  let seed = 0x19e3779b;
  const random = n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };
  const bands = () => ({ semanticBand: random(4), areaBand: random(16),
    visibilityBand: random(256), densityBand: random(256) });
  for (let iteration = 0; iteration < 400; iteration += 1) {
    const manager = new LabelTransitionManager({ maxVisible: 24, spatiallyDrivenService: true,
      forceMaxStick: false, allowTargetShortfallExits: false, retentionMarginBands: random(5) });
    const now = 3000;
    const residents = new Map(Array.from({ length: 24 }, (_, i) => [`r${i}`, {
      ...bands(), key: `r${i}`, state: 'visible', admittedAt: random(4000),
      disagreementSince: random(4000), currentUtilityBand: random(1000),
    }]));
    const targets = new Map(Array.from({ length: 24 }, (_, i) => [`t${i}`, {
      ...bands(), key: `t${i}`, utilityBand: random(1000),
    }]));
    const evidence = new Map([...targets.keys()].map(key => [key, { targetEnteredAt: random(4000) }]));
    const forced = new Set([...residents.keys()].filter(() => random(24) === 0));
    for (const key of targets.keys()) {
      if (random(4) === 0) manager._recentExitAt.set(key, random(4000));
      if (random(4) === 0) manager._placementRejectedAt.set(key, random(4000));
      if (random(10) === 0) manager._placementRejectionCounts.set(key, 2);
    }
    const cfg = manager.config;
    let expected = Infinity;
    for (const [key, candidate] of targets) {
      if (manager._placementRejectionCounts.get(key) >= 2) continue;
      const candidateDue = Math.max(evidence.get(key).targetEnteredAt + cfg.enterDwellMs,
        manager._recentExitAt.has(key) ? manager._recentExitAt.get(key) + cfg.reentryCooldownMs : -Infinity,
        manager._placementRejectedAt.has(key) ? manager._placementRejectedAt.get(key) + cfg.placementRetryMs : -Infinity);
      for (const [residentKey, resident] of residents) {
        const improvement = (candidate.semanticBand - resident.semanticBand) * 1024
          + candidate.areaBand - resident.areaBand
          + (candidate.visibilityBand - resident.visibilityBand) / 256
          - (candidate.densityBand - resident.densityBand) / 256;
        if (improvement > cfg.retentionMarginBands) expected = Math.min(expected,
          Math.max(now, candidateDue, resident.disagreementSince + cfg.exitDwellMs,
            resident.admittedAt + cfg.minVisibleLifetimeMs));
        if (forced.has(residentKey)) expected = Math.min(expected, Math.max(now, candidateDue));
      }
    }
    const actual = manager._deriveNextUpdateAt(now, residents, targets, evidence, cfg,
      { replacement: { tokens: 0 }, vacancy: { tokens: 0 } }, forced);
    assert.equal(actual, Number.isFinite(expected) ? expected : null, `seeded field ${iteration}`);
  }
});

test('enter dwell converges to a visible quiescent display without static churn', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 2,
    enterDwellMs: 150,
    fadeDurationMs: 180,
  });
  const tracker = new LabelPlacementTracker();
  const currentTarget = target(1, [label('a', 10)]);

  let cycle = resolveAndCommit(manager, tracker, { target: currentTarget, now: 0 });
  assert.equal(cycle.proposal.actions.length, 0);
  assert.equal(cycle.result.quiescent, false);
  assert.equal(manager.size, 0);

  cycle = resolveAndCommit(manager, tracker, { target: currentTarget, now: 149 });
  assert.equal(cycle.proposal.actions.length, 0);

  cycle = resolveAndCommit(manager, tracker, { target: currentTarget, now: 150 });
  assert.deepEqual(cycle.proposal.actions.map((action) => action.type), ['enter']);
  assert.equal(manager.displayedState[0].state, 'entering');

  cycle = resolveAndCommit(manager, tracker, { target: currentTarget, now: 330 });
  assert.equal(cycle.proposal.actions.length, 0);
  assert.equal(manager.displayedState[0].state, 'visible');
  assert.equal(cycle.result.quiescent, true);
  assert.equal(manager.isQuiescent(), true);

  cycle = resolveAndCommit(manager, tracker, { target: currentTarget, now: 2000 });
  assert.equal(cycle.result.changes.length, 0);
  assert.equal(cycle.result.quiescent, true);
});

test('candidate dwell survives brief omissions by elapsed time, independent of target tick count', () => {
  const create = () => ({
    manager: new LabelTransitionManager({
      maxVisible: 1,
      enterDwellMs: 250,
      evidenceGraceMs: 300,
      fadeDurationMs: 1,
      vacancyFillRatePerSecond: 100,
      vacancyBurst: 1,
    }),
    tracker: new LabelPlacementTracker(),
  });
  const sparse = create();
  const dense = create();
  const candidate = target(1, [label('a', 10)]);
  const absent = target(2, []);

  resolveAndCommit(sparse.manager, sparse.tracker, { target: candidate, now: 0 });
  resolveAndCommit(sparse.manager, sparse.tracker, { target: absent, now: 100 });
  let sparseCycle = resolveAndCommit(sparse.manager, sparse.tracker, {
    target: candidate,
    now: 250,
  });

  resolveAndCommit(dense.manager, dense.tracker, { target: candidate, now: 0 });
  for (const now of [25, 50, 75, 100, 125, 150, 175, 200, 225]) {
    resolveAndCommit(dense.manager, dense.tracker, {
      target: now % 50 === 0 ? absent : candidate,
      now,
    });
  }
  const denseCycle = resolveAndCommit(dense.manager, dense.tracker, {
    target: candidate,
    now: 250,
  });

  assert.deepEqual(sparseCycle.proposal.actions.map((action) => action.type), ['enter']);
  assert.deepEqual(denseCycle.proposal.actions.map((action) => action.type), ['enter']);
  assert.equal(sparseCycle.proposal.actions[0].eligibilityDueAt, 250);
  assert.equal(denseCycle.proposal.actions[0].eligibilityDueAt, 250);
});

test('continuous disagreement survives target-version churn and maxStick forces liveness', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 1000,
    retentionMarginBands: 100,
    fadeDurationMs: 1,
    replacementBurst: 1,
  });
  const tracker = new LabelPlacementTracker();
  resolveAndCommit(manager, tracker, { target: target(1, [label('a', 100)]), now: 0 });
  resolveAndCommit(manager, tracker, { target: target(1, [label('a', 100)]), now: 1 });

  let cycle = resolveAndCommit(manager, tracker, {
    target: target(2, [label('b', 1)]),
    now: 10,
  });
  assert.equal(cycle.proposal.actions.length, 0, 'retention margin initially protects incumbent');

  cycle = resolveAndCommit(manager, tracker, {
    target: target(99, [label('b', 1)]),
    now: 1009,
  });
  assert.equal(cycle.proposal.actions.length, 0, 'target version changes do not reset or prematurely finish dwell');

  cycle = resolveAndCommit(manager, tracker, {
    target: target(100, [label('b', 1)]),
    now: 1010,
  });
  assert.equal(cycle.proposal.actions.length, 1);
  assert.equal(cycle.proposal.actions[0].type, 'replace');
  assert.equal(cycle.proposal.actions[0].reason, 'max-stick');
  assert.equal(cycle.result.replacements, 1);
  assert.equal(manager.displayedState.some((state) => state.id === 'b'), true);
});

test('quiet hysteresis holds a valid incumbent without inheriting active-motion max-stick age', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 100,
    forceMaxStick: false,
    retentionMarginBands: 10,
    fadeDurationMs: 1,
    replacementBurst: 1,
    replacementRatePerSecond: 100,
  });
  const tracker = new LabelPlacementTracker();
  const initial = target(1, [label('a', 100, 0)]);
  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 1 });

  const held = resolveAndCommit(manager, tracker, {
    target: target(2, [label('b', 105, 30)]),
    now: 10_000,
  });
  assert.equal(held.result.replacements, 0);
  assert.equal(held.result.targetOnlyCount, 1);
  assert.equal(held.result.displayOnlyCount, 1);
  assert.equal(held.result.hysteresisHeldCount, 1);
  assert.equal(held.result.quiescent, true);
  assert.deepEqual(
    manager.displayedState.filter((state) => state.state !== 'exiting').map((state) => state.id),
    ['a'],
  );

  const materialImprovement = manager.plan({
    target: target(3, [label('b', 120, 30)]),
    now: 10_001,
  });
  assert.equal(materialImprovement.actions.some((action) => action.type === 'replace'), true);
  manager.abort();
});

test('an immaterial pair is stable before exit dwell while a material pair keeps its exact deadline', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    enterDwellMs: 0,
    exitDwellMs: 500,
    minVisibleLifetimeMs: 0,
    forceMaxStick: false,
    retentionMarginBands: 10,
    fadeDurationMs: 1,
    spatiallyDrivenService: true,
  });
  const tracker = new LabelPlacementTracker();
  const initial = target(1, [label('a', 100, 0)]);
  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 1 });

  resolveAndCommit(manager, tracker, {
    target: target(2, [label('b', 105, 30)]),
    now: 10,
  });
  const immaterial = resolveAndCommit(manager, tracker, {
    target: target(3, [label('b', 105, 30)]),
    now: 20,
  });
  assert.equal(immaterial.result.hysteresisHeldCount, 1);
  assert.equal(immaterial.result.stableWithCanonicalMismatch, true);
  assert.equal(immaterial.result.nextUpdateAt, null);

  // Geometry-only evaluations must retain the reason this mismatch is stable,
  // without gaining permission to perform a membership action.
  const geometryOnly = resolveAndCommit(manager, tracker, {
    target: target(3, [label('b', 105, 30)]),
    now: 20.5,
    config: { allowSoftMembershipActions: false },
  });
  assert.equal(geometryOnly.proposal.actions.length, 0);
  assert.equal(geometryOnly.result.hysteresisHeldCount, 1);
  assert.equal(geometryOnly.result.stableWithCanonicalMismatch, true);

  const material = resolveAndCommit(manager, tracker, {
    target: target(4, [label('b', 120, 30)]),
    now: 21,
  });
  assert.equal(material.result.hysteresisHeldCount, 0);
  assert.equal(material.result.stableWithCanonicalMismatch, false);
  assert.equal(material.result.nextUpdateAt, 510);
  assert.equal(material.result.quiescent, false);
});

test('an immature immaterial candidate is classified without granting admission or an idle wake', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1, enterDwellMs: 120, exitDwellMs: 500,
    minVisibleLifetimeMs: 0, forceMaxStick: false, retentionMarginBands: 10,
    fadeDurationMs: 1, spatiallyDrivenService: true,
  });
  const tracker = new LabelPlacementTracker({ animateOffsets: false });
  const initial = target(1, [label('a', 100, 0)]);
  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 120 });
  resolveAndCommit(manager, tracker, { target: initial, now: 121 });
  const held = resolveAndCommit(manager, tracker, {
    target: target(2, [label('b', 105, 30)]), now: 200,
    config: { allowSoftMembershipActions: false },
  });
  assert.equal(held.proposal.actions.length, 0);
  assert.equal(held.result.stableMismatchCount, 1);
  assert.equal(held.result.stableWithCanonicalMismatch, true);
  assert.equal(held.result.nextUpdateAt, null);
  assert.equal(held.result.quiescent, true);
  const material = resolveAndCommit(manager, tracker, {
    target: target(3, [label('b', 120, 30)]), now: 201,
    config: { allowSoftMembershipActions: false },
  });
  assert.equal(material.proposal.actions.length, 0);
  assert.equal(material.result.stableMismatchCount, 0);
  assert.equal(material.result.quiescent, false);
  assert.equal(material.result.nextUpdateAt, 700);
});

test('a current retained-placement conflict overrides material-only hysteresis through Scheduler service', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 10_000,
    maxStickMs: 10_000,
    forceMaxStick: false,
    retentionMarginBands: 100,
    fadeDurationMs: 1,
    replacementBurst: 1,
    replacementRatePerSecond: 4,
  });
  const tracker = new LabelPlacementTracker();
  const initial = target(1, [label('a', 100, 0)]);
  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 1 });

  const incumbentKey = labelHandleKey({ id: 'a', identityEpoch: 1 });
  const cycle = resolveAndCommit(manager, tracker, {
    target: target(2, [label('b', 1, 30)]),
    forcedReplacementKeys: new Set([incumbentKey]),
    now: 2,
  });
  assert.equal(cycle.result.replacements, 1);
  assert.equal(cycle.result.changes[0].reason, 'placement-conflict');
  assert.equal(cycle.result.changes[0].eligibleAt, 2);
});

test('a conflict replacement waits for its challenger and never becomes an exit-fill wave', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    enterDwellMs: 100,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    forceMaxStick: false,
    fadeDurationMs: 100,
    spatiallyDrivenService: true,
  });
  const tracker = new LabelPlacementTracker();
  const initial = target(1, [label('a', 100, 0)]);
  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 100 });
  const incumbentKey = labelHandleKey({ id: 'a', identityEpoch: 1 });
  const next = target(2, [label('b', 1, 30)]);

  const waiting = resolveAndCommit(manager, tracker, {
    target: next,
    forcedReplacementKeys: new Set([incumbentKey]),
    now: 101,
  });
  assert.equal(
    waiting.proposal.actions.length,
    0,
    'the incumbent stays while the challenger dwells',
  );

  const unauthorized = resolveAndCommit(manager, tracker, {
    target: next,
    forcedReplacementKeys: new Set([incumbentKey]),
    config: { allowSoftMembershipActions: false },
    now: 201,
  });
  assert.equal(unauthorized.result.replacements, 0, 'elapsed conflict and challenger dwell never authorize a render-only replacement');
  const cycle = resolveAndCommit(manager, tracker, {
    target: next,
    forcedReplacementKeys: new Set([incumbentKey]),
    now: 201,
  });
  assert.equal(cycle.result.replacements, 1);
  assert.equal(cycle.result.removals, 1);
  assert.equal(cycle.result.additions, 1);
  assert.equal(cycle.result.changes[0].reason, 'placement-conflict');
});

test('a spatially blocked conflict retains its incumbent without a vacancy retry drain', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 2,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    forceMaxStick: false,
    fadeDurationMs: 100,
    placementRetryMs: 10,
    spatiallyDrivenService: true,
  });
  const tracker = new LabelPlacementTracker({ entryClearancePx: 0, retainedClearancePx: 0 });
  const keep = label('keep', 100, 0);
  const old = label('old', 1, 30);
  const incoming = {
    ...label('incoming', 200, 0),
    placementOptions: [{
      slot: 'right',
      offset: { x: 0, y: 0 },
      rect: { x: 0, y: 0, width: 10, height: 10 },
    }],
  };
  const initial = target(1, [keep, old]);
  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 100 });
  const next = target(2, [incoming, keep]);
  const oldKey = labelHandleKey(old.handle);

  let cycle = resolveAndCommit(manager, tracker, {
    target: next,
    forcedReplacementKeys: new Set([oldKey]),
    now: 101,
  });
  assert.equal(cycle.result.changes.length, 0);
  cycle = resolveAndCommit(manager, tracker, {
    target: next,
    forcedReplacementKeys: new Set([oldKey]),
    now: 111,
  });
  assert.equal(cycle.result.changes.length, 0);
  cycle = resolveAndCommit(manager, tracker, {
    target: next,
    forcedReplacementKeys: new Set([oldKey]),
    now: 112,
  });
  assert.deepEqual(cycle.result.changes, []);
  assert.equal(
    manager.displayedState.some((state) => state.id === old.id && state.state !== 'exiting'),
    true,
  );

  const laterChanges = [];
  for (let now = 212; now <= 2_012 && !cycle.result.quiescent; now += 100) {
    cycle = resolveAndCommit(manager, tracker, { target: next, now });
    laterChanges.push(...cycle.result.changes);
  }
  assert.equal(laterChanges.length, 0, 'blocked vacancy is never replayed after placement settles');
  assert.equal(manager.displayedState.some((state) => state.id === incoming.id), false);
  assert.equal(cycle.result.quiescent, true);
});


test('a conflict-forced surplus with no challenger is held without a deadline that repeats at once', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 3,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    forceMaxStick: false,
    fadeDurationMs: 10,
    spatiallyDrivenService: true,
  });
  const tracker = new LabelPlacementTracker();
  const keep = label('keep', 100, 0);
  const first = label('first', 2, 30);
  const second = label('second', 1, 60);
  const initial = target(1, [keep, first, second]);
  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 100 });

  // What a zoom-out leaves: a smaller target that holds every label it wants, and two shown labels outside it
  // that overlap the field. Nothing can take their place, and a conflict is repaired only by a handoff.
  const smaller = target(2, [keep]);
  const forcedReplacementKeys = new Set([labelHandleKey(first.handle), labelHandleKey(second.handle)]);
  const config = {
    allowTargetShortfallExits: false,
    allowSoftMembershipActions: true,
    forceCanonicalAdoption: true,
  };
  for (const now of [1000, 1001, 5000]) {
    const cycle = resolveAndCommit(manager, tracker, { target: smaller, forcedReplacementKeys, config, now });
    assert.deepEqual(cycle.result.changes, [], `nothing is done at ${now}`);
    assert.equal(cycle.result.nextUpdateAt, null, `no wake is asked for at ${now}: it would change nothing`);
    assert.equal(cycle.result.quiescent, true);
    assert.equal(cycle.result.intentionallyHeldSurplusCount, 2);
  }

  // With exits for a smaller target allowed, the surplus that can leave has its deadline and leaves; the
  // conflict-forced one is not counted in its place.
  const mixed = new Set([labelHandleKey(second.handle)]);
  const leaving = resolveAndCommit(manager, tracker, {
    target: smaller,
    forcedReplacementKeys: mixed,
    config: { allowTargetShortfallExits: true },
    now: 6000,
  });
  assert.deepEqual(
    leaving.result.changes.map((change) => [change.reason, change.id]),
    [['target-shortfall', 'first']],
  );
  assert.equal(leaving.result.removals, 1);
});

test('a fresh challenger cannot inherit an incumbent old maxStick disagreement age', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 1000,
    retentionMarginBands: 100,
    fadeDurationMs: 1,
    replacementBurst: 1,
  });
  const tracker = new LabelPlacementTracker();
  resolveAndCommit(manager, tracker, { target: target(1, [label('a', 100)]), now: 0 });
  resolveAndCommit(manager, tracker, { target: target(1, [label('a', 100)]), now: 1 });

  let cycle = resolveAndCommit(manager, tracker, {
    target: target(2, [label('b', 1)]),
    now: 10,
  });
  assert.equal(cycle.result.replacements, 0);

  cycle = resolveAndCommit(manager, tracker, {
    target: target(3, [label('c', 1)]),
    now: 900,
  });
  assert.equal(cycle.result.replacements, 0);

  cycle = resolveAndCommit(manager, tracker, {
    target: target(4, [label('d', 1)]),
    now: 1010,
  });
  assert.equal(
    cycle.result.replacements,
    0,
    'the fresh challenger does not inherit the incumbent continuous exclusion age',
  );
  assert.deepEqual(manager.displayedState.map((state) => state.id), ['a']);

  cycle = resolveAndCommit(manager, tracker, {
    target: target(5, [label('d', 1)]),
    now: 2009,
  });
  assert.equal(cycle.result.replacements, 0, 'the persistent pair remains protected before maxStick');

  cycle = resolveAndCommit(manager, tracker, {
    target: target(6, [label('d', 1)]),
    now: 2010,
  });
  assert.equal(cycle.proposal.actions.length, 1);
  assert.equal(cycle.proposal.actions[0].reason, 'max-stick');
  assert.equal(cycle.proposal.actions[0].pairedDisagreementAgeMs, 1000);
  assert.equal(cycle.result.replacements, 1, 'a continuously canonical pair still reaches finite liveness');
  assert.equal(manager.displayedState.some((state) => state.id === 'd'), true);
});

test('continuous incumbent exclusion never grants a fresh challenger inherited time credit', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    enterDwellMs: 500,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 100,
    reentryCooldownMs: 1000,
    retentionMarginBands: 100,
    fadeDurationMs: 1,
    replacementBurst: 1,
  });
  const tracker = new LabelPlacementTracker();
  resolveAndCommit(manager, tracker, { target: target(1, [label('a', 100)]), now: 0 });
  resolveAndCommit(manager, tracker, { target: target(1, [label('a', 100)]), now: 500 });
  resolveAndCommit(manager, tracker, { target: target(1, [label('a', 100)]), now: 501 });

  let cycle = resolveAndCommit(manager, tracker, {
    target: target(2, [label('b', 1)]),
    now: 510,
  });
  assert.equal(cycle.result.replacements, 0);
  cycle = resolveAndCommit(manager, tracker, {
    target: target(3, [label('c', 1)]),
    now: 609,
  });
  assert.equal(cycle.result.replacements, 0, 'one pair window still protects against transient IDs');

  cycle = resolveAndCommit(manager, tracker, {
    target: target(4, [label('d', 1)]),
    now: 710,
  });
  assert.equal(cycle.result.replacements, 0);
  assert.equal(
    cycle.proposal.actions.length,
    0,
    'rendering a newly changed target cannot turn the incumbent age into admission credit',
  );
  assert.deepEqual(manager.displayedState.map((state) => state.id), ['a']);

  cycle = resolveAndCommit(manager, tracker, {
    target: target(5, [label('d', 1)]),
    now: 1209,
  });
  assert.equal(cycle.result.replacements, 0, 'the challenger remains protected by its own dwell');

  cycle = resolveAndCommit(manager, tracker, {
    target: target(6, [label('d', 1)]),
    now: 1210,
  });
  assert.equal(cycle.result.replacements, 1);
  assert.equal(cycle.proposal.actions[0].reason, 'max-stick');
  assert.equal(cycle.proposal.actions[0].challengerTargetAgeMs, 500);
  assert.equal(cycle.proposal.actions[0].pairedDisagreementAgeMs, 500);
  assert.equal(manager.displayedState.some((state) => state.id === 'd'), true);
});

test('retention margin is measured in quantized feature bands, not packed-score units', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 1000,
    reentryCooldownMs: 0,
    retentionMarginBands: 2,
    fadeDurationMs: 1,
    replacementBurst: 2,
    replacementRatePerSecond: 100,
  });
  const tracker = new LabelPlacementTracker();
  const withBands = (id, areaBand) => ({
    ...label(id, areaBand * 4096),
    semanticBand: 0,
    areaBand,
    visibilityBand: 255,
    densityBand: 0,
  });

  const incumbent = target(1, [withBands('a', 10)]);
  resolveAndCommit(manager, tracker, { target: incumbent, now: 0 });
  resolveAndCommit(manager, tracker, { target: incumbent, now: 1 });
  let cycle = resolveAndCommit(manager, tracker, {
    target: target(2, [withBands('b', 11)]),
    now: 2,
  });
  assert.equal(cycle.result.replacements, 0, 'one area band stays inside a two-band margin');

  cycle = resolveAndCommit(manager, tracker, {
    target: target(3, [withBands('c', 13)]),
    now: 3,
  });
  assert.equal(cycle.result.replacements, 1, 'a three-area-band improvement clears the margin');
});

test('material-only hysteresis never turns elapsed time into an immaterial replacement', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 500,
    forceMaxStick: false,
    reentryCooldownMs: 0,
    retentionMarginBands: 2,
    fadeDurationMs: 1,
    spatiallyDrivenService: true,
  });
  const tracker = new LabelPlacementTracker();

  resolveAndCommit(manager, tracker, { target: target(1, [label('a', 10)]), now: 0 });
  resolveAndCommit(manager, tracker, { target: target(1, [label('a', 10)]), now: 1 });
  let cycle = resolveAndCommit(manager, tracker, {
    target: target(2, [label('b', 11)]),
    now: 2,
  });
  assert.equal(cycle.result.replacements, 0);
  cycle = resolveAndCommit(manager, tracker, {
    target: target(3, [label('b', 11)]),
    now: 10_000,
  });
  assert.equal(
    cycle.result.replacements,
    0,
    'time alone cannot decay the fixed two-band material margin',
  );
  cycle = resolveAndCommit(manager, tracker, {
    target: target(4, [label('c', 13)]),
    now: 10_001,
  });
  assert.equal(cycle.result.replacements, 1, 'a genuinely material improvement still hands off');
});

test('a material view change adopts the complete bounded canonical delta without a queue', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 2,
    enterDwellMs: 0,
    exitDwellMs: 10_000,
    minVisibleLifetimeMs: 10_000,
    forceMaxStick: false,
    reentryCooldownMs: 0,
    retentionMarginBands: 100,
    fadeDurationMs: 1,
    spatiallyDrivenService: true,
  });
  const tracker = new LabelPlacementTracker({ requireCurrentChallengerObservation: true });
  const initial = target(1, [label('a', 100, 0), label('b', 90, 40)]);
  const initialObservations = initial.entries.map((entry) => ({
    handle: entry.handle,
    currentProjection: true,
    anchorX: entry.rect.x,
    anchorY: entry.rect.y,
    widthPx: entry.rect.width,
    heightPx: entry.rect.height,
  }));
  resolveAndCommit(manager, tracker, {
    target: initial,
    observations: initialObservations,
    now: 0,
  });
  resolveAndCommit(manager, tracker, {
    target: initial,
    observations: initialObservations,
    now: 1,
  });

  const changedView = target(2, [label('c', 2, 0), label('d', 1, 40)]);
  const cycle = resolveAndCommit(manager, tracker, {
    target: changedView,
    now: 2,
    config: {
      forceCanonicalAdoption: true,
      enterDwellMs: 0,
    },
    // The exact-current canonical target is geometry authority. Endpoint
    // adoption must not be split into later frames while sparse resident
    // observations are still warming.
    observations: [],
    placementConfig: {
      alignSharedToCanonical: true,
      ignoreExitingBlockers: true,
      forceCanonicalAdoption: true,
    },
  });

  assert.equal(cycle.result.replacements, 2);
  assert.equal(new Set(cycle.result.changes.map((change) => change.committedAt)).size, 1);
  assert.deepEqual(
    cycle.result.changes.map((change) => change.reason),
    ['material-view-change', 'material-view-change'],
  );
  assert.equal(cycle.result.changes.every((change) => change.serviceDueAt === 2), true);
});

test('a material endpoint commits one exact canonical cohort despite ordinary entry clearance', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 6,
    enterDwellMs: 0,
    exitDwellMs: 10_000,
    minVisibleLifetimeMs: 10_000,
    forceMaxStick: false,
    reentryCooldownMs: 0,
    retentionMarginBands: 100,
    fadeDurationMs: 1,
    spatiallyDrivenService: true,
  });
  const tracker = new LabelPlacementTracker({
    entryClearancePx: 6,
    requireCurrentChallengerObservation: true,
  });
  const initial = target(1, [
    label('a', 106, 0),
    label('b', 105, 30),
    label('c', 104, 60),
    label('d', 103, 90),
    label('e', 102, 120),
    label('f', 101, 150),
  ]);
  const observations = initial.entries.map((entry) => ({
    handle: entry.handle,
    currentProjection: true,
    anchorX: entry.rect.x,
    anchorY: entry.rect.y,
    widthPx: entry.rect.width,
    heightPx: entry.rect.height,
  }));
  resolveAndCommit(manager, tracker, { target: initial, observations, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, observations, now: 1 });

  // These canonical rectangles do not overlap, but their two-pixel gaps are
  // intentionally narrower than the ordinary six-pixel entrant clearance.
  // The endpoint selector has already solved this field, so placement must
  // not fragment the four replacements and two true-surplus exits.
  const changedView = target(2, [
    label('g', 4, 0),
    label('h', 3, 22),
    label('i', 2, 44),
    label('j', 1, 66),
  ]);
  const cycle = resolveAndCommit(manager, tracker, {
    target: changedView,
    observations: [],
    now: 2,
    config: {
      forceCanonicalAdoption: true,
      enterDwellMs: 0,
    },
    placementConfig: {
      alignSharedToCanonical: true,
      ignoreExitingBlockers: true,
      forceCanonicalAdoption: true,
    },
  });

  assert.equal(
    cycle.proposal.actions.length,
    6,
    JSON.stringify(cycle.proposal.actions.map((action) => ({
      type: action.type,
      key: action.key ?? action.challenger?.key,
      incumbentKey: action.incumbentKey,
      reason: action.reason,
    }))),
  );
  assert.equal(cycle.resolution.metrics.canonicalCohortResolved, true);
  assert.equal(cycle.result.replacements, 4);
  assert.equal(cycle.result.additions, 4);
  assert.equal(cycle.result.removals, 6);
  assert.equal(cycle.result.targetOnlyCount, 0);
  assert.equal(cycle.result.displayOnlyCount, 0);
  assert.equal(new Set(cycle.result.changes.map((change) => change.committedAt)).size, 1);
  assert.equal(
    cycle.result.changes.every((change) => change.reason === 'material-view-change'),
    true,
  );
});

test('a material endpoint waits for the youngest challenger Scheduler deadline', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 4,
    enterDwellMs: 120,
    exitDwellMs: 10_000,
    minVisibleLifetimeMs: 10_000,
    forceMaxStick: false,
    reentryCooldownMs: 0,
    retentionMarginBands: 100,
    fadeDurationMs: 1,
    spatiallyDrivenService: true,
  });
  const tracker = new LabelPlacementTracker();
  const initial = target(1, [
    label('a', 104, 0),
    label('b', 103, 30),
    label('c', 102, 60),
    label('d', 101, 90),
  ]);
  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 120 });
  resolveAndCommit(manager, tracker, { target: initial, now: 121 });

  const olderPartial = target(2, [
    label('e', 4, 0),
    label('f', 3, 30),
    label('g', 2, 60),
  ]);
  resolveAndCommit(manager, tracker, { target: olderPartial, now: 130 });
  const final = target(3, [
    label('e', 4, 0),
    label('f', 3, 30),
    label('g', 2, 60),
    label('h', 1, 90),
  ]);
  resolveAndCommit(manager, tracker, { target: final, now: 170 });

  let cycle = resolveAndCommit(manager, tracker, {
    target: final,
    now: 250,
    config: { forceCanonicalAdoption: true, enterDwellMs: 120 },
    placementConfig: { forceCanonicalAdoption: true },
  });
  assert.equal(cycle.result.changes.length, 0);
  assert.equal(cycle.result.nextUpdateAt, 290);

  cycle = resolveAndCommit(manager, tracker, {
    target: final,
    now: 290,
    config: { forceCanonicalAdoption: true, enterDwellMs: 120 },
    placementConfig: { forceCanonicalAdoption: true },
  });
  assert.equal(cycle.result.replacements, 4);
  assert.equal(cycle.result.targetOnlyCount, 0);
  assert.equal(cycle.result.displayOnlyCount, 0);
  assert.equal(new Set(cycle.result.changes.map((change) => change.committedAt)).size, 1);
});

test('Scheduler-time vacancy tokens enforce a rate per second independent of tick frequency', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 3,
    enterDwellMs: 0,
    fadeDurationMs: 1,
    vacancyFillRatePerSecond: 1,
    vacancyBurst: 1,
  });
  const tracker = new LabelPlacementTracker();
  const all = target(1, [label('a', 3, 0), label('b', 2, 30), label('c', 1, 60)]);

  let cycle = resolveAndCommit(manager, tracker, { target: all, now: 0 });
  assert.equal(cycle.result.additions, 1);
  assert.deepEqual(
    cycle.result.changes.map(({ eligibleAt, serviceDueAt, dueAt, committedAt }) => ({
      eligibleAt,
      serviceDueAt,
      dueAt,
      committedAt,
    })),
    [{ eligibleAt: 0, serviceDueAt: 0, dueAt: 0, committedAt: 0 }],
  );
  cycle = resolveAndCommit(manager, tracker, { target: all, now: 0 });
  assert.equal(cycle.result.additions, 0);
  cycle = resolveAndCommit(manager, tracker, { target: all, now: 999 });
  assert.equal(cycle.result.additions, 0);
  cycle = resolveAndCommit(manager, tracker, { target: all, now: 1000 });
  assert.equal(cycle.result.additions, 1);
  assert.equal(cycle.result.changes[0].eligibleAt, 0);
  assert.equal(cycle.result.changes[0].serviceDueAt, 1000);
  assert.equal(cycle.result.changes[0].dueAt, 1000);
  assert.equal(cycle.result.changes[0].deadlineLatenessMs, 0);
  assert.equal(manager.size, 2);
});

test('continuous-service mode discards idle burst stockpiles and refills only from elapsed Scheduler time', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 4,
    enterDwellMs: 0,
    vacancyFillRatePerSecond: 10,
    vacancyBurst: 6,
    initialVacancyTokens: 6,
    rebaseTokensOnBacklog: true,
    fadeDurationMs: 1,
  });
  const tracker = new LabelPlacementTracker();
  const all = target(1, [
    label('a', 4, 0),
    label('b', 3, 30),
    label('c', 2, 60),
    label('d', 1, 90),
  ]);

  let cycle = resolveAndCommit(manager, tracker, { target: all, now: 0 });
  assert.equal(cycle.result.additions, 1, 'a newly active backlog cannot spend stored idle burst');
  cycle = resolveAndCommit(manager, tracker, { target: all, now: 99 });
  assert.equal(cycle.result.additions, 0);
  cycle = resolveAndCommit(manager, tracker, { target: all, now: 100 });
  assert.equal(cycle.result.additions, 1);
  cycle = resolveAndCommit(manager, tracker, { target: all, now: 300 });
  assert.equal(cycle.result.additions, 2, 'a late evaluation catches up by elapsed time, not by tick count');
  assert.deepEqual(
    cycle.result.changes.map(({ serviceDueAt, dueAt, committedAt, deadlineLatenessMs }) => ({
      serviceDueAt,
      dueAt,
      committedAt,
      deadlineLatenessMs,
    })),
    [
      { serviceDueAt: 200, dueAt: 200, committedAt: 300, deadlineLatenessMs: 100 },
      { serviceDueAt: 300, dueAt: 300, committedAt: 300, deadlineLatenessMs: 0 },
    ],
  );
  assert.equal(manager.displayedState.filter((state) => state.state !== 'exiting').length, 4);
});

test('replacement throughput depends on elapsed Scheduler time, not evaluation frequency', () => {
  const run = (evaluationTimes) => {
    const manager = new LabelTransitionManager({
      maxVisible: 6,
      enterDwellMs: 0,
      exitDwellMs: 0,
      minVisibleLifetimeMs: 0,
      maxStickMs: 0,
      reentryCooldownMs: 0,
      fadeDurationMs: 1,
      replacementRatePerSecond: 2,
      replacementBurst: 6,
      initialReplacementTokens: 0,
      vacancyFillRatePerSecond: 1000,
      vacancyBurst: 6,
    });
    const tracker = new LabelPlacementTracker();
    const initial = target(1, Array.from({ length: 6 }, (_, index) => (
      label(`old-${index}`, 20 - index, index * 30)
    )));
    const next = target(2, Array.from({ length: 6 }, (_, index) => (
      label(`new-${index}`, 40 - index, index * 30)
    )));
    resolveAndCommit(manager, tracker, { target: initial, now: 0 });
    resolveAndCommit(manager, tracker, { target: initial, now: 1 });
    resolveAndCommit(manager, tracker, { target: next, now: 1 });

    const replacementsByEvaluation = [];
    for (const now of evaluationTimes) {
      const cycle = resolveAndCommit(manager, tracker, { target: next, now });
      replacementsByEvaluation.push(cycle.result.replacements);
    }
    return {
      replacementsByEvaluation,
      activeNewCount: manager.displayedState.filter((state) => (
        state.state !== 'exiting' && String(state.id).startsWith('new-')
      )).length,
    };
  };

  const oneLateEvaluation = run([1001]);
  const frequentEvaluations = run([101, 201, 301, 401, 501, 601, 701, 801, 901, 1001]);

  assert.deepEqual(oneLateEvaluation.replacementsByEvaluation, [2]);
  assert.equal(oneLateEvaluation.activeNewCount, 2);
  assert.equal(frequentEvaluations.activeNewCount, 2);
  assert.equal(
    frequentEvaluations.replacementsByEvaluation.reduce((sum, count) => sum + count, 0),
    2,
  );
});

test('absolute replacement service uses Scheduler deadlines and preserves fractional rate progress', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 4,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    reentryCooldownMs: 0,
    fadeDurationMs: 1,
    replacementRatePerSecond: 2,
    replacementBurst: 6,
    initialReplacementTokens: 6,
    vacancyFillRatePerSecond: 1000,
    vacancyBurst: 4,
    continuousReplacementService: true,
  });
  const tracker = new LabelPlacementTracker();
  const incumbentTarget = target(1, [
    label('a', 4, 0),
    label('b', 3, 30),
    label('c', 2, 60),
    label('d', 1, 90),
  ]);
  resolveAndCommit(manager, tracker, { target: incumbentTarget, now: 0 });
  resolveAndCommit(manager, tracker, { target: incumbentTarget, now: 1 });
  const challengerTarget = target(2, [
    label('w', 40, 0),
    label('x', 30, 30),
    label('y', 20, 60),
    label('z', 10, 90),
  ]);

  let cycle = resolveAndCommit(manager, tracker, { target: challengerTarget, now: 2 });
  assert.equal(cycle.result.replacements, 1, 'service starts with one immediate Scheduler credit');
  assert.equal(cycle.result.changes[0].serviceDueAt, 2);
  assert.equal(manager.tokenState.replacementNextServiceAt, 502);

  cycle = resolveAndCommit(manager, tracker, {
    target: challengerTarget,
    now: 252,
    config: { replacementRatePerSecond: 4 },
  });
  assert.equal(cycle.result.replacements, 0);
  assert.equal(manager.tokenState.replacementNextServiceAt, 377);

  cycle = resolveAndCommit(manager, tracker, {
    target: challengerTarget,
    now: 377,
    config: { replacementRatePerSecond: 4 },
  });
  assert.equal(cycle.result.replacements, 1);
  assert.equal(cycle.result.changes[0].serviceDueAt, 377);

  cycle = resolveAndCommit(manager, tracker, {
    target: challengerTarget,
    now: 877,
    config: { replacementRatePerSecond: 4 },
  });
  assert.equal(cycle.result.replacements, 2, 'late evaluation catches up elapsed service slots');
  assert.deepEqual(
    cycle.result.changes.map((change) => change.serviceDueAt),
    [627, 877],
  );
});

test('a later placement alternative consumes a matured token, not its future proposal ordinal', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 2,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    reentryCooldownMs: 0,
    fadeDurationMs: 1,
    replacementRatePerSecond: 4,
    replacementBurst: 2,
    initialReplacementTokens: 2,
    vacancyFillRatePerSecond: 1000,
    vacancyBurst: 2,
    continuousReplacementService: true,
  });
  const tracker = new LabelPlacementTracker();
  const initial = target(1, [label('a', 2, 0), label('b', 1, 30)]);
  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 1 });

  const proposal = manager.plan({
    target: target(2, [label('x', 20, 0), label('y', 10, 30)]),
    now: 2,
  });
  const replacements = proposal.actions.filter((action) => action.type === 'replace');
  assert.equal(proposal.replacementTokenAllowance, 1);
  assert.equal(replacements.length, 2);
  assert.equal(replacements[0].serviceDueAt, 2);
  assert.equal(replacements[1].serviceDueAt, 252);

  const accepted = replacements[1];
  const result = manager.commit({
    transactionId: proposal.transactionId,
    acceptedActionIds: [accepted.actionId],
    rejectedActions: [{ actionId: replacements[0].actionId, reason: 'test-rejection' }],
    replacementIncumbentKeys: new Map([[accepted.actionId, accepted.incumbentKey]]),
  }, 2);
  assert.equal(result.replacements, 1);
  assert.equal(result.changes[0].serviceDueAt, 2);
  assert.equal(result.changes[0].dueAt, 2);
  assert.equal(result.changes[0].effectiveReadyAt, 2);
  assert.equal(result.changes[0].committedAt, 2);
});

test('non-stockpiling replacement service never turns delayed delivery into a catch-up wave', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 4,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    reentryCooldownMs: 0,
    fadeDurationMs: 1,
    replacementRatePerSecond: 4,
    replacementBurst: 4,
    initialReplacementTokens: 4,
    vacancyFillRatePerSecond: 1000,
    vacancyBurst: 4,
    continuousReplacementService: true,
    replacementServiceCatchUp: false,
  });
  const tracker = new LabelPlacementTracker();
  const initial = target(1, [
    label('a', 4, 0),
    label('b', 3, 30),
    label('c', 2, 60),
    label('d', 1, 90),
  ]);
  const next = target(2, [
    label('w', 40, 0),
    label('x', 30, 30),
    label('y', 20, 60),
    label('z', 10, 90),
  ]);
  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 1 });
  let cycle = resolveAndCommit(manager, tracker, { target: next, now: 2 });
  assert.equal(cycle.result.replacements, 1);
  assert.equal(manager.tokenState.replacementNextServiceAt, 252);

  cycle = resolveAndCommit(manager, tracker, { target: next, now: 1002 });
  assert.equal(cycle.result.replacements, 1, 'elapsed delay cannot accumulate a visible burst');
  assert.equal(cycle.result.changes[0].serviceDueAt, 252);
  assert.equal(manager.tokenState.replacementNextServiceAt, 1252);
});

test('only reliable hard-invalid facts bypass hysteresis and tokens', () => {
  assert.equal(getReliableHardInvalidReason({ occluded: true }), null);
  assert.equal(getReliableHardInvalidReason({ belowSizeThreshold: true }), null);
  assert.equal(getReliableHardInvalidReason({ hardInvalid: true, hardInvalidReason: 'occluded' }), null);
  assert.equal(getReliableHardInvalidReason({ active: false }), 'inactive');

  const manager = new LabelTransitionManager({
    maxVisible: 1,
    enterDwellMs: 0,
    fadeDurationMs: 100,
    replacementRatePerSecond: 0,
    replacementBurst: 1,
  });
  const tracker = new LabelPlacementTracker();
  const a = target(1, [label('a', 10)]);
  resolveAndCommit(manager, tracker, { target: a, now: 0 });
  resolveAndCommit(manager, tracker, { target: a, now: 100 });
  const beforeTokens = manager.tokenState.replacement;

  let cycle = resolveAndCommit(manager, tracker, {
    target: a,
    observations: [{ id: 'a', identityEpoch: 1, occluded: true, hardInvalid: true, hardInvalidReason: 'occluded' }],
    now: 101,
  });
  assert.equal(cycle.result.removals, 0);

  cycle = resolveAndCommit(manager, tracker, {
    target: a,
    observations: [{ id: 'a', identityEpoch: 1, active: false }],
    now: 102,
  });
  assert.equal(cycle.result.hardInvalid, 1);
  assert.equal(manager.displayedState[0].state, 'exiting');
  assert.equal(manager.tokenState.replacement, beforeTokens, 'hard invalid exit spends no churn token');
});

test('paired replacement is one token and its crossfade has bounded combined opacity', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    reentryCooldownMs: 0,
    fadeDurationMs: 180,
    replacementBurst: 1,
    replacementRatePerSecond: 0,
  });
  const tracker = new LabelPlacementTracker();
  resolveAndCommit(manager, tracker, { target: target(1, [label('a', 10)]), now: 0 });
  resolveAndCommit(manager, tracker, { target: target(1, [label('a', 10)]), now: 180 });

  const before = manager.tokenState.replacement;
  const replaced = resolveAndCommit(manager, tracker, {
    target: target(2, [label('b', 1)]),
    now: 181,
  });
  assert.equal(replaced.result.replacements, 1);
  assert.equal(before - manager.tokenState.replacement, 1);
  assert.equal(manager.size, 2, 'paired handoff temporarily owns incumbent and challenger residents');

  resolveAndCommit(manager, tracker, { target: target(2, [label('b', 1)]), now: 271 });
  const handoff = manager.displayedState.filter((state) => state.handoffId);
  assert.equal(handoff.length, 2);
  assert.ok(Math.abs(handoff.reduce((sum, state) => sum + state.opacity, 0) - 1) < 1e-9);
});

test('canonical supersession preserves shared residents and adopts canonical placement destinations', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 2,
    maxResidents: 4,
    enterDwellMs: 0,
    fadeDurationMs: 100,
    vacancyBurst: 2,
  });
  const tracker = new LabelPlacementTracker();
  const shared = label('shared', 20, 10);
  const outgoing = label('outgoing', 10, 60);
  const initial = target(1, [shared, outgoing]);

  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 100 });
  const before = manager.displayedState.find((state) => state.id === 'shared');
  const canonicalShared = {
    ...label('shared', 30, 90),
    slot: 'left',
    offset: { x: -14, y: 3 },
    rect: { x: 90, y: 5, width: 14, height: 11 },
  };
  const incoming = {
    ...label('incoming', 25, 130),
    slot: 'lower-left',
    offset: { x: -12, y: 8 },
    rect: { x: 130, y: 7, width: 16, height: 12 },
  };

  const superseded = manager.supersedeToCanonical({
    target: target(2, [incoming, canonicalShared]),
    observations: [
      { id: 'shared', identityEpoch: 1, active: true, projectionFinite: true },
      { id: 'outgoing', identityEpoch: 1, active: true, projectionFinite: true },
    ],
    now: 101,
  });

  const after = manager.displayedState.find((state) => state.id === 'shared');
  assert.equal(after.admittedAt, before.admittedAt, 'shared identity retains its admission lifetime');
  assert.equal(after.state, 'visible');
  assert.equal(after.opacity, 1, 'canonical adoption has no trailing opacity animation');
  assert.deepEqual(after.offset, canonicalShared.offset, 'shared identity snaps to exact canonical geometry');
  assert.equal(after.slot, canonicalShared.slot);
  assert.deepEqual(after.targetOffset, canonicalShared.offset);
  assert.deepEqual(after.rectangle, canonicalShared.rect);

  const entrant = manager.displayedState.find((state) => state.id === 'incoming');
  assert.equal(entrant.state, 'visible');
  assert.equal(entrant.opacity, 1);
  assert.deepEqual(entrant.offset, incoming.offset);
  assert.deepEqual(entrant.targetOffset, incoming.offset);
  assert.deepEqual(entrant.rectangle, incoming.rect);
  assert.equal(manager.displayedState.some((state) => state.id === 'outgoing'), false);
  assert.equal(superseded.replacements, 1);
  assert.equal(superseded.additions, 1);
  assert.equal(superseded.removals, 1);
  assert.deepEqual(
    superseded.changes.map(({ action, reason }) => ({ action, reason })),
    [{ action: 'replace', reason: 'canonical-supersession' }],
  );
  assert.equal(superseded.quiescent, true);
  assert.equal(superseded.needsAnotherTick, false);
  assert.equal(superseded.supersession.animated, false);
});

test('canonical supersession collapses all transition history into one final bounded epoch', () => {
  const budget = 4;
  const manager = new LabelTransitionManager({
    maxVisible: budget,
    maxEntering: budget,
    maxExiting: budget,
    maxResidents: budget * 2,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    reentryCooldownMs: 0,
    fadeDurationMs: 100,
    replacementBurst: budget,
    replacementRatePerSecond: 100,
    vacancyBurst: budget,
    maxReplacementBlockersPerAction: budget,
  });
  const tracker = new LabelPlacementTracker();
  const initial = target(1, ['shared', 'old-a', 'old-b', 'old-c'].map((id, index) => (
    label(id, 40 - index, index * 30)
  )));
  const intermediate = target(2, [
    label('shared', 40, 0),
    label('middle-a', 30, 30),
    label('middle-b', 29, 60),
    label('middle-c', 28, 90),
  ]);

  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 100 });
  const firstHandoff = resolveAndCommit(manager, tracker, { target: intermediate, now: 101 });
  assert.equal(firstHandoff.result.replacements, 3);
  assert.deepEqual(
    manager.displayedState.filter((state) => state.state === 'exiting').map((state) => state.id).sort(),
    ['old-a', 'old-b', 'old-c'],
  );

  const canonical = target(3, [
    label('shared', 40, 0),
    label('final-a', 30, 30),
    label('final-b', 29, 60),
    label('final-c', 28, 90),
  ]);
  const superseded = manager.supersedeToCanonical({ target: canonical, now: 102 });
  const states = manager.displayedState;

  assert.equal(
    states.some((state) => state.id.startsWith('old-')),
    false,
    'already-exiting history is discarded instead of replayed',
  );
  assert.deepEqual(
    states.filter((state) => state.state === 'exiting').map((state) => state.id).sort(),
    [],
  );
  assert.deepEqual(
    states.filter((state) => state.state === 'entering').map((state) => state.id).sort(),
    [],
  );
  assert.ok(states.every((state) => state.state === 'visible' && state.opacity === 1));
  assert.equal(states.length, budget);
  assert.equal(superseded.replacements, 3);
  assert.equal(superseded.targetOnlyCount, 0);
  assert.equal(superseded.displayOnlyCount, 0);
  assert.equal(superseded.quiescent, true);
  assert.equal(superseded.needsAnotherTick, false);
  assert.equal(superseded.supersession.collapsedExitingCount, 3);
  assert.equal(superseded.supersession.residentCount, budget);
  assert.equal(superseded.supersession.animated, false);
  assert.equal(manager.isQuiescent(), true);
  assert.deepEqual(
    manager.displayedState.map((state) => state.id).sort(),
    ['final-a', 'final-b', 'final-c', 'shared'],
  );
});

test('canonical supersession diagnostics deterministically pair replacements before residual enters or exits', () => {
  const run = (initialIds, targetIds, reverseInitial = false) => {
    const manager = new LabelTransitionManager({
      maxVisible: 4,
      maxResidents: 8,
      enterDwellMs: 0,
      fadeDurationMs: 10,
      vacancyBurst: 4,
    });
    const tracker = new LabelPlacementTracker();
    const initialEntries = initialIds.map((id, index) => label(id, 20 - index, index * 30));
    const canonicalEntries = targetIds.map((id, index) => label(id, 40 - index, 120 + index * 30));
    const orderedInitial = reverseInitial ? [...initialEntries].reverse() : initialEntries;
    const orderedCanonical = canonicalEntries;
    const initial = target(1, orderedInitial);
    resolveAndCommit(manager, tracker, { target: initial, now: 0 });
    resolveAndCommit(manager, tracker, { target: initial, now: 10 });
    return manager.supersedeToCanonical({ target: target(2, orderedCanonical), now: 11 }).changes
      .map((change) => ({
        action: change.action,
        id: change.id,
        incumbentId: change.incumbentId ?? null,
        reason: change.reason,
      }));
  };

  const withResidualExit = run(['c', 'a', 'b'], ['x', 'y']);
  assert.deepEqual(withResidualExit, run(['c', 'a', 'b'], ['x', 'y'], true));
  assert.deepEqual(withResidualExit, [
    { action: 'replace', id: 'x', incumbentId: 'a', reason: 'canonical-supersession' },
    { action: 'replace', id: 'y', incumbentId: 'b', reason: 'canonical-supersession' },
    { action: 'exit', id: 'c', incumbentId: null, reason: 'canonical-supersession' },
  ]);

  const withResidualEnters = run(['a'], ['x', 'y', 'z']);
  assert.deepEqual(withResidualEnters, run(['a'], ['x', 'y', 'z'], true));
  assert.deepEqual(withResidualEnters, [
    { action: 'replace', id: 'x', incumbentId: 'a', reason: 'canonical-supersession' },
    { action: 'enter', id: 'y', incumbentId: null, reason: 'canonical-supersession' },
    { action: 'enter', id: 'z', incumbentId: null, reason: 'canonical-supersession' },
  ]);
});

test('target reversal cannot resurrect a fading incumbent above maxVisible', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    maxEntering: 1,
    maxExiting: 1,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    reentryCooldownMs: 0,
    fadeDurationMs: 180,
    replacementBurst: 1,
    replacementRatePerSecond: 100,
  });
  const tracker = new LabelPlacementTracker();
  const a = target(1, [label('a', 10)]);
  const b = target(2, [label('b', 9)]);
  resolveAndCommit(manager, tracker, { target: a, now: 0 });
  resolveAndCommit(manager, tracker, { target: a, now: 180 });

  const replacement = resolveAndCommit(manager, tracker, { target: b, now: 181 });
  assert.equal(replacement.result.replacements, 1);
  assert.equal(
    manager.displayedState.filter((state) => state.state !== 'exiting').length,
    1,
  );

  const reversed = resolveAndCommit(manager, tracker, { target: a, now: 182 });
  assert.equal(reversed.result.additions, 0);
  assert.equal(
    manager.displayedState.filter((state) => state.state !== 'exiting').length,
    1,
    'the returning incumbent remains exiting until an active slot is available',
  );
  assert.equal(
    manager.displayedState.find((state) => state.id === 'a')?.state,
    'exiting',
  );

  const readmitted = resolveAndCommit(manager, tracker, { target: a, now: 361 });
  assert.equal(readmitted.result.replacements, 1);
  assert.equal(
    manager.displayedState.filter((state) => state.state !== 'exiting').length,
    1,
  );
  assert.equal(manager.displayedState.some((state) => state.id === 'a' && state.state !== 'exiting'), true);
});

test('ordinary exits cannot re-enter inside the bounded hysteresis window', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    maxEntering: 1,
    maxExiting: 1,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    reentryCooldownMs: 500,
    fadeDurationMs: 10,
    replacementBurst: 2,
    replacementRatePerSecond: 100,
  });
  const tracker = new LabelPlacementTracker();
  const a = target(1, [label('a', 10)]);
  const b = target(2, [label('b', 9)]);

  resolveAndCommit(manager, tracker, { target: a, now: 0 });
  resolveAndCommit(manager, tracker, { target: a, now: 10 });
  const replaced = resolveAndCommit(manager, tracker, { target: b, now: 11 });
  assert.equal(replaced.result.replacements, 1);
  assert.equal(manager.getDiagnostics().recentExitCount, 1);

  let reversed = resolveAndCommit(manager, tracker, { target: a, now: 21 });
  assert.equal(reversed.result.additions, 0);
  assert.equal(
    manager.displayedState.some((state) => state.id === 'a' && state.state !== 'exiting'),
    false,
  );

  reversed = resolveAndCommit(manager, tracker, { target: a, now: 510 });
  assert.equal(reversed.result.additions, 0, 'the cooldown remains closed through its final millisecond');
  reversed = resolveAndCommit(manager, tracker, { target: a, now: 511 });
  assert.equal(reversed.result.replacements, 1);
  assert.equal(
    manager.displayedState.some((state) => state.id === 'a' && state.state !== 'exiting'),
    true,
  );
  assert.ok(manager.getDiagnostics().recentExitCount <= manager.getDiagnostics().caps.recentExits);
});

test('a proven material-view endpoint can restore its canonical field inside ordinary re-entry cooldown', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    maxEntering: 1,
    maxExiting: 1,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    reentryCooldownMs: 500,
    fadeDurationMs: 10,
    replacementBurst: 2,
    replacementRatePerSecond: 100,
  });
  const tracker = new LabelPlacementTracker();
  const a = target(1, [label('a', 10)]);
  const b = target(2, [label('b', 9)]);

  resolveAndCommit(manager, tracker, { target: a, now: 0 });
  resolveAndCommit(manager, tracker, { target: a, now: 10 });
  resolveAndCommit(manager, tracker, { target: b, now: 11 });

  const endpoint = resolveAndCommit(manager, tracker, {
    target: a,
    now: 21,
    config: {
      forceCanonicalAdoption: true,
      enterDwellMs: 0,
    },
  });
  assert.equal(endpoint.result.replacements, 1);
  assert.equal(endpoint.result.changes[0].reason, 'material-view-change');
  assert.equal(
    manager.displayedState.some((state) => state.id === 'a' && state.state !== 'exiting'),
    true,
  );
});

test('canonical supersession waits for ordinary re-entry cooldowns', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    maxEntering: 1,
    maxExiting: 1,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    reentryCooldownMs: 500,
    fadeDurationMs: 10,
    replacementBurst: 2,
    replacementRatePerSecond: 100,
  });
  const tracker = new LabelPlacementTracker();
  const a = target(1, [label('a', 10)]);
  const b = target(2, [label('b', 9)]);

  resolveAndCommit(manager, tracker, { target: a, now: 0 });
  resolveAndCommit(manager, tracker, { target: a, now: 10 });
  resolveAndCommit(manager, tracker, { target: b, now: 11 });

  assert.equal(
    manager.canonicalReentryCooldownDeadline({ target: a, now: 21 }),
    511,
  );
  assert.throws(
    () => manager.supersedeToCanonical({ target: a, now: 21 }),
    /cannot bypass an ordinary re-entry cooldown/,
  );

  assert.equal(manager.canonicalReentryCooldownDeadline({ target: a, now: 511 }), null);
  const admitted = manager.supersedeToCanonical({ target: a, now: 511 });
  assert.equal(admitted.additions, 1);
  assert.equal(
    manager.displayedState.some((state) => state.id === 'a' && state.state !== 'exiting'),
    true,
  );
});

test('a soft canonical shortfall retains surplus labels until maxStick', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 500,
    reentryCooldownMs: 0,
    fadeDurationMs: 10,
    replacementBurst: 1,
    replacementRatePerSecond: 100,
  });
  const tracker = new LabelPlacementTracker();
  const a = target(1, [label('a', 10)]);
  const empty = target(2, []);

  resolveAndCommit(manager, tracker, { target: a, now: 0 });
  resolveAndCommit(manager, tracker, { target: a, now: 10 });
  let cycle = resolveAndCommit(manager, tracker, { target: empty, now: 100 });
  assert.equal(cycle.result.removals, 0);
  cycle = resolveAndCommit(manager, tracker, { target: empty, now: 599 });
  assert.equal(cycle.result.removals, 0);
  cycle = resolveAndCommit(manager, tracker, { target: empty, now: 600 });
  assert.equal(cycle.result.removals, 1);
  assert.equal(cycle.result.changes[0].reason, 'max-stick');
});

test('material-only canonical shortfall retires only true surplus after elapsed exit dwell', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 2,
    enterDwellMs: 0,
    exitDwellMs: 200,
    minVisibleLifetimeMs: 0,
    maxStickMs: 500,
    forceMaxStick: false,
    reentryCooldownMs: 0,
    fadeDurationMs: 10,
    spatiallyDrivenService: true,
  });
  const tracker = new LabelPlacementTracker();
  const both = target(1, [label('a', 10, 0), label('b', 9, 30)]);
  const one = target(2, [label('a', 10, 0)]);

  resolveAndCommit(manager, tracker, { target: both, now: 0 });
  resolveAndCommit(manager, tracker, { target: both, now: 10 });
  let cycle = resolveAndCommit(manager, tracker, { target: one, now: 20 });
  assert.equal(cycle.result.removals, 0);
  assert.equal(cycle.result.nextUpdateAt, 220);
  cycle = resolveAndCommit(manager, tracker, { target: one, now: 219 });
  assert.equal(cycle.result.removals, 0);
  cycle = resolveAndCommit(manager, tracker, { target: one, now: 220 });
  assert.equal(cycle.result.removals, 1);
  assert.equal(cycle.result.changes[0].reason, 'target-shortfall');
});

test('material-only surplus keeps its Scheduler deadline while unrelated challengers are held', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 3,
    enterDwellMs: 0,
    exitDwellMs: 200,
    minVisibleLifetimeMs: 0,
    maxStickMs: 500,
    forceMaxStick: false,
    retentionMarginBands: 4,
    reentryCooldownMs: 0,
    fadeDurationMs: 10,
    spatiallyDrivenService: true,
  });
  const tracker = new LabelPlacementTracker();
  const initial = target(1, [
    label('a', 10, 0),
    label('b', 9, 30),
    label('c', 8, 60),
  ]);
  const smallerWithHeldChallenger = target(2, [
    label('a', 10, 0),
    label('d', 1, 90),
  ]);

  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 10 });
  let cycle = resolveAndCommit(manager, tracker, {
    target: smallerWithHeldChallenger,
    now: 20,
  });
  assert.equal(cycle.result.replacements, 0);
  assert.equal(cycle.result.removals, 0);
  assert.equal(cycle.result.nextUpdateAt, 220);

  cycle = resolveAndCommit(manager, tracker, {
    target: smallerWithHeldChallenger,
    now: 220,
  });
  assert.equal(cycle.result.replacements, 0);
  assert.equal(cycle.result.removals, 1);
  assert.equal(cycle.result.changes[0].reason, 'target-shortfall');
});

test('small-view policy holds transient target-count surplus without scheduling a drain', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 3,
    enterDwellMs: 0,
    exitDwellMs: 200,
    minVisibleLifetimeMs: 0,
    forceMaxStick: false,
    retentionMarginBands: 4,
    reentryCooldownMs: 0,
    fadeDurationMs: 10,
    spatiallyDrivenService: true,
  });
  const tracker = new LabelPlacementTracker();
  const initial = target(1, [
    label('a', 10, 0),
    label('b', 9, 30),
    label('c', 8, 60),
  ]);
  const transientDip = target(2, [
    label('a', 10, 0),
    label('d', 1, 90),
  ]);

  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 10 });
  const cycle = resolveAndCommit(manager, tracker, {
    target: transientDip,
    now: 1000,
    config: { allowTargetShortfallExits: false },
  });

  assert.equal(cycle.result.replacements, 0);
  assert.equal(cycle.result.removals, 0);
  assert.equal(cycle.result.nextUpdateAt, null);
  assert.equal(cycle.result.quiescent, true);
  assert.equal(cycle.result.intentionallyHeldSurplusCount, 1);
});

test('hard invalidity clears an ordinary re-entry cooldown', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    reentryCooldownMs: 500,
    fadeDurationMs: 10,
    replacementBurst: 2,
    replacementRatePerSecond: 100,
  });
  const tracker = new LabelPlacementTracker();
  const a = target(1, [label('a', 10)]);
  const b = target(2, [label('b', 9)]);

  resolveAndCommit(manager, tracker, { target: a, now: 0 });
  resolveAndCommit(manager, tracker, { target: a, now: 10 });
  resolveAndCommit(manager, tracker, { target: b, now: 11 });
  assert.equal(manager.getDiagnostics().recentExitCount, 1);

  resolveAndCommit(manager, tracker, {
    target: b,
    observations: [{ id: 'a', identityEpoch: 1, active: false }],
    now: 12,
  });
  assert.equal(manager.getDiagnostics().recentExitCount, 0);
});

test('geometric hard invalidity preserves re-entry cooldown to prevent boundary flicker', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    reentryCooldownMs: 500,
    fadeDurationMs: 10,
    spatiallyDrivenService: true,
  });
  const tracker = new LabelPlacementTracker();
  const a = target(1, [label('a', 10)]);
  const empty = target(2, []);

  resolveAndCommit(manager, tracker, { target: a, now: 0 });
  resolveAndCommit(manager, tracker, { target: a, now: 10 });
  const outside = resolveAndCommit(manager, tracker, {
    target: empty,
    observations: [{
      id: 'a',
      identityEpoch: 1,
      wellOutsideViewport: true,
    }],
    now: 11,
  });
  assert.equal(outside.result.hardInvalid, 1);
  assert.equal(manager.getDiagnostics().recentExitCount, 1);
  resolveAndCommit(manager, tracker, { target: empty, now: 21 });

  let cycle = resolveAndCommit(manager, tracker, { target: a, now: 22 });
  assert.equal(cycle.result.additions, 0);
  assert.equal(manager.canonicalReentryCooldownDeadline({ target: a, now: 22 }), 511);
  cycle = resolveAndCommit(manager, tracker, { target: a, now: 511 });
  assert.equal(cycle.result.additions, 1);
});

test('hard retirement of a replaced fading label is not another membership exit', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1, enterDwellMs: 0, exitDwellMs: 0,
    minVisibleLifetimeMs: 0, reentryCooldownMs: 500,
    retentionMarginBands: 0, forceMaxStick: false,
    fadeDurationMs: 100, spatiallyDrivenService: true,
  });
  const tracker = new LabelPlacementTracker({ animateOffsets: false });
  const initial = target(1, [label('a', 10, 0)]);
  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 100 });
  const next = target(2, [label('b', 100, 40)]);
  const replacement = resolveAndCommit(manager, tracker, { target: next, now: 110 });
  assert.equal(replacement.result.replacements, 1);
  const retirement = resolveAndCommit(manager, tracker, {
    target: next, now: 120,
    observations: [{ id: 'a', identityEpoch: 1, wellOutsideViewport: true }],
  });
  assert.equal(retirement.result.hardInvalid, 1);
  assert.equal(retirement.result.removals, 0);
  assert.deepEqual(retirement.result.changes, []);
  assert.equal(manager.displayedState.some(state => state.id === 'a'), false);
  assert.equal(manager._recentExitAt.get(labelHandleKey({ id: 'a', identityEpoch: 1 })), 110);
});

test('a blocked leading vacancy candidate cannot starve a later viable label', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 2,
    enterDwellMs: 0,
    exitDwellMs: 10_000,
    minVisibleLifetimeMs: 10_000,
    maxStickMs: 10_000,
    fadeDurationMs: 1,
    replacementRatePerSecond: 0,
    replacementBurst: 1,
    vacancyFillRatePerSecond: 1000,
    vacancyBurst: 2,
    maxVacancySearchProposals: 4,
    placementRetryMs: 600,
  });
  const tracker = new LabelPlacementTracker({ entryClearancePx: 6, retainedClearancePx: 2 });
  const incumbent = target(1, [label('a', 100, 0)]);
  resolveAndCommit(manager, tracker, { target: incumbent, now: 0 });
  resolveAndCommit(manager, tracker, { target: incumbent, now: 1 });

  const next = target(2, [
    label('b', 2, 0),
    label('c', 1, 100),
  ]);
  const transition = resolveAndCommit(manager, tracker, { target: next, now: 2 });
  const proposedEnters = transition.proposal.actions.filter((action) => action.type === 'enter');

  assert.deepEqual(proposedEnters.map((action) => action.challenger.id), ['b', 'c']);
  assert.equal(transition.result.additions, 1);
  assert.equal(
    transition.resolution.rejectedActions.some((action) => (
      action.key === labelHandleKey(label('b', 1).handle)
      && action.reason === 'no-entry-placement'
    )),
    true,
  );
  assert.equal(
    manager.displayedState.some((state) => state.id === 'c' && state.state === 'entering'),
    true,
    'the later collision-free candidate fills the vacancy in the same evaluation',
  );
  assert.equal(manager.getDiagnostics().placementRejectedCount, 1);
  let settledBlocked = resolveAndCommit(manager, tracker, { target: next, now: 100 });
  for (let now = 125; now <= 500 && !settledBlocked.result.quiescent; now += 25) {
    settledBlocked = resolveAndCommit(manager, tracker, { target: next, now });
  }
  assert.equal(settledBlocked.result.targetOnlyCount, 1);
  assert.equal(settledBlocked.result.displayOnlyCount, 1);
  assert.equal(settledBlocked.result.placementBlockedCount, 1);
  assert.equal(settledBlocked.result.stableWithCanonicalMismatch, true);
});

test('a twice-rejected canonical challenger becomes collision-stable without an endless wake', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 1,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    fadeDurationMs: 1,
    placementRetryMs: 10,
    replacementRatePerSecond: 1000,
    replacementBurst: 1,
    vacancyFillRatePerSecond: 1000,
    vacancyBurst: 1,
  });
  const tracker = new LabelPlacementTracker();
  const initial = target(1, [label('a', 10)]);
  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 1 });

  const canonical = target(2, [label('b', 20)]);
  const rejectNextPlacement = (now) => {
    const proposal = manager.plan({ target: canonical, now });
    assert.equal(proposal.actions.length, 1);
    return manager.commit({
      transactionId: proposal.transactionId,
      acceptedActionIds: [],
      rejectedActions: [{
        actionId: proposal.actions[0].actionId,
        reason: 'no-entry-placement',
      }],
      placementUpdates: new Map(),
    }, now);
  };

  const first = rejectNextPlacement(2);
  assert.equal(first.quiescent, false);
  assert.equal(first.nextUpdateAt, 12);

  const settled = rejectNextPlacement(12);
  assert.equal(settled.targetOnlyCount, 1);
  assert.equal(settled.displayOnlyCount, 1);
  assert.equal(settled.placementBlockedCount, 1);
  assert.equal(settled.stableWithCanonicalMismatch, true);
  assert.equal(settled.quiescent, true);
  assert.equal(settled.needsAnotherTick, false);
  assert.equal(settled.nextUpdateAt, null);
});

test('placement uses wider entry clearance, retained continuity, and paired-incumbent exemption', () => {
  assert.equal(
    rectanglesConflict(
      { x: 0, y: 0, width: 10, height: 10 },
      { x: 15, y: 0, width: 10, height: 10 },
      6,
    ),
    true,
  );
  assert.equal(
    rectanglesConflict(
      { x: 0, y: 0, width: 10, height: 10 },
      { x: 15, y: 0, width: 10, height: 10 },
      2,
    ),
    false,
  );

  const tracker = new LabelPlacementTracker({ entryClearancePx: 6, retainedClearancePx: 2 });
  const aKey = labelHandleKey(normalizeLabelHandle({ id: 'a', identityEpoch: 1 }));
  const b = label('b', 1, 15);
  const proposal = {
    transactionId: 1,
    now: 0,
    targetEntries: [b],
    actions: [{ actionId: '1:0', type: 'enter', challenger: { ...b, key: labelHandleKey(b.handle) } }],
    projectedDisplayedState: [{
      ...label('a', 2, 0),
      key: aKey,
      state: 'visible',
      opacity: 1,
      rectangle: { x: 0, y: 0, width: 10, height: 10 },
      offsetVelocity: { x: 0, y: 0 },
      placementUpdatedAt: 0,
    }],
    observations: new Map(),
  };
  let resolution = tracker.resolve({ proposal, now: 0 });
  assert.deepEqual(resolution.acceptedActionIds, []);
  assert.equal(resolution.rejectedActions[0].reason, 'no-entry-placement');

  proposal.actions = [{
    actionId: '1:1',
    type: 'replace',
    incumbentKey: aKey,
    challenger: { ...b, key: labelHandleKey(b.handle), rect: { x: 0, y: 0, width: 10, height: 10 } },
  }];
  resolution = tracker.resolve({ proposal, now: 0 });
  assert.deepEqual(resolution.acceptedActionIds, ['1:1'], 'paired incumbent cannot deadlock its challenger');
});

test('bounded replacement groups cannot deadlock on cross-paired incumbents', () => {
  const tracker = new LabelPlacementTracker({ entryClearancePx: 6, retainedClearancePx: 2 });
  const a = { ...label('a', 1, 0), key: labelHandleKey(label('a', 1, 0).handle) };
  const b = { ...label('b', 10, 30), key: labelHandleKey(label('b', 10, 30).handle) };
  const c = { ...label('c', 20, 30), key: labelHandleKey(label('c', 20, 30).handle) };
  const d = { ...label('d', 19, 0), key: labelHandleKey(label('d', 19, 0).handle) };
  const proposal = {
    transactionId: 2,
    now: 0,
    targetEntries: [c, d],
    actions: [
      {
        actionId: '2:0',
        type: 'replace',
        incumbentKey: a.key,
        challenger: c,
      },
      {
        actionId: '2:1',
        type: 'replace',
        incumbentKey: b.key,
        challenger: d,
      },
    ],
    projectedDisplayedState: [
      {
        ...a,
        state: 'visible',
        opacity: 1,
        rectangle: a.rect,
        offsetVelocity: { x: 0, y: 0 },
        placementUpdatedAt: 0,
      },
      {
        ...b,
        state: 'visible',
        opacity: 1,
        rectangle: b.rect,
        offsetVelocity: { x: 0, y: 0 },
        placementUpdatedAt: 0,
      },
    ],
    observations: new Map(),
  };

  const resolution = tracker.resolve({ proposal, now: 0 });

  assert.deepEqual(resolution.acceptedActionIds, ['2:0', '2:1']);
  assert.equal(resolution.rejectedActions.length, 0);
  assert.equal(resolution.metrics.replacementGroupSize, 2);
  assert.ok(resolution.metrics.replacementSubsetsChecked <= 3);
});

test('placement re-pairs a challenger to an eligible blocker outside the score-only pair', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 3,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    fadeDurationMs: 1,
    replacementBurst: 2,
    replacementRatePerSecond: 0,
    vacancyBurst: 3,
    maxReplacementBlockersPerAction: 2,
  });
  const tracker = new LabelPlacementTracker({ entryClearancePx: 6, retainedClearancePx: 2 });
  const initial = target(1, [
    label('a', 1, 0),
    label('b', 2, 30),
    label('e', 3, 60),
  ]);
  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 1 });

  const next = target(2, [
    label('c', 20, 60),
    label('d', 19, 0),
    label('f', 18, 90),
  ]);
  const proposal = manager.plan({ target: next, now: 2 });
  assert.deepEqual(
    proposal.actions.filter((action) => action.type === 'replace').map((action) => action.incumbentKey),
    [
      labelHandleKey(label('a', 1).handle),
      labelHandleKey(label('b', 2).handle),
      labelHandleKey(label('e', 3).handle),
    ],
    'proposal search is wider than the two accumulated replacement tokens',
  );
  const resolution = tracker.resolve({ proposal, now: 2 });
  const pairedKeys = new Set(resolution.replacementIncumbentKeys.values());
  assert.deepEqual(
    pairedKeys,
    new Set([
      labelHandleKey(label('a', 1).handle),
      labelHandleKey(label('e', 3).handle),
    ]),
  );
  const result = manager.commit(resolution, 2);

  assert.equal(result.replacements, 2);
  assert.deepEqual(
    manager.displayedState.filter((state) => state.state === 'exiting').map((state) => state.id).sort(),
    ['a', 'e'],
  );
  assert.equal(manager.displayedState.some((state) => state.id === 'b' && state.state !== 'exiting'), true);
});

test('a rejected challenger cannot pre-move a retained label', () => {
  const tracker = new LabelPlacementTracker({ entryClearancePx: 6, retainedClearancePx: 2 });
  const retained = {
    ...label('a', 10, 0),
    key: labelHandleKey(label('a', 10).handle),
    slot: 'left',
    placementOptions: [
      { slot: 'right', offset: { x: 0, y: 0 }, rect: { x: 30, y: 0, width: 10, height: 10 } },
      { slot: 'left', offset: { x: 0, y: 0 }, rect: { x: 0, y: 0, width: 10, height: 10 } },
    ],
  };
  const incoming = {
    ...label('b', 9, 30),
    key: labelHandleKey(label('b', 9).handle),
  };
  const proposal = {
    transactionId: 3,
    now: 100,
    targetEntries: [retained, incoming],
    actions: [],
    projectedDisplayedState: [{
      ...retained,
      slot: 'right',
      state: 'visible',
      opacity: 1,
      offset: { x: 0, y: 0 },
      targetOffset: { x: 0, y: 0 },
      offsetVelocity: { x: 0, y: 0 },
      rectangle: { x: 30, y: 0, width: 10, height: 10 },
      placementUpdatedAt: 0,
    }],
    observations: new Map(),
  };

  let resolution = tracker.resolve({ proposal, now: 100 });
  let update = resolution.placementUpdates.get(retained.key);

  assert.equal(
    update.slot,
    'right',
    'a target-only label without a transition action cannot move an incumbent preemptively',
  );

  proposal.actions = [{
    actionId: '3:0',
    type: 'enter',
    challenger: incoming,
  }];
  resolution = tracker.resolve({ proposal, now: 100 });
  update = resolution.placementUpdates.get(retained.key);

  assert.equal(update.slot, 'right');
  assert.deepEqual(update.rectangle, { x: 30, y: 0, width: 10, height: 10 });
  assert.equal(resolution.acceptedActionIds.includes('3:0'), false);
  assert.equal(resolution.rejectedActions[0].reason, 'no-entry-placement');
});

test('retained slot changes require persistent material overlap and a clear destination', () => {
  const tracker = new LabelPlacementTracker({
    entryClearancePx: 6,
    retainedClearancePx: 2,
    slotSwitchMinOverlapPx2: 16,
    slotSwitchDwellMs: 100,
    slotSwitchCooldownMs: 300,
  });
  const first = {
    ...label('a', 10, 0),
    key: labelHandleKey(label('a', 10).handle),
    placementOptions: [
      { slot: 'right', offset: { x: 0, y: 0 }, rect: { x: 0, y: 0, width: 10, height: 10 } },
    ],
  };
  const second = {
    ...label('b', 9, 8),
    key: labelHandleKey(label('b', 9).handle),
    slot: 'right',
    placementOptions: [
      { slot: 'right', offset: { x: 0, y: 0 }, rect: { x: 8, y: 0, width: 10, height: 10 } },
      { slot: 'left', offset: { x: 22, y: 0 }, rect: { x: 30, y: 0, width: 10, height: 10 } },
    ],
  };
  const states = [{
    ...first,
    state: 'visible',
    opacity: 1,
    targetOffset: { x: 0, y: 0 },
    offsetVelocity: { x: 0, y: 0 },
    rectangle: { x: 0, y: 0, width: 10, height: 10 },
    placementUpdatedAt: 0,
    admittedAt: 0,
    slotChangedAt: 0,
  }, {
    ...second,
    state: 'visible',
    opacity: 1,
    offset: { x: 0, y: 0 },
    targetOffset: { x: 0, y: 0 },
    offsetVelocity: { x: 0, y: 0 },
    rectangle: { x: 8, y: 0, width: 10, height: 10 },
    placementUpdatedAt: 0,
    admittedAt: 0,
    slotChangedAt: 0,
  }];
  const proposal = {
    transactionId: 31,
    now: 300,
    targetEntries: [first, second],
    actions: [],
    projectedDisplayedState: states,
    observations: new Map(),
  };

  let resolution = tracker.resolve({ proposal, now: 300 });
  let update = resolution.placementUpdates.get(second.key);
  assert.equal(update.slot, 'right', 'the first conflicting frame cannot retarget the slot');
  assert.equal(update.pendingSlot, 'left');
  assert.equal(update.pendingSlotSince, 300);

  proposal.projectedDisplayedState = states.map((state) => {
    const placement = resolution.placementUpdates.get(state.key);
    return { ...state, ...placement, placementUpdatedAt: 300 };
  });
  resolution = tracker.resolve({ proposal, now: 399 });
  update = resolution.placementUpdates.get(second.key);
  assert.equal(update.slot, 'right', 'the same destination must persist for the full dwell');

  proposal.projectedDisplayedState = proposal.projectedDisplayedState.map((state) => {
    const placement = resolution.placementUpdates.get(state.key);
    return { ...state, ...placement, placementUpdatedAt: 399 };
  });
  resolution = tracker.resolve({ proposal, now: 400 });
  update = resolution.placementUpdates.get(second.key);
  assert.equal(update.slot, 'left');
  assert.equal(update.pendingSlot, null);
  assert.equal(update.slotChangedAt, 400);
});

test('clearance-only contact remains in the retained-slot dead band', () => {
  const tracker = new LabelPlacementTracker({
    entryClearancePx: 6,
    retainedClearancePx: 2,
    slotSwitchMinOverlapPx2: 1,
    slotSwitchDwellMs: 0,
    slotSwitchCooldownMs: 0,
  });
  const first = {
    ...label('a', 10, 0),
    key: labelHandleKey(label('a', 10).handle),
    placementOptions: [
      { slot: 'right', offset: { x: 0, y: 0 }, rect: { x: 0, y: 0, width: 10, height: 10 } },
    ],
  };
  const second = {
    ...label('b', 9, 11),
    key: labelHandleKey(label('b', 9).handle),
    slot: 'right',
    placementOptions: [
      { slot: 'right', offset: { x: 0, y: 0 }, rect: { x: 11, y: 0, width: 10, height: 10 } },
      { slot: 'left', offset: { x: 19, y: 0 }, rect: { x: 30, y: 0, width: 10, height: 10 } },
    ],
  };
  const proposal = {
    transactionId: 32,
    now: 1000,
    targetEntries: [first, second],
    actions: [],
    projectedDisplayedState: [first, second].map((entry) => ({
      ...entry,
      state: 'visible',
      opacity: 1,
      targetOffset: { x: 0, y: 0 },
      offsetVelocity: { x: 0, y: 0 },
      rectangle: entry.rect,
      placementUpdatedAt: 0,
      admittedAt: 0,
      slotChangedAt: 0,
    })),
    observations: new Map(),
  };

  const resolution = tracker.resolve({ proposal, now: 1000 });
  const update = resolution.placementUpdates.get(second.key);
  assert.equal(update.slot, 'right');
  assert.equal(update.pendingSlot, null);
});

test('an accepted replacement atomically relocates a bounded retained blocker to converge', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 2,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    fadeDurationMs: 1,
    replacementRatePerSecond: 100,
    replacementBurst: 2,
    maxReplacementBlockersPerAction: 2,
  });
  const tracker = new LabelPlacementTracker({
    entryClearancePx: 6,
    retainedClearancePx: 2,
    slotSwitchDwellMs: 100,
    slotSwitchCooldownMs: 100,
  });
  const keep = {
    ...label('keep', 20, 0),
    key: labelHandleKey(label('keep', 20).handle),
    slot: 'left',
    placementOptions: [
      { slot: 'right', offset: { x: 0, y: 0 }, rect: { x: 0, y: 0, width: 10, height: 10 } },
      { slot: 'left', offset: { x: 30, y: 0 }, rect: { x: 30, y: 0, width: 10, height: 10 } },
    ],
  };
  const old = {
    ...label('old', 10, 60),
    key: labelHandleKey(label('old', 10).handle),
  };
  const incoming = {
    ...label('new', 30, 0),
    key: labelHandleKey(label('new', 30).handle),
    placementOptions: [
      { slot: 'upper-right', offset: { x: 0, y: 0 }, rect: { x: 0, y: 0, width: 10, height: 10 } },
    ],
  };

  // The incumbent display intentionally retains its old right-hand slot even
  // though the next canonical target assigns the retained label to `left`.
  const initialKeep = { ...keep, slot: 'right' };
  resolveAndCommit(manager, tracker, {
    target: target(1, [initialKeep, old]),
    now: 0,
  });
  resolveAndCommit(manager, tracker, {
    target: target(1, [initialKeep, old]),
    now: 1,
  });

  const proposal = manager.plan({ target: target(2, [incoming, keep]), now: 1000 });
  assert.equal(proposal.actions.some((action) => action.type === 'replace'), true);
  const resolution = tracker.resolve({ proposal, now: 1000 });
  const replacement = proposal.actions.find((action) => action.type === 'replace');
  const relocations = resolution.conditionalPlacementUpdates.get(replacement.actionId);
  assert.equal(resolution.acceptedActionIds.includes(replacement.actionId), true);
  assert.equal(relocations.size, 1);
  assert.equal(relocations.get(keep.key).slot, 'left');
  assert.equal(
    manager.displayedState.find((state) => state.key === keep.key).slot,
    'right',
    'planning cannot speculatively mutate the retained resident',
  );

  const committed = manager.commit(resolution, 1000);
  assert.equal(committed.replacements, 1);
  assert.equal(manager.displayedState.find((state) => state.key === keep.key).slot, 'left');
  assert.equal(manager.displayedState.some((state) => state.key === incoming.key), true);
  assert.equal(manager.displayedState.some((state) => state.key === old.key && state.state === 'exiting'), true);

  const settled = resolveAndCommit(manager, tracker, {
    target: target(2, [incoming, keep]),
    now: 1001,
  });
  assert.equal(settled.result.targetOnlyCount, 0);
  assert.equal(settled.result.displayOnlyCount, 0);
  assert.equal(settled.result.quiescent, true);
});

test('bounded-lag challenger geometry cannot relocate a retained label', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 2,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    fadeDurationMs: 1,
    replacementRatePerSecond: 100,
    replacementBurst: 2,
    maxReplacementBlockersPerAction: 2,
  });
  const initialTracker = new LabelPlacementTracker({ entryClearancePx: 6, retainedClearancePx: 2 });
  const guardedTracker = new LabelPlacementTracker({
    entryClearancePx: 6,
    retainedClearancePx: 2,
    requireCurrentChallengerObservation: true,
  });
  const keep = {
    ...label('keep', 20, 0),
    key: labelHandleKey(label('keep', 20).handle),
    slot: 'right',
    placementOptions: [
      { slot: 'right', offset: { x: 0, y: 0 }, rect: { x: 0, y: 0, width: 10, height: 10 } },
      { slot: 'left', offset: { x: 30, y: 0 }, rect: { x: 30, y: 0, width: 10, height: 10 } },
    ],
  };
  const old = { ...label('old', 10, 60), key: labelHandleKey(label('old', 10).handle) };
  const incoming = {
    ...label('new', 30, 0),
    key: labelHandleKey(label('new', 30).handle),
    placementOptions: [
      { slot: 'upper-right', offset: { x: 0, y: 0 }, rect: { x: 0, y: 0, width: 10, height: 10 } },
    ],
  };
  resolveAndCommit(manager, initialTracker, { target: target(1, [keep, old]), now: 0 });
  resolveAndCommit(manager, initialTracker, { target: target(1, [keep, old]), now: 1 });

  const observation = {
    handle: incoming.handle,
    id: incoming.id,
    identityEpoch: incoming.identityEpoch,
    currentProjection: false,
    placementProjectionUsable: true,
    projectionFreshness: 'bounded-lag',
    anchorX: 0,
    anchorY: 0,
    widthPx: 10,
    heightPx: 10,
  };
  const proposal = manager.plan({
    target: target(2, [incoming, keep]),
    observations: [observation],
    now: 1000,
  });
  const replacement = proposal.actions.find((action) => action.type === 'replace');
  assert.ok(replacement, JSON.stringify(proposal.actions));
  const resolution = guardedTracker.resolve({ proposal, now: 1000 });

  assert.equal(resolution.acceptedActionIds.includes(replacement.actionId), false);
  assert.equal(resolution.conditionalPlacementUpdates.has(replacement.actionId), false);
  assert.equal(resolution.replacementExitOnlyActionIds.includes(replacement.actionId), false);
  manager.abort();
});

test('an exact elapsed-time handoff clears its obsolete incumbent when atomic placement is impossible', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 2,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    fadeDurationMs: 1,
    replacementRatePerSecond: 100,
    replacementBurst: 2,
  });
  const initialTracker = new LabelPlacementTracker({
    entryClearancePx: 6,
    retainedClearancePx: 2,
  });
  const tracker = new LabelPlacementTracker({
    entryClearancePx: 6,
    retainedClearancePx: 2,
    requireCurrentChallengerObservation: true,
  });
  const keep = {
    ...label('keep-exit-first', 20, 0),
    placementOptions: [
      { slot: 'right', offset: { x: 0, y: 0 }, rect: { x: 0, y: 0, width: 10, height: 10 } },
    ],
  };
  const old = label('old-exit-first', 10, 60);
  const incoming = {
    ...label('new-exit-first', 30, 0),
    placementOptions: [
      { slot: 'right', offset: { x: 0, y: 0 }, rect: { x: 0, y: 0, width: 10, height: 10 } },
    ],
  };
  resolveAndCommit(manager, initialTracker, { target: target(1, [keep, old]), now: 0 });
  resolveAndCommit(manager, initialTracker, { target: target(1, [keep, old]), now: 1 });
  const observation = {
    handle: incoming.handle,
    id: incoming.id,
    identityEpoch: incoming.identityEpoch,
    currentProjection: true,
    projectionFreshness: 'current',
    anchorX: 0,
    anchorY: 0,
    widthPx: 10,
    heightPx: 10,
  };
  const proposal = manager.plan({
    target: target(2, [incoming, keep]),
    observations: [observation],
    now: 1000,
  });
  const replacement = proposal.actions.find((action) => action.type === 'replace');
  assert.ok(replacement, JSON.stringify(proposal.actions));
  const resolution = tracker.resolve({ proposal, now: 1000 });
  assert.equal(resolution.replacementExitOnlyActionIds.includes(replacement.actionId), true);
  const committed = manager.commit(resolution, 1000);
  assert.equal(committed.changes.some((change) => (
    change.id === old.id && change.action === 'exit' && change.reason === 'placement-unblock'
  )), true);
  assert.equal(
    manager.displayedState.some((state) => state.id === incoming.id),
    false,
    'the new identity waits for vacancy placement instead of traveling from the old anchor',
  );
});

test('elapsed replacement service overlaps obsolete blocker fades without admitting the challenger early', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 3,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    fadeDurationMs: 500,
    replacementRatePerSecond: 10,
    replacementBurst: 1,
    initialReplacementTokens: 1,
  });
  const initialTracker = new LabelPlacementTracker({
    entryClearancePx: 0,
    retainedClearancePx: 0,
  });
  const tracker = new LabelPlacementTracker({
    entryClearancePx: 0,
    retainedClearancePx: 0,
    requireCurrentChallengerObservation: true,
  });
  const keep = label('keep-overlap-fades', 30, 100);
  const first = label('first-overlap-fades', 20, 0);
  const second = label('second-overlap-fades', 10, 12);
  const incoming = {
    ...label('incoming-overlap-fades', 40, 0),
    rect: { x: 0, y: 0, width: 30, height: 10 },
    placementOptions: [
      { slot: 'right', offset: { x: 0, y: 0 }, rect: { x: 0, y: 0, width: 30, height: 10 } },
    ],
  };
  const initial = target(1, [keep, first, second]);
  resolveAndCommit(manager, initialTracker, { target: initial, now: 0 });
  resolveAndCommit(manager, initialTracker, { target: initial, now: 1 });
  const observation = {
    handle: incoming.handle,
    id: incoming.id,
    identityEpoch: incoming.identityEpoch,
    currentProjection: true,
    projectionFreshness: 'current',
    anchorX: 0,
    anchorY: 0,
    widthPx: 30,
    heightPx: 10,
  };
  const next = target(2, [incoming, keep]);

  let cycle = resolveAndCommit(manager, tracker, {
    target: next,
    observations: [observation],
    now: 1000,
  });
  assert.equal(cycle.result.changes.filter((change) => change.reason === 'placement-unblock').length, 1);
  assert.equal(manager.displayedState.filter((state) => state.state === 'exiting').length, 1);
  assert.equal(manager.displayedState.some((state) => state.id === incoming.id), false);

  cycle = resolveAndCommit(manager, tracker, {
    target: next,
    observations: [observation],
    now: 1100,
  });
  assert.equal(cycle.result.changes.filter((change) => change.reason === 'placement-unblock').length, 1);
  assert.equal(
    manager.displayedState.filter((state) => state.state === 'exiting').length,
    2,
    'the second elapsed-time service starts another fade before the first 500 ms fade completes',
  );
  assert.equal(
    manager.displayedState.some((state) => state.id === incoming.id),
    false,
    'the challenger must remain absent while either destination blocker still renders',
  );
});

test('canonical-current reflow aligns shared slots once and breaks placement cycles', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 2,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    fadeDurationMs: 1,
    replacementRatePerSecond: 100,
    replacementBurst: 2,
    maxReplacementBlockersPerAction: 2,
  });
  const tracker = new LabelPlacementTracker({
    entryClearancePx: 6,
    retainedClearancePx: 2,
  });
  const keep = {
    ...label('keep-reflow', 20, 0),
    key: labelHandleKey(label('keep-reflow', 20).handle),
    slot: 'left',
    placementOptions: [
      { slot: 'right', offset: { x: 0, y: 0 }, rect: { x: 0, y: 0, width: 10, height: 10 } },
      { slot: 'left', offset: { x: 30, y: 0 }, rect: { x: 30, y: 0, width: 10, height: 10 } },
    ],
  };
  const old = {
    ...label('old-reflow', 10, 60),
    key: labelHandleKey(label('old-reflow', 10).handle),
  };
  const incoming = {
    ...label('new-reflow', 30, 0),
    key: labelHandleKey(label('new-reflow', 30).handle),
    placementOptions: [
      { slot: 'upper-right', offset: { x: 0, y: 0 }, rect: { x: 0, y: 0, width: 10, height: 10 } },
    ],
  };
  const initialKeep = { ...keep, slot: 'right' };
  resolveAndCommit(manager, tracker, {
    target: target(1, [initialKeep, old]),
    now: 0,
  });
  resolveAndCommit(manager, tracker, {
    target: target(1, [initialKeep, old]),
    now: 1,
  });

  const observations = new Map([[keep.key, {
    handle: keep.handle,
    currentProjection: true,
    anchorX: 0,
    anchorY: 0,
    widthPx: 10,
    heightPx: 10,
  }]]);
  let proposal = manager.plan({
    target: target(2, [incoming, keep]),
    observations,
    now: 1000,
  });
  let resolution = tracker.resolve({
    proposal,
    observations,
    now: 1000,
    config: { alignSharedToCanonical: true },
  });
  const replacement = proposal.actions.find((action) => action.type === 'replace');
  const keepUpdate = resolution.placementUpdates.get(keep.key);
  assert.equal(resolution.acceptedActionIds.includes(replacement.actionId), true);
  assert.equal(resolution.metrics.canonicalAlignedCount, 1);
  assert.equal(resolution.metrics.conditionalRelocationCount, 0);
  assert.equal(keepUpdate.slot, 'left');
  assert.deepEqual(keepUpdate.offset, { x: 0, y: 0 }, 'the first reflow frame cannot jump');
  assert.deepEqual(keepUpdate.targetOffset, { x: 30, y: 0 });
  assert.equal(keepUpdate.rectangle.x, 0, 'stored/rendered geometry remains at the live spring');
  manager.commit(resolution, 1000);

  proposal = manager.plan({
    target: target(2, [incoming, keep]),
    observations,
    now: 1700,
  });
  resolution = tracker.resolve({
    proposal,
    observations,
    now: 1700,
    config: { alignSharedToCanonical: true },
  });
  const settled = manager.commit(resolution, 1700);
  assert.equal(settled.targetOnlyCount, 0);
  assert.equal(settled.displayOnlyCount, 0);
  assert.equal(settled.quiescent, true);
  assert.ok(Math.abs(manager.displayedState.find((state) => state.key === keep.key).offset.x - 30) < 0.05);
});

test('placement rebases rectangles to current observed anchors and waits for entrant geometry', () => {
  const tracker = new LabelPlacementTracker({
    entryClearancePx: 0,
    retainedClearancePx: 0,
    requireCurrentChallengerObservation: true,
  });
  const retained = {
    ...label('a', 10, 0),
    key: labelHandleKey(label('a', 10).handle),
    anchorX: 0,
    anchorY: 0,
    widthPx: 10,
    heightPx: 10,
    offset: { x: 4, y: -14 },
  };
  const incoming = {
    ...label('b', 9, 30),
    key: labelHandleKey(label('b', 9).handle),
    anchorX: 30,
    anchorY: 0,
    widthPx: 10,
    heightPx: 10,
  };
  const proposal = {
    transactionId: 30,
    now: 16,
    targetEntries: [retained, incoming],
    actions: [{ actionId: '30:0', type: 'enter', challenger: incoming }],
    projectedDisplayedState: [{
      ...retained,
      state: 'visible',
      opacity: 1,
      targetOffset: { x: 4, y: -14 },
      offsetVelocity: { x: 0, y: 0 },
      rectangle: { x: 4, y: -14, width: 10, height: 10 },
      placementUpdatedAt: 0,
    }],
    observations: new Map([[retained.key, {
      handle: retained.handle,
      currentProjection: true,
      anchorX: 100,
      anchorY: 50,
      widthPx: 10,
      heightPx: 10,
    }]]),
  };

  let resolution = tracker.resolve({ proposal, now: 16 });
  assert.equal(resolution.acceptedActionIds.includes('30:0'), false);
  assert.deepEqual(
    resolution.placementUpdates.get(retained.key).rectangle,
    { x: 104, y: 36, width: 10, height: 10 },
    'retained absolute geometry follows the current anchor immediately',
  );

  proposal.observations.set(incoming.key, {
    handle: incoming.handle,
    currentProjection: true,
    anchorX: 130,
    anchorY: 50,
    widthPx: 10,
    heightPx: 10,
  });
  resolution = tracker.resolve({ proposal, now: 16 });
  assert.equal(resolution.acceptedActionIds.includes('30:0'), true);
  assert.equal(resolution.placementUpdates.get(incoming.key).rectangle.x, 134);
});

test('cross-paired canonical replacement converges instead of spinning forever', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 2,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    fadeDurationMs: 1,
    replacementBurst: 2,
    replacementRatePerSecond: 0,
    vacancyBurst: 2,
    maxReplacementBlockersPerAction: 2,
  });
  const tracker = new LabelPlacementTracker({ entryClearancePx: 6, retainedClearancePx: 2 });
  const initial = target(1, [label('a', 1, 0), label('b', 10, 30)]);
  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 1 });
  assert.equal(manager.isQuiescent(), true);

  const next = target(2, [label('c', 20, 30), label('d', 19, 0)]);
  const replacement = resolveAndCommit(manager, tracker, { target: next, now: 2 });
  assert.equal(replacement.result.replacements, 2);
  assert.equal(replacement.resolution.rejectedActions.length, 0);

  const settled = resolveAndCommit(manager, tracker, { target: next, now: 3 });
  assert.deepEqual(
    manager.displayedState.filter((state) => state.state !== 'exiting').map((state) => state.id).sort(),
    ['c', 'd'],
  );
  assert.equal(settled.result.quiescent, true);
  assert.equal(manager.isQuiescent(), true);
});

test('multi-blocker replacement atomically crossfades a challenger without an empty clearing wave', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 9,
    enterDwellMs: 0,
    exitDwellMs: 0,
    minVisibleLifetimeMs: 0,
    maxStickMs: 0,
    fadeDurationMs: 1,
    replacementBurst: 3,
    replacementRatePerSecond: 1000,
    vacancyBurst: 9,
    vacancyFillRatePerSecond: 1000,
    maxReplacementBlockersPerAction: 3,
  });
  const tracker = new LabelPlacementTracker({ entryClearancePx: 6, retainedClearancePx: 2 });
  const initialPositions = [0, 20, 40, 100, 120, 140, 200, 220, 240];
  const initial = target(1, initialPositions.map((x, index) => (
    label(String.fromCharCode(97 + index), 9 - index, x)
  )));
  resolveAndCommit(manager, tracker, { target: initial, now: 0 });
  resolveAndCommit(manager, tracker, { target: initial, now: 1 });
  assert.equal(manager.isQuiescent(), true);

  const wideChallengers = [
    { ...label('j', 30, -5), rect: { x: -5, y: 0, width: 60, height: 10 } },
    { ...label('k', 29, 95), rect: { x: 95, y: 0, width: 60, height: 10 } },
    { ...label('l', 28, 195), rect: { x: 195, y: 0, width: 60, height: 10 } },
  ];
  const remoteChallengers = [300, 330, 360, 390, 420, 450].map((x, index) => (
    label(String.fromCharCode(109 + index), 27 - index, x)
  ));
  const next = target(2, [...wideChallengers, ...remoteChallengers]);
  const replacementTokensBefore = manager.tokenState.replacement;
  const clearing = resolveAndCommit(manager, tracker, {
    target: next,
    now: 2,
  });

  assert.equal(clearing.resolution.metrics.minimumReplacementBlockers, 3);
  assert.equal(clearing.resolution.metrics.minimumUnreplaceableBlockers, 0);
  assert.equal(clearing.resolution.metrics.replacementUnblockExitCount, 0);
  assert.equal(clearing.resolution.replacementExitOnlyActionIds.length, 0);
  assert.deepEqual(
    [...clearing.resolution.replacementIncumbentKeyGroups.values()],
    [
      ['a', 'b', 'c'].map((id) => labelHandleKey(label(id, 1).handle)),
      ['d', 'e', 'f'].map((id) => labelHandleKey(label(id, 1).handle)),
      ['g', 'h', 'i'].map((id) => labelHandleKey(label(id, 1).handle)),
    ],
  );
  assert.equal(clearing.result.removals, 9);
  assert.equal(clearing.result.additions, 3);
  assert.equal(clearing.result.replacements, 3);
  assert.equal(
    clearing.resolution.acceptedActionIds.filter((actionId) => (
      clearing.proposal.actions.find((action) => action.actionId === actionId)?.type === 'replace'
    )).length,
    3,
  );
  assert.equal(
    replacementTokensBefore - manager.tokenState.replacement,
    3,
    'each atomic blocker group spends one elapsed-time replacement token',
  );
  assert.equal(
    clearing.result.changes.filter((change) => change.action === 'replace').length,
    3,
  );
  assert.equal(manager.displayedState.filter((state) => state.state === 'exiting').length, 9);
  for (const id of ['j', 'k', 'l']) {
    assert.equal(
      manager.displayedState.some((state) => state.id === id && state.state === 'entering'),
      true,
      'each challenger enters in the same transaction as its blocker exits',
    );
  }
  assert.equal(
    clearing.result.changes.some((change) => change.reason === 'placement-unblock'),
    false,
    'an atomic handoff must not produce a clear-only wave',
  );
  const handoffDiagnostics = new LabelDiagnostics({ maxFlipEntries: 16 });
  handoffDiagnostics.recordChanges(clearing.result.changes, { now: 2, targetVersion: 2 });
  const flipCounts = handoffDiagnostics.getDiagnostics(2).flipCounts;
  for (const id of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l']) {
    assert.equal(
      flipCounts.get(labelHandleKey(label(id, 1).handle)),
      1,
      `atomic handoff must emit one membership edge for ${id}`,
    );
  }

  let settled = clearing;
  for (let now = 4; now <= 100 && !settled.result.quiescent; now += 2) {
    settled = resolveAndCommit(manager, tracker, { target: next, now });
    assert.ok(settled.result.replacements <= 3);
    assert.ok(settled.result.additions <= 9);
  }
  assert.equal(settled.result.quiescent, true, 'bounded clearing must eventually reach the target');
  assert.equal(manager.isQuiescent(), true);
  assert.deepEqual(
    manager.displayedState.map((state) => state.id).sort(),
    next.entries.map((entry) => entry.id).sort(),
  );
});

test('plan-resolve-commit is transactional and rejected placement does not spend tokens', () => {
  const manager = new LabelTransitionManager({ maxVisible: 1, enterDwellMs: 0 });
  const a = target(1, [label('a', 1)]);
  const proposal = manager.plan({ target: a, now: 0 });
  assert.equal(manager.size, 0, 'plan cannot mutate membership');
  assert.throws(() => manager.plan({ target: a, now: 0 }), /previous label transition transaction/);
  const before = manager.tokenState.vacancy;
  const result = manager.commit({
    transactionId: proposal.transactionId,
    acceptedActionIds: [],
    rejectedActions: [{ actionId: proposal.actions[0].actionId, reason: 'test-rejection' }],
    placementUpdates: new Map(),
  }, 0);
  assert.equal(result.additions, 0);
  assert.equal(manager.size, 0);
  assert.equal(manager.tokenState.vacancy, before);
  assert.doesNotThrow(() => manager.plan({ target: a, now: 0 }));
  manager.abort();
});

test('explicit pause rebase preserves dwell and prevents a token burst', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 2,
    enterDwellMs: 500,
    vacancyFillRatePerSecond: 1,
    vacancyBurst: 1,
  });
  const tracker = new LabelPlacementTracker();
  const all = target(1, [label('a', 2, 0), label('b', 1, 30)]);
  resolveAndCommit(manager, tracker, { target: all, now: 0 });
  resolveAndCommit(manager, tracker, { target: all, now: 500 });
  assert.equal(manager.size, 1);
  assert.equal(manager.tokenState.vacancy, 0);

  manager.rebaseTime(10500, 10000);
  const cycle = resolveAndCommit(manager, tracker, { target: all, now: 10500 });
  assert.equal(cycle.result.additions, 0, 'paused time cannot refill the vacancy bucket');
  assert.equal(manager.tokenState.vacancy, 0);
});

test('critically damped offset follows the target without moving the anchor contract', () => {
  const next = stepCriticallyDampedOffset({
    offset: { x: 0, y: 0 },
    targetOffset: { x: 10, y: -5 },
    velocity: { x: 0, y: 0 },
    deltaMs: 100,
    angularFrequency: 18,
  });
  assert.ok(next.offset.x > 0 && next.offset.x < 10);
  assert.ok(next.offset.y < 0 && next.offset.y > -5);
});

test('critically damped offset snaps exactly once within the shared settlement thresholds', () => {
  const settled = stepCriticallyDampedOffset({
    offset: { x: 9.99, y: -5.01 },
    targetOffset: { x: 10, y: -5 },
    velocity: { x: 0.01, y: -0.01 },
    deltaMs: 0,
  });
  assert.equal(settled.settled, true);
  assert.deepEqual(settled.offset, { x: 10, y: -5 });
  assert.deepEqual(settled.velocity, { x: 0, y: 0 });
});

test('placement alternatives preserve the canonical effective gap instead of falling back to four pixels', () => {
  const tracker = new LabelPlacementTracker({ requireGeometry: true });
  const challenger = {
    ...label('gap', 10),
    key: labelHandleKey(label('gap', 10).handle),
    anchorX: 100,
    anchorY: 80,
    widthPx: 30,
    heightPx: 10,
    gapPx: 20,
    slot: 'upper-right',
    offset: { x: 20, y: -30 },
    rect: { x: 120, y: 50, width: 30, height: 10 },
  };
  const proposal = {
    transactionId: 44,
    now: 0,
    config: {},
    targetEntries: [challenger],
    projectedDisplayedState: [],
    observations: [{
      handle: challenger.handle,
      id: challenger.id,
      identityEpoch: challenger.identityEpoch,
      currentProjection: true,
      anchorX: 100,
      anchorY: 80,
      widthPx: 30,
      heightPx: 10,
      gapPx: 20,
    }],
    actions: [{
      actionId: '44:0',
      type: 'enter',
      challenger,
    }],
    vacancyTokenAllowance: 1,
    replacementTokenAllowance: 0,
  };

  const resolution = tracker.resolve({ proposal, now: 0 });
  assert.deepEqual(resolution.acceptedActionIds, ['44:0']);
  const update = resolution.placementUpdates.get(challenger.key);
  assert.deepEqual(update.offset, { x: 20, y: -30 });
  assert.deepEqual(update.rectangle, { x: 120, y: 50, width: 30, height: 10 });
});

test('diagnostic histories, flip maps, and reason maps remain capped with fixed metrics', () => {
  const diagnostics = new LabelDiagnostics({
    maxTickEvents: 2,
    maxChangeEvents: 2,
    maxFlipEntries: 2,
    maxReasonCounters: 2,
  });
  diagnostics.recordChanges([
    { id: 'a', action: 'enter', reason: 'one' },
    { id: 'b', action: 'exit', reason: 'two' },
    { id: 'c', action: 'replace', reason: 'three' },
  ], { now: 0, targetVersion: 1 });

  const canonical = target(1, [label('a', 2), label('b', 1)]);
  for (let now = 1; now <= 3; now += 1) {
    diagnostics.recordTick({
      now,
      target: canonical,
      displayedState: [{
        ...label('a', 2),
        state: 'visible',
        opacity: 1,
        disagreementSince: null,
      }],
      capturedAt: 0,
      reasons: ['camera', 'layout', 'data'],
    });
  }
  const snapshot = diagnostics.getDiagnostics(3);
  assert.equal(snapshot.ticks.length, 2);
  assert.equal(snapshot.changes.length, 2);
  assert.ok(snapshot.flipCounts.size <= 2);
  assert.ok(snapshot.reasonCounts.size <= 2);
  assert.equal(snapshot.ticks.at(-1).occupancy, 0.5);
  assert.equal(snapshot.ticks.at(-1).targetCoverage, 0.5);
  assert.equal(snapshot.ticks.at(-1).targetOnlyCount, 1);
  assert.deepEqual(snapshot.resourceCounts, {
    tickEvents: 2,
    changeEvents: 2,
    wakeEvents: 0,
    flipEntries: 2,
    reasonCounters: 2,
    replacementTimestamps: 1,
  });
  const summary = diagnostics.getSummary(3);
  assert.deepEqual(summary.totals, snapshot.totals);
  assert.equal(summary.ticks, undefined, 'live probes do not copy tick history');
  assert.equal(summary.changes, undefined, 'live probes do not copy change history');
  assert.equal(summary.wakes, undefined, 'live probes do not copy wake history');
  assert.equal(summary.flipCounts, undefined, 'live probes do not copy the per-ID map');
});

test('replacement diagnostics count both membership edges', () => {
  const diagnostics = new LabelDiagnostics({ maxFlipEntries: 8 });
  diagnostics.recordChanges([{
    id: 'new',
    handle: { id: 'new', identityEpoch: 2 },
    incumbentId: 'old',
    incumbentHandle: { id: 'old', identityEpoch: 2 },
    action: 'replace',
    reason: 'target-improvement',
  }], { now: 0, targetVersion: 1 });
  const flips = diagnostics.getDiagnostics(0).flipCounts;
  assert.equal(flips.get(labelHandleKey({ id: 'new', identityEpoch: 2 })), 1);
  assert.equal(flips.get(labelHandleKey({ id: 'old', identityEpoch: 2 })), 1);
});

test('diagnostic reads never advance or rewind the recorded Scheduler clock', () => {
  const diagnostics = new LabelDiagnostics();
  diagnostics.recordTick({ now: 10, target: target(1, []) });

  assert.doesNotThrow(() => diagnostics.getDiagnostics(10_000));
  assert.doesNotThrow(() => diagnostics.getDiagnostics(1));
  assert.doesNotThrow(() => diagnostics.recordTick({ now: 11, target: target(2, []) }));
  assert.throws(
    () => diagnostics.recordTick({ now: 10.5, target: target(3, []) }),
    /time cannot move backwards/,
  );
});

test('hard-invalid bursts respect the explicit exiting-resident cap', () => {
  const manager = new LabelTransitionManager({
    maxVisible: 2,
    maxExiting: 1,
    enterDwellMs: 0,
    fadeDurationMs: 100,
    vacancyBurst: 2,
  });
  const tracker = new LabelPlacementTracker();
  const both = target(1, [label('a', 2, 0), label('b', 1, 30)]);
  resolveAndCommit(manager, tracker, { target: both, now: 0 });
  resolveAndCommit(manager, tracker, { target: both, now: 100 });
  const cycle = resolveAndCommit(manager, tracker, {
    target: both,
    observations: [
      { id: 'a', identityEpoch: 1, active: false },
      { id: 'b', identityEpoch: 1, active: false },
    ],
    now: 101,
  });
  assert.equal(cycle.result.hardInvalid, 2);
  assert.ok(manager.getDiagnostics().exitingCount <= 1);
  assert.ok(manager.size <= manager.getDiagnostics().caps.residents);
});

test('a late stale challenger cannot trigger a combinatorial placement scan', async () => {
  const { lateStalePlacementFixture } = await import('./helpers/labelPlacementFixtures.js');
  const input = lateStalePlacementFixture(8);
  const tracker = new LabelPlacementTracker({ requireCurrentChallengerObservation: true });
  const result = tracker.resolve(input);
  assert.equal(result.metrics.replacementGroupSize, 7);
  assert.equal(result.placementUpdates.has(input.proposal.actions[7].challenger.key), false,
    'stale challenger geometry cannot be admitted');
  assert.deepEqual(result.replacementExitOnlyActionIds, ['replace-7'],
    'preserve the existing independently authorized incumbent-exit behavior');
  assert.ok(result.metrics.checkedPlacements < 100,
    'ineligible later geometry must be rejected before enumerating earlier slot combinations');
});

test('allocation-free rectangle comparisons preserve supported input forms and do not mutate them', () => {
  const a = Object.freeze({ x: 0, y: 0, width: 10, height: 10 });
  const b = Object.freeze({ x: 12, y: 0, width: 10, height: 10 });
  const forms = rect => [rect, [rect.x, rect.y, rect.width, rect.height],
    new Float32Array([rect.x, rect.y, rect.width, rect.height]),
    { left: rect.x, top: rect.y, right: rect.x + rect.width, bottom: rect.y + rect.height }];
  for (const left of forms(a)) for (const right of forms(b)) {
    assert.equal(rectanglesConflict(left, right), false);
    assert.equal(rectanglesConflict(left, right, 3), true);
    assert.equal(rectanglesConflict(left, right, -3), false);
  }
  assert.equal(rectanglesConflict(a, { ...b, width: NaN }), false);
  assert.equal(rectanglesConflict(a, null), false);
  assert.deepEqual(a, { x: 0, y: 0, width: 10, height: 10 });
});

test('band-ranked membership preserves scalar-reference decisions before and after Scheduler authorization', () => {
  let seed = 7281;
  const random = n => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };
  for (let field = 0; field < 80; field += 1) {
    const entry = id => {
      const semanticBand = random(4), areaBand = random(64);
      const visibilityBand = random(256), densityBand = random(256);
      return { ...label(id, semanticBand * 1024 + areaBand + (visibilityBand - densityBand) / 256),
        semanticBand, areaBand, visibilityBand, densityBand };
    };
    const initial = target(1, Array.from({ length: 12 }, (_, i) => entry(`old-${i}`)));
    const next = target(2, Array.from({ length: 12 }, (_, i) => entry(`new-${i}`)));
    const scalar = t => ({ ...t, entries: t.entries.map(({ semanticBand, areaBand,
      visibilityBand, densityBand, ...rest }) => rest) });
    const settings = { maxVisible: 12, spatiallyDrivenService: true, forceMaxStick: false,
      enterDwellMs: 100, exitDwellMs: 200, minVisibleLifetimeMs: 300 };
    const ranked = new LabelTransitionManager(settings), reference = new LabelTransitionManager(settings);
    ranked.supersedeToCanonical({ target: initial, now: 0 });
    reference.supersedeToCanonical({ target: scalar(initial), now: 0 });
    for (const now of [100, 250, 500, 1000]) {
      const config = { allowSoftMembershipActions: now === 1000 };
      const forcedReplacementKeys = new Set(field % 3 === 0 ? [labelHandleKey(initial.entries[0].handle)] : []);
      const a = ranked.plan({ target: next, now, config, forcedReplacementKeys });
      const b = reference.plan({ target: scalar(next), now, config, forcedReplacementKeys });
      const decisions = proposal => proposal.actions.map(action => ({ type: action.type,
        incumbent: action.incumbentKey, challenger: action.challenger?.key,
        reason: action.reason, dueAt: action.dueAt, eligibleIncumbents: action.eligibleIncumbents }));
      assert.deepEqual(decisions(a), decisions(b));
      assert.deepEqual(a._hysteresisHeldKeys, b._hysteresisHeldKeys);
      if (!config.allowSoftMembershipActions) assert.equal(a.actions.length, 0);
      const resolution = { acceptedActionIds: [], placementUpdates: new Map(), rejectedActions: [] };
      const resultA = ranked.commit({ ...resolution, transactionId: a.transactionId }, now);
      const resultB = reference.commit({ ...resolution, transactionId: b.transactionId }, now);
      assert.equal(resultA.nextUpdateAt, resultB.nextUpdateAt);
      assert.deepEqual(resultA.tokenState, resultB.tokenState);
    }
  }
});


test('placement collision reuse preserves blocked choices and refreshes after geometry changes', () => {
  const residents = Array.from({ length: 10 }, (_, id) => ({
    handle: { id, identityEpoch: 1 }, key: `1:${id}`, state: 'visible', opacity: 1,
    offset: { x: 0, y: 0 }, rectangle: { x: id < 2 ? 0 : 100 + id * 30, y: 0, width: 10, height: 10 },
  }));
  const entries = residents.map((_, i) => ({
    handle: { id: 100 + i, identityEpoch: 1 }, key: `1:${100 + i}`,
    placementOptions: [{ slot: 'above', rect: { x: 0, y: 0, width: 10, height: 10 } }],
  }));
  const input = { now: 2000, target: { entries }, proposal: {
    now: 2000, projectedDisplayedState: residents, replacementTokenAllowance: 10,
    config: { spatiallyDrivenService: true, maxReplacementBlockersPerAction: 1 },
    actions: entries.map((challenger, i) => ({ type: 'replace', actionId: `r${i}`, challenger,
      incumbentKey: residents[i].key, eligibleIncumbents: residents.map(({ key }) => ({ key })) })),
  } };
  const tracker = new LabelPlacementTracker({ requireGeometry: true });
  const blocked = tracker.resolve(input);
  assert.equal(blocked.acceptedActionIds.length, 0, 'ignoring one incumbent cannot clear two blockers');
  assert.equal(blocked.rejectedActions.length, 10);
  residents[1].rectangle.x = 1000;
  const clear = tracker.resolve(input);
  assert.deepEqual(clear.acceptedActionIds, ['r0'], 'the newly clear first handoff is accepted; its challenger blocks the rest');
});
