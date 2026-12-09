import { CpuLabelCandidateReducer } from './CpuLabelCandidateReducer.js';
import { HoverLabelOverlay } from './HoverLabelOverlay.js';
import { LabelCanonicalSelector } from './LabelCanonicalSelector.js';
import { LabelDiagnostics } from './LabelDiagnostics.js';
import { resolveLabelExperimentConfig } from './LabelExperimentConfig.js';
import {
  LabelPlacementTracker,
  stepCriticallyDampedOffset,
} from './LabelPlacementTracker.js';
import { LabelSceneSnapshotProvider } from './LabelSceneSnapshotProvider.js';
import { LabelStageTimings } from './LabelStageTimings.js';
import { LabelTransitionManager } from './LabelTransitionManager.js';
import {
  computeLabelPackedPriority,
  labelStateSemanticBand,
  LABEL_VALIDITY_FLAGS,
  labelHandleKey,
  labelRectanglesConflict,
  normalizeLabelOffsetPx,
  quantizeLabelFeatures,
} from './labelTypes.js';
import { SvgLabelRenderer } from './SvgLabelRenderer.js';
import { TrackedLabelObserver } from './TrackedLabelObserver.js';
import { WebGpuLabelCandidateReducer } from './WebGpuLabelCandidateReducer.js';

const STRUCTURAL_TOKEN_KEYS = Object.freeze([
  'rendererGeneration',
  'deviceGeneration',
  'positionSourceVersion',
  'identityEpoch',
  'topologyVersion',
  'filterVersion',
  'visibilityVersion',
  'semanticDataVersion',
  'labelTextVersion',
  'labelSourceVersion',
  'fontMetricsVersion',
  'styleVersion',
  'selectionModeVersion',
  'selectedSetVersion',
  'focusSetVersion',
  'integratedForcedSetVersion',
  'configVersion',
]);

// Slow WebGL readbacks can take more than a second even for a bounded sparse
// gather. Structural generations remain exact, while camera/position results
// are allowed a finite lag so continuous motion cannot starve the canonical
// target forever.
const MAX_ASYNC_TARGET_AGE_MS = 5000;
// A completed sparse reduction may trail a continuously running layout even
// though its camera projection is still the newest one available. For a short
// active-only window, that geometry may place target-only challengers. It is
// never canonical-current and is never used once interaction becomes quiet.
const MAX_ACTIVE_LAGGED_PLACEMENT_AGE_MS = 1000;
// Display tracking uses a dedicated bounded sparse GPU readback lane. During a
// running layout its result can be one or two rendered-position generations
// behind by the time JavaScript receives it. This short window bounds placement
// evidence from that lane. Display tracking continues projecting its newest
// world sample independently, so expiry cannot reset a label's screen position.
const MAX_ACTIVE_LAGGED_TRACKING_AGE_MS = 160;
// Keep exact CPU projection/reduction predictable on the render thread. Large
// CPU-visible/WebGL scenes use the deterministic bounded sparse route instead
// of rescanning every active node at the target cadence.
const MAX_SYNCHRONOUS_CPU_REDUCTION_NODES = 65536;
const CALIBRATED_SYNCHRONOUS_CPU_REDUCTION_NODES = 1000;
const HOVER_VIEWPORT_PADDING_PX = 2;
const HOVER_COLLISION_CLEARANCE_PX = 6;
// Conflict evidence is elapsed Scheduler time, never a render-count budget.
// This short dwell filters projection noise while allowing sustained motion to
// repair its geometry before the gesture or layout stops.
const ACTIVE_CONFLICT_PERSISTENCE_MS = 240;
const ACTIVE_CONFLICT_REPAIR_GRACE_MS = 480;
const REPLACEMENT_CONFLICT_AREA_FRACTION = 0.25;
// Programmatic camera animations do not set pointer/wheel activity. Require a
// short interval with no camera-version change before an endpoint may consume
// the material-view adoption marker. A Scheduler timeout wakes the label
// system at the exact elapsed-time deadline if rendering stops at the endpoint.
const CAMERA_STABILITY_DWELL_MS = 120;
const LAYOUT_CAMERA_MEMBERSHIP_DWELL_MS = 500;
const LAYOUT_LIVENESS_ENTER_RATIO = 0.6;
const LAYOUT_LIVENESS_EXIT_RATIO = 0.25;
// A render may immediately hide a label whose current projection is unsafe,
// but it must never make that identity visible again merely because another
// layout/render frame arrived. Reappearance needs one continuously valid
// elapsed-time interval and an absolute Scheduler timeout.
const RENDER_VISIBILITY_REENTRY_DWELL_MS = 120;
// Accumulated zoom is a spatial input, not a sequence of wheel/render events.
// A 72 px apparent-scale change (roughly 10% across a 720 px view) is still a
// normal fine adjustment: promoting it to a full-field endpoint transaction
// caused almost the entire WS label set to swap on wheel release. Reserve the
// canonical endpoint transaction for an unmistakably material scale change
// (roughly 28% across that view); smaller changes remain governed by ordinary
// per-identity Scheduler-time evidence and spatial hysteresis.
const MATERIAL_VIEW_CHANGE_PX = 180;
const MAX_RETAINED_CONFLICT_EVIDENCE = 2048;

const HOVER_PLACEMENT_SLOTS = Object.freeze([
  'above',
  'below',
  'upper-right',
  'upper-left',
  'right',
  'left',
]);

const POLICY_PRESETS = Object.freeze({
  stable: Object.freeze({
    targetHz: 10,
    activeEnterDwellMs: 500,
    currentEnterDwellMs: 500,
    // Challenger dwell requires continuous canonical presence. Retaining
    // eligibility across a real target omission lets alternating A/B
    // candidates inherit stale credit and swap regional populations.
    activeEvidenceGraceMs: 300,
    currentEvidenceGraceMs: 300,
    enterDwellMs: 350,
    exitDwellMs: 500,
    minVisibleLifetimeMs: 650,
    maxStickMs: 6000,
    activeMaxStickMs: 3000,
    currentMaxStickMs: 3000,
    reentryCooldownMs: 2000,
    activeReentryCooldownMs: 3000,
    currentReentryCooldownMs: 3000,
    retentionMarginBands: 6,
    activeReplacementRatePerSecond: 60,
    activeReplacementBurst: 12,
    currentReplacementRatePerSecond: 60,
    currentReplacementBurst: 12,
    activeVacancyFillRatePerSecond: 60,
    activeVacancyBurst: 12,
    currentVacancyFillRatePerSecond: 60,
    currentVacancyBurst: 12,
    activePlacementRetryMs: 250,
    currentPlacementRetryMs: 250,
    convergenceStabilityDwellMs: 250,
    canonicalAdoptionDwellMs: 100,
    fadeDurationMs: 240,
  }),
  balanced: Object.freeze({
    targetHz: 15,
    activeEnterDwellMs: 120,
    currentEnterDwellMs: 120,
    activeEvidenceGraceMs: 250,
    currentEvidenceGraceMs: 250,
    enterDwellMs: 250,
    exitDwellMs: 500,
    minVisibleLifetimeMs: 900,
    maxStickMs: 1200,
    // Membership uses one Scheduler-time envelope in both active and quiet
    // scenes. Layout/render activity may refresh geometric evidence, but it
    // must never select a slower label population or unleash a release-time
    // backlog when that activity stops.
    activeMaxStickMs: 1200,
    currentMaxStickMs: 1200,
    reentryCooldownMs: 1400,
    activeReentryCooldownMs: 2400,
    currentReentryCooldownMs: 2400,
    // Area bands double at each boundary. Require more than two bands of
    // improvement, sustained through dwell, instead of the old six-band
    // (64x area) margin that effectively locked rotation membership.
    retentionMarginBands: 2,
    activeReplacementRatePerSecond: 120,
    activeReplacementBurst: 18,
    currentReplacementRatePerSecond: 120,
    currentReplacementBurst: 18,
    activeVacancyFillRatePerSecond: 120,
    activeVacancyBurst: 18,
    currentVacancyFillRatePerSecond: 120,
    currentVacancyBurst: 18,
    activePlacementRetryMs: 120,
    currentPlacementRetryMs: 120,
    convergenceStabilityDwellMs: 180,
    canonicalAdoptionDwellMs: 80,
    fadeDurationMs: 220,
  }),
  responsive: Object.freeze({
    targetHz: 20,
    activeEnterDwellMs: 80,
    currentEnterDwellMs: 80,
    activeEvidenceGraceMs: 200,
    currentEvidenceGraceMs: 200,
    enterDwellMs: 90,
    exitDwellMs: 150,
    minVisibleLifetimeMs: 320,
    maxStickMs: 800,
    activeMaxStickMs: 800,
    currentMaxStickMs: 800,
    reentryCooldownMs: 800,
    activeReentryCooldownMs: 1400,
    currentReentryCooldownMs: 1400,
    retentionMarginBands: 2,
    activeReplacementRatePerSecond: 180,
    activeReplacementBurst: 24,
    currentReplacementRatePerSecond: 180,
    currentReplacementBurst: 24,
    activeVacancyFillRatePerSecond: 180,
    activeVacancyBurst: 24,
    currentVacancyFillRatePerSecond: 180,
    currentVacancyBurst: 24,
    activePlacementRetryMs: 120,
    currentPlacementRetryMs: 120,
    convergenceStabilityDwellMs: 120,
    canonicalAdoptionDwellMs: 60,
    fadeDurationMs: 140,
  }),
});

function finite(value, fallback = 0) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, finite(value, min)));
}

function finitePoint(x, y) {
  if (x == null || y == null) return null;
  return Number.isFinite(Number(x)) && Number.isFinite(Number(y))
    ? { x: Number(x), y: Number(y) }
    : null;
}

function hoverSlotRectangle(slot, anchor, width, height, gap) {
  switch (slot) {
    case 'below':
      return { x: anchor.x - width * 0.5, y: anchor.y + gap, width, height };
    case 'upper-right':
      return { x: anchor.x + gap, y: anchor.y - gap - height, width, height };
    case 'upper-left':
      return { x: anchor.x - gap - width, y: anchor.y - gap - height, width, height };
    case 'right':
      return { x: anchor.x + gap, y: anchor.y - height * 0.5, width, height };
    case 'left':
      return { x: anchor.x - gap - width, y: anchor.y - height * 0.5, width, height };
    case 'above':
    default:
      return { x: anchor.x - width * 0.5, y: anchor.y - gap - height, width, height };
  }
}

// Camera matrices use OpenGL clip depth [-w, w] on both rendering backends.
// This is a display safety check, independent of membership evidence freshness.
function unsafeLabelProjection(observation) {
  return observation?.renderProjectionInvalid === true
    || (Number.isFinite(observation?.w) && observation.w <= 1e-6)
    || (Number.isFinite(observation?.ndcZ)
      && (observation.ndcZ < -1 || observation.ndcZ > 1));
}

function rectFitsViewport(rect, viewport, padding = HOVER_VIEWPORT_PADDING_PX) {
  const width = Math.max(1, finite(viewport?.width, 1));
  const height = Math.max(1, finite(viewport?.height, 1));
  return rect.x >= padding
    && rect.y >= padding
    && rect.x + rect.width <= width - padding
    && rect.y + rect.height <= height - padding;
}

function clampRectToViewport(rect, viewport, padding = HOVER_VIEWPORT_PADDING_PX) {
  const viewportWidth = Math.max(1, finite(viewport?.width, 1));
  const viewportHeight = Math.max(1, finite(viewport?.height, 1));
  const maxX = Math.max(padding, viewportWidth - padding - rect.width);
  const maxY = Math.max(padding, viewportHeight - padding - rect.height);
  return {
    ...rect,
    x: clamp(rect.x, padding, maxX),
    y: clamp(rect.y, padding, maxY),
  };
}

function resolveHoverRectangle(anchor, width, height, viewport, offsetPx) {
  // Hover intentionally adds four CSS pixels of clearance to the same bounded
  // ordinary-gap contract, with an eight-pixel minimum for legibility.
  const gap = Math.max(8, normalizeLabelOffsetPx(offsetPx) + 4);
  for (const slot of HOVER_PLACEMENT_SLOTS) {
    const rect = hoverSlotRectangle(slot, anchor, width, height, gap);
    if (rectFitsViewport(rect, viewport)) return { rect, slot, clamped: false };
  }
  const preferred = hoverSlotRectangle(HOVER_PLACEMENT_SLOTS[0], anchor, width, height, gap);
  return {
    rect: clampRectToViewport(preferred, viewport),
    slot: HOVER_PLACEMENT_SLOTS[0],
    clamped: true,
  };
}

function nextVersion(value) {
  const current = Number.isFinite(value) ? Number(value) : 0;
  return current >= Number.MAX_SAFE_INTEGER - 1 ? 1 : current + 1;
}

function normalizedPreset(value, fallback = 'balanced') {
  const key = String(value ?? fallback).trim().toLowerCase();
  return POLICY_PRESETS[key] ? key : fallback;
}

function policyFor(config) {
  const stability = POLICY_PRESETS[normalizedPreset(config.stability)] ?? POLICY_PRESETS.balanced;
  const responsiveness = POLICY_PRESETS[normalizedPreset(config.responsiveness)] ?? POLICY_PRESETS.balanced;
  return {
    ...stability,
    targetHz: responsiveness.targetHz,
    activeEnterDwellMs: responsiveness.activeEnterDwellMs,
    currentEnterDwellMs: responsiveness.currentEnterDwellMs,
    activeEvidenceGraceMs: responsiveness.activeEvidenceGraceMs,
    currentEvidenceGraceMs: responsiveness.currentEvidenceGraceMs,
    activeReplacementRatePerSecond: responsiveness.activeReplacementRatePerSecond,
    activeReplacementBurst: responsiveness.activeReplacementBurst,
    currentReplacementRatePerSecond: responsiveness.currentReplacementRatePerSecond,
    currentReplacementBurst: responsiveness.currentReplacementBurst,
    activeVacancyFillRatePerSecond: responsiveness.activeVacancyFillRatePerSecond,
    activeVacancyBurst: responsiveness.activeVacancyBurst,
    currentVacancyFillRatePerSecond: responsiveness.currentVacancyFillRatePerSecond,
    currentVacancyBurst: responsiveness.currentVacancyBurst,
    activePlacementRetryMs: responsiveness.activePlacementRetryMs,
    currentPlacementRetryMs: responsiveness.currentPlacementRetryMs,
    activeReentryCooldownMs: responsiveness.activeReentryCooldownMs,
    currentReentryCooldownMs: responsiveness.currentReentryCooldownMs,
    convergenceStabilityDwellMs: responsiveness.convergenceStabilityDwellMs,
    canonicalAdoptionDwellMs: responsiveness.canonicalAdoptionDwellMs,
    // The manager owns the maximum bucket capacities. Each evaluation uses
    // the lower active values until canonical-current convergence is proven.
    replacementRatePerSecond: responsiveness.currentReplacementRatePerSecond,
    replacementBurst: responsiveness.currentReplacementBurst,
    vacancyFillRatePerSecond: responsiveness.currentVacancyFillRatePerSecond,
    vacancyBurst: responsiveness.currentVacancyBurst,
  };
}

function tokenFromSnapshot(snapshot) {
  if (!snapshot) return null;
  const token = {
    requestId: snapshot.requestId,
    capturedAt: snapshot.capturedAt,
    frameId: snapshot.frameId,
    positionVersion: snapshot.positionVersion,
    cameraVersion: snapshot.cameraVersion,
    viewportVersion: snapshot.viewportVersion,
    cameraTransitionVersion: finite(snapshot.cameraTransitionVersion, 0),
    layoutActive: snapshot?.interaction?.layoutActive === true,
    // Helios currently advances viewportVersion with cameraVersion. Preserve
    // the actual logical viewport geometry separately so camera-only tracking
    // can distinguish an orbit/pan from a real resize.
    viewportWidth: finite(snapshot.viewport?.width, Number.NaN),
    viewportHeight: finite(snapshot.viewport?.height, Number.NaN),
    cameraMode: snapshot.mode ?? null,
    projectionType: snapshot.projectionType ?? null,
    cameraZoom: finite(snapshot.zoom, Number.NaN),
    cameraDistance: finite(snapshot.distance, Number.NaN),
    cameraRight: snapshot.right && snapshot.right.length >= 3
      ? Array.from(snapshot.right).slice(0, 3)
      : null,
    cameraForward: snapshot.forward && snapshot.forward.length >= 3
      ? Array.from(snapshot.forward).slice(0, 3)
      : null,
    manualCameraActive: Boolean(
      snapshot?.interaction?.cameraActive
      || snapshot?.interaction?.manualCameraRecent
      || snapshot?.interaction?.pointerActive
      || snapshot?.interaction?.wheelActive
    ),
  };
  for (const key of STRUCTURAL_TOKEN_KEYS) token[key] = snapshot[key];
  return token;
}

function apparentViewScale(token) {
  if (!token) return Number.NaN;
  if (token.cameraMode === '3d' || token.projectionType === 'perspective') {
    const distance = finite(token.cameraDistance, Number.NaN);
    return Number.isFinite(distance) && distance > 0 ? 1 / distance : Number.NaN;
  }
  const zoom = finite(token.cameraZoom, Number.NaN);
  return Number.isFinite(zoom) && zoom > 0 ? zoom : Number.NaN;
}

function viewDisplacementPx(left, right) {
  const leftScale = apparentViewScale(left);
  const rightScale = apparentViewScale(right);
  if (!(leftScale > 0) || !(rightScale > 0)) return 0;
  const extent = Math.max(1, Math.min(
    finite(right?.viewportWidth, 1),
    finite(right?.viewportHeight, 1),
  ));
  // A rotation changes the projected field but does not invalidate otherwise
  // viable residents. Folding its angle into the endpoint threshold causes a
  // whole-field replacement wave on pointer release. Keep rotation on local
  // per-identity hysteresis; scale changes (including fit) can adopt a new field.
  return Math.abs(Math.log(rightScale / leftScale)) * extent;
}

function exactTokenMatches(left, right) {
  if (!left || !right) return false;
  return STRUCTURAL_TOKEN_KEYS.every((key) => left[key] === right[key]);
}

function inputSignature(snapshot) {
  if (!snapshot) return 'none';
  return [
    ...STRUCTURAL_TOKEN_KEYS.map((key) => snapshot[key]),
    snapshot.positionVersion,
    snapshot.cameraVersion,
    snapshot.viewportVersion,
    finite(snapshot.cameraTransitionVersion, 0),
  ].join('|');
}

function dynamicTokenSignature(token) {
  if (!token) return 'none';
  return [
    token.positionVersion,
    token.cameraVersion,
    token.viewportVersion,
    finite(token.cameraTransitionVersion, 0),
  ].join('|');
}

function dynamicTokenMatches(left, right) {
  return Boolean(left && right)
    && left.positionVersion === right.positionVersion
    && left.cameraVersion === right.cameraVersion
    && left.viewportVersion === right.viewportVersion
    && finite(left.cameraTransitionVersion, 0) === finite(right.cameraTransitionVersion, 0);
}

function interactionIsQuiet(snapshot) {
  const interaction = snapshot?.interaction ?? {};
  return interaction.cameraActive !== true
    && interaction.pointerActive !== true
    && interaction.wheelActive !== true
    && interaction.layoutActive !== true;
}

function manualCameraInteractionIsQuiet(snapshot) {
  const interaction = snapshot?.interaction ?? {};
  return interaction.cameraActive !== true
    && interaction.manualCameraRecent !== true
    && interaction.pointerActive !== true
    && interaction.wheelActive !== true;
}

function cameraOnlyInputChange(previous, current) {
  return Boolean(previous && current)
    && exactTokenMatches(previous, current)
    && previous.positionVersion === current.positionVersion
    && previous.viewportWidth === current.viewportWidth
    && previous.viewportHeight === current.viewportHeight
    && (
      previous.cameraVersion !== current.cameraVersion
      || previous.viewportVersion !== current.viewportVersion
      || finite(previous.cameraTransitionVersion, 0)
        !== finite(current.cameraTransitionVersion, 0)
    );
}

function targetCoversCurrentScene(targetToken, snapshot) {
  return Boolean(targetToken && snapshot)
    && exactTokenMatches(targetToken, snapshot)
    && targetToken.positionVersion === snapshot.positionVersion
    && targetToken.viewportWidth === finite(snapshot.viewport?.width, Number.NaN)
    && targetToken.viewportHeight === finite(snapshot.viewport?.height, Number.NaN);
}

function sparseSceneCanReproject(scene) {
  const metadata = scene?.renderedPositionMetadata;
  if (metadata?.stale === true || metadata?.positionLagged === true) return false;
  const interpolationFactor = Number(metadata?.interpolationFactor);
  return !Number.isFinite(interpolationFactor) || interpolationFactor >= 1 - 1e-6;
}

function targetMembershipSignature(target) {
  const keys = (target?.entries ?? [])
    .map((entry) => entry.key ?? labelHandleKey(entry.handle ?? entry.id, entry.identityEpoch ?? 0))
    .filter(Boolean)
    .sort();
  return JSON.stringify(keys);
}

