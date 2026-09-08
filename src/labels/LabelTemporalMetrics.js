function finiteTime(value, fallback = null) {
  return Number.isFinite(value) ? Number(value) : fallback;
}

function identityKey(value) {
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return JSON.stringify([0, value]);
  const id = value?.id ?? value?.handle?.id;
  if (id == null) return null;
  const epoch = value?.identityEpoch ?? value?.handle?.identityEpoch ?? 0;
  return JSON.stringify([epoch, id]);
}

function displayedEntries(sample) {
  const source = sample?.displayed ?? sample?.displayedState ?? sample?.residents;
  if (Array.isArray(source)) return source.filter((entry) => entry?.state !== 'exiting');
  const keys = sample?.displayedKeys ?? sample?.ids ?? [];
  return Array.from(keys, (key) => ({ key }));
}

function canonicalKeys(sample) {
  const source = sample?.canonical ?? sample?.canonicalEntries ?? sample?.target?.entries;
  const keys = source ?? sample?.canonicalKeys ?? sample?.targetKeys ?? [];
  return new Set(Array.from(keys, identityKey).filter(Boolean));
}

function displayedMap(sample) {
  const result = new Map();
  for (const entry of displayedEntries(sample)) {
    const key = identityKey(entry?.key ?? entry);
    if (key) result.set(key, entry);
  }
  return result;
}

function sampleTime(sample) {
  return finiteTime(sample?.now, finiteTime(sample?.sampledAt));
}

function percentile(sorted, fraction) {
  if (sorted.length === 0) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * fraction) - 1));
  return sorted[index];
}

function sampleValues(sample) {
  const displayed = displayedMap(sample);
  const canonical = canonicalKeys(sample);
  let covered = 0;
  let visibleUtility = 0;
  for (const [key, entry] of displayed) {
    if (canonical.has(key)) covered += 1;
    const opacity = Number.isFinite(entry?.opacity) ? Math.max(0, Math.min(1, entry.opacity)) : 1;
    const utility = finiteTime(
      entry?.utilityBand,
      finiteTime(entry?.scoreBand, finiteTime(entry?.score, 1)),
    );
    visibleUtility += opacity * utility;
  }
  const canonicalCount = canonical.size;
  const occupancy = Number.isFinite(sample?.occupancy)
    ? Number(sample.occupancy)
    : Number.isFinite(sample?.lastTick?.occupancy)
      ? Number(sample.lastTick.occupancy)
      : canonicalCount === 0 ? (displayed.size === 0 ? 1 : 0) : displayed.size / canonicalCount;
  const coverage = Number.isFinite(sample?.targetCoverage)
    ? Number(sample.targetCoverage)
    : Number.isFinite(sample?.lastTick?.targetCoverage)
      ? Number(sample.lastTick.targetCoverage)
      : canonicalCount === 0 ? (displayed.size === 0 ? 1 : 0) : covered / canonicalCount;
  return { displayed, canonical, occupancy, coverage, visibleUtility };
}

function visibleSignature(sample) {
  return [...displayedMap(sample).entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, entry]) => [
      key,
      entry?.state ?? 'visible',
      finiteTime(entry?.opacity, 1),
      entry?.slot ?? null,
      finiteTime(entry?.offset?.x, null),
      finiteTime(entry?.offset?.y, null),
    ]);
}

function buildActivationIntervals(samples, endAt) {
  const intervals = new Map();
  const open = new Map();
  if (samples.length === 0) return intervals;
  const firstTime = sampleTime(samples[0]);
  for (const key of displayedMap(samples[0]).keys()) open.set(key, firstTime);
  for (let index = 1; index < samples.length; index += 1) {
    const now = sampleTime(samples[index]);
    const previous = displayedMap(samples[index - 1]);
    const current = displayedMap(samples[index]);
    for (const key of previous.keys()) {
      if (current.has(key)) continue;
      const start = open.get(key) ?? sampleTime(samples[index - 1]);
      if (!intervals.has(key)) intervals.set(key, []);
      intervals.get(key).push({ start, end: now, durationMs: Math.max(0, now - start) });
      open.delete(key);
    }
    for (const key of current.keys()) {
      if (!previous.has(key)) open.set(key, now);
    }
  }
  for (const [key, start] of open) {
    if (!intervals.has(key)) intervals.set(key, []);
    intervals.get(key).push({ start, end: endAt, durationMs: Math.max(0, endAt - start) });
  }
  return intervals;
}

