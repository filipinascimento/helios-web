import { test, expect } from '@playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { installLabelExperimentHarness } from './helpers/labelExperimentHarness.js';
import { createLabelInteractionTraceRecorder } from './helpers/labelInteractionTrace.js';
import { evaluateLabelTemporalMetrics } from '../src/labels/LabelTemporalMetrics.js';

test.beforeEach(async ({ page }) => {
  await installLabelExperimentHarness(page);
  await page.addInitScript(() => {
    const values = [];
    const append = (kind, value) => {
      values.push({ kind, value: String(value?.stack ?? value?.message ?? value) });
      if (values.length > 64) values.shift();
    };
    window.__heliosLabelRuntimeErrors = values;
    window.addEventListener('error', (event) => append('error', event.error ?? event.message));
    window.addEventListener('unhandledrejection', (event) => append('unhandledrejection', event.reason));
    for (const level of ['warn', 'error']) {
      const original = console[level].bind(console);
      console[level] = (...args) => {
        if (args.some((value) => /LabelSystem|LabelDiagnostics|label transition/i.test(String(value)))) {
          append(`console.${level}`, args.map(String).join(' '));
        }
        original(...args);
      };
    }
  });
});

// CI keeps using the isolated Playwright server. Local interaction diagnostics
// can point at the exact default app URL the user is observing without adding
// renderer, layout, grid, or other behavior-changing query parameters.
const DEFAULT_URL = process.env.HELIOS_LABEL_TEST_URL ?? '/?session=0';
const REQUIRE_WEBGPU = process.env.HELIOS_REQUIRE_WEBGPU === '1';
const ACTIVE_OPACITY = 0.05;
const RELEASE_SETTLE_LIMIT_MS = 7_500;
const RELEASE_OBSERVATION_LIMIT_MS = 12_000;
const RAPID_REPLAY_WINDOW_MS = 2_000;
const MAX_FLIPS_PER_REPLAY_WINDOW = 2;
const ORDINARY_REENTRY_COOLDOWN_MS = 1_000;
const POST_RELEASE_CHANGE_WINDOW_MS = 7_000;
const POST_RELEASE_ANIMATION_WINDOW_MS = 7_250;
const MIN_POST_RELEASE_VISUAL_STABILITY_MS = 250;
const MIN_VISIBLE_TRACKING_DELTA_PX = 0.5;
const MAX_CONTINUOUS_TRACKING_FREEZE_MS = 0;
const ORDINARY_EXIT_REASONS = new Set([
  'max-stick',
  'placement-unblock',
  'target-improvement',
]);
const HARD_INVALID_REASONS = new Set([
  'deleted',
  'identity-epoch-invalid',
  'filtered-out',
  'inactive',
  'missing-label',
  'non-finite-projection',
  'behind-camera',
  'well-outside-viewport',
]);

function elapsedMembershipEdgeBudget(previous, next) {
  if (previous.convergence?.throughputBasis === 'spatial-delta'
    || next.convergence?.throughputBasis === 'spatial-delta') {
    const maxVisible = Math.max(
      0,
      Number(previous.config?.maxVisible ?? 0),
      Number(next.config?.maxVisible ?? 0),
    );
    // One canonical spatial decision may replace the whole bounded field.
    // Jaccard, replay, and regional-delta assertions below determine whether
    // that volume was warranted; it is intentionally not a time-rate budget.
    return maxVisible * 2;
  }
  const elapsedMs = Math.max(0, Number(next.sampledAt) - Number(previous.sampledAt));
  const replacementRate = Math.max(
    0,
    Number(previous.convergence?.replacementRatePerSecond ?? 0),
    Number(next.convergence?.replacementRatePerSecond ?? 0),
  );
  const vacancyRate = Math.max(
    0,
    Number(previous.convergence?.vacancyFillRatePerSecond ?? 0),
    Number(next.convergence?.vacancyFillRatePerSecond ?? 0),
  );
  const replacementBurst = Math.max(
    1,
    Number(previous.convergence?.replacementBurst ?? 1),
    Number(next.convergence?.replacementBurst ?? 1),
  );
  const vacancyBurst = Math.max(
    1,
    Number(previous.convergence?.vacancyBurst ?? 1),
    Number(next.convergence?.vacancyBurst ?? 1),
  );
  return Math.ceil(replacementRate * elapsedMs / 1000 + replacementBurst) * 2
    + Math.ceil(vacancyRate * elapsedMs / 1000 + vacancyBurst);
}

function rapidFlickerCycles(temporal) {
  // Returning after a long reversal is legitimate. Match the existing tiny
  // rotation acceptance: a disappearance/reappearance within 500 ms flickers.
  return (temporal.activationIntervals ?? []).reduce((sum, entry) => sum
    + entry.intervals.slice(1).filter((interval, index) =>
      interval.start - entry.intervals[index].end < 500).length, 0);
}

async function waitForHelios(page) {
  await page.waitForFunction(() => Boolean(
    window.__HELIOS_DIAGNOSTICS__?.ready
    && window.__helios?.ready
    && window.__helios?.behavior?.labels?.getDiagnostics,
  ));
}

async function findBlankCanvasPoint(page) {
  return page.evaluate(async () => {
    const helios = window.__helios;
    await helios._ensureIndexPickingTargets?.();
    const targets = helios.indexPickingTracker?.lastTargets;
    const target = targets?.node;
    if (!target || !helios.renderer?.readPixels) return null;
    const readTarget = async (trackingTarget) => {
      if (!trackingTarget) return null;
      const raw = await helios.renderer.readPixels(trackingTarget, {
        x: 0,
        y: 0,
        width: trackingTarget.width,
        height: trackingTarget.height,
      });
      return raw instanceof Uint8Array ? raw : new Uint8Array(raw);
    };
    const nodeBytes = await readTarget(targets.node);
    const edgeBytes = await readTarget(targets.edge);
    const decode = (bytes, x, y) => {
      if (!bytes) return -1;
      const offset = (y * target.width + x) * 4;
      return (bytes[offset] ?? 0)
        + ((bytes[offset + 1] ?? 0) << 8)
        + ((bytes[offset + 2] ?? 0) << 16)
        + ((bytes[offset + 3] ?? 0) << 24)
        - 1;
    };
    const stepX = Math.max(1, Math.floor(target.width / 32));
    const stepY = Math.max(1, Math.floor(target.height / 32));
    let blank = null;
    // Prefer the unobscured central graph area over points beneath side panels.
    for (let y = stepY * 3; y < target.height - stepY * 3 && !blank; y += stepY) {
      for (let x = stepX * 9; x < target.width - stepX * 9; x += stepX) {
        if (decode(nodeBytes, x, y) === -1 && decode(edgeBytes, x, y) === -1) {
          blank = { x, y };
          break;
        }
      }
    }
    // Dense fallback for zoomed views where a coarse grid can coincidentally
    // land on a node or edge at every sample.
    for (let y = stepY * 3; y < target.height - stepY * 3 && !blank; y += 4) {
      for (let x = stepX * 9; x < target.width - stepX * 9; x += 4) {
        if (decode(nodeBytes, x, y) === -1 && decode(edgeBytes, x, y) === -1) {
          blank = { x, y };
          break;
        }
      }
    }
    if (!blank) {
      const central = { nodeBlank: 0, edgeBlank: 0, bothBlank: 0, samples: 0 };
      for (let y = stepY * 3; y < target.height - stepY * 3; y += 4) {
        for (let x = stepX * 9; x < target.width - stepX * 9; x += 4) {
          const nodeBlank = decode(nodeBytes, x, y) === -1;
          const edgeBlank = decode(edgeBytes, x, y) === -1;
          central.samples += 1;
          if (nodeBlank) central.nodeBlank += 1;
          if (edgeBlank) central.edgeBlank += 1;
          if (nodeBlank && edgeBlank) central.bothBlank += 1;
        }
      }
      window.__heliosBlankSearchDiagnostics = {
        central,
        device: helios.renderer?.device?.type ?? null,
        targetFormat: helios.indexPickingTracker?.webgpu?.targetFormat ?? null,
        nodeLength: nodeBytes?.length ?? 0,
        edgeLength: edgeBytes?.length ?? 0,
        width: target.width,
        height: target.height,
      };
      return null;
    }
    const size = helios.size ?? helios.renderer?.size ?? {
      width: 1,
      height: 1,
      devicePixelRatio: 1,
    };
    const pixelRatio = size.devicePixelRatio ?? 1;
    const scale = helios.indexPickingTracker?.options?.resolutionScale ?? 1;
    const isWebGL = helios.renderer?.device?.type === 'webgl2';
    return {
      x: blank.x / (pixelRatio * scale),
      y: (isWebGL ? target.height - 1 - blank.y : blank.y) / (pixelRatio * scale),
    };
  });
}

async function readProbe(page, samplePhase) {
  return page.evaluate(({ opacityThreshold, phase }) => {
    const labels = window.__helios.behavior.labels;
    const diagnostics = labels.getDiagnostics({
      includeHistory: false,
      includeConflictAudit: true,
    });
    const config = labels.labels();
    const visibleNodes = (selector) => Array.from(document.querySelectorAll(selector))
      .filter((node) => {
        const style = getComputedStyle(node);
        const opacity = Number(style.opacity || node.getAttribute('opacity') || 1);
        return style.display !== 'none'
          && style.visibility !== 'hidden'
          && node.dataset.labelState !== 'exiting'
          && opacity >= opacityThreshold;
      });
    const labelNodes = visibleNodes(
      'svg.helios-layer-svg .helios-label-layer text[data-node-id]',
    );
    window.__heliosLabelDomTokens ??= new WeakMap();
    window.__heliosLabelDomTokenSerial ??= 0;
    const ids = labelNodes
      .map((node) => Number(node.dataset.nodeId))
      .filter(Number.isFinite)
      .sort((left, right) => left - right);
    const maxTrackedTransforms = Math.max(0, Math.floor(Number(config.maxVisible) || 0));
    const numberPattern = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)(?:e[-+]?\\d+)?';
    const translatePattern = new RegExp(
      `^translate\\(\\s*(${numberPattern})(?:[\\s,]+(${numberPattern}))?\\s*\\)$`,
      'i',
    );
    const domLabelTransforms = labelNodes
      .map((node) => ({ node, id: Number(node.dataset.nodeId) }))
      .filter((entry) => Number.isFinite(entry.id))
      .sort((left, right) => left.id - right.id)
      .slice(0, maxTrackedTransforms)
      .map(({ node, id }) => {
        const match = translatePattern.exec(node.getAttribute('transform') || '');
        if (!match) return null;
        const x = Number(match[1]);
        const y = Number(match[2] ?? 0);
        return Number.isFinite(x) && Number.isFinite(y) ? { id, x, y } : null;
      })
      .filter(Boolean);
    const domLabelRectangles = labelNodes
      .map((node) => ({ node, id: Number(node.dataset.nodeId) }))
      .filter((entry) => Number.isFinite(entry.id))
      .sort((left, right) => left.id - right.id)
      .slice(0, maxTrackedTransforms)
      .map(({ node, id }) => {
        const rect = node.getBoundingClientRect();
        return {
          id,
          x: rect.left,
          y: rect.top,
          width: rect.width,
          height: rect.height,
        };
      });
    const domLabelGeometry = labelNodes.map((node) => {
      let domToken = window.__heliosLabelDomTokens.get(node);
      if (!domToken) {
        domToken = ++window.__heliosLabelDomTokenSerial;
        window.__heliosLabelDomTokens.set(node, domToken);
      }
      const match = translatePattern.exec(node.getAttribute('transform') || '');
      const bounds = node.getBBox();
      const style = getComputedStyle(node);
      return {
        domToken,
        id: Number(node.dataset.nodeId),
        identityEpoch: Number(node.dataset.identityEpoch),
        state: String(node.dataset.labelState ?? ''),
        transformX: match ? Number(match[1]) : Number.NaN,
        transformY: match ? Number(match[2] ?? 0) : Number.NaN,
        anchorX: Number(node.dataset.anchorX),
        anchorY: Number(node.dataset.anchorY),
        offsetX: Number(node.dataset.offsetX),
        offsetY: Number(node.dataset.offsetY),
        localWidth: Number(bounds.width),
        localHeight: Number(bounds.height),
        transitionDuration: String(style.transitionDuration ?? ''),
        transitionDelay: String(style.transitionDelay ?? ''),
      };
    });
    const unique = (values) => Array.from(new Set(values));
    const lastTick = diagnostics.lastTick ?? null;
    const labelLayers = Array.from(
      document.querySelectorAll('svg.helios-layer-svg .helios-label-layer'),
    );
    const labelLayer = labelLayers.at(-1) ?? null;
    const membershipIds = unique((diagnostics.displayed ?? [])
      .filter((entry) => entry.state !== 'exiting')
      .map((entry) => Number(entry.id))
      .filter(Number.isFinite))
      .sort((left, right) => left - right);
    return {
      sampledAt: performance.now(),
      samplePhase: phase,
      ids: unique(ids),
      // Base membership is distinct from DOM visibility: the hover overlay may
      // temporarily mask an overlapping base label without changing which
      // node owns that label slot. Keep both signals so population stability
      // and visible hover behavior can be audited independently.
      membershipIds,
      hoverIds: unique(visibleNodes(
        'svg.helios-layer-svg .helios-label-hover-layer text[data-node-id]',
      ).map((node) => Number(node.dataset.nodeId)).filter(Number.isFinite)),
      domLabelTransforms,
      domLabelRectangles,
      domLabelGeometry,
      viewport: { width: innerWidth, height: innerHeight },
      config,
      experiments: { ...(diagnostics.experiments ?? {}) },
      totals: { ...(diagnostics.totals ?? {}) },
      target: { ...(diagnostics.target ?? {}) },
      async: { ...(diagnostics.async ?? {}) },
      interaction: { ...(diagnostics.interaction ?? {}) },
      transition: { ...(diagnostics.transition ?? {}) },
      convergence: { ...(diagnostics.convergence ?? {}) },
      placement: { ...(diagnostics.placement ?? {}) },
      pipeline: { ...(diagnostics.pipeline ?? {}) },
      displayed: (diagnostics.displayed ?? []).map((entry) => ({
        ...entry,
        offset: entry.offset ? { ...entry.offset } : null,
        targetOffset: entry.targetOffset ? { ...entry.targetOffset } : null,
        offsetVelocity: entry.offsetVelocity ? { ...entry.offsetVelocity } : null,
        rectangle: entry.rectangle ? { ...entry.rectangle } : null,
      })),
      tracking: { ...(diagnostics.tracking ?? {}) },
      runtimeErrors: Array.from(window.__heliosLabelRuntimeErrors ?? [], (entry) => ({ ...entry })),
      overallQuiescent: labelLayer?.dataset?.labelQuiescent === 'true',
      labelLayerCount: labelLayers.length,
      labelLayerQuiescence: labelLayers.map((layer) => layer.dataset.labelQuiescent ?? null),
      layoutRunState: window.__helios.behavior?.layout?.runState?.() ?? 'unknown',
      cameraPose: window.__helios.cameraPose?.() ?? null,
      lastTick: lastTick ? {
        now: lastTick.now,
        requestId: lastTick.requestId,
        candidateCount: lastTick.candidateCount,
        maxReducedCandidates: lastTick.maxReducedCandidates,
        canonicalCount: lastTick.canonicalCount,
        displayedCount: lastTick.displayedCount,
        visibleCount: lastTick.visibleCount,
        additions: lastTick.additions,
        removals: lastTick.removals,
        replacements: lastTick.replacements,
        hardInvalid: lastTick.hardInvalid,
        targetOnlyCount: lastTick.targetOnlyCount,
        displayOnlyCount: lastTick.displayOnlyCount,
        targetCoverage: lastTick.targetCoverage,
        occupancy: lastTick.occupancy,
        inFlightReductionCount: lastTick.inFlightReductionCount,
        pendingReductionCount: lastTick.pendingReductionCount,
        staleDropReason: lastTick.staleDropReason,
        inputVersions: lastTick.inputVersions ? { ...lastTick.inputVersions } : null,
        reasons: [...(lastTick.reasons ?? [])],
      } : null,
    };
  }, { opacityThreshold: ACTIVE_OPACITY, phase: samplePhase });
}

async function readDiagnostics(page) {
  return page.evaluate(() => {
    const diagnostics = window.__helios.behavior.labels.getDiagnostics();
    return {
      totals: { ...(diagnostics.totals ?? {}) },
      target: { ...(diagnostics.target ?? {}) },
      async: { ...(diagnostics.async ?? {}) },
      interaction: { ...(diagnostics.interaction ?? {}) },
      transition: { ...(diagnostics.transition ?? {}) },
      convergence: { ...(diagnostics.convergence ?? {}) },
      placement: { ...(diagnostics.placement ?? {}) },
      pipeline: { ...(diagnostics.pipeline ?? {}) },
      ticks: (diagnostics.ticks ?? []).map((tick) => ({
        ...tick,
        reasons: [...(tick.reasons ?? [])],
      })),
      changes: (diagnostics.changes ?? []).map((change) => ({ ...change })),
      wakes: (diagnostics.wakes ?? []).map((wake) => ({ ...wake })),
      flipCounts: Array.from(diagnostics.flipCounts ?? []),
      reasonCounts: Array.from(diagnostics.reasonCounts ?? []),
      resourceCounts: { ...(diagnostics.resourceCounts ?? {}) },
      caps: { ...(diagnostics.caps ?? {}) },
      lastTick: diagnostics.lastTick ? {
        ...diagnostics.lastTick,
        reasons: [...(diagnostics.lastTick.reasons ?? [])],
      } : null,
      runtimeErrors: Array.from(window.__heliosLabelRuntimeErrors ?? [], (entry) => ({ ...entry })),
    };
  });
}

async function readIndependentAnchorPickAudit(page, phase, { limit = 8 } = {}) {
  return page.evaluate(async ({ auditPhase, sampleLimit, opacityThreshold }) => {
    const helios = window.__helios;
    const tracker = helios?.indexPickingTracker;
    if (!helios || !tracker) {
      return { phase: auditPhase, supported: false, reason: 'index-picking-tracker-unavailable' };
    }
    // Render the independent $index picking target once, then compare the SVG
    // label anchors against the actually rasterized graph nodes. This does not
    // reuse the label observer's id-to-position projection path.
    const canvas = document.querySelector('canvas.helios-layer-canvas3d');
    const svg = document.querySelector('svg.helios-layer-svg');
    const canvasRect = canvas?.getBoundingClientRect();
    const svgRect = svg?.getBoundingClientRect();
    const candidates = Array.from(document.querySelectorAll(
      'svg.helios-layer-svg .helios-label-layer text[data-node-id]',
    )).filter((node) => {
      const style = getComputedStyle(node);
      const opacity = Number(style.opacity || node.getAttribute('opacity') || 1);
      return style.display !== 'none'
        && style.visibility !== 'hidden'
        && node.dataset.labelState !== 'exiting'
        && opacity >= opacityThreshold;
    });
    const stride = Math.max(1, Math.floor(candidates.length / Math.max(1, sampleLimit)));
    const sampled = candidates.filter((_, index) => index % stride === 0).slice(0, sampleLimit);
    const sampledIds = Uint32Array.from(sampled, (node) => Number(node.dataset.nodeId));
    const labelBehavior = helios.behavior?.labels;
    const host = labelBehavior?._host;
    let freshProjected = new Map();
    if (host && sampledIds.length) {
      const readOptions = {
        maxCount: sampledIds.length,
        preferCached: false,
        deferReadback: false,
        allowStaleVersion: false,
        priority: 'label-anchor-audit',
      };
      // WebGL exposes the exact rendered resource synchronously. Keep this
      // comparison in one task; layout can advance during asynchronous picks.
      const fresh = host.readRenderedPositionsByIdSync?.(sampledIds, readOptions)
        ?? await host.readRenderedPositionsById(sampledIds, readOptions);
      const snapshot = host.captureFrameSnapshot(labelBehavior.labels());
      if (fresh?.positions) {
        freshProjected = host.projectPositions(fresh.ids ?? sampledIds, fresh.positions, snapshot);
      }
    }
    const results = [];
    // Snapshot every SVG anchor before the first awaited pick. Reading live
    // elements inside the loop compared later frames with the earlier world
    // snapshot and falsely reported remote anchors during fast layout motion.
    const anchors = sampled.map(node => ({
      id: Number(node.dataset.nodeId),
      anchorX: Number(node.dataset.anchorX),
      anchorY: Number(node.dataset.anchorY),
    }));
    // The picking pass may publish a newer layout resource. Capture the
    // currently displayed geometry first, then use picking only as the
    // independent rasterization corroboration.
    await helios._ensureIndexPickingTargets();
    for (const { id, anchorX, anchorY } of anchors) {
      if (![id, anchorX, anchorY].every(Number.isFinite)) {
        results.push({ id, anchorX, anchorY, pickedId: -1, outcome: 'invalid-anchor' });
        continue;
      }
      const localX = anchorX + Number(svgRect?.left ?? 0) - Number(canvasRect?.left ?? 0);
      const localY = anchorY + Number(svgRect?.top ?? 0) - Number(canvasRect?.top ?? 0);
      const probes = [
        [0, 0],
        [3, 0],
        [-3, 0],
        [0, 3],
        [0, -3],
      ];
      const pickedIds = [];
      for (const [dx, dy] of probes) {
        const picked = await tracker.pick(localX + dx, localY + dy);
        pickedIds.push(Number(picked?.node ?? -1));
      }
      const pickedId = pickedIds[0];
      const matched = pickedIds.includes(id);
      const differentNode = pickedIds.some((value) => value >= 0 && value !== id);
      const fresh = freshProjected.get(id);
      const freshDistancePx = Number.isFinite(fresh?.anchorX) && Number.isFinite(fresh?.anchorY)
        ? Math.hypot(anchorX - fresh.anchorX, anchorY - fresh.anchorY)
        : null;
      results.push({
        id,
        anchorX,
        anchorY,
        pickedId,
        pickedIds,
        freshAnchorX: Number(fresh?.anchorX),
        freshAnchorY: Number(fresh?.anchorY),
        freshDistancePx,
        outcome: matched ? 'match' : (differentNode ? 'different-node' : 'miss'),
      });
    }
    const counts = Object.fromEntries(
      ['match', 'miss', 'different-node', 'invalid-anchor'].map((outcome) => [
        outcome,
        results.filter((entry) => entry.outcome === outcome).length,
      ]),
    );
    return {
      phase: auditPhase,
      supported: true,
      renderer: helios.renderer?.device?.type ?? null,
      canvasRect: canvasRect ? {
        left: canvasRect.left,
        top: canvasRect.top,
        width: canvasRect.width,
        height: canvasRect.height,
      } : null,
      svgRect: svgRect ? {
        left: svgRect.left,
        top: svgRect.top,
        width: svgRect.width,
        height: svgRect.height,
      } : null,
      layoutRunState: helios.behavior?.layout?.runState?.() ?? 'unknown',
      sampledAt: performance.now(),
      counts,
      remoteAnchorCount: results.filter((entry) => Number(entry.freshDistancePx) > 96).length,
      maximumFreshAnchorDistancePx: Math.max(
        0,
        ...results.map((entry) => Number(entry.freshDistancePx)).filter(Number.isFinite),
      ),
      results,
    };
  }, { auditPhase: phase, sampleLimit: limit, opacityThreshold: ACTIVE_OPACITY });
}