function sceneCandidateColumns(scene, config) {
  const ids = scene.ids ?? new Uint32Array(0);
  const matrix = scene.viewProjection;
  const width = Math.max(1, finite(scene.viewport?.width, 1));
  const height = Math.max(1, finite(scene.viewport?.height, 1));
  if (!matrix || !scene.positions) return { count: 0, ids: new Uint32Array(0) };
  const right = scene.right ?? [1, 0, 0];
  const style = scene.style ?? {};
  const semanticScale = scene.mode === '2d' && finite(style.semanticZoomExponent, 0) > 0
    ? 1 / Math.pow(Math.max(1e-3, finite(scene.zoom, 1)), finite(style.semanticZoomExponent, 0))
    : 1;
  const densePositions = scene.positionAddressing === 'dense';
  const denseVisuals = scene.denseVisuals === true;
  const interpolationFactor = scene.interpolationEnabled === true
    ? clamp(scene.interpolationFactor, 0, 1)
    : 1;
  const noStateScale = style.nodeNoStateScale ?? [];
  const stateScale = style.nodeStateScale ?? [];
  const stateSlotCount = Math.min(32, Math.max(0, Math.floor(finite(style.stateSlotCount, 0))));
  const cache = {
    index: -1,
    anchorX: Number.NaN,
    anchorY: Number.NaN,
    depth: 0,
    screenRadiusPx: 0,
    projectedAreaPx2: 0,
    validityFlags: 0,
  };
  const project = (index) => {
    if (cache.index === index) return cache;
    cache.index = index;
    const id = Number(ids[index]) >>> 0;
    const positionOffset = (densePositions ? index : id) * 3;
    if (positionOffset + 2 >= scene.positions.length) {
      cache.anchorX = Number.NaN;
      cache.anchorY = Number.NaN;
      cache.depth = 0;
      cache.screenRadiusPx = 0;
      cache.projectedAreaPx2 = 0;
      cache.validityFlags = 0;
      return cache;
    }
    let x = Number(scene.positions[positionOffset]);
    let y = Number(scene.positions[positionOffset + 1]);
    let z = Number(scene.positions[positionOffset + 2]);
    if (scene.interpolationEnabled === true && scene.sourcePositions) {
      const sourceOffset = densePositions ? positionOffset : id * 3;
      const sx = Number(scene.sourcePositions[sourceOffset]);
      const sy = Number(scene.sourcePositions[sourceOffset + 1]);
      const sz = Number(scene.sourcePositions[sourceOffset + 2]);
      if (Number.isFinite(sx) && Number.isFinite(sy) && Number.isFinite(sz)) {
        x = sx * (1 - interpolationFactor) + x * interpolationFactor;
        y = sy * (1 - interpolationFactor) + y * interpolationFactor;
        z = sz * (1 - interpolationFactor) + z * interpolationFactor;
      }
    }
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
      cache.anchorX = Number.NaN;
      cache.anchorY = Number.NaN;
      cache.depth = 0;
      cache.screenRadiusPx = 0;
      cache.projectedAreaPx2 = 0;
      cache.validityFlags = 0;
      return cache;
    }
    const visualIndex = denseVisuals ? index : id;
    const state = Number(scene.states?.[visualIndex] ?? 0) >>> 0;
    let stateSizeMul = 1;
    let stateOutlineMul = 1;
    let stateDiscard = false;
    if (state === 0) {
      stateSizeMul = finite(noStateScale[0], 1);
      stateOutlineMul = finite(noStateScale[2], 1);
      stateDiscard = finite(noStateScale[3], 0) !== 0;
    } else {
      for (let slot = 0; slot < stateSlotCount; slot += 1) {
        if ((state & ((1 << slot) >>> 0)) === 0) continue;
        const offset = slot * 4;
        stateSizeMul *= finite(stateScale[offset], 1);
        stateOutlineMul *= finite(stateScale[offset + 2], 1);
        stateDiscard ||= finite(stateScale[offset + 3], 0) !== 0;
      }
    }
    const rawSize = finite(scene.sizes?.[visualIndex], scene.defaultNodeSize ?? 1);
    const rawOutline = finite(scene.outlines?.[visualIndex], scene.defaultNodeOutlineWidth ?? 0);
    const diameter = Math.max(0, finite(style.nodeSizeBase, 0) + finite(style.nodeSizeScale, 1) * rawSize)
      * Math.max(0, stateSizeMul) * semanticScale;
    const outline = Math.max(
      0,
      finite(style.nodeOutlineWidthBase, 0) + finite(style.nodeOutlineWidthScale, 0) * rawOutline,
    ) * Math.max(0, stateOutlineMul) * semanticScale;
    const worldRadius = Math.max(0, (diameter + outline) * 0.5);
    const centerX = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
    const centerY = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
    const centerZ = matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14];
    const centerW = matrix[3] * x + matrix[7] * y + matrix[11] * z + matrix[15];
    if (
      !Number.isFinite(centerX)
      || !Number.isFinite(centerY)
      || !Number.isFinite(centerZ)
      || !Number.isFinite(centerW)
      || Math.abs(centerW) < 1e-12
    ) {
      cache.anchorX = Number.NaN;
      cache.anchorY = Number.NaN;
      cache.depth = 0;
      cache.screenRadiusPx = 0;
      cache.projectedAreaPx2 = 0;
      cache.validityFlags = 0;
      return cache;
    }
    const inverseW = 1 / centerW;
    const anchorX = (centerX * inverseW * 0.5 + 0.5) * width;
    const anchorY = (1 - (centerY * inverseW * 0.5 + 0.5)) * height;
    const edgeX = x + finite(right[0], 1) * worldRadius;
    const edgeY = y + finite(right[1], 0) * worldRadius;
    const edgeZ = z + finite(right[2], 0) * worldRadius;
    const edgeClipX = matrix[0] * edgeX + matrix[4] * edgeY + matrix[8] * edgeZ + matrix[12];
    const edgeClipY = matrix[1] * edgeX + matrix[5] * edgeY + matrix[9] * edgeZ + matrix[13];
    const edgeClipW = matrix[3] * edgeX + matrix[7] * edgeY + matrix[11] * edgeZ + matrix[15];
    let screenRadiusPx = 0;
    if (
      Number.isFinite(edgeClipX)
      && Number.isFinite(edgeClipY)
      && Number.isFinite(edgeClipW)
      && Math.abs(edgeClipW) >= 1e-12
    ) {
      const edgeInverseW = 1 / edgeClipW;
      const edgeAnchorX = (edgeClipX * edgeInverseW * 0.5 + 0.5) * width;
      const edgeAnchorY = (1 - (edgeClipY * edgeInverseW * 0.5 + 0.5)) * height;
      screenRadiusPx = Math.hypot(edgeAnchorX - anchorX, edgeAnchorY - anchorY);
    }
    let validityFlags = LABEL_VALIDITY_FLAGS.PROJECTED | LABEL_VALIDITY_FLAGS.VISIBLE;
    if (anchorX >= 0 && anchorX <= width && anchorY >= 0 && anchorY <= height) {
      validityFlags |= LABEL_VALIDITY_FLAGS.ANCHOR_IN_VIEWPORT;
    }
    if (stateDiscard || centerW <= 1e-6 || centerZ < -centerW || centerZ > centerW) {
      validityFlags |= LABEL_VALIDITY_FLAGS.HARD_INVALID;
    }
    cache.anchorX = anchorX;
    cache.anchorY = anchorY;
    cache.depth = centerZ * inverseW;
    cache.screenRadiusPx = screenRadiusPx;
    cache.projectedAreaPx2 = Math.PI * screenRadiusPx * screenRadiusPx;
    cache.validityFlags = validityFlags;
    return cache;
  };
  return {
    count: ids.length,
    ids,
    anchorX: (index) => project(index).anchorX,
    anchorY: (index) => project(index).anchorY,
    depth: (index) => project(index).depth,
    projectedAreaPx2: (index) => project(index).projectedAreaPx2,
    screenRadiusPx: (index) => project(index).screenRadiusPx,
    visibilityBand: 255,
    densityBand: 0,
    semanticBand: (index) => labelStateSemanticBand(scene.states?.[denseVisuals ? index : ids[index]]),
    validityFlags: (index) => project(index).validityFlags,
  };
}

function policySignature(config) {
  return [config.maxVisible, config.stability, config.responsiveness].join('|');
}

function emptyTarget(snapshot, version) {
  return {
    count: 0,
    ids: [],
    handles: [],
    entries: [],
    snapshotToken: tokenFromSnapshot(snapshot),
    targetVersion: version,
    metrics: { selectedCount: 0, inputCandidateCount: 0 },
  };
}

function exportSceneSnapshot(scene, options = {}) {
  const uniforms = options.uniforms;
  if (!uniforms || typeof uniforms !== 'object') return scene;
  const viewProjection = uniforms.viewProjection && uniforms.viewProjection.length >= 16
    ? new Float32Array(uniforms.viewProjection)
    : scene.viewProjection;
  const right = uniforms.right && uniforms.right.length >= 3
    ? new Float32Array(uniforms.right)
    : scene.right;
  return {
    ...scene,
    viewProjection,
    right,
    viewport: {
      ...(scene.viewport ?? {}),
      ...(uniforms.viewport ?? {}),
    },
    mode: uniforms.mode ?? scene.mode,
    projectionType: uniforms.projectionType ?? scene.projectionType,
  };
}

/** Behavior-owned orchestration of the modular label pipeline. */
export class LabelSystem {
  constructor(host, config = {}, instrumentation = {}) {
    if (!host) throw new Error('LabelSystem requires a HeliosLabelHost');
    this.host = host;
    this.scheduler = host.scheduler;
    this.config = { ...config };
    this._experimentOverridesProvided = instrumentation.experiments != null;
    this.experiments = resolveLabelExperimentConfig(instrumentation.experiments);
    this.stageTimings = new LabelStageTimings({
      enabled: instrumentation.detailedTimings === true,
      clock: instrumentation.workClock,
      capacity: instrumentation.timingCapacity,
    });
    this.snapshotProvider = new LabelSceneSnapshotProvider(host);
    this.reducer = new CpuLabelCandidateReducer();
    this.selector = new LabelCanonicalSelector();
    this.resolveMappedStyles = candidates => host.labelMapping?.resolve(candidates);
    this.renderer = new SvgLabelRenderer(host.svgLayer, {
      resolveMappedStyles: this.resolveMappedStyles,
      maxDomNodes: Math.max(64, Math.floor((config.maxVisible ?? 120) * 3 + 8)),
    });
    this.hoverOverlay = new HoverLabelOverlay(host.svgLayer, { resolveMappedStyles: this.resolveMappedStyles });
    this.observer = new TrackedLabelObserver(host, {
      maxTrackedObservations: Math.max(16, Math.floor((config.maxVisible ?? 120) * 4 + 8)),
    });
    this.diagnostics = new LabelDiagnostics();
    this._configVersion = 1;
    this._selectionModeVersion = 1;
    this._fontMetricsVersion = 1;
    this._targetSerial = 0;
    this._asyncGeneration = 0;
    this._target = emptyTarget(null, 0);
    this._targetPlacementCompletedAt = null;
    this._targetPlacementLagEligible = false;
    this._entryByKey = new Map();
    this._lastInputSignature = '';
    this._lastInputToken = null;
    this._lastCameraChangeAt = Number.NEGATIVE_INFINITY;
    this._lastManualCameraActivityAt = Number.NEGATIVE_INFINITY;
    this._lastIdentityEpoch = null;
    this._lastTargetAt = Number.NEGATIVE_INFINITY;
    this._lastAppliedRequestId = 0;
    this._targetDirty = true;
    // Explicit invalidations cannot use the camera-only tracking route until
    // a canonical target has consumed them. Dynamic camera invalidation is
    // tracked separately by snapshot tokens and may be serviced at targetHz.
    this._explicitTargetDirty = true;
    this._inFlight = null;
    this._pendingSnapshot = null;
    this._coalescedReductionPending = false;
    this._readyTarget = null;
    this._sparseSceneCache = null;
    this._staleDropReason = null;
    this._completedAtForTick = null;
    this._asyncFailureReason = '';
    this._gpuReducer = null;
    this._gpuReducerDevice = null;
    this._gpuReducerFailed = false;
    this._lastReducerBackend = 'none';
    this._wakeHandle = null;
    this._wakeAt = Number.POSITIVE_INFINITY;
    this._canonicalFrameHandle = null;
    this._canonicalFrameContext = null;
    this._canonicalAnimation = null;
    this._convergenceWakeHandle = null;
    this._convergenceWakeAt = Number.POSITIVE_INFINITY;
    this._transitionWakeHandle = null;
    this._transitionWakeAt = Number.POSITIVE_INFINITY;
    this._transitionWakeSerial = 0;
    this._transitionWakeRecord = null;
    this._softMembershipWakeAuthorizedAt = null;
    this._renderVisibilityWakeHandle = null;
    this._renderVisibilityWakeAt = Number.POSITIVE_INFINITY;
    this._renderVisibilityByKey = new Map();
    this._lastRenderedAnchorByKey = new Map();
    this._renderedBaseKeys = new Set();
    this._postInteractionCanonicalHold = false;
    this._schedulerStoppedAt = null;
    this._destroyed = false;
    this._hoverPolicy = { enabled: false, source: null, sourceVersion: 0 };
    this._hoverTarget = null;
    this._hoverTargetVersion = 0;
    this._lastHoverRender = {
      requestedId: -1,
      renderedId: -1,
      rendered: false,
      anchorSource: 'none',
      suppressedBaseCount: 0,
      reservation: null,
    };
    this._lastCommit = null;
    this._lastPlacementMetrics = null;
    this._lastTick = null;
    this._pipelineDiagnostics = {
      trackingOnlyFrames: 0,
      placementBypassFrames: 0,
      canonicalSupersessions: 0,
      canonicalAnimationFrames: 0,
      sparseCameraReprojections: 0,
      sparseCacheReprojections: 0,
      lastMode: 'full',
      lastQuiescenceBlockers: [],
      transitionQuiescentAtDiagnostic: false,
    };
    this._convergenceStableSince = null;
    this._appliedMembershipSignature = null;
    this._appliedDynamicSignature = null;
    this._lastConvergence = null;
    this._materialViewAnchorToken = null;
    this._materialViewAdoptionTargetVersion = null;
    this._materialViewDisplacementPx = 0;
    this._materialViewPeakDisplacementPx = 0;
    this._materialCameraGesturePending = false;
    this._minorViewContinuityHold = false;
    this._layoutLivenessActive = false;
    this._lastRetainedConflictCount = 0;
    this._lastConflictForcedCount = 0;
    this._lastConflictReflowKeys = new Set();
    this._lastConflictNextUpdateAt = null;
    this._retainedConflictSince = new Map();
    this._retainedConflictReflowAt = new Map();
    this._rebuildTransitionPolicy(true);
    this._schedulerLifecycleCleanup = this.scheduler?.subscribeLifecycle?.((event) => {
      this._handleSchedulerLifecycle(event);
    }) ?? null;
  }

  setConfig(config = {}) {
    const previousPolicy = policySignature(this.config);
    const previousMode = this.config.mode;
    const fontSignature = value => JSON.stringify([value.fontFamily, value.fontSizeScale, value.fontWeight,
      value.selectedStyle, value.highlightedStyle, value.maxChars, value.maxRows]);
    const previousFont = fontSignature(this.config);
    this.config = { ...config };
    this._configVersion = nextVersion(this._configVersion);
    if (previousMode !== this.config.mode) this._selectionModeVersion = nextVersion(this._selectionModeVersion);
    const nextFont = fontSignature(this.config);
    if (previousFont !== nextFont) this._fontMetricsVersion = nextVersion(this._fontMetricsVersion);
    if (previousPolicy !== policySignature(this.config)) this._rebuildTransitionPolicy(false);
    this.renderer.configure({
      maxDomNodes: Math.max(64, Math.floor((this.config.maxVisible ?? 120) * 3 + 8)),
    });
    this.observer.configure({
      maxTrackedObservations: Math.max(16, Math.floor((this.config.maxVisible ?? 120) * 4 + 8)),
    });
    if (this.config.mode === 'off') {
      this.transitionManager.reset();
      this._target = emptyTarget(null, nextVersion(this._targetSerial));
      this._targetPlacementCompletedAt = null;
      this._targetPlacementLagEligible = false;
      this._entryByKey.clear();
      this._sparseSceneCache = null;
      this.renderer.clear();
      this._clearTransitionWakeup();
      this._softMembershipWakeAuthorizedAt = null;
      this._clearRenderVisibilityWakeup();
      this._renderVisibilityByKey.clear();
      this._lastRenderedAnchorByKey.clear();
      this._renderedBaseKeys.clear();
    }
    this.markSceneDirty();
  }

  setHoverPolicy(policy = {}) {
    // Hover invalidates the cached SVG-only frame context. Retire the owning
    // animation token as well: clearing only the scheduled frame can strand
    // `canonicalAnimationActive=true` with no frame or timeout left to finish
    // it, which prevents quiescence after an interaction.
    this._endCanonicalAnimation();
    this._hoverPolicy = {
      enabled: policy.enabled === true,
      source: policy.enabled === true ? (policy.source ?? null) : null,
      sourceVersion: nextVersion(this._hoverPolicy.sourceVersion),
    };
    if (!this._hoverPolicy.enabled) {
      this._hoverTarget = null;
      this._hoverTargetVersion = nextVersion(this._hoverTargetVersion);
      this._lastHoverRender = {
        requestedId: -1,
        renderedId: -1,
        rendered: false,
        anchorSource: 'disabled',
        suppressedBaseCount: 0,
        reservation: null,
      };
    }
    this.host.requestRender();
  }

  /**
   * Receives the pointer-picking event directly. Hover is forced overlay state,
   * not canonical label state, so the current ID and its immediate screen-space
   * fallback never depend on an asynchronous world-position readback.
   */
  onNodeHover(detail = {}) {
    const id = Number(detail?.index);
    if (detail?.state === 'in' && Number.isInteger(id) && id >= 0) {
      this._endCanonicalAnimation();
      const point = finitePoint(detail.x, detail.y);
      this._hoverTargetVersion = nextVersion(this._hoverTargetVersion);
      this._hoverTarget = {
        id: id >>> 0,
        anchorX: point?.x ?? null,
        anchorY: point?.y ?? null,
        cameraVersion: this._lastInputToken?.cameraVersion ?? null,
        positionVersion: this._lastInputToken?.positionVersion ?? null,
        version: this._hoverTargetVersion,
      };
      this.host.requestRender();
      return true;
    }
    if (detail?.state === 'out'
      && Number.isInteger(id)
      && id >= 0
      && this._hoverTarget?.id === (id >>> 0)) {
      this._endCanonicalAnimation();
      this._hoverTargetVersion = nextVersion(this._hoverTargetVersion);
      this._hoverTarget = null;
      // Keep the overlay until the requested render restores the base labels
      // and clears the overlay in that same render transaction. Clearing here
      // creates a visible hole for labels that the forced hover had masked.
      this.host.requestRender();
      return true;
    }
    return false;
  }

  invalidateLabelMapping() {
    this._configVersion = nextVersion(this._configVersion);
    this.markSceneDirty();
  }

  markSceneDirty() {
    this._endCanonicalAnimation();
    this._postInteractionCanonicalHold = false;
    // Explicit invalidation may represent mapper/attribute changes that do not
    // yet expose a dedicated version token. Camera-only invalidation reaches
    // us through frame snapshots and intentionally keeps this bounded cache.
    this._sparseSceneCache = null;
    this._targetDirty = true;
    this._explicitTargetDirty = true;
    this._invalidateConvergence();
    this.host.requestRender();
  }

  onRendererWillChange(detail = {}) {
    this._endCanonicalAnimation();
    this._postInteractionCanonicalHold = false;
    this.host.handleRendererWillChange(detail);
    this._asyncGeneration += 1;
    this._readyTarget = null;
    this._targetPlacementCompletedAt = null;
    this._targetPlacementLagEligible = false;
    this._sparseSceneCache = null;
    this._pendingSnapshot = null;
    this._coalescedReductionPending = false;
    this._staleDropReason = null;
    this._completedAtForTick = null;
    this._lastInputToken = null;
    this._lastCameraChangeAt = Number.NEGATIVE_INFINITY;
    this._lastManualCameraActivityAt = Number.NEGATIVE_INFINITY;
    this._softMembershipWakeAuthorizedAt = null;
    this._clearRenderVisibilityWakeup();
    this._renderVisibilityByKey.clear();
    this._lastRenderedAnchorByKey.clear();
    this._renderedBaseKeys.clear();
    this._materialViewAnchorToken = null;
    this._materialViewAdoptionTargetVersion = null;
    this._materialViewDisplacementPx = 0;
    this._materialViewPeakDisplacementPx = 0;
    this._materialCameraGesturePending = false;
    this._minorViewContinuityHold = false;
    this._layoutLivenessActive = false;
    this._explicitTargetDirty = true;
    this._resetConvergenceGovernor();
    this.observer.invalidateRenderer();
    this.hoverOverlay.clear();
    this._clearWakeup();
    this._destroyGpuReducer();
  }

  onRendererChanged(detail = {}) {
    this.host.handleRendererChanged(detail);
    this._gpuReducerFailed = false;
    this._targetDirty = true;
    this._explicitTargetDirty = true;
    this.host.requestRender();
  }

  onNetworkReplaced() {
    this._endCanonicalAnimation();
    this._postInteractionCanonicalHold = false;
    this.host.handleNetworkReplaced();
    this._asyncGeneration += 1;
    this._readyTarget = null;
    this._targetPlacementCompletedAt = null;
    this._targetPlacementLagEligible = false;
    this._sparseSceneCache = null;
    this._pendingSnapshot = null;
    this._coalescedReductionPending = false;
    this._staleDropReason = null;
    this._completedAtForTick = null;
    this._lastIdentityEpoch = this.host.getIdentityEpoch();
    this._lastInputSignature = '';
    this._lastInputToken = null;
    this._lastCameraChangeAt = Number.NEGATIVE_INFINITY;
    this._lastManualCameraActivityAt = Number.NEGATIVE_INFINITY;
    this._softMembershipWakeAuthorizedAt = null;
    this._clearRenderVisibilityWakeup();
    this._renderVisibilityByKey.clear();
    this._lastRenderedAnchorByKey.clear();
    this._renderedBaseKeys.clear();
    this._materialViewAnchorToken = null;
    this._materialViewAdoptionTargetVersion = null;
    this._materialViewDisplacementPx = 0;
    this._materialViewPeakDisplacementPx = 0;
    this._materialCameraGesturePending = false;
    this._minorViewContinuityHold = false;
    this._layoutLivenessActive = false;
    this._target = emptyTarget(null, nextVersion(this._targetSerial));
    this._clearWakeup();
    this._resetConvergenceGovernor();
    this._entryByKey.clear();
    this.transitionManager.reset();
    this.observer.invalidateIdentity();
    this.renderer.clear();
    this.hoverOverlay.clear();
    this._hoverTarget = null;
    this._hoverTargetVersion = nextVersion(this._hoverTargetVersion);
    this._lastHoverRender = {
      requestedId: -1,
      renderedId: -1,
      rendered: false,
      anchorSource: 'network-replaced',
      suppressedBaseCount: 0,
      reservation: null,
    };
    this._targetDirty = true;
    this._explicitTargetDirty = true;
    this.host.requestRender();
  }