function actionTime(change) {
  return finiteTime(change?.committedAt, finiteTime(change?.now));
}

function actionEdges(change) {
  return change?.action === 'replace' ? 2 : 1;
}

function synchronizationMetrics(changes, epsilonMs) {
  const actions = changes
    .map((change, index) => ({ ...change, _index: index, committedAt: actionTime(change) }))
    .filter((change) => Number.isFinite(change.committedAt))
    .sort((left, right) => left.committedAt - right.committedAt || left._index - right._index);
  const rolling = {};
  for (const windowMs of [25, 50, 100]) {
    let start = 0;
    let edgeCount = 0;
    let maximumActions = 0;
    let maximumEdges = 0;
    for (let end = 0; end < actions.length; end += 1) {
      edgeCount += actionEdges(actions[end]);
      while (actions[end].committedAt - actions[start].committedAt > windowMs) {
        edgeCount -= actionEdges(actions[start]);
        start += 1;
      }
      maximumActions = Math.max(maximumActions, end - start + 1);
      maximumEdges = Math.max(maximumEdges, edgeCount);
    }
    rolling[`${windowMs}ms`] = { maximumActions, maximumEdges };
  }

  const cohorts = [];
  let current = [];
  for (const action of actions) {
    if (current.length > 0
      && action.committedAt - current[0].committedAt > epsilonMs) {
      cohorts.push(current);
      current = [];
    }
    current.push(action);
  }
  if (current.length > 0) cohorts.push(current);

  let batchedActions = 0;
  let falseBatchedActions = 0;
  let policyFalseBatchedActions = 0;
  const summaries = cohorts.filter((cohort) => cohort.length > 1).map((cohort) => {
    batchedActions += cohort.length;
    const policyDueTimes = cohort.map((action) => finiteTime(
      action.dueAt,
      finiteTime(action.eligibleAt),
    ))
      .filter(Number.isFinite);
    const effectiveReadyTimes = cohort.map((action) => finiteTime(
      action.effectiveReadyAt,
      finiteTime(action.dueAt, finiteTime(action.eligibleAt)),
    )).filter(Number.isFinite);
    const policyDueSpreadMs = policyDueTimes.length > 1
      ? Math.max(...policyDueTimes) - Math.min(...policyDueTimes)
      : null;
    const effectiveReadySpreadMs = effectiveReadyTimes.length > 1
      ? Math.max(...effectiveReadyTimes) - Math.min(...effectiveReadyTimes)
      : null;
    const policyFalseBatch = policyDueSpreadMs != null && policyDueSpreadMs > epsilonMs;
    const falseBatch = effectiveReadySpreadMs != null && effectiveReadySpreadMs > epsilonMs;
    if (policyFalseBatch) policyFalseBatchedActions += cohort.length;
    if (falseBatch) falseBatchedActions += cohort.length;
    return {
      committedAt: cohort[0].committedAt,
      actionCount: cohort.length,
      edgeCount: cohort.reduce((sum, action) => sum + actionEdges(action), 0),
      actions: cohort.map((action) => ({
        action: action.action ?? action.type ?? null,
        reason: action.reason ?? null,
        id: action.id ?? null,
        incumbentId: action.incumbentId ?? null,
        dueAt: finiteTime(action.dueAt, finiteTime(action.eligibleAt)),
        effectiveReadyAt: finiteTime(
          action.effectiveReadyAt,
          finiteTime(action.dueAt, finiteTime(action.eligibleAt)),
        ),
      })),
      dueSpreadMs: policyDueSpreadMs,
      policyDueSpreadMs,
      effectiveReadySpreadMs,
      policyFalseBatch,
      falseBatch,
    };
  });
  return {
    rolling,
    cohortEpsilonMs: epsilonMs,
    cohortCount: summaries.length,
    batchedActions,
    falseBatchedActions,
    falseBatchRatio: batchedActions === 0 ? 0 : falseBatchedActions / batchedActions,
    policyFalseBatchedActions,
    policyFalseBatchRatio: batchedActions === 0
      ? 0
      : policyFalseBatchedActions / batchedActions,
    cohorts: summaries,
  };
}