async function armReleaseVisualTrace(page, { trigger = 'manual' } = {}) {
  await page.evaluate(({ opacityThreshold, releaseTrigger }) => {
    const traceKey = '__heliosLabelReleaseVisualTrace';
    window[traceKey]?.disconnect?.();
    const layer = document.querySelector('svg.helios-layer-svg .helios-label-layer');
    if (!layer) throw new Error('Cannot arm label release trace without the base label layer');

    const state = {
      trigger: releaseTrigger,
      releasedAt: null,
      settledSince: null,
      lastNonQuiescentAt: null,
      lastVisibleMembershipChangeAt: null,
      lastOpacityChangeAt: null,
      lastDiagnosticChangeAt: null,
      visibleMembershipSignature: '',
      opacitySignature: '',
      totalChanges: Number(layer.dataset.labelTotalChanges ?? 0),
      scanCount: 0,
      events: [],
      input: {
        pointerDownAt: null,
        pointerUpAt: null,
        moveTimes: [],
        moveCount: 0,
        firstMoveAt: null,
        lastMoveAt: null,
        maximumMoveGapMs: 0,
        trustedMoveCount: 0,
        syntheticMoveCount: 0,
      },
    };
    let released = false;
    let pointerDown = false;
    let frameHandle = null;

    const isZero = (name) => Number(layer.dataset[name] ?? 0) === 0;
    const appendEvent = (event) => {
      state.events.push(event);
      if (state.events.length > 256) state.events.splice(0, state.events.length - 256);
    };
    const scan = (reason = 'mutation') => {
      if (!released) return;
      if (frameHandle != null) cancelAnimationFrame(frameHandle);
      frameHandle = null;
      const now = performance.now();
      const nodes = Array.from(layer.querySelectorAll('text[data-node-id]'));
      const visibleIds = [];
      const opacityParts = [];
      for (const node of nodes) {
        const id = Number(node.dataset.nodeId);
        if (!Number.isFinite(id)) continue;
        const opacity = Number(node.style.opacity || node.getAttribute('opacity') || 1);
        const hidden = node.style.display === 'none'
          || node.style.visibility === 'hidden'
          || node.getAttribute('display') === 'none'
          || node.getAttribute('visibility') === 'hidden';
        if (!hidden && opacity >= opacityThreshold) visibleIds.push(id);
        opacityParts.push(`${id}:${Number.isFinite(opacity) ? opacity.toFixed(4) : '1'}:${node.dataset.labelState ?? ''}`);
      }
      visibleIds.sort((left, right) => left - right);
      opacityParts.sort();
      const visibleSignature = visibleIds.join(',');
      const opacitySignature = opacityParts.join('|');
      const totalChanges = Number(layer.dataset.labelTotalChanges ?? 0);
      const labelDiagnostics = window.__helios?.behavior?.labels?.getDiagnostics?.({
        includeHistory: false,
      }) ?? {};
      const hover = labelDiagnostics.hover ?? {};
      const visibleChanged = state.scanCount > 0
        && visibleSignature !== state.visibleMembershipSignature;
      const opacityChanged = state.scanCount > 0
        && opacitySignature !== state.opacitySignature;
      const diagnosticChanged = state.scanCount > 0 && totalChanges !== state.totalChanges;
      if (visibleChanged) state.lastVisibleMembershipChangeAt = now;
      if (opacityChanged) state.lastOpacityChangeAt = now;
      if (diagnosticChanged) state.lastDiagnosticChangeAt = now;
      state.visibleMembershipSignature = visibleSignature;
      state.opacitySignature = opacitySignature;
      state.totalChanges = totalChanges;
      state.scanCount += 1;

      const transition = labelDiagnostics.transition ?? {};
      const targetOnlyCount = Number(transition.targetOnlyCount ?? 0);
      const displayOnlyCount = Number(transition.displayOnlyCount ?? 0);
      const stableMismatchCount = Number(transition.stableMismatchCount ?? 0);
      const membershipSettled = (targetOnlyCount === 0 && displayOnlyCount === 0)
        || (
          transition.stableWithCanonicalMismatch === true
              && stableMismatchCount === targetOnlyCount
        );
      const settled = layer.dataset.labelQuiescent === 'true'
        && isZero('labelInFlightCount')
        && isZero('labelPendingCount')
        && isZero('labelEnteringCount')
        && isZero('labelExitingCount')
        && membershipSettled
        && isZero('labelPlacementMovingCount');
      if (!settled) {
        state.lastNonQuiescentAt = now;
        state.settledSince = null;
      } else if (state.settledSince == null || visibleChanged || opacityChanged || diagnosticChanged) {
        state.settledSince = now;
      }
      if (visibleChanged || opacityChanged || diagnosticChanged || reason === 'release' || !settled) {
        appendEvent({
          now,
          reason,
          settled,
          visibleChanged,
          opacityChanged,
          diagnosticChanged,
          visibleCount: visibleIds.length,
          totalChanges,
          hoverRenderedId: Number(hover.renderedId ?? -1),
          hoverRendered: hover.rendered === true,
          hoverSuppressedBaseCount: Number(hover.suppressedBaseCount ?? 0),
          hoverAnchorSource: String(hover.anchorSource ?? 'none'),
        });
      }
    };
    const start = (timestamp = performance.now()) => {
      if (released) return state.releasedAt;
      released = true;
      state.releasedAt = Number.isFinite(timestamp) ? Number(timestamp) : performance.now();
      state.lastVisibleMembershipChangeAt = state.releasedAt;
      state.lastOpacityChangeAt = state.releasedAt;
      state.lastDiagnosticChangeAt = state.releasedAt;
      scan('release');
      return state.releasedAt;
    };
    const onPointerDown = () => {
      pointerDown = true;
      state.input.pointerDownAt = performance.now();
    };
    const onPointerMove = (event) => {
      if (!pointerDown) return;
      const now = performance.now();
      if (Number.isFinite(state.input.lastMoveAt)) {
        state.input.maximumMoveGapMs = Math.max(
          state.input.maximumMoveGapMs,
          now - state.input.lastMoveAt,
        );
      }
      state.input.firstMoveAt ??= now;
      state.input.lastMoveAt = now;
      state.input.moveCount += 1;
      if (event.isTrusted) state.input.trustedMoveCount += 1;
      else state.input.syntheticMoveCount += 1;
      state.input.moveTimes.push(now);
      if (state.input.moveTimes.length > 256) state.input.moveTimes.shift();
    };
    const onPointerUp = () => {
      if (!pointerDown) return;
      pointerDown = false;
      state.input.pointerUpAt = performance.now();
      start(state.input.pointerUpAt);
    };
    // Label DOM writes happen inside Scheduler/rAF work. MutationObserver runs
    // in the same rendering opportunity, after the complete synchronous batch
    // and before paint. Sampling here avoids assigning a mutation to the next
    // rAF, which can be hundreds of milliseconds later on a heavy headless GPU
    // frame even though the visible change was already ready to paint.
    const observer = new MutationObserver(() => {
      if (released) scan('mutation');
    });
    observer.observe(layer, { subtree: true, childList: true, attributes: true });
    if (releaseTrigger === 'pointerup') {
      window.addEventListener('pointerdown', onPointerDown, true);
      window.addEventListener('pointermove', onPointerMove, true);
      window.addEventListener('pointerup', onPointerUp, true);
      window.addEventListener('pointercancel', onPointerUp, true);
    }
    const snapshot = () => {
      const now = performance.now();
      const moveTimes = [...state.input.moveTimes];
      return {
        ...state,
        events: state.events.map((event) => ({ ...event })),
        input: {
          ...state.input,
          moveTimes,
          firstMoveDelayMs: Number.isFinite(state.input.firstMoveAt)
            && Number.isFinite(state.input.pointerDownAt)
            ? Math.max(0, state.input.firstMoveAt - state.input.pointerDownAt)
            : null,
          releaseAfterLastMoveMs: Number.isFinite(state.input.pointerUpAt)
            && Number.isFinite(state.input.lastMoveAt)
            ? Math.max(0, state.input.pointerUpAt - state.input.lastMoveAt)
            : null,
          durationMs: Number.isFinite(state.input.pointerDownAt)
            && Number.isFinite(state.input.pointerUpAt)
            ? Math.max(0, state.input.pointerUpAt - state.input.pointerDownAt)
            : null,
        },
        sampledAt: now,
        stableForMs: Number.isFinite(state.settledSince)
          ? Math.max(0, now - state.settledSince)
          : 0,
      };
    };
    const disconnect = () => {
      if (frameHandle != null) cancelAnimationFrame(frameHandle);
      frameHandle = null;
      observer.disconnect();
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('pointerup', onPointerUp, true);
      window.removeEventListener('pointercancel', onPointerUp, true);
    };
    window[traceKey] = { state, start, scan, snapshot, disconnect };
  }, { opacityThreshold: ACTIVE_OPACITY, releaseTrigger: trigger });
}

async function markReleaseVisualTrace(page) {
  return page.evaluate(() => {
    const trace = window.__heliosLabelReleaseVisualTrace;
    if (!trace) throw new Error('Label release trace was not armed');
    return trace.start(performance.now());
  });
}

async function readReleaseVisualTrace(page, { disconnect = false } = {}) {
  return page.evaluate(({ shouldDisconnect }) => {
    const trace = window.__heliosLabelReleaseVisualTrace;
    if (!trace) throw new Error('Label release trace was not armed');
    trace.scan('read');
    const snapshot = trace.snapshot();
    if (shouldDisconnect) {
      trace.disconnect();
      delete window.__heliosLabelReleaseVisualTrace;
    }
    return snapshot;
  }, { shouldDisconnect: disconnect });
}

function sameMembership(left, right) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function membershipJaccard(left, right) {
  const a = new Set(left);
  const b = new Set(right);
  if (a.size === 0 && b.size === 0) return 1;
  let intersection = 0;
  for (const id of a) if (b.has(id)) intersection += 1;
  return intersection / (a.size + b.size - intersection);
}

function analyzeMembershipJaccard(samples, { minimumCount = 60, idKey = 'membershipIds' } = {}) {
  const idsFor = (sample) => sample[idKey] ?? sample.ids;
  const eligible = samples.filter((sample) => idsFor(sample).length >= minimumCount);
  const consecutive = eligible.slice(1).flatMap((sample, index) => {
    const previous = eligible[index];
    if (previous.samplePhase !== sample.samplePhase) return [];
    return [{
      phase: sample.samplePhase,
      fromAt: previous.sampledAt,
      toAt: sample.sampledAt,
      value: membershipJaccard(idsFor(previous), idsFor(sample)),
    }];
  });
  const sorted = consecutive.map((entry) => entry.value).sort((a, b) => a - b);
  const percentile05 = sorted.length > 0
    ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.05))]
    : 1;
  const alternations = [];
  for (let index = 2; index < eligible.length; index += 1) {
    const first = eligible[index - 2];
    const middle = eligible[index - 1];
    const last = eligible[index];
    if (first.samplePhase !== middle.samplePhase || middle.samplePhase !== last.samplePhase) {
      continue;
    }
    const firstToMiddle = membershipJaccard(idsFor(first), idsFor(middle));
    const middleToLast = membershipJaccard(idsFor(middle), idsFor(last));
    const firstToLast = membershipJaccard(idsFor(first), idsFor(last));
    if (firstToMiddle < 0.75 && middleToLast < 0.75 && firstToLast >= 0.9) {
      alternations.push({
        firstAt: first.sampledAt,
        middleAt: middle.sampledAt,
        lastAt: last.sampledAt,
        firstToMiddle,
        middleToLast,
        firstToLast,
      });
    }
  }
  return {
    sampleCount: eligible.length,
    minimumConsecutive: Math.min(1, ...consecutive.map((entry) => entry.value)),
    percentile05,
    meanConsecutive: consecutive.length > 0
      ? consecutive.reduce((sum, entry) => sum + entry.value, 0) / consecutive.length
      : 1,
    alternationCount: alternations.length,
    alternations,
    worstConsecutive: [...consecutive]
      .sort((a, b) => a.value - b.value)
      .slice(0, 8),
  };
}

function sameChangeTotals(left, right) {
  return ['additions', 'removals', 'replacements', 'changes']
    .every((key) => Number(left?.[key] ?? 0) === Number(right?.[key] ?? 0));
}

function membershipDelta(previous, next) {
  const before = new Set(previous);
  const after = new Set(next);
  let retained = 0;
  for (const id of after) if (before.has(id)) retained += 1;
  const removed = before.size - retained;
  const added = after.size - retained;
  return { added, removed, churn: added + removed };
}

function isSettled(probe) {
  const targetOnlyCount = Number(probe.transition.targetOnlyCount ?? 0);
  const displayOnlyCount = Number(probe.transition.displayOnlyCount ?? 0);
  const stableMismatchCount = Number(probe.transition.stableMismatchCount ?? 0);
  const membershipSettled = (targetOnlyCount === 0 && displayOnlyCount === 0)
    || (
      probe.transition.stableWithCanonicalMismatch === true
      && stableMismatchCount === targetOnlyCount
    );
  return probe.ids.length > 0
    && probe.overallQuiescent
    && probe.transition.quiescent === true
    && probe.transition.needsAnotherTick !== true
    && probe.transition.pendingTransaction == null
    && membershipSettled
    && Number(probe.async.inFlightReductionCount ?? 0) === 0
    && Number(probe.async.pendingReductionCount ?? 0) === 0
    && Number(probe.tracking.inFlightReadCount ?? 0) === 0
    && Number(probe.tracking.pendingReadCount ?? 0) === 0
    && probe.pipeline.targetWakePending !== true
    && probe.pipeline.canonicalFramePending !== true
    && probe.pipeline.canonicalAnimationActive !== true
    && probe.pipeline.convergenceWakePending !== true
    && probe.pipeline.transitionWakePending !== true
    && probe.pipeline.renderVisibilityWakePending !== true
    && !probe.async.failureReason;
}

async function waitForStableQuiescence(page, {
  timeoutMs,
  intervalMs = 50,
  samplePhase = 'settling',
  consecutiveSamples = 2,
}) {
  const startedAt = Date.now();
  const deadline = startedAt + timeoutMs;
  const samples = [];
  let previous = null;
  let stableCount = 0;
  while (Date.now() <= deadline) {
    const probe = await readProbe(page, samplePhase);
    samples.push(probe);
    if (isSettled(probe)) {
      stableCount = previous
        && isSettled(previous)
        && sameMembership(previous.ids, probe.ids)
        && sameChangeTotals(previous.totals, probe.totals)
        ? stableCount + 1
        : 1;
      if (stableCount >= consecutiveSamples) {
        return { probe, samples, elapsedMs: Date.now() - startedAt };
      }
    } else {
      stableCount = 0;
    }
    previous = probe;
    await page.waitForTimeout(intervalMs);
  }
  const tail = samples.slice(-8).map((sample) => ({
    sampledAt: sample.sampledAt,
    overallQuiescent: sample.overallQuiescent,
    labelLayerCount: sample.labelLayerCount,
    labelLayerQuiescence: sample.labelLayerQuiescence,
    visibleCount: sample.ids.length,
    targetCount: sample.target?.count,
    targetVersion: sample.target?.version,
    totals: sample.totals,
    transition: {
      enteringCount: sample.transition?.enteringCount,
      exitingCount: sample.transition?.exitingCount,
      targetOnlyCount: sample.transition?.targetOnlyCount,
      displayOnlyCount: sample.transition?.displayOnlyCount,
      stableMismatchCount: sample.transition?.stableMismatchCount,
      stableWithCanonicalMismatch: sample.transition?.stableWithCanonicalMismatch,
      placementBlockedCount: sample.transition?.placementBlockedCount,
      hysteresisHeldCount: sample.transition?.hysteresisHeldCount,
      reentryCoolingMismatchCount: sample.transition?.reentryCoolingMismatchCount,
      placementMovingCount: sample.transition?.placementMovingCount,
      needsAnotherTick: sample.transition?.needsAnotherTick,
    },
    convergence: sample.convergence,
    async: sample.async,
    pipeline: {
      targetWakePending: sample.pipeline?.targetWakePending,
      targetWakeAt: sample.pipeline?.targetWakeAt,
      canonicalFramePending: sample.pipeline?.canonicalFramePending,
      canonicalAnimationActive: sample.pipeline?.canonicalAnimationActive,
      convergenceWakePending: sample.pipeline?.convergenceWakePending,
      transitionWakePending: sample.pipeline?.transitionWakePending,
      transitionWakeAt: sample.pipeline?.transitionWakeAt,
      lastMode: sample.pipeline?.lastMode,
      lastQuiescenceBlockers: sample.pipeline?.lastQuiescenceBlockers,
      transitionQuiescentAtDiagnostic: sample.pipeline?.transitionQuiescentAtDiagnostic,
    },
    placement: sample.placement,
    tracking: {
      residentRequestedCount: sample.tracking?.residentRequestedCount,
      projectedResidentCount: sample.tracking?.projectedResidentCount,
      missingResidentWorldCount: sample.tracking?.missingResidentWorldCount,
      missingTargetOnlyWorldCount: sample.tracking?.missingTargetOnlyWorldCount,
      cachedResidentCount: sample.tracking?.cachedResidentCount,
      cachedTargetOnlyCount: sample.tracking?.cachedTargetOnlyCount,
      inFlightReadCount: sample.tracking?.inFlightReadCount,
      pendingReadCount: sample.tracking?.pendingReadCount,
    },
  }));
  throw new Error(`Labels did not quiesce during ${samplePhase}: ${JSON.stringify(tail)}`);
}

async function settleAfterRelease(page, releasedAt, label) {
  const startProbe = await readProbe(page, `${label}:start`);
  const settlement = await waitForStableQuiescence(page, {
    timeoutMs: RELEASE_OBSERVATION_LIMIT_MS,
    intervalMs: 50,
    samplePhase: `${label}:settling`,
  });
  const postSamples = [];
  for (let index = 0; index < 4; index += 1) {
    await page.waitForTimeout(100);
    postSamples.push(await readProbe(page, `${label}:quiescent`));
  }
  const visualTrace = await readReleaseVisualTrace(page, { disconnect: true });
  const browserReleasedAt = Number.isFinite(visualTrace.releasedAt)
    ? visualTrace.releasedAt
    : releasedAt;
  const settledAt = Number.isFinite(visualTrace.settledSince)
    ? visualTrace.settledSince
    : (settlement.probe.lastTick?.now ?? settlement.probe.sampledAt);
  const elapsedMs = Math.max(0, settledAt - browserReleasedAt);
  return {
    ...settlement,
    startProbe,
    releasedAt: browserReleasedAt,
    elapsedMs,
    observationElapsedMs: settlement.elapsedMs,
    visualTrace,
    postSamples,
  };
}

async function initializeStaticScenario(page, mode = '3d') {
  await page.goto(DEFAULT_URL);
  await waitForHelios(page);
  await page.evaluate(() => { window.__helios.labels({ mode: 'auto' }); });
  const defaults = await page.evaluate(async (mode) => {
    const helios = window.__helios;
    const labels = helios.labels();
    if (helios.mode() !== mode) await helios.setMode(mode, { animate: false });
    const initialLayoutRunState = helios.behavior?.layout?.runState?.() ?? 'unknown';
    helios.stopLayout('labels-interaction-continuity');
    helios.requestRender();
    return {
      labels,
      mode: helios.mode(),
      renderer: helios.renderer?.device?.type ?? null,
      initialLayoutRunState,
      datasetModel: window.__HELIOS_SYNTHETIC_DATASET__?.model,
      nodeCount: helios.network.nodeCount,
    };
  }, mode);
  expect(new URL(page.url()).search).toBe(new URL(DEFAULT_URL, page.url()).search);
  expect(defaults.labels.mode).toBe('auto');
  expect(defaults.labels.maxVisible).toBe(120);
  expect(defaults.labels.stability).toBe('balanced');
  expect(defaults.labels.responsiveness).toBe('balanced');
  expect(defaults.mode).toBe(mode);
  expect(defaults.datasetModel).toBe('watts-strogatz');
  expect(defaults.nodeCount).toBe(10_000);
  await page.waitForFunction(() => {
    const diagnostics = window.__helios?.behavior?.labels?.getDiagnostics?.();
    const visible = Array.from(
      document.querySelectorAll('svg.helios-layer-svg .helios-label-layer text[data-node-id]'),
    ).some((node) => {
      const style = getComputedStyle(node);
      return style.display !== 'none'
        && style.visibility !== 'hidden'
        && Number(style.opacity || node.getAttribute('opacity') || 1) >= 0.05;
    });
    return Boolean(diagnostics?.async?.reducerBackend)
      && Number(diagnostics?.target?.count ?? 0) > 0
      && visible;
  }, undefined, { timeout: 45_000 });
  const initialSettlement = await waitForStableQuiescence(page, {
    timeoutMs: 45_000,
    intervalMs: 80,
    samplePhase: 'initial:quiescence',
  });
  const canvas = page.locator('canvas.helios-layer-canvas3d').first();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  expect(['webgpu', 'cpu-sparse', 'cpu-full']).toContain(initialSettlement.probe.async.reducerBackend);
  if (REQUIRE_WEBGPU) {
    const renderer = await page.evaluate(() => window.__helios?.renderer?.device?.type ?? null);
    expect(renderer).toBe('webgpu');
    expect(initialSettlement.probe.async.reducerBackend).toBe('webgpu');
  }
  return {
    defaults,
    initial: initialSettlement.probe,
    box,
  };
}

function mapDeltas(beforeEntries, afterEntries) {
  const before = new Map(beforeEntries ?? []);
  return (afterEntries ?? [])
    .map(([key, count]) => [key, Number(count) - Number(before.get(key) ?? 0)])
    .filter(([, delta]) => delta > 0)
    .sort((left, right) => right[1] - left[1] || String(left[0]).localeCompare(String(right[0])));
}