  onAfterRender(detail = {}) {
    if (this._destroyed || !this.host.isRendererReady()) return false;
    // A graph render supersedes the complete cached SVG-only animation, not
    // just its pending callback. If this render takes the tracking-only or an
    // early-return path, retaining the owner token would leave
    // `canonicalAnimationActive` true with no scheduled work. The full path
    // starts a fresh exact-current loop below when one is actually needed.
    this._endCanonicalAnimation();
    const now = this.scheduler?.now?.() ?? 0;
    const snapshotStartedAt = this.stageTimings.start();
    const snapshot = this.snapshotProvider.capture(this.config, {
      frameId: detail.frameId ?? 0,
      configVersion: this._configVersion,
      selectionModeVersion: this._selectionModeVersion,
      fontMetricsVersion: this._fontMetricsVersion,
    });
    this.stageTimings.finish('snapshot', snapshotStartedAt);
    if (!snapshot) return false;
    // Quiet convergence remains progressive. A previous implementation held
    // ordinary changes here and then replaced the entire displayed set in one
    // non-fading epoch, producing the visible all-at-once jump on release.
    this._postInteractionCanonicalHold = false;
    const previousInputToken = this._lastInputToken;
    const currentInputToken = tokenFromSnapshot(snapshot);
    const cameraOnlyChange = cameraOnlyInputChange(previousInputToken, currentInputToken);
    const cameraChanged = Boolean(
      previousInputToken
      && (
        previousInputToken.cameraVersion !== currentInputToken.cameraVersion
        || previousInputToken.viewportVersion !== currentInputToken.viewportVersion
        || finite(previousInputToken.cameraTransitionVersion, 0)
          !== finite(currentInputToken.cameraTransitionVersion, 0)
      )
    );
    if (cameraChanged) {
      this._lastCameraChangeAt = now;
    }
    const snapshotLastManualCameraAt = finite(
      snapshot?.interaction?.lastManualCameraAt,
      Number.NaN,
    );
    if (Number.isFinite(snapshotLastManualCameraAt)) {
      this._lastManualCameraActivityAt = Math.max(
        this._lastManualCameraActivityAt,
        snapshotLastManualCameraAt,
      );
    }
    if (!manualCameraInteractionIsQuiet(snapshot)) {
      if (!Number.isFinite(snapshotLastManualCameraAt)) {
        this._lastManualCameraActivityAt = now;
      }
      this._materialCameraGesturePending = true;
    } else if (cameraChanged && snapshot?.interaction?.layoutActive !== true) {
      // Programmatic stopped-layout camera changes and resize-driven camera
      // changes have no active pointer. They are still one spatial gesture;
      // retain the old endpoint anchor until elapsed camera stability decides
      // whether the change was minor or material.
      this._lastManualCameraActivityAt = now;
      this._materialCameraGesturePending = true;
    }
    if (this._materialCameraGesturePending) {
      // Measure camera motion at render time: asynchronous candidate results
      // can miss the entire zoom excursion. Returning to the starting pose
      // does not restore labels already replaced in the narrow view.
      this._materialViewPeakDisplacementPx = Math.max(
        this._materialViewPeakDisplacementPx ?? 0,
        viewDisplacementPx(this._materialViewAnchorToken, currentInputToken),
      );
    }
    this._lastInputToken = currentInputToken;
    if (this._lastIdentityEpoch !== snapshot.identityEpoch) {
      if (this._lastIdentityEpoch != null) {
        this.transitionManager.reset();
        this.observer.invalidateIdentity();
        this._clearRenderVisibilityWakeup();
        this._renderVisibilityByKey.clear();
        this._lastRenderedAnchorByKey.clear();
        this._renderedBaseKeys.clear();
        this.renderer.clear();
        this._entryByKey.clear();
        this._hoverTarget = null;
        this._hoverTargetVersion = nextVersion(this._hoverTargetVersion);
        this.hoverOverlay.clear();
        this._lastHoverRender = {
          requestedId: -1,
          renderedId: -1,
          rendered: false,
          anchorSource: 'identity-changed',
          reason: 'identity-changed',
          suppressedBaseCount: 0,
          reservation: null,
        };
      }
      this._lastIdentityEpoch = snapshot.identityEpoch;
      this._targetDirty = true;
      this._explicitTargetDirty = true;
    }

    const signature = inputSignature(snapshot);
    if (signature !== this._lastInputSignature) {
      this._endCanonicalAnimation();
      this._lastInputSignature = signature;
      this._targetDirty = true;
      this._invalidateConvergence(now);
    }
    const targetBeforeReady = this._target;
    this._applyReadyTarget(snapshot, now);
    const readyTargetApplied = this._target !== targetBeforeReady;

    const baseEnabled = this.config.mode !== 'off' && Math.floor(this.config.maxVisible ?? 0) > 0;
    const hoverTarget = this._hoverPolicy.enabled ? this._hoverTarget : null;
    const hoverId = Number.isInteger(hoverTarget?.id) ? hoverTarget.id : -1;
    if (!baseEnabled && hoverId < 0) {
      this.transitionManager.reset();
      this._clearRenderVisibilityWakeup();
      this._renderVisibilityByKey.clear();
      this._lastRenderedAnchorByKey.clear();
      this._renderedBaseKeys.clear();
      this.renderer.clear();
      this._renderHover(null, 0);
      this._clearWakeup();
      this._clearTransitionWakeup('base-disabled', now);
      return false;
    }

    // Selected-only eligibility must be checked even on camera-only frames:
    // deselection is a hard exclusion, independent of continuity hysteresis.
    const trackingOnly = baseEnabled
      && this.config.mode !== 'selected-only'
      && !Number.isFinite(this._softMembershipWakeAuthorizedAt)
      && cameraOnlyChange
      && !readyTargetApplied
      && !this._explicitTargetDirty
      && !this._isTargetUpdateDue(now)
      && targetCoversCurrentScene(this._target?.snapshotToken, snapshot)
      && this._transitionAllowsTrackingOnly();

    if (trackingOnly) {
      const trackingStartedAt = this.stageTimings.start();
      const residentHandles = this.transitionManager.getResidentHandles();
      const hoverHandles = hoverId >= 0
        ? [{ identityEpoch: snapshot.identityEpoch, id: hoverId }]
        : [];
      const tracked = this.observer.observe({
        residentHandles: [...residentHandles, ...hoverHandles],
        canonicalHandles: [],
        urgentHandles: hoverHandles,
        snapshot,
        config: this.config,
        now,
      });
      const displayedState = this.transitionManager.displayedState;
      const observations = this._prepareTrackingObservations(
        tracked.displayedObservations,
        residentHandles,
        displayedState,
        snapshot,
      );
      const advanced = this._advanceTrackingPlacements(
        displayedState,
        observations,
        now,
      );
      this.stageTimings.finish('tracking', trackingStartedAt);
      const trackingCommit = {
        additions: 0,
        removals: 0,
        replacements: 0,
        hardInvalid: 0,
        retained: advanced.displayedState.length,
        changes: [],
        displayedState: advanced.displayedState,
        needsAnotherTick: advanced.placementMovingCount > 0,
      };
      this._pipelineDiagnostics.trackingOnlyFrames += 1;
      this._pipelineDiagnostics.lastMode = 'tracking-only';
      const preparedHover = this._prepareHover(hoverTarget, tracked.displayedObservations, snapshot);
      const suppressedBaseCount = this._renderDisplayed(
        advanced.displayedState,
        observations,
        preparedHover?.reservation ?? null,
        snapshot.viewport,
        now,
      );
      this._renderHover(preparedHover, suppressedBaseCount);
      this._recordDiagnostics(snapshot, now, trackingCommit);
      this._pruneEntryCache();
      if (trackingCommit.needsAnotherTick) this.host.requestRender();
      if (this._targetDirty) this._scheduleTargetWakeup(now);
      return true;
    }

    if (baseEnabled) this._updateTarget(snapshot, now);
    const convergence = baseEnabled
      ? this._resolveConvergenceGovernor(snapshot, now)
      : null;

    const residentHandles = this.transitionManager.getResidentHandles();
    const targetHandles = this._target.entries.map((entry) => entry.handle);
    const hoverHandles = hoverId >= 0
      ? [{ identityEpoch: snapshot.identityEpoch, id: hoverId }]
      : [];
    const trackedHandles = [
      ...residentHandles,
      ...targetHandles,
      ...hoverHandles,
    ];
    const trackingStartedAt = this.stageTimings.start();
    const tracked = this.observer.observe({
      // Visible residents (plus the single hover overlay) have cache priority.
      // Canonical-only handles are bounded warmups and may never evict them.
      residentHandles: [...residentHandles, ...hoverHandles],
      canonicalHandles: targetHandles,
      urgentHandles: hoverHandles,
      snapshot,
      config: this.config,
      now,
    });
    this.stageTimings.finish('tracking', trackingStartedAt);
    const observations = this._prepareObservations(
      tracked.displayedObservations,
      trackedHandles,
      snapshot,
      now,
    );
    const preparedHover = this._prepareHover(hoverTarget, tracked.displayedObservations, snapshot);
    // Persistent rendered conflicts first request local slot repair, then
    // make obsolete residents eligible for Scheduler-authorized replacement.
    // Each conflict is evaluated independently: there is no global action
    // rate, FIFO queue, or per-render quota. Large disturbances may therefore
    // reflow many retained labels together while small movements that do not
    // create persistent conflicts leave both placement and membership alone.
    const forcedReplacementKeys = this._resolveConflictForcedReplacementKeys(
      observations,
      {
        now,
        interactionQuiet: convergence?.diagnostics?.interactionQuiet !== false,
        allowReplacement: convergence?.diagnostics?.canonicalAdoptionEligible === true
          || snapshot?.interaction?.layoutActive === true
          || snapshot?.interaction?.pointerActive === true || snapshot?.interaction?.wheelActive === true,
        allowQuietRepair: convergence?.diagnostics?.canonicalAdoptionEligible === true,
        gestureDisplacementPx: snapshot?.interaction?.gestureDisplacementPx,
      },
    );
    const conflictReflowKeys = new Set(this._lastConflictReflowKeys);
    const transitionConfig = convergence?.transitionConfig ?? null;
    if (transitionConfig?.allowSoftMembershipActions === true) {
      // One fired timeout authorizes one transition evaluation. Consume the
      // authorization before planning so placement failure or a later render
      // cannot reuse it as implicit membership credit.
      this._softMembershipWakeAuthorizedAt = null;
    }
    if (this._lastConvergence) {
      this._lastConvergence = {
        ...this._lastConvergence,
        retainedConflictCount: this._lastRetainedConflictCount,
        conflictForcedCount: this._lastConflictForcedCount,
        conflictReflowCount: conflictReflowKeys.size,
      };
    }

    let commit = null;
    let placementBypassed = false;
    if (baseEnabled) {
      try {
        const transitionBefore = this.transitionManager.getDiagnostics();
        const transitionPlanStartedAt = this.stageTimings.start();
        const proposal = this.transitionManager.plan({
          target: this._target,
          observations,
          now,
          config: transitionConfig,
          forcedReplacementKeys,
        });
        this.stageTimings.finish('transition', transitionPlanStartedAt);
        const placementBypass = proposal.actions.length === 0
          && forcedReplacementKeys.size === 0
          && conflictReflowKeys.size === 0
          && convergence?.diagnostics?.fastConvergence !== true
          && transitionBefore.placementMovingCount === 0;
        placementBypassed = placementBypass;
        const placementStartedAt = this.stageTimings.start();
        const resolution = placementBypass
          ? {
                transactionId: proposal.transactionId,
                acceptedActionIds: [],
                rejectedActions: [],
                placementUpdates: new Map(),
                metrics: {
                  proposedActions: 0,
                  acceptedActions: 0,
                  rejectedActions: 0,
                  trackingOnlyBypass: true,
                },
            }
          : this.placementTracker.resolve({
                proposal,
                displayedState: proposal.projectedDisplayedState,
                target: this._placementTargetWithResidentEntries(),
                observations,
                now,
                config: {
                  // Normally retained labels keep their existing viable slot.
                  // Only a proven material camera endpoint aligns the shared
                  // field to its exact canonical geometry; ordinary quiet
                  // updates must not start synchronized spring animations.
                  alignSharedToCanonical:
                    transitionConfig?.forceCanonicalAdoption === true,
                  // Persistent conflicts make this placement pass run, but
                  // they do not force a retained identity onto the latest
                  // canonical slot. Ordinary slot repair must still satisfy
                  // its own elapsed dwell and cooldown; otherwise a fast GPU
                  // target stream can bounce one label among valid slots.
                  // A stable material endpoint may begin all independent
                  // incoming crossfades together. Labels already fading from
                  // an animation pose must not serialize that endpoint into a
                  // second post-animation wave.
                  ignoreExitingBlockers: transitionConfig?.forceCanonicalAdoption === true,
                  forceCanonicalAdoption:
                    transitionConfig?.forceCanonicalAdoption === true,
                },
              });
        this.stageTimings.finish('placement', placementStartedAt);
        if (placementBypass) {
          this._pipelineDiagnostics.placementBypassFrames += 1;
          this._pipelineDiagnostics.lastMode = 'transition-only';
        } else {
          this._pipelineDiagnostics.lastMode = 'full';
        }
        this._lastPlacementMetrics = {
          ...(resolution.metrics ?? {}),
          rejectedReasons: (resolution.rejectedActions ?? [])
            .slice(0, 8)
            .map((action) => String(action.reason ?? 'rejected')),
        };
        const transitionCommitStartedAt = this.stageTimings.start();
        commit = this.transitionManager.commit(resolution, now);
        this.stageTimings.finish('transition', transitionCommitStartedAt);
        if (
          transitionConfig?.forceCanonicalAdoption === true
          && this._lastConvergence?.endpointQuiet === true
          && commit?.superseded !== true
          && (
            (commit?.targetOnlyCount === 0 && commit?.displayOnlyCount === 0)
            || (
              commit?.quiescent === true
              && commit?.stableWithCanonicalMismatch === true
            )
          )
        ) {
          if (this._target?.snapshotToken) {
            this._materialViewAnchorToken = { ...this._target.snapshotToken };
          }
          this._materialViewAdoptionTargetVersion = null;
          this._materialViewDisplacementPx = 0;
          this._materialViewPeakDisplacementPx = 0;
          this._materialCameraGesturePending = false;
          this._minorViewContinuityHold = false;
        }
        this._advanceSettledMinorViewAnchor(commit, transitionConfig);
      } catch (error) {
        this.transitionManager.abort();
        console.warn('LabelSystem transition transaction failed', error);
      }
    } else {
      this.transitionManager.reset();
      this._clearRenderVisibilityWakeup();
      this._renderVisibilityByKey.clear();
      this._lastRenderedAnchorByKey.clear();
      this._renderedBaseKeys.clear();
      this.renderer.clear();
    }
    if (commit) {
      this._lastCommit = commit;
      this.diagnostics.recordChanges(commit.changes, { now, targetVersion: this._target.targetVersion });
    }
    // Placement and transition completion can change the rendered reservation
    // field after the pre-plan conflict audit (for example, an entrant becomes
    // fully visible on this commit). Audit that committed field as well. If it
    // exposes a mixed canonical/display conflict, request one evaluation so
    // the transition planner can either consume elapsed Scheduler service or
    // arm its exact next deadline. This request never grants membership credit
    // and therefore does not make throughput render-tick dependent.
    // With no membership action or moving slot, the first audit already saw
    // this exact anchor/offset field (including entering labels). A fade-only
    // commit cannot change its pairs; avoid repeating the quadratic audit.
    const reuseConflictAudit = placementBypassed && commit?.superseded !== true
      && commit?.changes?.length === 0;
    const postCommitForcedReplacementKeys = reuseConflictAudit
      ? forcedReplacementKeys : this._resolveConflictForcedReplacementKeys(
      observations,
      {
        now,
        interactionQuiet: convergence?.diagnostics?.interactionQuiet !== false,
        allowReplacement: convergence?.diagnostics?.canonicalAdoptionEligible === true
          || snapshot?.interaction?.layoutActive === true
          || snapshot?.interaction?.pointerActive === true || snapshot?.interaction?.wheelActive === true,
        allowQuietRepair: convergence?.diagnostics?.canonicalAdoptionEligible === true,
        gestureDisplacementPx: snapshot?.interaction?.gestureDisplacementPx,
      },
    );
    const conflictNextUpdateAt = this._lastConflictNextUpdateAt;
    const postCommitConflictWorkPending = postCommitForcedReplacementKeys.size > 0
      || this._lastConflictReflowKeys.size > 0
      || Number.isFinite(conflictNextUpdateAt);
    if (this._lastConvergence) {
      this._lastConvergence = {
        ...this._lastConvergence,
        retainedConflictCount: this._lastRetainedConflictCount,
        conflictForcedCount: this._lastConflictForcedCount,
        conflictReflowCount: this._lastConflictReflowKeys.size,
      };
    }
    const transitionWorkPending = Boolean(commit) && (
      commit.needsAnimationFrame || Number.isFinite(commit.nextUpdateAt)
    );
    let cachedTransitionLoopReady = false;
    if (transitionWorkPending && convergence?.diagnostics?.fastConvergence === true) {
      if (this._canonicalAnimation && !this._canonicalAnimationMatches(snapshot)) {
        this._endCanonicalAnimation();
      }
      if (!this._canonicalAnimation) this._beginCanonicalAnimation();
      cachedTransitionLoopReady = this._canonicalAnimationMatches(snapshot);
      if (cachedTransitionLoopReady) {
        this._cacheCanonicalFrameContext({ snapshot, observations, preparedHover });
      } else {
        this._endCanonicalAnimation();
      }
    } else if (this._canonicalAnimation) {
      // End a completed cached-position loop before recording diagnostics so
      // its final frame publishes the true quiescent state.
      this._endCanonicalAnimation();
    }
    const displayedState = commit?.displayedState ?? this.transitionManager.displayedState;
    const suppressedBaseCount = baseEnabled
      ? this._renderDisplayed(
          displayedState,
          commit?.superseded === true ? [] : observations,
          preparedHover?.reservation ?? null,
          snapshot.viewport,
          now,
        )
      : 0;
    this._renderHover(preparedHover, suppressedBaseCount);
    // Publish diagnostics only after the old wake has been retired or the new
    // absolute deadline has been armed. Otherwise the final settled render can
    // leave `data-label-quiescent=false` solely because a stale timer handle is
    // cleared a few lines later, with no subsequent DOM update.
    const nextScheduledUpdateAt = Math.min(
      convergence?.diagnostics?.membershipTimeBlocked === true
        ? Number.POSITIVE_INFINITY
        : Number.isFinite(commit?.nextUpdateAt)
          ? commit.nextUpdateAt
          : Number.POSITIVE_INFINITY,
      Number.isFinite(conflictNextUpdateAt) ? conflictNextUpdateAt : Number.POSITIVE_INFINITY,
    );
    if (Number.isFinite(nextScheduledUpdateAt)) {
      this._scheduleTransitionWakeup(nextScheduledUpdateAt, now);
    } else {
      this._clearTransitionWakeup('no-transition-deadline', now);
    }
    this._recordDiagnostics(snapshot, now, commit);
    this._pruneEntryCache();

    if (commit?.needsAnimationFrame) {
      const scheduledCanonicalFrame = cachedTransitionLoopReady
        && this._scheduleCanonicalFrame({ snapshot, observations, preparedHover });
      if (!scheduledCanonicalFrame) this.host.requestRender();
    } else if (!Number.isFinite(commit?.nextUpdateAt) && this._canonicalAnimation) {
      this._endCanonicalAnimation();
    }
    if (
      postCommitConflictWorkPending
      && !commit?.needsAnimationFrame
      && !Number.isFinite(nextScheduledUpdateAt)
    ) this.host.requestRender();
    if (this._targetDirty && baseEnabled) this._scheduleTargetWakeup(now);
    return true;
  }

