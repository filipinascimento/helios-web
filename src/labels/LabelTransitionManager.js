import { labelHandleKey, normalizeLabelHandle } from './labelTypes.js';
import { isLabelOffsetSettled } from './LabelPlacementTracker.js';

const DEFAULTS = Object.freeze({
  maxVisible: 120,
  enterDwellMs: 250,
  evidenceGraceMs: 500,
  exitDwellMs: 350,
  minVisibleLifetimeMs: 500,
  maxStickMs: 2000,
  forceMaxStick: true,
  forceCanonicalAdoption: false,
  allowSoftMembershipActions: true,
  allowTargetShortfallExits: true,
  reentryCooldownMs: 1000,
  retentionMarginBands: 4,
  replacementRatePerSecond: 24,
  replacementBurst: 6,
  initialReplacementTokens: null,
  vacancyFillRatePerSecond: 24,
  vacancyBurst: 6,
  initialVacancyTokens: null,
  rebaseTokensOnBacklog: false,
  continuousReplacementService: false,
  spatiallyDrivenService: false,
  replacementServiceCatchUp: true,
  replacementServiceWindowMs: 0,
  maxReplacementBlockersPerAction: 3,
  maxReplacementSearchProposals: 120,
  maxVacancySearchProposals: 120,
  placementRetryMs: 600,
  fadeDurationMs: 180,
  maxTrackedObservations: null,
  maxEvidenceEntries: null,
  maxRecentExitEntries: null,
  maxEntering: null,
  maxExiting: null,
  maxResidents: null,
});

export const RELIABLE_HARD_INVALID_REASONS = Object.freeze(new Set([
  'deleted',
  'identity-epoch-invalid',
  'filtered-out',
  'inactive',
  'missing-label',
  'non-finite-projection',
  'behind-camera',
  'well-outside-viewport',
]));

const GEOMETRIC_HARD_INVALID_REASONS = Object.freeze(new Set([
  'non-finite-projection',
  'behind-camera',
  'well-outside-viewport',
]));

function finiteNonNegative(value, fallback) {
  return Number.isFinite(value) && value >= 0 ? Number(value) : fallback;
}

function positiveInteger(value, fallback) {
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function cloneOffset(offset, fallbackX = 0, fallbackY = 0) {
  if (Array.isArray(offset) || ArrayBuffer.isView(offset)) {
    return {
      x: Number.isFinite(offset[0]) ? Number(offset[0]) : fallbackX,
      y: Number.isFinite(offset[1]) ? Number(offset[1]) : fallbackY,
    };
  }
  return {
    x: Number.isFinite(offset?.x) ? Number(offset.x) : fallbackX,
    y: Number.isFinite(offset?.y) ? Number(offset.y) : fallbackY,
  };
}

function cloneRect(rect) {
  if (!rect) return null;
  if (Array.isArray(rect) || ArrayBuffer.isView(rect)) {
    if (rect.length < 4) return null;
    const [x, y, width, height] = rect;
    if (![x, y, width, height].every(Number.isFinite)) return null;
    return { x: Number(x), y: Number(y), width: Number(width), height: Number(height) };
  }
  const x = Number.isFinite(rect.x) ? rect.x : rect.left;
  const y = Number.isFinite(rect.y) ? rect.y : rect.top;
  const width = Number.isFinite(rect.width)
    ? rect.width
    : Number.isFinite(rect.right) && Number.isFinite(x)
      ? rect.right - x
      : NaN;
  const height = Number.isFinite(rect.height)
    ? rect.height
    : Number.isFinite(rect.bottom) && Number.isFinite(y)
      ? rect.bottom - y
      : NaN;
  if (![x, y, width, height].every(Number.isFinite)) return null;
  return { x: Number(x), y: Number(y), width: Number(width), height: Number(height) };
}

function utilityBand(value, fallback = 0) {
  const candidates = [
    value?.utilityBand,
    value?.scoreBand,
    value?.priorityBand,
    value?.semanticBand,
    value?.score,
  ];
  for (const candidate of candidates) {
    if (Number.isFinite(candidate)) return Number(candidate);
  }
  return fallback;
}

function normalizeTargetEntries(target, limit) {
  const entries = [];
  const seen = new Set();
  const rawEntries = Array.isArray(target?.entries) ? target.entries : null;
  const ids = target?.handles ?? target?.ids ?? [];
  const count = Math.min(
    limit,
    rawEntries ? rawEntries.length : Number.isFinite(target?.count) ? target.count : ids.length,
  );

  for (let index = 0; index < count; index += 1) {
    const raw = rawEntries ? rawEntries[index] : null;
    const rawIdentityEpoch = raw?.identityEpoch
      ?? target?.identityEpochs?.[index]
      ?? target?.identityEpoch
      ?? 0;
    const rawId = raw?.handle ?? raw?.id ?? ids[index];
    const handle = normalizeLabelHandle(rawId, rawIdentityEpoch);
    if (!handle) continue;
    const key = labelHandleKey(handle);
    if (seen.has(key)) continue;
    seen.add(key);

    const offset = cloneOffset(
      raw?.offset,
      raw?.offsetX ?? target?.offsets?.[index * 2] ?? 0,
      raw?.offsetY ?? target?.offsets?.[index * 2 + 1] ?? 0,
    );
    const rect = cloneRect(raw?.rect ?? raw?.rectangle ?? (
      target?.rectangles
        ? [
            target.rectangles[index * 4],
            target.rectangles[index * 4 + 1],
            target.rectangles[index * 4 + 2],
            target.rectangles[index * 4 + 3],
          ]
        : null
    ));
    const fallbackUtility = count - index;
    const normalized = {
      ...(raw ?? {}),
      handle,
      key,
      id: handle.id,
      identityEpoch: handle.identityEpoch,
      targetIndex: index,
      utilityBand: utilityBand(raw, Number.isFinite(target?.utilityBands?.[index])
        ? Number(target.utilityBands[index])
        : fallbackUtility),
      packedPriority: raw?.packedPriority ?? target?.packedPriorities?.[index] ?? null,
      slot: raw?.slot ?? target?.slots?.[index] ?? null,
      offset,
      rect,
    };
    entries.push(normalized);
  }
  return entries;
}

function toObservationArray(observations) {
  const source = observations?.displayedObservations ?? observations ?? [];
  if (Array.isArray(source)) return source;
  if (source instanceof Map) return [...source.values()];
  if (source && typeof source === 'object') return Object.values(source);
  return [];
}

function normalizeObservationMap(observations, limit) {
  const result = new Map();
  for (const observation of toObservationArray(observations)) {
    if (!observation || result.size >= limit) break;
    const rawHandle = observation.handle ?? observation.id;
    if (rawHandle == null) continue;
    const handle = normalizeLabelHandle(rawHandle, observation.identityEpoch ?? 0);
    if (!handle) continue;
    result.set(labelHandleKey(handle), { ...observation, handle });
  }
  return result;
}

function normalizeHardReason(reason) {
  if (typeof reason !== 'string') return null;
  const normalized = reason.trim().toLowerCase().replaceAll('_', '-');
  return RELIABLE_HARD_INVALID_REASONS.has(normalized) ? normalized : null;
}

/**
 * Returns a reason only for structural or deliberately conservative facts.
 * Approximate occlusion, marginal size, ordinary viewport crossing, and score
 * loss are intentionally ignored here.
 */
export function getReliableHardInvalidReason(observation) {
  if (!observation) return null;
  const flags = observation.validityFlags && typeof observation.validityFlags === 'object'
    ? observation.validityFlags
    : observation;

  if (flags.deleted === true) return 'deleted';
  if (flags.identityEpochValid === false || flags.identityValid === false) {
    return 'identity-epoch-invalid';
  }
  if (flags.filteredOut === true) return 'filtered-out';
  if (flags.active === false || flags.inActiveRenderNetwork === false) return 'inactive';
  if (flags.hasLabel === false || flags.labelMissing === true || flags.labelText === '') {
    return 'missing-label';
  }
  if (flags.projectionFinite === false) return 'non-finite-projection';
  if (flags.projection && (
    !Number.isFinite(flags.projection.x) || !Number.isFinite(flags.projection.y)
  )) {
    return 'non-finite-projection';
  }
  if (flags.clearlyBehindCamera === true || flags.behindCamera === true) return 'behind-camera';
  if (flags.wellOutsideViewport === true || flags.outsideOverscan === true) {
    return 'well-outside-viewport';
  }
  if (observation.hardInvalid === true) {
    return normalizeHardReason(observation.hardInvalidReason ?? observation.reason);
  }
  return null;
}

function refillBucket(bucket, now, rate, burst) {
  if (bucket.lastRefillAt == null) {
    return { tokens: Math.min(burst, bucket.tokens), lastRefillAt: now };
  }
  const elapsedMs = Math.max(0, now - bucket.lastRefillAt);
  return {
    tokens: Math.min(burst, bucket.tokens + (elapsedMs * rate) / 1000),
    lastRefillAt: now,
  };
}

function nextTokenAt(bucket, now, rate) {
  if (bucket.tokens >= 1 - 1e-9) return now;
  if (!(rate > 0)) return Number.POSITIVE_INFINITY;
  return now + ((1 - bucket.tokens) * 1000) / rate;
}

function tokenOrdinalDueAt(bucket, now, rate, ordinal) {
  const required = Math.max(1, Math.floor(ordinal));
  if (bucket.tokens + 1e-9 < required) return nextTokenAt(bucket, now, rate);
  if (!(rate > 0)) return now;
  return now - (Math.max(0, bucket.tokens - required) * 1000) / rate;
}

function continuousServiceBudget(
  state,
  now,
  ratePerSecond,
  burst,
  backlogActive,
  catchUp = true,
  serviceWindowMs = 0,
) {
  if (!backlogActive) {
    return {
      bucket: { tokens: 0, lastRefillAt: now },
      service: { nextAt: null, ratePerSecond },
    };
  }
  let nextAt = Number.isFinite(state?.nextAt) ? state.nextAt : now;
  const priorRate = Number(state?.ratePerSecond);
  if (nextAt > now && priorRate > 0 && ratePerSecond > 0 && priorRate !== ratePerSecond) {
    const remainingServiceFraction = ((nextAt - now) * priorRate) / 1000;
    nextAt = now + (remainingServiceFraction * 1000) / ratePerSecond;
  }
  let tokens;
  if (!(ratePerSecond > 0)) {
    tokens = nextAt <= now ? 1 : 0;
  } else if (nextAt <= now) {
    tokens = catchUp
      ? Math.min(burst, 1 + ((now - nextAt) * ratePerSecond) / 1000)
      : Math.min(
          burst,
          Math.max(1, Math.ceil((ratePerSecond * serviceWindowMs) / 1000)),
        );
  } else {
    tokens = Math.max(0, 1 - ((nextAt - now) * ratePerSecond) / 1000);
  }
  return {
    bucket: { tokens, lastRefillAt: now },
    service: { nextAt, ratePerSecond },
  };
}

function candidateAdmissionDueAt({
  key,
  evidence,
  now,
  config,
  recentExitAt,
  placementRejectedAt,
}) {
  let dueAt = (evidence.get(key)?.targetEnteredAt ?? now) + config.enterDwellMs;
  const exitedAt = recentExitAt.get(key);
  if (Number.isFinite(exitedAt) && config.forceCanonicalAdoption !== true) {
    dueAt = Math.max(dueAt, exitedAt + config.reentryCooldownMs);
  }
  const rejectedAt = placementRejectedAt.get(key);
  if (Number.isFinite(rejectedAt)) dueAt = Math.max(dueAt, rejectedAt + config.placementRetryMs);
  return dueAt;
}

function replacementEligibilityDueAt({ challenger, incumbent, evidence, now, config }) {
  const enteredAt = evidence.get(challenger.key)?.targetEnteredAt ?? now;
  const disagreementSince = incumbent.disagreementSince ?? now;
  const improvement = retentionImprovement(challenger, incumbent);
  let materialDueAt = Number.POSITIVE_INFINITY;
  const minimumMaterialImprovement = config.forceMaxStick
    ? 0
    : config.retentionMarginBands;
  if (improvement > minimumMaterialImprovement) {
    const marginAgeMs = config.forceMaxStick && config.retentionMarginBands > 0
      ? config.maxStickMs * Math.max(0, 1 - improvement / config.retentionMarginBands)
      : 0;
    materialDueAt = Math.max(
      disagreementSince + config.exitDwellMs,
      incumbent.admittedAt + config.minVisibleLifetimeMs,
      disagreementSince + marginAgeMs,
      enteredAt + marginAgeMs,
    );
  }
  const forcedDueAt = config.forceMaxStick
    ? Math.max(
        disagreementSince + config.exitDwellMs,
        disagreementSince + config.maxStickMs,
        enteredAt + config.maxStickMs,
        incumbent.admittedAt + config.minVisibleLifetimeMs,
      )
    : Number.POSITIVE_INFINITY;
  return Math.min(materialDueAt, forcedDueAt);
}

function compareCandidates(left, right) {
  if (left.utilityBand !== right.utilityBand) return right.utilityBand - left.utilityBand;
  if (typeof left.packedPriority === 'bigint' && typeof right.packedPriority === 'bigint') {
    if (left.packedPriority > right.packedPriority) return -1;
    if (left.packedPriority < right.packedPriority) return 1;
  }
  return left.key.localeCompare(right.key);
}

function compareIncumbents(left, right) {
  if (left.forced !== right.forced) return left.forced ? -1 : 1;
  if (left.disagreementAgeMs !== right.disagreementAgeMs) {
    return right.disagreementAgeMs - left.disagreementAgeMs;
  }
  if (left.state.currentUtilityBand !== right.state.currentUtilityBand) {
    return left.state.currentUtilityBand - right.state.currentUtilityBand;
  }
  return left.state.key.localeCompare(right.state.key);
}

function compareReplacementIncumbents(left, right) {
  if (left.forced !== right.forced) return left.forced ? -1 : 1;
  if (left.pairedDisagreementAgeMs !== right.pairedDisagreementAgeMs) {
    return right.pairedDisagreementAgeMs - left.pairedDisagreementAgeMs;
  }
  if (left.state.currentUtilityBand !== right.state.currentUtilityBand) {
    return left.state.currentUtilityBand - right.state.currentUtilityBand;
  }
  return left.state.key.localeCompare(right.state.key);
}

function retentionImprovement(challenger, incumbent) {
  const challengerSemantic = Number(challenger?.semanticBand);
  const incumbentSemantic = Number(incumbent?.semanticBand);
  const challengerArea = Number(challenger?.areaBand);
  const incumbentArea = Number(incumbent?.areaBand);
  if (
    Number.isFinite(challengerSemantic)
    && Number.isFinite(incumbentSemantic)
    && Number.isFinite(challengerArea)
    && Number.isFinite(incumbentArea)
  ) {
    // Express hysteresis in stable feature-band units instead of packed-score
    // integer units. One semantic band remains dominant; area contributes one
    // unit per quantized band, while visibility/density only break sub-bands.
    const challengerVisibility = Number.isFinite(Number(challenger.visibilityBand))
      ? Number(challenger.visibilityBand)
      : 0;
    const incumbentVisibility = Number.isFinite(Number(incumbent.visibilityBand))
      ? Number(incumbent.visibilityBand)
      : 0;
    const challengerDensity = Number.isFinite(Number(challenger.densityBand))
      ? Number(challenger.densityBand)
      : 0;
    const incumbentDensity = Number.isFinite(Number(incumbent.densityBand))
      ? Number(incumbent.densityBand)
      : 0;
    return (challengerSemantic - incumbentSemantic) * 1024
      + (challengerArea - incumbentArea)
      + (challengerVisibility - incumbentVisibility) / 256
      - (challengerDensity - incumbentDensity) / 256;
  }
  return challenger.utilityBand - incumbent.currentUtilityBand;
}

function exactRetentionRank(entry) {
  const bands = [entry.semanticBand, entry.areaBand, entry.visibilityBand ?? 0, entry.densityBand ?? 0];
  if (!bands.every(value => Number.isInteger(value) && value >= 0 && value <= 255)) return null;
  // Integer bands and powers of two make this exactly equivalent to the
  // pairwise difference above, including visibility/density tie breakers.
  return bands[0] * 1024 + bands[1] + (bands[2] - bands[3]) / 256;
}

function earliestMaterialPair(candidates, residents, config, forcedKeys, now) {
  if (config.forceMaxStick || !Number.isInteger(config.retentionMarginBands)) return null;
  const ranked = [];
  let forced = false;
  for (const state of residents) {
    const rank = exactRetentionRank(state);
    const dueAt = Math.max((state.disagreementSince ?? now) + config.exitDwellMs,
      state.admittedAt + config.minVisibleLifetimeMs);
    if (rank == null || !Number.isFinite(dueAt)) return null;
    ranked.push({ rank, dueAt });
    forced ||= forcedKeys.has(state.key);
  }
  const candidateRanks = candidates.map(candidate => exactRetentionRank(candidate.entry));
  if (candidateRanks.some(rank => rank == null)) return null;
  ranked.sort((a, b) => a.rank - b.rank);
  let earliest = Number.POSITIVE_INFINITY;
  for (const state of ranked) {
    earliest = Math.min(earliest, state.dueAt);
    state.earliestDueAt = earliest;
  }
  let next = Number.POSITIVE_INFINITY;
  for (let i = 0; i < candidates.length; i += 1) {
    const candidate = candidates[i];
    if (forced) next = Math.min(next, Math.max(now, candidate.dueAt));
    // All weaker eligible incumbents form a sorted prefix. Only its earliest
    // deadline matters; scanning every candidate/incumbent pair is redundant.
    const threshold = candidateRanks[i] - config.retentionMarginBands;
    let low = 0, high = ranked.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (ranked[mid].rank < threshold) low = mid + 1;
      else high = mid;
    }
    if (low > 0) next = Math.min(next, Math.max(candidate.dueAt, ranked[low - 1].earliestDueAt));
  }
  return next;
}