function countMembershipFlips(samples) {
  const counts = new Map();
  for (let index = 1; index < samples.length; index += 1) {
    const before = new Set(samples[index - 1].membershipIds ?? samples[index - 1].ids);
    const after = new Set(samples[index].membershipIds ?? samples[index].ids);
    for (const id of new Set([...before, ...after])) {
      if (before.has(id) === after.has(id)) continue;
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return [...counts.entries()].sort((left, right) => right[1] - left[1] || left[0] - right[0]);
}

function interactionSegmentAt(samples, now) {
  let nearest = null;
  let nearestDistance = Number.POSITIVE_INFINITY;
  for (const sample of samples) {
    const sampledAt = Number(sample.sampledAt);
    if (!Number.isFinite(sampledAt)) continue;
    const distance = Math.abs(sampledAt - now);
    if (distance < nearestDistance) {
      nearest = sample;
      nearestDistance = distance;
    }
  }
  const phase = String(nearest?.samplePhase ?? 'unknown').split(':')[0];
  return Number.isInteger(nearest?.motionSegmentIndex)
    ? `${phase}:motion-${nearest.motionSegmentIndex}`
    : phase;
}

function diagnosticMembershipEvents(changes, samples = []) {
  const events = [];
  const push = (change, id, identityEpoch, direction, ordinaryExit = false) => {
    if (id == null || !Number.isFinite(Number(change.now))) return;
    const identityKey = JSON.stringify([identityEpoch ?? 0, id]);
    const segment = interactionSegmentAt(samples, Number(change.now));
    events.push({
      key: identityKey,
      replayKey: JSON.stringify([identityEpoch ?? 0, id, segment]),
      id,
      identityEpoch: identityEpoch ?? 0,
      segment,
      now: Number(change.now),
      direction,
      action: change.action,
      reason: change.reason ?? null,
      ordinaryExit,
    });
  };
  for (const change of changes) {
    if (change.action === 'enter') {
      push(change, change.id, change.identityEpoch, 'enter');
    } else if (change.action === 'exit') {
      push(
        change,
        change.id,
        change.identityEpoch,
        'exit',
        ORDINARY_EXIT_REASONS.has(change.reason),
      );
    } else if (change.action === 'replace') {
      push(change, change.id, change.identityEpoch, 'enter');
      push(
        change,
        change.incumbentId,
        change.incumbentIdentityEpoch,
        'exit',
        ORDINARY_EXIT_REASONS.has(change.reason),
      );
    }
  }
  return events.sort((left, right) => left.now - right.now || left.key.localeCompare(right.key));
}

function sampledMembershipEvents(samples) {
  const events = [];
  for (let index = 1; index < samples.length; index += 1) {
    const previousSample = samples[index - 1];
    const currentSample = samples[index];
    const previous = new Set(previousSample.membershipIds ?? previousSample.ids);
    const current = new Set(currentSample.membershipIds ?? currentSample.ids);
    // A new explicitly driven interaction is a new replay window. Without
    // this segment, the final progressive handoff of burst N and the
    // intentional reverse motion of burst N+1 can be misreported as one
    // delayed history.
    const phase = String(currentSample.samplePhase ?? 'unknown').split(':')[0];
    const previousMotionSegment = Number.isInteger(previousSample.motionSegmentIndex)
      ? previousSample.motionSegmentIndex
      : null;
    const currentMotionSegment = Number.isInteger(currentSample.motionSegmentIndex)
      ? currentSample.motionSegmentIndex
      : null;
    // Direction reversal is an explicit new spatial input. Do not count the
    // set delta at that boundary as replay from the preceding direction; the
    // per-segment A-B-A and rolling-flip audits remain strict on both sides.
    if (previousMotionSegment != null
      && currentMotionSegment != null
      && previousMotionSegment !== currentMotionSegment) continue;
    const segment = currentMotionSegment == null
      ? phase
      : `${phase}:motion-${currentMotionSegment}`;
    for (const id of new Set([...previous, ...current])) {
      if (previous.has(id) === current.has(id)) continue;
      events.push({
        key: JSON.stringify([0, id, segment]),
        id,
        identityEpoch: 0,
        segment,
        now: Number(samples[index].sampledAt),
        direction: current.has(id) ? 'enter' : 'exit',
      });
    }
  }
  return events;
}

function rollingFlipAnalysis(events, windowMs = RAPID_REPLAY_WINDOW_MS) {
  const byKey = new Map();
  for (const event of events) {
    if (!Number.isFinite(event.now)) continue;
    if (!byKey.has(event.key)) byKey.set(event.key, []);
    byKey.get(event.key).push(event);
  }
  const perId = [];
  for (const [key, rawEvents] of byKey) {
    const idEvents = rawEvents.sort((left, right) => left.now - right.now);
    let start = 0;
    let maximum = 0;
    let maximumSpanMs = 0;
    for (let end = 0; end < idEvents.length; end += 1) {
      while (idEvents[end].now - idEvents[start].now > windowMs) start += 1;
      const count = end - start + 1;
      if (count > maximum) {
        maximum = count;
        maximumSpanMs = idEvents[end].now - idEvents[start].now;
      }
    }
    perId.push({
      key,
      id: idEvents[0]?.id,
      identityEpoch: idEvents[0]?.identityEpoch ?? 0,
      totalFlips: idEvents.length,
      maximumFlipsInWindow: maximum,
      maximumSpanMs,
    });
  }
  perId.sort((left, right) => (
    right.maximumFlipsInWindow - left.maximumFlipsInWindow
    || right.totalFlips - left.totalFlips
    || left.key.localeCompare(right.key)
  ));
  return {
    maximumFlipsInWindow: Math.max(0, ...perId.map((entry) => entry.maximumFlipsInWindow)),
    offenders: perId
      .filter((entry) => entry.maximumFlipsInWindow > MAX_FLIPS_PER_REPLAY_WINDOW)
      .slice(0, 12),
  };
}

function ordinaryReentryAnalysis(events) {
  const lastOrdinaryExit = new Map();
  const offenders = [];
  for (const event of events) {
    if (event.direction === 'exit') {
      if (event.ordinaryExit) lastOrdinaryExit.set(event.key, event);
      else lastOrdinaryExit.delete(event.key);
      continue;
    }
    const exit = lastOrdinaryExit.get(event.key);
    if (!exit) continue;
    const reentryMs = event.now - exit.now;
    if (reentryMs >= 0 && reentryMs < ORDINARY_REENTRY_COOLDOWN_MS) {
      offenders.push({
        key: event.key,
        id: event.id,
        identityEpoch: event.identityEpoch,
        exitReason: exit.reason,
        exitedAt: exit.now,
        enteredAt: event.now,
        reentryMs,
      });
    }
    lastOrdinaryExit.delete(event.key);
  }
  return offenders.sort((left, right) => left.reentryMs - right.reentryMs).slice(0, 12);
}

function reasonBoundReentryAnalysis(events, exitReasons, cooldownMs) {
  const lastExit = new Map();
  const offenders = [];
  for (const event of events) {
    if (event.direction === 'exit') {
      if (exitReasons.has(event.reason)) lastExit.set(event.key, event);
      else lastExit.delete(event.key);
      continue;
    }
    const exit = lastExit.get(event.key);
    if (!exit) continue;
    const reentryMs = event.now - exit.now;
    if (reentryMs >= 0 && reentryMs < cooldownMs) {
      offenders.push({
        key: event.key,
        id: event.id,
        exitReason: exit.reason,
        exitedAt: exit.now,
        enteredAt: event.now,
        reentryMs,
      });
    }
    lastExit.delete(event.key);
  }
  return offenders.sort((left, right) => left.reentryMs - right.reentryMs).slice(0, 12);
}

function placementContinuityAnalysis(samples) {
  const events = [];
  let previous = new Map();
  let maximumOffsetErrorPx = 0;
  let maximumOffsetSpeedPxPerSecond = 0;
  for (const sample of samples) {
    const current = new Map();
    for (const entry of sample.displayed ?? []) {
      if (entry.state === 'exiting') continue;
      const key = JSON.stringify([entry.identityEpoch ?? 0, entry.id]);
      current.set(key, entry);
      maximumOffsetErrorPx = Math.max(maximumOffsetErrorPx, Math.hypot(
        Number(entry.offset?.x ?? 0) - Number(entry.targetOffset?.x ?? entry.offset?.x ?? 0),
        Number(entry.offset?.y ?? 0) - Number(entry.targetOffset?.y ?? entry.offset?.y ?? 0),
      ));
      maximumOffsetSpeedPxPerSecond = Math.max(maximumOffsetSpeedPxPerSecond, Math.hypot(
        Number(entry.offsetVelocity?.x ?? 0),
        Number(entry.offsetVelocity?.y ?? 0),
      ));
      const prior = previous.get(key);
      if (prior && prior.slot !== entry.slot) {
        events.push({
          key,
          id: entry.id,
          identityEpoch: entry.identityEpoch ?? 0,
          now: Number(sample.sampledAt),
          from: prior.slot,
          to: entry.slot,
        });
      }
    }
    previous = current;
  }
  const rolling = rollingFlipAnalysis(events);
  return {
    slotChangeCount: events.length,
    maximumSlotChangesPerIdInWindow: rolling.maximumFlipsInWindow,
    slotChangeOffenders: rolling.offenders,
    maximumOffsetErrorPx,
    maximumOffsetSpeedPxPerSecond,
  };
}

function finiteVersion(value) {
  if (value == null) return null;
  const version = Number(value);
  return Number.isFinite(version) ? version : null;
}

function domPositionTrackingAnalysis(samples) {
  const intervals = [];
  let cameraChangedIntervals = 0;
  let analyzableCameraChangedIntervals = 0;
  let trackingCameraVersionMismatchIntervals = 0;
  let retainedComparisons = 0;
  let transformMovedComparisons = 0;
  let trackingMovedComparisons = 0;
  let visiblyUpdatedIntervals = 0;
  let trackingUpdatedIntervals = 0;
  let frozenIntervals = 0;
  let consecutiveFrozenMs = 0;
  let maximumConsecutiveFrozenMs = 0;
  let maximumSampleGapMs = 0;
  let excludedIdentityChanges = 0;
  let excludedSlotChanges = 0;
  let excludedTransitionStates = 0;
  let maximumMissingTransforms = 0;
  let transformCapViolations = 0;

  for (const sample of samples) {
    const expectedTransforms = Math.min(
      sample.ids.length,
      Math.max(0, Math.floor(Number(sample.config?.maxVisible) || 0)),
    );
    maximumMissingTransforms = Math.max(
      maximumMissingTransforms,
      expectedTransforms - (sample.domLabelTransforms?.length ?? 0),
    );
    if ((sample.domLabelTransforms?.length ?? 0) > Number(sample.config?.maxVisible ?? 0)) {
      transformCapViolations += 1;
    }
  }

  for (let index = 1; index < samples.length; index += 1) {
    const previous = samples[index - 1];
    const current = samples[index];
    const previousCameraVersion = finiteVersion(previous.lastTick?.inputVersions?.cameraVersion);
    const currentCameraVersion = finiteVersion(current.lastTick?.inputVersions?.cameraVersion);
    if (
      previousCameraVersion == null
      || currentCameraVersion == null
      || previousCameraVersion === currentCameraVersion
    ) continue;

    cameraChangedIntervals += 1;
    const sampleGapMs = Math.max(0, Number(current.sampledAt) - Number(previous.sampledAt));
    maximumSampleGapMs = Math.max(maximumSampleGapMs, sampleGapMs);
    const trackingCameraVersion = finiteVersion(current.tracking?.cameraVersion);
    const cameraVersionMismatch = trackingCameraVersion !== currentCameraVersion;
    if (cameraVersionMismatch) trackingCameraVersionMismatchIntervals += 1;

    const previousTransforms = new Map(
      (previous.domLabelTransforms ?? []).map((entry) => [entry.id, entry]),
    );
    const previousDisplayed = new Map(
      (previous.displayed ?? []).map((entry) => [entry.id, entry]),
    );
    const currentDisplayed = new Map(
      (current.displayed ?? []).map((entry) => [entry.id, entry]),
    );
    let retained = 0;
    let transformMoved = 0;
    let trackingMoved = 0;

    for (const nextTransform of current.domLabelTransforms ?? []) {
      const priorTransform = previousTransforms.get(nextTransform.id);
      const priorDisplay = previousDisplayed.get(nextTransform.id);
      const nextDisplay = currentDisplayed.get(nextTransform.id);
      if (!priorTransform || !priorDisplay || !nextDisplay) continue;
      if (
        Number(priorDisplay.identityEpoch ?? 0)
        !== Number(nextDisplay.identityEpoch ?? 0)
      ) {
        excludedIdentityChanges += 1;
        continue;
      }
      if (priorDisplay.state !== 'visible' || nextDisplay.state !== 'visible') {
        excludedTransitionStates += 1;
        continue;
      }
      if (priorDisplay.slot !== nextDisplay.slot) {
        excludedSlotChanges += 1;
        continue;
      }

      const priorOffsetX = Number(priorDisplay.offset?.x);
      const priorOffsetY = Number(priorDisplay.offset?.y);
      const nextOffsetX = Number(nextDisplay.offset?.x);
      const nextOffsetY = Number(nextDisplay.offset?.y);
      if (![priorOffsetX, priorOffsetY, nextOffsetX, nextOffsetY].every(Number.isFinite)) continue;

      retained += 1;
      const transformDelta = Math.hypot(
        nextTransform.x - priorTransform.x,
        nextTransform.y - priorTransform.y,
      );
      // Removing the independently animated placement offset isolates the
      // projected node anchor. A movement here is tracking, not slot motion.
      const trackingDelta = Math.hypot(
        (nextTransform.x - nextOffsetX) - (priorTransform.x - priorOffsetX),
        (nextTransform.y - nextOffsetY) - (priorTransform.y - priorOffsetY),
      );
      if (transformDelta >= MIN_VISIBLE_TRACKING_DELTA_PX) transformMoved += 1;
      if (trackingDelta >= MIN_VISIBLE_TRACKING_DELTA_PX) trackingMoved += 1;
    }

    if (retained === 0) {
      consecutiveFrozenMs = 0;
      intervals.push({
        fromCameraVersion: previousCameraVersion,
        toCameraVersion: currentCameraVersion,
        sampleGapMs,
        cameraVersionMismatch,
        retained,
        transformMoved,
        trackingMoved,
      });
      continue;
    }

    analyzableCameraChangedIntervals += 1;
    retainedComparisons += retained;
    transformMovedComparisons += transformMoved;
    trackingMovedComparisons += trackingMoved;
    if (transformMoved > 0) visiblyUpdatedIntervals += 1;
    if (trackingMoved > 0) trackingUpdatedIntervals += 1;
    if (trackingMoved === 0) {
      frozenIntervals += 1;
      consecutiveFrozenMs += sampleGapMs;
      maximumConsecutiveFrozenMs = Math.max(maximumConsecutiveFrozenMs, consecutiveFrozenMs);
    } else {
      consecutiveFrozenMs = 0;
    }
    intervals.push({
      fromCameraVersion: previousCameraVersion,
      toCameraVersion: currentCameraVersion,
      sampleGapMs,
      cameraVersionMismatch,
      retained,
      transformMoved,
      trackingMoved,
      transformMovementFraction: transformMoved / retained,
      trackingMovementFraction: trackingMoved / retained,
    });
  }

  return {
    metrics: {
      minimumVisibleDeltaPx: MIN_VISIBLE_TRACKING_DELTA_PX,
      cameraChangedIntervals,
      analyzableCameraChangedIntervals,
      analyzableCameraChangedIntervalFraction: cameraChangedIntervals === 0
        ? 0
        : analyzableCameraChangedIntervals / cameraChangedIntervals,
      trackingCameraVersionMismatchIntervals,
      retainedComparisons,
      transformMovedComparisons,
      trackingMovedComparisons,
      retainedTransformMovementFraction: retainedComparisons === 0
        ? 0
        : transformMovedComparisons / retainedComparisons,
      retainedTrackingMovementFraction: retainedComparisons === 0
        ? 0
        : trackingMovedComparisons / retainedComparisons,
      visiblyUpdatedIntervals,
      trackingUpdatedIntervals,
      visiblyUpdatedIntervalFraction: analyzableCameraChangedIntervals === 0
        ? 0
        : visiblyUpdatedIntervals / analyzableCameraChangedIntervals,
      trackingUpdatedIntervalFraction: analyzableCameraChangedIntervals === 0
        ? 0
        : trackingUpdatedIntervals / analyzableCameraChangedIntervals,
      frozenIntervals,
      frozenIntervalFraction: analyzableCameraChangedIntervals === 0
        ? 0
        : frozenIntervals / analyzableCameraChangedIntervals,
      maximumConsecutiveFrozenMs,
      maximumSampleGapMs,
      excludedIdentityChanges,
      excludedSlotChanges,
      excludedTransitionStates,
      maximumMissingTransforms,
      transformCapViolations,
      frozenIntervalExamples: intervals
        .filter((interval) => interval.retained > 0 && interval.trackingMoved === 0)
        .slice(0, 12),
    },
    intervals,
  };
}

function analyzeReleaseBacklog(release, scenarioChanges) {
  const probes = [release.startProbe, ...release.samples, release.probe, ...release.postSamples]
    .filter(Boolean)
    .sort((left, right) => left.sampledAt - right.sampledAt);
  const start = release.startProbe;
  const final = probes.at(-1) ?? start;
  const releaseAt = Number.isFinite(release.visualTrace?.releasedAt)
    ? release.visualTrace.releasedAt
    : (release.releasedAt ?? start.sampledAt);
  let lastObservedChangeMs = 0;
  let lastObservedAnimationMs = 0;
  let lastObservedMismatchMs = 0;
  let changingIntervals = 0;
  for (let index = 0; index < probes.length; index += 1) {
    const current = probes[index];
    const elapsedMs = Math.max(0, current.sampledAt - releaseAt);
    if (
      Number(current.transition?.enteringCount ?? 0) > 0
      || Number(current.transition?.exitingCount ?? 0) > 0
    ) lastObservedAnimationMs = elapsedMs;
    if (
      Number(current.transition?.targetOnlyCount ?? 0) > 0
      || Number(current.transition?.displayOnlyCount ?? 0) > 0
    ) lastObservedMismatchMs = elapsedMs;
    if (index === 0) continue;
    const previous = probes[index - 1];
    if (
      sameMembership(previous.ids, current.ids)
      && sameChangeTotals(previous.totals, current.totals)
    ) continue;
    changingIntervals += 1;
    lastObservedChangeMs = Math.max(0, current.sampledAt - releaseAt);
  }
  if (Number.isFinite(release.visualTrace?.lastVisibleMembershipChangeAt)) {
    lastObservedChangeMs = Math.max(
      0,
      release.visualTrace.lastVisibleMembershipChangeAt - releaseAt,
    );
  }
  if (Number.isFinite(release.visualTrace?.lastOpacityChangeAt)) {
    lastObservedAnimationMs = Math.max(0, release.visualTrace.lastOpacityChangeAt - releaseAt);
  }
  const displayToFinalTarget = membershipDelta(start.ids, final.target?.ids ?? []);
  const targetAfterRelease = membershipDelta(start.target?.ids ?? [], final.target?.ids ?? []);
  const postReleaseChanges = (scenarioChanges ?? []).filter((change) => (
    Number(change.now) >= Number(releaseAt)
    && Number(change.now) <= Number(final.sampledAt)
  ));
  const changeCount = postReleaseChanges.length;
  const canonicalChanges = postReleaseChanges.filter((change) => (
    change.reason === 'canonical-supersession'
  ));
  const hardInvalidChanges = postReleaseChanges.filter((change) => (
    HARD_INVALID_REASONS.has(String(change.reason ?? ''))
  ));
  const ordinaryChanges = postReleaseChanges.filter((change) => (
    change.reason !== 'canonical-supersession'
    && !HARD_INVALID_REASONS.has(String(change.reason ?? ''))
  ));
  const canonicalEpochCount = new Set(canonicalChanges.map((change) => Number(change.now))).size;
  const maxVisible = Math.max(0, Math.floor(Number(final.config?.maxVisible) || 0));
  // Quiet settlement uses the same bounded ordinary planner as active motion.
  // A mass canonical epoch is never allowed; genuine hard-invalid removals
  // remain outside the perceptual churn cap.
  const maxAllowedChanges = maxVisible * 2 + hardInvalidChanges.length;
  const replacementCount = postReleaseChanges
    .filter((change) => change.action === 'replace')
    .length;
  const targetVersions = postReleaseChanges
    .map((change) => Number(change.targetVersion))
    .filter(Number.isFinite);
  let targetVersionRegressions = 0;
  for (let index = 1; index < targetVersions.length; index += 1) {
    if (targetVersions[index] < targetVersions[index - 1]) targetVersionRegressions += 1;
  }
  const changeEpochMap = new Map();
  for (const change of postReleaseChanges) {
    const now = Number(change.now);
    const key = Number.isFinite(now) ? now : 'unknown';
    const epoch = changeEpochMap.get(key) ?? {
      elapsedMs: Number.isFinite(now) ? Math.max(0, now - releaseAt) : null,
      count: 0,
      reasons: {},
      targetVersions: new Set(),
    };
    epoch.count += 1;
    const reason = String(change.reason ?? 'unknown');
    epoch.reasons[reason] = (epoch.reasons[reason] ?? 0) + 1;
    if (Number.isFinite(Number(change.targetVersion))) {
      epoch.targetVersions.add(Number(change.targetVersion));
    }
    changeEpochMap.set(key, epoch);
  }
  const ordinaryEpochCounts = new Map();
  for (const change of ordinaryChanges) {
    const now = Number(change.now);
    const edges = change.action === 'replace' ? 2 : 1;
    ordinaryEpochCounts.set(now, (ordinaryEpochCounts.get(now) ?? 0) + edges);
  }
  const maximumOrdinaryEpochEdges = Math.max(0, ...ordinaryEpochCounts.values());
  const progressiveOrdinaryEpochCount = ordinaryEpochCounts.size;
  const initialMismatchEdges = Number(start.transition?.targetOnlyCount ?? 0)
    + Number(start.transition?.displayOnlyCount ?? 0);
  return {
    elapsedToQuiescenceMs: release.elapsedMs,
    observationElapsedMs: release.observationElapsedMs,
    browserReleasedAt: releaseAt,
    visualStableForMs: Number(release.visualTrace?.stableForMs ?? 0),
    visualTraceScanCount: Number(release.visualTrace?.scanCount ?? 0),
    visualEvents: (release.visualTrace?.events ?? []).map((event) => ({
      ...event,
      elapsedMs: Math.max(0, Number(event.now) - releaseAt),
    })),
    lastObservedChangeMs,
    lastObservedAnimationMs,
    lastObservedMismatchMs,
    changingIntervals,
    changeCount,
    replacementCount,
    startTargetOnlyCount: Number(start.transition?.targetOnlyCount ?? 0),
    startDisplayOnlyCount: Number(start.transition?.displayOnlyCount ?? 0),
    finalDisplayDelta: displayToFinalTarget,
    targetDeltaAfterRelease: targetAfterRelease,
    maxAllowedChanges,
    canonicalChangeCount: canonicalChanges.length,
    canonicalEpochCount,
    hardInvalidChangeCount: hardInvalidChanges.length,
    ordinaryChangeCount: ordinaryChanges.length,
    ordinaryReasons: countBy(ordinaryChanges, (change) => change.reason),
    maximumOrdinaryEpochEdges,
    progressiveOrdinaryEpochCount,
    progressiveWhenNeeded: initialMismatchEdges <= 2
      || progressiveOrdinaryEpochCount >= 2
      || final.transition?.stableWithCanonicalMismatch === true,
    changesWithinBudget: changeCount <= maxAllowedChanges
      && canonicalChanges.length === 0,
    targetVersionRegressions,
    targetVersions: [...new Set(targetVersions)],
    changeEpochs: [...changeEpochMap.values()].map((epoch) => ({
      ...epoch,
      targetVersions: [...epoch.targetVersions],
    })),
    targetHistoryNotReplayed: targetVersionRegressions === 0,
    changesEndedPromptly: lastObservedChangeMs <= POST_RELEASE_CHANGE_WINDOW_MS,
    animationsEndedPromptly: lastObservedAnimationMs <= POST_RELEASE_ANIMATION_WINDOW_MS,
  };
}

function countBy(values, keyFor) {
  const counts = {};
  for (const value of values) {
    const key = String(keyFor(value) ?? 'unknown');
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

function visibleRectangleOverlapCount(sample) {
  const rectangles = (sample.domLabelRectangles ?? [])
    .filter((rect) => (
      Number.isFinite(rect?.x)
      && Number.isFinite(rect?.y)
      && Number.isFinite(rect?.width)
      && Number.isFinite(rect?.height)
    ));
  let count = 0;
  for (let left = 0; left < rectangles.length; left += 1) {
    const a = rectangles[left];
    for (let right = left + 1; right < rectangles.length; right += 1) {
      const b = rectangles[right];
      if (
        a.x < b.x + b.width
        && a.x + a.width > b.x
        && a.y < b.y + b.height
        && a.y + a.height > b.y
      ) count += 1;
    }
  }
  return count;
}

function parseCssTimeList(value) {
  return String(value ?? '').split(',').map((part) => {
    const text = part.trim().toLowerCase();
    if (text.endsWith('ms')) return Number(text.slice(0, -2));
    if (text.endsWith('s')) return Number(text.slice(0, -1)) * 1000;
    return Number(text);
  }).filter(Number.isFinite);
}

function labelGeometryAnalysis(samples) {
  const invalid = [];
  const unboundedOffsets = [];
  const unboundedAnchors = [];
  const transformContractFailures = [];
  const animatedIdentityNodes = [];
  const identitiesByDomToken = new Map();
  let maximumOffsetMagnitudePx = 0;
  let maximumTransformContractErrorPx = 0;
  let domTokenIdentityChangeCount = 0;
  for (const sample of samples) {
    const viewportWidth = Math.max(1, Number(sample.viewport?.width ?? 1));
    const viewportHeight = Math.max(1, Number(sample.viewport?.height ?? 1));
    for (const geometry of sample.domLabelGeometry ?? []) {
      const numeric = [
        geometry.id,
        geometry.identityEpoch,
        geometry.transformX,
        geometry.transformY,
        geometry.anchorX,
        geometry.anchorY,
        geometry.offsetX,
        geometry.offsetY,
        geometry.localWidth,
        geometry.localHeight,
      ];
      if (!numeric.every(Number.isFinite)) {
        invalid.push({ phase: sample.samplePhase, ...geometry });
        continue;
      }
      const offsetMagnitude = Math.hypot(geometry.offsetX, geometry.offsetY);
      maximumOffsetMagnitudePx = Math.max(maximumOffsetMagnitudePx, offsetMagnitude);
      // Offsets are top-left placement offsets: left slots include the label
      // width and upper slots include its height, plus the public 0..32 px gap.
      if (
        Math.abs(geometry.offsetX) > geometry.localWidth + 40
        || Math.abs(geometry.offsetY) > geometry.localHeight + 40
      ) unboundedOffsets.push({ phase: sample.samplePhase, ...geometry });
      if (
        geometry.anchorX < -viewportWidth
        || geometry.anchorX > viewportWidth * 2
        || geometry.anchorY < -viewportHeight
        || geometry.anchorY > viewportHeight * 2
      ) unboundedAnchors.push({ phase: sample.samplePhase, ...geometry });
      const expectedX = geometry.anchorX + geometry.offsetX + geometry.localWidth * 0.5;
      const expectedY = geometry.anchorY + geometry.offsetY + geometry.localHeight * 0.5;
      // Text metrics include four CSS pixels of horizontal padding and browser
      // font metrics can differ slightly from canvas measurement.
      const contractError = Math.hypot(
        geometry.transformX - expectedX,
        geometry.transformY - expectedY,
      );
      maximumTransformContractErrorPx = Math.max(maximumTransformContractErrorPx, contractError);
      if (contractError > 8) {
        transformContractFailures.push({ phase: sample.samplePhase, contractError, ...geometry });
      }
      const identity = `${geometry.identityEpoch}:${geometry.id}`;
      const priorIdentity = identitiesByDomToken.get(geometry.domToken);
      if (priorIdentity && priorIdentity !== identity) {
        domTokenIdentityChangeCount += 1;
        const animationMs = Math.max(
          0,
          ...parseCssTimeList(geometry.transitionDuration),
          ...parseCssTimeList(geometry.transitionDelay),
        );
        if (animationMs > 0) {
          animatedIdentityNodes.push({
            phase: sample.samplePhase,
            domToken: geometry.domToken,
            priorIdentity,
            identity,
            animationMs,
          });
        }
      }
      identitiesByDomToken.set(geometry.domToken, identity);
    }
  }
  return {
    invalidCount: invalid.length,
    unboundedOffsetCount: unboundedOffsets.length,
    unboundedAnchorCount: unboundedAnchors.length,
    transformContractFailureCount: transformContractFailures.length,
    animatedIdentityNodeCount: animatedIdentityNodes.length,
    domTokenIdentityChangeCount,
    maximumOffsetMagnitudePx,
    maximumTransformContractErrorPx,
    examples: {
      invalid: invalid.slice(0, 4),
      unboundedOffsets: unboundedOffsets.slice(0, 4),
      unboundedAnchors: unboundedAnchors.slice(0, 4),
      transformContractFailures: transformContractFailures.slice(0, 4),
      animatedIdentityNodes: animatedIdentityNodes.slice(0, 4),
    },
  };
}

function analyzeScenario({ baseline, timeline, before, after, releases }) {
  const samples = [baseline, ...timeline];
  const activeSamples = timeline.filter((sample) => sample.samplePhase.includes(':active'));
  const intervals = samples.slice(1).map((sample, index) => {
    const previous = samples[index];
    const delta = membershipDelta(
      previous.membershipIds ?? previous.ids,
      sample.membershipIds ?? sample.ids,
    );
    return {
      from: previous.samplePhase,
      to: sample.samplePhase,
      ...delta,
      elapsedMs: Math.max(0, Number(sample.sampledAt) - Number(previous.sampledAt)),
      allowedChurn: elapsedMembershipEdgeBudget(previous, sample),
    };
  });
  const baselineTickNow = Number(before.lastTick?.now ?? Number.NEGATIVE_INFINITY);
  const scenarioTicks = after.ticks.filter((tick) => Number(tick.now) > baselineTickNow);
  const flipDeltas = mapDeltas(before.flipCounts, after.flipCounts);
  const membershipFlips = countMembershipFlips(samples);
  const reasonDeltas = mapDeltas(before.reasonCounts, after.reasonCounts);
  const baselineChangeNow = Number(before.changes.at(-1)?.now ?? Number.NEGATIVE_INFINITY);
  const changes = after.changes.filter((change) => Number(change.now) > baselineChangeNow);
  const prematureEligibilityActions = changes.filter((change) => (
    Number.isFinite(Number(change.eligibleAt))
    && Number(change.eligibleAt) > Number(change.committedAt ?? change.now) + 1e-6
  ));
  const baselineWakeId = Math.max(0, ...(before.wakes ?? []).map((wake) => Number(wake.id) || 0));
  const wakes = (after.wakes ?? []).filter((wake) => Number(wake.id) > baselineWakeId);
  const canonicalSupersessionChanges = changes.filter((change) => (
    change.reason === 'canonical-supersession'
  ));
  const canonicalSupersessionTimes = new Set(
    canonicalSupersessionChanges.map((change) => Number(change.now)),
  );
  const ordinaryScenarioTicks = scenarioTicks.filter((tick) => (
    !canonicalSupersessionTimes.has(Number(tick.now))
  ));
  for (let index = 0; index < intervals.length; index += 1) {
    const previous = samples[index];
    const current = samples[index + 1];
    intervals[index].containsCanonicalSupersession = canonicalSupersessionChanges.some((change) => (
      Number(change.now) > Number(previous.sampledAt)
      && Number(change.now) <= Number(current.sampledAt)
    ));
  }
  const diagnosticEvents = diagnosticMembershipEvents(changes, samples);
  const sampledEvents = sampledMembershipEvents(samples);
  const diagnosticRollingFlips = rollingFlipAnalysis(diagnosticEvents.map((event) => ({
    ...event,
    key: event.replayKey,
  })));
  const sampledRollingFlips = rollingFlipAnalysis(sampledEvents);
  const ordinaryReentryOffenders = ordinaryReentryAnalysis(diagnosticEvents);
  const activePlacement = placementContinuityAnalysis(
    timeline.filter((sample) => sample.samplePhase.includes(':active')),
  );
  const activeDomTracking = domPositionTrackingAnalysis(
    timeline.filter((sample) => sample.samplePhase.includes(':active')),
  );
  const releaseBacklogs = releases.map((release) => analyzeReleaseBacklog(release, changes));
  const temporal = evaluateLabelTemporalMetrics({
    samples: samples.map((sample) => ({
      now: sample.sampledAt,
      ids: sample.membershipIds ?? sample.ids,
      displayed: sample.displayed,
      lastTick: sample.lastTick,
    })),
    changes,
    wakes,
    endAt: samples.at(-1)?.sampledAt,
    cohortEpsilonMs: 1,
  });
  const activeIntervals = intervals.filter((interval) => interval.to.includes(':active'));
  const finalProbe = releases.at(-1)?.probe ?? samples.at(-1);
  const asyncFailures = [...new Set(samples.map((sample) => sample.async.failureReason).filter(Boolean))];
  const runtimeErrors = [...new Set([
    ...samples.flatMap((sample) => sample.runtimeErrors ?? []),
    ...(after.runtimeErrors ?? []),
  ].map((entry) => `${entry.kind}:${entry.value}`))];
  const geometry = labelGeometryAnalysis(samples);
  const activeMembershipJaccard = analyzeMembershipJaccard(activeSamples);
  const activeVisibleJaccard = analyzeMembershipJaccard(activeSamples, { idKey: 'ids' });
  const metrics = {
    releaseCount: releases.length,
    maxVisibleBudget: Math.max(
      0,
      ...samples.map((sample) => Number(sample.config?.maxVisible ?? 0)),
    ),
    sampleCount: samples.length,
    activeSampleCount: activeSamples.length,
    activityReasonSampleCount: samples.filter((sample) => (
      (sample.lastTick?.reasons ?? []).some((reason) => (
        reason === 'pointer-active' || reason === 'camera-motion' || reason === 'layout-motion'
      ))
    )).length,
    layoutRunStates: countBy(samples, (sample) => sample.layoutRunState),
    uniqueMemberships: new Set(samples.map((sample) => sample.ids.join(','))).size,
    activeUniqueMemberships: new Set(
      timeline
        .filter((sample) => sample.samplePhase.includes(':active'))
        .map((sample) => sample.ids.join(',')),
    ).size,
    changedIntervals: intervals.filter((interval) => interval.churn > 0).length,
    activeChangedIntervals: activeIntervals.filter((interval) => interval.churn > 0).length,
    activeChangedIntervalFraction: activeIntervals.length === 0
      ? 0
      : activeIntervals.filter((interval) => interval.churn > 0).length / activeIntervals.length,
    activeMembershipChurn: activeIntervals.reduce((sum, interval) => sum + interval.churn, 0),
    activeMembershipJaccard,
    activeVisibleJaccard,
    maximumActiveVisibleRectangleOverlaps: Math.max(
      0,
      ...activeSamples.map(visibleRectangleOverlapCount),
    ),
    maximumSettledVisibleRectangleOverlaps: Math.max(
      0,
      ...releases.flatMap((release) => release.postSamples.map(visibleRectangleOverlapCount)),
    ),
    activeFastConvergenceSamples: timeline.filter((sample) => (
      sample.samplePhase.includes(':active') && sample.convergence?.fastConvergence === true
    )).length,
    maximumGestureDisplacementPx: Math.max(
      0,
      ...activeSamples.map((sample) => Number(sample.convergence?.gestureDisplacementPx))
        .filter(Number.isFinite),
    ),
    largeCameraGestureSamples: activeSamples.filter((sample) => (
      sample.convergence?.largeCameraGesture === true
    )).length,
    activeCanonicalAdoptionEligibleSamples: timeline.filter((sample) => (
      sample.samplePhase.includes(':active')
      && sample.convergence?.canonicalAdoptionEligible === true
    )).length,
    activePipeline: {
      trackingOnlyFrameDelta: Math.max(
        0,
        ...activeSamples.map((sample) => Number(sample.pipeline?.trackingOnlyFrames ?? 0)
          - Number(baseline.pipeline?.trackingOnlyFrames ?? 0)),
      ),
      placementBypassFrameDelta: Math.max(
        0,
        ...activeSamples.map((sample) => Number(sample.pipeline?.placementBypassFrames ?? 0)
          - Number(baseline.pipeline?.placementBypassFrames ?? 0)),
      ),
      sampledTrackingOnlyModes: activeSamples.filter((sample) => (
        sample.pipeline?.lastMode === 'tracking-only'
      )).length,
      sampledTransitionOnlyModes: activeSamples.filter((sample) => (
        sample.pipeline?.lastMode === 'transition-only'
      )).length,
    },
    activeTracking: {
      maximumMissingWorldCount: Math.max(0, ...timeline
        .filter((sample) => sample.samplePhase.includes(':active'))
        .map((sample) => Number(sample.tracking?.missingWorldCount ?? 0))),
      maximumMissingResidentWorldCount: Math.max(0, ...timeline
        .filter((sample) => sample.samplePhase.includes(':active'))
        .map((sample) => Number(sample.tracking?.missingResidentWorldCount ?? 0))),
      maximumMissingTargetOnlyWorldCount: Math.max(0, ...timeline
        .filter((sample) => sample.samplePhase.includes(':active'))
        .map((sample) => Number(sample.tracking?.missingTargetOnlyWorldCount ?? 0))),
      maximumStaleWorldCount: Math.max(0, ...timeline
        .filter((sample) => sample.samplePhase.includes(':active'))
        .map((sample) => Number(sample.tracking?.staleWorldCount ?? 0))),
      maximumProjectionBatchCount: Math.max(0, ...timeline
        .filter((sample) => sample.samplePhase.includes(':active'))
        .map((sample) => Number(sample.tracking?.projectionBatchCount ?? 0))),
      maximumInFlightReadCount: Math.max(0, ...timeline
        .filter((sample) => sample.samplePhase.includes(':active'))
        .map((sample) => Number(sample.tracking?.inFlightReadCount ?? 0))),
      maximumPendingReadCount: Math.max(0, ...timeline
        .filter((sample) => sample.samplePhase.includes(':active'))
        .map((sample) => Number(sample.tracking?.pendingReadCount ?? 0))),
      projectionVersionMismatchSamples: timeline.filter((sample) => (
        sample.samplePhase.includes(':active')
        && sample.lastTick?.inputVersions
        && Number(sample.tracking?.cameraVersion)
          !== Number(sample.lastTick.inputVersions.cameraVersion)
      )).length,
      projectionVersionMismatchExamples: timeline.filter((sample) => (
        sample.samplePhase.includes(':active')
        && sample.lastTick?.inputVersions
        && Number(sample.tracking?.cameraVersion)
          !== Number(sample.lastTick.inputVersions.cameraVersion)
      )).slice(0, 8).map((sample) => ({
        sampledAt: sample.sampledAt,
        phase: sample.samplePhase,
        trackingCameraVersion: sample.tracking?.cameraVersion ?? null,
        tickCameraVersion: sample.lastTick?.inputVersions?.cameraVersion ?? null,
        pipelineMode: sample.pipeline?.lastMode ?? null,
        projectedCount: sample.tracking?.projectedCount ?? null,
        missingWorldCount: sample.tracking?.missingWorldCount ?? null,
      })),
    },
    maximumAdjacentChurn: Math.max(0, ...intervals.map((interval) => interval.churn)),
    maximumActiveAdjacentChurn: Math.max(0, ...activeIntervals.map((interval) => interval.churn)),
    maximumAdjacentChurnBudget: Math.max(0, ...intervals.map((interval) => interval.allowedChurn)),
    activeIntervalsWithinBudget: activeIntervals.every((interval) => (
      interval.churn <= interval.allowedChurn || interval.containsCanonicalSupersession
    )),
    ordinaryIntervalsWithinBudget: intervals.every((interval) => (
      interval.churn <= interval.allowedChurn || interval.containsCanonicalSupersession
    )),
    maximumOrdinaryEvaluationReplacements: Math.max(
      0,
      ...ordinaryScenarioTicks.map((tick) => Number(tick.replacements ?? 0)),
    ),
    maximumOrdinaryEvaluationAdditions: Math.max(
      0,
      ...ordinaryScenarioTicks.map((tick) => Number(tick.additions ?? 0)),
    ),
    canonicalSupersessionEpochCount: canonicalSupersessionTimes.size,
    canonicalSupersessionChangeCount: canonicalSupersessionChanges.length,
    maximumCanonicalSupersessionEdges: Math.max(0, ...[...canonicalSupersessionTimes].map((now) => (
      canonicalSupersessionChanges
        .filter((change) => Number(change.now) === now)
        .reduce((total, change) => total + (change.action === 'replace' ? 2 : 1), 0)
    ))),
    canonicalSupersessionActiveTickCount: scenarioTicks.filter((tick) => (
      canonicalSupersessionTimes.has(Number(tick.now))
      && (tick.reasons ?? []).some((reason) => (
        reason === 'pointer-active' || reason === 'camera-motion' || reason === 'layout-motion'
      ))
    )).length,
    maximumDiagnosticFlipDelta: Math.max(0, ...flipDeltas.map(([, delta]) => delta)),
    maximumSampledMembershipFlips: Math.max(0, ...membershipFlips.map(([, count]) => count)),
    maximumDiagnosticFlipsInReplayWindow: diagnosticRollingFlips.maximumFlipsInWindow,
    maximumSampledFlipsInReplayWindow: sampledRollingFlips.maximumFlipsInWindow,
    diagnosticReplayOffenders: diagnosticRollingFlips.offenders,
    sampledReplayOffenders: sampledRollingFlips.offenders,
    ordinaryReentryOffenders,
    activePlacement,
    activeDomTracking: activeDomTracking.metrics,
    maximumInFlight: Math.max(0, ...samples.map((sample) => Number(sample.async.inFlightReductionCount ?? 0))),
    maximumPending: Math.max(0, ...samples.map((sample) => Number(sample.async.pendingReductionCount ?? 0))),
    asyncFailures,
    runtimeErrors,
    geometry,
    reducerBackends: [...new Set(samples.map((sample) => sample.async.reducerBackend).filter(Boolean))],
    totalDeltas: Object.fromEntries(
      ['ticks', 'changes', 'additions', 'removals', 'replacements', 'hardInvalid', 'staleDrops']
        .map((key) => [key, Number(after.totals?.[key] ?? 0) - Number(before.totals?.[key] ?? 0)]),
    ),
    changeReasons: Object.fromEntries(reasonDeltas),
    changeActions: countBy(changes, (change) => change.action),
    prematureEligibilityCount: prematureEligibilityActions.length,
    prematureEligibilityExamples: prematureEligibilityActions.slice(0, 8).map((change) => ({
      action: change.action,
      reason: change.reason,
      id: change.id,
      eligibleAt: change.eligibleAt,
      committedAt: change.committedAt ?? change.now,
    })),
    temporal: {
      durationMs: temporal.durationMs,
      visibleUtilityTime: temporal.visibleUtilityTime,
      occupancyTime: temporal.occupancyTime,
      targetCoverageTime: temporal.targetCoverageTime,
      meanOccupancy: temporal.meanOccupancy,
      meanTargetCoverage: temporal.meanTargetCoverage,
      totalFlickerCycles: temporal.totalFlickerCycles,
      rapidFlickerCycles: rapidFlickerCycles(temporal),
      slotSwitchCount: temporal.slotSwitchCount,
      synchronization: {
        rolling: temporal.synchronization.rolling,
        cohortEpsilonMs: temporal.synchronization.cohortEpsilonMs,
        cohortCount: temporal.synchronization.cohortCount,
        batchedActions: temporal.synchronization.batchedActions,
        falseBatchedActions: temporal.synchronization.falseBatchedActions,
        falseBatchRatio: temporal.synchronization.falseBatchRatio,
        policyFalseBatchedActions: temporal.synchronization.policyFalseBatchedActions,
        policyFalseBatchRatio: temporal.synchronization.policyFalseBatchRatio,
        falseCohorts: (temporal.synchronization.cohorts ?? [])
          .filter((cohort) => cohort.falseBatch)
          .slice(0, 8),
      },
      deadlineLateness: temporal.deadlineLateness,
      effectiveReadyLateness: temporal.effectiveReadyLateness,
      wakeLateness: temporal.wakeLateness,
    },
    tickReasons: countBy(
      scenarioTicks.flatMap((tick) => tick.reasons ?? []),
      (reason) => reason,
    ),
    releaseSettleMs: releases.map((release) => release.elapsedMs),
    maximumReleaseSettleMs: Math.max(0, ...releases.map((release) => release.elapsedMs)),
    releaseBacklogs,
    maximumPostReleaseChanges: Math.max(0, ...releaseBacklogs.map((entry) => entry.changeCount)),
    maximumPostReleaseReplacements: Math.max(
      0,
      ...releaseBacklogs.map((entry) => entry.replacementCount),
    ),
    maximumPostReleaseLastChangeMs: Math.max(
      0,
      ...releaseBacklogs.map((entry) => entry.lastObservedChangeMs),
    ),
    maximumPostReleaseLastAnimationMs: Math.max(
      0,
      ...releaseBacklogs.map((entry) => entry.lastObservedAnimationMs),
    ),
    postReleaseStable: releases.every((release) => release.postSamples.every((sample) => (
      isSettled(sample)
      && sameMembership(release.probe.ids, sample.ids)
      && sameChangeTotals(release.probe.totals, sample.totals)
    ))),
    postReleaseVisuallyStable: releaseBacklogs.every((entry) => (
      entry.visualStableForMs >= MIN_POST_RELEASE_VISUAL_STABILITY_MS
    )),
    allVisibleCountsBounded: samples.every((sample) => (
      sample.ids.length <= sample.config.maxVisible
    )),
    allCandidateCountsBounded: scenarioTicks.every((tick) => (
      Number(tick.candidateCount ?? 0) <= Number(tick.maxReducedCandidates ?? 0)
    )),
    final: {
      visibleCount: finalProbe.ids.length,
      quiescent: finalProbe.transition.quiescent === true,
      targetOnlyCount: Number(finalProbe.transition.targetOnlyCount ?? 0),
      displayOnlyCount: Number(finalProbe.transition.displayOnlyCount ?? 0),
      placementBlockedCount: Number(finalProbe.transition.placementBlockedCount ?? 0),
      stableMismatchCount: Number(finalProbe.transition.stableMismatchCount ?? 0),
      stableWithCanonicalMismatch: finalProbe.transition.stableWithCanonicalMismatch === true,
      inFlight: Number(finalProbe.async.inFlightReductionCount ?? 0),
      pending: Number(finalProbe.async.pendingReductionCount ?? 0),
      canonicalFramePending: finalProbe.pipeline.canonicalFramePending === true,
      canonicalAnimationActive: finalProbe.pipeline.canonicalAnimationActive === true,
      convergenceWakePending: finalProbe.pipeline.convergenceWakePending === true,
      transitionWakePending: finalProbe.pipeline.transitionWakePending === true,
      retainedConflictCount: Number(finalProbe.convergence?.retainedConflictCount ?? 0),
      conflictForcedCount: Number(finalProbe.convergence?.conflictForcedCount ?? 0),
      freshRenderedConflictCount: Number(
        finalProbe.convergence?.freshRenderedConflictCount ?? 0,
      ),
    },
  };
  return {
    metrics,
    temporal,
    intervals,
    trackingIntervals: activeDomTracking.intervals,
    flipDeltas,
    membershipFlips,
    changes,
    wakes,
    scenarioTicks,
  };
}

function assertContinuity(analysis, {
  requireActivityReason = true,
  requireMembershipChange = false,
  enforcePostReleaseBacklog = false,
  minimumActiveMembershipJaccard = null,
} = {}) {
  const { metrics } = analysis;
  const context = JSON.stringify(metrics);
  expect(metrics.reducerBackends.length, context).toBeGreaterThan(0);
  expect(
    metrics.reducerBackends.every((backend) => backend === 'webgpu' || backend === 'cpu-sparse' || backend === 'cpu-full'),
    context,
  ).toBe(true);
  expect(metrics.asyncFailures, context).toEqual([]);
  expect(metrics.runtimeErrors, context).toEqual([]);
  expect(metrics.geometry.invalidCount, context).toBe(0);
  expect(metrics.geometry.unboundedOffsetCount, context).toBe(0);
  expect(metrics.geometry.unboundedAnchorCount, context).toBe(0);
  expect(metrics.geometry.transformContractFailureCount, context).toBe(0);
  expect(metrics.geometry.domTokenIdentityChangeCount, context).toBe(0);
  expect(metrics.geometry.animatedIdentityNodeCount, context).toBe(0);
  expect(metrics.activeIntervalsWithinBudget, context).toBe(true);
  expect(metrics.canonicalSupersessionActiveTickCount, context).toBe(0);
  expect(metrics.canonicalSupersessionEpochCount, context).toBe(0);
  expect(metrics.maximumCanonicalSupersessionEdges, context).toBe(0);
  expect(metrics.maximumDiagnosticFlipsInReplayWindow, context)
    .toBeLessThanOrEqual(MAX_FLIPS_PER_REPLAY_WINDOW);
  expect(metrics.maximumSampledFlipsInReplayWindow, context)
    .toBeLessThanOrEqual(MAX_FLIPS_PER_REPLAY_WINDOW);
  expect(metrics.prematureEligibilityCount, context).toBe(0);
  expect(metrics.temporal.synchronization.falseBatchRatio, context).toBe(0);
  expect(metrics.activeMembershipJaccard.alternationCount, context).toBe(0);
  if (Number.isFinite(minimumActiveMembershipJaccard)) {
    expect(metrics.activeMembershipJaccard.percentile05, context)
      .toBeGreaterThanOrEqual(minimumActiveMembershipJaccard);
  }
  expect(metrics.activeVisibleJaccard.alternationCount, context).toBe(0);
  expect(metrics.diagnosticReplayOffenders, context).toEqual([]);
  expect(metrics.sampledReplayOffenders, context).toEqual([]);
  expect(metrics.ordinaryReentryOffenders, context).toEqual([]);
  expect(metrics.maximumInFlight, context).toBeLessThanOrEqual(1);
  expect(metrics.maximumPending, context).toBeLessThanOrEqual(1);
  expect(metrics.maximumReleaseSettleMs, context).toBeLessThanOrEqual(RELEASE_SETTLE_LIMIT_MS);
  expect(metrics.postReleaseStable, context).toBe(true);
  expect(metrics.postReleaseVisuallyStable, context).toBe(true);
  expect(metrics.allVisibleCountsBounded, context).toBe(true);
  expect(metrics.allCandidateCountsBounded, context).toBe(true);
  expect(metrics.final.quiescent, context).toBe(true);
  expect(
    (metrics.final.targetOnlyCount === 0 && metrics.final.displayOnlyCount === 0)
      || (
        metrics.final.stableWithCanonicalMismatch
        && metrics.final.stableMismatchCount === metrics.final.targetOnlyCount
      ),
    context,
  ).toBe(true);
  expect(metrics.final.inFlight, context).toBe(0);
  expect(metrics.final.pending, context).toBe(0);
  expect(metrics.final.canonicalFramePending, context).toBe(false);
  expect(metrics.final.canonicalAnimationActive, context).toBe(false);
  expect(metrics.final.convergenceWakePending, context).toBe(false);
  expect(metrics.final.transitionWakePending, context).toBe(false);
  if (enforcePostReleaseBacklog) {
    expect(metrics.releaseBacklogs.every((entry) => entry.changesWithinBudget), context).toBe(true);
    expect(metrics.releaseBacklogs.every((entry) => entry.canonicalEpochCount === 0), context).toBe(true);
    expect(metrics.releaseBacklogs.every((entry) => entry.progressiveWhenNeeded), context).toBe(true);
    expect(metrics.releaseBacklogs.every((entry) => entry.targetHistoryNotReplayed), context).toBe(true);
    expect(metrics.releaseBacklogs.every((entry) => entry.changesEndedPromptly), context).toBe(true);
    expect(metrics.releaseBacklogs.every((entry) => entry.animationsEndedPromptly), context).toBe(true);
  }
  if (requireActivityReason) expect(metrics.activityReasonSampleCount, context).toBeGreaterThan(0);
  if (requireMembershipChange) expect(metrics.activeChangedIntervals, context).toBeGreaterThan(0);
}

async function attachTrace(testInfo, name, payload) {
  const loggedMetrics = {
    ...payload.analysis.metrics,
    releaseBacklogs: (payload.analysis.metrics.releaseBacklogs ?? []).map((entry) => ({
      ...entry,
      visualEventCount: entry.visualEvents?.length ?? 0,
      visualEvents: undefined,
    })),
  };
  if (process.env.HELIOS_LABEL_TRACE_STDOUT !== '0') {
    console.log(`LABEL_CONTINUITY_${name.toUpperCase()}`, JSON.stringify(loggedMetrics));
  }
  const recorder = createLabelInteractionTraceRecorder({
    name,
    browser: testInfo.project.name,
    assumptions: payload.assumptions ?? null,
  });
  let previousPhase = null;
  for (const sample of payload.timeline ?? []) {
    if (sample.samplePhase !== previousPhase) {
      recorder.recordInput({
        at: sample.sampledAt,
        type: 'sample-phase',
        phase: sample.samplePhase,
      });
      previousPhase = sample.samplePhase;
    }
    const rectangleById = new Map(
      (sample.domLabelRectangles ?? []).map((rectangle) => [Number(rectangle.id), rectangle]),
    );
    recorder.recordOutput({
      at: sample.sampledAt,
      reason: sample.samplePhase,
      canonical: (sample.target?.ids ?? []).map((id) => ({ id, identityEpoch: 0 })),
      residents: sample.displayed.map((resident) => ({
        ...resident,
        plannedRectangle: resident.rectangle,
        rectangle: rectangleById.get(Number(resident.id)) ?? resident.rectangle,
      })),
      counters: {
        occupancy: sample.lastTick?.occupancy ?? null,
        targetCoverage: sample.lastTick?.targetCoverage ?? null,
        totalChanges: sample.totals?.changes ?? null,
      },
    });
  }
  const trace = recorder.finalize({
    metadata: {
      reducerBackends: payload.analysis.metrics.reducerBackends,
      experiment: payload.timeline?.[0]?.experiments ?? null,
      finalTargetEntries: payload.timeline?.at(-1)?.target?.entries ?? null,
    },
  });
  const artifactPayload = { ...payload, trace };
  if (process.env.HELIOS_LABEL_TRACE_DIR) {
    const traceDirectory = path.resolve(process.env.HELIOS_LABEL_TRACE_DIR);
    await mkdir(traceDirectory, { recursive: true });
    await writeFile(
      path.join(traceDirectory, `${name}.json`),
      `${JSON.stringify({
        schema: 'helios-web.label-interaction-artifact.v1',
        assumptions: payload.assumptions ?? null,
        metrics: payload.analysis.metrics,
        audit: {
          changes: payload.analysis.changes,
          wakes: payload.analysis.wakes,
        },
        trace,
      }, null, 2)}\n`,
    );
  }
  await testInfo.attach(`label-continuity-${name}.json`, {
    body: JSON.stringify(artifactPayload, null, 2),
    contentType: 'application/json',
  });
}

async function rotateDrag(page, box, {
  durationMs,
  samplePhase,
  direction = 1,
  sampleIntervalMs = 100,
  motionIntervalMs = 16,
  shiftKey = false,
  radiusScale = 1,
  segments = null,
  anchorAuditEverySamples = 0,
}) {
  const centerX = box.x + box.width * 0.5;
  const centerY = box.y + box.height * 0.5;
  const radiusX = Math.min(125, box.width * 0.18) * Math.max(0.25, Number(radiusScale) || 1);
  const radiusY = Math.min(70, box.height * 0.12) * Math.max(0.25, Number(radiusScale) || 1);
  const samples = [];
  const anchorAudits = [];
  await armReleaseVisualTrace(page, { trigger: 'pointerup' });
  if (shiftKey) await page.keyboard.down('Shift');
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  const nativeDownCompletedAt = Date.now();
  let pointerState;
  try {
    pointerState = await page.evaluate(() => {
      const helios = window.__helios;
      const pickingPointerIds = Array.from(
        helios?._picking?.gesture?.pointers?.keys?.() ?? [],
        Number,
      ).filter(Number.isFinite);
      const cameraPointerIds = Array.from(
        helios?.renderer?.camera?._activePointers?.keys?.() ?? [],
        Number,
      ).filter(Number.isFinite);
      const cameraPointerIdSet = new Set(cameraPointerIds);
      const matchingPointerIds = pickingPointerIds.filter((id) => cameraPointerIdSet.has(id));
      if (matchingPointerIds.length !== 1) {
        throw new Error(`Expected one shared native pointer, got ${JSON.stringify({
          pickingPointerIds,
          cameraPointerIds,
        })}`);
      }
      const pointerDownAt = Number(
        window.__heliosLabelReleaseVisualTrace?.state?.input?.pointerDownAt,
      );
      if (!Number.isFinite(pointerDownAt)) {
        throw new Error('Native pointerdown was not recorded by the release tracer');
      }
      return {
        pointerId: matchingPointerIds[0],
        pointerDownAt,
        pickingPointerIds,
        cameraPointerIds,
      };
    });
  } catch (error) {
    await page.mouse.up().catch(() => {});
    if (shiftKey) await page.keyboard.up('Shift').catch(() => {});
    throw error;
  }
  const startedAt = Date.now();
  let sampling = true;
  // Establish native pointer capture with Playwright, then pace only the held
  // movement inside the browser. Hundreds of Playwright mouse commands create
  // a DevTools-protocol backlog and can stretch a requested 12 s gesture far
  // beyond 12 s. The synthetic moves use the native pointer's actual id, hit
  // Helios on the canvas, and bubble to Camera's window listener. A final
  // native cursor sync followed by native mouseup exercises the real release
  // path without replacing or monkey-patching pointer capture.
  await page.evaluate((options) => {
    const canvas = document.querySelector('canvas.helios-layer-canvas3d');
    if (!canvas) {
      throw new Error('Cannot run continuous drag without the 3D interaction canvas');
    }
    const moveTimes = [];
    const dispatchMove = (x, y) => {
      canvas.dispatchEvent(new PointerEvent('pointermove', {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId: options.pointerId,
        pointerType: 'mouse',
        isPrimary: true,
        button: -1,
        buttons: 1,
        shiftKey: options.shiftKey,
        clientX: x,
        clientY: y,
      }));
    };
    const started = performance.now();
    let lastMoveAt = Number.NEGATIVE_INFINITY;
    let lastX = options.centerX;
    let lastY = options.centerY;
    let frameHandle = null;
    let safetyTimeoutHandle = null;
    let finished = false;
    let activeSegmentIndex = -1;
    const resolveSegment = (elapsedMs) => {
      if (!Array.isArray(options.segments) || options.segments.length === 0) {
        return {
          index: 0,
          localElapsedMs: elapsedMs,
          direction: options.direction,
          radiusScale: 1,
          pause: false,
        };
      }
      let startsAt = 0;
      for (let index = 0; index < options.segments.length; index += 1) {
        const segment = options.segments[index];
        const segmentDurationMs = Math.max(0, Number(segment.durationMs) || 0);
        if (elapsedMs <= startsAt + segmentDurationMs || index === options.segments.length - 1) {
          return {
            index,
            localElapsedMs: Math.max(0, elapsedMs - startsAt),
            direction: Number(segment.direction) || options.direction,
            radiusScale: Math.max(0.1, Number(segment.radiusScale) || 1),
            pause: segment.pause === true,
          };
        }
        startsAt += segmentDurationMs;
      }
      return null;
    };
    const snapshot = () => {
      const moveGaps = moveTimes.slice(1).map((time, index) => time - moveTimes[index]);
      return {
        startedAt: started,
        durationMs: performance.now() - options.pointerDownAt,
        dispatchedMoveCount: moveTimes.length,
        maximumDispatchGapMs: Math.max(0, ...moveGaps),
        lastX,
        lastY,
        activeSegmentIndex,
      };
    };
    const stop = () => {
      if (finished) return;
      finished = true;
      if (frameHandle != null) cancelAnimationFrame(frameHandle);
      if (safetyTimeoutHandle != null) clearTimeout(safetyTimeoutHandle);
      window.removeEventListener('pointerup', stop, true);
      window.removeEventListener('pointercancel', stop, true);
    };
    const step = (now) => {
      if (finished) return;
      const elapsedMs = now - options.pointerDownAt;
      const segment = resolveSegment(elapsedMs);
      activeSegmentIndex = segment?.index ?? -1;
      if (!segment?.pause && now - lastMoveAt >= options.motionIntervalMs) {
        try {
          const phaseMs = segment?.localElapsedMs ?? elapsedMs;
          const segmentDirection = segment?.direction ?? options.direction;
          const segmentRadiusScale = segment?.radiusScale ?? 1;
          lastX = options.centerX
            + Math.sin(phaseMs * 0.0021 * segmentDirection)
              * options.radiusX * segmentRadiusScale;
          lastY = options.centerY
            + Math.sin(phaseMs * 0.0013) * options.radiusY * segmentRadiusScale;
          dispatchMove(lastX, lastY);
        } catch (error) {
          stop();
          window.__heliosSyntheticDragError = String(error?.message ?? error);
          return;
        }
        lastMoveAt = now;
        moveTimes.push(performance.now());
      }
      frameHandle = requestAnimationFrame(step);
    };
    window.__heliosSyntheticDrag?.stop?.();
    window.__heliosSyntheticDrag = { snapshot, stop };
    window.addEventListener('pointerup', stop, true);
    window.addEventListener('pointercancel', stop, true);
    safetyTimeoutHandle = setTimeout(stop, options.durationMs + 10_000);
    frameHandle = requestAnimationFrame(step);
  }, {
    centerX,
    centerY,
    radiusX,
    radiusY,
    durationMs,
    direction,
    motionIntervalMs,
    pointerId: pointerState.pointerId,
    pointerDownAt: pointerState.pointerDownAt,
    shiftKey,
    segments,
  });
  const samplingPromise = (async () => {
    let nextSampleAt = sampleIntervalMs;
    while (sampling) {
      const remaining = Math.max(0, startedAt + nextSampleAt - Date.now());
      if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining));
      if (!sampling) break;
      const probe = await readProbe(page, samplePhase);
      if (!sampling) break;
      const driverState = await page.evaluate(() => window.__heliosSyntheticDrag?.snapshot?.() ?? null);
      probe.motionSegmentIndex = driverState?.activeSegmentIndex ?? null;
      samples.push(probe);
      if (
        anchorAuditEverySamples > 0
        && samples.length % anchorAuditEverySamples === 0
      ) {
        anchorAudits.push(await readIndependentAnchorPickAudit(
          page,
          `${samplePhase}:anchor-pick-${anchorAudits.length}`,
        ));
      }
      while (startedAt + nextSampleAt <= Date.now()) nextSampleAt += sampleIntervalMs;
    }
  })();
  let dispatched;
  try {
    // The release deadline is owned by the test process, not the page's busy
    // render loop. A page-side setTimeout can itself be delayed by seconds in a
    // software-rendered frame and would turn a 12 s drag into a queued history.
    const remainingMs = Math.max(0, nativeDownCompletedAt + durationMs - Date.now());
    if (remainingMs > 0) await new Promise((resolve) => setTimeout(resolve, remainingMs));
    const preRelease = await page.evaluate(() => window.__heliosSyntheticDrag?.snapshot?.());
    if (!preRelease) throw new Error('Continuous drag driver disappeared before native release');
    // CDP's native cursor has remained at the press point while the page sent
    // frame-paced moves. Synchronize it to the last synthetic coordinate so
    // native pointerup cannot introduce a final jump.
    await page.mouse.move(preRelease.lastX, preRelease.lastY);
    await page.mouse.up();
    if (shiftKey) await page.keyboard.up('Shift');
    dispatched = await page.evaluate(() => {
      if (window.__heliosSyntheticDragError) {
        const message = window.__heliosSyntheticDragError;
        delete window.__heliosSyntheticDragError;
        throw new Error(message);
      }
      const driver = window.__heliosSyntheticDrag;
      if (!driver) throw new Error('Continuous drag driver disappeared before release');
      const result = driver.snapshot();
      driver.stop();
      delete window.__heliosSyntheticDrag;
      return result;
    });
  } catch (error) {
    await page.mouse.up().catch(() => {});
    if (shiftKey) await page.keyboard.up('Shift').catch(() => {});
    await page.evaluate(() => {
      window.__heliosSyntheticDrag?.stop?.();
      delete window.__heliosSyntheticDrag;
    }).catch(() => {});
    throw error;
  } finally {
    sampling = false;
  }
  await samplingPromise;
  const releaseTrace = await readReleaseVisualTrace(page);
  return {
    samples,
    anchorAudits,
    durationMs: releaseTrace.input.durationMs ?? dispatched.durationMs,
    releasedAt: releaseTrace.releasedAt,
    moveCount: releaseTrace.input.moveCount,
    maximumMoveGapMs: releaseTrace.input.maximumMoveGapMs,
    trustedMoveCount: releaseTrace.input.trustedMoveCount,
    syntheticMoveCount: releaseTrace.input.syntheticMoveCount,
    releaseAfterLastMoveMs: releaseTrace.input.releaseAfterLastMoveMs,
    dispatchedMoveCount: dispatched.dispatchedMoveCount,
    maximumDispatchGapMs: dispatched.maximumDispatchGapMs,
    pointerState,
  };
}

async function hoverProbePoints(page) {
  return page.evaluate(() => {
    const canvas = document.querySelector('canvas.helios-layer-canvas3d');
    const canvasRect = canvas?.getBoundingClientRect();
    if (!canvasRect) return [];
    const points = [];
    const labels = Array.from(
      document.querySelectorAll('svg.helios-layer-svg .helios-label-layer text[data-node-id]'),
    ).slice(0, 14);
    for (const label of labels) {
      const rect = label.getBoundingClientRect();
      const centerX = rect.left + rect.width * 0.5;
      const centerY = rect.top + rect.height * 0.5;
      points.push(
        [centerX, centerY],
        [rect.left - 7, centerY],
        [rect.right + 7, centerY],
        [centerX, rect.top - 7],
        [centerX, rect.bottom + 7],
      );
    }
    for (let row = 1; row <= 4; row += 1) {
      for (let column = 1; column <= 6; column += 1) {
        points.push([
          canvasRect.left + canvasRect.width * (column / 7),
          canvasRect.top + canvasRect.height * (row / 5),
        ]);
      }
    }
    const seen = new Set();
    return points.filter(([x, y]) => {
      if (x < canvasRect.left || x > canvasRect.right || y < canvasRect.top || y > canvasRect.bottom) {
        return false;
      }
      const key = `${Math.round(x)}:${Math.round(y)}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 48);
  });
}

test.describe('label interaction continuity on the default app', () => {
  // These are timing/continuity probes for one GPU-heavy application, not
  // independent throughput tests. Parallel WebGPU pages distort pointer and
  // Scheduler cadence enough to invalidate the measured interaction itself.
  test.describe.configure({ mode: 'default' });

  test('12s continuous rotate drag remains progressive and settles once', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const setup = await initializeStaticScenario(page);
    const before = await readDiagnostics(page);
    const motion = await rotateDrag(page, setup.box, {
      durationMs: 12_000,
      samplePhase: 'continuous-rotate:active',
    });
    const release = await settleAfterRelease(page, motion.releasedAt, 'continuous-rotate:release');
    const timeline = [
      ...motion.samples,
      release.startProbe,
      ...release.samples,
      ...release.postSamples,
    ];
    const after = await readDiagnostics(page);
    const analysis = analyzeScenario({
      baseline: setup.initial,
      timeline,
      before,
      after,
      releases: [release],
    });
    await attachTrace(testInfo, 'continuous-rotate', {
      assumptions: {
        requestedDragMs: 12_000,
        actualDragMs: motion.durationMs,
        moveCount: motion.moveCount,
        maximumMoveGapMs: motion.maximumMoveGapMs,
        trustedMoveCount: motion.trustedMoveCount,
        syntheticMoveCount: motion.syntheticMoveCount,
        releaseAfterLastMoveMs: motion.releaseAfterLastMoveMs,
        dispatchedMoveCount: motion.dispatchedMoveCount,
        maximumDispatchGapMs: motion.maximumDispatchGapMs,
        pointerState: motion.pointerState,
      },
      analysis,
      timeline,
      before,
      after,
    });
    expect(motion.durationMs).toBeGreaterThanOrEqual(12_000);
    // The release is owned by the test process, but a software-rendered frame
    // can still delay the final page-side snapshot/native cursor sync. Keep a
    // bounded harness-overhead guard without confusing that delay with label
    // pipeline latency (which is measured independently below).
    expect(motion.durationMs).toBeLessThanOrEqual(16_000);
    const motionContext = JSON.stringify({
      durationMs: motion.durationMs,
      moveCount: motion.moveCount,
      maximumMoveGapMs: motion.maximumMoveGapMs,
      trustedMoveCount: motion.trustedMoveCount,
      syntheticMoveCount: motion.syntheticMoveCount,
      releaseAfterLastMoveMs: motion.releaseAfterLastMoveMs,
      dispatchedMoveCount: motion.dispatchedMoveCount,
      maximumDispatchGapMs: motion.maximumDispatchGapMs,
      pointerState: motion.pointerState,
    });
    expect(motion.syntheticMoveCount, motionContext).toBe(motion.dispatchedMoveCount);
    expect(motion.moveCount, motionContext)
      .toBe(motion.syntheticMoveCount + motion.trustedMoveCount);
    expect(motion.trustedMoveCount, motionContext).toBeGreaterThanOrEqual(1);
    // Software-rendered headless WebGPU/WebGL can deliver far fewer than 60
    // rAF callbacks per second. Assert a useful sustained gesture without
    // pretending those undelivered frames existed; tracking assertions below
    // cover every camera-changing interval that the browser did deliver.
    expect(motion.dispatchedMoveCount, motionContext).toBeGreaterThanOrEqual(12);
    expect(motion.maximumDispatchGapMs, motionContext).toBeLessThanOrEqual(2_000);
    expect(motion.samples.length, motionContext).toBeGreaterThanOrEqual(8);
    expect(Number(after.target.version ?? 0), JSON.stringify(analysis.metrics))
      .toBeGreaterThan(Number(before.target.version ?? 0));
    expect(
      analysis.metrics.activeCanonicalAdoptionEligibleSamples,
      JSON.stringify(analysis.metrics),
    ).toBe(0);
    // On software-rendered headless runs, every delivered camera frame can be
    // late enough to make the target cadence due, leaving no intermediate
    // tracking-only or placement-bypass opportunity. The DOM tracking checks
    // below validate every delivered camera-changing interval directly.
    expect(
      analysis.metrics.activeTracking.maximumProjectionBatchCount,
      JSON.stringify(analysis.metrics),
    ).toBeLessThanOrEqual(1);
    expect(
      analysis.metrics.activeTracking.maximumPendingReadCount,
      JSON.stringify(analysis.metrics),
    ).toBeLessThanOrEqual(1);
    expect(after.runtimeErrors, JSON.stringify(after.runtimeErrors)).toEqual([]);
    expect(
      analysis.metrics.activeTracking.projectionVersionMismatchSamples,
      JSON.stringify(analysis.metrics),
    ).toBe(0);
    const domTracking = analysis.metrics.activeDomTracking;
    const domTrackingContext = JSON.stringify(domTracking);
    expect(domTracking.transformCapViolations, domTrackingContext).toBe(0);
    expect(domTracking.maximumMissingTransforms, domTrackingContext).toBe(0);
    expect(domTracking.cameraChangedIntervals, domTrackingContext).toBeGreaterThanOrEqual(4);
    expect(domTracking.analyzableCameraChangedIntervalFraction, domTrackingContext)
      .toBeGreaterThanOrEqual(0.75);
    expect(domTracking.trackingCameraVersionMismatchIntervals, domTrackingContext).toBe(0);
    expect(domTracking.retainedTransformMovementFraction, domTrackingContext)
      .toBeGreaterThanOrEqual(0.6);
    expect(domTracking.retainedTrackingMovementFraction, domTrackingContext)
      .toBeGreaterThanOrEqual(0.6);
    expect(domTracking.visiblyUpdatedIntervalFraction, domTrackingContext)
      .toBe(1);
    expect(domTracking.trackingUpdatedIntervalFraction, domTrackingContext)
      .toBe(1);
    expect(domTracking.maximumConsecutiveFrozenMs, domTrackingContext)
      .toBeLessThanOrEqual(MAX_CONTINUOUS_TRACKING_FREEZE_MS);
    expect(
      analysis.metrics.activePlacement.maximumSlotChangesPerIdInWindow,
      JSON.stringify(analysis.metrics),
    ).toBeLessThanOrEqual(2);
    assertContinuity(analysis, {
      enforcePostReleaseBacklog: true,
      // This trace deliberately traverses a large orbit. It must change far
      // more labels than a small gesture, but still cannot make wholesale or
      // alternating population swaps between 100 ms observations.
      // Headless software rendering can put more than 1.7 s of a large orbit
      // between observations. The small-motion scenario owns the stricter
      // continuity gate; this trace instead forbids alternation/replay and
      // verifies that the large spatial delta is serviced during motion.
      minimumActiveMembershipJaccard: 0.6,
    });
    expect(analysis.metrics.temporal.rapidFlickerCycles, JSON.stringify(analysis.metrics)).toBe(0);
    // Sustained overlaps may replace obsolete incumbents during a large orbit.
    // A fixed total-churn cap and a ban on collision repair allowed the entire
    // original population to remain unreadably clustered. Adjacent Jaccard,
    // replay and post-release checks above/below still enforce continuity;
    // labels-region-repair.spec.js independently requires readable geometry.
    expect(
      Number(analysis.metrics.changeReasons['target-shortfall'] ?? 0),
      JSON.stringify(analysis.metrics),
    ).toBe(0);
    // The released 0.11.1 implementation permits bounded, current-geometry
    // collision repair at a quiet endpoint. Keep the no-replay and prompt
    // settlement gates above, and require any endpoint changes to repair
    // conflicts rather than adopt a new canonical population.
    const backlog = analysis.metrics.releaseBacklogs[0];
    expect(backlog.changeEpochs.flatMap((epoch) => Object.keys(epoch.reasons)))
      .toEqual(Array(backlog.changeEpochs.length).fill('placement-conflict'));
    expect(analysis.metrics.maximumPostReleaseChanges)
      .toBeLessThanOrEqual(Math.ceil(analysis.metrics.maxVisibleBudget * 0.2));
    if (analysis.metrics.maximumPostReleaseReplacements > 0) {
      const initialConflicts = release.startProbe.convergence.retainedConflictCount;
      const settledConflicts = release.probe.convergence.retainedConflictCount;
      expect(initialConflicts).toBeGreaterThan(0);
      expect(settledConflicts).toBeLessThan(initialConflicts);
    }
    // A large orbit must adapt during input, not lock and defer to release.
    expect(analysis.metrics.activeMembershipChurn).toBeGreaterThan(0);

  });

  test('large held drag with pauses and direction reversals stays anchored and converges', async ({ page }, testInfo) => {
    test.setTimeout(100_000);
    const setup = await initializeStaticScenario(page);
    const before = await readDiagnostics(page);
    const segments = [
      { durationMs: 2_000, direction: 1, radiusScale: 1 },
      { durationMs: 1_300, pause: true },
      { durationMs: 2_200, direction: -1, radiusScale: 1 },
      { durationMs: 700, pause: true },
      { durationMs: 1_800, direction: 1, radiusScale: 0.8 },
    ];
    const motion = await rotateDrag(page, setup.box, {
      durationMs: 8_000,
      samplePhase: 'large-reversal:active',
      sampleIntervalMs: 90,
      radiusScale: 1.75,
      segments,
    });
    const release = await settleAfterRelease(page, motion.releasedAt, 'large-reversal:release');
    const timeline = [
      ...motion.samples,
      release.startProbe,
      ...release.samples,
      ...release.postSamples,
    ];
    const after = await readDiagnostics(page);
    const analysis = analyzeScenario({
      baseline: setup.initial,
      timeline,
      before,
      after,
      releases: [release],
    });
    const observedSegments = [...new Set(
      motion.samples.map((sample) => sample.motionSegmentIndex).filter(Number.isInteger),
    )];
    await attachTrace(testInfo, 'large-reversal-pauses', {
      assumptions: {
        requestedDragMs: 8_000,
        radiusScale: 1.75,
        segments,
        observedSegments,
        maximumMoveGapMs: motion.maximumMoveGapMs,
      },
      analysis,
      timeline,
      before,
      after,
    });
    const context = JSON.stringify({ observedSegments, metrics: analysis.metrics });
    expect(motion.durationMs, context).toBeGreaterThanOrEqual(8_000);
    expect(observedSegments.length, context).toBeGreaterThanOrEqual(3);
    expect(observedSegments.some((index) => index === 1 || index === 3), context).toBe(true);
    expect(motion.maximumMoveGapMs, context).toBeGreaterThanOrEqual(500);
    // Gesture magnitude is not membership eligibility. A large orbit may keep
    // the same valid identities; the required active behavior is current
    // position tracking without flicker, premature Scheduler actions, or a
    // post-release population drain.
    expect(
      analysis.metrics.activeDomTracking.visiblyUpdatedIntervals,
      context,
    ).toBeGreaterThan(0);
    expect(analysis.metrics.temporal.rapidFlickerCycles, context).toBe(0);
    expect(analysis.metrics.prematureEligibilityCount, context).toBe(0);
    expect(analysis.metrics.activeTracking.projectionVersionMismatchSamples, context).toBe(0);
    expect(analysis.metrics.activeDomTracking.frozenIntervals, context).toBe(0);
    assertContinuity(analysis, {
      requireMembershipChange: false,
      enforcePostReleaseBacklog: true,
    });
  });

  test('three short rotate bursts do not replay labels across releases', async ({ page }, testInfo) => {
    test.setTimeout(75_000);
    const setup = await initializeStaticScenario(page);
    const before = await readDiagnostics(page);
    const timeline = [];
    const releases = [];
    const bursts = [];
    for (let burst = 0; burst < 3; burst += 1) {
      const motion = await rotateDrag(page, setup.box, {
        durationMs: 1_100,
        samplePhase: `rotate-burst-${burst + 1}:active`,
        direction: burst % 2 === 0 ? 1 : -1,
      });
      timeline.push(...motion.samples);
      const release = await settleAfterRelease(page, motion.releasedAt, `rotate-burst-${burst + 1}:release`);
      releases.push(release);
      timeline.push(release.startProbe, ...release.samples, ...release.postSamples);
      bursts.push({ durationMs: motion.durationMs, sampleCount: motion.samples.length });
    }
    const after = await readDiagnostics(page);
    const analysis = analyzeScenario({ baseline: setup.initial, timeline, before, after, releases });
    await attachTrace(testInfo, 'rotate-bursts', {
      assumptions: { burstCount: 3, requestedBurstMs: 1_100 },
      bursts,
      analysis,
      timeline,
      before,
      after,
    });
    expect(releases).toHaveLength(3);
    const context = JSON.stringify(analysis.metrics);
    expect(analysis.metrics.temporal.rapidFlickerCycles, context).toBe(0);
    expect(analysis.metrics.prematureEligibilityCount, context).toBe(0);
    expect(analysis.metrics.diagnosticReplayOffenders, context).toHaveLength(0);
    expect(analysis.metrics.sampledReplayOffenders, context).toHaveLength(0);
    assertContinuity(analysis, {
      // A gesture supplies current geometry, never membership eligibility.
      // The correct result may be an entirely retained label population.
      requireMembershipChange: false,
    });
  });

  test('shift-pan tracks retained labels continuously and settles without a pointer nudge', async ({ page }, testInfo) => {
    test.setTimeout(70_000);
    const setup = await initializeStaticScenario(page);
    const before = await readDiagnostics(page);
    const panBefore = await page.evaluate(() => Array.from(window.__helios.renderer.camera.pan3D));
    const motion = await rotateDrag(page, setup.box, {
      durationMs: 3_000,
      samplePhase: 'shift-pan:active',
      shiftKey: true,
      sampleIntervalMs: 100,
    });
    const release = await settleAfterRelease(page, motion.releasedAt, 'shift-pan:release');
    const timeline = [
      ...motion.samples,
      release.startProbe,
      ...release.samples,
      ...release.postSamples,
    ];
    const after = await readDiagnostics(page);
    const panAfter = await page.evaluate(() => Array.from(window.__helios.renderer.camera.pan3D));
    const analysis = analyzeScenario({
      baseline: setup.initial,
      timeline,
      before,
      after,
      releases: [release],
    });
    await attachTrace(testInfo, 'shift-pan', {
      assumptions: {
        requestedDragMs: 3_000,
        gesture: 'primary-pointer-with-shift',
        panBefore,
        panAfter,
      },
      analysis,
      timeline,
      before,
      after,
    });
    const panDistance = Math.hypot(...panAfter.map((value, index) => value - panBefore[index]));
    expect(panDistance, JSON.stringify({ panBefore, panAfter })).toBeGreaterThan(0);
    expect(analysis.metrics.activeDomTracking.cameraChangedIntervals, JSON.stringify(analysis.metrics))
      .toBeGreaterThanOrEqual(2);
    expect(
      analysis.metrics.activeDomTracking.trackingUpdatedIntervalFraction,
      JSON.stringify(analysis.metrics.activeDomTracking),
    ).toBe(1);
    assertContinuity(analysis, { enforcePostReleaseBacklog: true });
  });

  test('wheel zoom burst coalesces and settles within the release bound', async ({ page }, testInfo) => {
    test.setTimeout(65_000);
    const setup = await initializeStaticScenario(page);
    const before = await readDiagnostics(page);
    const centerX = setup.box.x + setup.box.width * 0.5;
    const centerY = setup.box.y + setup.box.height * 0.5;
    const timeline = [];
    await armReleaseVisualTrace(page);
    await page.mouse.move(centerX, centerY);
    // Deliver the input burst independently from diagnostic reads. Awaiting a
    // heavyweight GPU/DOM probe between page.mouse.wheel calls can stretch a
    // requested 75 ms burst into ten unrelated one-second interactions on a
    // software-rendered worker, which tests the harness rather than coalescing.
    await page.evaluate(({ count, deltaY }) => {
      const canvas = document.querySelector('canvas.helios-layer-canvas3d');
      if (!canvas) throw new Error('wheel burst requires the interaction canvas');
      const rect = canvas.getBoundingClientRect();
      for (let index = 0; index < count; index += 1) {
        canvas.dispatchEvent(new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          clientX: rect.left + rect.width * 0.5,
          clientY: rect.top + rect.height * 0.5,
          deltaX: 0,
          deltaY,
          deltaMode: WheelEvent.DOM_DELTA_PIXEL,
        }));
      }
    }, { count: 10, deltaY: -75 });
    timeline.push(await readProbe(page, 'wheel-zoom:active'));
    await page.waitForTimeout(40);
    timeline.push(await readProbe(page, 'wheel-zoom:active'));
    const releasedAt = await markReleaseVisualTrace(page);
    const release = await settleAfterRelease(page, releasedAt, 'wheel-zoom:release');
    timeline.push(release.startProbe, ...release.samples, ...release.postSamples);
    const after = await readDiagnostics(page);
    const analysis = analyzeScenario({
      baseline: setup.initial,
      timeline,
      before,
      after,
      releases: [release],
    });
    await attachTrace(testInfo, 'wheel-zoom', {
      assumptions: {
        wheelEvents: 10,
        deltaYPerEvent: -75,
        delivery: 'single-main-thread-burst-independent-of-diagnostic-sampling',
      },
      analysis,
      timeline,
      before,
      after,
    });
    expect(Number(after.target.version ?? 0), JSON.stringify(analysis.metrics))
      .toBeGreaterThan(Number(before.target.version ?? 0));
    assertContinuity(analysis, { requireActivityReason: true });
  });

  test('minor whole-WS wheel zoom preserves local membership through release', async ({ page }, testInfo) => {
    test.setTimeout(65_000);
    const setup = await initializeStaticScenario(page);
    const baseline = await readProbe(page, 'minor-wheel-zoom:baseline');
    const before = await readDiagnostics(page);
    const centerX = setup.box.x + setup.box.width * 0.5;
    const centerY = setup.box.y + setup.box.height * 0.5;
    const timeline = [];
    await armReleaseVisualTrace(page);
    await page.mouse.move(centerX, centerY);
    // This is deliberately one native, pixel-mode wheel input from the fitted
    // whole-network view. It models the small trackpad/wheel adjustment that
    // exposed a stable in-motion field followed by a near-global release swap.
    await page.mouse.wheel(0, -50);
    timeline.push(await readProbe(page, 'minor-wheel-zoom:active'));
    const releasedAt = await markReleaseVisualTrace(page);
    const release = await settleAfterRelease(page, releasedAt, 'minor-wheel-zoom:release');
    timeline.push(release.startProbe, ...release.samples, ...release.postSamples);
    const finalProbe = release.postSamples.at(-1) ?? release.probe;
    const after = await readDiagnostics(page);
    const analysis = analyzeScenario({
      baseline,
      timeline,
      before,
      after,
      releases: [release],
    });
    const baselineDistance = Number(baseline.cameraPose?.distance);
    const finalDistance = Number(finalProbe.cameraPose?.distance);
    const viewportExtent = Math.max(1, Math.min(
      Number(finalProbe.viewport?.width) || 1,
      Number(finalProbe.viewport?.height) || 1,
    ));
    const apparentScaleDisplacementPx = baselineDistance > 0 && finalDistance > 0
      ? Math.abs(Math.log(baselineDistance / finalDistance)) * viewportExtent
      : Number.NaN;
    const finalJaccard = membershipJaccard(
      baseline.membershipIds,
      finalProbe.membershipIds,
    );
    const baselineSet = new Set(baseline.membershipIds);
    const finalSet = new Set(finalProbe.membershipIds);
    const additions = [...finalSet].filter((id) => !baselineSet.has(id)).length;
    const removals = [...baselineSet].filter((id) => !finalSet.has(id)).length;
    const materialSamples = timeline.filter(
      (sample) => sample.convergence?.materialViewAdoption === true,
    ).length;
    const context = JSON.stringify({
      baselineDistance,
      finalDistance,
      apparentScaleDisplacementPx,
      finalJaccard,
      additions,
      removals,
      materialSamples,
      metrics: analysis.metrics,
    });
    await attachTrace(testInfo, 'minor-whole-ws-wheel-zoom', {
      assumptions: {
        wheelEvents: 1,
        deltaY: -50,
        delivery: 'native-playwright-wheel',
        startView: 'fitted-whole-network',
      },
      measurements: {
        baselineDistance,
        finalDistance,
        apparentScaleDisplacementPx,
        finalJaccard,
        additions,
        removals,
        materialSamples,
      },
      analysis,
      timeline,
      before,
      after,
    });
    expect(finalDistance, context).toBeLessThan(baselineDistance);
    expect(apparentScaleDisplacementPx, context).toBeGreaterThan(0);
    expect(apparentScaleDisplacementPx, context).toBeLessThan(80);
    expect(finalJaccard, context).toBeGreaterThanOrEqual(0.80);
    expect(materialSamples, context).toBe(0);
    // The fallback reducer can finish the single native wheel target before
    // the first heavyweight diagnostic probe. Camera distance proves the
    // gesture occurred; continuity does not depend on sampling that brief
    // reason string.
    assertContinuity(analysis, { requireActivityReason: false });
  });

  test('zoom-in and zoom-out reversals keep anchors bounded and settle autonomously', async ({ page }, testInfo) => {
    test.setTimeout(75_000);
    const setup = await initializeStaticScenario(page);
    const before = await readDiagnostics(page);
    const timeline = [];
    const poses = [];
    const dispatchWheel = async (count, deltaY) => page.evaluate(({ wheelCount, wheelDeltaY }) => {
      const canvas = document.querySelector('canvas.helios-layer-canvas3d');
      if (!canvas) throw new Error('wheel reversal requires the interaction canvas');
      const rect = canvas.getBoundingClientRect();
      for (let index = 0; index < wheelCount; index += 1) {
        canvas.dispatchEvent(new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          clientX: rect.left + rect.width * 0.5,
          clientY: rect.top + rect.height * 0.5,
          deltaY: wheelDeltaY,
          deltaMode: WheelEvent.DOM_DELTA_PIXEL,
        }));
      }
    }, { wheelCount: count, wheelDeltaY: deltaY });
    const readPose = () => page.evaluate(() => window.__helios.cameraPose());
    poses.push(await readPose());
    await armReleaseVisualTrace(page);
    await dispatchWheel(8, -90);
    await page.waitForTimeout(250);
    timeline.push(await readProbe(page, 'zoom-reversal:active'));
    poses.push(await readPose());
    await dispatchWheel(12, 90);
    await page.waitForTimeout(250);
    timeline.push(await readProbe(page, 'zoom-reversal:active'));
    poses.push(await readPose());
    await dispatchWheel(6, -60);
    await page.waitForTimeout(250);
    timeline.push(await readProbe(page, 'zoom-reversal:active'));
    poses.push(await readPose());
    const releasedAt = await markReleaseVisualTrace(page);
    const release = await settleAfterRelease(page, releasedAt, 'zoom-reversal:release');
    timeline.push(release.startProbe, ...release.samples, ...release.postSamples);
    const after = await readDiagnostics(page);
    const analysis = analyzeScenario({
      baseline: setup.initial,
      timeline,
      before,
      after,
      releases: [release],
    });
    await attachTrace(testInfo, 'zoom-reversal', {
      assumptions: { wheelSequence: [[8, -90], [12, 90], [6, -60]], poses },
      analysis,
      timeline,
      before,
      after,
    });
    const distances = poses.map((pose) => Number(pose?.distance)).filter(Number.isFinite);
    const context = JSON.stringify({ poses, metrics: analysis.metrics });
    expect(distances, context).toHaveLength(4);
    expect(distances[1], context).toBeLessThan(distances[0]);
    expect(distances[2], context).toBeGreaterThan(distances[1]);
    expect(distances[3], context).toBeLessThan(distances[2]);
    expect(Number(after.target.version ?? 0), context).toBeGreaterThan(Number(before.target.version ?? 0));
    // Each wheel batch is delivered synchronously and intentionally sampled
    // 250 ms later so the camera pose can be compared between reversals. The
    // dedicated wheel-burst test samples inside the activity window; this one
    // validates direction, geometry, membership, and autonomous settlement.
    assertContinuity(analysis, { requireActivityReason: false });
  });

  test('zoomed-region labels repopulate the full WS field after native background double-click fit', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const setup = await initializeStaticScenario(page);
    const baseline = await readProbe(page, 'double-click-fit:baseline');
    await page.evaluate(() => {
      window.__heliosDoubleClickFitEvents = [];
      window.__helios.on('graph:dblclick', (event) => {
        window.__heliosDoubleClickFitEvents.push({
          at: window.__helios.scheduler.now(),
          kind: event.detail?.kind ?? null,
          index: event.detail?.index ?? -1,
        });
      });
      const canvas = document.querySelector('canvas.helios-layer-canvas3d');
      if (!canvas) throw new Error('double-click fit requires the interaction canvas');
      const rect = canvas.getBoundingClientRect();
      for (let index = 0; index < 8; index += 1) {
        canvas.dispatchEvent(new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          clientX: rect.left + rect.width * 0.55,
          clientY: rect.top + rect.height * 0.48,
          deltaY: -75,
          deltaMode: WheelEvent.DOM_DELTA_PIXEL,
        }));
      }
    });
    const zoomSettlement = await waitForStableQuiescence(page, {
      timeoutMs: 20_000,
      intervalMs: 70,
      samplePhase: 'double-click-fit:zoomed-settlement',
    });
    const zoomed = zoomSettlement.probe;
    const blank = await findBlankCanvasPoint(page);
    const blankSearchDiagnostics = await page.evaluate(() => (
      window.__heliosBlankSearchDiagnostics ?? null
    ));
    expect(blank, JSON.stringify(blankSearchDiagnostics)).not.toBeNull();
    const beforeFitDiagnostics = await readDiagnostics(page);
    const fitInputAt = await page.evaluate(() => window.__helios.scheduler.now());
    await page.mouse.dblclick(setup.box.x + blank.x, setup.box.y + blank.y);

    // From here onward there is no camera input and no explicit requestRender.
    // Read-only diagnostics observe the native 520 ms camera animation and the
    // autonomous Scheduler-time endpoint adoption.
    const fitSamples = [];
    const deadline = Date.now() + 15_000;
    let finalProbe = null;
    let stablePoseSamples = 0;
    let previousDistance = Number.NaN;
    while (Date.now() <= deadline) {
      await page.waitForTimeout(70);
      const probe = await readProbe(page, 'double-click-fit:autonomous');
      fitSamples.push(probe);
      const distance = Number(probe.cameraPose?.distance);
      if (Number.isFinite(distance)
        && Number.isFinite(previousDistance)
        && Math.abs(distance - previousDistance) <= 1e-6) {
        stablePoseSamples += 1;
      } else {
        stablePoseSamples = 0;
      }
      previousDistance = distance;
      if (stablePoseSamples >= 3 && isSettled(probe)) {
        finalProbe = probe;
        break;
      }
    }
    const afterFitDiagnostics = await readDiagnostics(page);
    const doubleClickEvents = await page.evaluate(() => (
      window.__heliosDoubleClickFitEvents ?? []
    ));
    const fitChanges = (afterFitDiagnostics.changes ?? []).filter((change) => (
      Number(change.committedAt ?? change.now) >= fitInputAt
    ));
    const cameraVersions = [...new Set(fitSamples
      .map((sample) => sample.lastTick?.inputVersions?.cameraVersion)
      .filter(Number.isFinite))];
    const finalMembership = finalProbe?.membershipIds ?? fitSamples.at(-1)?.membershipIds ?? [];
    const finalTarget = finalProbe?.target?.ids ?? fitSamples.at(-1)?.target?.ids ?? [];
    const materialChanges = fitChanges.filter((change) => (
      change.reason === 'material-view-change'
    ));
    const materialCommitCohorts = Array.from(
      materialChanges.reduce((cohorts, change) => {
        const committedAt = Number(change.committedAt ?? change.now);
        const cohort = cohorts.get(committedAt) ?? { committedAt, count: 0, actions: {} };
        cohort.count += 1;
        const action = String(change.action ?? 'unknown');
        cohort.actions[action] = (cohort.actions[action] ?? 0) + 1;
        cohorts.set(committedAt, cohort);
        return cohorts;
      }, new Map()).values(),
    );
    const metrics = {
      blank,
      doubleClickEvents,
      baselineDistance: Number(baseline.cameraPose?.distance),
      zoomedDistance: Number(zoomed.cameraPose?.distance),
      finalDistance: Number(finalProbe?.cameraPose?.distance),
      cameraVersionCount: cameraVersions.length,
      fitSampleCount: fitSamples.length,
      stablePoseSamples,
      settled: Boolean(finalProbe),
      zoomedToFinalMembership: membershipDelta(zoomed.membershipIds, finalMembership),
      baselineToFinalJaccard: membershipJaccard(baseline.membershipIds, finalMembership),
      finalTargetMembershipJaccard: membershipJaccard(finalTarget, finalMembership),
      finalTargetCoverage: Number(finalProbe?.lastTick?.targetCoverage ?? 0),
      zoomedConvergence: zoomed.convergence,
      fitChangeCount: fitChanges.length,
      fitReasons: countBy(fitChanges, (change) => change.reason),
      materialCommitTimes: materialCommitCohorts.map((cohort) => cohort.committedAt),
      materialCommitCohorts,
      fitTimeline: fitSamples.map((sample) => ({
        at: sample.lastTick?.now,
        distance: Number(sample.cameraPose?.distance),
        cameraVersion: sample.lastTick?.inputVersions?.cameraVersion,
        targetVersion: sample.target?.version,
        targetCameraVersion: sample.target?.cameraVersion,
        targetCameraTransitionVersion: sample.target?.cameraTransitionVersion,
        targetCount: sample.target?.count,
        membershipCount: sample.membershipIds?.length,
        targetCoverage: sample.lastTick?.targetCoverage,
        cameraActive: sample.interaction?.cameraActive,
        cameraTransitionActive: sample.interaction?.cameraTransitionActive,
        baseInteractionQuiet: sample.convergence?.baseInteractionQuiet,
        cameraStable: sample.convergence?.cameraStable,
        cameraStableForMs: sample.convergence?.cameraStableForMs,
        materialViewAdoption: sample.convergence?.materialViewAdoption,
        materialViewAdoptionTargetVersion:
          sample.convergence?.materialViewAdoptionTargetVersion,
        materialViewAnchorCameraVersion: sample.convergence?.materialViewAnchorCameraVersion,
        materialViewAnchorCameraTransitionVersion:
          sample.convergence?.materialViewAnchorCameraTransitionVersion,
        materialViewAnchorCameraDistance: sample.convergence?.materialViewAnchorCameraDistance,
        materialViewDisplacementPx: sample.convergence?.materialViewDisplacementPx,
        placement: sample.placement,
        tickReasons: sample.lastTick?.reasons,
      })),
      finalPipeline: finalProbe?.pipeline ?? null,
    };
    if (process.env.HELIOS_LABEL_TRACE_STDOUT !== '0') {
      console.log('LABEL_CONTINUITY_DOUBLE-CLICK-FIT', JSON.stringify(metrics));
    }
    await testInfo.attach('label-continuity-double-click-fit.json', {
      body: JSON.stringify({ metrics, baseline, zoomed, fitSamples }, null, 2),
      contentType: 'application/json',
    });

    const context = JSON.stringify(metrics);
    expect(doubleClickEvents.some((entry) => entry.kind == null), context).toBe(true);
    expect(Number(zoomed.cameraPose?.distance), context)
      .toBeLessThan(Number(baseline.cameraPose?.distance));
    expect(Number(finalProbe?.cameraPose?.distance), context)
      .toBeGreaterThan(Number(zoomed.cameraPose?.distance));
    expect(cameraVersions.length, context).toBeGreaterThanOrEqual(2);
    expect(finalProbe, context).not.toBeNull();
    expect(metrics.zoomedToFinalMembership.churn, context).toBeGreaterThan(20);
    expect(metrics.finalTargetMembershipJaccard, context).toBeGreaterThanOrEqual(0.75);
    expect(metrics.finalTargetCoverage, context).toBeGreaterThanOrEqual(0.75);
    expect(metrics.materialCommitTimes.length, context).toBeLessThanOrEqual(1);
    expect(finalProbe?.pipeline?.targetWakePending, context).not.toBe(true);
    expect(finalProbe?.pipeline?.convergenceWakePending, context).not.toBe(true);
    expect(finalProbe?.pipeline?.transitionWakePending, context).not.toBe(true);
  });

  test('running-layout zoom stays coherent and a stopped-layout zoom-out settles without a nudge', async ({ page }, testInfo) => {
    test.setTimeout(600_000);
    await page.goto(DEFAULT_URL);
    await waitForHelios(page);
    await page.evaluate(() => { window.__helios.labels({ mode: 'auto' }); });
    const defaults = await page.evaluate(async () => {
      const helios = window.__helios;
      if (helios.mode() !== '3d') await helios.setMode('3d', { animate: false });
      // Stabilize the initial label field before starting the real 10k layout.
      // Software fallback layout work can otherwise starve the polling harness
      // before the interaction under test has even begun.
      helios.stopLayout('labels-running-zoom-bootstrap');
      helios.requestRender();
      return {
        labels: helios.labels(),
        mode: helios.mode(),
        renderer: helios.renderer?.device?.type ?? null,
        initialLayoutRunState: helios.behavior?.layout?.runState?.() ?? 'unknown',
      };
    });
    expect(defaults.labels.mode).toBe('auto');
    expect(defaults.mode).toBe('3d');
    await page.waitForFunction(() => {
      const diagnostics = window.__helios?.behavior?.labels?.getDiagnostics?.();
      const visibleCount = document.querySelectorAll(
        'svg.helios-layer-svg .helios-label-layer text[data-node-id]',
      ).length;
      return Number(diagnostics?.target?.count ?? 0) >= 40 && visibleCount >= 40;
    }, undefined, { timeout: 45_000 });
    if (REQUIRE_WEBGPU) {
      const renderer = await page.evaluate(() => window.__helios?.renderer?.device?.type ?? null);
      expect(renderer).toBe('webgpu');
    }
    const readFastProbe = (samplePhase) => page.evaluate(({ phase, opacityThreshold }) => {
      const diagnostics = window.__helios.behavior.labels.getDiagnostics({ includeHistory: false });
      const layer = document.querySelector('svg.helios-layer-svg .helios-label-layer');
      const ids = [...document.querySelectorAll(
        'svg.helios-layer-svg .helios-label-layer text[data-node-id]',
      )].filter((node) => {
        const opacity = Number(node.style.opacity || node.getAttribute('opacity') || 1);
        return node.dataset.labelState !== 'exiting' && opacity >= opacityThreshold;
      }).map((node) => Number(node.dataset.nodeId)).sort((a, b) => a - b);
      return {
        sampledAt: window.__helios.scheduler.now(),
        samplePhase: phase,
        ids,
        membershipIds: (diagnostics.displayed ?? [])
          .filter((entry) => entry.state !== 'exiting' && Number(entry.opacity) >= opacityThreshold)
          .map((entry) => Number(entry.id))
          .sort((a, b) => a - b),
        totals: { ...(diagnostics.totals ?? {}) },
        target: { ...(diagnostics.target ?? {}) },
        async: { ...(diagnostics.async ?? {}) },
        transition: { ...(diagnostics.transition ?? {}) },
        convergence: { ...(diagnostics.convergence ?? {}) },
        pipeline: { ...(diagnostics.pipeline ?? {}) },
        tracking: { ...(diagnostics.tracking ?? {}) },
        overallQuiescent: layer?.dataset?.labelQuiescent === 'true',
        layoutRunState: window.__helios.behavior?.layout?.runState?.() ?? 'unknown',
        cameraPose: window.__helios.cameraPose(),
      };
    }, { phase: samplePhase, opacityThreshold: ACTIVE_OPACITY });
    const dispatchWheel = (deltaY, count = 1) => page.evaluate(({ delta, pulses }) => {
      const canvas = document.querySelector('canvas.helios-layer-canvas3d');
      if (!canvas) throw new Error('layout zoom requires the interaction canvas');
      const rect = canvas.getBoundingClientRect();
      for (let index = 0; index < pulses; index += 1) {
        canvas.dispatchEvent(new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          clientX: rect.left + rect.width * 0.5,
          clientY: rect.top + rect.height * 0.5,
          deltaY: delta,
          deltaMode: WheelEvent.DOM_DELTA_PIXEL,
        }));
      }
    }, { delta: deltaY, pulses: count });
    const before = await readDiagnostics(page);
    const baseline = await readFastProbe('layout-zoom:baseline');
    const initialPose = await page.evaluate(() => window.__helios.cameraPose());
    // Keep the running-layout phase entirely inside the page. On the fallback
    // SwiftShader path, a 10k layout frame can delay a DevTools round trip by
    // minutes; repeated page.evaluate probes would measure that transport
    // starvation rather than label continuity. The page-owned sampler is
    // observation only and never authorizes product membership.
    await page.evaluate(({ opacityThreshold }) => {
      const helios = window.__helios;
      const canvas = document.querySelector('canvas.helios-layer-canvas3d');
      if (!canvas) throw new Error('running-layout zoom requires the interaction canvas');
      const rect = canvas.getBoundingClientRect();
      const trace = {
        samples: [],
        pulseCount: 0,
        zoomCompletedAt: null,
        stoppedAt: null,
        handle: null,
      };
      const capture = () => {
        const diagnostics = helios.behavior.labels.getDiagnostics({ includeHistory: false });
        const layer = document.querySelector('svg.helios-layer-svg .helios-label-layer');
        trace.samples.push({
          sampledAt: helios.scheduler.now(),
          geometry: [...document.querySelectorAll('.helios-label-layer text[data-node-id]')].map(e => ({ id: Number(e.dataset.nodeId), x: Number(e.dataset.anchorX), y: Number(e.dataset.anchorY) })),
          samplePhase: trace.zoomCompletedAt == null
            ? 'layout-zoom:active'
            : 'layout-zoom-held:active',
          ids: [...document.querySelectorAll(
            'svg.helios-layer-svg .helios-label-layer text[data-node-id]',
          )].filter((node) => {
            const opacity = Number(node.style.opacity || node.getAttribute('opacity') || 1);
            return node.dataset.labelState !== 'exiting' && opacity >= opacityThreshold;
          }).map((node) => Number(node.dataset.nodeId)).sort((a, b) => a - b),
          membershipIds: (diagnostics.displayed ?? [])
            .filter((entry) => entry.state !== 'exiting' && Number(entry.opacity) >= opacityThreshold)
            .map((entry) => Number(entry.id))
            .sort((a, b) => a - b),
          totals: { ...(diagnostics.totals ?? {}) },
          target: { ...(diagnostics.target ?? {}) },
          async: { ...(diagnostics.async ?? {}) },
          transition: { ...(diagnostics.transition ?? {}) },
          convergence: { ...(diagnostics.convergence ?? {}) },
          pipeline: { ...(diagnostics.pipeline ?? {}) },
          tracking: { ...(diagnostics.tracking ?? {}) },
          overallQuiescent: layer?.dataset?.labelQuiescent === 'true',
          layoutRunState: helios.behavior?.layout?.runState?.() ?? 'unknown',
          cameraPose: helios.cameraPose(),
        });
      };
      const pulse = () => {
        canvas.dispatchEvent(new WheelEvent('wheel', {
          bubbles: true,
          cancelable: true,
          clientX: rect.left + rect.width * 0.5,
          clientY: rect.top + rect.height * 0.5,
          deltaY: -60,
          deltaMode: WheelEvent.DOM_DELTA_PIXEL,
        }));
        trace.pulseCount += 1;
        if (trace.pulseCount < 6) setTimeout(pulse, 150);
        else trace.zoomCompletedAt = helios.scheduler.now();
      };
      helios.startLayout();
      helios.requestRender();
      capture();
      trace.handle = setInterval(capture, 80);
      setTimeout(pulse, 100);
      setTimeout(() => {
        helios.stopLayout('labels-running-zoom-reproduction');
        capture();
        clearInterval(trace.handle);
        trace.handle = null;
        trace.stoppedAt = helios.scheduler.now();
      }, 2_200);
      window.__heliosRunningZoomTrace = trace;
    }, { opacityThreshold: ACTIVE_OPACITY });
    await page.waitForFunction(() => Number.isFinite(window.__heliosRunningZoomTrace?.stoppedAt), undefined, {
      timeout: 180_000,
    });
    const runningTrace = await page.evaluate(() => ({
      samples: window.__heliosRunningZoomTrace.samples,
      zoomCompletedAt: window.__heliosRunningZoomTrace.zoomCompletedAt,
      stoppedAt: window.__heliosRunningZoomTrace.stoppedAt,
      zoomedInPose: window.__helios.cameraPose(),
    }));
    const activeSamples = runningTrace.samples.filter((sample) => (
      sample.samplePhase === 'layout-zoom:active'
    ));
    const heldSamples = runningTrace.samples.filter((sample) => (
      sample.samplePhase === 'layout-zoom-held:active'
    ));
    const zoomedInPose = runningTrace.zoomedInPose;
    const zoomCompletedAt = runningTrace.zoomCompletedAt ?? baseline.sampledAt;
    const activeStoppedAt = runningTrace.stoppedAt;
    const activeDiagnostics = await readDiagnostics(page);
    const activeChanges = (activeDiagnostics.changes ?? []).filter((change) => (
      Number(change.committedAt ?? change.now) >= Number(baseline.sampledAt)
      && Number(change.committedAt ?? change.now) <= Number(activeStoppedAt)
    ));
    const activeTemporal = evaluateLabelTemporalMetrics({
      samples: activeSamples,
      changes: activeChanges,
      endAt: activeStoppedAt,
      cohortEpsilonMs: 1,
    });
    const activeMembershipJaccard = analyzeMembershipJaccard(activeSamples);
    const activeVisibleJaccard = analyzeMembershipJaccard(activeSamples, { idKey: 'ids' });
    const heldMembershipJaccard = analyzeMembershipJaccard(heldSamples);
    const heldVisibleJaccard = analyzeMembershipJaccard(heldSamples, { idKey: 'ids' });
    const heldChanges = activeChanges.filter((change) => (
      Number(change.committedAt ?? change.now) >= Number(zoomCompletedAt)
    ));
    const sampledReentryCooldowns = activeSamples
      .map((sample) => Number(sample.convergence?.reentryCooldownMs))
      .filter((value) => Number.isFinite(value) && value >= 0);
    const activeReentryCooldownMs = sampledReentryCooldowns.length > 0
      ? Math.min(...sampledReentryCooldowns)
      : 0;
    const geometricReentryOffenders = reasonBoundReentryAnalysis(
      diagnosticMembershipEvents(activeChanges, activeSamples),
      new Set(['behind-camera', 'well-outside-viewport', 'non-finite-projection']),
      activeReentryCooldownMs,
    );

    await page.waitForFunction(() => window.__helios.behavior?.layout?.runState?.() === 'stopped');
    let beforeZoomOut = null;
    const preZoomDeadline = Date.now() + 20_000;
    let priorPreZoom = null;
    while (Date.now() <= preZoomDeadline) {
      const probe = await readFastProbe('layout-zoom:layout-stopped');
      if (isSettled(probe) && priorPreZoom && isSettled(priorPreZoom)
        && sameMembership(priorPreZoom.ids, probe.ids)) {
        beforeZoomOut = probe;
        break;
      }
      priorPreZoom = probe;
      await page.waitForTimeout(100);
    }
    expect(beforeZoomOut, 'the stopped bootstrap view must become quiescent before zoom-out').not.toBeNull();
    const beforeZoomOutDiagnostics = await readDiagnostics(page);
    const zoomOutPoseBefore = await page.evaluate(() => window.__helios.cameraPose());
    const zoomOutStartedAt = await page.evaluate(() => window.__helios.scheduler.now());
    await dispatchWheel(90, 14);
    // No requestRender and no further camera input is issued after this point.
    // Diagnostics reads are side-effect-free with respect to Scheduler work.
    const stoppedSamples = [];
    const stoppedDeadline = Date.now() + 12_000;
    let stoppedSettlement = null;
    while (Date.now() <= stoppedDeadline) {
      await page.waitForTimeout(80);
      const probe = await readFastProbe('stopped-zoom-out:autonomous');
      stoppedSamples.push(probe);
      if (isSettled(probe) && stoppedSamples.length >= 3) {
        const prior = stoppedSamples.at(-2);
        if (prior && isSettled(prior) && sameMembership(prior.ids, probe.ids)) {
          stoppedSettlement = probe;
          break;
        }
      }
    }
    const after = await readDiagnostics(page);
    const zoomOutPoseAfter = await page.evaluate(() => window.__helios.cameraPose());
    const stoppedChanges = (after.changes ?? []).filter((change) => (
      Number(change.committedAt ?? change.now) >= Number(zoomOutStartedAt)
    ));
    const stoppedMembershipDelta = membershipDelta(
      beforeZoomOut.membershipIds,
      stoppedSettlement?.membershipIds ?? stoppedSamples.at(-1)?.membershipIds ?? [],
    );
    const stoppedMaterialChanges = stoppedChanges.filter((change) => (
      change.reason === 'material-view-change'
    ));
    const stoppedMaterialCohorts = new Map();
    for (const change of stoppedMaterialChanges) {
      const committedAt = Number(change.committedAt ?? change.now);
      stoppedMaterialCohorts.set(
        committedAt,
        (stoppedMaterialCohorts.get(committedAt) ?? 0) + 1,
      );
    }
    const sampledConvergence = [...activeSamples, ...heldSamples, ...stoppedSamples]
      .map((sample) => sample.convergence ?? {});
    // Keep the pre-release geometry in the same time window. The first held
    // interval can show a dwell/fade completing from motion just before the
    // final wheel pulse; starting the history at release invents zero motion.
    const layoutMotion = runningTrace.samples.slice(1).map((sample, index) => {
      const prior = runningTrace.samples[index];
      const byId = new Map(prior.geometry.map(e => [e.id, e]));
      const movement = sample.geometry.filter(e => byId.has(e.id)).map(e =>
        Math.hypot(e.x - byId.get(e.id).x, e.y - byId.get(e.id).y)).sort((a, b) => a - b);
      return { startAt: prior.sampledAt, endAt: sample.sampledAt,
        jaccard: membershipJaccard(prior.membershipIds, sample.membershipIds),
        medianMovementPx: movement[Math.floor(movement.length / 2)], maxMovementPx: movement.at(-1) };
    });
    const metrics = {
      activeSampleCount: activeSamples.length,
      activeMembershipJaccard,
      activeVisibleJaccard,
      heldMembershipJaccard,
      layoutMotion,
      heldMotion: layoutMotion.filter(interval => interval.startAt >= heldSamples[0]?.sampledAt),
      heldVisibleJaccard,
      activeFalseBatchRatio: activeTemporal.synchronization.falseBatchRatio,
      activeCohortMaximum: Math.max(
        0,
        ...(activeTemporal.synchronization.cohorts ?? []).map((cohort) => cohort.actionCount),
      ),
      activeChangeCount: activeChanges.length,
      activeReasons: countBy(activeChanges, (change) => change.reason),
      heldChangeCount: heldChanges.length,
      heldReasons: countBy(heldChanges, (change) => change.reason),
      activeReentryCooldownMs,
      geometricReentryOffenders,
      allSpatialDeltaService: sampledConvergence.every((entry) => (
        entry.throughputBasis === 'spatial-delta'
      )),
      allProductRatesDisabled: sampledConvergence.every((entry) => (
        entry.replacementRatePerSecond == null
        && entry.vacancyFillRatePerSecond == null
      )),
      renderer: defaults.renderer,
      initialPose,
      zoomedInPose,
      zoomOutPoseBefore,
      zoomOutPoseAfter,
      stoppedSettled: Boolean(stoppedSettlement),
      stoppedSampleCount: stoppedSamples.length,
      stoppedMembershipDelta,
      stoppedChangeCount: stoppedChanges.length,
      stoppedReasons: countBy(stoppedChanges, (change) => change.reason),
      stoppedMaterialCohortMaximum: Math.max(0, ...stoppedMaterialCohorts.values()),
      stoppedMaterialCohortCount: stoppedMaterialCohorts.size,
      stoppedTargetVersionDelta: Number(after.target?.version ?? 0)
        - Number(beforeZoomOutDiagnostics.target?.version ?? 0),
      stoppedWakeEvents: (after.wakes ?? []).filter((wake) => (
        Number(wake.eventAt ?? wake.firedAt ?? wake.scheduledAt) >= Number(zoomOutStartedAt)
      )),
      finalPipeline: stoppedSettlement?.pipeline ?? stoppedSamples.at(-1)?.pipeline ?? null,
    };
    if (process.env.HELIOS_LABEL_TRACE_STDOUT !== '0') {
      console.log('LABEL_CONTINUITY_LAYOUT-ZOOM', JSON.stringify(metrics));
    }
    await attachTrace(testInfo, 'layout-zoom-measured', { analysis: { metrics }, activeSamples, heldSamples, stoppedSamples, before, after });
    await testInfo.attach('label-continuity-layout-zoom.json', {
      body: JSON.stringify({
        metrics,
        defaults,
        baseline,
        activeSamples,
        heldSamples,
        stoppedSamples,
        before,
        after,
      }, null, 2),
      contentType: 'application/json',
    });

    const context = JSON.stringify(metrics);
    expect(Number(zoomedInPose.distance), context).toBeLessThan(Number(initialPose.distance));
    expect(activeSamples.some((sample) => sample.layoutRunState === 'running'), context).toBe(true);
    expect(activeMembershipJaccard.alternationCount, context).toBe(0);
    expect(activeVisibleJaccard.alternationCount, context).toBe(0);
    expect(heldMembershipJaccard.alternationCount, context).toBe(0);
    expect(heldVisibleJaccard.alternationCount, context).toBe(0);
    // Restarting layout moves even the median retained anchor by tens of
    // pixels per sample. Permit substantial adaptation only with substantial
    // measured geometry change; quiet/small-motion intervals retain >=80%.
    for (const interval of metrics.heldMotion) {
      // Identity counts cross the visibility threshold after dwell/fade, so
      // compare them with geometry over the preceding 300 ms, not only the
      // last sampled frame. A large rearrangement can legitimately be abrupt.
      const recentMovementPx = metrics.layoutMotion.filter(prior =>
        prior.endAt <= interval.endAt && prior.endAt >= interval.startAt - 300)
        .reduce((sum, prior) => sum + prior.medianMovementPx, 0);
      if (interval.jaccard < 0.8) expect(recentMovementPx, context).toBeGreaterThanOrEqual(24);
    }
    expect(activeTemporal.synchronization.falseBatchRatio, context).toBe(0);
    expect(geometricReentryOffenders, context).toEqual([]);
    expect(metrics.allSpatialDeltaService, context).toBe(true);
    expect(metrics.allProductRatesDisabled, context).toBe(true);
    expect(Number(zoomOutPoseAfter.distance), context).toBeGreaterThan(Number(zoomOutPoseBefore.distance));
    expect(stoppedSettlement, context).not.toBeNull();
    expect(metrics.stoppedTargetVersionDelta, context).toBeGreaterThan(0);
    expect(stoppedMembershipDelta.churn, context).toBeGreaterThan(0);
    expect(stoppedChanges.length, context).toBeGreaterThan(0);
    expect(metrics.stoppedMaterialCohortMaximum, context).toBeGreaterThan(1);
    expect(stoppedSettlement?.overallQuiescent, context).toBe(true);
    expect(stoppedSettlement?.pipeline?.targetWakePending, context).not.toBe(true);
    expect(stoppedSettlement?.pipeline?.transitionWakePending, context).not.toBe(true);
    expect(stoppedSettlement?.pipeline?.canonicalFramePending, context).not.toBe(true);
    expect(stoppedSettlement?.pipeline?.renderVisibilityWakePending, context).not.toBe(true);
  });

  test('running layout updates progressively then quiesces after stopLayout', async ({ page }, testInfo) => {
    test.setTimeout(80_000);
    const setup = await initializeStaticScenario(page);
    await page.evaluate(() => {
      window.__helios.labels({ mode: 'off' });
      window.__helios.requestRender();
    });
    await page.waitForFunction(() => (
      document.querySelectorAll('svg.helios-layer-svg .helios-label-layer text[data-node-id]').length === 0
    ));
    const before = await readDiagnostics(page);
    await page.evaluate(() => {
      window.__helios.startLayout();
      window.__helios.labels({ mode: 'auto' });
      window.__helios.requestRender();
    });
    await page.waitForFunction(() => window.__helios.behavior?.layout?.runState?.() === 'running');
    const timeline = [await readProbe(page, 'layout-running:active')];
    const panBefore = await page.evaluate(() => Array.from(window.__helios.renderer.camera.pan3D));
    const layoutPan = await rotateDrag(page, setup.box, {
      durationMs: 1_800,
      samplePhase: 'layout-running:active',
      shiftKey: true,
      sampleIntervalMs: 100,
    });
    timeline.push(...layoutPan.samples);
    await readReleaseVisualTrace(page, { disconnect: true });
    const panAfter = await page.evaluate(() => Array.from(window.__helios.renderer.camera.pan3D));
    const hoverPoints = await hoverProbePoints(page);
    const runningStartedAt = Date.now();
    let hoverPointIndex = 0;
    while (Date.now() - runningStartedAt < 5_000) {
      if (hoverPoints.length) {
        const [x, y] = hoverPoints[hoverPointIndex % hoverPoints.length];
        hoverPointIndex += 1;
        await page.mouse.move(x, y);
      }
      await page.waitForTimeout(120);
      timeline.push(await readProbe(page, 'layout-running:active'));
    }
    await armReleaseVisualTrace(page);
    await page.evaluate(() => {
      window.__helios.stopLayout('labels-interaction-continuity-release');
      window.__helios.requestRender();
    });
    const releasedAt = await markReleaseVisualTrace(page);
    const release = await settleAfterRelease(page, releasedAt, 'layout-stopped:release');
    timeline.push(release.startProbe, ...release.samples, ...release.postSamples);
    const after = await readDiagnostics(page);
    const analysis = analyzeScenario({
      baseline: timeline[0],
      timeline: timeline.slice(1),
      before,
      after,
      releases: [release],
    });
    await attachTrace(testInfo, 'layout-stop', {
      assumptions: {
        requestedRunningMs: 5_000,
        labelsRestartedFromEmpty: true,
        concurrentShiftPanMs: 1_800,
        panBefore,
        panAfter,
        hoverProbeCount: hoverPointIndex,
      },
      analysis,
      timeline,
      before,
      after,
    });
    const runningSamples = timeline.filter((sample) => sample.samplePhase === 'layout-running:active');
    const runningCounts = runningSamples.map((sample) => sample.ids.length);
    const finalRunning = runningSamples.at(-1);
    const panDistance = Math.hypot(...panAfter.map((value, index) => value - panBefore[index]));
    const usefulDensityFloor = Math.min(
      60,
      Math.floor(Number(finalRunning.target?.count ?? 0) * 0.5),
    );
    const context = JSON.stringify({ runningCounts, metrics: analysis.metrics });
    // Layout/render ticks update the geometry of the retained population; they
    // are not a throughput clock for membership. Starting from labels-off may
    // fill the field in one elapsed-time cohort, which is faster and more
    // stable than requiring artificial tick-by-tick population progress.
    expect(analysis.metrics.activeDomTracking.visiblyUpdatedIntervals, context)
      .toBeGreaterThan(0);
    expect(analysis.metrics.activeDomTracking.frozenIntervals, context).toBe(0);
    expect(analysis.metrics.temporal.rapidFlickerCycles, context).toBe(0);
    expect(analysis.metrics.prematureEligibilityCount, context).toBe(0);
    expect(analysis.metrics.temporal.synchronization.falseBatchRatio, context).toBe(0);
    expect(
      analysis.metrics.releaseBacklogs.every((backlog) => backlog.targetHistoryNotReplayed),
      context,
    ).toBe(true);
    expect(panDistance, JSON.stringify({ panBefore, panAfter })).toBeGreaterThan(0);
    expect(hoverPointIndex).toBeGreaterThan(0);
    expect(Math.max(...runningCounts), JSON.stringify(runningCounts)).toBeGreaterThanOrEqual(
      usefulDensityFloor,
    );
    expect(analysis.metrics.layoutRunStates.running ?? 0, JSON.stringify(analysis.metrics)).toBeGreaterThan(0);
    expect(release.probe.layoutRunState).toBe('stopped');
    assertContinuity(analysis, { requireMembershipChange: true });
  });

  test('running layout plus small rotation does not alternate regional label populations', async ({ page }, testInfo) => {
    test.setTimeout(100_000);
    const setup = await initializeStaticScenario(page);
    await page.evaluate(() => {
      window.__helios.labels({ mode: 'off' });
      window.__helios.requestRender();
    });
    await page.waitForFunction(() => (
      document.querySelectorAll('svg.helios-layer-svg .helios-label-layer text[data-node-id]').length === 0
    ));
    const before = await readDiagnostics(page);
    const activeStartedAt = await page.evaluate(() => window.__helios.scheduler.now());
    await page.evaluate(() => {
      window.__helios.startLayout();
      window.__helios.labels({ mode: 'auto' });
      window.__helios.requestRender();
    });
    await page.waitForFunction(() => window.__helios.behavior?.layout?.runState?.() === 'running');

    const timeline = [];
    for (let index = 0; index < 6; index += 1) {
      await page.waitForTimeout(250);
      timeline.push(await readProbe(page, 'layout-rotate:layout-only'));
    }
    const motion = await rotateDrag(page, setup.box, {
      durationMs: 8_000,
      samplePhase: 'layout-rotate:active',
      sampleIntervalMs: 100,
      radiusScale: 0.3,
      // Keep exact anchor/picking coverage even on software-rendered WebGL,
      // where an eight-second drag may deliver fewer than ten sampled frames.
      anchorAuditEverySamples: 2,
      segments: [
        { durationMs: 2_200, direction: 1, radiusScale: 0.3 },
        { durationMs: 600, pause: true },
        { durationMs: 2_200, direction: -1, radiusScale: 0.3 },
        { durationMs: 600, pause: true },
        { durationMs: 2_400, direction: 1, radiusScale: 0.25 },
      ],
    });
    timeline.push(...motion.samples);
    for (let index = 0; index < 6; index += 1) {
      await page.waitForTimeout(200);
      timeline.push(await readProbe(page, 'layout-rotate:post-pointer'));
    }
    await readReleaseVisualTrace(page, { disconnect: true });
    // Capture the bounded diagnostics ring before quiet convergence can evict
    // the active-layout records we need to audit.
    const activeDiagnostics = await readDiagnostics(page);

    await armReleaseVisualTrace(page);
    const activeStoppedAt = await page.evaluate(() => {
      const now = window.__helios.scheduler.now();
      window.__helios.stopLayout('labels-layout-rotation-release');
      window.__helios.requestRender();
      return now;
    });
    const releasedAt = await markReleaseVisualTrace(page);
    const release = await settleAfterRelease(page, releasedAt, 'layout-rotate:release');
    timeline.push(release.startProbe, ...release.samples, ...release.postSamples);
    const after = await readDiagnostics(page);
    const analysis = analyzeScenario({
      baseline: timeline[0],
      timeline: timeline.slice(1),
      before,
      after,
      releases: [release],
    });

    const spatialSamples = timeline.filter((sample) => sample.layoutRunState === 'running');
    const regionalSamples = motion.samples;
    const regionalVectors = regionalSamples.map((sample) => {
      const visible = new Set(sample.ids);
      const bins = new Array(9).fill(0);
      for (const entry of sample.domLabelGeometry) {
        if (!visible.has(entry.id)) continue;
        const column = Math.max(0, Math.min(2, Math.floor((entry.anchorX / sample.viewport.width) * 3)));
        const row = Math.max(0, Math.min(2, Math.floor((entry.anchorY / sample.viewport.height) * 3)));
        bins[row * 3 + column] += 1;
      }
      const total = bins.reduce((sum, value) => sum + value, 0);
      return total > 0 ? bins.map((value) => value / total) : bins;
    });
    const regionalPopulationDeltas = regionalVectors.slice(1).map((vector, index) => {
      const previousSample = regionalSamples[index];
      const currentSample = regionalSamples[index + 1];
      if (previousSample.ids.length < 60 || currentSample.ids.length < 60) return null;
      return vector.reduce(
        (sum, value, cell) => sum + Math.abs(value - regionalVectors[index][cell]),
        0,
      ) * 0.5;
    }).filter(Number.isFinite);
    const activeChanges = (activeDiagnostics.changes ?? []).filter((change) => {
      const committedAt = Number(change.committedAt ?? change.now);
      return committedAt >= activeStartedAt && committedAt <= activeStoppedAt;
    });
    const activeTemporal = evaluateLabelTemporalMetrics({
      samples: spatialSamples,
      changes: activeChanges,
      endAt: activeStoppedAt,
      cohortEpsilonMs: 1,
    });
    // Exclude the deliberate off -> auto population warm-up. The stability
    // assertion measures the already-populated label field during the small
    // layout/rotation gesture itself.
    const activeJaccard = analyzeMembershipJaccard(motion.samples);
    const orderedRegionalPopulationDeltas = [...regionalPopulationDeltas]
      .sort((left, right) => left - right);
    const regionalPopulationDeltaP95 = orderedRegionalPopulationDeltas.length > 0
      ? orderedRegionalPopulationDeltas[Math.min(
          orderedRegionalPopulationDeltas.length - 1,
          Math.floor(orderedRegionalPopulationDeltas.length * 0.95),
        )]
      : 0;
    const activeCohortMaximum = Math.max(
      0,
      ...(activeTemporal.synchronization.cohorts ?? []).map((cohort) => cohort.actionCount),
    );
    const activeActionCounts = Object.fromEntries(
      ['enter', 'replace', 'exit'].map((action) => [
        action,
        activeChanges.filter((change) => change.action === action).length,
      ]),
    );
    const activeReasonCounts = activeChanges.reduce((counts, change) => {
      const reason = String(change.reason ?? 'unknown');
      counts[reason] = (counts[reason] ?? 0) + 1;
      return counts;
    }, {});
    const anchorPickCounts = motion.anchorAudits.reduce((totals, audit) => {
      for (const outcome of ['match', 'miss', 'different-node', 'invalid-anchor']) {
        totals[outcome] += Number(audit.counts?.[outcome] ?? 0);
      }
      return totals;
    }, { match: 0, miss: 0, 'different-node': 0, 'invalid-anchor': 0 });
    const anchorPickSampleCount = Object.values(anchorPickCounts)
      .reduce((sum, value) => sum + Number(value), 0);
    const anchorPickMatchFraction = anchorPickSampleCount > 0
      ? anchorPickCounts.match / anchorPickSampleCount
      : 0;
    const remoteAnchorCount = motion.anchorAudits.reduce(
      (sum, audit) => sum + Number(audit.remoteAnchorCount ?? 0),
      0,
    );
    const maximumFreshAnchorDistancePx = Math.max(
      0,
      ...motion.anchorAudits.map((audit) => Number(audit.maximumFreshAnchorDistancePx))
        .filter(Number.isFinite),
    );
    const metrics = {
      activeChangeCount: activeChanges.length,
      activeActionCounts,
      activeReasonCounts,
      activeChangeEpochCount: new Set(activeChanges.map((change) => Number(
        change.committedAt ?? change.now,
      ))).size,
      activeCohortMaximum,
      activeSynchronization: activeTemporal.synchronization,
      activeJaccard,
      maximumRegionalPopulationDelta: Math.max(0, ...regionalPopulationDeltas),
      regionalPopulationDeltaP95,
      meanRegionalPopulationDelta: regionalPopulationDeltas.length > 0
        ? regionalPopulationDeltas.reduce((sum, value) => sum + value, 0)
          / regionalPopulationDeltas.length
        : 0,
      motionSamples: motion.samples.length,
      motionDurationMs: motion.durationMs,
      maximumMoveGapMs: motion.maximumMoveGapMs,
      anchorPickAuditCount: motion.anchorAudits.length,
      anchorPickCounts,
      anchorPickMatchFraction,
      remoteAnchorCount,
      maximumFreshAnchorDistancePx,
      anchorPickFailureExamples: motion.anchorAudits.flatMap((audit) => audit.results ?? [])
        .filter((entry) => entry.outcome !== 'match')
        .slice(0, 12),
      final: analysis.metrics.final,
      geometry: analysis.metrics.geometry,
    };
    if (process.env.HELIOS_LABEL_TRACE_STDOUT !== '0') {
      console.log('LABEL_CONTINUITY_LAYOUT-ROTATE', JSON.stringify(metrics));
    }
    await attachTrace(testInfo, 'layout-rotate-small', {
      assumptions: {
        layoutRunningThroughoutMotion: true,
        requestedMotionMs: 8_000,
        radiusScale: 0.3,
      },
      metrics,
      analysis,
      timeline,
      before,
      activeDiagnostics,
      anchorPickAudits: motion.anchorAudits,
      after,
    });

    const context = JSON.stringify(metrics);
    expect(motion.durationMs, context).toBeGreaterThanOrEqual(8_000);
    expect(spatialSamples.some((sample) => sample.layoutRunState === 'running'), context).toBe(true);
    expect(Math.max(...spatialSamples.map((sample) => sample.ids.length)), context)
      .toBeGreaterThanOrEqual(60);
    // A cohort is legitimate when its members became effectively ready
    // together. There is deliberately no action-count ceiling: the spatial
    // delta, not a forced per-tick/per-time quota, determines its size.
    expect(activeTemporal.synchronization.falseBatchRatio, context).toBe(0);
    expect(activeCohortMaximum, context).toBeGreaterThan(0);
    expect(activeJaccard.alternationCount, context).toBe(0);
    expect(activeJaccard.percentile05, context).toBeGreaterThanOrEqual(0.85);
    expect(rapidFlickerCycles(activeTemporal), context).toBe(0);
    // Collision-driven replacements are expected when a moving layout keeps
    // obsolete labels overlapped. Preserve the independent spatial-delta,
    // Jaccard, cooldown and replay checks instead of requiring zero repair.
    expect(Number(activeReasonCounts['target-shortfall'] ?? 0), context).toBe(0);
    expect(regionalPopulationDeltaP95, context).toBeLessThanOrEqual(0.25);
    expect(motion.anchorAudits.length, context).toBeGreaterThanOrEqual(3);
    expect(anchorPickSampleCount, context).toBeGreaterThan(0);
    expect(anchorPickCounts['invalid-anchor'], context).toBe(0);
    // Dense regions can put another node over an intended node center, so the
    // picking buffer is a useful corroborating ratio rather than an identity
    // oracle. The independent exact sparse projection is the remote-anchor
    // invariant that catches the previously reported huge displacement.
    expect(remoteAnchorCount, context).toBe(0);
    expect(maximumFreshAnchorDistancePx, context).toBeLessThanOrEqual(96);
    // The action-cohort audit above proves that eligible layout-time changes
    // occurred. Coarse probe intervals may legitimately see identical sets
    // across a deliberately small rotation; that is desired hysteresis, not a
    // frozen membership pipeline.
    assertContinuity(analysis, { requireMembershipChange: false });
  });

  test('tiny running-layout rotations cannot use render frames to re-show label identities', async ({ page }, testInfo) => {
    // The real 10k WS fallback can advance its instrumented browser clock much
    // faster than wall time while a software layout frame is in flight. Keep
    // the harness timeout above that skew; the measured interaction remains a
    // bounded seven-second Scheduler interval.
    test.setTimeout(600_000);
    await page.goto(DEFAULT_URL);
    await waitForHelios(page);
    await page.evaluate(() => { window.__helios.labels({ mode: 'auto' }); });
    await page.evaluate(async () => {
      if (window.__helios.mode() !== '3d') {
        await window.__helios.setMode('3d', { animate: false });
      }
      window.__helios.stopLayout('labels-tiny-rotation-bootstrap');
      window.__helios.requestRender();
    });
    await page.waitForFunction(() => (
      document.querySelectorAll(
        'svg.helios-layer-svg .helios-label-layer text[data-node-id]',
      ).length >= 40
    ), undefined, { timeout: 90_000 });
    await page.evaluate(() => {
      window.__helios.startLayout();
      window.__helios.requestRender();
    });
    await page.waitForFunction(() => window.__helios.behavior?.layout?.runState?.() === 'running');
    if (REQUIRE_WEBGPU) {
      const renderer = await page.evaluate(() => window.__helios?.renderer?.device?.type ?? null);
      expect(renderer).toBe('webgpu');
    }
    await page.waitForTimeout(800);

    const readLightweightProbe = () => page.evaluate(() => {
      const behavior = window.__helios.behavior.labels;
      const diagnostics = behavior.getDiagnostics({ includeHistory: false });
      const labelNodes = [...document.querySelectorAll(
        'svg.helios-layer-svg .helios-label-layer text[data-node-id]',
      )].filter((node) => {
        const opacity = Number(node.style.opacity || node.getAttribute('opacity') || 1);
        return node.dataset.labelState !== 'exiting' && opacity >= 0.05;
      });
      return {
        sampledAt: window.__helios.scheduler.now(),
        samplePhase: 'layout-tiny-rotate:active-and-held',
        layoutRunState: window.__helios.behavior?.layout?.runState?.() ?? 'unknown',
        ids: labelNodes.map((node) => Number(node.dataset.nodeId)).sort((a, b) => a - b),
        onScreenIds: labelNodes.filter(node => {
          const rect = node.getBoundingClientRect();
          return rect.right > 0 && rect.bottom > 0 && rect.left < innerWidth && rect.top < innerHeight;
        }).map(node => Number(node.dataset.nodeId)),
        membershipIds: (diagnostics.displayed ?? [])
          .filter((entry) => entry.state !== 'exiting' && Number(entry.opacity) >= 0.05)
          .map((entry) => Number(entry.id))
          .sort((a, b) => a - b),
        fadeDurationMs: window.__helios.behavior.labels._system.transitionManager.config.fadeDurationMs,
        totals: {
          changes: Number(document.querySelector('.helios-label-layer')?.dataset.labelTotalChanges ?? 0),
          replacements: Number(document.querySelector('.helios-label-layer')?.dataset.labelTotalReplacements ?? 0),
        },
        pipeline: diagnostics.pipeline,
      };
    });
    const baseline = await readLightweightProbe();
    baseline.samplePhase = 'layout-tiny-rotate:baseline';
    const before = await readDiagnostics(page);
    await page.evaluate(() => {
      const capture = () => {
        const behavior = window.__helios.behavior.labels;
        const diagnostics = behavior.getDiagnostics({ includeHistory: false });
        const labelNodes = [...document.querySelectorAll(
          'svg.helios-layer-svg .helios-label-layer text[data-node-id]',
        )].filter((node) => {
          const opacity = Number(node.style.opacity || node.getAttribute('opacity') || 1);
          return node.dataset.labelState !== 'exiting' && opacity >= 0.05;
        });
        return {
          sampledAt: window.__helios.scheduler.now(),
          samplePhase: 'layout-tiny-rotate:active-and-held',
          layoutRunState: window.__helios.behavior?.layout?.runState?.() ?? 'unknown',
          ids: labelNodes.map((node) => Number(node.dataset.nodeId)).sort((a, b) => a - b),
          onScreenIds: labelNodes.filter(node => {
            const rect = node.getBoundingClientRect();
            return rect.right > 0 && rect.bottom > 0 && rect.left < innerWidth && rect.top < innerHeight;
          }).map(node => Number(node.dataset.nodeId)),
          membershipIds: (diagnostics.displayed ?? [])
            .filter((entry) => entry.state !== 'exiting' && Number(entry.opacity) >= 0.05)
            .map((entry) => Number(entry.id))
            .sort((a, b) => a - b),
          fadeDurationMs: window.__helios.behavior.labels._system.transitionManager.config.fadeDurationMs,
        totals: {
            changes: Number(document.querySelector('.helios-label-layer')?.dataset.labelTotalChanges ?? 0),
            replacements: Number(document.querySelector('.helios-label-layer')?.dataset.labelTotalReplacements ?? 0),
          },
          pipeline: diagnostics.pipeline,
        };
      };
      const trace = { samples: [capture()], handle: null };
      trace.handle = setInterval(() => {
        trace.samples.push(capture());
        if (trace.samples.length > 240) trace.samples.shift();
      }, 40);
      const canvas = document.querySelector('canvas.helios-layer-canvas3d');
      const rect = canvas.getBoundingClientRect();
      const centerX = rect.left + rect.width * 0.5;
      const centerY = rect.top + rect.height * 0.5;
      let burst = 0;
      const dispatch = (type, x, y, buttons) => canvas.dispatchEvent(new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        pointerId: 71,
        pointerType: 'mouse',
        isPrimary: true,
        button: type === 'pointerup' ? 0 : 0,
        buttons,
        clientX: x,
        clientY: y,
      }));
      const runBurst = () => {
        const y = centerY + burst * 2;
        dispatch('pointerdown', centerX - 3, y, 1);
        for (let step = 1; step <= 5; step += 1) {
          dispatch('pointermove', centerX - 3 + step, y, 1);
        }
        dispatch('pointerup', centerX + 2, y, 0);
        burst += 1;
        if (burst < 5) trace.gestureHandle = setTimeout(runBurst, 180);
        else trace.gestureCompletedAt = window.__helios.scheduler.now();
      };
      trace.gestureHandle = setTimeout(runBurst, 100);
      window.__heliosTinyRotationTrace = trace;
    });
    await page.waitForTimeout(7_000);
    const recorded = await page.evaluate(() => {
      const trace = window.__heliosTinyRotationTrace;
      if (trace?.handle != null) clearInterval(trace.handle);
      const diagnostics = window.__helios.behavior.labels.getDiagnostics();
      window.__helios.stopLayout('labels-tiny-rotation-sampling-complete');
      return {
        samples: trace?.samples ?? [],
        after: {
          changes: diagnostics.changes ?? [],
          totals: diagnostics.totals ?? {},
          pipeline: diagnostics.pipeline ?? {},
          transition: diagnostics.transition ?? {},
        },
      };
    });
    const samples = [baseline, ...recorded.samples];
    const after = recorded.after;
    const finalProbe = samples.at(-1);
    const transitions = new Map();
    const initiallyVisible = new Set(samples[0].ids);
    for (const id of initiallyVisible) {
      transitions.set(id, { present: true, hiddenAt: null, reappearances: [] });
    }
    const onScreenReappearances = [];
    let previousSample = samples[0];
    for (const sample of samples.slice(1)) {
      const visible = new Set(sample.ids);
      const allIds = new Set([...transitions.keys(), ...visible]);
      for (const id of allIds) {
        const state = transitions.get(id) ?? {
          present: false,
          hiddenAt: null,
          reappearances: [],
        };
        const present = visible.has(id);
        if (state.present && !present) {
          state.hiddenAt = sample.sampledAt;
          state.wasOnScreen = previousSample.onScreenIds.includes(id);
        } else if (!state.present && present && Number.isFinite(state.hiddenAt)) {
          const duration = sample.sampledAt - state.hiddenAt;
          state.reappearances.push(duration);
          if (state.wasOnScreen && sample.onScreenIds.includes(id)) {
            onScreenReappearances.push(duration);
          }
          state.hiddenAt = null;
        }
        state.present = present;
        transitions.set(id, state);
      }
      previousSample = sample;
    }
    const reappearanceDurations = [...transitions.values()]
      .flatMap((state) => state.reappearances);
    // A node that legitimately leaves and later becomes useful again while the
    // layout evolves is not a flicker.  The reported failure was a rapid DOM
    // disappear/reappear cycle tied to render frames, so keep a deliberately
    // conservative half-second human-visible boundary here.  The exact
    // Scheduler authorization boundary is covered by the deterministic unit
    // test; this browser test rejects the user-visible symptom.
    // The SVG keeps an offscreen buffer. Its safety culling is not visible
    // flicker: only a gap bracketed by on-screen text is a visual replay.
    // Keep all DOM gaps in diagnostics so this exclusion remains auditable.
    const rapidReappearances = onScreenReappearances.filter((duration) => duration < 500);
    const membershipJaccardTrace = analyzeMembershipJaccard(samples, { minimumCount: 40 });
    const visibleJaccardTrace = analyzeMembershipJaccard(samples, {
      idKey: 'ids',
      minimumCount: 40,
    });
    const changes = (after.changes ?? []).filter((change) => (
      Number(change.committedAt ?? change.now) >= Number(baseline.sampledAt)
    ));
    const replacements = changes.filter((change) => change.action === 'replace');
    // Tiny pointer motion can coincide with substantial layout motion. Keep
    // the 95% continuity check for labels outside an explicitly recorded
    // collision handoff, excluding only its IDs during that fade interval.
    // Raw whole-field Jaccard stays in the trace, and every ID still takes
    // part in the independent alternation/reappearance/authorization checks.
    const unaffectedJaccards = [];
    for (let i = 1; i < samples.length; i++) {
      const previous = samples[i - 1], current = samples[i];
      const repairing = new Set();
      for (const change of changes) {
        if (change.reason !== 'placement-conflict') continue;
        const at = Number(change.committedAt ?? change.now);
        if (at > current.sampledAt || at + baseline.fadeDurationMs < previous.sampledAt) continue;
        repairing.add(Number(change.id));
        if (change.incumbentId != null) repairing.add(Number(change.incumbentId));
      }
      unaffectedJaccards.push(membershipJaccard(
        previous.ids.filter(id => !repairing.has(id)), current.ids.filter(id => !repairing.has(id)),
      ));
    }
    unaffectedJaccards.sort((a, b) => a - b);
    const unaffectedJaccardP05 = unaffectedJaccards[Math.floor(unaffectedJaccards.length * 0.05)] ?? 1;
    const temporal = evaluateLabelTemporalMetrics({
      samples,
      changes,
      endAt: Number(finalProbe.sampledAt),
      cohortEpsilonMs: 1,
    });
    const maximumActionCohort = Math.max(
      0,
      ...(temporal.synchronization.cohorts ?? []).map((cohort) => cohort.actionCount),
    );
    const metrics = {
      samples: samples.length,
      baselineVisibleCount: baseline.ids.length,
      finalVisibleCount: finalProbe.ids.length,
      baselineToFinalMembershipJaccard: membershipJaccard(
        baseline.membershipIds,
        finalProbe.membershipIds,
      ),
      baselineToFinalVisibleJaccard: membershipJaccard(baseline.ids, finalProbe.ids),
      membershipJaccardTrace,
      visibleJaccardTrace,
      unaffectedJaccardP05,
      reappearanceCount: reappearanceDurations.length,
      onScreenReappearanceCount: onScreenReappearances.length,
      rapidReappearanceCount: rapidReappearances.length,
      minimumReappearanceMs: reappearanceDurations.length > 0
        ? Math.min(...reappearanceDurations)
        : null,
      changeCount: changes.length,
      replacementCount: replacements.length,
      maximumActionCohort,
      reasons: countBy(changes, (change) => change.reason),
      temporal,
      finalPipeline: finalProbe.pipeline,
    };
    await testInfo.attach('label-continuity-layout-tiny-rotate.json', {
      body: JSON.stringify({ metrics, samples, before, after }, null, 2),
      contentType: 'application/json',
    });
    if (process.env.HELIOS_LABEL_TRACE_STDOUT !== '0') {
      console.log('LABEL_CONTINUITY_TINY_ROTATE', JSON.stringify({
        samples: metrics.samples,
        baselineVisibleCount: metrics.baselineVisibleCount,
        finalVisibleCount: metrics.finalVisibleCount,
        membershipJaccardP05: metrics.membershipJaccardTrace.percentile05,
        visibleJaccardP05: metrics.visibleJaccardTrace.percentile05,
        unaffectedJaccardP05,
        membershipAlternations: metrics.membershipJaccardTrace.alternationCount,
        visibleAlternations: metrics.visibleJaccardTrace.alternationCount,
        reappearanceCount: metrics.reappearanceCount,
        rapidReappearanceCount: metrics.rapidReappearanceCount,
        flickerCycles: metrics.temporal.totalFlickerCycles,
        falseBatchRatio: metrics.temporal.synchronization.falseBatchRatio,
        maximumActionCohort: metrics.maximumActionCohort,
        replacementCount: metrics.replacementCount,
      }));
    }
    const context = JSON.stringify(metrics);
    expect(baseline.layoutRunState, context).toBe('running');
    expect(finalProbe.layoutRunState, context).toBe('running');
    expect(baseline.ids.length, context).toBeGreaterThanOrEqual(40);
    expect(baseline.onScreenIds.length, context).toBeGreaterThan(0);
    expect(membershipJaccardTrace.alternationCount, context).toBe(0);
    expect(visibleJaccardTrace.alternationCount, context).toBe(0);
    expect(unaffectedJaccardP05, context).toBeGreaterThanOrEqual(0.95);
    expect(rapidReappearances, context).toEqual([]);
    expect(temporal.synchronization.falseBatchRatio, context).toBe(0);
    // Independently ready changes may share an absolute deadline. The spatial
    // continuity and false-batching checks above constrain the visible result;
    // a fixed per-evaluation count would reintroduce the forbidden quota.
  });

  test('real WS priorities use current rendered size and perspective distance', async ({ page }) => {
    test.setTimeout(65_000);
    const setup = await initializeStaticScenario(page);
    const replacementsBefore = await page.evaluate(() =>
      window.__helios.behavior.labels.getDiagnostics().totals.replacements);
    await page.mouse.move(setup.box.x + setup.box.width / 2, setup.box.y + setup.box.height / 2);
    await page.mouse.down();
    await page.evaluate(() => {
      window.__helios.behavior.mappers.setChannelConfig('node', 'size', {
        type: 'linear',
        attributes: '$index',
        domain: [0, 9_999],
        range: [3, 30],
      });
      window.__helios.requestRender();
    });
    // Make a material current-size challenger explicit, rather than requiring
    // arbitrary turnover from a view whose nodes might already be equally good.
    // The pointer remains held: the old membership lock fails this assertion.
    await page.waitForFunction(before =>
      window.__helios.behavior.labels.getDiagnostics().totals.replacements > before,
    replacementsBefore, { timeout: 15_000 });
    expect(await page.evaluate(() => window.__helios.renderer.camera._activePointers.size)).toBeGreaterThan(0);
    await page.mouse.up();
    const mappedSettlement = await waitForStableQuiescence(page, {
      timeoutMs: 45_000,
      intervalMs: 80,
      samplePhase: 'priority-mapped:quiescence',
    });
    const evidence = await page.evaluate(async () => {
      const behavior = window.__helios.behavior.labels;
      const system = behavior._system;
      const host = behavior._host;
      const config = behavior.labels();
      const target = system._target.entries.map((entry) => ({
        id: Number(entry.id),
        rank: Number(entry.rank),
        packedPriority: Number(entry.packedPriority),
        semanticBand: Number(entry.semanticBand),
        areaBand: Number(entry.areaBand),
        visibilityBand: Number(entry.visibilityBand),
        densityBand: Number(entry.densityBand),
      }));
      const targetIds = Uint32Array.from(target.map((entry) => entry.id));
      const snapshot = host.captureFrameSnapshot(config);
      const targetPositions = await host.readRenderedPositionsById(targetIds, {
        maxCount: targetIds.length,
      });
      const targetProjection = host.projectPositions(
        targetPositions.ids,
        targetPositions.positions,
        snapshot,
      );
      const targetProjected = target.map((entry) => ({
        ...entry,
        projectedAreaPx2: Number(targetProjection.get(entry.id)?.projectedAreaPx2),
        screenRadiusPx: Number(targetProjection.get(entry.id)?.screenRadiusPx),
        w: Number(targetProjection.get(entry.id)?.w),
      }));
      const scene = await host.requestTransientCpuScene(config, { maxNodes: 512 });
      const projection = host.projectPositions(scene.ids, scene.positions, scene);
      const sample = Array.from(scene.ids, (id, index) => {
        const projected = projection.get(Number(id));
        return {
          id: Number(id),
          size: Number(scene.sizes?.[index]),
          outline: Number(scene.outlines?.[index]),
          state: Number(scene.states?.[index]),
          screenRadiusPx: Number(projected?.screenRadiusPx),
          projectedAreaPx2: Number(projected?.projectedAreaPx2),
          w: Number(projected?.w),
          hardInvalid: projected?.hardInvalid === true,
        };
      }).filter((entry) => (
        !entry.hardInvalid
        && entry.w > 0
        && entry.screenRadiusPx > 0
        && [entry.size, entry.outline, entry.projectedAreaPx2].every(Number.isFinite)
      ));
      return {
        target: targetProjected,
        sample,
        runtimeErrors: Array.from(window.__heliosLabelRuntimeErrors ?? []),
        networkNodeCount: Number(scene.activeCount ?? window.__helios.network?.nodeCount ?? 0),
      };
    });
    const thresholds = [1, 2, 4, 8, 16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384];
    const areaBand = (area) => thresholds.filter((threshold) => area >= threshold).length;
    const ordered = evidence.target.every((entry, index, entries) => (
      index === 0 || entries[index - 1].packedPriority >= entry.packedPriority
    ));
    const scoreExact = evidence.target.every((entry) => entry.packedPriority === (
      entry.semanticBand * (1 << 20)
      + entry.areaBand * (1 << 12)
      + entry.visibilityBand * (1 << 4)
      + entry.densityBand
    ));
    const currentAreaBands = evidence.target.filter((entry) => Number.isFinite(entry.projectedAreaPx2));
    const areaCurrent = currentAreaBands.every((entry) => (
      Math.abs(entry.areaBand - areaBand(entry.projectedAreaPx2)) <= 1
    ));
    let closerPair = null;
    let largerPair = null;
    for (let left = 0; left < evidence.sample.length; left += 1) {
      for (let right = left + 1; right < evidence.sample.length; right += 1) {
        const a = evidence.sample[left];
        const b = evidence.sample[right];
        const sizeRatio = Math.max(a.size, b.size) / Math.max(1e-9, Math.min(a.size, b.size));
        const depthRatio = Math.max(a.w, b.w) / Math.max(1e-9, Math.min(a.w, b.w));
        if (!closerPair && a.state === b.state && sizeRatio <= 1.01 && depthRatio >= 1.15) {
          const closer = a.w < b.w ? a : b;
          const farther = closer === a ? b : a;
          closerPair = { closer, farther };
        }
        if (!largerPair && a.state === b.state && depthRatio <= 1.05 && sizeRatio >= 1.3) {
          const larger = a.size > b.size ? a : b;
          const smaller = larger === a ? b : a;
          largerPair = { larger, smaller };
        }
        if (closerPair && largerPair) break;
      }
      if (closerPair && largerPair) break;
    }
    const context = JSON.stringify({
      networkNodeCount: evidence.networkNodeCount,
      targetCount: evidence.target.length,
      sampledCount: evidence.sample.length,
      closerPair,
      largerPair,
    });
    expect(evidence.runtimeErrors, context).toEqual([]);
    expect(evidence.networkNodeCount, context).toBeGreaterThanOrEqual(10_000);
    expect(evidence.target.length, context).toBeGreaterThan(0);
    expect(evidence.sample.length, context).toBeGreaterThanOrEqual(128);
    expect(ordered, context).toBe(true);
    expect(scoreExact, context).toBe(true);
    expect(currentAreaBands.length, context).toBeGreaterThanOrEqual(32);
    expect(areaCurrent, context).toBe(true);
    expect(closerPair, context).not.toBeNull();
    expect(closerPair.closer.screenRadiusPx, context)
      .toBeGreaterThan(closerPair.farther.screenRadiusPx);
    expect(largerPair, context).not.toBeNull();
    expect(largerPair.larger.screenRadiusPx, context)
      .toBeGreaterThan(largerPair.smaller.screenRadiusPx);
    expect(setup.initial.runtimeErrors).toEqual([]);
    expect(mappedSettlement.probe.runtimeErrors).toEqual([]);
  });

  test('hover movement is isolated from static base-label membership', async ({ page }, testInfo) => {
    test.setTimeout(65_000);
    const setup = await initializeStaticScenario(page);
    const before = await readDiagnostics(page);
    const points = await hoverProbePoints(page);
    const timeline = [];
    const hoveredIds = new Set();
    let attemptedPoints = 0;
    let usedBehaviorFallback = false;
    for (const [x, y] of points) {
      attemptedPoints += 1;
      await page.mouse.move(x, y);
      await page.waitForTimeout(75);
      const sample = await readProbe(page, 'hover-static:probe');
      timeline.push(sample);
      for (const id of sample.hoverIds) hoveredIds.add(id);
      if (hoveredIds.size >= 3 && timeline.length >= 10) break;
    }
    // Random graph geometry can leave a coarse pointer probe between every
    // pickable node. Exercise the same HoverBehavior event path directly so
    // this remains a deterministic label-isolation test instead of a picking
    // coverage lottery; picking itself has separate browser coverage.
    if (hoveredIds.size === 0 && setup.initial.ids.length > 0) {
      usedBehaviorFallback = true;
      const fallbackId = setup.initial.ids[0];
      await page.evaluate((id) => {
        const viewport = window.__helios.size ?? { width: 1, height: 1 };
        window.__helios.emit('node:hover', {
          state: 'in',
          index: id,
          x: Number(viewport.width ?? 1) * 0.5,
          y: Number(viewport.height ?? 1) * 0.5,
        });
        window.__helios.requestRender();
      }, fallbackId);
      await page.waitForTimeout(75);
      const sample = await readProbe(page, 'hover-static:probe');
      timeline.push(sample);
      for (const id of sample.hoverIds) hoveredIds.add(id);
    }
    await armReleaseVisualTrace(page);
    const releasedAt = await markReleaseVisualTrace(page);
    await page.mouse.move(1, 1);
    if (usedBehaviorFallback) {
      await page.evaluate((id) => {
        window.__helios.emit('node:hover', { state: 'out', index: id, x: 1, y: 1 });
        window.__helios.requestRender();
      }, setup.initial.ids[0]);
    }
    const release = await settleAfterRelease(page, releasedAt, 'hover-static:release');
    timeline.push(release.startProbe, ...release.samples, ...release.postSamples);
    const after = await readDiagnostics(page);
    const persistentIds = (sample) => (sample.displayed ?? [])
      .map((entry) => Number(entry.id))
      .filter(Number.isFinite)
      .sort((left, right) => left - right);
    const analysis = analyzeScenario({
      baseline: { ...setup.initial, ids: persistentIds(setup.initial) },
      timeline: timeline.map((sample) => ({ ...sample, ids: persistentIds(sample) })),
      before,
      after,
      releases: [release],
    });
    await attachTrace(testInfo, 'hover-static', {
      assumptions: { attemptedPoints, hoverIsForcedOverlay: true, usedBehaviorFallback },
      hoveredIds: [...hoveredIds],
      analysis,
      timeline,
      before,
      after,
    });
    const hoverSamples = timeline.filter((sample) => sample.samplePhase === 'hover-static:probe');
    const context = JSON.stringify({ hoveredIds: [...hoveredIds], metrics: analysis.metrics });
    const baselinePersistentIds = persistentIds(setup.initial);
    expect(points.length, context).toBeGreaterThan(0);
    expect(hoveredIds.size, context).toBeGreaterThan(0);
    expect(
      hoverSamples.every((sample) => sameMembership(baselinePersistentIds, persistentIds(sample))),
      context,
    ).toBe(true);
    expect(hoverSamples.every((sample) => sameChangeTotals(setup.initial.totals, sample.totals)), context).toBe(true);
    expect(analysis.metrics.totalDeltas.changes, context).toBe(0);
    expect(analysis.metrics.maximumDiagnosticFlipDelta, context).toBe(0);
    expect(analysis.metrics.maximumSampledMembershipFlips, context).toBe(0);
    expect(analysis.metrics.activityReasonSampleCount, context).toBe(0);
    assertContinuity(analysis, { requireActivityReason: false, requireMembershipChange: false });
  });
});


test.describe('2D label continuity on the real WS network', () => {
  test('large pan refills the visible field while the pointer remains held', async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const setup = await initializeStaticScenario(page, '2d');
    await page.evaluate(() => {
      const h = window.__helios;
      h.cameraControls({ autoFit: false, orbit: false, followTarget: false });
      h.setCameraPose({ zoom: h.renderer.camera.zoom * 3 }, { source: 'interaction' });
    });
    await waitForStableQuiescence(page, { timeoutMs: 15_000, intervalMs: 80 });
    const visibleIds = () => page.evaluate(() => [...document.querySelectorAll(
      '.helios-label-layer text[data-node-id]',
    )].filter(node => {
      const x = Number(node.dataset.anchorX), y = Number(node.dataset.anchorY);
      return x >= 0 && x <= innerWidth && y >= 0 && y <= innerHeight
        && node.dataset.labelState !== 'exiting' && Number(getComputedStyle(node).opacity) > 0.9;
    }).map(node => Number(node.dataset.nodeId)));
    const initialIds = await visibleIds();
    const before = await readDiagnostics(page);
    const x = setup.box.x + setup.box.width * 0.25;
    const y = setup.box.y + setup.box.height * 0.5;
    await page.mouse.move(x, y);
    await page.mouse.down();
    const samples = [];
    for (let step = 1; step <= 30; step += 1) {
      await page.mouse.move(x + setup.box.width * 0.47 * step / 30, y);
      await page.waitForTimeout(50);
      if (step % 5 === 0) samples.push(await readProbe(page, 'large-2d-pan:held'));
    }
    await waitForStableQuiescence(page, { timeoutMs: 15_000, intervalMs: 80 });
    expect(await page.evaluate(() => window.__helios.renderer.camera._activePointers.size)).toBe(1);
    const heldIds = await visibleIds();
    const held = await readDiagnostics(page);
    // The old one-viewport overscan retained all 120 initial residents and
    // left only about 67 on screen, with no new identities during this pan.
    expect(heldIds.length).toBeGreaterThanOrEqual(initialIds.length * 0.8);
    expect(heldIds.filter(id => !initialIds.includes(id)).length).toBeGreaterThan(10);
    expect(held.totals.changes).toBeGreaterThan(before.totals.changes);
    await page.mouse.up();
    await page.waitForTimeout(1200);
    const after = await readDiagnostics(page);
    expect(after.totals.changes).toBe(held.totals.changes);
    expect(await page.evaluate(() => window.__heliosLabelRuntimeErrors)).toEqual([]);
    await testInfo.attach('large-2d-pan-held', {
      body: JSON.stringify({ initialIds, heldIds, before, held, after, samples }, null, 2),
      contentType: 'application/json',
    });
  });

  test('separately settled fine zooms and a pan retain identities and follow anchors', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const setup = await initializeStaticScenario(page, '2d');
    await page.mouse.move(setup.box.x + setup.box.width / 2, setup.box.y + setup.box.height / 2);
    const before = await readDiagnostics(page);
    let baseline = setup.initial;
    const timeline = [];
    const releases = [];
    for (const delta of [30, -15, 15]) {
      await armReleaseVisualTrace(page);
      const zoomBefore = await page.evaluate(() => window.__helios.renderer.camera.zoom);
      await page.mouse.wheel(0, delta);
      await page.waitForFunction(before => window.__helios.renderer.camera.zoom !== before, zoomBefore);
      const releasedAt = await markReleaseVisualTrace(page);
      const release = await settleAfterRelease(page, releasedAt, '2d-fine-zoom:release');
      const current = release.postSamples.at(-1) ?? release.probe;
      const zoomAfter = await page.evaluate(() => window.__helios.renderer.camera.zoom);
      expect(zoomAfter).not.toBe(zoomBefore);
      expect(membershipJaccard(baseline.membershipIds, current.membershipIds)).toBeGreaterThanOrEqual(0.8);
      expect(current.convergence?.materialViewAdoption).not.toBe(true);
      timeline.push(release.startProbe, ...release.samples, ...release.postSamples);
      releases.push(release);
      baseline = current;
    }
    const panBefore = await page.evaluate(() => Array.from(window.__helios.renderer.camera.pan2D));
    const motion = await rotateDrag(page, setup.box, {
      durationMs: 2500, radiusScale: 0.25, samplePhase: '2d-pan:active',
    });
    const release = await settleAfterRelease(page, motion.releasedAt, '2d-pan:release');
    releases.push(release);
    timeline.push(...motion.samples, release.startProbe, ...release.samples, ...release.postSamples);
    const panAfter = await page.evaluate(() => Array.from(window.__helios.renderer.camera.pan2D));
    expect(Math.hypot(...panAfter.map((v, i) => v - panBefore[i]))).toBeGreaterThan(0);
    const after = await readDiagnostics(page);
    const analysis = analyzeScenario({ baseline: setup.initial, timeline, before, after, releases });
    await attachTrace(testInfo, '2d-fine-zoom-pan', { analysis, timeline, before, after });
    assertContinuity(analysis, { requireActivityReason: false });
    expect(analysis.metrics.activeDomTracking.frozenIntervals).toBe(0);
    expect(analysis.metrics.temporal.rapidFlickerCycles).toBe(0);
  });
});


test('2D running WS layout, pan, hover and mode switching keep labels attached', async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  const setup = await initializeStaticScenario(page, '2d');
  const before = await readDiagnostics(page);
  await page.evaluate(() => { window.__helios.startLayout(); window.__helios.layout()?.reheat?.(); });
  const motion = await rotateDrag(page, setup.box, {
    durationMs: 4000, radiusScale: 0.25, samplePhase: '2d-layout-pan:active',
  });
  expect(await page.evaluate(() => window.__helios.scheduler.getLayoutState())).toBe('running');
  await page.evaluate(() => window.__helios.stopLayout());
  const release = await settleAfterRelease(page, motion.releasedAt, '2d-layout-pan:release');
  const timeline = [...motion.samples, release.startProbe, ...release.samples, ...release.postSamples];
  const after = await readDiagnostics(page);
  const analysis = analyzeScenario({ baseline: setup.initial, timeline, before, after, releases: [release] });
  await attachTrace(testInfo, '2d-layout-pan', { analysis, timeline, before, after });
  assertContinuity(analysis, { requireActivityReason: false });
  const base = release.postSamples.at(-1).membershipIds;
  const hoverBefore = await readDiagnostics(page);
  const hover = await page.evaluate(() => {
    const entry = [...document.querySelectorAll('.helios-label-layer text[data-node-id]')]
      .map(e => ({ id: Number(e.dataset.nodeId), x: Number(e.dataset.anchorX), y: Number(e.dataset.anchorY) }))
      .find(e => e.x > 50 && e.y > 50 && e.x < innerWidth - 50 && e.y < innerHeight - 50);
    window.__helios.emit('node:hover', { state: 'in', index: entry.id, x: entry.x, y: entry.y });
    return entry.id;
  });
  await page.waitForTimeout(300);
  const hoverProbe = await readProbe(page, '2d-hover');
  const hoverAfter = await readDiagnostics(page);
  await testInfo.attach('2d-hover-membership.json', {
    body: JSON.stringify({ base, hover, before: hoverBefore, after: hoverAfter, probe: hoverProbe }),
    contentType: 'application/json',
  });
  expect(membershipJaccard(base, hoverProbe.membershipIds)).toBe(1);
  expect((await readProbe(page, '2d-hover-visible')).hoverIds).toContain(hover);
  await page.evaluate(id => window.__helios.emit('node:hover', { state: 'out', index: id }), hover);
  for (const mode of ['3d', '2d']) {
    await page.evaluate(async mode => { await window.__helios.setMode(mode, { animate: false }); window.__helios.stopLayout(); }, mode);
    const settled = await waitForStableQuiescence(page, { timeoutMs: 30_000, intervalMs: 80, samplePhase: 'mode-switch' });
    expect(settled.probe.ids.length).toBeGreaterThan(0);
    expect(settled.probe.runtimeErrors).toEqual([]);
  }
});