  getDiagnostics(options = {}) {
    const diagnosticState = options?.includeHistory === false
      ? this.diagnostics.getSummary(this.scheduler?.now?.() ?? null)
      : this.diagnostics.getDiagnostics(this.scheduler?.now?.() ?? null);
    const displayed = this.transitionManager.displayedState.map((state) => ({
      id: state.id,
      identityEpoch: state.identityEpoch,
      state: state.state,
      opacity: state.opacity,
      slot: state.slot,
      offset: state.offset ? { ...state.offset } : null,
      targetOffset: state.targetOffset ? { ...state.targetOffset } : null,
      offsetVelocity: state.offsetVelocity ? { ...state.offsetVelocity } : null,
      rectangle: state.rectangle ? { ...state.rectangle } : null,
    }));
    let freshRenderedConflictCount = null;
    if (options?.includeConflictAudit === true) {
      const active = displayed.filter((state) => state.state !== 'exiting' && state.rectangle);
      freshRenderedConflictCount = 0;
      for (let left = 0; left < active.length; left += 1) {
        for (let right = left + 1; right < active.length; right += 1) {
          if (labelRectanglesConflict(
            active[left].rectangle,
            active[right].rectangle,
            finite(this.placementTracker.config.retainedClearancePx, 0),
          )) freshRenderedConflictCount += 1;
        }
      }
    }
    return {
      ...diagnosticState,
      displayed,
      tracking: this.observer.getDiagnostics(),
      pipeline: {
        ...this._pipelineDiagnostics,
        targetWakePending: this._wakeHandle != null,
        targetWakeAt: Number.isFinite(this._wakeAt) ? this._wakeAt : null,
        canonicalFramePending: this._canonicalFrameHandle != null,
        canonicalAnimationActive: this._canonicalAnimation != null,
        convergenceWakePending: this._convergenceWakeHandle != null,
        transitionWakePending: this._transitionWakeHandle != null,
        transitionWakeAt: Number.isFinite(this._transitionWakeAt)
          ? this._transitionWakeAt
          : null,
        renderVisibilityWakePending: this._renderVisibilityWakeHandle != null,
        renderVisibilityWakeAt: Number.isFinite(this._renderVisibilityWakeAt)
          ? this._renderVisibilityWakeAt
          : null,
        renderVisibilitySuppressedCount: this._renderVisibilityByKey.size,
        postInteractionCanonicalHold: this._postInteractionCanonicalHold,
      },
      transition: this.transitionManager.getDiagnostics(),
      experiments: { ...this.experiments },
      timings: this.stageTimings.getDiagnostics(),
      placement: this._lastPlacementMetrics ? { ...this._lastPlacementMetrics } : null,
      convergence: this._lastConvergence ? {
        ...this._lastConvergence,
        freshRenderedConflictCount,
      } : null,
      lastTick: this._lastTick ? { ...this._lastTick } : null,
      hover: {
        ...this._lastHoverRender,
        reservation: this._lastHoverRender.reservation
          ? {
              ...this._lastHoverRender.reservation,
              rect: { ...this._lastHoverRender.reservation.rect },
            }
          : null,
      },
      target: {
        count: this._target?.count ?? 0,
        version: this._target?.targetVersion ?? null,
        requestId: this._target?.snapshotToken?.requestId ?? null,
        capturedAt: this._target?.snapshotToken?.capturedAt ?? null,
        cameraVersion: this._target?.snapshotToken?.cameraVersion ?? null,
        cameraTransitionVersion: this._target?.snapshotToken?.cameraTransitionVersion ?? null,
        positionVersion: this._target?.snapshotToken?.positionVersion ?? null,
        viewportVersion: this._target?.snapshotToken?.viewportVersion ?? null,
        placementCompletedAt: this._targetPlacementCompletedAt,
        placementLagEligible: this._targetPlacementLagEligible,
        ids: (this._target?.entries ?? []).map((entry) => Number(entry.id ?? entry.handle?.id)),
        entries: options?.includeConflictAudit === true
          ? (this._target?.entries ?? []).map((entry) => ({
              id: Number(entry.id ?? entry.handle?.id),
              identityEpoch: Number(entry.identityEpoch ?? entry.handle?.identityEpoch ?? 0),
              rank: Number(entry.rank ?? 0),
              packedPriority: Number(entry.packedPriority ?? entry.utilityBand ?? 0),
              utilityBand: Number(entry.utilityBand ?? entry.packedPriority ?? 0),
              semanticBand: Number(entry.semanticBand ?? 0),
              areaBand: Number(entry.areaBand ?? 0),
              visibilityBand: Number(entry.visibilityBand ?? 0),
              densityBand: Number(entry.densityBand ?? 0),
              depth: Number(entry.depth ?? 0),
              anchorX: Number(entry.anchorX ?? 0),
              anchorY: Number(entry.anchorY ?? 0),
              slot: entry.slot ?? null,
              rect: entry.rect ? { ...entry.rect } : null,
            }))
          : null,
      },
      async: {
        inFlightReductionCount: this._inFlight ? 1 : 0,
        pendingReductionCount: this._pendingSnapshot || this._coalescedReductionPending ? 1 : 0,
        reducerBackend: this._lastReducerBackend,
        failureReason: this._asyncFailureReason || null,
        synchronousCpuNodeLimit: this._maxSynchronousCpuNodes(),
      },
    };
  }

  async createSnapshot(options = {}) {
    if (typeof document === 'undefined' || this.config.mode === 'off') return null;
    const exportConfig = { ...this.config, ...(options.config ?? {}) };
    const snapshot = this.snapshotProvider.capture(exportConfig, {
      frameId: options.frameId ?? 0,
      configVersion: this._configVersion,
      selectionModeVersion: this._selectionModeVersion,
      fontMetricsVersion: this._fontMetricsVersion,
    });
    if (!snapshot) return null;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const renderer = new SvgLabelRenderer(svg, {
      resolveMappedStyles: this.resolveMappedStyles,
      maxDomNodes: Math.max(1, Math.floor(exportConfig.maxVisible ?? 120)),
    });
    try {
      const targetOptions = {
        targetVersion: `export:${snapshot.requestId}`,
        metricsRenderer: renderer,
        config: exportConfig,
      };
      const reduceExportScene = (scene) => this._reduceScene(
        exportSceneSnapshot(scene, options),
        targetOptions,
      );
      const reduction = this.host.withCpuSceneSnapshot(exportConfig, reduceExportScene, {
        requestId: snapshot.requestId,
        capturedAt: snapshot.capturedAt,
        frameId: snapshot.frameId,
        configVersion: snapshot.configVersion,
        selectionModeVersion: snapshot.selectionModeVersion,
        fontMetricsVersion: snapshot.fontMetricsVersion,
      });
      let target = reduction
        ? this._finalizeReduction(reduction, reduction, targetOptions)
        : null;
      if (!target) {
        const scene = await this.host.requestTransientCpuScene(exportConfig, {
          ...snapshot,
          maxNodes: this._maxTransientCpuNodes(),
        });
        if (scene) target = this._buildTarget(exportSceneSnapshot(scene, options), targetOptions);
      }
      if (!target) return null;
      const entries = target.entries.map((entry) => this._canonicalRenderEntry(entry));
      renderer.render(entries, exportConfig);
      return renderer.createSnapshot(options);
    } finally {
      renderer.destroy();
    }
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    this._endCanonicalAnimation();
    this._asyncGeneration += 1;
    this._readyTarget = null;
    this._targetPlacementCompletedAt = null;
    this._targetPlacementLagEligible = false;
    this._sparseSceneCache = null;
    this._pendingSnapshot = null;
    this._coalescedReductionPending = false;
    this._clearWakeup();
    this._clearConvergenceWakeup();
    this._clearTransitionWakeup();
    this._clearRenderVisibilityWakeup();
    this._renderVisibilityByKey.clear();
    this._lastRenderedAnchorByKey.clear();
    this._renderedBaseKeys.clear();
    this._destroyGpuReducer();
    this._schedulerLifecycleCleanup?.();
    this._schedulerLifecycleCleanup = null;
    this.observer.destroy();
    this.snapshotProvider.destroy();
    this.renderer.destroy();
    this.hoverOverlay.destroy();
    this.transitionManager.reset();
    this.diagnostics.reset();
    this._entryByKey.clear();
    this._hoverTarget = null;
    this.host = null;
    this.scheduler = null;
  }

  _isTargetUpdateDue(now) {
    if (!this._targetDirty) return false;
    if (this.config.mode === 'selected-only') return true;
    const interval = 1000 / Math.max(1, policyFor(this.config).targetHz);
    return now - this._lastTargetAt >= interval;
  }

  _transitionAllowsTrackingOnly() {
    const status = this.transitionManager.getDiagnostics();
    // Canonical disagreement is intentionally allowed here. Evidence, token,
    // and membership decisions advance on the next target-rate/full frame;
    // doing the same O(B) planning on every intervening camera frame only
    // makes anchor tracking compete with selection work. Active fades remain
    // full-frame work because opacity must advance continuously.
    return status.pendingTransaction == null
      && status.enteringCount === 0
      && status.exitingCount === 0;
  }

  _prepareTrackingObservations(rawObservations, residentHandles, displayedState, snapshot = null) {
    const rawById = new Map((rawObservations ?? []).map((entry) => [Number(entry.id), entry]));
    const stateByKey = new Map(
      displayedState.map((state) => [labelHandleKey(state.handle), state]),
    );
    const observations = [];
    for (const handle of residentHandles) {
      const key = labelHandleKey(handle);
      const state = stateByKey.get(key);
      const canonical = this._entryByKey.get(key);
      const raw = rawById.get(Number(handle.id));
      const rawCurrent = Number.isFinite(raw?.anchorX)
        && Number.isFinite(raw?.anchorY)
        && (
          snapshot == null
          || raw.positionVersion == null
          || raw.positionVersion === snapshot.positionVersion
        );
      const canonicalCurrent = snapshot != null
        && exactTokenMatches(this._target?.snapshotToken, snapshot)
        && dynamicTokenMatches(this._target?.snapshotToken, snapshot)
        && this._target.entries.some((entry) => labelHandleKey(entry.handle) === key)
        && Number.isFinite(canonical?.anchorX)
        && Number.isFinite(canonical?.anchorY);
      const anchorX = rawCurrent ? raw.anchorX : (canonicalCurrent ? canonical.anchorX : undefined);
      const anchorY = rawCurrent ? raw.anchorY : (canonicalCurrent ? canonical.anchorY : undefined);
      const widthPx = finite(canonical?.widthPx, state?.rectangle?.width ?? 0);
      const heightPx = finite(canonical?.heightPx, state?.rectangle?.height ?? 0);
      const offset = state?.offset ?? canonical?.offset ?? {
        x: canonical?.offsetX ?? 0,
        y: canonical?.offsetY ?? 0,
      };
      observations.push({
        ...raw,
        handle,
        id: handle.id,
        identityEpoch: handle.identityEpoch,
        currentProjection: rawCurrent || canonicalCurrent,
        renderAnchorX: raw?.anchorX,
        renderAnchorY: raw?.anchorY,
        renderProjectionInvalid: Boolean(raw) && (
          !Number.isFinite(raw.anchorX) || !Number.isFinite(raw.anchorY)
        ),
        anchorX,
        anchorY,
        widthPx,
        heightPx,
        gapPx: canonical?.gapPx ?? normalizeLabelOffsetPx(this.config.offsetPx),
        slot: state?.slot ?? canonical?.slot ?? null,
        rect: Number.isFinite(anchorX) && Number.isFinite(anchorY)
          ? {
              x: anchorX + finite(offset.x, 0),
              y: anchorY + finite(offset.y, 0),
              width: widthPx,
              height: heightPx,
            }
          : state?.rectangle ?? canonical?.rect ?? null,
      });
    }
    return observations;
  }

  _advanceTrackingPlacements(displayedState, observations, now) {
    const observationByKey = new Map(
      observations.map((entry) => [labelHandleKey(entry.handle), entry]),
    );
    let placementMovingCount = 0;
    const next = displayedState.map((state) => {
      const observation = observationByKey.get(labelHandleKey(state.handle));
      const targetOffset = state.targetOffset ?? state.offset ?? { x: 0, y: 0 };
      const deltaMs = Number.isFinite(state.placementUpdatedAt)
        ? Math.max(0, now - state.placementUpdatedAt)
        : 0;
      const spring = this.placementTracker.config.animateOffsets
        ? stepCriticallyDampedOffset({
            offset: state.offset,
            targetOffset,
            velocity: state.offsetVelocity,
            deltaMs,
            angularFrequency: this.placementTracker.config.springAngularFrequency,
          })
        : {
            offset: { x: finite(targetOffset.x, 0), y: finite(targetOffset.y, 0) },
            velocity: { x: 0, y: 0 },
            settled: true,
          };
      const moving = spring.settled !== true;
      if (moving) placementMovingCount += 1;
      const offset = moving
        ? spring.offset
        : { x: finite(targetOffset.x, 0), y: finite(targetOffset.y, 0) };
      const velocity = moving ? spring.velocity : { x: 0, y: 0 };
      const width = finite(observation?.widthPx, state.rectangle?.width ?? 0);
      const height = finite(observation?.heightPx, state.rectangle?.height ?? 0);
      const rectangle = Number.isFinite(observation?.anchorX)
        && Number.isFinite(observation?.anchorY)
        ? {
            x: observation.anchorX + offset.x,
            y: observation.anchorY + offset.y,
            width,
            height,
          }
        : state.rectangle;
      return {
        ...state,
        handle: { ...state.handle },
        offset,
        targetOffset: { x: finite(targetOffset.x, 0), y: finite(targetOffset.y, 0) },
        offsetVelocity: velocity,
        rectangle: rectangle ? { ...rectangle } : null,
        placementUpdatedAt: now,
      };
    });
    return { displayedState: next, placementMovingCount };
  }

  _invalidateConvergence(now = null) {
    this._clearConvergenceWakeup();
    this._clearTransitionWakeup('convergence-invalidated', now);
    this._convergenceStableSince = null;
    if (this._lastConvergence) {
      this._lastConvergence = {
        ...this._lastConvergence,
        mode: 'active',
        fastConvergence: false,
        stableForMs: 0,
      };
    }
  }

  _resetConvergenceGovernor() {
    this._clearConvergenceWakeup();
    this._clearTransitionWakeup();
    this._convergenceStableSince = null;
    this._appliedMembershipSignature = null;
    this._appliedDynamicSignature = null;
    this._lastConvergence = null;
    this._lastRetainedConflictCount = 0;
    this._lastConflictForcedCount = 0;
    this._lastConflictReflowKeys = new Set();
    this._lastConflictNextUpdateAt = null;
    this._retainedConflictSince.clear();
    this._retainedConflictReflowAt.clear();
  }

  _resolveConflictForcedReplacementKeys(observations, options = {}) {
    if (this.experiments.retentionLiveness === 'forced-max-stick') {
      this._lastRetainedConflictCount = 0;
      this._lastConflictForcedCount = 0;
      this._lastConflictReflowKeys = new Set();
      this._lastConflictNextUpdateAt = null;
      this._retainedConflictSince.clear();
      this._retainedConflictReflowAt.clear();
      return new Set();
    }
    const targetKeys = new Set(this._target.entries.map((entry) => labelHandleKey(entry.handle)));
    const observationByKey = new Map(
      observations.map((entry) => [labelHandleKey(entry.handle), entry]),
    );
    const residents = this.transitionManager.displayedState
      // Include entrants as soon as they reserve/render geometry. On the frame
      // where an enter fade reaches opacity one, transition planning advances
      // it to `visible` after this pre-plan conflict audit. Restricting the
      // audit to already-visible residents therefore let the system publish a
      // quiescent frame with a newly completed overlap and no future wake.
      // Exiting residents are deliberately excluded because their paired
      // handoff overlap is transient and already bounded by the crossfade.
      .filter((state) => state.state !== 'exiting')
      .map((state) => ({
        state,
        key: labelHandleKey(state.handle),
        // Reconstruct the resident field at its own offset from the freshest
        // usable node anchor. `state.rectangle` is the prior rendered frame and
        // cannot expose conflicts caused by the current camera/layout motion.
        rect: (() => {
          const observation = observationByKey.get(labelHandleKey(state.handle));
          // A displayed rectangle is direct evidence of text overlap even
          // when its world sample cannot authorize a new node placement.
          if (observation?.renderProjectionUsable === true) {
            return {
              x: observation.renderAnchorX + finite(state.offset?.x, 0),
              y: observation.renderAnchorY + finite(state.offset?.y, 0),
              width: observation.widthPx,
              height: observation.heightPx,
            };
          }
          if ((observation?.currentProjection === true
              || observation?.placementProjectionUsable === true)
            && Number.isFinite(observation?.anchorX)
            && Number.isFinite(observation?.anchorY)
            && Number.isFinite(observation?.widthPx)
            && Number.isFinite(observation?.heightPx)) {
            return {
              x: observation.anchorX + finite(state.offset?.x, 0),
              y: observation.anchorY + finite(state.offset?.y, 0),
              width: observation.widthPx,
              height: observation.heightPx,
            };
          }
          return state.rectangle ?? observation?.rect;
        })(),
      }))
      .sort((left, right) => left.key.localeCompare(right.key));
    const forced = new Set();
    const reflow = new Set();
    const allowChanges = options.allowChanges !== false;
    const now = Number.isFinite(options.now)
      ? Number(options.now)
      : this.scheduler?.now?.() ?? 0;
    const seenConflictPairs = new Set();
    let conflictCount = 0;
    let nextConflictUpdateAt = Number.POSITIVE_INFINITY;
    const clearancePx = finite(this.placementTracker.config.retainedClearancePx, 0);
    // An invisible retained label cannot contribute to the visible field.
    // Persistent offscreen display is soft replacement evidence, not proof
    // that its node disappeared. Keep the normal challenger dwell, placement
    // checks, fades and Scheduler authorization; never remove it outright.
    const quietRepair = options.interactionQuiet === true && options.allowQuietRepair === true;
    if ((options.interactionQuiet !== true || quietRepair) && options.allowReplacement !== false) {
      for (const resident of residents) {
        const observation = observationByKey.get(resident.key);
        if (targetKeys.has(resident.key)
          || (quietRepair && observation?.currentProjection !== true && observation?.renderClipped !== true)
          || (observation?.renderOutsideViewport !== true
            && observation?.renderClipped !== true)) continue;
        const evidenceKey = `outside:${resident.key}`;
        seenConflictPairs.add(evidenceKey);
        let evidence = this._retainedConflictSince.get(evidenceKey);
        if (!evidence) {
          evidence = { since: now };
          this._retainedConflictSince.set(evidenceKey, evidence);
        }
        const dueAt = evidence.since + ACTIVE_CONFLICT_PERSISTENCE_MS + ACTIVE_CONFLICT_REPAIR_GRACE_MS;
        if (now < dueAt) nextConflictUpdateAt = Math.min(nextConflictUpdateAt, dueAt);
        else if (allowChanges) forced.add(resident.key);
      }
    }
    const projectedResidents = residents.filter((entry) => {
      const observation = observationByKey.get(entry.key);
      return entry.rect && (observation?.renderProjectionUsable === true
        || observation?.currentProjection === true
        || observation?.placementProjectionUsable === true);
    });
    for (let left = 0; left < projectedResidents.length; left += 1) {
      const a = projectedResidents[left];
      for (let right = left + 1; right < projectedResidents.length; right += 1) {
        const b = projectedResidents[right];
        if (!labelRectanglesConflict(a.rect, b.rect, clearancePx)) continue;
        conflictCount += 1;
        const pairKey = `${a.key}|${b.key}`;
        seenConflictPairs.add(pairKey);
        const priorConflict = this._retainedConflictSince.get(pairKey);
        // The same pair can remain unreadable while travelling across the
        // viewport. Translation does not break continuous overlap evidence;
        // separation (handled below), invalid geometry, or identity reset does.
        const conflictSince = priorConflict?.since ?? now;
        const overlapWidth = Math.max(0, Math.min(a.rect.x + a.rect.width, b.rect.x + b.rect.width)
          - Math.max(a.rect.x, b.rect.x));
        const overlapHeight = Math.max(0, Math.min(a.rect.y + a.rect.height, b.rect.y + b.rect.height)
          - Math.max(a.rect.y, b.rect.y));
        const significantOverlap = overlapWidth > 0 && overlapHeight > 0
          && overlapWidth * overlapHeight >= REPLACEMENT_CONFLICT_AREA_FRACTION
            * Math.min(a.rect.width * a.rect.height, b.rect.width * b.rect.height);
        const replacementSince = significantOverlap ? (priorConflict?.replacementSince ?? now) : null;
        const evidence = priorConflict ?? { since: conflictSince, replacementSince: null };
        evidence.replacementSince = replacementSince;
        if (!priorConflict) this._retainedConflictSince.set(pairKey, evidence);
        if (now - conflictSince < ACTIVE_CONFLICT_PERSISTENCE_MS) {
          nextConflictUpdateAt = Math.min(
            nextConflictUpdateAt,
            conflictSince + ACTIVE_CONFLICT_PERSISTENCE_MS,
          );
          continue;
        }
        if (!allowChanges) continue;
        if (forced.has(a.key) || forced.has(b.key)) continue;
        const aTarget = targetKeys.has(a.key);
        const bTarget = targetKeys.has(b.key);
        const reflowAt = this._retainedConflictReflowAt.get(pairKey);
        if (!Number.isFinite(reflowAt)) {
          // Try retaining both identities first. If a moving pair stays
          // overlapped after this repair interval, its obsolete member must
          // become replaceable instead of being protected indefinitely by a
          // size-only priority tie.
          this._retainedConflictReflowAt.set(pairKey, now);
          if (aTarget && bTarget) {
            reflow.add(a.key);
            reflow.add(b.key);
          } else if (aTarget !== bTarget) {
            reflow.add(aTarget ? a.key : b.key);
          } else {
            reflow.add(finite(a.state.currentUtilityBand, 0) >= finite(b.state.currentUtilityBand, 0)
              ? b.key : a.key);
          }
        }
        // A current, stable endpoint may finish local repair after release.
        // Otherwise a brief rotation can leave overlapping obsolete labels
        // permanently protected. This is per-conflict eligibility after slot
        // repair/dwell, never wholesale adoption of a rotated canonical field.
        const currentQuietPair = quietRepair
          && observationByKey.get(a.key)?.currentProjection === true
          && observationByKey.get(b.key)?.currentProjection === true;
        if ((aTarget && bTarget) || !significantOverlap
          || (options.interactionQuiet === true && !currentQuietPair)
          || options.allowReplacement === false) continue;
        const replacementDueAt = Math.max(reflowAt ?? now, replacementSince) + ACTIVE_CONFLICT_REPAIR_GRACE_MS;
        if (now < replacementDueAt) {
          nextConflictUpdateAt = Math.min(nextConflictUpdateAt, replacementDueAt);
          continue;
        }
        const loser = aTarget !== bTarget
          ? (aTarget ? b : a)
          : (finite(a.state.currentUtilityBand, 0) >= finite(b.state.currentUtilityBand, 0) ? b : a);
        // This is eligibility, not authorization. The transition manager
        // still requires a fired Scheduler deadline, mature challenger dwell,
        // cooldown and a successful collision-free replacement placement.
        forced.add(loser.key);
      }
    }
    for (const key of this._retainedConflictSince.keys()) {
      if (!seenConflictPairs.has(key)) {
        this._retainedConflictSince.delete(key);
        this._retainedConflictReflowAt.delete(key);
      }
    }
    while (this._retainedConflictSince.size > MAX_RETAINED_CONFLICT_EVIDENCE) {
      const key = this._retainedConflictSince.keys().next().value;
      this._retainedConflictSince.delete(key);
      this._retainedConflictReflowAt.delete(key);
    }
    while (this._retainedConflictReflowAt.size > MAX_RETAINED_CONFLICT_EVIDENCE) {
      this._retainedConflictReflowAt.delete(this._retainedConflictReflowAt.keys().next().value);
    }
    this._lastRetainedConflictCount = conflictCount;
    this._lastConflictForcedCount = forced.size;
    this._lastConflictReflowKeys = reflow;
    this._lastConflictNextUpdateAt = Number.isFinite(nextConflictUpdateAt)
      ? nextConflictUpdateAt
      : null;
    return forced;
  }