function distribution(values) {
  const sorted = values.filter(Number.isFinite).sort((left, right) => left - right);
  return {
    count: sorted.length,
    p50Ms: percentile(sorted, 0.5),
    p95Ms: percentile(sorted, 0.95),
    p99Ms: percentile(sorted, 0.99),
    maxMs: sorted.length > 0 ? sorted.at(-1) : null,
  };
}

/**
 * Pure Scheduler-time evaluation of a bounded label interaction trace.
 * Samples describe state; changes describe logical membership commits. Render
 * frequency changes the observation density but never the time basis.
 */
export function evaluateLabelTemporalMetrics({
  samples = [],
  changes = [],
  wakes = [],
  endAt = null,
  quiescentAt = null,
  cohortEpsilonMs = 1,
} = {}) {
  const orderedSamples = samples
    .map((sample, index) => ({ ...sample, _index: index }))
    .filter((sample) => Number.isFinite(sampleTime(sample)))
    .sort((left, right) => sampleTime(left) - sampleTime(right) || left._index - right._index);
  const startAt = orderedSamples.length > 0 ? sampleTime(orderedSamples[0]) : 0;
  const resolvedEndAt = Number.isFinite(endAt)
    ? Math.max(startAt, Number(endAt))
    : orderedSamples.length > 0 ? sampleTime(orderedSamples.at(-1)) : startAt;
  let durationMs = 0;
  let visibleUtilityTime = 0;
  let occupancyTime = 0;
  let coverageTime = 0;
  let slotSwitchCount = 0;
  for (let index = 0; index < orderedSamples.length; index += 1) {
    const current = orderedSamples[index];
    const nextAt = index + 1 < orderedSamples.length
      ? sampleTime(orderedSamples[index + 1])
      : resolvedEndAt;
    const intervalMs = Math.max(0, nextAt - sampleTime(current));
    const values = sampleValues(current);
    durationMs += intervalMs;
    visibleUtilityTime += values.visibleUtility * intervalMs;
    occupancyTime += values.occupancy * intervalMs;
    coverageTime += values.coverage * intervalMs;
    if (index === 0) continue;
    const previous = displayedMap(orderedSamples[index - 1]);
    for (const [key, entry] of values.displayed) {
      const prior = previous.get(key);
      if (prior && prior.slot != null && entry.slot != null && prior.slot !== entry.slot) {
        slotSwitchCount += 1;
      }
    }
  }

  const intervals = buildActivationIntervals(orderedSamples, resolvedEndAt);
  const activationIntervals = [...intervals.entries()]
    .map(([key, values]) => ({ key, intervals: values, flickerCycles: Math.max(0, values.length - 1) }))
    .sort((left, right) => left.key.localeCompare(right.key));
  const deadlineLateness = changes
    .map((change) => finiteTime(
      change?.deadlineLatenessMs,
      Number.isFinite(actionTime(change)) && Number.isFinite(change?.dueAt)
        ? Math.max(0, actionTime(change) - change.dueAt)
        : null,
    ))
    .filter(Number.isFinite)
    .sort((left, right) => left - right);
  const effectiveReadyLateness = changes.map((change) => finiteTime(
    change?.effectiveReadyLatenessMs,
    Number.isFinite(actionTime(change)) && Number.isFinite(change?.effectiveReadyAt)
      ? Math.max(0, actionTime(change) - change.effectiveReadyAt)
      : null,
  ));
  const wakeLateness = wakes
    .filter((wake) => wake?.type === 'fired')
    .map((wake) => finiteTime(
      wake?.latenessMs,
      Number.isFinite(wake?.firedAt) && Number.isFinite(wake?.dueAt)
        ? Math.max(0, wake.firedAt - wake.dueAt)
        : null,
    ));
  const quietChanges = Number.isFinite(quiescentAt)
    ? changes.filter((change) => actionTime(change) > quiescentAt).length
    : 0;
  const quietSamples = Number.isFinite(quiescentAt)
    ? orderedSamples.filter((sample) => sampleTime(sample) >= quiescentAt)
    : [];
  const firstQuietSignature = quietSamples.length > 0
    ? JSON.stringify(visibleSignature(quietSamples[0]))
    : null;
  const quietSampleMutations = firstQuietSignature == null
    ? 0
    : quietSamples.slice(1).filter((sample) => (
        JSON.stringify(visibleSignature(sample)) !== firstQuietSignature
      )).length;

  return {
    startAt,
    endAt: resolvedEndAt,
    durationMs,
    visibleUtilityTime,
    occupancyTime,
    targetCoverageTime: coverageTime,
    meanVisibleUtility: durationMs > 0 ? visibleUtilityTime / durationMs : 0,
    meanOccupancy: durationMs > 0 ? occupancyTime / durationMs : 0,
    meanTargetCoverage: durationMs > 0 ? coverageTime / durationMs : 0,
    identityCount: activationIntervals.length,
    activationIntervals,
    totalFlickerCycles: activationIntervals.reduce((sum, entry) => sum + entry.flickerCycles, 0),
    slotSwitchCount,
    synchronization: synchronizationMetrics(changes, Math.max(0, cohortEpsilonMs)),
    deadlineLateness: distribution(deadlineLateness),
    effectiveReadyLateness: distribution(effectiveReadyLateness),
    wakeLateness: distribution(wakeLateness),
    quietResiduals: {
      quiescentAt: Number.isFinite(quiescentAt) ? quiescentAt : null,
      logicalChanges: quietChanges,
      sampledStateMutations: quietSampleMutations,
      total: quietChanges + quietSampleMutations,
    },
  };
}

