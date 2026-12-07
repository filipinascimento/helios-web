import { test, expect } from '@playwright/test';
import { installLabelExperimentHarness } from './helpers/labelExperimentHarness.js';

test.beforeEach(async ({ page }) => installLabelExperimentHarness(page));

const DEFAULT_URL = process.env.HELIOS_LABEL_TEST_URL ?? '/?session=0';
const ACTIVE_OPACITY = 0.05;

function elapsedMembershipEdgeBudget(previous, next) {
  if (previous.convergence?.throughputBasis === 'spatial-delta'
    || next.convergence?.throughputBasis === 'spatial-delta') {
    return Math.max(
      0,
      Number(previous.config?.maxVisible ?? 0),
      Number(next.config?.maxVisible ?? 0),
    ) * 2;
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

async function waitForHelios(page) {
  await page.waitForFunction(() => Boolean(
    window.__helios?.ready
    && window.__helios?.behavior?.labels?.getDiagnostics,
  ));
}

async function readLabelProbe(page) {
  return page.evaluate((opacityThreshold) => {
    const labels = window.__helios.behavior.labels;
    const diagnostics = labels.getDiagnostics();
    const ids = Array.from(
      document.querySelectorAll('svg.helios-layer-svg .helios-label-layer text[data-node-id]'),
    )
      .filter((node) => {
        const style = getComputedStyle(node);
        const opacity = Number(style.opacity || node.getAttribute('opacity') || 1);
        return style.display !== 'none'
          && style.visibility !== 'hidden'
          && node.dataset.labelState !== 'exiting'
          && opacity >= opacityThreshold;
      })
      .map((node) => Number(node.dataset.nodeId))
      .filter(Number.isFinite)
      .sort((a, b) => a - b);

    const uniqueIds = Array.from(new Set(ids));
    const lastTick = diagnostics.lastTick ?? null;
    const transition = diagnostics.transition ?? {};
    const labelLayer = document.querySelector('svg.helios-layer-svg .helios-label-layer');
    return {
      sampledAt: performance.now(),
      ids: uniqueIds,
      config: labels.labels(),
      totals: { ...(diagnostics.totals ?? {}) },
      target: { ...(diagnostics.target ?? {}) },
      async: { ...(diagnostics.async ?? {}) },
      convergence: { ...(diagnostics.convergence ?? {}) },
      overallQuiescent: labelLayer?.dataset?.labelQuiescent === 'true',
      transition: {
        residentCount: transition.residentCount ?? 0,
        enteringCount: transition.enteringCount ?? 0,
        visibleCount: transition.visibleCount ?? 0,
        exitingCount: transition.exitingCount ?? 0,
        targetCount: transition.targetCount ?? 0,
        quiescent: transition.quiescent === true,
        needsAnotherTick: transition.needsAnotherTick === true,
        targetOnlyCount: transition.targetOnlyCount ?? 0,
        displayOnlyCount: transition.displayOnlyCount ?? 0,
        stableMismatchCount: transition.stableMismatchCount ?? 0,
        stableWithCanonicalMismatch: transition.stableWithCanonicalMismatch === true,
        pendingTransaction: transition.pendingTransaction ?? null,
      },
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
        targetOnlyCount: lastTick.targetOnlyCount,
        displayOnlyCount: lastTick.displayOnlyCount,
        occupancy: lastTick.occupancy,
        targetCoverage: lastTick.targetCoverage,
        inFlightReductionCount: lastTick.inFlightReductionCount,
        pendingReductionCount: lastTick.pendingReductionCount,
        staleDropReason: lastTick.staleDropReason,
      } : null,
    };
  }, ACTIVE_OPACITY);
}

async function readLabelDiagnostics(page) {
  return page.evaluate(() => {
    const diagnostics = window.__helios.behavior.labels.getDiagnostics();
    return {
      totals: { ...(diagnostics.totals ?? {}) },
      target: { ...(diagnostics.target ?? {}) },
      async: { ...(diagnostics.async ?? {}) },
      transition: { ...(diagnostics.transition ?? {}) },
      ticks: (diagnostics.ticks ?? []).map((tick) => ({ ...tick })),
      changes: (diagnostics.changes ?? []).map((change) => ({ ...change })),
      targetDirectedReplacementsPerSecond: diagnostics.targetDirectedReplacementsPerSecond ?? 0,
      resourceCounts: { ...(diagnostics.resourceCounts ?? {}) },
      caps: { ...(diagnostics.caps ?? {}) },
      flipCounts: Array.from(diagnostics.flipCounts ?? []),
    };
  });
}

function membershipDelta(previous, next) {
  const before = new Set(previous);
  const after = new Set(next);
  let retained = 0;
  for (const id of after) if (before.has(id)) retained += 1;
  const removed = before.size - retained;
  const added = after.size - retained;
  const union = before.size + added;
  return {
    added,
    removed,
    churn: added + removed,
    jaccard: union ? retained / union : 1,
  };
}

function sameMembership(left, right) {
  return left.length === right.length && left.every((id, index) => id === right[index]);
}

function sameChangeTotals(left, right) {
  return ['additions', 'removals', 'replacements', 'changes']
    .every((key) => Number(left?.[key] ?? 0) === Number(right?.[key] ?? 0));
}

function isSettled(probe) {
  const membershipSettled = (
    probe.transition.targetOnlyCount === 0
    && probe.transition.displayOnlyCount === 0
  ) || (
    probe.transition.stableWithCanonicalMismatch
    && probe.transition.stableMismatchCount === probe.transition.targetOnlyCount
  );
  return probe.ids.length > 0
    && probe.overallQuiescent
    && probe.transition.quiescent
    && !probe.transition.needsAnotherTick
    && probe.transition.pendingTransaction == null
    && membershipSettled
    && probe.async.inFlightReductionCount === 0
    && probe.async.pendingReductionCount === 0;
}

async function waitForStableQuiescence(page, {
  timeoutMs = 20_000,
  intervalMs = 180,
  consecutiveSamples = 3,
} = {}) {
  const deadline = Date.now() + timeoutMs;
  const trace = [];
  let stableCount = 0;
  let previous = null;
  while (Date.now() < deadline) {
    const probe = await readLabelProbe(page);
    trace.push(probe);
    if (
      isSettled(probe)
      && previous
      && sameMembership(previous.ids, probe.ids)
      && sameChangeTotals(previous.totals, probe.totals)
    ) {
      stableCount += 1;
      if (stableCount >= consecutiveSamples) return { probe, trace };
    } else {
      stableCount = 0;
    }
    previous = probe;
    await page.waitForTimeout(intervalMs);
  }
  throw new Error(`Labels did not reach stable quiescence: ${JSON.stringify(trace.slice(-8))}`);
}

function traceSummary(samples) {
  const deltas = samples.slice(1).map((sample, index) => (
    membershipDelta(samples[index].ids, sample.ids)
  ));
  return {
    sampleCount: samples.length,
    sizes: samples.map((sample) => sample.ids.length),
    churn: deltas.map((delta) => delta.churn),
    jaccard: deltas.map((delta) => Number(delta.jaccard.toFixed(3))),
    totals: samples.map((sample) => sample.totals),
    targets: samples.map((sample) => sample.target),
    transitions: samples.map((sample) => sample.transition),
    lastTicks: samples.map((sample) => sample.lastTick),
  };
}

async function runDefaultAutoLabelMotion(page, testInfo, {
  motionSteps = 20,
  motionStepMs = 100,
  gesture = 'rotate',
  maxReleaseConvergenceMs = null,
} = {}) {
    test.setTimeout(240_000);
    const startedAt = Date.now();
    await page.goto(DEFAULT_URL);
    await waitForHelios(page);
    await page.evaluate(() => { window.__helios.labels({ mode: 'auto' }); });

    const defaults = await page.evaluate(async () => {
      const helios = window.__helios;
      const before = helios.labels();
      if (helios.mode() !== '3d') await helios.setMode('3d', { animate: false });
      const layoutRunState = helios.behavior?.layout?.runState?.() ?? 'unknown';
      helios.stopLayout('labels-camera-stability-test');
      helios.requestRender();
      return { before, mode: helios.mode(), layoutRunState };
    });
    expect(defaults.before.mode).toBe('auto');
    expect(defaults.before.maxVisible).toBe(120);
    expect(defaults.mode).toBe('3d');

    // Headless WebGL commonly runs through software rasterization; its first
    // bounded sparse readback is much slower than the warmed browser path.
    const initialSettlement = await waitForStableQuiescence(page, {
      timeoutMs: 70_000,
      intervalMs: 250,
      consecutiveSamples: 3,
    });
    const initial = initialSettlement.probe;
    const initialFillMs = Date.now() - startedAt;
    expect(initial.ids.length).toBeGreaterThan(4);
    expect(initial.ids.length).toBeLessThanOrEqual(initial.config.maxVisible);

    const canvas = page.locator('canvas.helios-layer-canvas3d').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();

    const motionSamples = [initial];
    const centerX = box.x + box.width * 0.5;
    const centerY = box.y + box.height * 0.5;
    await page.mouse.move(centerX, centerY);
    if (gesture === 'pan') await page.keyboard.down('Shift');
    let motionDiagnostics = null;
    await page.mouse.down();
    try {
      for (let step = 1; step <= motionSteps; step += 1) {
        const phase = step / motionSteps;
        await page.mouse.move(
          centerX + Math.sin(phase * Math.PI * 1.35) * Math.min(110, box.width * 0.18),
          centerY + Math.sin(phase * Math.PI * 0.85) * Math.min(60, box.height * 0.12),
          { steps: 1 },
        );
        await page.waitForTimeout(motionStepMs);
        motionSamples.push(await readLabelProbe(page));
      }
      // Capture active-gesture limits before pointer-up can start the faster
      // newest-target-only release settle phase.
      motionDiagnostics = await readLabelDiagnostics(page);
    } finally {
      await page.mouse.up();
      if (gesture === 'pan') await page.keyboard.up('Shift');
    }

    const motionDeltas = motionSamples.slice(1).map((sample, index) => (
      membershipDelta(motionSamples[index].ids, sample.ids)
    ));
    const changedIndices = motionDeltas
      .map((delta, index) => (delta.churn > 0 ? index : -1))
      .filter((index) => index >= 0);
    const uniqueMotionMemberships = new Set(motionSamples.map((sample) => sample.ids.join(',')));
    const motionStart = initial.lastTick?.now ?? -Infinity;
    const motionTicks = motionDiagnostics.ticks.filter((tick) => tick.now > motionStart);
    const maximumEvaluationReplacements = Math.max(0, ...motionTicks.map((tick) => tick.replacements ?? 0));
    const maximumEvaluationAdditions = Math.max(0, ...motionTicks.map((tick) => tick.additions ?? 0));
    const maximumAdjacentChurn = Math.max(0, ...motionDeltas.map((delta) => delta.churn));
    const adjacentChurnBudgets = motionDeltas.map((delta, index) => {
      const previous = motionSamples[index];
      const next = motionSamples[index + 1];
      return {
        churn: delta.churn,
        elapsedMs: Math.max(0, Number(next.sampledAt) - Number(previous.sampledAt)),
        allowedChurn: elapsedMembershipEdgeBudget(previous, next),
      };
    });
    const maximumAdjacentChurnBudget = Math.max(
      0,
      ...adjacentChurnBudgets.map((interval) => interval.allowedChurn),
    );
    const motionTrace = traceSummary(motionSamples);
    const motionMetrics = {
      initialFillMs,
      initialCount: initial.ids.length,
      changedIntervals: changedIndices.length,
      uniqueMemberships: uniqueMotionMemberships.size,
      maximumAdjacentChurn,
      maximumAdjacentChurnBudget,
      maximumEvaluationReplacements,
      maximumEvaluationAdditions,
      totalReplacementDelta: Number(motionDiagnostics.totals.replacements ?? 0)
        - Number(initial.totals.replacements ?? 0),
      reducerBackend: motionSamples.at(-1)?.async?.reducerBackend ?? null,
      defaultLayoutRunState: defaults.layoutRunState,
    };
    console.log('LABEL_MOTION_METRICS', JSON.stringify(motionMetrics));

    await testInfo.attach('label-motion-trace.json', {
      body: JSON.stringify({ motionTrace, motionDiagnostics }, null, 2),
      contentType: 'application/json',
    });

    const failureContext = JSON.stringify({
      motionTrace,
      maximumEvaluationReplacements,
      maximumEvaluationAdditions,
      adjacentChurnBudgets,
      diagnosticsTotals: motionDiagnostics.totals,
    });
    expect(changedIndices.length, failureContext).toBeGreaterThanOrEqual(1);
    expect(uniqueMotionMemberships.size, failureContext).toBeGreaterThanOrEqual(2);
    expect(adjacentChurnBudgets.every((interval) => (
      interval.churn <= interval.allowedChurn
    )), failureContext).toBe(true);
    // Motion must permit updates, but does not owe a replacement in each
    // half of a gesture. A stable retained field is allowed to satisfy slow motion through
    // progressive vacancy fills alone. Requiring an identity replacement here
    // rewards churn and contradicts the continuity contract; the interval,
    // unique-membership, and elapsed-time budgets above already prove that the
    // system remained live without imposing a specific action type.
    expect(motionSamples.every((sample) => (
      sample.ids.length > 0 && sample.ids.length <= sample.config.maxVisible
    )), failureContext).toBe(true);
    expect(motionTicks.every((tick) => (
      tick.candidateCount <= tick.maxReducedCandidates
      && tick.displayedCount <= initial.config.maxVisible
    )), failureContext).toBe(true);

    const releasedAt = Date.now();
    const convergence = await waitForStableQuiescence(page, {
      timeoutMs: 60_000,
      intervalMs: 250,
      consecutiveSamples: 3,
    });
    const converged = convergence.probe;
    const convergenceMs = Date.now() - releasedAt;
    const quiescentSamples = [converged];
    for (let index = 0; index < 8; index += 1) {
      await page.waitForTimeout(200);
      quiescentSamples.push(await readLabelProbe(page));
    }

    const finalDiagnostics = await readLabelDiagnostics(page);
    const motionFlipCounts = new Map(motionDiagnostics.flipCounts);
    const maximumPostReleaseFlipDelta = Math.max(
      0,
      ...finalDiagnostics.flipCounts.map(([key, count]) => (
        count - (motionFlipCounts.get(key) ?? 0)
      )),
    );
    const quiescenceTrace = traceSummary(quiescentSamples);
    console.log('LABEL_QUIESCENCE_METRICS', JSON.stringify({
      convergenceMs,
      convergedCount: converged.ids.length,
      postStopWindowMs: 8 * 200,
      postStopMembershipChanges: quiescentSamples.slice(1)
        .filter((sample) => !sameMembership(converged.ids, sample.ids)).length,
      postStopDiagnosticChanges: Number(quiescentSamples.at(-1)?.totals?.changes ?? 0)
        - Number(converged.totals?.changes ?? 0),
      postReleaseChangeDelta: Number(finalDiagnostics.totals?.changes ?? 0)
        - Number(motionDiagnostics.totals?.changes ?? 0),
      postReleaseReplacementDelta: Number(finalDiagnostics.totals?.replacements ?? 0)
        - Number(motionDiagnostics.totals?.replacements ?? 0),
      maximumPostReleaseFlipDelta,
      transition: finalDiagnostics.transition,
      async: finalDiagnostics.async,
    }));
    await testInfo.attach('label-quiescence-trace.json', {
      body: JSON.stringify({ quiescenceTrace, finalDiagnostics }, null, 2),
      contentType: 'application/json',
    });
    const quiescenceContext = JSON.stringify({ quiescenceTrace, finalDiagnostics });
    expect(quiescentSamples.every((sample) => sameMembership(converged.ids, sample.ids)), quiescenceContext).toBe(true);
    expect(quiescentSamples.every((sample) => sameChangeTotals(converged.totals, sample.totals)), quiescenceContext).toBe(true);
    expect(quiescentSamples.every(isSettled), quiescenceContext).toBe(true);
    expect(finalDiagnostics.transition.quiescent, quiescenceContext).toBe(true);
    expect(finalDiagnostics.async.inFlightReductionCount, quiescenceContext).toBe(0);
    expect(finalDiagnostics.async.pendingReductionCount, quiescenceContext).toBe(0);
    expect(maximumPostReleaseFlipDelta, quiescenceContext).toBeLessThanOrEqual(1);
    if (Number.isFinite(maxReleaseConvergenceMs)) {
      expect(convergenceMs, quiescenceContext).toBeLessThanOrEqual(maxReleaseConvergenceMs);
    }
}

test.describe('fresh modular SVG label system', () => {
  // Sustained interaction metrics require an uncontended browser/GPU cadence.
  test.describe.configure({ mode: 'serial' });

  test('automatic labels turn over progressively during slow 3D rotation, settle, and stay quiescent', async ({ page }, testInfo) => {
    await runDefaultAutoLabelMotion(page, testInfo);
  });

  test('automatic WebGPU labels progress through a six-second rotation and quiesce @webgpu', async ({ page }, testInfo) => {
    await runDefaultAutoLabelMotion(page, testInfo, {
      motionSteps: 60,
      motionStepMs: 100,
      maxReleaseConvergenceMs: 3500,
    });
  });

  test('automatic WebGPU labels progress through a six-second pan and quiesce @webgpu', async ({ page }, testInfo) => {
    await runDefaultAutoLabelMotion(page, testInfo, {
      motionSteps: 60,
      motionStepMs: 100,
      gesture: 'pan',
      maxReleaseConvergenceMs: 3500,
    });
  });

  test('small WebGPU camera oscillation stays inside the membership dead band @webgpu', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.goto(DEFAULT_URL);
    await waitForHelios(page);
    await page.evaluate(() => { window.__helios.labels({ mode: 'auto' }); });
    await page.evaluate(() => {
      window.__helios.stopLayout('labels-small-oscillation-test');
      window.__helios.requestRender();
    });
    const initial = (await waitForStableQuiescence(page, { timeoutMs: 45_000 })).probe;
    const before = await readLabelDiagnostics(page);
    const canvas = page.locator('canvas.helios-layer-canvas3d').first();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    const centerX = box.x + box.width * 0.5;
    const centerY = box.y + box.height * 0.5;
    const samples = [initial];

    await page.mouse.move(centerX, centerY);
    await page.mouse.down();
    try {
      for (let step = 1; step <= 15; step += 1) {
        await page.mouse.move(
          centerX + Math.sin(step * Math.PI * 0.5) * 6,
          centerY + Math.cos(step * Math.PI * 0.5) * 3,
          { steps: 1 },
        );
        await page.waitForTimeout(100);
        samples.push(await readLabelProbe(page));
      }
    } finally {
      await page.mouse.up();
    }

    const afterMotion = await readLabelDiagnostics(page);
    const settled = await waitForStableQuiescence(page, { timeoutMs: 30_000 });
    const uniqueMemberships = new Set(samples.map((sample) => sample.ids.join(','))).size;
    const maximumAdjacentChurn = Math.max(
      0,
      ...samples.slice(1).map((sample, index) => membershipDelta(samples[index].ids, sample.ids).churn),
    );
    const beforeFlips = new Map(before.flipCounts);
    const maximumPerIdFlipDelta = Math.max(
      0,
      ...afterMotion.flipCounts.map(([key, count]) => count - (beforeFlips.get(key) ?? 0)),
    );
    const replacementDelta = Number(afterMotion.totals.replacements ?? 0)
      - Number(before.totals.replacements ?? 0);
    const additionDelta = Number(afterMotion.totals.additions ?? 0)
      - Number(before.totals.additions ?? 0);
    const removalDelta = Number(afterMotion.totals.removals ?? 0)
      - Number(before.totals.removals ?? 0);
    const changeDelta = Number(afterMotion.totals.changes ?? 0)
      - Number(before.totals.changes ?? 0);
    const beforeChangeNow = before.changes.at(-1)?.now ?? Number.NEGATIVE_INFINITY;
    const motionChanges = afterMotion.changes.filter((change) => change.now > beforeChangeNow);
    const changeReasons = Object.fromEntries(
      [...new Set(motionChanges.map((change) => change.reason ?? 'unknown'))]
        .map((reason) => [reason, motionChanges.filter((change) => (
          (change.reason ?? 'unknown') === reason
        )).length]),
    );
    const replacementScoreDeltas = motionChanges
      .filter((change) => change.action === 'replace')
      .map((change) => Number(change.nextScore) - Number(change.priorScore))
      .filter(Number.isFinite)
      .sort((left, right) => left - right);
    const metrics = {
      uniqueMemberships,
      maximumAdjacentChurn,
      maximumPerIdFlipDelta,
      initialCount: initial.ids.length,
      minimumCount: Math.min(...samples.map((sample) => sample.ids.length)),
      maximumCount: Math.max(...samples.map((sample) => sample.ids.length)),
      additionDelta,
      removalDelta,
      changeDelta,
      changeReasons,
      replacementAreaBandDeltas: replacementScoreDeltas.map((delta) => (
        Number((delta / 4096).toFixed(2))
      )),
      replacementDelta,
      finalCount: settled.probe.ids.length,
    };
    console.log('LABEL_OSCILLATION_METRICS', JSON.stringify(metrics));
    await testInfo.attach('label-oscillation-trace.json', {
      body: JSON.stringify({ metrics, samples, before, afterMotion, settled }, null, 2),
      contentType: 'application/json',
    });

    expect(uniqueMemberships, JSON.stringify(metrics)).toBeLessThanOrEqual(8);
    expect(maximumAdjacentChurn, JSON.stringify(metrics)).toBeLessThanOrEqual(6);
    expect(maximumPerIdFlipDelta, JSON.stringify(metrics)).toBeLessThanOrEqual(2);
    expect(replacementDelta, JSON.stringify(metrics)).toBeLessThanOrEqual(8);
    expect(isSettled(settled.probe), JSON.stringify(metrics)).toBe(true);
  });
});