  _resolveConvergenceGovernor(snapshot, now) {
    const policy = policyFor(this.config);
    const stabilityDwellMs = Math.max(0, finite(policy.convergenceStabilityDwellMs, 180));
    const targetWorkPending = Boolean(
      this._targetDirty
      || this._inFlight
      || this._pendingSnapshot
      || this._coalescedReductionPending
      || this._readyTarget
    );
    const structuralCurrent = exactTokenMatches(this._target?.snapshotToken, snapshot);
    const dynamicCurrent = dynamicTokenMatches(this._target?.snapshotToken, snapshot);
    const canonicalCurrentCandidate = structuralCurrent
      && dynamicCurrent
      && !targetWorkPending
      && this._appliedMembershipSignature != null;
    const baseInteractionQuiet = interactionIsQuiet(snapshot);
    const manualInteractionQuiet = manualCameraInteractionIsQuiet(snapshot);
    const cameraStableForMs = Number.isFinite(this._lastCameraChangeAt)
      ? Math.max(0, now - this._lastCameraChangeAt)
      : Number.POSITIVE_INFINITY;
    const cameraStable = cameraStableForMs >= CAMERA_STABILITY_DWELL_MS;
    const manualCameraStableForMs = Number.isFinite(this._lastManualCameraActivityAt)
      ? Math.max(0, now - this._lastManualCameraActivityAt)
      : Number.POSITIVE_INFINITY;
    const endpointQuiet = manualInteractionQuiet
      && manualCameraStableForMs >= CAMERA_STABILITY_DWELL_MS;
    const layoutActive = snapshot?.interaction?.layoutActive === true;
    // Input activity is not a membership lock. The same per-identity dwell,
    // lifetime, priority margin and cooldown apply during and after motion.
    // Only a fired Scheduler timeout authorizes the evaluation in either case.
    const layoutMembershipTimeReady = true;
    const membershipTimeBlocked = false;
    const softMembershipEnabled = Number.isFinite(this._softMembershipWakeAuthorizedAt)
      && this._softMembershipWakeAuthorizedAt <= now + 1e-6;
    const interactionQuiet = baseInteractionQuiet;
    // Time-coherent liveness belongs to persistent challenger/incumbent
    // evidence, not to whether a reduction happened to finish on the latest
    // render generation. Requiring canonicalCurrentCandidate here made a
    // running asynchronous layout disable membership progress, then release a
    // large backlog the moment motion stopped.
    const priorTransitionDiagnostics = this.transitionManager.getDiagnostics();
    const mismatchRatio = Math.max(
      0,
      finite(priorTransitionDiagnostics.targetOnlyCount, 0),
    ) / Math.max(1, Math.floor(this.config.maxVisible ?? 120));
    if (
      this._minorViewContinuityHold
      && mismatchRatio <= LAYOUT_LIVENESS_EXIT_RATIO
    ) {
      this._minorViewContinuityHold = false;
    }
    if (!layoutActive || this._minorViewContinuityHold) {
      this._layoutLivenessActive = false;
    } else if (
      !this._layoutLivenessActive
      && mismatchRatio >= LAYOUT_LIVENESS_ENTER_RATIO
    ) {
      this._layoutLivenessActive = true;
    } else if (
      this._layoutLivenessActive
      && mismatchRatio <= LAYOUT_LIVENESS_EXIT_RATIO
    ) {
      this._layoutLivenessActive = false;
    }
    const forceMaxStick = this.experiments.retentionLiveness === 'forced-max-stick';

    if (!canonicalCurrentCandidate) {
      this._convergenceStableSince = null;
    } else if (!Number.isFinite(this._convergenceStableSince)) {
      this._convergenceStableSince = now;
    }

    const stableForMs = canonicalCurrentCandidate
      ? Math.max(0, now - this._convergenceStableSince)
      : 0;
    // A running layout or camera gesture can briefly produce an exact-current
    // canonical target between position/camera updates. That is not an idle
    // period: promoting those short windows to the quiet replacement envelope
    // creates alternating regional waves as the governor repeatedly switches
    // between active and fast service. Keep the governor on the active,
    // hysteretic Scheduler-time policy until interaction is genuinely quiet.
    const fastConvergence = canonicalCurrentCandidate
      && baseInteractionQuiet
      && endpointQuiet
      && stableForMs >= stabilityDwellMs;
    const canonicalAdoptionDwellMs = Math.max(
      0,
      finite(policy.canonicalAdoptionDwellMs, 80),
    );
    const canonicalAdoptionEligible = canonicalCurrentCandidate
      && baseInteractionQuiet
      && endpointQuiet
      && stableForMs >= canonicalAdoptionDwellMs;
    const convergenceDeadlines = [];
    // The final drag render can land just before the host's recent-input
    // window expires. Unlike pointer activity, this flag has a finite deadline:
    // wake even while it still prevents manualInteractionQuiet.
    const manualQuietAt = snapshot?.interaction?.manualCameraQuietAt;
    if (
      snapshot?.interaction?.manualCameraRecent === true
      && Number.isFinite(manualQuietAt)
      && manualQuietAt > now
    ) {
      convergenceDeadlines.push(manualQuietAt);
    }
    const rawWheelQuietAt = snapshot?.interaction?.wheelQuietAt;
    const wheelQuietAt = rawWheelQuietAt == null
      ? Number.NaN
      : finite(rawWheelQuietAt, Number.NaN);
    if (
      !baseInteractionQuiet
      && snapshot?.interaction?.wheelActive === true
      && Number.isFinite(wheelQuietAt)
      && wheelQuietAt > now
    ) {
      convergenceDeadlines.push(wheelQuietAt);
    }
    if (baseInteractionQuiet && !cameraStable && Number.isFinite(this._lastCameraChangeAt)) {
      convergenceDeadlines.push(this._lastCameraChangeAt + CAMERA_STABILITY_DWELL_MS);
    }
    if (
      manualInteractionQuiet
      && !endpointQuiet
      && Number.isFinite(this._lastManualCameraActivityAt)
    ) {
      convergenceDeadlines.push(
        this._lastManualCameraActivityAt + CAMERA_STABILITY_DWELL_MS,
      );
    }
    if (
      layoutActive
      && manualInteractionQuiet
      && !layoutMembershipTimeReady
      && Number.isFinite(this._lastManualCameraActivityAt)
    ) {
      convergenceDeadlines.push(
        this._lastManualCameraActivityAt + LAYOUT_CAMERA_MEMBERSHIP_DWELL_MS,
      );
    }
    if (canonicalCurrentCandidate && endpointQuiet) {
      if (stableForMs < canonicalAdoptionDwellMs) {
        convergenceDeadlines.push(this._convergenceStableSince + canonicalAdoptionDwellMs);
      }
      if (stableForMs < stabilityDwellMs) {
        convergenceDeadlines.push(this._convergenceStableSince + stabilityDwellMs);
      }
    }
    if (convergenceDeadlines.length > 0) {
      this._scheduleConvergenceWakeup(Math.min(...convergenceDeadlines), now);
    } else {
      this._clearConvergenceWakeup();
    }
    const largeCameraGesture = this._materialCameraGesturePending
      && this._materialViewPeakDisplacementPx >= MATERIAL_VIEW_CHANGE_PX;
    const materialViewAdoption = structuralCurrent && dynamicCurrent
      && this._materialViewAdoptionTargetVersion != null
      && this._materialViewAdoptionTargetVersion === this._target?.targetVersion;
    const structuralViewChange = Boolean(
      this._materialViewAnchorToken
      && this._target?.snapshotToken
      && !exactTokenMatches(this._materialViewAnchorToken, this._target.snapshotToken),
    );
    // Soft count shortfalls never receive eligibility from camera/layout
    // motion. Only an explicitly enabled experimental force-max-stick policy
    // may retire them; reliable hard invalidity remains immediate in the
    // transition manager.
    const allowTargetShortfallExits = false;
    const transitionConfig = fastConvergence
      ? {
          enterDwellMs: policy.currentEnterDwellMs,
          evidenceGraceMs: policy.currentEvidenceGraceMs,
          maxStickMs: policy.currentMaxStickMs,
          forceMaxStick,
          replacementRatePerSecond: policy.currentReplacementRatePerSecond,
          replacementBurst: policy.currentReplacementBurst,
          vacancyFillRatePerSecond: policy.currentVacancyFillRatePerSecond,
          vacancyBurst: policy.currentVacancyBurst,
          reentryCooldownMs: policy.currentReentryCooldownMs,
          placementRetryMs: policy.currentPlacementRetryMs,
          forceCanonicalAdoption: materialViewAdoption,
          allowSoftMembershipActions: softMembershipEnabled,
          allowTargetShortfallExits,
        }
      : {
          enterDwellMs: policy.activeEnterDwellMs,
          evidenceGraceMs: policy.activeEvidenceGraceMs,
          maxStickMs: policy.activeMaxStickMs,
          forceMaxStick,
          replacementRatePerSecond: policy.activeReplacementRatePerSecond,
          replacementBurst: policy.activeReplacementBurst,
          vacancyFillRatePerSecond: policy.activeVacancyFillRatePerSecond,
          vacancyBurst: policy.activeVacancyBurst,
          reentryCooldownMs: policy.activeReentryCooldownMs,
          placementRetryMs: policy.activePlacementRetryMs,
          forceCanonicalAdoption: materialViewAdoption,
          allowSoftMembershipActions: softMembershipEnabled,
          allowTargetShortfallExits,
        };

    this._lastConvergence = {
      mode: fastConvergence ? 'canonical-current' : 'active',
      fastConvergence,
      baseInteractionQuiet,
      interactionQuiet,
      endpointQuiet,
      cameraStable,
      cameraStableForMs,
      manualInteractionQuiet,
      manualCameraStableForMs,
      layoutMembershipTimeReady,
      layoutCameraMembershipDwellMs: LAYOUT_CAMERA_MEMBERSHIP_DWELL_MS,
      membershipTimeBlocked,
      layoutLivenessActive: this._layoutLivenessActive,
      mismatchRatio,
      layoutLivenessEnterRatio: LAYOUT_LIVENESS_ENTER_RATIO,
      layoutLivenessExitRatio: LAYOUT_LIVENESS_EXIT_RATIO,
      cameraStabilityDwellMs: CAMERA_STABILITY_DWELL_MS,
      softMembershipEnabled,
      softMembershipWakeAuthorizedAt: this._softMembershipWakeAuthorizedAt,
      wheelQuietAt: Number.isFinite(wheelQuietAt) ? wheelQuietAt : null,
      gestureDisplacementPx: Math.max(
        0,
        finite(snapshot?.interaction?.gestureDisplacementPx, 0),
      ),
      largeCameraGesture,
      materialViewAdoption,
      allowTargetShortfallExits,
      structuralViewChange,
      materialViewAdoptionTargetVersion: this._materialViewAdoptionTargetVersion,
      materialViewAnchorCameraVersion: this._materialViewAnchorToken?.cameraVersion ?? null,
      materialViewAnchorCameraTransitionVersion:
        this._materialViewAnchorToken?.cameraTransitionVersion ?? null,
      materialViewAnchorCameraDistance: this._materialViewAnchorToken?.cameraDistance ?? null,
      materialViewDisplacementPx: materialViewAdoption
        ? this._materialViewDisplacementPx
        : viewDisplacementPx(
            this._materialViewAnchorToken,
            tokenFromSnapshot(snapshot),
          ),
      materialViewPeakDisplacementPx: this._materialViewPeakDisplacementPx ?? 0,
      materialViewChangeThresholdPx: MATERIAL_VIEW_CHANGE_PX,
      canonicalAdoptionEligible,
      canonicalAdoptionDwellMs,
      structuralTokenCurrent: structuralCurrent,
      dynamicTokenCurrent: dynamicCurrent,
      targetWorkPending,
      stableForMs,
      stabilityDwellMs,
      replacementRatePerSecond: null,
      replacementBurst: null,
      vacancyFillRatePerSecond: null,
      vacancyBurst: null,
      reentryCooldownMs: transitionConfig.reentryCooldownMs,
      placementRetryMs: transitionConfig.placementRetryMs,
      enterDwellMs: transitionConfig.enterDwellMs,
      evidenceGraceMs: transitionConfig.evidenceGraceMs,
      maxStickMs: transitionConfig.maxStickMs,
      forceMaxStick: transitionConfig.forceMaxStick,
      forceCanonicalAdoption: transitionConfig.forceCanonicalAdoption,
      allowSoftMembershipActions: transitionConfig.allowSoftMembershipActions,
      throughputBasis: 'spatial-delta',
      maxReplacementBlockersPerAction: 8,
      maxReplacementSearchProposals: Math.max(1, Math.floor(this.config.maxVisible ?? 120)),
      maxVacancySearchProposals: Math.max(1, Math.floor(this.config.maxVisible ?? 120)),
    };
    return { transitionConfig, diagnostics: this._lastConvergence };
  }

  _rebuildTransitionPolicy(initial) {
    const policy = policyFor(this.config);
    const maxVisible = Math.max(1, Math.floor(this.config.maxVisible ?? 120));
    const maxEvidenceEntries = maxVisible * 2;
    const cooldownMs = Math.max(policy.activeReentryCooldownMs, policy.currentReentryCooldownMs);
    const admissionDwellMs = Math.min(policy.activeEnterDwellMs, policy.currentEnterDwellMs);
    const prior = initial ? null : this.transitionManager;
    const experimentalTimedService = this._experimentOverridesProvided
      && (
        this.experiments.eligibilityClock === 'continuous-service'
        || this.experiments.eligibilityClock === 'per-identity'
      );
    this.transitionManager = new LabelTransitionManager({
      ...policy,
      maxVisible,
      maxEntering: maxVisible,
      maxExiting: maxVisible,
      maxResidents: maxVisible * 2 + 8,
      maxTrackedObservations: maxVisible * 4 + 8,
      maxEvidenceEntries,
      // A camera/layout sweep can retire more than two visible populations
      // before their cooldowns expire. Reserve the bounded evidence pool for
      // each possible admission interval, plus the already-ready cohort.
      // This sizes history only; it does not limit membership throughput.
      maxRecentExitEntries: maxEvidenceEntries * (1 + Math.ceil(cooldownMs / admissionDwellMs)),
      initialReplacementTokens: 1,
      initialVacancyTokens: 1,
      rebaseTokensOnBacklog: true,
      continuousReplacementService: experimentalTimedService,
      // The action volume is the bounded set of independently elapsed spatial
      // decisions. There is no token bucket, per-frame quota, FIFO drain, or
      // replacement-per-second governor. A fired Scheduler deadline may
      // therefore commit every ready non-conflicting identity at once.
      spatiallyDrivenService: !experimentalTimedService,
      maxReplacementBlockersPerAction: 8,
      maxReplacementSearchProposals: maxVisible,
      maxVacancySearchProposals: maxVisible,
      placementRetryMs: 600,
    });
    this.placementTracker = new LabelPlacementTracker({
      entryClearancePx: 6,
      retainedClearancePx: 2,
      // Slot changes are intentionally discrete. Smooth anchor tracking still
      // follows camera/layout motion, while membership changes crossfade at
      // their own node anchors; no label is allowed to glide between slots or
      // appear to travel from one graph node to another after motion stops.
      animateOffsets: false,
      slotSwitchCooldownMs: 1500,
      maxResolvedLabels: maxVisible * 3 + 8,
      requireCurrentChallengerObservation: true,
    });
    prior?.reset?.();
    this._invalidateConvergence();
  }

  _updateTarget(snapshot, now) {
    if (this.config.mode === 'selected-only' && snapshot.selectedIds.length === 0) {
      if (this._targetDirty || this._target.count !== 0) {
        this._applyTarget(emptyTarget(snapshot, nextVersion(this._targetSerial)), now);
      }
      this._coalescedReductionPending = false;
      return;
    }
    if (!this._targetDirty) return;
    const interval = 1000 / Math.max(1, policyFor(this.config).targetHz);
    if (now - this._lastTargetAt < interval) return;
    // Prefer the renderer-owned WebGPU buffers whenever they are ready. A
    // CPU-visible network is common even under WebGPU, so probing the guarded
    // CPU snapshot first would otherwise make the GPU reducer unreachable and
    // rescan the full active scene on the main thread every target tick.
    if (this._startAsyncReduction(snapshot, { gpuOnly: true })) {
      this._lastTargetAt = now;
      this._targetDirty = false;
      return;
    }
    // Selected-only input is already bounded by the host. Automatic mode uses
    // the exact CPU path only while the active scene is small enough for a
    // predictable synchronous tick; larger scenes go directly to the capped
    // sparse request below.
    const allowSynchronousCpuReduction = this.config.mode === 'selected-only'
      || finite(snapshot.activeCount, 0) <= this._maxSynchronousCpuNodes();
    const reduction = allowSynchronousCpuReduction
      ? this.host.withCpuSceneSnapshot(
          this.config,
          (scene) => this._reduceScene(scene),
          {
            requestId: snapshot.requestId,
            capturedAt: snapshot.capturedAt,
            frameId: snapshot.frameId,
            configVersion: snapshot.configVersion,
            selectionModeVersion: snapshot.selectionModeVersion,
            fontMetricsVersion: snapshot.fontMetricsVersion,
          },
        )
      : null;
    const target = reduction ? this._finalizeReduction(reduction, reduction) : null;
    if (target) {
      this._lastReducerBackend = 'cpu-full';
      this._coalescedReductionPending = false;
      this._applyTarget(target, now);
      return;
    }
    const cachedTarget = this._buildTargetFromSparseCache(snapshot);
    if (cachedTarget) {
      this._lastReducerBackend = 'cpu-sparse';
      this._coalescedReductionPending = false;
      this._pipelineDiagnostics.sparseCacheReprojections += 1;
      this._applyTarget(cachedTarget, now);
      return;
    }
    // The WebGPU route was already probed above. If the exact guarded CPU scene
    // is size-skipped or unavailable, use one bounded sparse request without
    // probing the GPU reducer a second time.
    this._startAsyncReduction(snapshot, { skipGpu: true });
    this._lastTargetAt = now;
    this._targetDirty = false;
  }

  _buildTarget(scene, options = {}) {
    const reduction = this._reduceScene(scene, options);
    return this._finalizeReduction(reduction, scene, options);
  }

  _reprojectSparseScene(scene, snapshot, options = {}) {
    if (!scene?.positions || !scene?.ids || !sparseSceneCanReproject(scene)) return null;
    const token = tokenFromSnapshot(scene);
    const positionLagged = token?.positionVersion !== snapshot.positionVersion;
    if (!exactTokenMatches(token, snapshot) || (positionLagged && options.allowPositionLag !== true)) {
      return null;
    }
    return this._buildTarget({
      ...scene,
      ...snapshot,
      // A position-lagged reprojection adopts only the newest camera and
      // viewport. Preserve the source request/position token so it can never
      // masquerade as exact-current or supersede newer queued position work.
      ...(positionLagged ? {
        requestId: scene.requestId,
        capturedAt: scene.capturedAt,
        frameId: scene.frameId,
        positionVersion: scene.positionVersion,
      } : null),
      // These bounded arrays and addressing fields belong to the retained
      // sparse sample. Everything camera/frame-related comes from snapshot.
      ids: scene.ids,
      positions: scene.positions,
      positionAddressing: scene.positionAddressing,
      positionStride: scene.positionStride,
      sourcePositions: scene.sourcePositions,
      interpolationEnabled: scene.interpolationEnabled,
      interpolationFactor: scene.interpolationFactor,
      sizes: scene.sizes,
      outlines: scene.outlines,
      states: scene.states,
      denseVisuals: scene.denseVisuals,
      defaultNodeSize: scene.defaultNodeSize,
      defaultNodeOutlineWidth: scene.defaultNodeOutlineWidth,
      resolveStateScale: scene.resolveStateScale,
      renderedPositionMetadata: scene.renderedPositionMetadata,
    });
  }