function cloneResident(state) {
  return {
    ...state,
    handle: { ...state.handle },
    offset: cloneOffset(state.offset),
    targetOffset: cloneOffset(state.targetOffset),
    offsetVelocity: cloneOffset(state.offsetVelocity),
    rectangle: cloneRect(state.rectangle),
  };
}

function publicResident(state) {
  return cloneResident(state);
}

/**
 * Temporal membership state for canonical labels. This class never computes or
 * mutates the canonical target, never accesses Helios/DOM, and never owns a
 * clock or timer. Every time value must come from Scheduler.now() upstream.
 */
export class LabelTransitionManager {
  constructor(options = {}) {
    const maxVisible = positiveInteger(options.maxVisible, DEFAULTS.maxVisible);
    const maxEntering = positiveInteger(options.maxEntering, maxVisible);
    const maxExiting = positiveInteger(options.maxExiting, maxVisible);
    const reentryCooldownMs = finiteNonNegative(
      options.reentryCooldownMs,
      DEFAULTS.reentryCooldownMs,
    );
    const replacementRatePerSecond = finiteNonNegative(
      options.replacementRatePerSecond,
      DEFAULTS.replacementRatePerSecond,
    );
    const replacementBurst = positiveInteger(
      options.replacementBurst,
      DEFAULTS.replacementBurst,
    );
    const maxReplacementBlockersPerAction = positiveInteger(
      options.maxReplacementBlockersPerAction,
      DEFAULTS.maxReplacementBlockersPerAction,
    );
    const minimumLiveCooldownEntries = Math.ceil(
      replacementBurst + replacementRatePerSecond * reentryCooldownMs / 1000,
    );
    const maxResidents = Math.max(
      maxVisible,
      positiveInteger(options.maxResidents, maxVisible + maxEntering + maxExiting),
    );
    this.config = Object.freeze({
      maxVisible,
      enterDwellMs: finiteNonNegative(options.enterDwellMs, DEFAULTS.enterDwellMs),
      evidenceGraceMs: finiteNonNegative(options.evidenceGraceMs, DEFAULTS.evidenceGraceMs),
      exitDwellMs: finiteNonNegative(options.exitDwellMs, DEFAULTS.exitDwellMs),
      minVisibleLifetimeMs: finiteNonNegative(
        options.minVisibleLifetimeMs,
        DEFAULTS.minVisibleLifetimeMs,
      ),
      maxStickMs: finiteNonNegative(options.maxStickMs, DEFAULTS.maxStickMs),
      forceMaxStick: options.forceMaxStick !== false,
      forceCanonicalAdoption: options.forceCanonicalAdoption === true,
      allowSoftMembershipActions: options.allowSoftMembershipActions !== false,
      allowTargetShortfallExits: options.allowTargetShortfallExits !== false,
      reentryCooldownMs,
      retentionMarginBands: finiteNonNegative(
        options.retentionMarginBands,
        DEFAULTS.retentionMarginBands,
      ),
      replacementRatePerSecond,
      replacementBurst,
      initialReplacementTokens: Math.min(
        replacementBurst,
        finiteNonNegative(options.initialReplacementTokens, replacementBurst),
      ),
      vacancyFillRatePerSecond: finiteNonNegative(
        options.vacancyFillRatePerSecond,
        DEFAULTS.vacancyFillRatePerSecond,
      ),
      vacancyBurst: positiveInteger(options.vacancyBurst, DEFAULTS.vacancyBurst),
      initialVacancyTokens: Math.min(
        positiveInteger(options.vacancyBurst, DEFAULTS.vacancyBurst),
        finiteNonNegative(
          options.initialVacancyTokens,
          positiveInteger(options.vacancyBurst, DEFAULTS.vacancyBurst),
        ),
      ),
      rebaseTokensOnBacklog: options.rebaseTokensOnBacklog === true,
      rebaseReplacementTokensOnBacklog: options.rebaseReplacementTokensOnBacklog == null
        ? options.rebaseTokensOnBacklog === true
        : options.rebaseReplacementTokensOnBacklog === true,
      rebaseVacancyTokensOnBacklog: options.rebaseVacancyTokensOnBacklog == null
        ? options.rebaseTokensOnBacklog === true
        : options.rebaseVacancyTokensOnBacklog === true,
      continuousReplacementService: options.continuousReplacementService === true,
      // Product label fields use spatially driven service: the canonical set
      // difference determines how many actions may start. The token service
      // remains available for low-level/legacy callers that explicitly want
      // a rate envelope.
      spatiallyDrivenService: options.spatiallyDrivenService === true,
      replacementServiceCatchUp: options.replacementServiceCatchUp !== false,
      replacementServiceWindowMs: finiteNonNegative(
        options.replacementServiceWindowMs,
        DEFAULTS.replacementServiceWindowMs,
      ),
      maxReplacementBlockersPerAction,
      maxReplacementSearchProposals: Math.max(
        maxVisible,
        positiveInteger(
          options.maxReplacementSearchProposals,
          Math.min(DEFAULTS.maxReplacementSearchProposals, maxVisible),
        ),
      ),
      maxVacancySearchProposals: Math.max(
        maxVisible,
        positiveInteger(
          options.maxVacancySearchProposals,
          Math.min(DEFAULTS.maxVacancySearchProposals, maxVisible),
        ),
      ),
      placementRetryMs: finiteNonNegative(
        options.placementRetryMs,
        DEFAULTS.placementRetryMs,
      ),
      fadeDurationMs: Math.max(1, finiteNonNegative(options.fadeDurationMs, DEFAULTS.fadeDurationMs)),
      maxTrackedObservations: Math.max(
        maxResidents,
        positiveInteger(options.maxTrackedObservations, maxVisible * 3),
      ),
      maxEvidenceEntries: Math.max(
        maxVisible,
        positiveInteger(options.maxEvidenceEntries, maxVisible * 2),
      ),
      maxRecentExitEntries: Math.max(
        maxVisible,
        minimumLiveCooldownEntries,
        positiveInteger(options.maxRecentExitEntries, maxVisible * 2),
      ),
      maxEntering,
      maxExiting,
      maxResidents,
    });

    this._residents = new Map();
    this._targetEvidence = new Map();
    this._recentExitAt = new Map();
    this._placementRejectedAt = new Map();
    this._placementRejectionCounts = new Map();
    this._hysteresisHeldKeys = new Set();
    this._targetEntries = new Map();
    this._lastTargetVersion = null;
    this._lastSnapshotToken = null;
    this._lastNow = null;
    this._transactionSerial = 0;
    this._pending = null;
    this._replacementBacklogActive = false;
    this._vacancyBacklogActive = false;
    this._replacementService = { nextAt: null, ratePerSecond: null };
    this._tokens = {
      replacement: { tokens: this.config.initialReplacementTokens, lastRefillAt: null },
      vacancy: { tokens: this.config.initialVacancyTokens, lastRefillAt: null },
    };
    this._lastStatus = {
      quiescent: true,
      needsAnotherTick: false,
      needsAnimationFrame: false,
      nextUpdateAt: null,
      targetOnlyCount: 0,
      displayOnlyCount: 0,
      placementBlockedCount: 0,
      hysteresisHeldCount: 0,
      stableMismatchCount: 0,
      intentionallyHeldSurplusCount: 0,
      stableWithCanonicalMismatch: false,
      oldestDisagreementAgeMs: 0,
      placementMovingCount: 0,
    };
  }

  get displayedState() {
    return [...this._residents.values()].map(publicResident);
  }

  get size() {
    return this._residents.size;
  }

  get residentHandles() {
    return this.getResidentHandles();
  }

  getResidentHandles() {
    return [...this._residents.values()].map((state) => ({ ...state.handle }));
  }

  isQuiescent() {
    return this._pending == null && this._lastStatus.quiescent === true;
  }

