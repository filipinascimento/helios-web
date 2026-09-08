import { labelHandleKey, normalizeLabelHandle } from './labelTypes.js';

class CappedRing {
  constructor(capacity) {
    this.capacity = Math.max(1, Math.floor(capacity));
    this.values = new Array(this.capacity);
    this.start = 0;
    this.length = 0;
  }

  push(value) {
    if (this.length < this.capacity) {
      this.values[(this.start + this.length) % this.capacity] = value;
      this.length += 1;
      return;
    }
    this.values[this.start] = value;
    this.start = (this.start + 1) % this.capacity;
  }

  clear() {
    this.values = new Array(this.capacity);
    this.start = 0;
    this.length = 0;
  }

  toArray() {
    const result = new Array(this.length);
    for (let index = 0; index < this.length; index += 1) {
      result[index] = this.values[(this.start + index) % this.capacity];
    }
    return result;
  }
}

function positiveInteger(value, fallback) {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function finiteUnit(value, fallback) {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : fallback;
}

function handleKey(value) {
  if (value?.key) return value.key;
  const handle = normalizeLabelHandle(value?.handle ?? value?.id, value?.identityEpoch ?? 0);
  return labelHandleKey(handle);
}

function canonicalKeys(target) {
  const entries = target?.entries;
  if (Array.isArray(entries)) return new Set(entries.map(handleKey));
  const handles = target?.handles ?? target?.ids ?? [];
  const count = Math.min(Number.isFinite(target?.count) ? target.count : handles.length, handles.length);
  const keys = new Set();
  for (let index = 0; index < count; index += 1) {
    keys.add(handleKey({
      handle: handles[index],
      identityEpoch: target?.identityEpochs?.[index] ?? target?.identityEpoch ?? 0,
    }));
  }
  return keys;
}

function boundedReasons(reasons, max) {
  if (Array.isArray(reasons)) return reasons.slice(0, max).map(String);
  if (reasons == null) return [];
  return [String(reasons)];
}

/** Bounded correctness/behavior instrumentation for the label pipeline. */
export class LabelDiagnostics {
  constructor(options = {}) {
    this.config = Object.freeze({
      maxTickEvents: positiveInteger(options.maxTickEvents, 240),
      maxChangeEvents: positiveInteger(options.maxChangeEvents, 1000),
      maxWakeEvents: positiveInteger(options.maxWakeEvents, 512),
      maxFlipEntries: positiveInteger(options.maxFlipEntries, 2048),
      maxReasonCounters: positiveInteger(options.maxReasonCounters, 64),
      maxReasonsPerTick: positiveInteger(options.maxReasonsPerTick, 8),
      maxReplacementTimestamps: positiveInteger(options.maxReplacementTimestamps, 256),
      visibilityThreshold: finiteUnit(options.visibilityThreshold, 0.1),
      fullyVisibleThreshold: finiteUnit(options.fullyVisibleThreshold, 0.99),
    });
    this._ticks = new CappedRing(this.config.maxTickEvents);
    this._changes = new CappedRing(this.config.maxChangeEvents);
    this._wakes = new CappedRing(this.config.maxWakeEvents);
    this._replacementTimestamps = new CappedRing(this.config.maxReplacementTimestamps);
    this._flipCounts = new Map();
    this._reasonCounts = new Map();
    this._totals = this._emptyTotals();
    this._lastNow = null;
    this._lastNowSource = null;
  }

  _emptyTotals() {
    return {
      ticks: 0,
      changes: 0,
      additions: 0,
      removals: 0,
      replacements: 0,
      targetDirectedReplacements: 0,
      hardInvalid: 0,
      staleDrops: 0,
      transitionWakesScheduled: 0,
      transitionWakesFired: 0,
      transitionWakesCancelled: 0,
    };
  }

  reset() {
    this._ticks.clear();
    this._changes.clear();
    this._wakes.clear();
    this._replacementTimestamps.clear();
    this._flipCounts.clear();
    this._reasonCounts.clear();
    this._totals = this._emptyTotals();
    this._lastNow = null;
    this._lastNowSource = null;
  }

  _assertNow(now, source = 'unknown') {
    if (!Number.isFinite(now)) throw new TypeError('LabelDiagnostics requires finite Scheduler time');
    if (this._lastNow != null && now < this._lastNow) {
      throw new RangeError(
        `LabelDiagnostics time cannot move backwards: now=${now}, lastNow=${this._lastNow}, delta=${now - this._lastNow}, source=${source}, previousSource=${this._lastNowSource}`,
      );
    }
    this._lastNow = now;
    this._lastNowSource = source;
  }

  _incrementBoundedMap(map, key, amount, maxSize, overflowKey = 'other') {
    if (map.has(key)) {
      const next = (map.get(key) ?? 0) + amount;
      map.delete(key);
      map.set(key, next);
      return;
    }
    if (map.size >= maxSize) {
      const oldest = map.keys().next().value;
      map.delete(oldest);
      if (overflowKey != null) {
        map.set(overflowKey, (map.get(overflowKey) ?? 0) + amount);
      } else {
        map.set(key, amount);
      }
      return;
    }
    map.set(key, amount);
  }

  /**
   * Records ownership and delivery of the single bounded transition wake.
   * These observations never feed transition timing.
   */
  recordTransitionWake(raw = {}) {
    const rawEventAt = Number.isFinite(raw.eventAt)
      ? Number(raw.eventAt)
      : Number.isFinite(raw.firedAt)
        ? Number(raw.firedAt)
        : Number(raw.scheduledAt);
    const eventAt = Math.max(rawEventAt, this._lastNow ?? rawEventAt);
    this._assertNow(eventAt, `transition-wake:${raw.type ?? 'scheduled'}`);
    const type = raw.type === 'fired' || raw.type === 'cancelled'
      ? raw.type
      : 'scheduled';
    const event = {
      id: Number.isFinite(raw.id) ? Number(raw.id) : null,
      type,
      reason: raw.reason == null ? null : String(raw.reason),
      scheduledAt: Number.isFinite(raw.scheduledAt) ? Number(raw.scheduledAt) : null,
      dueAt: Number.isFinite(raw.dueAt) ? Number(raw.dueAt) : null,
      firedAt: Number.isFinite(raw.firedAt) ? Number(raw.firedAt) : null,
      eventAt,
      latenessMs: Number.isFinite(raw.latenessMs)
        ? Math.max(0, Number(raw.latenessMs))
        : Number.isFinite(raw.firedAt) && Number.isFinite(raw.dueAt)
          ? Math.max(0, Number(raw.firedAt) - Number(raw.dueAt))
          : null,
    };
    this._wakes.push(event);
    if (type === 'scheduled') this._totals.transitionWakesScheduled += 1;
    else if (type === 'fired') this._totals.transitionWakesFired += 1;
    else this._totals.transitionWakesCancelled += 1;
    return { ...event };
  }

  /** Record label-level enter/exit/replace/move events with bounded history. */
  recordChanges(changes, { now, targetVersion = null } = {}) {
    this._assertNow(now, 'changes');
    for (const raw of changes ?? []) {
      const change = {
        id: raw.id,
        identityEpoch: raw.handle?.identityEpoch ?? raw.identityEpoch ?? 0,
        incumbentId: raw.incumbentId ?? null,
        incumbentIdentityEpoch: raw.incumbentHandle?.identityEpoch
          ?? raw.incumbentIdentityEpoch
          ?? null,
        action: raw.action,
        reason: raw.reason ?? null,
        priorScore: raw.priorScore ?? null,
        nextScore: raw.nextScore ?? null,
        ageMs: Number.isFinite(raw.ageMs) ? raw.ageMs : null,
        disagreementAgeMs: Number.isFinite(raw.disagreementAgeMs)
          ? raw.disagreementAgeMs
          : null,
        eligibleAt: Number.isFinite(raw.eligibleAt) ? raw.eligibleAt : null,
        serviceDueAt: Number.isFinite(raw.serviceDueAt) ? raw.serviceDueAt : null,
        dueAt: Number.isFinite(raw.dueAt) ? raw.dueAt : null,
        proposedAt: Number.isFinite(raw.proposedAt) ? raw.proposedAt : null,
        placementEvaluatedAt: Number.isFinite(raw.placementEvaluatedAt)
          ? raw.placementEvaluatedAt
          : null,
        placementAcceptedAt: Number.isFinite(raw.placementAcceptedAt)
          ? raw.placementAcceptedAt
          : null,
        effectiveReadyAt: Number.isFinite(raw.effectiveReadyAt) ? raw.effectiveReadyAt : null,
        committedAt: Number.isFinite(raw.committedAt) ? raw.committedAt : now,
        deadlineLatenessMs: Number.isFinite(raw.deadlineLatenessMs)
          ? Math.max(0, raw.deadlineLatenessMs)
          : Number.isFinite(raw.dueAt)
            ? Math.max(0, now - raw.dueAt)
            : null,
        effectiveReadyLatenessMs: Number.isFinite(raw.effectiveReadyLatenessMs)
          ? Math.max(0, raw.effectiveReadyLatenessMs)
          : Number.isFinite(raw.effectiveReadyAt)
            ? Math.max(0, now - raw.effectiveReadyAt)
            : null,
        targetVersion: raw.targetVersion ?? targetVersion,
        now,
      };
      this._changes.push(change);
      this._totals.changes += 1;
      if (change.action === 'replace') {
        this._replacementTimestamps.push(now);
      }
      if (change.action === 'enter' || change.action === 'exit' || change.action === 'replace') {
        this._incrementBoundedMap(
          this._flipCounts,
          handleKey({ id: change.id, identityEpoch: change.identityEpoch }),
          1,
          this.config.maxFlipEntries,
          null,
        );
      }
      if (change.action === 'replace' && change.incumbentId != null) {
        this._incrementBoundedMap(
          this._flipCounts,
          handleKey({
            id: change.incumbentId,
            identityEpoch: change.incumbentIdentityEpoch ?? 0,
          }),
          1,
          this.config.maxFlipEntries,
          null,
        );
      }
      if (change.reason) {
        this._incrementBoundedMap(
          this._reasonCounts,
          change.reason,
          1,
          this.config.maxReasonCounters,
        );
      }
    }
  }

  /**
   * Records one bounded tick and computes occupancy/coverage from concrete
   * display state. Large target/state arrays are never retained.
   */
  recordTick({
    now,
    target,
    displayedState = [],
    requestId = null,
    capturedAt = null,
    completedAt = null,
    appliedAt = now,
    inputVersions = null,
    reductionMs = null,
    candidateCount = 0,
    maxReducedCandidates = 0,
    canonicalMs = null,
    transitionMs = null,
    additions = 0,
    removals = 0,
    replacements = 0,
    targetDirectedReplacements = replacements,
    retained = 0,
    hardInvalid = 0,
    inFlightReductionCount = 0,
    pendingReductionCount = 0,
    staleDropReason = null,
    reasons = [],
  }) {
    this._assertNow(now, 'tick');
    const targetSet = canonicalKeys(target);
    const activeDisplay = new Set();
    const visibleDisplay = new Set();
    let residentCount = 0;
    let visibleCount = 0;
    let fullyVisibleCount = 0;
    let oldestDisagreementAgeMs = 0;

    for (const state of displayedState) {
      residentCount += 1;
      const key = handleKey(state);
      if (state.state !== 'exiting') activeDisplay.add(key);
      const opacity = Number.isFinite(state.opacity)
        ? state.opacity
        : state.state === 'exiting'
          ? 0
          : 1;
      if (opacity >= this.config.visibilityThreshold) {
        visibleDisplay.add(key);
        visibleCount += 1;
      }
      if (opacity >= this.config.fullyVisibleThreshold) fullyVisibleCount += 1;
      if (!targetSet.has(key) && Number.isFinite(state.disagreementSince)) {
        oldestDisagreementAgeMs = Math.max(oldestDisagreementAgeMs, now - state.disagreementSince);
      }
    }

    let covered = 0;
    for (const key of visibleDisplay) if (targetSet.has(key)) covered += 1;
    let targetOnlyCount = 0;
    for (const key of targetSet) if (!activeDisplay.has(key)) targetOnlyCount += 1;
    let displayOnlyCount = 0;
    for (const key of activeDisplay) if (!targetSet.has(key)) displayOnlyCount += 1;
    const canonicalCount = targetSet.size;
    const occupancy = canonicalCount === 0
      ? visibleCount === 0 ? 1 : 0
      : visibleCount / canonicalCount;
    const targetCoverage = canonicalCount === 0
      ? visibleCount === 0 ? 1 : 0
      : covered / canonicalCount;
    const targetAgeMs = Number.isFinite(capturedAt) ? Math.max(0, now - capturedAt) : null;

    const event = {
      now,
      requestId,
      capturedAt,
      completedAt,
      appliedAt,
      inputVersions: inputVersions ? { ...inputVersions } : null,
      reductionMs,
      candidateCount,
      maxReducedCandidates,
      canonicalMs,
      canonicalCount,
      transitionMs,
      residentCount,
      displayedCount: activeDisplay.size,
      visibleCount,
      fullyVisibleCount,
      additions,
      removals,
      replacements,
      targetDirectedReplacements,
      retained,
      hardInvalid,
      targetOnlyCount,
      displayOnlyCount,
      oldestDisagreementAgeMs,
      occupancy,
      targetCoverage,
      targetAgeMs,
      inFlightReductionCount,
      pendingReductionCount,
      staleDropReason,
      reasons: boundedReasons(reasons, this.config.maxReasonsPerTick),
    };
    this._ticks.push(event);
    this._totals.ticks += 1;
    this._totals.additions += additions;
    this._totals.removals += removals;
    this._totals.replacements += replacements;
    this._totals.targetDirectedReplacements += targetDirectedReplacements;
    this._totals.hardInvalid += hardInvalid;
    if (staleDropReason) this._totals.staleDrops += 1;
    return { ...event, reasons: [...event.reasons] };
  }

  getDiagnostics(now = this._lastNow) {
    // Reads must not advance the diagnostics clock. Scheduler lifecycle work
    // can sample diagnostics between RAF ticks, and using that read timestamp
    // as mutable state would make the next legitimate recorded tick appear to
    // move backwards. Clamp only the replacement-rate observation window.
    const observationNow = Number.isFinite(now)
      ? Math.max(now, this._lastNow ?? now)
      : this._lastNow;
    const cutoff = observationNow == null ? -Infinity : observationNow - 1000;
    const replacementsPerSecond = this._replacementTimestamps
      .toArray()
      .filter((timestamp) => timestamp >= cutoff).length;
    return {
      totals: { ...this._totals },
      ticks: this._ticks.toArray().map((event) => ({ ...event, reasons: [...event.reasons] })),
      changes: this._changes.toArray().map((event) => ({ ...event })),
      wakes: this._wakes.toArray().map((event) => ({ ...event })),
      flipCounts: new Map(this._flipCounts),
      reasonCounts: new Map(this._reasonCounts),
      targetDirectedReplacementsPerSecond: replacementsPerSecond,
      resourceCounts: {
        tickEvents: this._ticks.length,
        changeEvents: this._changes.length,
        wakeEvents: this._wakes.length,
        flipEntries: this._flipCounts.size,
        reasonCounters: this._reasonCounts.size,
        replacementTimestamps: this._replacementTimestamps.length,
      },
      caps: {
        tickEvents: this.config.maxTickEvents,
        changeEvents: this.config.maxChangeEvents,
        wakeEvents: this.config.maxWakeEvents,
        flipEntries: this.config.maxFlipEntries,
        reasonCounters: this.config.maxReasonCounters,
        replacementTimestamps: this.config.maxReplacementTimestamps,
      },
    };
  }

  /**
   * Allocation-light live probe for interaction sampling. Histories and maps
   * are intentionally omitted so a high-frequency browser probe does not copy
   * up to 1,000 change records and 240 ticks between pointer moves.
   */
  getSummary(now = this._lastNow) {
    const observationNow = Number.isFinite(now)
      ? Math.max(now, this._lastNow ?? now)
      : this._lastNow;
    const cutoff = observationNow == null ? -Infinity : observationNow - 1000;
    return {
      totals: { ...this._totals },
      targetDirectedReplacementsPerSecond: this._replacementTimestamps
        .toArray()
        .filter((timestamp) => timestamp >= cutoff).length,
      resourceCounts: {
        tickEvents: this._ticks.length,
        changeEvents: this._changes.length,
        wakeEvents: this._wakes.length,
        flipEntries: this._flipCounts.size,
        reasonCounters: this._reasonCounts.size,
        replacementTimestamps: this._replacementTimestamps.length,
      },
      caps: {
        tickEvents: this.config.maxTickEvents,
        changeEvents: this.config.maxChangeEvents,
        wakeEvents: this.config.maxWakeEvents,
        flipEntries: this.config.maxFlipEntries,
        reasonCounters: this.config.maxReasonCounters,
        replacementTimestamps: this.config.maxReplacementTimestamps,
      },
    };
  }

  /** Lightweight cumulative counters for per-frame instrumentation. */
  getTotals() {
    return { ...this._totals };
  }
}

export default LabelDiagnostics;