  _buildTargetFromSparseCache(snapshot) {
    const scene = this._sparseSceneCache;
    if (!scene) return null;
    const token = tokenFromSnapshot(scene);
    if (
      !exactTokenMatches(token, snapshot)
      || token?.positionVersion !== snapshot.positionVersion
      || !sparseSceneCanReproject(scene)
    ) {
      this._sparseSceneCache = null;
      return null;
    }
    try {
      return this._reprojectSparseScene(scene, snapshot);
    } catch (error) {
      this._sparseSceneCache = null;
      this._asyncFailureReason = String(
        error?.message ?? error?.name ?? 'cached-camera-reprojection-failed',
      ).slice(0, 160);
      return null;
    }
  }

  _reduceScene(scene, options = {}) {
    const startedAt = this.stageTimings.start();
    const config = options.config ?? this.config;
    const sceneCandidates = sceneCandidateColumns(scene, config);
    const maxVisible = Math.max(0, Math.floor(config.maxVisible ?? 120));
    const maxReducedCandidates = Math.min(8192, Math.max(256, maxVisible * 24));
    const token = tokenFromSnapshot(scene);
    try {
      return this.reducer.reduce({
        sceneCandidates,
        viewport: scene.viewport,
        identityEpoch: scene.identityEpoch,
        snapshotToken: token,
        config: {
          tileSizePx: 48,
          perTileLimit: 3,
          globalReservoirSize: Math.min(maxReducedCandidates, Math.max(64, maxVisible * 4)),
          maxReducedCandidates,
          minScreenRadiusPx: Math.max(0, finite(config.minScreenRadiusPx, 0)),
          viewportMarginPx: 64,
        },
      });
    } finally {
      this.stageTimings.finish('reduction', startedAt);
    }
  }

  _finalizeReduction(reduction, scene, options = {}) {
    const startedAt = this.stageTimings.start();
    const config = options.config ?? this.config;
    const maxVisible = Math.max(0, Math.floor(config.maxVisible ?? 120));
    const token = reduction?.snapshotToken ?? tokenFromSnapshot(scene);
    const columns = reduction.canonicalCandidates;
    const ids = columns.ids;
    const texts = this.host.resolveLabelTexts(ids, config);
    const raw = [];
    for (let i = 0; i < columns.count; i += 1) {
      raw.push({
        ...(columns.payloads[i] ?? {}),
        id: columns.ids[i],
        identityEpoch: columns.identityEpochs[i],
        anchorX: columns.anchorX[i],
        anchorY: columns.anchorY[i],
        semanticBand: columns.semanticBand[i],
      });
    }
    const metricsRenderer = options.metricsRenderer ?? this.renderer;
    const measured = metricsRenderer
      ? metricsRenderer.measureCandidates(raw, texts, config)
      : this.renderer.measureCandidates(raw, texts, config);
    const measuredById = new Map(measured.map((entry) => [entry.id, entry]));
    for (let i = 0; i < columns.count; i += 1) {
      const entry = measuredById.get(Number(columns.ids[i]));
      columns.widthPx[i] = entry?.widthPx ?? Number.NaN;
      columns.heightPx[i] = entry?.heightPx ?? Number.NaN;
      columns.payloads[i] = entry ?? columns.payloads[i];
      if (entry) columns.validityFlags[i] |= LABEL_VALIDITY_FLAGS.HAS_TEXT;
    }
    const targetVersion = options.targetVersion ?? nextVersion(this._targetSerial);
    const selected = this.selector.select(reduction, {
      maxVisible,
      viewport: scene.viewport,
      collisionClearancePx: 6,
      viewportPaddingPx: 0,
      offsetPx: normalizeLabelOffsetPx(config.offsetPx),
      targetVersion,
    });
    const entries = selected.entries.map((entry) => ({
      ...(entry.payload ?? {}),
      ...entry,
      text: entry.payload?.text ?? '',
      lines: entry.payload?.lines ?? [],
      fontSizePx: entry.payload?.fontSizePx,
      lineHeightPx: entry.payload?.lineHeightPx,
      labelStyleVersion: this._configVersion,
    }));
    const result = {
      ...selected,
      entries,
      count: entries.length,
      snapshotToken: token,
      reductionMetrics: reduction?.reductionMetrics
        ? { ...reduction.reductionMetrics }
        : null,
    };
    this.stageTimings.finish('canonical', startedAt);
    return result;
  }

  _applyTarget(target, now, placementMetadata = null) {
    this._clearWakeup();
    const membershipSignature = targetMembershipSignature(target);
    const dynamicSignature = dynamicTokenSignature(target?.snapshotToken);
    const targetViewToken = target?.snapshotToken ?? null;
    if (!this._materialViewAnchorToken && targetViewToken) {
      this._materialViewAnchorToken = { ...targetViewToken };
    }
    const ungesturedLayoutCamera = targetViewToken?.layoutActive === true
      && targetViewToken?.manualCameraActive !== true
      && this._materialCameraGesturePending !== true;
    if (ungesturedLayoutCamera) {
      // Auto-fit may continuously adjust the camera while a layout runs. That
      // motion is geometry service, not a user camera endpoint, so advance its
      // anchor instead of accumulating it into a later release transaction.
      this._materialViewAnchorToken = { ...targetViewToken };
      this._materialViewAdoptionTargetVersion = null;
      this._materialViewDisplacementPx = 0;
      this._materialViewPeakDisplacementPx = 0;
    }
    const materialViewDisplacementPx = viewDisplacementPx(
      this._materialViewAnchorToken,
      targetViewToken,
    );
    if (this._materialCameraGesturePending) {
      this._materialViewPeakDisplacementPx = Math.max(
        this._materialViewPeakDisplacementPx ?? 0,
        materialViewDisplacementPx,
      );
    }
    if (ungesturedLayoutCamera) {
      // The anchor was advanced above; layout geometry continues through
      // ordinary per-identity spatial hysteresis.
    } else if (
      this._materialCameraGesturePending
      && this._materialViewPeakDisplacementPx >= MATERIAL_VIEW_CHANGE_PX
    ) {
      // Keep the newest target after any material excursion, including a
      // return to the starting pose. Active interaction retains spatial
      // hysteresis; once the camera is quiet, this newest generation may
      // adopt its complete independently placeable delta in one transaction.
      // The anchor advances only after that transaction, so a long gesture is
      // not split into repeated full-field swaps.
      this._materialViewAdoptionTargetVersion = target.targetVersion;
      this._materialViewDisplacementPx = materialViewDisplacementPx;
      this._minorViewContinuityHold = false;
    } else {
      // Gestures entirely inside the dead band retain local hysteresis.
      this._materialViewAdoptionTargetVersion = null;
      this._materialViewDisplacementPx = materialViewDisplacementPx;
    }
    if (
      membershipSignature !== this._appliedMembershipSignature
      || dynamicSignature !== this._appliedDynamicSignature
    ) {
      this._invalidateConvergence(now);
    }
    this._appliedMembershipSignature = membershipSignature;
    this._appliedDynamicSignature = dynamicSignature;
    this._targetSerial = Number.isFinite(target.targetVersion) ? target.targetVersion : nextVersion(this._targetSerial);
    this._target = target;
    this._targetPlacementCompletedAt = Number.isFinite(placementMetadata?.completedAt)
      ? Number(placementMetadata.completedAt)
      : now;
    this._targetPlacementLagEligible = placementMetadata?.lagEligible === true;
    this._lastTargetAt = now;
    this._lastAppliedRequestId = Math.max(this._lastAppliedRequestId, finite(target.snapshotToken?.requestId, 0));
    this._targetDirty = false;
    this._explicitTargetDirty = false;
    for (const entry of target.entries) this._entryByKey.set(labelHandleKey(entry.handle), entry);
    if (this._lastReducerBackend === 'webgpu' || this._lastReducerBackend === 'cpu-sparse') {
      this.observer.prefetch({
        handles: target.entries.map((entry) => entry.handle),
        candidates: target.entries,
        sampledAt: this._targetPlacementCompletedAt,
        snapshot: target.snapshotToken,
        now,
      });
    }
  }

  _advanceSettledMinorViewAnchor(commit, transitionConfig) {
    if (
      transitionConfig?.forceCanonicalAdoption === true
      || commit?.superseded === true
      || this._materialCameraGesturePending !== true
      || this._lastConvergence?.endpointQuiet !== true
      || this._materialViewPeakDisplacementPx >= MATERIAL_VIEW_CHANGE_PX
      || !(this._lastConvergence?.materialViewDisplacementPx < MATERIAL_VIEW_CHANGE_PX)
      || !this._target?.snapshotToken
    ) return;
    // A quiet fine adjustment has completed its ordinary per-identity work.
    // Rebase here so several separately settled small gestures do not retain a
    // hidden old scale anchor and eventually trigger a cliff-like full-field
    // adoption. This is endpoint state plus Scheduler time, never event/tick
    // counting.
    this._materialViewAnchorToken = { ...this._target.snapshotToken };
    this._materialViewAdoptionTargetVersion = null;
    this._materialViewDisplacementPx = 0;
    this._materialViewPeakDisplacementPx = 0;
    this._materialCameraGesturePending = false;
    this._minorViewContinuityHold = true;
  }

  _startAsyncReduction(snapshot, options = {}) {
    if (this._inFlight) {
      this._pendingSnapshot = snapshot;
      return true;
    }
    const generation = this._asyncGeneration;
    const requestSnapshot = {
      ...snapshot,
      viewProjection: snapshot.viewProjection && new Float32Array(snapshot.viewProjection),
    };
    let work = options.skipGpu === true
      ? null
      : this._createWebGpuReductionWork(requestSnapshot);
    let reprojectionScene = null;
    if (!work && options.gpuOnly === true) return false;
    this._coalescedReductionPending = false;
    if (!work) {
      this._lastReducerBackend = 'cpu-sparse';
      work = this.host.requestTransientCpuScene(this.config, {
        ...requestSnapshot,
        maxNodes: this._maxTransientCpuNodes(),
      }).then((scene) => {
        if (!scene) return null;
        // Keep only the already-bounded sparse scene until its target is
        // consumed. If the camera advances while the readback is in flight,
        // these same current world positions can be projected again without
        // issuing another GPU readback or retaining a second buffer copy.
        reprojectionScene = scene;
        return this._buildTarget(scene);
      });
    }
    this._inFlight = Promise.resolve(work).then((target) => {
      if (this._destroyed || generation !== this._asyncGeneration) return;
      if (!target) {
        this._asyncFailureReason = 'scene-unavailable';
        this._targetDirty = true;
        this.host.requestRender();
        return;
      }
      this._asyncFailureReason = '';
      this._readyTarget = {
        target,
        completedAt: this.scheduler?.now?.() ?? requestSnapshot.capturedAt,
        reprojectionScene,
      };
      this.host.requestRender();
    }).catch((error) => {
      this._asyncFailureReason = String(error?.message ?? error?.name ?? 'reduction-failed').slice(0, 160);
      this._targetDirty = true;
      this.host?.requestRender?.();
    }).finally(() => {
      this._inFlight = null;
      if (this._pendingSnapshot) {
        this._coalescedReductionPending = true;
        this._targetDirty = true;
        this._pendingSnapshot = null;
        this.host.requestRender();
      }
    });
    return true;
  }

  _createWebGpuReductionWork(snapshot) {
    if (this._gpuReducerFailed || this.config.mode === 'selected-only') return null;
    const resources = this.host.getLabelRenderResources(snapshot.frameId);
    const device = resources?.backend === 'webgpu' ? this.host.getLabelComputeDevice?.() : null;
    if (!device || !resources?.activeIds?.resource || !resources?.positions?.targetResource) return null;
    if (!this._gpuReducer || this._gpuReducerDevice !== device) {
      this._destroyGpuReducer();
      this._gpuReducer = new WebGpuLabelCandidateReducer(device);
      this._gpuReducerDevice = device;
    }
    const maxVisible = Math.max(0, Math.floor(this.config.maxVisible ?? 120));
    const maxReducedCandidates = Math.min(4096, Math.max(256, maxVisible * 24));
    this._lastReducerBackend = 'webgpu';
    return this._gpuReducer.reduce({
      renderResources: resources,
      snapshotToken: tokenFromSnapshot(snapshot),
      identityEpoch: snapshot.identityEpoch,
      config: {
        tileSizePx: 48,
        statePriority: true,
        globalReservoirSize: Math.min(maxReducedCandidates, Math.max(64, maxVisible * 4)),
        maxReducedCandidates,
        minScreenRadiusPx: Math.max(0, finite(this.config.minScreenRadiusPx, 0)),
      },
    }).then((reduction) => this._finalizeReduction(reduction, snapshot)).catch((error) => {
      this._gpuReducerFailed = true;
      this._destroyGpuReducer();
      throw error;
    });
  }

  _destroyGpuReducer() {
    this._gpuReducer?.destroy?.();
    this._gpuReducer = null;
    this._gpuReducerDevice = null;
  }

  _applyReadyTarget(snapshot, now) {
    const ready = this._readyTarget;
    if (!ready) return;
    this._readyTarget = null;
    this._completedAtForTick = ready.completedAt;
    let target = ready.target;
    let token = target?.snapshotToken;
    let positionMismatch = token?.positionVersion !== snapshot.positionVersion;
    let cameraMismatch = token?.cameraVersion !== snapshot.cameraVersion
      || token?.viewportVersion !== snapshot.viewportVersion
      || finite(token?.cameraTransitionVersion, 0)
        !== finite(snapshot.cameraTransitionVersion, 0)
      || token?.viewportWidth !== finite(snapshot.viewport?.width, Number.NaN)
      || token?.viewportHeight !== finite(snapshot.viewport?.height, Number.NaN);
    let dynamicMismatch = positionMismatch || cameraMismatch;
    let staleDropReason = null;
    if (!exactTokenMatches(token, snapshot)) staleDropReason = 'structural-version';
    else if (finite(token.requestId, 0) <= this._lastAppliedRequestId) staleDropReason = 'request-order';
    else if (now - finite(token.capturedAt, now) > MAX_ASYNC_TARGET_AGE_MS) staleDropReason = 'target-age';
    else if (dynamicMismatch && cameraMismatch
      && (!interactionIsQuiet(snapshot) || !positionMismatch)) {
      const scene = ready.reprojectionScene;
      if (scene?.positions && scene?.ids && sparseSceneCanReproject(scene)) {
        // The sparse ID sample is deterministic and independent of the old
        // viewport. Reuse its bounded position/visual arrays while replacing
        // all frame/camera data with the latest snapshot. This is O(4096) at
        // most and avoids a second asynchronous rendered-position readback.
        try {
          const reprojectedTarget = this._reprojectSparseScene(scene, snapshot, {
            allowPositionLag: positionMismatch,
          });
          if (reprojectedTarget) {
            target = reprojectedTarget;
            token = target?.snapshotToken;
            positionMismatch = token?.positionVersion !== snapshot.positionVersion;
            cameraMismatch = token?.cameraVersion !== snapshot.cameraVersion
              || token?.viewportVersion !== snapshot.viewportVersion
              || finite(token?.cameraTransitionVersion, 0)
                !== finite(snapshot.cameraTransitionVersion, 0);
            dynamicMismatch = positionMismatch || cameraMismatch;
            if (!dynamicMismatch) this._coalescedReductionPending = false;
            this._pipelineDiagnostics.sparseCameraReprojections += 1;
          }
        } catch (error) {
          // Reprojection is an optimization, not a correctness dependency.
          // Keep the newest snapshot dirty so the ordinary exact/sparse route
          // can recover without letting an exception escape the render hook.
          this._asyncFailureReason = String(
            error?.message ?? error?.name ?? 'camera-reprojection-failed',
          ).slice(0, 160);
          if (interactionIsQuiet(snapshot)) staleDropReason = 'dynamic-version';
        }
      }
    }
    if (!staleDropReason && dynamicMismatch && interactionIsQuiet(snapshot)) {
      staleDropReason = 'dynamic-version';
    }
    if (staleDropReason) {
      this._targetDirty = true;
      this._staleDropReason = staleDropReason;
      return;
    }
    const targetCameraCurrent = token?.cameraVersion === snapshot.cameraVersion
      && token?.viewportVersion === snapshot.viewportVersion
      && finite(token?.cameraTransitionVersion, 0)
        === finite(snapshot.cameraTransitionVersion, 0)
      && token?.viewportWidth === finite(snapshot.viewport?.width, Number.NaN)
      && token?.viewportHeight === finite(snapshot.viewport?.height, Number.NaN);
    const positionLagged = token?.positionVersion !== snapshot.positionVersion;
    this._applyTarget(target, now, {
      completedAt: ready.completedAt,
      lagEligible: positionLagged
        && !interactionIsQuiet(snapshot)
        && targetCameraCurrent
        && sparseSceneCanReproject(ready.reprojectionScene ?? {}),
    });
    if (ready.reprojectionScene && sparseSceneCanReproject(ready.reprojectionScene)) {
      // One bounded scene replaces the previous one; graph-scale positions are
      // never duplicated or retained. Version checks gate every future reuse.
      this._sparseSceneCache = ready.reprojectionScene;
    }
    // Applying bounded-lag progress must not erase a newer dynamic scene. The
    // current camera/position/viewport snapshot remains dirty and is coalesced
    // normally, independent of whether a pointer was just released.
    if (this._coalescedReductionPending || dynamicMismatch) this._targetDirty = true;
  }

