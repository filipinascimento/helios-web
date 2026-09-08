function toFinite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  if (n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

function entryRect(entry) {
  if (!entry) return null;
  const x = Number(entry.x);
  const y = Number(entry.y);
  const widthPx = Number(entry.widthPx);
  const heightPx = Number(entry.heightPx);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (!Number.isFinite(widthPx) || widthPx <= 0) return null;
  if (!Number.isFinite(heightPx) || heightPx <= 0) return null;
  return { x, y, widthPx, heightPx };
}

function makeBlockerFromRecord(record) {
  const rect = record?.lastRect ?? null;
  if (!rect) return null;
  return {
    id: record.id,
    x: rect.x,
    y: rect.y,
    widthPx: rect.widthPx,
    heightPx: rect.heightPx,
    role: 'exiting',
    score: toFinite(record.lastScore, 0),
  };
}

function isForcedEntry(entry, pinnedNodes) {
  const id = Number(entry?.id);
  return entry?.selected === true
    || entry?.pinned === true
    || entry?.hovered === true
    || (Number.isInteger(id) && pinnedNodes?.has?.(id));
}

function compareCandidateScore(a, b) {
  const forceA = a.forced === true;
  const forceB = b.forced === true;
  if (forceA !== forceB) return forceA ? -1 : 1;
  return (toFinite(b.entry?.score, 0) - toFinite(a.entry?.score, 0))
    || (toFinite(a.entry?.id, 0) - toFinite(b.entry?.id, 0));
}

function temporalScore(wrapped) {
  return clamp01(wrapped?.record?.temporalScore ?? 0);
}

function compareCandidateTemporalScore(a, b) {
  const forceA = a.forced === true;
  const forceB = b.forced === true;
  if (forceA !== forceB) return forceA ? -1 : 1;
  return (temporalScore(b) - temporalScore(a))
    || compareCandidateScore(a, b);
}

const DEBUG_ID_LIMIT = 256;
const DEBUG_TEMPORAL_RECORD_LIMIT = 64;
const MAX_MOTION_ADMISSIONS_PER_WINDOW = 4;
const MAX_EMERGENCY_ADMISSIONS_PER_UPDATE = 2;

function capDebugIds(ids) {
  if (!Array.isArray(ids) || ids.length <= DEBUG_ID_LIMIT) return ids ?? [];
  return ids.slice(0, DEBUG_ID_LIMIT);
}

export class LabelStabilityEngine {
  constructor() {
    this.records = new Map();
    this.visibleOrder = [];
    this._initialized = false;
    this._motionBudgetAt = -Infinity;
    this._motionBudgetCredit = 0;
    this._visibleHighWater = 0;
    this._debug = this._createDebugState();
  }

  reset({ preserveDebug = false } = {}) {
    this.records.clear();
    this.visibleOrder.length = 0;
    this._initialized = false;
    this._motionBudgetAt = -Infinity;
    this._motionBudgetCredit = 0;
    this._visibleHighWater = 0;
    if (!preserveDebug) this._debug = this._createDebugState();
  }

  seedVisible(entries = [], now = this._now()) {
    if (this.visibleOrder.length || this.records.size || !Array.isArray(entries) || !entries.length) return;
    const seen = new Set();
    for (const entry of entries) {
      const id = Number(entry?.id);
      if (!Number.isInteger(id) || id < 0 || seen.has(id)) continue;
      const record = this._touchRecord(id, now);
      record.state = 'visible';
      record.visibleSince = Number.isFinite(record.visibleSince) ? record.visibleSince : now;
      record.lastSeenAt = now;
      record.lastScore = toFinite(entry.score, record.lastScore ?? 0);
      record.lastRect = entryRect(entry) ?? record.lastRect;
      record.exitUntil = -Infinity;
      record.order = this.visibleOrder.length;
      this.visibleOrder.push(id);
      seen.add(id);
    }
    if (seen.size) {
      this._initialized = true;
      this._visibleHighWater = Math.max(this._visibleHighWater, seen.size);
    }
  }

  reconcile(options = {}) {
    const startedAt = this._now();
    const config = options.config ?? {};
    const now = Number.isFinite(options.now) ? Number(options.now) : startedAt;
    const maxVisible = Math.max(0, Math.floor(Number(options.maxVisible) || 0));
    const candidateEntries = Array.isArray(options.candidateEntries) ? options.candidateEntries : [];
    const blockerEntries = Array.isArray(options.blockerEntries) ? options.blockerEntries : [];
    const placeEntries = typeof options.placeEntries === 'function' ? options.placeEntries : null;
    const reason = String(options.reason ?? '');
    const phase = String(options.phase ?? 'full');
    const width = Math.max(1, Number(options.width) || 1);
    const height = Math.max(1, Number(options.height) || 1);
    const immediateExit = options.immediateExit === true;
    const pinnedNodes = new Set(config.pinnedNodes ?? []);
    const stabilityEnabled = config.stabilityEnabled === true;

    if (!placeEntries || maxVisible <= 0) {
      this._finishVisibility([], candidateEntries, now, config, { immediateExit: true });
      this._recordDebugUpdate({
        now,
        reason,
        phase,
        candidateCount: candidateEntries.length,
        blockerCount: blockerEntries.length,
        visible: [],
        entered: [],
        exited: [],
        suppressedByHover: 0,
        admissionBudget: 0,
        durationMs: this._now() - startedAt,
      });
      return [];
    }

    if (!stabilityEnabled) {
      const visible = placeEntries(candidateEntries, blockerEntries);
      const changes = this._finishVisibility(visible, candidateEntries, now, config, { immediateExit: true });
      this._recordDebugUpdate({
        now,
        reason,
        phase,
        candidateCount: candidateEntries.length,
        blockerCount: blockerEntries.length,
        visible,
        entered: changes.entered,
        exited: changes.exited,
        suppressedByHover: 0,
        admissionBudget: maxVisible,
        durationMs: this._now() - startedAt,
      });
      return visible;
    }

    const blockerIds = new Set();
    for (const blocker of blockerEntries) {
      const id = Number(blocker?.id);
      if (Number.isInteger(id) && id >= 0) blockerIds.add(id);
    }

    const candidates = [];
    const candidateById = new Map();
    let suppressedByHover = 0;
    for (const entry of candidateEntries) {
      const id = Number(entry?.id);
      if (!Number.isInteger(id) || id < 0 || candidateById.has(id)) continue;
      const record = this._touchRecord(id, now);
      record.lastSeenAt = now;
      record.lastScore = toFinite(entry.score, record.lastScore ?? 0);
      if (blockerIds.has(id)) {
        record.suppressedUntil = now;
        suppressedByHover += 1;
        continue;
      }
      const wrapped = {
        id,
        entry,
        record,
        forced: isForcedEntry(entry, pinnedNodes),
        score: toFinite(entry.score, 0),
      };
      candidates.push(wrapped);
      candidateById.set(id, wrapped);
    }

    const previousVisibleIds = new Set(this.visibleOrder);
    this._updateTemporalScores(candidates, previousVisibleIds, now, config, {
      width,
      height,
    });
    const coldStart = this._initialized !== true;
    const exitingBlockers = this._collectExitingBlockers(now, candidateById, blockerIds);
    const allBlockers = exitingBlockers.length ? blockerEntries.concat(exitingBlockers) : blockerEntries;
    const retainedEntries = this.visibleOrder
      .map((id) => candidateById.get(id)?.entry)
      .filter(Boolean);
    const retainedPlaceableCount = retainedEntries.length
      ? placeEntries(retainedEntries, allBlockers).length
      : 0;
    const ordered = this._composeOrder({
      candidates,
      candidateById,
      previousVisibleIds,
      now,
      config,
      reason,
      phase,
      maxVisible,
      coldStart,
      retainedPlaceableCount,
    });
    let visible = placeEntries(ordered, allBlockers);
    visible = this._capBoundedAdmissions(
      visible,
      previousVisibleIds,
      candidateById,
      ordered.admissionBudget ?? maxVisible,
      { reason, phase },
    );
    const changes = this._finishVisibility(visible, candidateEntries, now, config, { immediateExit });
    this._initialized = true;
    this._visibleHighWater = Math.max(this._visibleHighWater, visible.length);
    this._consumeMotionBudget(changes.entered, candidateById, {
      config,
      reason,
      phase,
      now,
    });

    this._recordDebugUpdate({
      now,
      reason,
      phase,
      candidateCount: candidateEntries.length,
      blockerCount: blockerEntries.length,
      exitingBlockerCount: exitingBlockers.length,
      visible,
      entered: changes.entered,
      exited: changes.exited,
      suppressedByHover,
      admissionBudget: ordered.admissionBudget ?? 0,
      temporalEligibleCount: ordered.temporalEligibleCount ?? 0,
      temporalReplacementIds: Array.from(ordered.temporalReplacementIds ?? []),
      durationMs: this._now() - startedAt,
    });
    return visible;
  }

  debugSnapshot() {
    return {
      ...this._debug,
      visibleIds: [...this._debug.visibleIds],
      recentUpdates: this._debug.recentUpdates.map((entry) => ({
        ...entry,
        visibleIds: [...entry.visibleIds],
        enteredIds: [...entry.enteredIds],
        exitedIds: [...entry.exitedIds],
        temporalReplacementIds: [...entry.temporalReplacementIds],
      })),
      recordCount: this.records.size,
      stateCounts: this._countStates(),
      topTemporalRecords: Array.from(this.records.values())
        .sort((a, b) => (
          toFinite(b.temporalScore, 0) - toFinite(a.temporalScore, 0)
          || toFinite(b.instantScore, 0) - toFinite(a.instantScore, 0)
          || a.id - b.id
        ))
        .slice(0, DEBUG_TEMPORAL_RECORD_LIMIT)
        .map((record) => ({
          id: record.id,
          state: record.state,
          temporalScore: toFinite(record.temporalScore, 0),
          instantScore: toFinite(record.instantScore, 0),
        })),
    };
  }

  resetDebug() {
    this._debug = this._createDebugState();
  }

  minimumVisibleFloor(maxVisible) {
    const limit = Math.max(0, Math.floor(Number(maxVisible) || 0));
    if (limit <= 0) return 0;
    return Math.min(
      limit,
      Math.max(
        this._visibleHighWater >= 8 ? Math.min(8, limit) : 0,
        Math.ceil(this._visibleHighWater * 0.5),
      ),
    );
  }

  _composeOrder({
    candidates,
    candidateById,
    previousVisibleIds,
    now,
    config,
    reason,
    phase,
    maxVisible,
    coldStart,
    retainedPlaceableCount,
  }) {
    const retained = [];
    const fresh = [];
    const recent = [];
    for (const id of this.visibleOrder) {
      const wrapped = candidateById.get(id);
      if (wrapped) retained.push(wrapped);
    }
    for (const wrapped of candidates) {
      if (previousVisibleIds.has(wrapped.id)) continue;
      if (wrapped.record.state === 'exiting') recent.push(wrapped);
      else fresh.push(wrapped);
    }
    fresh.sort(compareCandidateScore);
    recent.sort(compareCandidateScore);

    const forcedRetained = retained.filter((entry) => entry.forced);
    const normalRetained = retained.filter((entry) => !entry.forced);
    const forcedFresh = fresh.filter((entry) => entry.forced);
    const normalFresh = fresh.filter((entry) => !entry.forced);
    const forcedRecent = recent.filter((entry) => entry.forced);
    const normalRecent = recent.filter((entry) => !entry.forced);
    let admissionBudget = this._resolveAdmissionBudget({
      config,
      reason,
      phase,
      maxVisible,
      coldStart,
      now,
      retainedCount: retained.length,
    });
    const softLayoutReason = this._isSoftLayoutUpdate(reason);
    const preserveSoftLayout = config.stabilityPreserveLayoutMembership !== false;
    if (
      this._isAdmissionLimitedUpdate(String(reason ?? ''), String(phase ?? ''))
      && (!softLayoutReason || !preserveSoftLayout)
    ) {
      const visibleFloor = this.minimumVisibleFloor(maxVisible);
      const floorDeficit = Math.max(0, visibleFloor - retainedPlaceableCount);
      admissionBudget = Math.max(
        admissionBudget,
        Math.min(MAX_EMERGENCY_ADMISSIONS_PER_UPDATE, floorDeficit),
      );
    }

    const stableUpdate = phase === 'reproject'
      ? (!softLayoutReason || preserveSoftLayout)
      : (
        reason === 'motion-pool-refresh'
        || reason === 'transition-pool-refill'
        || (softLayoutReason && preserveSoftLayout)
      );
    if (stableUpdate) {
      const availableFresh = normalFresh
        .concat(normalRecent)
        .filter((wrapped) => this._isEntryWarm(wrapped.record, now, config, {
          coldStart,
          phase,
          reason,
          // Retained entries are always placed first, so admitting a bounded
          // reserve candidate here can only fill a real collision/view vacancy.
          hasVacancy: true,
        }))
        .sort(compareCandidateTemporalScore);
      if (admissionBudget <= 0) availableFresh.length = 0;
      const replacementIds = new Set();
      const replacementChallengers = [];
      const saturatedFloor = Math.max(1, Math.ceil(this._visibleHighWater * 0.9));
      if (
        phase === 'reproject'
        && admissionBudget > 0
        && normalRetained.length >= saturatedFloor
        && availableFresh.length
      ) {
        const weakest = [...normalRetained].sort((a, b) => (
          (temporalScore(a) - temporalScore(b))
          || (a.score - b.score)
          || (b.id - a.id)
        ));
        const replacementLimit = Math.min(admissionBudget, weakest.length);
        const temporalMargin = Math.max(0, Number(config.stabilityTemporalHysteresis) || 0);
        const retainedMultiplier = Math.max(1, Number(config.stabilityMotionHysteresis) || 1);
        for (const challenger of availableFresh) {
          if (replacementChallengers.length >= replacementLimit) break;
          const retainedCandidate = weakest[replacementChallengers.length];
          if (!retainedCandidate) break;
          const retainedThreshold = temporalScore(retainedCandidate) * retainedMultiplier + temporalMargin;
          if (temporalScore(challenger) < retainedThreshold) break;
          replacementIds.add(retainedCandidate.id);
          replacementChallengers.push(challenger);
        }
      }
      const replacementChallengerIds = new Set(replacementChallengers.map((wrapped) => wrapped.id));
      const retainedKept = normalRetained.filter((wrapped) => !replacementIds.has(wrapped.id));
      const retainedReplaced = normalRetained.filter((wrapped) => replacementIds.has(wrapped.id));
      const vacancyFresh = availableFresh.filter((wrapped) => !replacementChallengerIds.has(wrapped.id));
      const ordered = []
        .concat(forcedRetained)
        .concat(retainedKept)
        .concat(forcedFresh)
        .concat(forcedRecent)
        .concat(replacementChallengers)
        .concat(retainedReplaced)
        .concat(vacancyFresh)
        .map((wrapped) => wrapped.entry);
      ordered.admissionBudget = admissionBudget;
      ordered.replacementIds = replacementIds;
      ordered.replacementChallengerIds = replacementChallengerIds;
      ordered.temporalEligibleCount = replacementChallengers.length;
      ordered.temporalReplacementIds = replacementIds;
      return ordered;
    }

    const hysteresis = this._resolveHysteresis(config, reason, phase);
    const weakestRetainedScore = normalRetained.reduce((min, wrapped) => (
      Math.min(min, Math.max(0, toFinite(wrapped.entry?.score, 0)))
    ), Number.POSITIVE_INFINITY);
    const hasVacancy = retained.length < maxVisible;
    const challengers = [];
    const fillers = [];
    const admissionLimited = this._isAdmissionLimitedUpdate(String(reason ?? ''), String(phase ?? ''));
    const candidateAttemptLimit = admissionLimited
      ? (admissionBudget > 0 ? candidates.length : 0)
      : candidates.length;
    let attempted = 0;
    const canAttempt = () => attempted < candidateAttemptLimit;
    const recordAttempt = () => { attempted += 1; };
    const considerFresh = (wrapped) => {
      if (!wrapped) return;
      if (!this._isEntryWarm(wrapped.record, now, config, { coldStart, phase, reason, hasVacancy })) return;
      const clearsHysteresis = !Number.isFinite(weakestRetainedScore)
        || weakestRetainedScore <= 0
        || wrapped.score >= weakestRetainedScore * hysteresis;
      if (clearsHysteresis && canAttempt()) {
        challengers.push(wrapped);
        recordAttempt();
      } else if ((hasVacancy || coldStart) && canAttempt()) {
        fillers.push(wrapped);
        recordAttempt();
      }
    };

    for (const wrapped of forcedFresh) {
      challengers.push(wrapped);
    }
    for (const wrapped of forcedRecent) {
      challengers.push(wrapped);
    }
    for (const wrapped of normalRecent) considerFresh(wrapped);
    for (const wrapped of normalFresh) considerFresh(wrapped);

    const ordered = []
      .concat(forcedRetained)
      .concat(challengers)
      .concat(normalRetained)
      .concat(fillers)
      .map((wrapped) => wrapped.entry);
    ordered.admissionBudget = admissionBudget;
    return ordered;
  }

  _resolveAdmissionBudget({ config, reason, phase, maxVisible, coldStart, now }) {
    if (maxVisible <= 0) return 0;
    if (coldStart) {
      this._resetMotionBudget(now, config, maxVisible);
      return maxVisible;
    }
    const value = String(reason ?? '');
    // Reprojection also runs for GPU readback delivery, camera inertia, and
    // post-gesture settling. Only an explicitly active camera gesture may
    // spend the progressive replacement budget; every other reproject keeps
    // the current membership intact.
    if (phase === 'reproject' && value !== 'camera-motion') {
      return 0;
    }
    if (this._isSoftLayoutUpdate(value)) {
      return 0;
    }
    if (this._isRateLimitedUpdate(value, phase)) {
      return this._refreshMotionBudget(now, config, maxVisible);
    }
    this._resetMotionBudget(now, config, maxVisible);
    return maxVisible;
  }

  _isRateLimitedUpdate(reason, phase) {
    return phase === 'reproject'
      || reason === 'motion-pool-refresh'
      || reason === 'transition-pool-refill'
      || reason === 'view-settled';
  }

  _isAdmissionLimitedUpdate(reason, phase) {
    return this._isRateLimitedUpdate(reason, phase) || this._isSoftLayoutUpdate(reason);
  }

  _isSoftLayoutUpdate(reason) {
    const value = String(reason ?? '');
    return value === 'layout-update'
      || value === 'delegate-snapshot'
      || value === 'delegate-sparse-position'
      || (value.startsWith('delegate-') && value.endsWith('-readback-cache'));
  }

  _motionAdmissionsPerWindow(config, maxVisible) {
    const ratio = clamp01(config.stabilityMotionReplacementRatio ?? 0);
    if (ratio <= 0 || maxVisible <= 0) return 0;
    return Math.max(1, Math.min(
      MAX_MOTION_ADMISSIONS_PER_WINDOW,
      Math.ceil(maxVisible * ratio),
    ));
  }

  _updateTemporalScores(candidates, previousVisibleIds, now, config, { width, height }) {
    const halfLifeMs = Math.max(100, Number(config.stabilityScoreHalfLifeMs) || 1200);
    let minLogScore = Number.POSITIVE_INFINITY;
    let maxLogScore = Number.NEGATIVE_INFINITY;
    for (const wrapped of candidates) {
      const logScore = Math.log1p(Math.max(0, toFinite(wrapped.score, 0)));
      wrapped.logScore = logScore;
      minLogScore = Math.min(minLogScore, logScore);
      maxLogScore = Math.max(maxLogScore, logScore);
    }
    const scoreRange = maxLogScore - minLogScore;
    const seen = new Set();
    for (const wrapped of candidates) {
      const record = wrapped.record;
      const rawRankScore = scoreRange > 1e-9
        ? (wrapped.logScore - minLogScore) / scoreRange
        : 0.5;
      const x = Number(wrapped.entry?.x);
      const y = Number(wrapped.entry?.y);
      const nx = Number.isFinite(x) ? ((x / width) * 2 - 1) : 2;
      const ny = Number.isFinite(y) ? ((y / height) * 2 - 1) : 2;
      const centerScore = clamp01(1 - Math.hypot(nx, ny) / Math.SQRT2);
      const target = wrapped.forced === true
        ? 1
        : clamp01(rawRankScore * 0.75 + centerScore * 0.25);
      this._approachTemporalTarget(record, target, now, halfLifeMs, {
        initialScale: previousVisibleIds.has(wrapped.id) ? 1 : 0.15,
      });
      seen.add(wrapped.id);
    }
    for (const record of this.records.values()) {
      if (seen.has(record.id)) continue;
      this._approachTemporalTarget(record, 0, now, halfLifeMs, { initialScale: 0 });
    }
  }

  _approachTemporalTarget(record, target, now, halfLifeMs, { initialScale = 0 } = {}) {
    if (!record) return;
    const nextTarget = clamp01(target);
    if (!Number.isFinite(record.temporalScoreAt)) {
      record.temporalScore = nextTarget * clamp01(initialScale);
      record.temporalScoreAt = now;
      record.instantScore = nextTarget;
      return;
    }
    const elapsed = Math.max(0, now - record.temporalScoreAt);
    const alpha = elapsed > 0 ? 1 - Math.pow(0.5, elapsed / halfLifeMs) : 0;
    record.temporalScore = clamp01(
      toFinite(record.temporalScore, 0) + (nextTarget - toFinite(record.temporalScore, 0)) * alpha,
    );
    record.temporalScoreAt = now;
    record.instantScore = nextTarget;
  }

  _motionWindowMs(config) {
    const refreshMs = Math.max(0, Number(config.stabilityMotionRefreshMs) || 0);
    const refillMs = Math.max(0, Number(config.stabilityTransitionPoolRefillMs) || 0);
    return Math.max(50, refreshMs || refillMs || 120);
  }

  _resetMotionBudget(now, config, maxVisible) {
    this._motionBudgetAt = Number.isFinite(now) ? Number(now) : this._now();
    this._motionBudgetCredit = this._motionAdmissionsPerWindow(config, maxVisible);
  }

  _refreshMotionBudget(now, config, maxVisible) {
    const perWindow = this._motionAdmissionsPerWindow(config, maxVisible);
    if (perWindow <= 0) {
      this._motionBudgetAt = now;
      this._motionBudgetCredit = 0;
      return 0;
    }
    if (!Number.isFinite(this._motionBudgetAt)) {
      this._motionBudgetAt = now;
      this._motionBudgetCredit = perWindow;
      return perWindow;
    }
    const windowMs = this._motionWindowMs(config);
    const elapsed = Math.max(0, now - this._motionBudgetAt);
    const windows = Math.floor(elapsed / windowMs);
    if (windows > 0) {
      this._motionBudgetAt += windows * windowMs;
      this._motionBudgetCredit = Math.min(
        perWindow,
        this._motionBudgetCredit + windows * perWindow,
      );
    }
    return Math.max(0, Math.floor(this._motionBudgetCredit));
  }

  _consumeMotionBudget(enteredIds, candidateById, { config, reason, phase, now }) {
    if (!this._isRateLimitedUpdate(String(reason ?? ''), String(phase ?? ''))) return;
    let consumed = 0;
    for (const id of enteredIds) {
      if (candidateById.get(id)?.forced === true) continue;
      consumed += 1;
    }
    if (consumed > 0) {
      this._motionBudgetCredit = Math.max(0, this._motionBudgetCredit - consumed);
      if (this._motionBudgetCredit === 0) {
        this._motionBudgetAt = Number.isFinite(now) ? Number(now) : this._now();
      }
    }
  }

  _capBoundedAdmissions(visible, previousVisibleIds, candidateById, admissionBudget, { reason, phase }) {
    if (!this._isAdmissionLimitedUpdate(String(reason ?? ''), String(phase ?? ''))) return visible;
    const budget = Math.max(0, Math.floor(Number(admissionBudget) || 0));
    let ordinaryEntered = 0;
    return visible.filter((entry) => {
      const id = Number(entry?.id);
      if (!Number.isInteger(id) || id < 0) return false;
      if (previousVisibleIds.has(id) || candidateById.get(id)?.forced === true) return true;
      if (ordinaryEntered >= budget) return false;
      ordinaryEntered += 1;
      return true;
    });
  }

  _resolveHysteresis(config, reason, phase) {
    const motion = reason === 'motion-pool-refresh'
      || reason === 'transition-pool-refill'
      || phase === 'reproject';
    const value = motion ? config.stabilityMotionHysteresis : config.stabilityEnterHysteresis;
    return Math.max(1, Number(value) || 1);
  }

  _isEntryWarm(record, now, config, { coldStart = false, phase = 'full', reason = '', hasVacancy = false } = {}) {
    if (!record) return false;
    if (record.state === 'visible') return true;
    if (coldStart) return true;
    if (toFinite(record.reenterAfter, -Infinity) > now) return false;
    const settled = phase !== 'reproject'
      && reason !== 'motion-pool-refresh'
      && reason !== 'transition-pool-refill'
      && reason !== 'layout-update';
    if (settled) return true;
    if (hasVacancy) return true;
    const fadeMs = Math.max(0, Number(config.stabilityFadeMs) || 0);
    const warmMs = Math.min(120, Math.max(0, fadeMs * 0.5));
    return now - toFinite(record.placeableSince, now) >= warmMs;
  }

  _touchRecord(id, now) {
    let record = this.records.get(id);
    if (!record) {
      record = {
        id,
        state: 'warming',
        visibleSince: -Infinity,
        lastSeenAt: now,
        placeableSince: now,
        lastScore: 0,
        temporalScore: 0,
        temporalScoreAt: Number.NaN,
        instantScore: 0,
        lastRect: null,
        exitUntil: -Infinity,
        reenterAfter: -Infinity,
        lastExitedAt: -Infinity,
        order: Number.POSITIVE_INFINITY,
      };
      this.records.set(id, record);
    }
    if (record.state === 'hidden') {
      record.state = 'warming';
      record.placeableSince = now;
    }
    return record;
  }

  _collectExitingBlockers(now, candidateById, blockerIds) {
    const blockers = [];
    for (const record of this.records.values()) {
      if (record.state !== 'exiting') continue;
      if (record.exitUntil <= now) {
        record.state = 'hidden';
        continue;
      }
      if (blockerIds.has(record.id)) continue;
      const blocker = makeBlockerFromRecord(record);
      if (blocker) blockers.push(blocker);
    }
    return blockers;
  }

  _finishVisibility(visible, candidateEntries, now, config, { immediateExit = false } = {}) {
    const nextVisibleIds = new Set();
    const previousVisibleIds = new Set(this.visibleOrder);
    const entered = [];
    const exited = [];
    const fadeMs = Math.max(0, Number(config.stabilityFadeMs) || 0);
    const exitGraceMs = Math.max(0, Number(config.stabilityExitGraceMs) || 0);
    this.visibleOrder.length = 0;

    for (let i = 0; i < visible.length; i += 1) {
      const entry = visible[i];
      const id = Number(entry?.id);
      if (!Number.isInteger(id) || id < 0 || nextVisibleIds.has(id)) continue;
      const record = this._touchRecord(id, now);
      const wasVisible = record.state === 'visible' && previousVisibleIds.has(id);
      record.state = 'visible';
      record.visibleSince = wasVisible ? record.visibleSince : now;
      record.lastSeenAt = now;
      record.lastScore = toFinite(entry.score, record.lastScore ?? 0);
      record.lastRect = entryRect(entry) ?? record.lastRect;
      record.exitUntil = -Infinity;
      record.reenterAfter = -Infinity;
      record.order = this.visibleOrder.length;
      nextVisibleIds.add(id);
      this.visibleOrder.push(id);
      if (!previousVisibleIds.has(id)) entered.push(id);
    }

    for (const id of previousVisibleIds) {
      if (nextVisibleIds.has(id)) continue;
      const record = this.records.get(id);
      if (!record) continue;
      exited.push(id);
      record.lastExitedAt = now;
      if (immediateExit || fadeMs <= 0 || !record.lastRect) {
        record.state = 'hidden';
        record.exitUntil = -Infinity;
        record.reenterAfter = immediateExit ? -Infinity : now + exitGraceMs;
      } else {
        record.state = 'exiting';
        record.exitUntil = now + fadeMs;
        record.reenterAfter = now + exitGraceMs;
      }
    }

    const seenIds = new Set();
    for (const entry of candidateEntries) {
      const id = Number(entry?.id);
      if (Number.isInteger(id) && id >= 0) seenIds.add(id);
    }
    for (const [id, record] of this.records) {
      if (nextVisibleIds.has(id)) continue;
      if (record.state === 'exiting' && record.exitUntil > now) continue;
      if (seenIds.has(id)) {
        if (record.state !== 'warming') {
          record.state = 'warming';
          record.placeableSince = now;
        }
        continue;
      }
      if (record.state === 'exiting' && record.exitUntil <= now) record.state = 'hidden';
    }
    this._pruneRecords(now, config);
    return { entered, exited };
  }

  _pruneRecords(now, config) {
    const maxVisible = Math.max(0, Math.floor(Number(config.maxVisible) || 0));
    const maxAge = Math.max(
      Number(config.stabilityExitGraceMs) || 0,
      Number(config.stabilityFadeMs) || 0,
      Number(config.stabilityInteractionHoldMs) || 0,
      500,
    ) + 1000;
    for (const [id, record] of this.records) {
      if (record.state === 'visible' || record.state === 'exiting') continue;
      if (now - toFinite(record.lastSeenAt, now) > maxAge) this.records.delete(id);
    }
    const maxRecords = Math.max(256, maxVisible * 6);
    if (this.records.size <= maxRecords) return;
    const ordered = Array.from(this.records.values()).sort((a, b) => {
      const stateA = a.state === 'visible' ? 0 : (a.state === 'exiting' ? 1 : 2);
      const stateB = b.state === 'visible' ? 0 : (b.state === 'exiting' ? 1 : 2);
      return (stateA - stateB) || (toFinite(b.lastSeenAt, 0) - toFinite(a.lastSeenAt, 0));
    });
    this.records.clear();
    for (let i = 0; i < Math.min(maxRecords, ordered.length); i += 1) {
      this.records.set(ordered[i].id, ordered[i]);
    }
  }

  _recordDebugUpdate({
    now,
    reason,
    phase,
    candidateCount,
    blockerCount,
    exitingBlockerCount = 0,
    visible,
    entered,
    exited,
    suppressedByHover,
    admissionBudget,
    temporalEligibleCount = 0,
    temporalReplacementIds = [],
    durationMs,
  }) {
    const allVisibleIds = visible.map((entry) => Number(entry.id)).filter((id) => Number.isInteger(id) && id >= 0);
    const visibleIds = capDebugIds(allVisibleIds);
    const enteredIds = capDebugIds(entered);
    const exitedIds = capDebugIds(exited);
    const update = {
      now,
      reason,
      phase,
      candidateCount,
      blockerCount,
      exitingBlockerCount,
      visibleCount: allVisibleIds.length,
      visibleIds,
      visibleIdsTruncated: visibleIds.length !== allVisibleIds.length,
      enteredIds,
      exitedIds,
      enteredIdsTruncated: enteredIds.length !== entered.length,
      exitedIdsTruncated: exitedIds.length !== exited.length,
      churn: entered.length + exited.length,
      suppressedByHover,
      admissionBudget,
      temporalEligibleCount,
      temporalReplacementIds: capDebugIds(temporalReplacementIds),
      durationMs: Number.isFinite(durationMs) ? durationMs : 0,
    };
    this._debug.updateCount += 1;
    if (phase === 'full') this._debug.fullReconcileCount += 1;
    if (phase === 'reproject') this._debug.reprojectReconcileCount += 1;
    if (reason === 'motion-pool-refresh' && phase === 'full') this._debug.motionRefreshCount += 1;
    if (reason === 'transition-pool-refill' && phase === 'full') this._debug.transitionRefillCount += 1;
    this._debug.totalEntered += entered.length;
    this._debug.totalExited += exited.length;
    this._debug.totalChurn += update.churn;
    this._debug.totalTemporalReplacements += update.temporalReplacementIds.length;
    this._debug.lastReason = reason;
    this._debug.lastPhase = phase;
    this._debug.lastDurationMs = update.durationMs;
    this._debug.maxDurationMs = Math.max(this._debug.maxDurationMs, update.durationMs);
    this._debug.visibleIds = visibleIds;
    this._debug.recentUpdates.push(update);
    if (this._debug.recentUpdates.length > 120) this._debug.recentUpdates.shift();
  }

  _countStates() {
    const counts = { hidden: 0, warming: 0, visible: 0, exiting: 0 };
    for (const record of this.records.values()) {
      if (Object.prototype.hasOwnProperty.call(counts, record.state)) counts[record.state] += 1;
    }
    return counts;
  }

  _createDebugState() {
    return {
      updateCount: 0,
      totalEntered: 0,
      totalExited: 0,
      totalChurn: 0,
      totalTemporalReplacements: 0,
      visibleIds: [],
      recentUpdates: [],
      fullReconcileCount: 0,
      reprojectReconcileCount: 0,
      motionRefreshCount: 0,
      transitionRefillCount: 0,
      lastReason: '',
      lastPhase: '',
      lastDurationMs: 0,
      maxDurationMs: 0,
    };
  }

  _now() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now();
    return Date.now();
  }
}

export default LabelStabilityEngine;