  getDiagnostics() {
    let entering = 0;
    let visible = 0;
    let exiting = 0;
    for (const state of this._residents.values()) {
      if (state.state === 'entering') entering += 1;
      else if (state.state === 'exiting') exiting += 1;
      else visible += 1;
    }
    return {
      residentCount: this._residents.size,
      enteringCount: entering,
      visibleCount: visible,
      exitingCount: exiting,
      targetCount: this._targetEntries.size,
      evidenceCount: this._targetEvidence.size,
      recentExitCount: this._recentExitAt.size,
      placementRejectedCount: this._placementRejectedAt.size,
      hysteresisHeldCount: this._hysteresisHeldKeys.size,
      pendingTransaction: this._pending?.transactionId ?? null,
      targetVersion: this._lastTargetVersion,
      snapshotToken: this._lastSnapshotToken,
      tokenState: this.tokenState,
      caps: {
        residents: this.config.maxResidents,
        entering: this.config.maxEntering,
        exiting: this.config.maxExiting,
        evidence: this.config.maxEvidenceEntries,
        recentExits: this.config.maxRecentExitEntries,
        trackedObservations: this.config.maxTrackedObservations,
      },
      ...this._lastStatus,
    };
  }

  get tokenState() {
    return {
      replacement: this._tokens.replacement.tokens,
      vacancy: this._tokens.vacancy.tokens,
      lastRefillAt: this._tokens.replacement.lastRefillAt,
      replacementNextServiceAt: this._replacementService.nextAt,
      replacementServiceRatePerSecond: this._replacementService.ratePerSecond,
    };
  }

  reset() {
    this._residents.clear();
    this._targetEvidence.clear();
    this._recentExitAt.clear();
    this._placementRejectedAt.clear();
    this._placementRejectionCounts.clear();
    this._hysteresisHeldKeys.clear();
    this._targetEntries.clear();
    this._lastTargetVersion = null;
    this._lastSnapshotToken = null;
    this._lastNow = null;
    this._pending = null;
    this._replacementBacklogActive = false;
    this._vacancyBacklogActive = false;
    this._replacementService = { nextAt: null, ratePerSecond: null };
    this._tokens = {
      replacement: { tokens: this.config.initialReplacementTokens, lastRefillAt: null },
      vacancy: { tokens: this.config.initialVacancyTokens, lastRefillAt: null },
    };
    this._lastStatus = {
      quiescent: true,
      needsAnotherTick: false,
      needsAnimationFrame: false,
      nextUpdateAt: null,
      targetOnlyCount: 0,
      displayOnlyCount: 0,
      placementBlockedCount: 0,
      hysteresisHeldCount: 0,
      stableMismatchCount: 0,
      intentionallyHeldSurplusCount: 0,
      stableWithCanonicalMismatch: false,
      oldestDisagreementAgeMs: 0,
      placementMovingCount: 0,
    };
  }

  /**
   * Moves every temporal deadline forward by an explicit Scheduler pause.
   * This prevents paused wall time from satisfying dwell or refilling tokens.
   */
  shiftTime(deltaMs) {
    if (!Number.isFinite(deltaMs) || deltaMs < 0) {
      throw new RangeError('LabelTransitionManager.shiftTime requires a non-negative duration');
    }
    if (this._pending) throw new Error('Commit or abort the pending transition before shifting time');
    if (deltaMs === 0) return;
    const shiftFields = (value, fields) => {
      for (const field of fields) {
        if (Number.isFinite(value[field])) value[field] += deltaMs;
      }
    };
    for (const state of this._residents.values()) {
      shiftFields(state, [
        'admittedAt',
        'lastValidAt',
        'targetEnteredAt',
        'targetExitedAt',
        'disagreementSince',
        'transitionStartedAt',
        'placementUpdatedAt',
        'pendingSlotSince',
        'slotChangedAt',
      ]);
    }
    for (const evidence of this._targetEvidence.values()) {
      shiftFields(evidence, ['targetEnteredAt', 'lastSeenAt']);
    }
    for (const [key, exitedAt] of this._recentExitAt) {
      this._recentExitAt.set(key, exitedAt + deltaMs);
    }
    for (const [key, rejectedAt] of this._placementRejectedAt) {
      this._placementRejectedAt.set(key, rejectedAt + deltaMs);
    }
    for (const bucket of Object.values(this._tokens)) {
      if (Number.isFinite(bucket.lastRefillAt)) bucket.lastRefillAt += deltaMs;
    }
    if (Number.isFinite(this._replacementService.nextAt)) {
      this._replacementService.nextAt += deltaMs;
    }
    if (Number.isFinite(this._lastNow)) this._lastNow += deltaMs;
  }

  rebaseTime(now, pausedDurationMs = null) {
    if (!Number.isFinite(now)) throw new TypeError('rebaseTime requires finite Scheduler time');
    const delta = pausedDurationMs == null
      ? Math.max(0, now - (this._lastNow ?? now))
      : pausedDurationMs;
    this.shiftTime(delta);
    if (this._lastNow == null) this._lastNow = now;
    if (Math.abs(this._lastNow - now) > 1e-6) {
      throw new RangeError('Paused duration must rebase the transition clock to the supplied time');
    }
  }

  _assertNow(now) {
    if (!Number.isFinite(now)) throw new TypeError('LabelTransitionManager requires a finite Scheduler time');
    if (this._lastNow != null && now < this._lastNow) {
      throw new RangeError('LabelTransitionManager time cannot move backwards');
    }
  }

  _resolveRuntimeConfig(overrides) {
    if (!overrides || typeof overrides !== 'object') return this.config;
    const base = this.config;
    const boundedInteger = (key) => Math.min(
      base[key],
      positiveInteger(overrides[key], base[key]),
    );
    const maxVisible = boundedInteger('maxVisible');
    const maxResidents = Math.max(maxVisible, boundedInteger('maxResidents'));
    return Object.freeze({
      ...base,
      maxVisible,
      enterDwellMs: finiteNonNegative(overrides.enterDwellMs, base.enterDwellMs),
      evidenceGraceMs: finiteNonNegative(overrides.evidenceGraceMs, base.evidenceGraceMs),
      exitDwellMs: finiteNonNegative(overrides.exitDwellMs, base.exitDwellMs),
      minVisibleLifetimeMs: finiteNonNegative(
        overrides.minVisibleLifetimeMs,
        base.minVisibleLifetimeMs,
      ),
      maxStickMs: finiteNonNegative(overrides.maxStickMs, base.maxStickMs),
      forceMaxStick: overrides.forceMaxStick == null
        ? base.forceMaxStick
        : overrides.forceMaxStick !== false,
      forceCanonicalAdoption: overrides.forceCanonicalAdoption == null
        ? base.forceCanonicalAdoption
        : overrides.forceCanonicalAdoption === true,
      allowSoftMembershipActions: overrides.allowSoftMembershipActions == null
        ? base.allowSoftMembershipActions
        : overrides.allowSoftMembershipActions !== false,
      allowTargetShortfallExits: overrides.allowTargetShortfallExits == null
        ? base.allowTargetShortfallExits
        : overrides.allowTargetShortfallExits !== false,
      reentryCooldownMs: finiteNonNegative(
        overrides.reentryCooldownMs,
        base.reentryCooldownMs,
      ),
      retentionMarginBands: finiteNonNegative(
        overrides.retentionMarginBands,
        base.retentionMarginBands,
      ),
      replacementRatePerSecond: finiteNonNegative(
        overrides.replacementRatePerSecond,
        base.replacementRatePerSecond,
      ),
      replacementBurst: boundedInteger('replacementBurst'),
      vacancyFillRatePerSecond: finiteNonNegative(
        overrides.vacancyFillRatePerSecond,
        base.vacancyFillRatePerSecond,
      ),
      vacancyBurst: boundedInteger('vacancyBurst'),
      maxReplacementBlockersPerAction: boundedInteger('maxReplacementBlockersPerAction'),
      maxReplacementSearchProposals: boundedInteger('maxReplacementSearchProposals'),
      maxVacancySearchProposals: boundedInteger('maxVacancySearchProposals'),
      placementRetryMs: finiteNonNegative(overrides.placementRetryMs, base.placementRetryMs),
      fadeDurationMs: Math.max(1, finiteNonNegative(overrides.fadeDurationMs, base.fadeDurationMs)),
      maxTrackedObservations: Math.max(
        maxResidents,
        boundedInteger('maxTrackedObservations'),
      ),
      maxEvidenceEntries: Math.max(maxVisible, boundedInteger('maxEvidenceEntries')),
      maxRecentExitEntries: Math.max(maxVisible, boundedInteger('maxRecentExitEntries')),
      maxEntering: boundedInteger('maxEntering'),
      maxExiting: boundedInteger('maxExiting'),
      maxResidents,
    });
  }

  _advanceResidents(now, targetMap, observationMap, config) {
    const next = new Map();
    const fadeDurationMs = config.fadeDurationMs;
    for (const [key, current] of this._residents) {
      const state = cloneResident(current);
      const elapsed = Math.max(0, now - (state.transitionStartedAt ?? now));
      const progress = Math.min(1, elapsed / fadeDurationMs);
      if (state.state === 'entering') {
        const start = Number.isFinite(state.transitionStartOpacity)
          ? state.transitionStartOpacity
          : state.opacity ?? 0;
        state.opacity = start + (1 - start) * progress;
        if (progress >= 1) {
          state.state = 'visible';
          state.opacity = 1;
          state.transitionStartOpacity = 1;
        }
      } else if (state.state === 'exiting') {
        const start = Number.isFinite(state.transitionStartOpacity)
          ? state.transitionStartOpacity
          : state.opacity ?? 1;
        state.opacity = start * (1 - progress);
        if (progress >= 1) continue;
      } else {
        state.opacity = 1;
      }

      const observation = observationMap.get(key);
      const hardInvalidReason = getReliableHardInvalidReason(observation);
      if (!hardInvalidReason && observation) state.lastValidAt = now;
      const observedUtility = utilityBand(observation, NaN);
      if (Number.isFinite(observedUtility)) state.currentUtilityBand = observedUtility;
      if (observation) {
        if (Number.isFinite(Number(observation.semanticBand))) {
          state.semanticBand = Number(observation.semanticBand);
        }
        if (Number.isFinite(Number(observation.areaBand))) {
          state.areaBand = Number(observation.areaBand);
        }
        if (Number.isFinite(Number(observation.visibilityBand))) {
          state.visibilityBand = Number(observation.visibilityBand);
        }
        if (Number.isFinite(Number(observation.densityBand))) {
          state.densityBand = Number(observation.densityBand);
        }
      }

      if (targetMap.has(key)) {
        state.targetExitedAt = null;
        state.disagreementSince = null;
        const targetEntry = targetMap.get(key);
        state.currentUtilityBand = targetEntry.utilityBand;
        state.semanticBand = targetEntry.semanticBand;
        state.areaBand = targetEntry.areaBand;
        state.visibilityBand = targetEntry.visibilityBand;
        state.densityBand = targetEntry.densityBand;
      } else {
        if (state.targetExitedAt == null) state.targetExitedAt = now;
        if (state.disagreementSince == null) state.disagreementSince = now;
      }
      next.set(key, state);
    }
    return next;
  }

  _nextEvidence(now, targetEntries, config) {
    const next = new Map();
    for (const entry of targetEntries) {
      if (next.size >= config.maxEvidenceEntries) break;
      const prior = this._targetEvidence.get(entry.key);
      // A long interval between evaluations is not evidence that a candidate
      // disappeared. Absence begins only when an evaluated canonical target
      // actually omits the identity; otherwise render cadence would reset
      // dwell even though the observed target never changed.
      const continuous = prior && (
        !Number.isFinite(prior.absentSince)
        || now - prior.absentSince <= config.evidenceGraceMs
      );
      next.set(entry.key, {
        key: entry.key,
        targetEnteredAt: continuous ? prior.targetEnteredAt : now,
        lastSeenAt: now,
        absentSince: null,
      });
    }
    // Preserve bounded evidence across short canonical omissions. A layout can
    // move an otherwise strong candidate across a grid/collision boundary for
    // one or two target generations; resetting on that render event makes
    // dwell tick-frequency dependent. The elapsed Scheduler-time grace makes
    // recurrent eligibility continuous without admitting an absent identity.
    for (const [key, prior] of this._targetEvidence) {
      if (next.size >= config.maxEvidenceEntries) break;
      if (next.has(key)) continue;
      const absentSince = Number.isFinite(prior.absentSince)
        ? prior.absentSince
        : now;
      if (now - absentSince > config.evidenceGraceMs) {
        continue;
      }
      next.set(key, { ...prior, absentSince });
    }
    return next;
  }

  _retentionMargin(disagreementAgeMs, config) {
    // In material-only mode, elapsed time must not turn an immaterial score
    // wobble into a replacement. The fixed feature-band margin is the actual
    // hysteresis. Only an explicitly enabled liveness policy may decay that
    // margin toward its max-stick deadline.
    if (config.forceMaxStick !== true) return config.retentionMarginBands;
    if (config.maxStickMs <= 0) return 0;
    const fraction = Math.max(0, 1 - disagreementAgeMs / config.maxStickMs);
    return config.retentionMarginBands * fraction;
  }

  _isReentryCoolingDown(key, now, config) {
    if (config.reentryCooldownMs <= 0) return false;
    const exitedAt = this._recentExitAt.get(key);
    return Number.isFinite(exitedAt) && now - exitedAt < config.reentryCooldownMs;
  }