  _prepareObservations(rawObservations, residentHandles, snapshot, now) {
    const rawById = new Map((rawObservations ?? []).map((entry) => [Number(entry.id), entry]));
    const states = this.transitionManager.displayedState;
    const canonicalProjectionCurrent = exactTokenMatches(this._target?.snapshotToken, snapshot)
      && dynamicTokenMatches(this._target?.snapshotToken, snapshot);
    const currentCanonicalKeys = canonicalProjectionCurrent
      ? new Set(this._target.entries.map((entry) => labelHandleKey(entry.handle)))
      : new Set();
    const boundedLagProjectionUsable = !interactionIsQuiet(snapshot)
      && this._targetPlacementLagEligible
      && exactTokenMatches(this._target?.snapshotToken, snapshot)
      && this._target?.snapshotToken?.cameraVersion === snapshot.cameraVersion
      && this._target?.snapshotToken?.viewportVersion === snapshot.viewportVersion
      && finite(this._target?.snapshotToken?.cameraTransitionVersion, 0)
        === finite(snapshot.cameraTransitionVersion, 0)
      && Number.isFinite(this._targetPlacementCompletedAt)
      && Number.isFinite(now)
      && now - this._targetPlacementCompletedAt <= MAX_ACTIVE_LAGGED_PLACEMENT_AGE_MS;
    const boundedCanonicalKeys = boundedLagProjectionUsable
      ? new Set(this._target.entries.map((entry) => labelHandleKey(entry.handle)))
      : new Set();
    const targetPositionVersion = Number(this._target?.snapshotToken?.positionVersion);
    const ids = residentHandles.map((handle) => handle.id);
    const active = this.host.getActiveMembership(ids, {
      selectedOnly: this.config.mode === 'selected-only',
    });
    const texts = this.host.resolveLabelTexts(ids, this.config);
    const stateByKey = new Map(states.map((state) => [labelHandleKey(state.handle), state]));
    const observations = [];
    const width = Math.max(1, finite(snapshot.viewport?.width, 1));
    const height = Math.max(1, finite(snapshot.viewport?.height, 1));
    for (const handle of residentHandles) {
      const key = labelHandleKey(handle);
      const state = stateByKey.get(key);
      let entry = this._entryByKey.get(key);
      const raw = rawById.get(Number(handle.id));
      const currentSemanticBand = finite(raw?.semanticBand, finite(entry?.semanticBand, state?.semanticBand ?? 0));
      if (entry?.labelStyleVersion != null && (entry.labelStyleVersion !== this._configVersion
        || entry.semanticBand !== currentSemanticBand)) {
        const measured = this.renderer.measureCandidates([{ ...entry, semanticBand: currentSemanticBand }],
          new Map([[entry.id, texts.get(entry.id) ?? entry.text]]), this.config)[0];
        if (measured) {
          entry = { ...entry, ...measured, labelStyleVersion: this._configVersion };
          this._entryByKey.set(key, entry);
        }
      }
      const rawProjectionFinite = Boolean(
        raw && Number.isFinite(raw.anchorX) && Number.isFinite(raw.anchorY)
      );
      const rawProjectionCurrent = rawProjectionFinite && (
        raw.positionVersion == null || raw.positionVersion === snapshot.positionVersion
      );
      const rawProjectionBoundedLag = rawProjectionFinite
        && !rawProjectionCurrent
        && !interactionIsQuiet(snapshot)
        && Number.isFinite(raw?.sampledAt)
        && Number.isFinite(now)
        && now - raw.sampledAt <= MAX_ACTIVE_LAGGED_TRACKING_AGE_MS;
      const canonicalEntryCurrent = currentCanonicalKeys.has(key)
        && Number.isFinite(entry?.anchorX)
        && Number.isFinite(entry?.anchorY);
      const canonicalEntryBoundedLag = boundedCanonicalKeys.has(key)
        && active.has(Number(handle.id) >>> 0)
        && texts.has(Number(handle.id))
        && Number.isFinite(entry?.anchorX)
        && Number.isFinite(entry?.anchorY)
        && Number.isFinite(entry?.widthPx)
        && Number.isFinite(entry?.heightPx);
      const rawPositionVersion = Number(raw?.positionVersion);
      const boundedCanonicalNewer = canonicalEntryBoundedLag && (
        !rawProjectionBoundedLag
        || !Number.isFinite(rawPositionVersion)
        || !Number.isFinite(targetPositionVersion)
        || targetPositionVersion >= rawPositionVersion
      );
      const boundedRawNewer = rawProjectionBoundedLag && !boundedCanonicalNewer;
      const currentProjection = rawProjectionCurrent || canonicalEntryCurrent;
      // An exact-current canonical target already contains screen-space
      // geometry from the reducer. Use it for target-only challengers instead
      // of waiting on a second sparse observation read; stale raw world
      // samples remain useful for visual tracking but never override it.
      const anchorX = rawProjectionCurrent
        ? raw.anchorX
        : (canonicalEntryCurrent || boundedCanonicalNewer
          ? entry.anchorX
          : (raw?.anchorX ?? entry?.anchorX));
      const anchorY = rawProjectionCurrent
        ? raw.anchorY
        : (canonicalEntryCurrent || boundedCanonicalNewer
          ? entry.anchorY
          : (raw?.anchorY ?? entry?.anchorY));
      const widthPx = finite(entry?.widthPx, state?.rectangle?.width ?? 0);
      const heightPx = finite(entry?.heightPx, state?.rectangle?.height ?? 0);
      const offset = state?.offset ?? entry?.offset ?? { x: entry?.offsetX ?? 0, y: entry?.offsetY ?? 0 };
      // Keep ordinary short-lag retention stable. With a longer tracking delay,
      // preserving the old zoomed-in score indefinitely can freeze the field.
      // The display projection may refresh soft retention after the existing
      // freshness window expires, but never gains placement/hard-exit authority.
      const retentionProjectionUsable = rawProjectionCurrent || (
        state != null && rawProjectionFinite && snapshot?.interaction?.layoutActive === true
        && !rawProjectionBoundedLag
      );
      const rawAreaBands = retentionProjectionUsable && Number.isFinite(raw?.projectedAreaPx2)
        ? quantizeLabelFeatures({ projectedAreaPx2: raw.projectedAreaPx2 })
        : null;
      const semanticBand = finite(raw?.semanticBand, finite(entry?.semanticBand, state?.semanticBand ?? 0));
      const areaBand = rawAreaBands?.areaBand
        ?? finite(entry?.areaBand, state?.areaBand ?? 0);
      const visibilityBand = retentionProjectionUsable
        ? (raw.anchorInViewport === false ? 0 : 255)
        : finite(entry?.visibilityBand, state?.visibilityBand ?? 0);
      const densityBand = finite(entry?.densityBand, state?.densityBand ?? 0);
      const observedUtilityBand = retentionProjectionUsable
        ? computeLabelPackedPriority({ semanticBand, areaBand, visibilityBand, densityBand })
        : (canonicalEntryCurrent ? entry?.utilityBand : undefined);
      const rect = Number.isFinite(anchorX) && Number.isFinite(anchorY)
        ? { x: anchorX + finite(offset.x, 0), y: anchorY + finite(offset.y, 0), width: widthPx, height: heightPx }
        : state?.rectangle ?? entry?.rect ?? null;
      // Mirror the resident's actual SVG projection for visual repair only.
      // This never changes currentProjection or placementProjectionUsable.
      const renderProjectionUsable = state != null && rawProjectionFinite
        && (rawProjectionCurrent || snapshot?.interaction?.layoutActive === true)
        && !unsafeLabelProjection(raw);
      const renderX = raw?.anchorX + finite(offset.x, 0);
      const renderY = raw?.anchorY + finite(offset.y, 0);
      observations.push({
        ...raw,
        handle,
        id: handle.id,
        identityEpoch: handle.identityEpoch,
        renderProjectionUsable,
        // A clipped label has no usable rectangle, but it still occupies a
        // membership slot. Persistent clipping is soft replacement evidence
        // just like persistent offscreen display. Unknown/missing geometry
        // is not evidence, and lagged samples never authorize hard removal.
        renderClipped: state != null
          && (rawProjectionCurrent || snapshot?.interaction?.layoutActive === true)
          && ((Number.isFinite(raw?.w) && raw.w <= 1e-6)
            || (Number.isFinite(raw?.ndcZ) && (raw.ndcZ < -1 || raw.ndcZ > 1))),
        renderOutsideViewport: renderProjectionUsable && (
          renderX + widthPx < -64 || renderX > width + 64
          || renderY + heightPx < -64 || renderY > height + 64
        ),
        utilityBand: Number.isFinite(observedUtilityBand) ? observedUtilityBand : undefined,
        semanticBand,
        areaBand,
        visibilityBand,
        densityBand,
        currentProjection,
        // The latest sampled world position is always reprojected by the
        // observer through THIS camera. Its age limits placement evidence,
        // never display tracking: crossing that age cutoff used to teleport
        // residents back to an old placement rectangle.
        renderAnchorX: state ? raw?.anchorX : undefined,
        renderAnchorY: state ? raw?.anchorY : undefined,
        renderProjectionInvalid: Boolean(raw) && (
          !Number.isFinite(raw.anchorX) || !Number.isFinite(raw.anchorY)
        ),
        placementProjectionUsable: currentProjection || boundedCanonicalNewer || boundedRawNewer,
        projectionFreshness: currentProjection
          ? 'current'
          : (boundedCanonicalNewer || boundedRawNewer ? 'bounded-lag' : 'stale'),
        anchorX,
        anchorY,
        widthPx,
        heightPx,
        gapPx: entry?.gapPx ?? normalizeLabelOffsetPx(this.config.offsetPx),
        slot: state?.slot ?? entry?.slot ?? null,
        rect,
        filteredOut: !active.has(Number(handle.id) >>> 0),
        hasLabel: texts.has(Number(handle.id)),
        projectionFinite: Number.isFinite(anchorX) && Number.isFinite(anchorY),
        // Projection-derived invalidity is trustworthy only when the sampled
        // world position matches the current rendered-position generation.
        // A stale resident sample during layout motion is unknown, not proof
        // that the current node is behind the camera or outside the viewport.
        behindCamera: rawProjectionCurrent && raw?.w != null
          ? raw.w <= 1e-6
          : false,
        // Keep a small spatial buffer around the entire label, not an extra
        // viewport of invisible residents. Otherwise equal-size 2D labels
        // retain every slot after a pan and newly visible nodes cannot enter.
        // Leaving this buffer is hard disappearance; new admissions still
        // require their ordinary Scheduler-time dwell and re-entry cooldown.
        wellOutsideViewport: rawProjectionCurrent && rect != null
          ? rect.x + rect.width < -64 || rect.x > width + 64
            || rect.y + rect.height < -64 || rect.y > height + 64
          : false,
      });
    }
    return observations;
  }

  _renderDisplayed(
    displayedState,
    observations,
    hoverReservation = null,
    viewport = null,
    now = this.scheduler?.now?.() ?? 0,
  ) {
    const observationByKey = new Map(observations.map((entry) => [labelHandleKey(entry.handle), entry]));
    const residentKeys = new Set(displayedState.map((state) => labelHandleKey(state.handle)));
    for (const key of this._renderVisibilityByKey.keys()) {
      if (!residentKeys.has(key)) this._renderVisibilityByKey.delete(key);
    }
    for (const key of this._renderedBaseKeys) {
      if (!residentKeys.has(key)) this._renderedBaseKeys.delete(key);
    }
    for (const key of this._lastRenderedAnchorByKey.keys()) {
      if (!residentKeys.has(key)) this._lastRenderedAnchorByKey.delete(key);
    }
    const entries = [];
    const renderedKeys = new Set();
    let suppressedBaseCount = 0;
    let nextVisibilityDueAt = Number.POSITIVE_INFINITY;
    const suppress = (key) => {
      const prior = this._renderVisibilityByKey.get(key);
      this._renderVisibilityByKey.set(key, {
        validSince: null,
        dueAt: Number.POSITIVE_INFINITY,
        authorized: false,
        hiddenAt: Number.isFinite(prior?.hiddenAt) ? prior.hiddenAt : now,
      });
    };
    for (const state of displayedState) {
      const key = labelHandleKey(state.handle);
      const canonical = this._entryByKey.get(key);
      if (!canonical?.text) {
        suppress(key);
        continue;
      }
      const observation = observationByKey.get(key);
      const offset = state.offset ?? canonical.offset ?? { x: canonical.offsetX ?? 0, y: canonical.offsetY ?? 0 };
      const observationUsable = observation?.currentProjection === true
        || observation?.placementProjectionUsable === true;
      let anchorX = observation?.renderAnchorX
        ?? (observationUsable ? observation?.anchorX : undefined);
      let anchorY = observation?.renderAnchorY
        ?? (observationUsable ? observation?.anchorY : undefined);
      const lastAnchor = this._lastRenderedAnchorByKey.get(key);
      // If rendered-position data is temporarily unavailable, hold the exact
      // last rendered anchor instead of jumping back to an old canonical
      // node anchor. This is a visual-only fallback and never feeds placement.
      if (!Number.isFinite(anchorX) || !Number.isFinite(anchorY)) {
        anchorX = lastAnchor?.x ?? (Number.isFinite(state.rectangle?.x)
          ? state.rectangle.x - finite(offset.x, 0)
          : canonical.anchorX);
        anchorY = lastAnchor?.y ?? (Number.isFinite(state.rectangle?.y)
          ? state.rectangle.y - finite(offset.y, 0)
          : canonical.anchorY);
      }
      const rawViewportWidth = Number(viewport?.width);
      const rawViewportHeight = Number(viewport?.height);
      const viewportWidth = Number.isFinite(rawViewportWidth) && rawViewportWidth > 0
        ? rawViewportWidth
        : Number.POSITIVE_INFINITY;
      const viewportHeight = Number.isFinite(rawViewportHeight) && rawViewportHeight > 0
        ? rawViewportHeight
        : Number.POSITIVE_INFINITY;
      // A lagging layout read can refer to a node position from several
      // generations ago. Never reconcile that stale remote coordinate into
      // SVG: it can expand the layer thousands of pixels and make a label look
      // detached from every node. The resident keeps progressing in the
      // transition manager and reappears only after a safe projection has
      // remained available through its Scheduler-authorized re-entry dwell.
      if (
        unsafeLabelProjection(observation)
        || !Number.isFinite(anchorX)
        || !Number.isFinite(anchorY)
        || anchorX < -viewportWidth
        || anchorX > viewportWidth * 2
        || anchorY < -viewportHeight
        || anchorY > viewportHeight * 2
      ) {
        suppress(key);
        continue;
      }
      const widthPx = finite(canonical.widthPx, state.rectangle?.width ?? 0);
      const heightPx = finite(canonical.heightPx, state.rectangle?.height ?? 0);
      const rectangle = {
        x: anchorX + finite(offset.x, 0),
        y: anchorY + finite(offset.y, 0),
        width: widthPx,
        height: heightPx,
      };
      const stateId = Number(state.id ?? state.handle?.id);
      if (hoverReservation && (
        stateId === hoverReservation.id
        || labelRectanglesConflict(
          rectangle,
          hoverReservation.rect,
          hoverReservation.clearancePx,
        )
      )) {
        suppressedBaseCount += 1;
        suppress(key);
        continue;
      }
      const renderVisibility = this._renderVisibilityByKey.get(key);
      if (renderVisibility && renderVisibility.authorized !== true) {
        if (!Number.isFinite(renderVisibility.validSince)) {
          renderVisibility.validSince = now;
          renderVisibility.dueAt = now + RENDER_VISIBILITY_REENTRY_DWELL_MS;
        }
        nextVisibilityDueAt = Math.min(nextVisibilityDueAt, renderVisibility.dueAt);
        continue;
      }
      let visibilityOpacity = 1;
      if (renderVisibility?.authorized === true) {
        const duration = this.transitionManager.config.fadeDurationMs;
        visibilityOpacity = Math.min(1, Math.max(0,
          (now - renderVisibility.authorizedAt) / duration));
        if (visibilityOpacity >= 1) this._renderVisibilityByKey.delete(key);
        else this.host.requestRender();
      }
      this._lastRenderedAnchorByKey.set(key, { x: anchorX, y: anchorY });
      entries.push({
        ...canonical,
        ...state,
        opacity: finite(state.opacity, 1) * visibilityOpacity,
        anchorX,
        anchorY,
        offset,
        x: anchorX + finite(offset.x, 0) + widthPx * 0.5,
        y: anchorY + finite(offset.y, 0) + heightPx * 0.5,
        widthPx,
        heightPx,
      });
      renderedKeys.add(key);
    }
    this._renderedBaseKeys = renderedKeys;
    if (Number.isFinite(nextVisibilityDueAt)) {
      this._scheduleRenderVisibilityWakeup(nextVisibilityDueAt, now);
    } else {
      this._clearRenderVisibilityWakeup();
    }
    const startedAt = this.stageTimings.start();
    this.renderer.render(entries, this.config);
    this.stageTimings.finish('reconcileDom', startedAt);
    return suppressedBaseCount;
  }

  _prepareHover(hoverTarget, rawObservations, snapshot) {
    if (!hoverTarget || !this._hoverPolicy.enabled) return null;
    const hoverId = Number(hoverTarget.id) >>> 0;
    const observation = (rawObservations ?? []).find((entry) => Number(entry.id) === hoverId);
    const projected = finitePoint(observation?.anchorX, observation?.anchorY);
    const eventPoint = finitePoint(hoverTarget.anchorX, hoverTarget.anchorY)
      ?? this.host.getPointerScreenPoint?.()
      ?? null;
    // The observer projects the newest available world sample with this
    // frame's camera, including asynchronous layout samples. A pointer hit
    // bootstraps a cold hover only; it must never pin a known node center or
    // veto that center just because the node is large on screen.
    if (unsafeLabelProjection(observation)) {
      return { requestedId: hoverId, entry: null, reservation: null,
        anchorSource: 'clipped-projection', reason: 'outside-camera-clip' };
    }
    let anchor = projected ?? eventPoint;
    let anchorSource = projected ? 'projection' : 'pointer';
    if (!anchor) {
      const canonical = this._entryByKey.get(labelHandleKey({
        identityEpoch: snapshot.identityEpoch,
        id: hoverId,
      }));
      anchor = finitePoint(canonical?.anchorX, canonical?.anchorY);
      anchorSource = anchor ? 'canonical-fallback' : 'missing-anchor';
    }
    if (!anchor) {
      return {
        requestedId: hoverId,
        entry: null,
        reservation: null,
        anchorSource,
        reason: 'missing-anchor',
      };
    }
    const textConfig = {
      ...this.config,
      source: this._hoverPolicy.source,
      sourceVersion: this._hoverPolicy.sourceVersion,
    };
    const resolvedText = this.host.resolveLabelTexts(Uint32Array.of(hoverId), textConfig).get(hoverId);
    const text = resolvedText == null || String(resolvedText).trim() === ''
      ? String(hoverId)
      : String(resolvedText);
    const measured = this.hoverOverlay.measure({
      id: hoverId,
      labelStyleKind: 'hover',
      identityEpoch: snapshot.identityEpoch,
      anchorX: anchor.x,
      anchorY: anchor.y,
    }, text, this.config);
    if (!measured) {
      return {
        requestedId: hoverId,
        entry: null,
        reservation: null,
        anchorSource,
        reason: 'measurement-failed',
      };
    }
    const placement = resolveHoverRectangle(
      anchor,
      measured.widthPx,
      measured.heightPx,
      snapshot.viewport,
      this.config.offsetPx,
    );
    const entry = {
      ...measured,
      anchorX: anchor.x,
      anchorY: anchor.y,
      slot: placement.slot,
      x: placement.rect.x + placement.rect.width * 0.5,
      y: placement.rect.y + placement.rect.height * 0.5,
      opacity: 1,
    };
    return {
      requestedId: hoverId,
      entry,
      reservation: {
        id: hoverId,
        rect: placement.rect,
        clearancePx: HOVER_COLLISION_CLEARANCE_PX,
      },
      anchorSource,
      reason: null,
      clamped: placement.clamped,
    };
  }

  _renderHover(preparedHover, suppressedBaseCount = 0) {
    if (!preparedHover?.entry || !this._hoverPolicy.enabled) {
      const clearStartedAt = this.stageTimings.start();
      this.hoverOverlay.clear();
      this.stageTimings.finish('hoverDom', clearStartedAt);
      this._lastHoverRender = {
        requestedId: preparedHover?.requestedId ?? this._hoverTarget?.id ?? -1,
        renderedId: -1,
        rendered: false,
        anchorSource: preparedHover?.anchorSource ?? 'none',
        reason: preparedHover?.reason ?? (this._hoverPolicy.enabled ? 'no-hover' : 'disabled'),
        suppressedBaseCount: 0,
        reservation: null,
      };
      return 0;
    }
    const renderStartedAt = this.stageTimings.start();
    const rendered = this.hoverOverlay.render(preparedHover.entry, this.config);
    this.stageTimings.finish('hoverDom', renderStartedAt);
    this._lastHoverRender = {
      requestedId: preparedHover.requestedId,
      renderedId: preparedHover.requestedId,
      rendered: rendered > 0,
      anchorSource: preparedHover.anchorSource,
      reason: rendered > 0 ? null : 'renderer-rejected',
      suppressedBaseCount,
      reservation: preparedHover.reservation
        ? {
            ...preparedHover.reservation,
            rect: { ...preparedHover.reservation.rect },
          }
        : null,
      clamped: preparedHover.clamped === true,
    };
    return rendered;
  }

  _canonicalRenderEntry(entry) {
    return {
      ...entry,
      state: 'visible',
      opacity: 1,
      x: entry.rect.x + entry.rect.width * 0.5,
      y: entry.rect.y + entry.rect.height * 0.5,
    };
  }

  _placementTargetWithResidentEntries() {
    const entries = [...(this._target?.entries ?? [])];
    const seen = new Set(entries.map((entry) => labelHandleKey(entry.handle)));
    for (const state of this.transitionManager.displayedState) {
      if (state.state === 'exiting' || seen.has(labelHandleKey(state.handle))) continue;
      const cached = this._entryByKey.get(labelHandleKey(state.handle));
      if (!cached) continue;
      entries.push(cached);
      seen.add(labelHandleKey(state.handle));
    }
    return entries.length === (this._target?.entries?.length ?? 0)
      ? this._target
      : { ...this._target, entries };
  }

  _recordDiagnostics(snapshot, now, commit) {
    const staleDropReason = this._staleDropReason;
    const completedAt = this._completedAtForTick;
    const activityReasons = [];
    if (snapshot?.interaction?.cameraActive || snapshot?.interaction?.wheelActive) {
      activityReasons.push('camera-motion');
    }
    if (snapshot?.interaction?.layoutActive) activityReasons.push('layout-motion');
    if (snapshot?.interaction?.pointerActive) activityReasons.push('pointer-active');
    this._staleDropReason = null;
    this._completedAtForTick = null;
    this._lastTick = this.diagnostics.recordTick({
      now,
      target: this._target,
      displayedState: commit?.displayedState ?? this.transitionManager.displayedState,
      requestId: this._target?.snapshotToken?.requestId ?? snapshot.requestId,
      capturedAt: this._target?.snapshotToken?.capturedAt ?? snapshot.capturedAt,
      completedAt,
      appliedAt: now,
      inputVersions: tokenFromSnapshot(snapshot),
      candidateCount: this._target?.reductionMetrics?.candidateCount
        ?? this._target?.metrics?.inputCandidateCount
        ?? 0,
      maxReducedCandidates: this._target?.reductionMetrics?.maxReducedCandidates
        ?? Math.min(8192, Math.max(256, Math.floor(this.config.maxVisible ?? 120) * 24)),
      additions: commit?.additions ?? 0,
      removals: commit?.removals ?? 0,
      replacements: commit?.replacements ?? 0,
      targetDirectedReplacements: commit?.replacements ?? 0,
      retained: commit?.retained ?? 0,
      hardInvalid: commit?.hardInvalid ?? 0,
      inFlightReductionCount: this._inFlight ? 1 : 0,
      pendingReductionCount: this._pendingSnapshot || this._coalescedReductionPending ? 1 : 0,
      staleDropReason,
      reasons: activityReasons,
    });
    const diagnosticTotals = this.diagnostics.getTotals();
    const transitionDiagnostics = this.transitionManager.getDiagnostics();
    const trackingDiagnostics = this.observer.getDiagnostics();
    const quiescenceBlockers = [
      [this._targetDirty, 'target-dirty'],
      [this._inFlight, 'reduction-in-flight'],
      [this._pendingSnapshot, 'pending-snapshot'],
      [this._coalescedReductionPending, 'coalesced-reduction'],
      [this._readyTarget, 'ready-target'],
      [this._wakeHandle, 'target-wake'],
      [this._canonicalFrameHandle, 'canonical-frame'],
      [this._convergenceWakeHandle, 'convergence-wake'],
      [this._transitionWakeHandle, 'transition-wake'],
      [this._renderVisibilityWakeHandle, 'render-visibility-wake'],
      [trackingDiagnostics.inFlightReadCount, 'tracking-in-flight'],
      [trackingDiagnostics.pendingReadCount, 'tracking-pending'],
    ].filter(([value]) => Boolean(value)).map(([, reason]) => reason);
    this._pipelineDiagnostics.lastQuiescenceBlockers = quiescenceBlockers;
    this._pipelineDiagnostics.transitionQuiescentAtDiagnostic =
      this.transitionManager.isQuiescent();
    const asyncWorkPending = quiescenceBlockers.length > 0;
    this.renderer.setDiagnostics({
      targetCount: this._target?.count ?? 0,
      displayedCount: commit?.displayedState?.length ?? this.transitionManager.size,
      inFlightCount: this._inFlight ? 1 : 0,
      pendingCount: this._pendingSnapshot || this._coalescedReductionPending ? 1 : 0,
      quiescent: this._pipelineDiagnostics.transitionQuiescentAtDiagnostic && !asyncWorkPending,
      staleDropReason,
      requestId: this._target?.snapshotToken?.requestId ?? snapshot.requestId,
      failureReason: this._asyncFailureReason,
      reducerBackend: this._lastReducerBackend,
      scannedCount: this._target?.reductionMetrics?.scannedCount ?? 0,
      candidateCount: this._target?.reductionMetrics?.candidateCount
        ?? this._target?.metrics?.inputCandidateCount
        ?? 0,
      eligibleCount: this._target?.reductionMetrics?.eligibleCount ?? 0,
      rawWinnerCount: this._target?.reductionMetrics?.rawSlotWinnerCount ?? 0,
      targetCoverage: this._lastTick?.targetCoverage ?? 0,
      occupancy: this._lastTick?.occupancy ?? 0,
      totalChanges: diagnosticTotals.changes,
      totalReplacements: diagnosticTotals.replacements,
      placementProposed: this._lastPlacementMetrics?.proposedActions ?? 0,
      placementAccepted: this._lastPlacementMetrics?.acceptedActions ?? 0,
      placementRejected: this._lastPlacementMetrics?.rejectedActions ?? 0,
      replacementGroupSize: this._lastPlacementMetrics?.replacementGroupSize ?? 0,
      replacementSubsetsChecked: this._lastPlacementMetrics?.replacementSubsetsChecked ?? 0,
      minimumReplacementBlockers: this._lastPlacementMetrics?.minimumReplacementBlockers ?? 0,
      minimumUnreplaceableBlockers: this._lastPlacementMetrics?.minimumUnreplaceableBlockers ?? 0,
      replacementUnblockExitCount: this._lastPlacementMetrics?.replacementUnblockExitCount ?? 0,
      tickNow: now,
      enteringCount: transitionDiagnostics.enteringCount,
      exitingCount: transitionDiagnostics.exitingCount,
      targetOnlyCount: transitionDiagnostics.targetOnlyCount,
      displayOnlyCount: transitionDiagnostics.displayOnlyCount,
      placementMovingCount: transitionDiagnostics.placementMovingCount,
      layoutActive: snapshot?.interaction?.layoutActive === true,
      forceMaxStick: this._lastConvergence?.forceMaxStick === true,
      allowSoftMembershipActions:
        this._lastConvergence?.allowSoftMembershipActions === true,
      transitionWakeAt: this._transitionWakeAt,
      materialViewDisplacementPx:
        this._lastConvergence?.materialViewDisplacementPx ?? 0,
    });
  }