export function compareLabelTemporalReplays(replays, { actionToleranceMs = 1 } = {}) {
  const entries = Object.entries(replays ?? {});
  if (entries.length < 2) return { equivalent: true, comparisons: [] };
  const [referenceName, reference] = entries[0];
  const signature = (change) => [
    change.action,
    identityKey(change),
    identityKey({ id: change.incumbentId, identityEpoch: change.incumbentIdentityEpoch ?? 0 }),
    change.reason ?? null,
  ];
  const referenceChanges = (reference.changes ?? []).map((change) => ({
    signature: JSON.stringify(signature(change)),
    time: actionTime(change),
  }));
  const comparisons = entries.slice(1).map(([name, replay]) => {
    const changes = (replay.changes ?? []).map((change) => ({
      signature: JSON.stringify(signature(change)),
      time: actionTime(change),
    }));
    const sameLength = changes.length === referenceChanges.length;
    const maximumActionTimeDeltaMs = sameLength
      ? Math.max(0, ...changes.map((change, index) => (
          Math.abs(change.time - referenceChanges[index].time)
        )))
      : Number.POSITIVE_INFINITY;
    const sameActions = sameLength && changes.every((change, index) => (
      change.signature === referenceChanges[index].signature
    ));
    const finalHashEqual = reference.finalCanonicalHash == null
      || replay.finalCanonicalHash == null
      || reference.finalCanonicalHash === replay.finalCanonicalHash;
    return {
      reference: referenceName,
      name,
      sameActions,
      finalHashEqual,
      maximumActionTimeDeltaMs,
      equivalent: sameActions && finalHashEqual && maximumActionTimeDeltaMs <= actionToleranceMs,
    };
  });
  return { equivalent: comparisons.every((entry) => entry.equivalent), comparisons };
}

export default evaluateLabelTemporalMetrics;