  /**
   * Returns the first time a canonical target can be adopted without
   * re-entering an ordinarily exited label too early. Canonical supersession
   * is intentionally all-or-nothing, so callers can wait and install one
   * final canonical epoch instead of creating a second vacancy-fill wave.
   */
  canonicalReentryCooldownDeadline({ target, now }) {
    this._assertNow(now);
    if (this.config.reentryCooldownMs <= 0) return null;
    const targetEntries = normalizeTargetEntries(target, this.config.maxVisible);
    let earliestDeadline = Number.POSITIVE_INFINITY;
    for (const entry of targetEntries) {
      const resident = this._residents.get(entry.key);
      if (resident && resident.state !== 'exiting') continue;
      const exitedAt = this._recentExitAt.get(entry.key);
      if (!Number.isFinite(exitedAt) || now - exitedAt >= this.config.reentryCooldownMs) continue;
      earliestDeadline = Math.min(earliestDeadline, exitedAt + this.config.reentryCooldownMs);
    }
    return Number.isFinite(earliestDeadline) ? earliestDeadline : null;
  }

  _pruneRecentExits(recentExitAt, now, config) {
    // _rememberOrdinaryExit refreshes insertion order on every exit; clock
    // rebasing preserves that order. Once the oldest live entry is reached,
    // the rest are live too. Avoid rescanning the entire cooldown history
    // for each individual exit in a large spatial transaction.
    for (const [key, exitedAt] of recentExitAt) {
      if (!Number.isFinite(exitedAt) || now - exitedAt >= config.reentryCooldownMs) {
        recentExitAt.delete(key);
      } else break;
    }
    while (recentExitAt.size > config.maxRecentExitEntries) {
      recentExitAt.delete(recentExitAt.keys().next().value);
    }
  }

  _rememberOrdinaryExit(recentExitAt, key, now, config) {
    if (config.reentryCooldownMs <= 0) return;
    recentExitAt.delete(key);
    recentExitAt.set(key, now);
    this._pruneRecentExits(recentExitAt, now, config);
  }

  _prunePlacementRejections(now, config) {
    for (const [key, rejectedAt] of this._placementRejectedAt) {
      if ((this._placementRejectionCounts.get(key) ?? 0) >= 2) continue;
      if (!Number.isFinite(rejectedAt) || now - rejectedAt >= config.placementRetryMs) {
        this._placementRejectedAt.delete(key);
      }
    }
    while (this._placementRejectedAt.size > config.maxEvidenceEntries) {
      const key = this._placementRejectedAt.keys().next().value;
      this._placementRejectedAt.delete(key);
      this._placementRejectionCounts.delete(key);
    }
  }

  _isPlacementCoolingDown(key, now, config) {
    if ((this._placementRejectionCounts.get(key) ?? 0) >= 2) return true;
    if (config.placementRetryMs <= 0) return false;
    const rejectedAt = this._placementRejectedAt.get(key);
    return Number.isFinite(rejectedAt) && now - rejectedAt < config.placementRetryMs;
  }