  _pruneEntryCache() {
    const keep = new Set(this._target.entries.map((entry) => labelHandleKey(entry.handle)));
    for (const handle of this.transitionManager.getResidentHandles()) keep.add(labelHandleKey(handle));
    for (const key of this._entryByKey.keys()) {
      if (!keep.has(key)) this._entryByKey.delete(key);
    }
  }

  _maxTransientCpuNodes() {
    return 4096;
  }

  _maxSynchronousCpuNodes() {
    return this.experiments.cpuPlanning === 'lower-exact-cutoff'
      ? CALIBRATED_SYNCHRONOUS_CPU_REDUCTION_NODES
      : MAX_SYNCHRONOUS_CPU_REDUCTION_NODES;
  }

  _beginCanonicalAnimation() {
    this._canonicalAnimation = {
      targetVersion: this._target?.targetVersion ?? null,
      targetDynamicSignature: dynamicTokenSignature(this._target?.snapshotToken),
    };
  }

  _canonicalAnimationMatches(snapshot) {
    const animation = this._canonicalAnimation;
    if (!animation || !snapshot) return false;
    const targetWorkPending = Boolean(
      this._targetDirty
      || this._inFlight
      || this._pendingSnapshot
      || this._coalescedReductionPending
      || this._readyTarget
    );
    return this._target?.targetVersion === animation.targetVersion
      && dynamicTokenSignature(this._target?.snapshotToken) === animation.targetDynamicSignature
      && exactTokenMatches(this._target?.snapshotToken, snapshot)
      && dynamicTokenMatches(this._target?.snapshotToken, snapshot)
      && interactionIsQuiet(snapshot)
      && !targetWorkPending
      && this.config.mode !== 'off';
  }

  _cacheCanonicalFrameContext({ snapshot, observations, preparedHover }) {
    const priorLastNow = this._canonicalFrameContext?.lastNow;
    const schedulerNow = this.scheduler?.now?.() ?? 0;
    this._canonicalFrameContext = {
      targetVersion: this._target?.targetVersion ?? null,
      targetDynamicSignature: dynamicTokenSignature(this._target?.snapshotToken),
      observations,
      preparedHover,
      lastNow: Math.max(
        Number.isFinite(priorLastNow) ? priorLastNow : 0,
        Number.isFinite(schedulerNow) ? schedulerNow : 0,
      ),
      frameId: snapshot?.frameId ?? 0,
    };
  }

  _scheduleCanonicalFrame({ snapshot, observations, preparedHover }) {
    if (
      this._destroyed
      || this.host.isManualRendering()
      || this.scheduler?.running !== true
      || typeof this.scheduler?.scheduleFrame !== 'function'
      || !this._canonicalAnimationMatches(snapshot)
    ) return false;
    this._cacheCanonicalFrameContext({ snapshot, observations, preparedHover });
    if (this._canonicalFrameHandle != null) return true;
    this._canonicalFrameHandle = this.scheduler.scheduleFrame((timestamp) => {
      this._canonicalFrameHandle = null;
      this._runCanonicalFrame(timestamp);
    });
    return this._canonicalFrameHandle != null;
  }

  _runCanonicalFrame(timestamp = null) {
    const context = this._canonicalFrameContext;
    if (!context || this._destroyed || !this.host.isRendererReady()) return;
    const schedulerNow = this.scheduler?.now?.() ?? context.lastNow;
    const frameNow = Number.isFinite(timestamp) ? Number(timestamp) : schedulerNow;
    const now = Math.max(context.lastNow, schedulerNow, frameNow);
    const snapshot = this.snapshotProvider.capture(this.config, {
      frameId: context.frameId,
      configVersion: this._configVersion,
      selectionModeVersion: this._selectionModeVersion,
      fontMetricsVersion: this._fontMetricsVersion,
    });
    const stillCurrent = Boolean(snapshot)
      && this._target?.targetVersion === context.targetVersion
      && dynamicTokenSignature(this._target?.snapshotToken) === context.targetDynamicSignature
      && this._canonicalAnimationMatches(snapshot);
    if (!stillCurrent) {
      this._endCanonicalAnimation();
      this.host?.requestRender?.();
      return;
    }

    try {
      const convergence = this._resolveConvergenceGovernor(snapshot, now);
      const forcedReplacementKeys = this._resolveConflictForcedReplacementKeys(
        context.observations,
        { now, interactionQuiet: true,
          allowQuietRepair: convergence?.diagnostics?.canonicalAdoptionEligible === true },
      );
      const conflictReflowKeys = new Set(this._lastConflictReflowKeys);
      const transitionConfig = convergence.transitionConfig;
      if (transitionConfig?.allowSoftMembershipActions === true) {
        this._softMembershipWakeAuthorizedAt = null;
      }
      this._lastConvergence = {
        ...this._lastConvergence,
        retainedConflictCount: this._lastRetainedConflictCount,
        conflictForcedCount: this._lastConflictForcedCount,
        conflictReflowCount: conflictReflowKeys.size,
      };
      const proposal = this.transitionManager.plan({
        target: this._target,
        observations: context.observations,
        now,
        config: transitionConfig,
        forcedReplacementKeys,
      });
      const resolution = this.placementTracker.resolve({
        proposal,
        displayedState: proposal.projectedDisplayedState,
        target: this._placementTargetWithResidentEntries(),
        observations: context.observations,
        now,
        // Cached Scheduler frames normally preserve every viable resident
        // slot. A proven material endpoint is the one exception: it aligns
        // the shared field to exact canonical geometry in the same cohort.
        config: {
          alignSharedToCanonical: transitionConfig?.forceCanonicalAdoption === true,
          ignoreExitingBlockers: transitionConfig?.forceCanonicalAdoption === true,
          forceCanonicalAdoption: transitionConfig?.forceCanonicalAdoption === true,
        },
      });
      this._lastPlacementMetrics = {
        ...(resolution.metrics ?? {}),
        canonicalAnimationFrame: true,
        rejectedReasons: (resolution.rejectedActions ?? [])
          .slice(0, 8)
          .map((action) => String(action.reason ?? 'rejected')),
      };
      const commit = this.transitionManager.commit(resolution, now);
      this._lastCommit = commit;
      if (
        transitionConfig?.forceCanonicalAdoption === true
        && this._lastConvergence?.endpointQuiet === true
        && commit?.superseded !== true
        && (
          (commit?.targetOnlyCount === 0 && commit?.displayOnlyCount === 0)
          || (
            commit?.quiescent === true
            && commit?.stableWithCanonicalMismatch === true
          )
        )
      ) {
        if (this._target?.snapshotToken) {
          this._materialViewAnchorToken = { ...this._target.snapshotToken };
        }
        this._materialViewAdoptionTargetVersion = null;
        this._materialViewDisplacementPx = 0;
        this._materialViewPeakDisplacementPx = 0;
        this._materialCameraGesturePending = false;
        this._minorViewContinuityHold = false;
      }
      this._advanceSettledMinorViewAnchor(commit, transitionConfig);
      if (commit.changes.length) {
        this.diagnostics.recordChanges(commit.changes, {
          now,
          targetVersion: this._target.targetVersion,
        });
      }
      const postCommitForcedReplacementKeys = this._resolveConflictForcedReplacementKeys(
        context.observations,
        { now, interactionQuiet: true,
          allowQuietRepair: convergence?.diagnostics?.canonicalAdoptionEligible === true },
      );
      const conflictNextUpdateAt = this._lastConflictNextUpdateAt;
      const postCommitConflictWorkPending = postCommitForcedReplacementKeys.size > 0
        || this._lastConflictReflowKeys.size > 0
        || Number.isFinite(conflictNextUpdateAt);
      this._lastConvergence = {
        ...this._lastConvergence,
        retainedConflictCount: this._lastRetainedConflictCount,
        conflictForcedCount: this._lastConflictForcedCount,
        conflictReflowCount: this._lastConflictReflowKeys.size,
      };
      const transitionWorkPending = commit.needsAnimationFrame
        || Number.isFinite(commit.nextUpdateAt)
        || postCommitConflictWorkPending;
      // `_recordDiagnostics` includes cached transition work in the
      // quiescence marker, so retire the loop before its final record.
      if (!transitionWorkPending) this._endCanonicalAnimation();
      this._pipelineDiagnostics.canonicalAnimationFrames += 1;
      this._pipelineDiagnostics.lastMode = 'canonical-animation';
      const suppressedBaseCount = this._renderDisplayed(
        commit.displayedState,
        context.observations,
        context.preparedHover?.reservation ?? null,
        snapshot.viewport,
        now,
      );
      this._renderHover(context.preparedHover, suppressedBaseCount);
      const nextScheduledUpdateAt = Math.min(
        convergence?.diagnostics?.membershipTimeBlocked === true
          ? Number.POSITIVE_INFINITY
          : Number.isFinite(commit.nextUpdateAt)
            ? commit.nextUpdateAt
            : Number.POSITIVE_INFINITY,
        Number.isFinite(conflictNextUpdateAt) ? conflictNextUpdateAt : Number.POSITIVE_INFINITY,
      );
      if (Number.isFinite(nextScheduledUpdateAt)) {
        this._scheduleTransitionWakeup(nextScheduledUpdateAt, now);
      } else {
        this._clearTransitionWakeup('canonical-complete', now);
      }
      this._recordDiagnostics(snapshot, now, commit);
      this._pruneEntryCache();
      context.lastNow = now;
      if (commit.needsAnimationFrame) {
        this._scheduleCanonicalFrame({
          snapshot,
          observations: context.observations,
          preparedHover: context.preparedHover,
        });
      } else if (postCommitConflictWorkPending && !Number.isFinite(nextScheduledUpdateAt)) {
        this._endCanonicalAnimation();
        this.host?.requestRender?.();
      }
    } catch (error) {
      this.transitionManager.abort();
      this._endCanonicalAnimation();
      console.warn('LabelSystem canonical animation frame failed', error);
      this.host?.requestRender?.();
    }
  }

  _clearCanonicalFrame() {
    if (this._canonicalFrameHandle != null) {
      this.scheduler?.cancelScheduledFrame?.(this._canonicalFrameHandle);
    }
    this._canonicalFrameHandle = null;
    this._canonicalFrameContext = null;
  }

  _endCanonicalAnimation() {
    this._clearCanonicalFrame();
    this._canonicalAnimation = null;
  }

  _scheduleConvergenceWakeup(dueAt, now) {
    if (
      this.host.isManualRendering()
      || this.scheduler?.running !== true
      || typeof this.scheduler?.scheduleTimeout !== 'function'
      || !Number.isFinite(dueAt)
    ) return false;
    if (this._convergenceWakeHandle != null && this._convergenceWakeAt <= dueAt) return true;
    this._clearConvergenceWakeup();
    this._convergenceWakeAt = dueAt;
    this._convergenceWakeHandle = this.scheduler.scheduleTimeout(() => {
      this._convergenceWakeHandle = null;
      this._convergenceWakeAt = Number.POSITIVE_INFINITY;
      // Camera/quiet adoption is itself an absolute Scheduler deadline. It may
      // authorize one soft evaluation; the transition planner still enforces
      // every candidate's own enter/exit/lifetime dueAt before any action.
      this._softMembershipWakeAuthorizedAt = this.scheduler?.now?.() ?? dueAt;
      this.host?.requestRender?.();
    }, Math.max(0, dueAt - now));
    return this._convergenceWakeHandle != null;
  }

  _scheduleTransitionWakeup(dueAt, now) {
    if (
      this.host.isManualRendering()
      || this.scheduler?.running !== true
      || typeof this.scheduler?.scheduleTimeout !== 'function'
      || !Number.isFinite(dueAt)
    ) return false;
    if (this._transitionWakeHandle != null && this._transitionWakeAt <= dueAt) return true;
    this._clearTransitionWakeup('superseded', now);
    const wake = {
      id: ++this._transitionWakeSerial,
      scheduledAt: now,
      dueAt,
    };
    this._transitionWakeRecord = wake;
    this._transitionWakeAt = dueAt;
    this.diagnostics.recordTransitionWake({ ...wake, type: 'scheduled', eventAt: now });
    const deliver = (schedulerNow) => {
      // Browser timers may round a fractional delay down and invoke this
      // callback a fraction of a millisecond before the absolute deadline.
      // Never manufacture a future Scheduler timestamp: doing so makes an
      // immediately following RAF/render appear to move backwards. If the
      // elapsed clock has not actually reached the deadline, retain the same
      // wake record and schedule only the remaining duration.
      const observedAt = Math.max(
        wake.scheduledAt,
        Number.isFinite(schedulerNow) ? Number(schedulerNow) : wake.scheduledAt,
        this.scheduler?.now?.() ?? wake.scheduledAt,
      );
      if (observedAt + 1e-6 < dueAt) {
        this._transitionWakeHandle = this.scheduler.scheduleTimeout(
          deliver,
          Math.max(0, dueAt - observedAt),
        );
        return;
      }
      const firedAt = observedAt;
      this._transitionWakeHandle = null;
      this._transitionWakeAt = Number.POSITIVE_INFINITY;
      this._softMembershipWakeAuthorizedAt = null;
      this._transitionWakeRecord = null;
      this.diagnostics.recordTransitionWake({
        ...wake,
        type: 'fired',
        firedAt,
        eventAt: firedAt,
        latenessMs: Math.max(0, firedAt - dueAt),
      });
      this._softMembershipWakeAuthorizedAt = firedAt;
      if (this._canonicalAnimation && this._canonicalFrameContext) {
        this._runCanonicalFrame(firedAt);
      } else {
        this.host?.requestRender?.();
      }
    };
    this._transitionWakeHandle = this.scheduler.scheduleTimeout(
      deliver,
      Math.max(0, dueAt - now),
    );
    return this._transitionWakeHandle != null;
  }

  _clearTransitionWakeup(reason = 'cleared', now = null) {
    if (this._transitionWakeHandle != null) {
      this.scheduler?.clearScheduledTimeout?.(this._transitionWakeHandle);
      const eventAt = Number.isFinite(now)
        ? Number(now)
        : this.scheduler?.now?.() ?? this._transitionWakeRecord?.scheduledAt;
      if (this._transitionWakeRecord && Number.isFinite(eventAt)) {
        this.diagnostics.recordTransitionWake({
          ...this._transitionWakeRecord,
          type: 'cancelled',
          reason,
          eventAt,
        });
      }
    }
    this._transitionWakeHandle = null;
    this._transitionWakeAt = Number.POSITIVE_INFINITY;
    this._transitionWakeRecord = null;
  }

  _clearConvergenceWakeup() {
    if (this._convergenceWakeHandle != null) {
      this.scheduler?.clearScheduledTimeout?.(this._convergenceWakeHandle);
    }
    this._convergenceWakeHandle = null;
    this._convergenceWakeAt = Number.POSITIVE_INFINITY;
  }

  _scheduleRenderVisibilityWakeup(dueAt, now) {
    if (
      this.host.isManualRendering()
      || this.scheduler?.running !== true
      || typeof this.scheduler?.scheduleTimeout !== 'function'
      || !Number.isFinite(dueAt)
    ) return false;
    if (
      this._renderVisibilityWakeHandle != null
      && this._renderVisibilityWakeAt <= dueAt
    ) return true;
    this._clearRenderVisibilityWakeup();
    this._renderVisibilityWakeAt = dueAt;
    const deliver = (schedulerNow) => {
      const observedAt = Math.max(
        Number.isFinite(schedulerNow) ? Number(schedulerNow) : now,
        this.scheduler?.now?.() ?? now,
      );
      if (observedAt + 1e-6 < dueAt) {
        this._renderVisibilityWakeHandle = this.scheduler.scheduleTimeout(
          deliver,
          Math.max(0, dueAt - observedAt),
        );
        return;
      }
      this._renderVisibilityWakeHandle = null;
      this._renderVisibilityWakeAt = Number.POSITIVE_INFINITY;
      let authorized = false;
      for (const state of this._renderVisibilityByKey.values()) {
        if (!Number.isFinite(state.validSince) || state.dueAt > observedAt + 1e-6) continue;
        if (!state.authorized) state.authorizedAt = observedAt;
        state.authorized = true;
        authorized = true;
      }
      if (authorized) this.host?.requestRender?.();
    };
    this._renderVisibilityWakeHandle = this.scheduler.scheduleTimeout(
      deliver,
      Math.max(0, dueAt - now),
    );
    return this._renderVisibilityWakeHandle != null;
  }

  _clearRenderVisibilityWakeup() {
    if (this._renderVisibilityWakeHandle != null) {
      this.scheduler?.clearScheduledTimeout?.(this._renderVisibilityWakeHandle);
    }
    this._renderVisibilityWakeHandle = null;
    this._renderVisibilityWakeAt = Number.POSITIVE_INFINITY;
  }

  _scheduleTargetWakeup(now) {
    if (this.host.isManualRendering() || this.scheduler?.running !== true) return;
    const dueAt = this._lastTargetAt + 1000 / Math.max(1, policyFor(this.config).targetHz);
    if (dueAt <= now + 1) {
      this.host.requestRender();
      return;
    }
    if (this._wakeHandle != null && this._wakeAt <= dueAt) return;
    this._clearWakeup();
    this._wakeAt = dueAt;
    this._wakeHandle = this.scheduler.scheduleTimeout(() => {
      this._wakeHandle = null;
      this._wakeAt = Number.POSITIVE_INFINITY;
      this.host?.requestRender?.();
    }, Math.max(0, dueAt - now));
  }

  _clearWakeup() {
    if (this._wakeHandle != null) this.scheduler?.clearScheduledTimeout?.(this._wakeHandle);
    this._wakeHandle = null;
    this._wakeAt = Number.POSITIVE_INFINITY;
  }

  _handleSchedulerLifecycle(event) {
    if (event?.type === 'stopping') {
      this._canonicalFrameHandle = null;
      this._canonicalFrameContext = null;
      this._convergenceWakeHandle = null;
      this._convergenceWakeAt = Number.POSITIVE_INFINITY;
      this._transitionWakeHandle = null;
      this._transitionWakeAt = Number.POSITIVE_INFINITY;
      this._renderVisibilityWakeHandle = null;
      this._renderVisibilityWakeAt = Number.POSITIVE_INFINITY;
      this._wakeHandle = null;
      this._wakeAt = Number.POSITIVE_INFINITY;
      this._schedulerStoppedAt = event.timestamp;
      return;
    }
    if (event?.type !== 'started') return;
    if (Number.isFinite(this._schedulerStoppedAt)) {
      const paused = Math.max(0, event.timestamp - this._schedulerStoppedAt);
      this.transitionManager.rebaseTime(event.timestamp, paused);
      if (Number.isFinite(this._lastTargetAt)) this._lastTargetAt += paused;
      if (Number.isFinite(this._convergenceStableSince)) {
        this._convergenceStableSince += paused;
      }
      if (Number.isFinite(this._lastCameraChangeAt)) {
        this._lastCameraChangeAt += paused;
      }
      if (Number.isFinite(this._lastManualCameraActivityAt)) {
        this._lastManualCameraActivityAt += paused;
      }
      for (const state of this._renderVisibilityByKey.values()) {
        if (Number.isFinite(state.validSince)) state.validSince += paused;
        if (Number.isFinite(state.dueAt)) state.dueAt += paused;
        if (Number.isFinite(state.authorizedAt)) state.authorizedAt += paused;
      }
    }
    this._schedulerStoppedAt = null;
    if (
      this._targetDirty
      || !this.transitionManager.isQuiescent()
      || Number.isFinite(this._convergenceStableSince)
    ) this.host.requestRender();
  }
}

export default LabelSystem;
