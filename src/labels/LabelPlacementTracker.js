import {
  LABEL_PLACEMENT_SLOTS,
  labelHandleKey,
  normalizeLabelHandle,
  normalizeLabelOffsetPx,
  resolveLabelSlotRect,
} from './labelTypes.js';

const DEFAULT_SLOTS = LABEL_PLACEMENT_SLOTS;
const MAX_ATOMIC_REPLACEMENT_GROUP = 8;
const MAX_ATOMIC_RETAINED_RELOCATIONS = 3;
export const LABEL_OFFSET_POSITION_EPSILON_PX = 0.05;
export const LABEL_OFFSET_SPEED_EPSILON_PX_PER_SECOND = 0.05;

function finiteNonNegative(value, fallback) {
  return Number.isFinite(value) && value >= 0 ? Number(value) : fallback;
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

function normalizeRect(rect) {
  if (!rect) return null;
  if (Array.isArray(rect) || ArrayBuffer.isView(rect)) {
    if (rect.length < 4 || ![rect[0], rect[1], rect[2], rect[3]].every(Number.isFinite)) {
      return null;
    }
    return { x: rect[0], y: rect[1], width: rect[2], height: rect[3] };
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

function shiftedRect(rect, dx, dy) {
  if (!rect) return null;
  return { ...rect, x: rect.x + dx, y: rect.y + dy };
}

// Collision tests only read rectangles. Already normalized placement data
// must not allocate two temporary objects (and arrays) for every pair check.
function comparisonRect(rect) {
  if (rect && Number.isFinite(rect.x) && Number.isFinite(rect.y)
    && Number.isFinite(rect.width) && Number.isFinite(rect.height)) return rect;
  return normalizeRect(rect);
}

function rectangleOverlapArea(left, right) {
  const a = comparisonRect(left);
  const b = comparisonRect(right);
  if (!a || !b) return 0;
  const overlapWidth = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const overlapHeight = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return overlapWidth * overlapHeight;
}

/** True when two rectangles have less than the requested edge clearance. */
export function rectanglesConflict(left, right, clearance = 0) {
  const a = comparisonRect(left);
  const b = comparisonRect(right);
  if (!a || !b) return false;
  const margin = Math.max(0, Number(clearance) || 0);
  return a.x < b.x + b.width + margin
    && a.x + a.width + margin > b.x
    && a.y < b.y + b.height + margin
    && a.y + a.height + margin > b.y;
}

/** Stable analytic step for a unit-mass critically damped spring. */
export function stepCriticallyDampedOffset({
  offset,
  targetOffset,
  velocity,
  deltaMs,
  angularFrequency = 18,
  positionEpsilonPx = LABEL_OFFSET_POSITION_EPSILON_PX,
  speedEpsilonPxPerSecond = LABEL_OFFSET_SPEED_EPSILON_PX_PER_SECOND,
}) {
  const current = cloneOffset(offset);
  const target = cloneOffset(targetOffset);
  const speed = cloneOffset(velocity);
  const seconds = Math.max(0, Number(deltaMs) || 0) / 1000;
  const omega = Math.max(0.001, Number(angularFrequency) || 18);
  const finalize = (nextOffset, nextVelocity) => {
    const settled = Math.hypot(
      nextOffset.x - target.x,
      nextOffset.y - target.y,
    ) <= finiteNonNegative(positionEpsilonPx, LABEL_OFFSET_POSITION_EPSILON_PX)
      && Math.hypot(nextVelocity.x, nextVelocity.y)
        <= finiteNonNegative(
          speedEpsilonPxPerSecond,
          LABEL_OFFSET_SPEED_EPSILON_PX_PER_SECOND,
        );
    return settled
      ? { offset: target, velocity: { x: 0, y: 0 }, settled: true }
      : { offset: nextOffset, velocity: nextVelocity, settled: false };
  };
  if (seconds === 0) return finalize(current, speed);

  const stepAxis = (position, destination, currentVelocity) => {
    const displacement = position - destination;
    const coefficient = currentVelocity + omega * displacement;
    const decay = Math.exp(-omega * seconds);
    return {
      position: destination + (displacement + coefficient * seconds) * decay,
      velocity: (currentVelocity - omega * coefficient * seconds) * decay,
    };
  };
  const x = stepAxis(current.x, target.x, speed.x);
  const y = stepAxis(current.y, target.y, speed.y);
  return finalize(
    { x: x.position, y: y.position },
    { x: x.velocity, y: y.velocity },
  );
}

export function isLabelOffsetSettled(offset, targetOffset, velocity) {
  const current = cloneOffset(offset);
  const target = cloneOffset(targetOffset, current.x, current.y);
  const speed = cloneOffset(velocity);
  return Math.hypot(current.x - target.x, current.y - target.y)
      <= LABEL_OFFSET_POSITION_EPSILON_PX
    && Math.hypot(speed.x, speed.y) <= LABEL_OFFSET_SPEED_EPSILON_PX_PER_SECOND;
}

function observationMap(observations) {
  if (observations instanceof Map) return observations;
  const source = observations?.displayedObservations ?? observations ?? [];
  const values = Array.isArray(source)
    ? source
    : source instanceof Map
      ? [...source.values()]
      : Object.values(source);
  const result = new Map();
  for (const observation of values) {
    if (!observation || (observation.handle == null && observation.id == null)) continue;
    const handle = normalizeLabelHandle(
      observation.handle ?? observation.id,
      observation.identityEpoch ?? 0,
    );
    if (!handle) continue;
    result.set(labelHandleKey(handle), observation);
  }
  return result;
}

function targetMap(targetEntries) {
  const result = new Map();
  for (const entry of targetEntries ?? []) {
    const key = entry.key ?? labelHandleKey(entry.handle ?? entry.id, entry.identityEpoch ?? 0);
    if (key) result.set(key, entry);
  }
  return result;
}

function placementOptions(entry, observation, previousSlot) {
  const currentObservation = observation?.currentProjection === false
    && observation?.placementProjectionUsable !== true
    ? null
    : observation;
  const rawOptions = entry?.placementOptions
    ?? entry?.slots
    ?? currentObservation?.placementOptions
    ?? currentObservation?.slots;
  const effectiveGapPx = normalizeLabelOffsetPx(
    entry?.gapPx ?? entry?.offsetPx ?? currentObservation?.gapPx ?? currentObservation?.offsetPx,
  );
  let options = [];
  if (Array.isArray(rawOptions)) {
    options = rawOptions.map((option, index) => {
      if (typeof option === 'string') return { slot: option };
      return { ...option, slot: option.slot ?? DEFAULT_SLOTS[index] ?? `slot-${index}` };
    });
  }

  if (options.length === 0) {
    const anchorX = currentObservation?.anchorX ?? entry?.anchorX;
    const anchorY = currentObservation?.anchorY ?? entry?.anchorY;
    const widthPx = currentObservation?.widthPx ?? entry?.widthPx;
    const heightPx = currentObservation?.heightPx ?? entry?.heightPx;
    if ([anchorX, anchorY, widthPx, heightPx].every(Number.isFinite)) {
      const preferred = entry?.slot ?? currentObservation?.slot ?? DEFAULT_SLOTS[0];
      const slots = [preferred, ...DEFAULT_SLOTS.filter((slot) => slot !== preferred)];
      options = slots.map((slot) => {
        const rect = resolveLabelSlotRect({
          slot,
          anchorX,
          anchorY,
          widthPx,
          heightPx,
          offsetPx: effectiveGapPx,
        });
        return {
          slot,
          gapPx: effectiveGapPx,
          offset: { x: rect.offsetX, y: rect.offsetY },
          rect,
        };
      });
    } else {
      options.push({
        slot: entry?.slot ?? currentObservation?.slot ?? previousSlot ?? DEFAULT_SLOTS[0],
        offset: entry?.offset ?? currentObservation?.targetOffset ?? currentObservation?.offset,
        rect: entry?.rect ?? entry?.rectangle ?? currentObservation?.rect ?? currentObservation?.rectangle,
      });
    }
  }

  const anchorX = currentObservation?.anchorX ?? entry?.anchorX ?? 0;
  const anchorY = currentObservation?.anchorY ?? entry?.anchorY ?? 0;
  const currentWidth = currentObservation?.widthPx ?? entry?.widthPx;
  const currentHeight = currentObservation?.heightPx ?? entry?.heightPx;
  const hasCurrentGeometry = Number.isFinite(currentObservation?.anchorX)
    && Number.isFinite(currentObservation?.anchorY)
    && Number.isFinite(currentWidth)
    && Number.isFinite(currentHeight);
  const normalized = options.map((option) => {
    const offset = cloneOffset(
      option.offset,
      option.offsetX ?? entry?.offset?.x ?? entry?.offsetX ?? 0,
      option.offsetY ?? entry?.offset?.y ?? entry?.offsetY ?? 0,
    );
    let rect = hasCurrentGeometry
      ? {
          x: anchorX + offset.x,
          y: anchorY + offset.y,
          width: Number(currentWidth),
          height: Number(currentHeight),
        }
      : normalizeRect(option.rect ?? option.rectangle);
    if (!rect) rect = normalizeRect(currentObservation?.rect ?? currentObservation?.rectangle ?? entry?.rect ?? entry?.rectangle);
    if (!rect && Number.isFinite(entry?.widthPx) && Number.isFinite(entry?.heightPx)) {
      rect = {
        x: anchorX + offset.x,
        y: anchorY + offset.y,
        width: entry.widthPx,
        height: entry.heightPx,
      };
    }
    return {
      slot: option.slot,
      gapPx: normalizeLabelOffsetPx(option.gapPx ?? option.offsetPx, effectiveGapPx),
      offset,
      rect,
    };
  });

  if (previousSlot == null) return normalized;
  return normalized.sort((left, right) => {
    if (left.slot === previousSlot) return -1;
    if (right.slot === previousSlot) return 1;
    return DEFAULT_SLOTS.indexOf(left.slot) - DEFAULT_SLOTS.indexOf(right.slot);
  });
}

function stateKey(state) {
  if (state.key) return state.key;
  const handle = normalizeLabelHandle(state.handle ?? state.id, state.identityEpoch ?? 0);
  return handle ? labelHandleKey(handle) : null;
}

function resolveCurrentRect(state, observation) {
  const observed = observation?.currentProjection === false
    ? null
    : normalizeRect(observation?.rect ?? observation?.rectangle);
  if (observed) return observed;
  return normalizeRect(state.rectangle ?? state.rect);
}

/**
 * Pure placement resolver for a LabelTransitionManager proposal. Persistent
 * slot/offset state remains on DisplayedLabelState and is applied only when the
 * manager commits the returned resolution.
 */
export class LabelPlacementTracker {
  constructor(options = {}) {
    this.config = Object.freeze({
      entryClearancePx: finiteNonNegative(options.entryClearancePx, 6),
      retainedClearancePx: finiteNonNegative(options.retainedClearancePx, 2),
      handoffOpacityThreshold: Math.max(0, Math.min(1,
        Number.isFinite(options.handoffOpacityThreshold) ? options.handoffOpacityThreshold : 0.5)),
      springAngularFrequency: finiteNonNegative(options.springAngularFrequency, 18),
      animateOffsets: options.animateOffsets !== false,
      slotSwitchDwellMs: finiteNonNegative(options.slotSwitchDwellMs, 180),
      slotSwitchCooldownMs: finiteNonNegative(options.slotSwitchCooldownMs, 1000),
      slotSwitchMinOverlapPx2: finiteNonNegative(options.slotSwitchMinOverlapPx2, 16),
      maxResolvedLabels: Number.isFinite(options.maxResolvedLabels) && options.maxResolvedLabels > 0
        ? Math.floor(options.maxResolvedLabels)
        : 480,
      requireGeometry: options.requireGeometry === true,
      requireCurrentChallengerObservation: options.requireCurrentChallengerObservation === true,
    });
  }

  /**
   * Resolve is intentionally side-effect free. `now` is supplied by the caller
   * (normally Scheduler.now); no clock or timer is read here.
   */
  resolve({
    proposal,
    displayedState = proposal?.projectedDisplayedState ?? [],
    target = null,
    observations = proposal?.observations ?? [],
    now = proposal?.now,
    config = null,
  }) {
    if (!proposal || !Number.isFinite(now)) {
      throw new TypeError('LabelPlacementTracker.resolve requires a proposal and finite Scheduler time');
    }
    const entryClearancePx = finiteNonNegative(
      config?.entryClearancePx,
      this.config.entryClearancePx,
    );
    const retainedClearancePx = finiteNonNegative(
      config?.retainedClearancePx,
      this.config.retainedClearancePx,
    );
    const observationsByKey = observationMap(observations);
    const targetsByKey = targetMap(target?.entries ?? proposal.targetEntries);
    const requireCurrentChallengerObservation = config?.requireCurrentChallengerObservation == null
      ? this.config.requireCurrentChallengerObservation
      : config.requireCurrentChallengerObservation === true;
    const alignSharedToCanonical = config?.alignSharedToCanonical === true;
    const ignoreExitingBlockers = config?.ignoreExitingBlockers === true;
    const forceCanonicalAdoption = config?.forceCanonicalAdoption === true;
    const hasCurrentChallengerObservation = (observation) => Boolean(
      observation
      && (
        observation.currentProjection !== false
        || observation.placementProjectionUsable === true
      )
      && Number.isFinite(observation.anchorX)
      && Number.isFinite(observation.anchorY)
    );
    const isBoundedLagObservation = (observation) => (
      observation?.projectionFreshness === 'bounded-lag'
    );
    // Proposed actions are not accepted actions. Moving a resident to reserve
    // geometry here made rejected challengers leave behind visible slot
    // motion. Challenger geometry is therefore considered only by the bounded
    // handoff/entry solver below, where it is either accepted atomically with
    // its membership action or has no effect at all.
    const stateByKey = new Map();
    // The proposal's projected state contains fade/dwell progress for this exact
    // Scheduler time. The optional external state is only a compatibility
    // fallback and must not replace that transactional snapshot.
    const states = (proposal.projectedDisplayedState ?? displayedState ?? [])
      .slice(0, this.config.maxResolvedLabels);
    for (const state of states) {
      const key = stateKey(state);
      if (key) stateByKey.set(key, state);
    }

    const exitActionByKey = new Map();
    for (const action of proposal.actions) {
      if (action.type === 'exit') exitActionByKey.set(action.key, action);
      if (action.type === 'replace') exitActionByKey.set(action.incumbentKey, action);
    }

    const placementUpdates = new Map();
    const blockers = [];
    let canonicalAlignedCount = 0;
    const sortedStates = [...stateByKey.entries()].sort(([left], [right]) => left.localeCompare(right));
    for (const [key, state] of sortedStates) {
      const observed = observationsByKey.get(key);
      const targetEntry = targetsByKey.get(key);
      // A proven-current material endpoint owns exact canonical geometry.
      // Sparse resident observations may still be missing or one bounded read
      // behind; preferring them here serializes one canonical cohort across
      // later frames. Use the target itself as geometry authority instead.
      const observation = forceCanonicalAdoption && targetEntry ? null : observed;
      const options = placementOptions(targetEntry, observation, state.slot);
      const deltaMs = Number.isFinite(state.placementUpdatedAt)
        ? Math.max(0, now - state.placementUpdatedAt)
        : 0;
      const candidates = options.map((option) => {
        const targetOffset = option?.offset ?? cloneOffset(state.targetOffset ?? state.offset);
        const spring = this.config.animateOffsets
          ? stepCriticallyDampedOffset({
              offset: state.offset,
              targetOffset,
              velocity: state.offsetVelocity,
              deltaMs,
              angularFrequency: this.config.springAngularFrequency,
            })
          : { offset: cloneOffset(targetOffset), velocity: { x: 0, y: 0 }, settled: true };
        const baseRect = option?.rect ?? resolveCurrentRect(state, observation);
        const targetDelta = {
          x: spring.offset.x - targetOffset.x,
          y: spring.offset.y - targetOffset.y,
        };
        const rectangle = shiftedRect(baseRect, targetDelta.x, targetDelta.y);
        return {
          option,
          targetOffset,
          spring,
          rectangle,
          targetRectangle: normalizeRect(option?.rect ?? option?.rectangle),
        };
      });

      const previous = candidates.find((candidate) => candidate.option?.slot === state.slot)
        ?? candidates[0]
        ?? null;
      let selected = previous;
      let pendingSlot = null;
      let pendingSlotSince = null;
      let slotChangedAt = Number.isFinite(state.slotChangedAt)
        ? state.slotChangedAt
        : Number.isFinite(state.admittedAt)
          ? state.admittedAt
          : now;
      const canonicalAlignmentApplied = Boolean(
        alignSharedToCanonical
        && targetEntry
        && (
          forceCanonicalAdoption
          || hasCurrentChallengerObservation(observation)
        ),
      );

      if (canonicalAlignmentApplied) {
        const canonical = candidates.find((candidate) => (
          candidate.option?.slot === targetEntry.slot
        )) ?? candidates[0] ?? previous;
        if (canonical) {
          selected = canonical;
          pendingSlot = null;
          pendingSlotSince = null;
          if (canonical.option?.slot !== state.slot) {
            slotChangedAt = now;
            canonicalAlignedCount += 1;
          }
        }
      }

      // Slot selection uses target rectangles, not the spring's transient
      // rectangle. Testing the in-flight rectangle caused the destination to
      // change again on nearly every frame while the spring was still moving.
      // Existing slots use the smaller retained clearance. Alternatives must
      // be clean at the wider entry clearance and materially improve a real
      // overlap, so clearance-only contact remains inside the dead band.
      const previousTargetRect = previous?.targetRectangle;
      const previousConflicts = previousTargetRect
        ? blockers.filter((blocker) => (
            rectanglesConflict(previousTargetRect, blocker.rectangle, retainedClearancePx)
          ))
        : [];
      const previousOverlapArea = previousTargetRect
        ? previousConflicts.reduce((total, blocker) => (
            total + rectangleOverlapArea(previousTargetRect, blocker.rectangle)
          ), 0)
        : Number.POSITIVE_INFINITY;
      const mayRetarget = Boolean(targetEntry)
        && state.state !== 'exiting'
        && previousConflicts.length > 0
        && previousOverlapArea >= this.config.slotSwitchMinOverlapPx2;

      if (!canonicalAlignmentApplied && mayRetarget) {
        const alternative = candidates.find((candidate) => (
          candidate !== previous
          && candidate.targetRectangle
          && !blockers.some((blocker) => (
            rectanglesConflict(candidate.targetRectangle, blocker.rectangle, entryClearancePx)
          ))
        ));
        if (alternative) {
          const samePendingSlot = state.pendingSlot === alternative.option?.slot
            && Number.isFinite(state.pendingSlotSince);
          pendingSlot = alternative.option?.slot ?? null;
          pendingSlotSince = samePendingSlot ? state.pendingSlotSince : now;
          const candidateAgeMs = samePendingSlot ? Math.max(0, now - state.pendingSlotSince) : 0;
          const slotAgeMs = Math.max(0, now - slotChangedAt);
          if (candidateAgeMs >= this.config.slotSwitchDwellMs
            && slotAgeMs >= this.config.slotSwitchCooldownMs) {
            selected = alternative;
            pendingSlot = null;
            pendingSlotSince = null;
            slotChangedAt = now;
          }
        }
      }
      const option = selected?.option;
      const targetOffset = selected?.targetOffset ?? cloneOffset(state.targetOffset ?? state.offset);
      const changesCanonicalSlot = canonicalAlignmentApplied
        && option?.slot !== state.slot;
      const spring = changesCanonicalSlot && this.config.animateOffsets
        ? {
            // The canonical target is a new spring destination, not elapsed
            // animation work. Preserve the live offset/velocity on this first
            // frame so a long time since the previous placement tick cannot
            // be integrated as an immediate jump.
            offset: cloneOffset(state.offset),
            velocity: cloneOffset(state.offsetVelocity),
          }
        : selected?.spring ?? {
        offset: cloneOffset(state.offset),
        velocity: cloneOffset(state.offsetVelocity),
      };
      const rectangle = changesCanonicalSlot && selected?.targetRectangle
        ? shiftedRect(
            selected.targetRectangle,
            spring.offset.x - targetOffset.x,
            spring.offset.y - targetOffset.y,
          )
        : selected?.rectangle ?? resolveCurrentRect(state, observation);
      placementUpdates.set(key, {
        slot: option?.slot ?? state.slot,
        offset: spring.offset,
        targetOffset,
        offsetVelocity: spring.velocity,
        rectangle,
        pendingSlot,
        pendingSlotSince,
        slotChangedAt,
      });

      const exitAction = exitActionByKey.get(key);
      const isReliableExit = exitAction?.hardInvalid === true;
      const releasedByCanonicalAdoption = forceCanonicalAdoption && Boolean(exitAction);
      const reservesSpace = !isReliableExit
        && !releasedByCanonicalAdoption
        && !(ignoreExitingBlockers && state.state === 'exiting')
        && !(state.state === 'exiting' && state.opacity <= this.config.handoffOpacityThreshold);
      const reservationRectangle = canonicalAlignmentApplied
        ? selected?.targetRectangle ?? rectangle
        : rectangle;
      if (reservationRectangle && reservesSpace) {
        blockers.push({ key, rectangle: reservationRectangle, retained: true });
      }
    }

    const acceptedActionIds = [];
    const rejectedActions = [];
    const conditionalPlacementUpdates = new Map();
    let conditionalRelocationCount = 0;
    let checkedPlacements = 0;
    let replacementSubsetsChecked = 0;
    // Every phase resolves the same immutable challenger geometry. Reuse its
    // normalized slots across subset searches and multi-blocker handoffs.
    const challengerOptions = new Map();
    const optionsForAction = (action) => {
      if (challengerOptions.has(action.actionId)) return challengerOptions.get(action.actionId);
      const observation = forceCanonicalAdoption ? null : observationsByKey.get(action.challenger.key);
      const options = requireCurrentChallengerObservation && !forceCanonicalAdoption
        && !hasCurrentChallengerObservation(observation)
        ? [] : placementOptions(action.challenger, observation, null);
      challengerOptions.set(action.actionId, options);
      return options;
    };
    // These blocker arrays are append-only during resolve. Reuse the exact
    // collision list when trying another incumbent for the same slot; scan
    // appended challenger rectangles before returning a cached list.
    const optionConflictsByField = new WeakMap();
    const conflictRecordForOption = (option, activeBlockers) => {
      let field = optionConflictsByField.get(activeBlockers);
      if (!field) { field = new Map(); optionConflictsByField.set(activeBlockers, field); }
      let record = field.get(option);
      if (!record) { record = { scanned: 0, conflicts: [] }; field.set(option, record); }
      return record;
    };
    const conflictsForOption = (option, activeBlockers) => {
      const record = conflictRecordForOption(option, activeBlockers);
      if (option.rect) {
        for (let i = record.scanned; i < activeBlockers.length; i += 1) {
          const blocker = activeBlockers[i];
          if (rectanglesConflict(option.rect, blocker.rectangle, entryClearancePx)) {
            record.conflicts.push(blocker);
          }
        }
      }
      record.scanned = activeBlockers.length;
      return record.conflicts;
    };
    const hasOptionConflict = (option, activeBlockers, ignoredKeys) => {
      if (!option.rect) return false;
      const record = conflictRecordForOption(option, activeBlockers);
      if (record.conflicts.some(blocker => !ignoredKeys?.has(blocker.key))) return true;
      // Preserve the cheap early exit on first use. Later incumbent attempts
      // resume this scan only if every known blocker is now ignored.
      while (record.scanned < activeBlockers.length) {
        const blocker = activeBlockers[record.scanned++];
        if (!rectanglesConflict(option.rect, blocker.rectangle, entryClearancePx)) continue;
        record.conflicts.push(blocker);
        if (!ignoredKeys?.has(blocker.key)) return true;
      }
      return false;
    };
    const findAcceptedOption = (action, activeBlockers, ignoredBlockerKeys = null) => {
      const entry = action.challenger;
      const observed = observationsByKey.get(entry.key);
      const observation = forceCanonicalAdoption ? null : observed;
      if (requireCurrentChallengerObservation
        && !forceCanonicalAdoption
        && !hasCurrentChallengerObservation(observation)) return null;
      const options = optionsForAction(action);
      for (const option of options) {
        checkedPlacements += 1;
        if (!option.rect && this.config.requireGeometry) continue;
        const conflict = hasOptionConflict(option, activeBlockers, ignoredBlockerKeys);
        if (!conflict) return option;
      }
      return null;
    };
    const solveRetainedRelocations = (action, challengerOption, activeBlockers, ignoredKeys) => {
      if (!challengerOption?.rect) return new Map();
      const conflicts = conflictsForOption(challengerOption, activeBlockers)
        .filter((blocker) => !ignoredKeys.has(blocker.key));
      if (conflicts.length === 0) return new Map();
      if (conflicts.length > MAX_ATOMIC_RETAINED_RELOCATIONS - conditionalRelocationCount) {
        return null;
      }

      const movable = [];
      for (const blocker of conflicts) {
        const state = stateByKey.get(blocker.key);
        const entry = targetsByKey.get(blocker.key);
        const observation = observationsByKey.get(blocker.key);
        if (!state || !entry || state.state === 'exiting') return null;
        const slotChangedAt = Number.isFinite(state.slotChangedAt)
          ? state.slotChangedAt
          : Number.isFinite(state.admittedAt)
            ? state.admittedAt
            : now;
        if (now - slotChangedAt < this.config.slotSwitchCooldownMs) return null;
        const alternatives = placementOptions(entry, observation, state.slot)
          .filter((option) => option.slot !== state.slot && option.rect)
          .sort((left, right) => {
            if (left.slot === entry.slot) return -1;
            if (right.slot === entry.slot) return 1;
            return DEFAULT_SLOTS.indexOf(left.slot) - DEFAULT_SLOTS.indexOf(right.slot);
          });
        if (alternatives.length === 0) return null;
        movable.push({ blocker, state, alternatives });
      }
      movable.sort((left, right) => left.blocker.key.localeCompare(right.blocker.key));

      const movingKeys = new Set(movable.map(({ blocker }) => blocker.key));
      const fixedBlockers = activeBlockers.filter((blocker) => (
        !ignoredKeys.has(blocker.key) && !movingKeys.has(blocker.key)
      ));
      const reserved = [{ key: action.challenger.key, rectangle: challengerOption.rect }];
      const placements = new Map();
      const search = (index) => {
        if (index >= movable.length) return true;
        const { blocker, state, alternatives } = movable[index];
        for (const option of alternatives) {
          checkedPlacements += 1;
          const blocked = [...fixedBlockers, ...reserved].some((other) => (
            rectanglesConflict(option.rect, other.rectangle, entryClearancePx)
          ));
          if (blocked) continue;
          const targetOffset = cloneOffset(option.offset);
          const deltaMs = Number.isFinite(state.placementUpdatedAt)
            ? Math.max(0, now - state.placementUpdatedAt)
            : 0;
          const spring = this.config.animateOffsets
            ? stepCriticallyDampedOffset({
                offset: state.offset,
                targetOffset,
                velocity: state.offsetVelocity,
                deltaMs,
                angularFrequency: this.config.springAngularFrequency,
              })
            : { offset: cloneOffset(targetOffset), velocity: { x: 0, y: 0 }, settled: true };
          const rectangle = shiftedRect(
            option.rect,
            spring.offset.x - targetOffset.x,
            spring.offset.y - targetOffset.y,
          );
          placements.set(blocker.key, {
            slot: option.slot,
            offset: spring.offset,
            targetOffset,
            offsetVelocity: spring.velocity,
            rectangle,
            pendingSlot: null,
            pendingSlotSince: null,
            slotChangedAt: now,
          });
          reserved.push({ key: blocker.key, rectangle: option.rect });
          if (search(index + 1)) return true;
          reserved.pop();
          placements.delete(blocker.key);
        }
        return false;
      };
      return search(0) ? placements : null;
    };
    const applyAcceptedPlacement = (action, acceptedOption) => {
      const entry = action.challenger;
      acceptedActionIds.push(action.actionId);
      placementUpdates.set(entry.key, {
        slot: acceptedOption.slot,
        offset: cloneOffset(acceptedOption.offset),
        targetOffset: cloneOffset(acceptedOption.offset),
        offsetVelocity: { x: 0, y: 0 },
        rectangle: acceptedOption.rect,
      });
    };
    const rejectPlacement = (action) => {
      rejectedActions.push({
        actionId: action.actionId,
        type: action.type,
        key: action.challenger.key,
        reason: 'no-entry-placement',
      });
    };

    for (const action of proposal.actions) {
      if (action.type === 'exit') acceptedActionIds.push(action.actionId);
    }

    const replacementActions = proposal.actions.filter((action) => action.type === 'replace');
    // Ordinary exits already own these residents for this transaction. They
    // continue reserving geometry during their fade, but cannot also be
    // consumed by a replacement re-pair or unblock exit.
    const standaloneExitKeys = new Set(
      proposal.actions
        .filter((action) => action.type === 'exit')
        .map((action) => action.key),
    );
    const acceptedReplacementPlacements = new Map();
    const acceptedReplacementIncumbents = new Map();
    const acceptedReplacementIncumbentGroups = new Map();
    const replacementExitOnlyActionIds = new Set();
    const replacementWaitingOnExits = new Set();
    const replacementTimeAllowance = Number.isFinite(proposal.replacementTokenAllowance)
      ? Math.max(0, Math.floor(proposal.replacementTokenAllowance))
      : replacementActions.length;
    const eligibleIncumbentsByAction = new Map();
    const eligibleIncumbentKeys = (action) => {
      if (eligibleIncumbentsByAction.has(action.actionId)) {
        return eligibleIncumbentsByAction.get(action.actionId);
      }
      const values = Array.isArray(action.eligibleIncumbents)
        ? action.eligibleIncumbents.map((entry) => entry?.key)
        : [action.incumbentKey];
      const keys = [...new Set(values.filter((key) => (
        typeof key === 'string' && key && !standaloneExitKeys.has(key)
      )))];
      eligibleIncumbentsByAction.set(action.actionId, keys);
      return keys;
    };
    const allEligibleIncumbentKeys = new Set(replacementActions.flatMap(eligibleIncumbentKeys));
    let minimumReplacementBlockers = Number.POSITIVE_INFINITY;
    let minimumUnreplaceableBlockers = Number.POSITIVE_INFINITY;
    for (const action of replacementActions.slice(0, replacementTimeAllowance)) {
      const observed = observationsByKey.get(action.challenger.key);
      const observation = forceCanonicalAdoption ? null : observed;
      if (requireCurrentChallengerObservation
        && !forceCanonicalAdoption
        && !hasCurrentChallengerObservation(observation)) continue;
      for (const option of optionsForAction(action)) {
        if (!option.rect && this.config.requireGeometry) continue;
        const conflicts = option.rect
          ? blockers.filter((blocker) => (
              rectanglesConflict(option.rect, blocker.rectangle, entryClearancePx)
            ))
          : [];
        const unreplaceable = conflicts.filter((blocker) => (
          !allEligibleIncumbentKeys.has(blocker.key)
        ));
        minimumReplacementBlockers = Math.min(minimumReplacementBlockers, conflicts.length);
        minimumUnreplaceableBlockers = Math.min(
          minimumUnreplaceableBlockers,
          unreplaceable.length,
        );
      }
    }
    const matchIncumbents = (actions, requiredKeys) => {
      const eligibleByAction = new Map(actions.map((action) => [
        action.actionId,
        eligibleIncumbentKeys(action),
      ]));
      const eligibleUnion = new Set([...eligibleByAction.values()].flat());
      if (eligibleUnion.size < actions.length
        || [...eligibleByAction.values()].some(keys => keys.length === 0)
        || [...requiredKeys].some(key => !eligibleUnion.has(key))) return null;
      const assignment = new Map();
      const usedKeys = new Set();
      const required = [...requiredKeys].sort();

      const fillRemaining = (index) => {
        if (index >= actions.length) return new Map(assignment);
        const action = actions[index];
        if (assignment.has(action.actionId)) return fillRemaining(index + 1);
        for (const key of eligibleByAction.get(action.actionId) ?? []) {
          if (usedKeys.has(key)) continue;
          assignment.set(action.actionId, key);
          usedKeys.add(key);
          const result = fillRemaining(index + 1);
          if (result) return result;
          usedKeys.delete(key);
          assignment.delete(action.actionId);
        }
        return null;
      };

      const assignRequired = (index) => {
        if (index >= required.length) return fillRemaining(0);
        const key = required[index];
        for (const action of actions) {
          if (assignment.has(action.actionId)) continue;
          if (!(eligibleByAction.get(action.actionId) ?? []).includes(key)) continue;
          assignment.set(action.actionId, key);
          usedKeys.add(key);
          const result = assignRequired(index + 1);
          if (result) return result;
          usedKeys.delete(key);
          assignment.delete(action.actionId);
        }
        return null;
      };
      return assignRequired(0);
    };
    // A proven exact-current material endpoint is already a collision-solved
    // canonical field. Re-running its rectangles through the ordinary wider
    // entry-clearance gate can reject a subset that the canonical selector
    // deliberately accepted, splitting one endpoint into several render-frame
    // waves. Resolve the complete bounded identity delta transactionally:
    // every challenger receives its canonical rectangle and every proposed
    // incumbent is matched exactly once, or none of this fast path is used.
    // This changes no eligibility: all actions were admitted by the
    // Scheduler-time transition plan before placement sees them.
    let canonicalCohortResolved = false;
    if (forceCanonicalAdoption && replacementActions.length > 0) {
      const incumbentKeys = matchIncumbents(replacementActions, new Set());
      const canonicalPlacements = new Map();
      if (incumbentKeys?.size === replacementActions.length) {
        for (const action of replacementActions) {
          const entry = action.challenger;
          const options = placementOptions(entry, null, null);
          const option = options.find((candidate) => candidate.slot === entry.slot)
            ?? options[0]
            ?? null;
          if (!option || (this.config.requireGeometry && !option.rect)) {
            canonicalPlacements.clear();
            break;
          }
          canonicalPlacements.set(action.actionId, option);
        }
      }
      if (canonicalPlacements.size === replacementActions.length) {
        for (const [actionId, option] of canonicalPlacements) {
          acceptedReplacementPlacements.set(actionId, option);
        }
        for (const [actionId, incumbentKey] of incumbentKeys) {
          acceptedReplacementIncumbents.set(actionId, incumbentKey);
        }
        canonicalCohortResolved = true;
      }
    }
    const solveReplacementGroup = (actions) => {
      // Reject a stale or entirely blocked later action before exploring all
      // combinations of earlier slots. This is the same exact search/order,
      // with invariant resident collisions evaluated once per option.
      if (actions.some(action => optionsForAction(action).length === 0)) return null;
      const eligibleUnion = new Set(actions.flatMap(eligibleIncumbentKeys));
      const prepared = [];
      for (const action of actions) {
        const observation = observationsByKey.get(action.challenger.key);
        const alternatives = [];
        for (const option of optionsForAction(action)) {
          if (!option.rect && this.config.requireGeometry) continue;
          const conflicts = conflictsForOption(option, blockers).map(blocker => blocker.key);
          const required = new Set(conflicts);
          const feasible = conflicts.every(key => eligibleUnion.has(key))
            && (forceCanonicalAdoption || !isBoundedLagObservation(observation)
              || conflicts.length <= 1);
          if (feasible && required.size <= actions.length) alternatives.push({ option, required });
        }
        if (alternatives.length === 0) return null;
        prepared.push(alternatives);
      }
      const placements = new Map();
      const challengerBlockers = [];
      const incumbentMatches = new Map();
      const search = (index, requiredKeys) => {
        if (index >= actions.length) {
          const signature = JSON.stringify([...requiredKeys].sort());
          if (!incumbentMatches.has(signature)) {
            incumbentMatches.set(signature, matchIncumbents(actions, requiredKeys));
          }
          const incumbentKeys = incumbentMatches.get(signature);
          return incumbentKeys ? { placements: new Map(placements), incumbentKeys } : null;
        }
        const action = actions[index];
        for (const { option, required } of prepared[index]) {
          checkedPlacements += 1;
          if (option.rect && challengerBlockers.some((blocker) => (
            rectanglesConflict(option.rect, blocker.rectangle, entryClearancePx)
          ))) continue;
          const nextRequired = new Set(requiredKeys);
          for (const key of required) nextRequired.add(key);
          if (nextRequired.size > actions.length) continue;
          placements.set(action.actionId, option);
          if (option.rect) challengerBlockers.push({ key: action.challenger.key, rectangle: option.rect, retained: false });
          const result = search(index + 1, nextRequired);
          if (result) return result;
          if (option.rect) challengerBlockers.pop();
          placements.delete(action.actionId);
        }
        return null;
      };
      return search(0, new Set());
    };
    if (!canonicalCohortResolved
      && replacementActions.length > 0
      && replacementActions.length <= MAX_ATOMIC_REPLACEMENT_GROUP) {
      const masks = [];
      const maskLimit = 1 << replacementActions.length;
      for (let mask = 1; mask < maskLimit; mask += 1) {
        let count = 0;
        for (let bit = mask; bit; bit >>>= 1) count += bit & 1;
        if (count <= replacementTimeAllowance) masks.push({ mask, count });
      }
      // Prefer the largest feasible handoff allowed by accumulated Scheduler
      // time, then earlier/higher-priority transition actions.
      masks.sort((left, right) => right.count - left.count || left.mask - right.mask);
      for (const { mask } of masks) {
        replacementSubsetsChecked += 1;
        const actions = replacementActions.filter((_, index) => (mask & (1 << index)) !== 0);
        const solved = solveReplacementGroup(actions);
        if (!solved) continue;
        for (const [actionId, option] of solved.placements) {
          acceptedReplacementPlacements.set(actionId, option);
        }
        for (const [actionId, incumbentKey] of solved.incumbentKeys) {
          acceptedReplacementIncumbents.set(actionId, incumbentKey);
        }
        break;
      }
    } else if (!canonicalCohortResolved) {
      // The exact subset search is intentionally bounded. Larger elapsed-time
      // allowances use deterministic greedy placement without imposing a
      // render-callback throughput cap.
      const exitedIncumbentKeys = new Set();
      const greedyBlockers = [...blockers];
      for (const action of replacementActions) {
        if (acceptedReplacementPlacements.size >= replacementTimeAllowance) break;
        let acceptedOption = null;
        let acceptedIncumbentKey = null;
        for (const incumbentKey of eligibleIncumbentKeys(action)) {
          if (exitedIncumbentKeys.has(incumbentKey)) continue;
          acceptedOption = findAcceptedOption(
            action,
            greedyBlockers,
            new Set([...exitedIncumbentKeys, incumbentKey]),
          );
          if (acceptedOption) {
            acceptedIncumbentKey = incumbentKey;
            break;
          }
        }
        // Preserve canonical priority. If the next challenger needs an atomic
        // multi-blocker handoff, resolve that before admitting lower-priority
        // simple replacements with the same elapsed-time budget.
        if (!acceptedOption || !acceptedIncumbentKey) break;
        acceptedReplacementPlacements.set(action.actionId, acceptedOption);
        acceptedReplacementIncumbents.set(action.actionId, acceptedIncumbentKey);
        exitedIncumbentKeys.add(acceptedIncumbentKey);
        if (acceptedOption.rect) {
          greedyBlockers.push({
            key: action.challenger.key,
            rectangle: acceptedOption.rect,
            retained: false,
          });
        }
      }
    }

    if (replacementActions.length > 0
      && acceptedReplacementPlacements.size < replacementTimeAllowance) {
      // A single canonical rectangle may cover several obsolete residents. A
      // one-to-one assignment cannot solve that geometry even though every
      // blocker is an eligible display-only incumbent. Prefer one bounded,
      // atomic handoff: all blockers begin exiting while the challenger begins
      // entering in this transaction. The sorted key group is passed to the
      // transition manager so commit remains deterministic and spends one
      // logical replacement token.
      const maxAtomicBlockers = Math.min(
        MAX_ATOMIC_REPLACEMENT_GROUP,
        Math.max(
          1,
          Math.floor(Number(proposal.config?.maxReplacementBlockersPerAction) || 3),
        ),
      );
      const existingExitingCount = states.filter((state) => state.state === 'exiting').length;
      const plannedHardExitingCount = proposal.actions.filter((action) => (
        action.type === 'exit' && action.hardInvalid === true && action.immediate !== true
      )).length;
      const maxExiting = Number.isFinite(proposal.config?.maxExiting)
        ? Math.max(0, Math.floor(proposal.config.maxExiting))
        : Number.POSITIVE_INFINITY;
      const maxEntering = Number.isFinite(proposal.config?.maxEntering)
        ? Math.max(0, Math.floor(proposal.config.maxEntering))
        : Number.POSITIVE_INFINITY;
      const maxResidents = Number.isFinite(proposal.config?.maxResidents)
        ? Math.max(0, Math.floor(proposal.config.maxResidents))
        : Number.POSITIVE_INFINITY;
      const existingEnteringCount = states.filter((state) => state.state === 'entering').length;

      const scheduledExitKeys = new Set(acceptedReplacementIncumbents.values());
      const scheduledEntryRects = [...acceptedReplacementPlacements.values()]
        .map((option) => option.rect)
        .filter(Boolean);
      for (const action of replacementActions) {
        if (acceptedReplacementPlacements.size >= replacementTimeAllowance) break;
        if (acceptedReplacementPlacements.has(action.actionId)) continue;
        const eligibleKeys = new Set(eligibleIncumbentKeys(action));
        const observed = observationsByKey.get(action.challenger.key);
        const observation = forceCanonicalAdoption ? null : observed;
        if (requireCurrentChallengerObservation
          && !forceCanonicalAdoption
          && !hasCurrentChallengerObservation(observation)) continue;
        if (!forceCanonicalAdoption && isBoundedLagObservation(observation)) continue;
        for (const option of optionsForAction(action)) {
          checkedPlacements += 1;
          if (!option.rect && this.config.requireGeometry) continue;
          const conflicts = option.rect
            ? blockers.filter((blocker) => (
                !scheduledExitKeys.has(blocker.key)
                && rectanglesConflict(option.rect, blocker.rectangle, entryClearancePx)
              ))
            : [];
          if (conflicts.length <= 1 || conflicts.length > maxAtomicBlockers) continue;
          if (conflicts.some((blocker) => !eligibleKeys.has(blocker.key))) continue;
          if (option.rect && scheduledEntryRects.some((rect) => (
            rectanglesConflict(option.rect, rect, entryClearancePx)
          ))) continue;
          if (existingExitingCount + plannedHardExitingCount
            + scheduledExitKeys.size + conflicts.length > maxExiting) {
            continue;
          }
          if (existingEnteringCount + acceptedReplacementPlacements.size + 1 > maxEntering
            || states.length + acceptedReplacementPlacements.size + 1 > maxResidents) {
            continue;
          }

          const incumbentKeys = conflicts.map((blocker) => blocker.key).sort();
          acceptedReplacementPlacements.set(action.actionId, option);
          acceptedReplacementIncumbents.set(action.actionId, incumbentKeys[0]);
          acceptedReplacementIncumbentGroups.set(action.actionId, incumbentKeys);
          for (const key of incumbentKeys) scheduledExitKeys.add(key);
          if (option.rect) scheduledEntryRects.push(option.rect);
          break;
        }
      }
    }

    if (replacementActions.length > 0 && acceptedReplacementPlacements.size === 0) {
      // A canonical challenger may be blocked by a resident that is itself in
      // the target. Replacing that resident would move away from convergence,
      // while rejecting forever deadlocks the target. Resolve one small,
      // bounded transaction by moving only those retained blockers that have
      // a clear alternate slot, and commit those moves only if the handoff is
      // committed. The incumbent being replaced is ignored because it exits
      // in the same transaction.
      relocationSearch:
      for (const action of replacementActions) {
        const observed = observationsByKey.get(action.challenger.key);
        const observation = forceCanonicalAdoption ? null : observed;
        if (requireCurrentChallengerObservation
          && !forceCanonicalAdoption
          && !hasCurrentChallengerObservation(observation)) {
          continue;
        }
        if (!forceCanonicalAdoption && isBoundedLagObservation(observation)) continue;
        for (const incumbentKey of eligibleIncumbentKeys(action)) {
          const ignoredKeys = new Set([incumbentKey]);
          for (const option of optionsForAction(action)) {
            checkedPlacements += 1;
            if (!option.rect && this.config.requireGeometry) continue;
            const relocations = solveRetainedRelocations(
              action,
              option,
              blockers,
              ignoredKeys,
            );
            if (!relocations || relocations.size === 0) continue;
            acceptedReplacementPlacements.set(action.actionId, option);
            acceptedReplacementIncumbents.set(action.actionId, incumbentKey);
            conditionalPlacementUpdates.set(action.actionId, relocations);
            conditionalRelocationCount += relocations.size;
            break relocationSearch;
          }
        }
      }
    }

    if (!proposal.config?.spatiallyDrivenService
      && replacementActions.length > 0
      && acceptedReplacementPlacements.size === 0) {
      // A canonical challenger can overlap several obsolete displayed labels.
      // One-to-one crossfades cannot enter until those blockers are cleared.
      // Spend only the already-budgeted replacement actions to fade a bounded
      // set of eligible blockers first; later ticks refill the vacancies.
      const unblockOptions = [];
      for (const action of replacementActions) {
        const observed = observationsByKey.get(action.challenger.key);
        const observation = forceCanonicalAdoption ? null : observed;
        if (requireCurrentChallengerObservation
          && !forceCanonicalAdoption
          && !hasCurrentChallengerObservation(observation)) continue;
        if (!forceCanonicalAdoption && isBoundedLagObservation(observation)) continue;
        for (const option of optionsForAction(action)) {
          if (!option.rect && this.config.requireGeometry) continue;
          const allConflicts = option.rect
            ? blockers.filter((blocker) => (
                rectanglesConflict(option.rect, blocker.rectangle, entryClearancePx)
              ))
            : [];
          // Already-fading blockers still reserve pixels, so the challenger
          // cannot enter yet. They must not, however, serialize the start of
          // every other obsolete blocker's fade. Elapsed Scheduler service may
          // progressively clear another active blocker while prior exits run.
          const conflicts = allConflicts.filter((blocker) => (
            stateByKey.get(blocker.key)?.state !== 'exiting'
          ));
          if (allConflicts.length > 0 && conflicts.length === 0) {
            replacementWaitingOnExits.add(action.actionId);
          }
          if (!conflicts.length) continue;
          const unreplaceable = conflicts.filter((blocker) => (
            !allEligibleIncumbentKeys.has(blocker.key)
          ));
          if (unreplaceable.length > 0) continue;
          unblockOptions.push({
            action,
            conflicts: conflicts.slice().sort((left, right) => left.key.localeCompare(right.key)),
          });
        }
      }
      unblockOptions.sort((left, right) => (
        left.conflicts.length - right.conflicts.length
        || left.action.actionId.localeCompare(right.action.actionId)
      ));
      for (const candidate of unblockOptions) {
        const usedBlockers = new Set();
        for (const action of replacementActions) {
          if (replacementExitOnlyActionIds.size >= replacementTimeAllowance) break;
          const eligible = new Set(eligibleIncumbentKeys(action));
          const blocker = candidate.conflicts.find((entry) => (
            !usedBlockers.has(entry.key) && eligible.has(entry.key)
          ));
          if (!blocker) continue;
          usedBlockers.add(blocker.key);
          replacementExitOnlyActionIds.add(action.actionId);
          acceptedReplacementIncumbents.set(action.actionId, blocker.key);
        }
        if (replacementExitOnlyActionIds.size > 0) break;
      }
    }

    if (
      !proposal.config?.spatiallyDrivenService
      &&
      replacementActions.length > 0
      && acceptedReplacementPlacements.size + replacementExitOnlyActionIds.size
        < replacementTimeAllowance
    ) {
      // If an elapsed-time-eligible canonical handoff cannot be atomic, clear
      // its obsolete display-only incumbent first. The exit spends the same
      // Scheduler replacement service as the proposed handoff; vacancy service
      // can admit the challenger later at its own node. Restricting this to the
      // old `placement-conflict` reason left max-stick and materially better
      // larger/closer challengers permanently blocked after two retries.
      // Exit-then-enter is also visually honest: identities fade at their own
      // anchors instead of a recycled label appearing to travel between nodes.
      const usedIncumbents = new Set([
        ...acceptedReplacementIncumbents.values(),
        ...[...acceptedReplacementIncumbentGroups.values()].flat(),
      ]);
      for (const action of replacementActions) {
        if (
          acceptedReplacementPlacements.size + replacementExitOnlyActionIds.size
          >= replacementTimeAllowance
        ) break;
        if (acceptedReplacementPlacements.has(action.actionId)) continue;
        if (replacementExitOnlyActionIds.has(action.actionId)) continue;
        if (replacementWaitingOnExits.has(action.actionId)) continue;
        const observation = observationsByKey.get(action.challenger.key);
        if (isBoundedLagObservation(observation)) continue;
        const incumbentKey = (action.eligibleIncumbents ?? []).find((entry) => (
          typeof entry?.key === 'string'
          && !usedIncumbents.has(entry.key)
          && !standaloneExitKeys.has(entry.key)
        ))?.key ?? action.incumbentKey;
        if (
          !incumbentKey
          || usedIncumbents.has(incumbentKey)
          || standaloneExitKeys.has(incumbentKey)
        ) continue;
        usedIncumbents.add(incumbentKey);
        acceptedReplacementIncumbents.set(action.actionId, incumbentKey);
        replacementExitOnlyActionIds.add(action.actionId);
      }
    }

    const acceptedReplacementBlockers = [];
    for (const action of replacementActions) {
      const acceptedOption = acceptedReplacementPlacements.get(action.actionId);
      if (replacementExitOnlyActionIds.has(action.actionId)) {
        acceptedActionIds.push(action.actionId);
        continue;
      }
      if (!acceptedOption) {
        rejectPlacement(action);
        continue;
      }
      applyAcceptedPlacement(action, acceptedOption);
      if (acceptedOption.rect) {
        acceptedReplacementBlockers.push({
          key: action.challenger.key,
          rectangle: acceptedOption.rect,
          retained: false,
        });
      }
    }

    // Vacancy fills are not paired handoffs: fading residents continue to
    // reserve their space, along with every accepted replacement challenger.
    const entryBlockers = [...blockers, ...acceptedReplacementBlockers];
    const vacancyTimeAllowance = Number.isFinite(proposal.vacancyTokenAllowance)
      ? Math.max(0, Math.floor(proposal.vacancyTokenAllowance))
      : proposal.actions.filter((action) => action.type === 'enter').length;
    let acceptedVacancyFillCount = 0;
    for (const action of proposal.actions) {
      if (action.type !== 'enter') continue;
      if (acceptedVacancyFillCount >= vacancyTimeAllowance) {
        rejectedActions.push({
          actionId: action.actionId,
          type: action.type,
          key: action.challenger.key,
          reason: 'vacancy-time-budget',
        });
        continue;
      }
      let acceptedOption = findAcceptedOption(action, entryBlockers);
      let relocations = null;
      if (!acceptedOption && conditionalRelocationCount === 0) {
        const observed = observationsByKey.get(action.challenger.key);
        const observation = forceCanonicalAdoption ? null : observed;
        if ((!requireCurrentChallengerObservation
            || forceCanonicalAdoption
            || hasCurrentChallengerObservation(observation))
          && (forceCanonicalAdoption || !isBoundedLagObservation(observation))) {
          for (const option of optionsForAction(action)) {
            checkedPlacements += 1;
            if (!option.rect && this.config.requireGeometry) continue;
            const candidateRelocations = solveRetainedRelocations(
              action,
              option,
              entryBlockers,
              new Set(),
            );
            if (!candidateRelocations || candidateRelocations.size === 0) continue;
            acceptedOption = option;
            relocations = candidateRelocations;
            break;
          }
        }
      }

      if (!acceptedOption) {
        rejectPlacement(action);
        continue;
      }
      if (relocations) {
        conditionalPlacementUpdates.set(action.actionId, relocations);
        conditionalRelocationCount += relocations.size;
      }
      applyAcceptedPlacement(action, acceptedOption);
      acceptedVacancyFillCount += 1;
      if (acceptedOption.rect) entryBlockers.push({
        key: action.challenger.key,
        rectangle: acceptedOption.rect,
        retained: false,
      });
    }

    return {
      transactionId: proposal.transactionId,
      acceptedActionIds,
      rejectedActions,
      placementUpdates,
      conditionalPlacementUpdates,
      replacementIncumbentKeys: acceptedReplacementIncumbents,
      replacementIncumbentKeyGroups: acceptedReplacementIncumbentGroups,
      replacementExitOnlyActionIds: [...replacementExitOnlyActionIds],
      metrics: {
        residentPlacements: placementUpdates.size,
        proposedActions: proposal.actions.length,
        acceptedActions: acceptedActionIds.length,
        rejectedActions: rejectedActions.length,
        checkedPlacements,
        replacementGroupSize: acceptedReplacementPlacements.size,
        canonicalCohortResolved,
        replacementUnblockExitCount: replacementExitOnlyActionIds.size,
        replacementSubsetsChecked,
        minimumReplacementBlockers: Number.isFinite(minimumReplacementBlockers)
          ? minimumReplacementBlockers
          : 0,
        minimumUnreplaceableBlockers: Number.isFinite(minimumUnreplaceableBlockers)
          ? minimumUnreplaceableBlockers
          : 0,
        entryClearancePx,
        retainedClearancePx,
        conditionalRelocationCount,
        canonicalAlignedCount,
        alignSharedToCanonical,
      },
    };
  }
}

export default LabelPlacementTracker;