  /**
   * Builds a transaction without changing membership, tokens, or evidence.
   * Call LabelPlacementTracker.resolve() and then commit() exactly once.
   */
  plan({ target, observations = [], now, config = null, forcedReplacementKeys = null }) {
    this._assertNow(now);
    if (this._pending) throw new Error('The previous label transition transaction must be committed or aborted');

    const runtimeConfig = this._resolveRuntimeConfig(config);
    if (this._lastTargetVersion != null
      && target?.targetVersion !== this._lastTargetVersion) {
      // A new canonical generation means the camera, layout, filtering, or
      // scoring geometry changed. Previously blocked placements are useful
      // only for the generation in which they were measured.
      this._placementRejectedAt.clear();
      this._placementRejectionCounts.clear();
      this._hysteresisHeldKeys.clear();
    }
    this._prunePlacementRejections(now, runtimeConfig);
    const targetEntries = normalizeTargetEntries(target, runtimeConfig.maxVisible);
    const targetMap = new Map(targetEntries.map((entry) => [entry.key, entry]));
    const forcedKeys = new Set(
      Array.from(forcedReplacementKeys instanceof Set ? forcedReplacementKeys : [])
        .slice(0, runtimeConfig.maxResidents),
    );
    const observationMap = normalizeObservationMap(
      observations,
      runtimeConfig.maxTrackedObservations,
    );
    const nextResidents = this._advanceResidents(now, targetMap, observationMap, runtimeConfig);
    const nextEvidence = this._nextEvidence(now, targetEntries, runtimeConfig);
    const replacementBucket = refillBucket(
      this._tokens.replacement,
      now,
      runtimeConfig.replacementRatePerSecond,
      runtimeConfig.replacementBurst,
    );
    const vacancyBucket = refillBucket(
      this._tokens.vacancy,
      now,
      runtimeConfig.vacancyFillRatePerSecond,
      runtimeConfig.vacancyBurst,
    );
    if (runtimeConfig.spatiallyDrivenService) {
      replacementBucket.tokens = runtimeConfig.maxReplacementSearchProposals;
      replacementBucket.lastRefillAt = now;
      vacancyBucket.tokens = runtimeConfig.maxVacancySearchProposals;
      vacancyBucket.lastRefillAt = now;
    }

    const transactionId = ++this._transactionSerial;
    const actions = [];
    const addAction = (action) => {
      const eligibilityDueAt = Number.isFinite(action.eligibilityDueAt)
        ? action.eligibilityDueAt
        : now;
      const serviceDueAt = Number.isFinite(action.serviceDueAt)
        ? action.serviceDueAt
        : now;
      const normalized = {
        ...action,
        eligibilityDueAt,
        serviceDueAt,
        dueAt: Math.max(eligibilityDueAt, serviceDueAt),
        proposedAt: now,
        actionId: `${transactionId}:${actions.length}`,
      };
      // A render may evaluate geometry at any cadence, but it cannot promote
      // future Scheduler eligibility into an action. Exact wakeups re-run the
      // planner when this absolute deadline is actually due.
      if (normalized.eligibilityDueAt > now + 1e-6) return null;
      actions.push(normalized);
      return normalized;
    };

    let enteringCount = 0;
    let exitingCount = 0;
    let activeCount = 0;
    for (const state of nextResidents.values()) {
      if (state.state === 'entering') enteringCount += 1;
      if (state.state === 'exiting') exitingCount += 1;
      else activeCount += 1;
    }

    const hardExitKeys = new Set();
    for (const state of nextResidents.values()) {
      const reason = getReliableHardInvalidReason(observationMap.get(state.key));
      if (!reason || (state.state === 'exiting' && state.exitReason === 'hard-invalid')) continue;
      const alreadyExiting = state.state === 'exiting';
      const immediate = alreadyExiting || exitingCount >= runtimeConfig.maxExiting;
      addAction({
        type: 'exit',
        key: state.key,
        handle: state.handle,
        reason: 'hard-invalid',
        detail: reason,
        hardInvalid: true,
        immediate,
        tokenType: null,
      });
      hardExitKeys.add(state.key);
      if (alreadyExiting) exitingCount -= 1;
      else if (!immediate) exitingCount += 1;
      if (state.state !== 'exiting') activeCount -= 1;
    }

    const availableCandidates = targetEntries
      .filter((entry) => {
        const resident = nextResidents.get(entry.key);
        if (resident) return false;
        // A proven stable material-view endpoint is a new spatial field, not
        // ordinary label churn. Its exact canonical identities may therefore
        // re-enter even if the preceding camera-animation field just removed
        // them. Ordinary targets retain the full cooldown.
        if (
          runtimeConfig.forceCanonicalAdoption !== true
          && this._isReentryCoolingDown(entry.key, now, runtimeConfig)
        ) return false;
        // Do not let the first geometrically blocked candidate monopolize the
        // bounded proposal slots on every animation frame. A short keyed
        // backoff lets the planner scan other target entries while preserving
        // a fixed amount of state and retrying the candidate later.
        if (this._isPlacementCoolingDown(entry.key, now, runtimeConfig)) return false;
        return true;
      })
      .sort(compareCandidates);
    const readyCandidates = availableCandidates.filter((entry) => {
      const enteredAt = nextEvidence.get(entry.key)?.targetEnteredAt ?? now;
      return now - enteredAt >= runtimeConfig.enterDwellMs;
    });
    // Material endpoint adoption is one bounded canonical transaction. If any
    // target-only identity has not completed its own Scheduler-time admission
    // dwell, wait for the latest exact deadline instead of adopting the older
    // subset on this evaluation and the younger subset on a later render.
    // This is deliberately an eligibility barrier, not a render/tick quota.
    const canonicalCohortWaiting = runtimeConfig.forceCanonicalAdoption === true
      && readyCandidates.length < availableCandidates.length;
    // Admission dwell is a membership invariant, not a service-mode detail.
    // A planner evaluation may arrive on any render cadence, but it cannot
    // propose a challenger until that identity's own Scheduler-time interval
    // is mature.
    // Classify current hysteresis evidence even on geometry-only evaluations.
    // Otherwise the last fade frame clears all held keys, reporting a quiet
    // field with an unexplained mismatch. Only action creation is authorized.
    const replacementCandidates = !canonicalCohortWaiting
      ? readyCandidates
      : [];

    const disagreeingResidents = [];
    const incumbents = [];
    for (const state of nextResidents.values()) {
      if (state.state === 'exiting' || targetMap.has(state.key) || hardExitKeys.has(state.key)) continue;
      disagreeingResidents.push(state);
      const disagreementAgeMs = Math.max(0, now - (state.disagreementSince ?? now));
      const conflictForced = forcedKeys.has(state.key);
      const canonicalForced = runtimeConfig.forceCanonicalAdoption === true;
      const forced = conflictForced || canonicalForced || (runtimeConfig.forceMaxStick
        && disagreementAgeMs >= runtimeConfig.maxStickMs);
      const lifetimeMs = Math.max(0, now - state.admittedAt);
      // Exit dwell protects a valid incumbent from transient target churn. A
      // conflict-forced incumbent is already overlapping the rendered field;
      // holding it behind that eligibility delay can leave no actionable plan
      // (or create a no-op render loop). Scheduler service credit still gates
      // the actual membership change below.
      if (disagreementAgeMs < runtimeConfig.exitDwellMs && !forced) continue;
      if (lifetimeMs < runtimeConfig.minVisibleLifetimeMs && !forced) continue;
      incumbents.push({
        state,
        disagreementAgeMs,
        forced,
        conflictForced,
        canonicalForced,
      });
    }
    incumbents.sort(compareIncumbents);

    let replacementBacklogActive = false;
    for (const challenger of replacementCandidates) {
      const challengerTargetAgeMs = Math.max(
        0,
        now - (nextEvidence.get(challenger.key)?.targetEnteredAt ?? now),
      );
      replacementBacklogActive = incumbents.some((candidate) => {
        const pairedDisagreementAgeMs = Math.min(
          candidate.disagreementAgeMs,
          challengerTargetAgeMs,
        );
        const forced = candidate.conflictForced || candidate.canonicalForced
          || (runtimeConfig.forceMaxStick
            && pairedDisagreementAgeMs >= runtimeConfig.maxStickMs);
        return forced || retentionImprovement(challenger, candidate.state)
          > this._retentionMargin(
            runtimeConfig.forceMaxStick ? pairedDisagreementAgeMs : 0,
            runtimeConfig,
          );
      });
      if (replacementBacklogActive) break;
    }
    if (!replacementBacklogActive && activeCount > targetEntries.length) {
      replacementBacklogActive = incumbents.some((candidate) => candidate.forced);
    }
    const vacancyBacklogActive = activeCount < Math.min(
      runtimeConfig.maxVisible,
      targetEntries.length,
    ) && readyCandidates.length > 0;
    if (!runtimeConfig.spatiallyDrivenService && (
      runtimeConfig.rebaseReplacementTokensOnBacklog
      || runtimeConfig.rebaseVacancyTokensOnBacklog
    )) {
      const rebaseInactiveBudget = (bucket, active, wasActive, burst) => {
        if (!active || !wasActive) {
          bucket.tokens = Math.min(bucket.tokens, burst, 1);
          bucket.lastRefillAt = now;
        }
      };
      if (runtimeConfig.rebaseReplacementTokensOnBacklog) {
        rebaseInactiveBudget(
          replacementBucket,
          replacementBacklogActive,
          this._replacementBacklogActive,
          runtimeConfig.replacementBurst,
        );
      }
      if (runtimeConfig.rebaseVacancyTokensOnBacklog) {
        rebaseInactiveBudget(
          vacancyBucket,
          vacancyBacklogActive,
          this._vacancyBacklogActive,
          runtimeConfig.vacancyBurst,
        );
      }
    }

    let replacementService = { ...this._replacementService };
    if (runtimeConfig.continuousReplacementService && !runtimeConfig.spatiallyDrivenService) {
      const serviceBudget = continuousServiceBudget(
        replacementService,
        now,
        runtimeConfig.replacementRatePerSecond,
        runtimeConfig.replacementBurst,
        replacementBacklogActive,
        runtimeConfig.replacementServiceCatchUp,
        runtimeConfig.replacementServiceWindowMs,
      );
      replacementBucket.tokens = serviceBudget.bucket.tokens;
      replacementBucket.lastRefillAt = serviceBudget.bucket.lastRefillAt;
      replacementService = serviceBudget.service;
    }
    const replacementServiceDueAt = (ordinal) => {
      if (runtimeConfig.spatiallyDrivenService) return now;
      if (!runtimeConfig.continuousReplacementService) {
        return tokenOrdinalDueAt(
          replacementBucket,
          now,
          runtimeConfig.replacementRatePerSecond,
          ordinal,
        );
      }
      if (!Number.isFinite(replacementService.nextAt)) return now;
      if (!(runtimeConfig.replacementRatePerSecond > 0)) return replacementService.nextAt;
      return replacementService.nextAt
        + ((Math.max(1, Math.floor(ordinal)) - 1) * 1000)
          / runtimeConfig.replacementRatePerSecond;
    };

    let replacementTokens = Math.floor(replacementBucket.tokens + 1e-9);
    let vacancyTokens = Math.floor(vacancyBucket.tokens + 1e-9);
    let replacementOperations = 0;
    let vacancyOperations = 0;
    let residentCount = nextResidents.size;
    const usedCandidates = new Set();
    const usedIncumbents = new Set();
    const hysteresisHeldKeys = new Set();
    // With fixed hysteresis, only the weakest incumbent rank is needed to
    // decide whether any material pair exists. Legacy numeric scores retain
    // their existing comparison path.
    let weakestRank = Number.POSITIVE_INFINITY;
    for (const state of disagreeingResidents) {
      const rank = exactRetentionRank(state);
      if (rank == null) { weakestRank = null; break; }
      weakestRank = Math.min(weakestRank, rank);
    }
    const anyForcedPair = runtimeConfig.forceCanonicalAdoption === true
      || disagreeingResidents.some(state => forcedKeys.has(state.key));
    const hasPotentialPair = (challenger) => {
      const rank = exactRetentionRank(challenger);
      if (rank != null && weakestRank != null) {
        return disagreeingResidents.length > 0 && (anyForcedPair
          || rank - weakestRank > runtimeConfig.retentionMarginBands);
      }
      return disagreeingResidents.some((state) => (
        forcedKeys.has(state.key)
        || runtimeConfig.forceCanonicalAdoption === true
        || retentionImprovement(challenger, state) > runtimeConfig.retentionMarginBands
      ));
    };
    // A young candidate that cannot beat any incumbent has no future
    // admission deadline to wake us. Classify that stable mismatch now;
    // waiting for its dwell would leave quiescent diagnostics contradictory.
    // Mature candidates are classified in the existing eligibility scan.
    if (!runtimeConfig.forceMaxStick && disagreeingResidents.length > 0
      && activeCount >= Math.min(runtimeConfig.maxVisible, targetEntries.length)) {
      for (const challenger of availableCandidates) {
        const enteredAt = nextEvidence.get(challenger.key)?.targetEnteredAt ?? now;
        if (now - enteredAt < runtimeConfig.enterDwellMs && !hasPotentialPair(challenger)) {
          hysteresisHeldKeys.add(challenger.key);
        }
      }
    }
    // Legacy callers may apply an elapsed-time allowance. Product label fields
    // instead let the bounded canonical spatial delta determine action volume.
    const replacementActionAllowance = runtimeConfig.spatiallyDrivenService
      ? runtimeConfig.maxReplacementSearchProposals
      : replacementTokens;

    for (const challenger of replacementCandidates) {
      if (replacementOperations >= runtimeConfig.maxReplacementSearchProposals
        || enteringCount >= runtimeConfig.maxEntering
        || exitingCount >= runtimeConfig.maxExiting
        || residentCount >= runtimeConfig.maxResidents) break;

      const challengerTargetAgeMs = Math.max(
        0,
        now - (nextEvidence.get(challenger.key)?.targetEnteredAt ?? now),
      );
      const eligibleIncumbents = [];
      const canProposeReplacement = runtimeConfig.allowSoftMembershipActions
        && replacementActionAllowance > 0;
      let hasEligibleIncumbent = false;
      for (const candidate of incumbents) {
        if (hardExitKeys.has(candidate.state.key)) continue;
        // Pair max-stick belongs to this persistent challenger/incumbent
        // disagreement. A fresh canonical ID must never inherit elapsed time
        // from an incumbent or from the render that happened to deliver it.
        const pairedDisagreementAgeMs = Math.min(
          candidate.disagreementAgeMs,
          challengerTargetAgeMs,
        );
        const forced = candidate.conflictForced || candidate.canonicalForced
          || (runtimeConfig.forceMaxStick
          && pairedDisagreementAgeMs >= runtimeConfig.maxStickMs);
        const retentionMargin = this._retentionMargin(
          runtimeConfig.forceMaxStick ? pairedDisagreementAgeMs : 0,
          runtimeConfig,
        );
        if (!forced && retentionImprovement(challenger, candidate.state) <= retentionMargin) {
          continue;
        }
        const eligibilityDueAt = (candidate.conflictForced || candidate.canonicalForced)
          ? now
          : replacementEligibilityDueAt({
              challenger,
              incumbent: candidate.state,
              evidence: nextEvidence,
              now,
              config: runtimeConfig,
            });
        if (eligibilityDueAt > now + 1e-6) continue;
        hasEligibleIncumbent = true;
        // Without Scheduler authorization, eligibility is only a yes/no fact.
        // No placement proposal will consume the remaining pair metadata.
        if (!canProposeReplacement) break;
        // Allocate metadata only for genuinely eligible pairs. In the common
        // hysteresis-protected case this keeps the existing bounded scan from
        // producing O(candidate * incumbent) temporary objects per evaluation.
        eligibleIncumbents.push({
          ...candidate,
          forced,
          conflictForced: candidate.conflictForced,
          canonicalForced: candidate.canonicalForced,
          challengerTargetAgeMs,
          pairedDisagreementAgeMs,
          retentionMargin,
          eligibilityDueAt,
        });
      }
      if (!canProposeReplacement) {
        if (!runtimeConfig.forceMaxStick && disagreeingResidents.length > 0
          && !hasEligibleIncumbent && !hasPotentialPair(challenger)) {
          hysteresisHeldKeys.add(challenger.key);
        }
        continue;
      }
      eligibleIncumbents.sort(compareReplacementIncumbents);
      const incumbent = eligibleIncumbents.find((candidate) => (
        !usedIncumbents.has(candidate.state.key)
      ));
      if (!incumbent) {
        // Classify a genuinely immaterial fixed-margin mismatch even before
        // the incumbent becomes exit-ready. Exit/lifetime dwell must keep a
        // materially better pair pending with its finite Scheduler deadline;
        // it must not be mistaken for an intentional no-deadline hold.
        if (!runtimeConfig.forceMaxStick
          && disagreeingResidents.length > 0
          && eligibleIncumbents.length === 0
          && !hasPotentialPair(challenger)) {
          hysteresisHeldKeys.add(challenger.key);
        }
        continue;
      }
      const action = addAction({
        type: 'replace',
        incumbentKey: incumbent.state.key,
        incumbentHandle: incumbent.state.handle,
        challenger,
        reason: incumbent.conflictForced
          ? 'placement-conflict'
          : incumbent.canonicalForced
            ? 'material-view-change'
            : incumbent.forced ? 'max-stick' : 'target-improvement',
        disagreementAgeMs: incumbent.disagreementAgeMs,
        challengerTargetAgeMs: incumbent.challengerTargetAgeMs,
        pairedDisagreementAgeMs: incumbent.pairedDisagreementAgeMs,
        retentionMargin: incumbent.retentionMargin,
        tokenType: 'replacement',
        eligibilityDueAt: incumbent.eligibilityDueAt,
        serviceDueAt: replacementServiceDueAt(replacementOperations + 1),
        handoffId: `handoff:${transactionId}:${replacementOperations}`,
        // Placement owns geometry and may atomically re-pair this challenger
        // with another eligible incumbent when the score-only pairing would
        // deadlock on a different displayed rectangle.
        eligibleIncumbents: eligibleIncumbents.map((candidate) => ({
          key: candidate.state.key,
          forced: candidate.forced,
          conflictForced: candidate.conflictForced,
          canonicalForced: candidate.canonicalForced,
          disagreementAgeMs: candidate.disagreementAgeMs,
          challengerTargetAgeMs: candidate.challengerTargetAgeMs,
          pairedDisagreementAgeMs: candidate.pairedDisagreementAgeMs,
          retentionMargin: candidate.retentionMargin,
        })),
      });
      if (!action) continue;
      action.priorScore = incumbent.state.currentUtilityBand;
      action.nextScore = challenger.utilityBand;
      usedCandidates.add(challenger.key);
      usedIncumbents.add(incumbent.state.key);
      replacementOperations += 1;
      enteringCount += 1;
      exitingCount += 1;
      residentCount += 1;
    }

    const targetCount = targetEntries.length;
    const surplus = Math.max(0, activeCount - targetCount);
    let plannedOrdinaryExits = 0;
    for (const incumbent of incumbents) {
      if (!runtimeConfig.allowSoftMembershipActions) break;
      if (replacementTokens <= 0
        || replacementOperations >= runtimeConfig.maxReplacementSearchProposals
        || exitingCount >= runtimeConfig.maxExiting) break;
      if (canonicalCohortWaiting) continue;
      if (usedIncumbents.has(incumbent.state.key)) continue;
      // Never turn a replacement into an exit-then-vacancy-fill sequence. If
      // canonical challengers exist, retain a conflict incumbent until one has
      // completed its elapsed-time dwell and placement can accept the pair
      // atomically. This removes the release-time popping/drain pattern.
      // A collision repair is an atomic handoff or no membership change. If
      // its challenger cannot currently be placed, retaining the incumbent is
      // less disruptive than creating a vacancy that refills after release.
      // This also prevents a sequence of blocker exits from masquerading as
      // progressive work. Canonical hard-invalid and true target-count surplus
      // exits are handled independently below.
      if (incumbent.conflictForced) continue;
      if (!incumbent.conflictForced && plannedOrdinaryExits >= surplus) continue;
      // A transiently smaller canonical target is a soft scene observation,
      // commonly caused by a label rectangle grazing a collision or viewport
      // boundary. Keep the incumbent through the finite stick window instead
      // of turning a brief target-count dip into an exit/fill oscillation.
      const materialOnlySurplusExit = runtimeConfig.allowTargetShortfallExits
        && !runtimeConfig.forceMaxStick
        && plannedOrdinaryExits < surplus;
      if (!incumbent.forced && !materialOnlySurplusExit) continue;
      const action = addAction({
        type: 'exit',
        key: incumbent.state.key,
        handle: incumbent.state.handle,
        reason: incumbent.conflictForced
          ? 'placement-conflict'
          : incumbent.canonicalForced
            ? 'material-view-change'
          : materialOnlySurplusExit ? 'target-shortfall' : 'max-stick',
        hardInvalid: false,
        immediate: false,
        tokenType: 'replacement',
        disagreementAgeMs: incumbent.disagreementAgeMs,
        eligibilityDueAt: incumbent.conflictForced || incumbent.canonicalForced
          ? now
          : materialOnlySurplusExit
            ? Math.max(
                (incumbent.state.disagreementSince ?? now) + runtimeConfig.exitDwellMs,
                incumbent.state.admittedAt + runtimeConfig.minVisibleLifetimeMs,
              )
          : Math.max(
              (incumbent.state.disagreementSince ?? now)
                + Math.max(runtimeConfig.exitDwellMs, runtimeConfig.maxStickMs),
              incumbent.state.admittedAt + runtimeConfig.minVisibleLifetimeMs,
            ),
        serviceDueAt: replacementServiceDueAt(replacementOperations + 1),
      });
      if (!action) continue;
      usedIncumbents.add(incumbent.state.key);
      replacementTokens -= 1;
      replacementOperations += 1;
      if (!incumbent.conflictForced) plannedOrdinaryExits += 1;
      exitingCount += 1;
      activeCount -= 1;
    }

    const desiredCount = Math.min(runtimeConfig.maxVisible, targetCount);
    const activeAfterPairsAndExits = activeCount;
    const vacancies = Math.max(0, desiredCount - activeAfterPairsAndExits);
    const vacancyFillAllowance = runtimeConfig.spatiallyDrivenService
      ? vacancies
      : Math.min(vacancies, Math.floor(vacancyBucket.tokens + 1e-9));
    const admissionCandidates = runtimeConfig.allowSoftMembershipActions
      && !canonicalCohortWaiting
      ? readyCandidates
      : [];
    for (const challenger of admissionCandidates) {
      if (vacancyFillAllowance <= 0
        || vacancyTokens <= 0
        || vacancyOperations >= runtimeConfig.maxVacancySearchProposals
        || enteringCount >= runtimeConfig.maxEntering
        || residentCount >= runtimeConfig.maxResidents) break;
      if (usedCandidates.has(challenger.key)) continue;
      const action = addAction({
        type: 'enter',
        challenger,
        reason: 'vacancy-fill',
        tokenType: 'vacancy',
        eligibilityDueAt: candidateAdmissionDueAt({
          key: challenger.key,
          evidence: nextEvidence,
          now,
          config: runtimeConfig,
          recentExitAt: this._recentExitAt,
          placementRejectedAt: this._placementRejectedAt,
        }),
        serviceDueAt: runtimeConfig.spatiallyDrivenService
          ? now
          : tokenOrdinalDueAt(
              vacancyBucket,
              now,
              runtimeConfig.vacancyFillRatePerSecond,
              vacancyOperations + 1,
            ),
      });
      if (!action) continue;
      usedCandidates.add(challenger.key);
      // Placement may reject a high-priority candidate because it collides
      // with retained geometry. Propose a wider bounded scan and let the
      // resolver accept only the elapsed-time token allowance. This prevents the
      // same first blocked candidates from starving all later vacancies.
      vacancyOperations += 1;
      enteringCount += 1;
      residentCount += 1;
    }

    const proposal = {
      transactionId,
      now,
      targetVersion: target?.targetVersion ?? null,
      snapshotToken: target?.snapshotToken ?? null,
      config: runtimeConfig,
      actions,
      targetEntries,
      targetCount,
      replacementTokenAllowance: replacementActionAllowance,
      vacancyTokenAllowance: vacancyFillAllowance,
      projectedDisplayedState: [...nextResidents.values()].map(publicResident),
      observations: observationMap,
      droppedTargetCount: Math.max(0, (target?.count ?? target?.entries?.length ?? target?.ids?.length ?? 0) - targetEntries.length),
    };
    Object.defineProperties(proposal, {
      _nextResidents: { value: nextResidents },
      _nextEvidence: { value: nextEvidence },
      _targetMap: { value: targetMap },
      _refilledTokens: { value: { replacement: replacementBucket, vacancy: vacancyBucket } },
      _runtimeConfig: { value: runtimeConfig },
      _hysteresisHeldKeys: { value: hysteresisHeldKeys },
      _replacementBacklogActive: { value: replacementBacklogActive },
      _vacancyBacklogActive: { value: vacancyBacklogActive },
      _replacementService: { value: replacementService },
      _forcedReplacementKeys: { value: forcedKeys },
    });
    this._pending = proposal;
    return proposal;
  }

  abort(transactionId = this._pending?.transactionId) {
    if (!this._pending || transactionId !== this._pending.transactionId) return false;
    this._pending = null;
    return true;
  }

  _beginExit(state, action, now) {
    state.state = 'exiting';
    state.exitReason = action.reason;
    state.exitDetail = action.detail ?? null;
    state.transitionStartedAt = now;
    state.transitionStartOpacity = Math.max(0, Math.min(1, state.opacity ?? 1));
    state.handoffId = action.handoffId ?? null;
  }

  _createEnteringState(entry, now, startOpacity = 0, handoffId = null) {
    return {
      handle: { ...entry.handle },
      key: entry.key,
      id: entry.id,
      identityEpoch: entry.identityEpoch,
      state: 'entering',
      admittedAt: now,
      lastValidAt: now,
      targetEnteredAt: this._pending?._nextEvidence.get(entry.key)?.targetEnteredAt ?? now,
      targetExitedAt: null,
      disagreementSince: null,
      currentUtilityBand: entry.utilityBand,
      semanticBand: entry.semanticBand,
      areaBand: entry.areaBand,
      visibilityBand: entry.visibilityBand,
      densityBand: entry.densityBand,
      packedPriority: entry.packedPriority,
      slot: entry.slot,
      offset: cloneOffset(entry.offset),
      targetOffset: cloneOffset(entry.offset),
      offsetVelocity: { x: 0, y: 0 },
      rectangle: cloneRect(entry.rect),
      placementUpdatedAt: now,
      pendingSlot: null,
      pendingSlotSince: null,
      slotChangedAt: now,
      opacity: startOpacity,
      transitionStartedAt: now,
      transitionStartOpacity: startOpacity,
      exitReason: null,
      exitDetail: null,
      handoffId,
    };
  }

  /**
   * Adopts one proven-current canonical target as a single bounded epoch.
   *
   * The ordinary planner deliberately limits churn while inputs are moving.
   * Once the caller has independently proven that a target is current, stable,
   * and interaction-quiet, replaying the remaining difference through that
   * planner couples convergence to graph-render cadence. This method instead
   * performs one O(B) keyed diff, where B is maxVisible. It installs exactly
   * the canonical membership and collision-free geometry in the current frame.
   * Prior entering/exiting/placement history is superseded instead of being
   * replayed serially after interaction ends.
   */
  supersedeToCanonical({ target, observations = [], now }) {
    this._assertNow(now);
    if (this._pending) {
      throw new Error('Commit or abort the pending transition before canonical supersession');
    }
    const cooldownDeadline = this.canonicalReentryCooldownDeadline({ target, now });
    if (cooldownDeadline != null) {
      throw new Error('Canonical supersession cannot bypass an ordinary re-entry cooldown');
    }

    const config = this.config;
    const targetEntries = normalizeTargetEntries(target, config.maxVisible);
    const targetMap = new Map(targetEntries.map((entry) => [entry.key, entry]));
    const observationMap = normalizeObservationMap(observations, config.maxTrackedObservations);
    const advanced = this._advanceResidents(now, targetMap, observationMap, config);
    const evidence = this._nextEvidence(now, targetEntries, config);
    const active = new Map();
    const priorExiting = new Map();
    for (const [key, state] of advanced) {
      if (state.state === 'exiting') priorExiting.set(key, state);
      else active.set(key, state);
    }

    const sharedKeys = [];
    const displayOnlyKeys = [];
    for (const key of active.keys()) {
      if (targetMap.has(key)) sharedKeys.push(key);
      else displayOnlyKeys.push(key);
    }
    sharedKeys.sort();
    displayOnlyKeys.sort();
    // Quiet convergence is a final-state swap, not another animation wave.
    // The exact-current canonical geometry has already passed collision
    // selection. Keeping exiting/entering residents here would make visible
    // settlement depend on future graph/rAF cadence and replay pre-release
    // handoffs. Retain shared identity metadata, but make all B final residents
    // visible at canonical placement in this one O(B) epoch.
    const targetOnlyEntries = targetEntries.filter((entry) => !active.has(entry.key));
    const residents = new Map();
    const recentExitAt = new Map(this._recentExitAt);
    this._pruneRecentExits(recentExitAt, now, config);
    const changes = [];
    const pairCount = Math.min(displayOnlyKeys.length, targetOnlyEntries.length);
    for (const key of displayOnlyKeys) {
      this._rememberOrdinaryExit(recentExitAt, key, now, config);
    }
    for (const entry of targetEntries) {
      const prior = active.get(entry.key) ?? priorExiting.get(entry.key);
      const base = prior ?? this._createEnteringState(entry, now, 1, null);
      const canonicalOffset = cloneOffset(entry.offset);
      residents.set(entry.key, {
        ...base,
        handle: { ...entry.handle },
        key: entry.key,
        id: entry.id,
        identityEpoch: entry.identityEpoch,
        state: 'visible',
        targetEnteredAt: evidence.get(entry.key)?.targetEnteredAt ?? now,
        targetExitedAt: null,
        disagreementSince: null,
        currentUtilityBand: entry.utilityBand,
        semanticBand: entry.semanticBand,
        areaBand: entry.areaBand,
        visibilityBand: entry.visibilityBand,
        densityBand: entry.densityBand,
        packedPriority: entry.packedPriority,
        slot: entry.slot,
        offset: canonicalOffset,
        targetOffset: cloneOffset(canonicalOffset),
        offsetVelocity: { x: 0, y: 0 },
        rectangle: cloneRect(entry.rect),
        placementUpdatedAt: now,
        pendingSlot: null,
        pendingSlotSince: null,
        slotChangedAt: prior?.slot === entry.slot ? prior.slotChangedAt : now,
        opacity: 1,
        transitionStartedAt: now,
        transitionStartOpacity: 1,
        exitReason: null,
        exitDetail: null,
        handoffId: null,
      });
      recentExitAt.delete(entry.key);
    }

    for (let index = 0; index < pairCount; index += 1) {
      const incumbent = active.get(displayOnlyKeys[index]);
      const entrant = targetOnlyEntries[index];
      changes.push({
        id: entrant.id,
        handle: entrant.handle,
        incumbentId: incumbent.id,
        incumbentHandle: incumbent.handle,
        action: 'replace',
        reason: 'canonical-supersession',
        priorScore: incumbent.currentUtilityBand,
        nextScore: entrant.utilityBand,
        ageMs: Math.max(0, now - incumbent.admittedAt),
        disagreementAgeMs: Math.max(0, now - (incumbent.disagreementSince ?? now)),
        targetVersion: target?.targetVersion ?? null,
      });
    }
    for (let index = pairCount; index < displayOnlyKeys.length; index += 1) {
      const incumbent = active.get(displayOnlyKeys[index]);
      changes.push({
        id: incumbent.id,
        handle: incumbent.handle,
        action: 'exit',
        reason: 'canonical-supersession',
        priorScore: incumbent.currentUtilityBand,
        nextScore: null,
        ageMs: Math.max(0, now - incumbent.admittedAt),
        disagreementAgeMs: Math.max(0, now - (incumbent.disagreementSince ?? now)),
        targetVersion: target?.targetVersion ?? null,
      });
    }
    for (let index = pairCount; index < targetOnlyEntries.length; index += 1) {
      const entrant = targetOnlyEntries[index];
      changes.push({
        id: entrant.id,
        handle: entrant.handle,
        action: 'enter',
        reason: 'canonical-supersession',
        priorScore: null,
        nextScore: entrant.utilityBand,
        ageMs: 0,
        disagreementAgeMs: 0,
        targetVersion: target?.targetVersion ?? null,
      });
    }

    if (residents.size > config.maxResidents) {
      throw new Error('Label resident cap exceeded during canonical supersession');
    }

    this._residents = residents;
    this._targetEvidence = evidence;
    this._recentExitAt = recentExitAt;
    this._placementRejectedAt.clear();
    this._placementRejectionCounts.clear();
    this._hysteresisHeldKeys.clear();
    this._targetEntries = targetMap;
    this._lastTargetVersion = target?.targetVersion ?? null;
    this._lastSnapshotToken = target?.snapshotToken ?? null;
    this._lastNow = now;
    this._tokens = {
      replacement: { tokens: 0, lastRefillAt: now },
      vacancy: { tokens: 0, lastRefillAt: now },
    };
    this._transactionSerial += 1;
    const status = this._deriveStatus(now, residents, targetMap, evidence, config);
    this._lastStatus = status;
    return {
      transactionId: this._transactionSerial,
      now,
      targetVersion: target?.targetVersion ?? null,
      snapshotToken: target?.snapshotToken ?? null,
      additions: targetOnlyEntries.length,
      removals: displayOnlyKeys.length,
      replacements: pairCount,
      hardInvalid: 0,
      retained: sharedKeys.length,
      changes,
      displayedState: this.displayedState,
      tokenState: this.tokenState,
      rejectedActions: [],
      superseded: true,
      supersession: {
        sharedCount: sharedKeys.length,
        displayOnlyCount: displayOnlyKeys.length,
        targetOnlyCount: targetOnlyEntries.length,
        collapsedExitingCount: priorExiting.size,
        residentCount: residents.size,
        animated: false,
      },
      ...status,
    };
  }

  _applyPlacementUpdates(residents, placementUpdates, now) {
    if (!placementUpdates) return;
    const iterable = placementUpdates instanceof Map
      ? placementUpdates.entries()
      : Object.entries(placementUpdates);
    for (const [key, placement] of iterable) {
      const state = residents.get(key);
      if (!state || !placement) continue;
      if (placement.slot != null) state.slot = placement.slot;
      if (placement.offset) state.offset = cloneOffset(placement.offset);
      if (placement.targetOffset) state.targetOffset = cloneOffset(placement.targetOffset);
      if (placement.offsetVelocity) state.offsetVelocity = cloneOffset(placement.offsetVelocity);
      if (placement.rectangle) state.rectangle = cloneRect(placement.rectangle);
      if (Object.prototype.hasOwnProperty.call(placement, 'pendingSlot')) {
        state.pendingSlot = placement.pendingSlot ?? null;
      }
      if (Object.prototype.hasOwnProperty.call(placement, 'pendingSlotSince')) {
        state.pendingSlotSince = Number.isFinite(placement.pendingSlotSince)
          ? placement.pendingSlotSince
          : null;
      }
      if (Number.isFinite(placement.slotChangedAt)) state.slotChangedAt = placement.slotChangedAt;
      state.placementUpdatedAt = now;
    }
  }

  _deriveStatus(now, residents, targetMap, evidence, config = this.config) {
    let animated = false;
    let placementMovingCount = 0;
    const activeKeys = new Set();
    for (const state of residents.values()) {
      if (state.state === 'entering' || state.state === 'exiting') animated = true;
      if (state.state !== 'exiting') activeKeys.add(state.key);
      if (!isLabelOffsetSettled(
        state.offset,
        state.targetOffset ?? state.offset,
        state.offsetVelocity,
      )) placementMovingCount += 1;
    }
    let targetOnlyCount = 0;
    let displayOnlyCount = 0;
    let placementBlockedCount = 0;
    let hysteresisHeldCount = 0;
    let reentryCoolingMismatchCount = 0;
    let stableMismatchCount = 0;
    let oldestDisagreementAgeMs = 0;
    for (const key of targetMap.keys()) {
      if (activeKeys.has(key)) continue;
      targetOnlyCount += 1;
      if (this._placementRejectedAt.has(key)) placementBlockedCount += 1;
      if (this._hysteresisHeldKeys.has(key)) hysteresisHeldCount += 1;
      const reentryCooling = config.forceCanonicalAdoption !== true
        && this._isReentryCoolingDown(key, now, config);
      if (reentryCooling) reentryCoolingMismatchCount += 1;
      if (this._placementRejectedAt.has(key)
        || this._hysteresisHeldKeys.has(key)
        || reentryCooling) {
        stableMismatchCount += 1;
      }
    }
    for (const key of activeKeys) {
      if (targetMap.has(key)) continue;
      displayOnlyCount += 1;
      const state = residents.get(key);
      oldestDisagreementAgeMs = Math.max(
        oldestDisagreementAgeMs,
        now - (state?.disagreementSince ?? now),
      );
    }
    const awaitingEnterDwell = [...targetMap.keys()].some((key) => {
      if (activeKeys.has(key)) return false;
      return now - (evidence.get(key)?.targetEnteredAt ?? now) < config.enterDwellMs;
    });
    const intentionallyHeldSurplusCount = config.allowTargetShortfallExits === false
      ? Math.max(0, activeKeys.size - targetMap.size)
      : 0;
    const stableWithCanonicalMismatch = (
      targetOnlyCount > 0 || intentionallyHeldSurplusCount > 0
    ) && stableMismatchCount === targetOnlyCount;
    const membershipSettled = (targetOnlyCount === 0 && displayOnlyCount === 0)
      || stableWithCanonicalMismatch;
    const quiescent = !animated
      && placementMovingCount === 0
      && membershipSettled
      && !awaitingEnterDwell;
    return {
      quiescent,
      needsAnotherTick: !quiescent,
      needsAnimationFrame: animated || placementMovingCount > 0,
      nextUpdateAt: null,
      targetOnlyCount,
      displayOnlyCount,
      placementBlockedCount,
      hysteresisHeldCount,
      reentryCoolingMismatchCount,
      stableMismatchCount,
      intentionallyHeldSurplusCount,
      stableWithCanonicalMismatch,
      oldestDisagreementAgeMs,
      placementMovingCount,
    };
  }

  _deriveNextUpdateAt(now, residents, targetMap, evidence, config, tokens, forcedKeys = new Set()) {
    // Camera/layout/render evaluation may refresh positions and hard-invalid
    // facts, but it never authorizes a soft membership action. Keep deriving
    // the exact elapsed-time deadline while actions are disabled so the owning
    // LabelSystem can arm a Scheduler timeout. That timeout, not a later
    // render/layout tick, grants one bounded soft-membership evaluation.
    const activeKeys = new Set();
    const displayOnly = [];
    for (const state of residents.values()) {
      if (state.state === 'exiting') continue;
      activeKeys.add(state.key);
      if (!targetMap.has(state.key)) displayOnly.push(state);
    }

    const targetOnlyKeys = [...targetMap.keys()].filter((key) => !activeKeys.has(key));
    if (targetOnlyKeys.length === 0 && displayOnly.length === 0) return null;

    const candidates = [];
    for (const key of targetOnlyKeys) {
      // A hysteresis classification cannot suppress a real elapsed-time
      // deadline. Materially better pairs may still be waiting for their
      // enter/exit/lifetime dwell; _deriveNextUpdateAt below distinguishes
      // those finite deadlines from genuinely immaterial fixed-margin holds.
      // One Scheduler-driven retry is enough to distinguish a transient
      // blocker from a stable geometric mismatch. A new target generation
      // clears this count and makes the challenger eligible again.
      if ((this._placementRejectionCounts.get(key) ?? 0) >= 2) continue;
      let dueAt = (evidence.get(key)?.targetEnteredAt ?? now) + config.enterDwellMs;
      const recentExitAt = this._recentExitAt.get(key);
      if (Number.isFinite(recentExitAt) && config.forceCanonicalAdoption !== true) {
        dueAt = Math.max(dueAt, recentExitAt + config.reentryCooldownMs);
      }
      const rejectedAt = this._placementRejectedAt.get(key);
      if (Number.isFinite(rejectedAt)) {
        dueAt = Math.max(dueAt, rejectedAt + config.placementRetryMs);
      }
      candidates.push({
        entry: targetMap.get(key),
        enteredAt: evidence.get(key)?.targetEnteredAt ?? now,
        dueAt,
      });
    }

    const candidateDueAt = candidates.reduce(
      (earliest, candidate) => Math.min(earliest, candidate.dueAt),
      Number.POSITIVE_INFINITY,
    );

    if (config.forceCanonicalAdoption === true && targetOnlyKeys.length > 0) {
      // The material cohort barrier waits for its youngest target-only member,
      // so its autonomous wake is the latest admission deadline rather than
      // the ordinary earliest-candidate deadline. Re-entry and placement
      // cooldowns do not apply to this exact-current canonical field.
      const canonicalCohortDueAt = targetOnlyKeys.reduce((latest, key) => (
        Math.max(
          latest,
          (evidence.get(key)?.targetEnteredAt ?? now) + config.enterDwellMs,
        )
      ), now);
      return Math.max(now, canonicalCohortDueAt);
    }

    const desiredCount = Math.min(config.maxVisible, targetMap.size);
    if (activeKeys.size < desiredCount && Number.isFinite(candidateDueAt)) {
      return Math.max(
        now,
        candidateDueAt,
        nextTokenAt(tokens.vacancy, now, config.vacancyFillRatePerSecond),
      );
    }

    if (displayOnly.length > 0) {
      const materialPairDueAt = earliestMaterialPair(candidates, displayOnly, config, forcedKeys, now);
      let pairingDueAt = materialPairDueAt ?? Number.POSITIVE_INFINITY;
      if (materialPairDueAt == null) {
        for (const candidate of candidates) {
          for (const state of displayOnly) {
            const disagreementSince = state.disagreementSince ?? now;
            const improvement = retentionImprovement(candidate.entry, state);
            let materialDueAt = Number.POSITIVE_INFINITY;
            const minimumMaterialImprovement = config.forceMaxStick
              ? 0
              : config.retentionMarginBands;
            if (improvement > minimumMaterialImprovement) {
              const marginAgeMs = config.forceMaxStick && config.retentionMarginBands > 0
                ? config.maxStickMs * Math.max(
                    0,
                    1 - improvement / config.retentionMarginBands,
                  )
                : 0;
              materialDueAt = Math.max(
                candidate.dueAt,
                disagreementSince + config.exitDwellMs,
                state.admittedAt + config.minVisibleLifetimeMs,
                disagreementSince + marginAgeMs,
                candidate.enteredAt + marginAgeMs,
              );
            }
            const forcedPairDueAt = config.forceMaxStick
              ? Math.max(
                  candidate.dueAt,
                  disagreementSince + config.exitDwellMs,
                  disagreementSince + config.maxStickMs,
                  candidate.enteredAt + config.maxStickMs,
                  state.admittedAt + config.minVisibleLifetimeMs,
                )
              : Number.POSITIVE_INFINITY;
            const conflictDueAt = forcedKeys.has(state.key)
              ? Math.max(now, candidate.dueAt)
              : Number.POSITIVE_INFINITY;
            pairingDueAt = Math.min(
              pairingDueAt,
              materialDueAt,
              forcedPairDueAt,
              conflictDueAt,
            );
          }
        }
      }

      // A smaller target has no challenger to pair. Its display-only surplus
      // is eligible only at the ordinary forced-exit deadline. If canonical
      // challengers do exist but have already failed the bounded placement
      // retry, retaining their incumbents is the collision-stable result; do
      // not manufacture an immediate, endlessly repeating exit deadline.
      // The same holds for a conflict-forced incumbent: plan() repairs a
      // conflict only by a handoff to a challenger and never exits such an
      // incumbent by itself, so with no challenger it has no deadline. One
      // asked for here fires, changes nothing and is asked for again.
      const exitableDisplayOnly = displayOnly.filter((state) => !forcedKeys.has(state.key));
      const materialOnlySurplusCount = config.allowTargetShortfallExits
        && !config.forceMaxStick
        ? Math.max(0, activeKeys.size - desiredCount)
        : 0;
      const materialOnlySurplusKeys = new Set(
        materialOnlySurplusCount > 0 ? [...exitableDisplayOnly]
          .sort((left, right) => (
            left.currentUtilityBand - right.currentUtilityBand
            || left.key.localeCompare(right.key)
          ))
          .slice(0, materialOnlySurplusCount)
          .map((state) => state.key) : [],
      );
      if (
        materialOnlySurplusKeys.size > 0
        || (
          candidates.length === 0
          && targetOnlyKeys.length === 0
          && config.forceMaxStick
        )
      ) {
        for (const state of exitableDisplayOnly) {
          if (
            !config.forceMaxStick
            && !materialOnlySurplusKeys.has(state.key)
          ) continue;
          const disagreementSince = state.disagreementSince ?? now;
          pairingDueAt = Math.min(
            pairingDueAt,
            materialOnlySurplusKeys.has(state.key)
                ? Math.max(
                    disagreementSince + config.exitDwellMs,
                    state.admittedAt + config.minVisibleLifetimeMs,
                  )
              : Math.max(
                  disagreementSince + Math.max(config.exitDwellMs, config.maxStickMs),
                  state.admittedAt + config.minVisibleLifetimeMs,
                ),
          );
        }
      }
      if (Number.isFinite(pairingDueAt)) {
        return Math.max(
          now,
          pairingDueAt,
          config.spatiallyDrivenService
            ? now
            : nextTokenAt(tokens.replacement, now, config.replacementRatePerSecond),
        );
      }
    }
    return null;
  }

  /** Commits only actions accepted by the placement resolution. */
  commit(resolution, now = this._pending?.now) {
    const proposal = this._pending;
    if (!proposal) throw new Error('No label transition transaction is pending');
    if (!Number.isFinite(now) || now !== proposal.now) {
      throw new RangeError('Transition commit time must equal the Scheduler time captured by plan()');
    }
    if (!resolution || resolution.transactionId !== proposal.transactionId) {
      throw new Error('Placement resolution does not match the pending transition transaction');
    }

    const actionById = new Map(proposal.actions.map((action) => [action.actionId, action]));
    const rawAccepted = resolution.acceptedActionIds
      ?? resolution.acceptedActions?.map((action) => action.actionId ?? action)
      ?? [];
    const acceptedIds = new Set(rawAccepted);
    for (const id of acceptedIds) {
      if (!actionById.has(id)) throw new Error(`Unknown accepted label action: ${id}`);
    }
    for (const rejected of resolution.rejectedActions ?? []) {
      if (rejected?.reason !== 'no-entry-placement') continue;
      const action = actionById.get(rejected.actionId);
      const key = action?.challenger?.key ?? rejected.key;
      if (!key) continue;
      this._placementRejectedAt.delete(key);
      this._placementRejectedAt.set(key, proposal.now);
      this._placementRejectionCounts.set(
        key,
        (this._placementRejectionCounts.get(key) ?? 0) + 1,
      );
    }
    for (const id of acceptedIds) {
      const key = actionById.get(id)?.challenger?.key;
      if (key) {
        this._placementRejectedAt.delete(key);
        this._placementRejectionCounts.delete(key);
      }
    }
    this._prunePlacementRejections(proposal.now, proposal._runtimeConfig);
    const replacementIncumbentKeys = resolution.replacementIncumbentKeys instanceof Map
      ? resolution.replacementIncumbentKeys
      : new Map(Object.entries(resolution.replacementIncumbentKeys ?? {}));
    const replacementIncumbentKeyGroups = resolution.replacementIncumbentKeyGroups instanceof Map
      ? resolution.replacementIncumbentKeyGroups
      : new Map(Object.entries(resolution.replacementIncumbentKeyGroups ?? {}));
    const replacementExitOnlyActionIds = new Set(
      resolution.replacementExitOnlyActionIds ?? [],
    );
    const conditionalPlacementUpdates = resolution.conditionalPlacementUpdates instanceof Map
      ? resolution.conditionalPlacementUpdates
      : new Map(Object.entries(resolution.conditionalPlacementUpdates ?? {}));

    const residents = new Map(
      [...proposal._nextResidents].map(([key, state]) => [key, cloneResident(state)]),
    );
    const tokens = {
      replacement: { ...proposal._refilledTokens.replacement },
      vacancy: { ...proposal._refilledTokens.vacancy },
    };
    const recentExitAt = new Map(this._recentExitAt);
    this._pruneRecentExits(recentExitAt, proposal.now, proposal._runtimeConfig);
    const changes = [];
    const actionTiming = (action) => {
      // Placement deliberately receives more alternatives than the elapsed
      // token allowance so a blocked high-priority rectangle cannot starve
      // every later candidate. A later accepted alternative consumes one of
      // the already-matured tokens; its proposal ordinal is not a new future
      // service deadline. Never publish (or reason from) a hypothetical
      // future ordinal after the action has already committed.
      const serviceDueAt = action.tokenType
        ? Math.min(action.serviceDueAt, proposal.now)
        : action.serviceDueAt;
      const dueAt = Math.max(action.eligibilityDueAt, serviceDueAt);
      return {
        eligibleAt: action.eligibilityDueAt,
        serviceDueAt,
        dueAt,
        proposedAt: action.proposedAt,
        placementEvaluatedAt: proposal.now,
        placementAcceptedAt: proposal.now,
        effectiveReadyAt: Math.max(dueAt, action.proposedAt, proposal.now),
        committedAt: proposal.now,
        deadlineLatenessMs: Math.max(0, proposal.now - dueAt),
        effectiveReadyLatenessMs: 0,
      };
    };
    let additions = 0;
    let removals = 0;
    let replacements = 0;
    let hardInvalid = 0;
    let replacementActionsCommitted = 0;
    let vacancyFillsCommitted = 0;
    const committedActionIds = new Set();

    for (const action of proposal.actions) {
      if (!acceptedIds.has(action.actionId)) continue;
      if (action.type === 'exit') {
        if (action.tokenType === 'replacement'
          && replacementActionsCommitted >= proposal.replacementTokenAllowance) {
          continue;
        }
        const incumbent = residents.get(action.key);
        if (!incumbent) continue;
        const alreadyExiting = incumbent.state === 'exiting';
        if (action.immediate) {
          residents.delete(action.key);
        } else {
          this._beginExit(incumbent, action, proposal.now);
        }
        if (action.tokenType) tokens[action.tokenType].tokens -= 1;
        if (action.tokenType === 'replacement') replacementActionsCommitted += 1;
        if (action.hardInvalid && !GEOMETRIC_HARD_INVALID_REASONS.has(action.detail)) {
          recentExitAt.delete(action.key);
        } else if (!alreadyExiting) this._rememberOrdinaryExit(
          recentExitAt,
          action.key,
          proposal.now,
          proposal._runtimeConfig,
        );
        if (action.hardInvalid) hardInvalid += 1;
        committedActionIds.add(action.actionId);
        // Cutting short an existing exit fade is physical retirement, not a
        // second membership edge. Preserve its original cooldown timestamp
        // and do not manufacture a third flip from enter/replace/retire.
        if (alreadyExiting) continue;
        removals += 1;
        changes.push({
          id: incumbent.id,
          handle: incumbent.handle,
          action: 'exit',
          reason: action.detail ?? action.reason,
          priorScore: incumbent.currentUtilityBand,
          nextScore: null,
          ageMs: proposal.now - incumbent.admittedAt,
          disagreementAgeMs: action.disagreementAgeMs ?? 0,
          targetVersion: proposal.targetVersion,
          ...actionTiming(action),
        });
      } else if (action.type === 'replace') {
        if (replacementActionsCommitted >= proposal.replacementTokenAllowance) continue;
        const resolvedIncumbentKey = replacementIncumbentKeys.get(action.actionId)
          ?? action.incumbentKey;
        const rawIncumbentGroup = replacementIncumbentKeyGroups.get(action.actionId);
        const incumbentKeys = [...new Set(
          (Array.isArray(rawIncumbentGroup) ? rawIncumbentGroup : [resolvedIncumbentKey])
            .filter((key) => typeof key === 'string' && key),
        )].sort();
        const incumbentKey = incumbentKeys.includes(resolvedIncumbentKey)
          ? resolvedIncumbentKey
          : incumbentKeys[0];
        const incumbent = residents.get(incumbentKey);
        const eligibleKeySet = new Set(
          (action.eligibleIncumbents ?? [{ key: action.incumbentKey }])
            .map((entry) => entry?.key)
            .filter(Boolean),
        );
        const validAtomicGroup = incumbentKeys.length > 0
          && incumbentKeys.length <= proposal._runtimeConfig.maxReplacementBlockersPerAction
          && incumbentKeys.every((key) => eligibleKeySet.has(key) && residents.has(key));
        if (!incumbent
          || !validAtomicGroup
          || residents.has(action.challenger.key)
        ) continue;
        const eligibility = action.eligibleIncumbents?.find?.((entry) => entry.key === incumbentKey) ?? null;
        if (replacementExitOnlyActionIds.has(action.actionId)) {
          this._beginExit(incumbent, {
            ...action,
            reason: 'placement-unblock',
            handoffId: null,
          }, proposal.now);
          tokens.replacement.tokens -= 1;
          replacementActionsCommitted += 1;
          this._rememberOrdinaryExit(
            recentExitAt,
            incumbentKey,
            proposal.now,
            proposal._runtimeConfig,
          );
          removals += 1;
          changes.push({
            id: incumbent.id,
            handle: incumbent.handle,
            action: 'exit',
            reason: 'placement-unblock',
            priorScore: incumbent.currentUtilityBand,
            nextScore: null,
            ageMs: proposal.now - incumbent.admittedAt,
            disagreementAgeMs: eligibility?.pairedDisagreementAgeMs
              ?? eligibility?.disagreementAgeMs
              ?? Math.max(0, proposal.now - (incumbent.disagreementSince ?? proposal.now)),
            targetVersion: proposal.targetVersion,
            ...actionTiming(action),
          });
          committedActionIds.add(action.actionId);
          continue;
        }
        const replacementReason = eligibility?.conflictForced === true
          ? 'placement-conflict'
          : eligibility?.canonicalForced === true
            ? 'material-view-change'
            : eligibility?.forced === true ? 'max-stick' : 'target-improvement';
        let maximumIncumbentOpacity = 0;
        for (const key of incumbentKeys) {
          const exitingIncumbent = residents.get(key);
          maximumIncumbentOpacity = Math.max(
            maximumIncumbentOpacity,
            Math.max(0, Math.min(1, exitingIncumbent.opacity ?? 1)),
          );
          const exitingEligibility = action.eligibleIncumbents?.find?.((entry) => entry.key === key)
            ?? null;
          const exitReason = exitingEligibility?.conflictForced === true
            ? 'placement-conflict'
            : exitingEligibility?.canonicalForced === true
              ? 'material-view-change'
              : exitingEligibility?.forced === true ? 'max-stick' : 'target-improvement';
          this._beginExit(exitingIncumbent, { ...action, reason: exitReason }, proposal.now);
          this._rememberOrdinaryExit(
            recentExitAt,
            key,
            proposal.now,
            proposal._runtimeConfig,
          );
          if (key !== incumbentKey) {
            removals += 1;
            changes.push({
              id: exitingIncumbent.id,
              handle: exitingIncumbent.handle,
              action: 'exit',
              reason: exitReason,
              priorScore: exitingIncumbent.currentUtilityBand,
              nextScore: null,
              ageMs: proposal.now - exitingIncumbent.admittedAt,
              disagreementAgeMs: exitingEligibility?.pairedDisagreementAgeMs
                ?? exitingEligibility?.disagreementAgeMs
                ?? Math.max(
                  0,
                  proposal.now - (exitingIncumbent.disagreementSince ?? proposal.now),
                ),
              targetVersion: proposal.targetVersion,
              ...actionTiming(action),
            });
          }
        }
        const challenger = this._createEnteringState(
          action.challenger,
          proposal.now,
          1 - maximumIncumbentOpacity,
          action.handoffId,
        );
        residents.set(challenger.key, challenger);
        tokens.replacement.tokens -= 1;
        replacementActionsCommitted += 1;
        additions += 1;
        removals += 1;
        replacements += 1;
        changes.push({
          id: challenger.id,
          handle: challenger.handle,
          incumbentId: incumbent.id,
          incumbentHandle: incumbent.handle,
          action: 'replace',
          reason: replacementReason,
          priorScore: incumbent.currentUtilityBand,
          nextScore: action.nextScore,
          ageMs: proposal.now - incumbent.admittedAt,
          disagreementAgeMs: eligibility?.pairedDisagreementAgeMs
            ?? eligibility?.disagreementAgeMs
            ?? Math.max(0, proposal.now - (incumbent.disagreementSince ?? proposal.now)),
          targetVersion: proposal.targetVersion,
          ...actionTiming(action),
        });
        committedActionIds.add(action.actionId);
      } else if (action.type === 'enter') {
        if (vacancyFillsCommitted >= proposal.vacancyTokenAllowance) continue;
        if (residents.has(action.challenger.key)) continue;
        const challenger = this._createEnteringState(action.challenger, proposal.now);
        residents.set(challenger.key, challenger);
        recentExitAt.delete(challenger.key);
        tokens.vacancy.tokens -= 1;
        vacancyFillsCommitted += 1;
        additions += 1;
        changes.push({
          id: challenger.id,
          handle: challenger.handle,
          action: 'enter',
          reason: action.reason,
          priorScore: null,
          nextScore: challenger.currentUtilityBand,
          ageMs: 0,
          disagreementAgeMs: 0,
          targetVersion: proposal.targetVersion,
          ...actionTiming(action),
        });
        committedActionIds.add(action.actionId);
      }
    }

    this._applyPlacementUpdates(residents, resolution.placementUpdates, proposal.now);
    for (const actionId of committedActionIds) {
      const updates = conditionalPlacementUpdates.get(actionId);
      if (updates) this._applyPlacementUpdates(residents, updates, proposal.now);
    }
    if (residents.size > this.config.maxResidents) {
      this._pending = null;
      throw new Error('Label resident cap exceeded');
    }
    tokens.replacement.tokens = Math.max(0, tokens.replacement.tokens);
    tokens.vacancy.tokens = Math.max(0, tokens.vacancy.tokens);
    if (removals > 0 && !proposal._runtimeConfig.spatiallyDrivenService) {
      // A blocker leaving changes the placement problem immediately. Retry
      // previously rejected challengers against the new geometry instead of
      // making them wait out a backoff that was recorded for the old field.
      this._placementRejectedAt.clear();
      this._placementRejectionCounts.clear();
    }

    this._residents = residents;
    this._targetEvidence = proposal._nextEvidence;
    this._recentExitAt = recentExitAt;
    this._hysteresisHeldKeys = new Set(proposal._hysteresisHeldKeys);
    this._targetEntries = proposal._targetMap;
    this._lastTargetVersion = proposal.targetVersion;
    this._lastSnapshotToken = proposal.snapshotToken;
    this._lastNow = proposal.now;
    this._tokens = tokens;
    this._replacementBacklogActive = proposal._replacementBacklogActive;
    this._vacancyBacklogActive = proposal._vacancyBacklogActive;
    if (proposal._runtimeConfig.continuousReplacementService
      && !proposal._runtimeConfig.spatiallyDrivenService) {
      const replacementService = { ...proposal._replacementService };
      if (replacementActionsCommitted > 0 && Number.isFinite(replacementService.nextAt)) {
        replacementService.nextAt = proposal._runtimeConfig.replacementRatePerSecond > 0
          ? (proposal._runtimeConfig.replacementServiceCatchUp
              ? replacementService.nextAt
              : Math.max(proposal.now, replacementService.nextAt))
            + (replacementActionsCommitted * 1000)
              / proposal._runtimeConfig.replacementRatePerSecond
          : Number.POSITIVE_INFINITY;
      }
      this._replacementService = replacementService;
    } else {
      this._replacementService = { nextAt: null, ratePerSecond: null };
    }
    this._pending = null;

    const status = this._deriveStatus(
      proposal.now,
      residents,
      this._targetEntries,
      this._targetEvidence,
      proposal._runtimeConfig,
    );
    status.nextUpdateAt = this._deriveNextUpdateAt(
      proposal.now,
      residents,
      this._targetEntries,
      this._targetEvidence,
      proposal._runtimeConfig,
      tokens,
      proposal._forcedReplacementKeys,
    );
    status.needsAnotherTick = status.needsAnimationFrame
      || Number.isFinite(status.nextUpdateAt);
    status.quiescent = !status.needsAnimationFrame && status.nextUpdateAt == null;
    this._lastStatus = status;
    return {
      transactionId: proposal.transactionId,
      now: proposal.now,
      targetVersion: proposal.targetVersion,
      snapshotToken: proposal.snapshotToken,
      additions,
      removals,
      replacements,
      hardInvalid,
      retained: Math.max(0, residents.size - additions),
      changes,
      displayedState: this.displayedState,
      tokenState: this.tokenState,
      rejectedActions: resolution.rejectedActions ?? [],
      ...status,
    };
  }
}

export default LabelTransitionManager;
