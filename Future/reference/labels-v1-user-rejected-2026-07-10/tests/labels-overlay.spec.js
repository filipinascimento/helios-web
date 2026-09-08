import { test, expect } from '@playwright/test';

async function waitForHelios(page) {
  await page.waitForFunction(() =>
    Boolean(window.__helios && window.__helios.ready && window.__HELIOS_DIAGNOSTICS__?.ready === true),
  );
}

async function enableLabels(page, options = {}) {
  await page.evaluate((cfg) => {
    window.__helios.labels({ enabled: true, maxVisible: 24, ...cfg });
    window.__helios.requestRender();
  }, options);
}

async function waitForLabels(page, minCount = 1) {
  await page.waitForFunction((count) => {
    const texts = Array.from(document.querySelectorAll('svg.helios-layer-svg .helios-label-layer text'));
    return texts.filter((el) => getComputedStyle(el).display !== 'none').length >= count;
  }, minCount);
}

async function readLabelSnapshot(page) {
  return page.evaluate(() => {
    const texts = Array.from(document.querySelectorAll('svg.helios-layer-svg .helios-label-layer text'));
    return texts
      .filter((el) => getComputedStyle(el).display !== 'none')
      .map((el) => ({
        id: Number(el.dataset.nodeId),
        role: el.dataset.labelRole ?? '',
        text: el.textContent ?? '',
        x: Number(el.getAttribute('x') ?? NaN),
        y: Number(el.getAttribute('y') ?? NaN),
        opacity: Number(getComputedStyle(el).opacity || 1),
      }));
  });
}

async function resetLabelDebugStats(page) {
  await page.evaluate(() => window.__helios?._labels?.resetDebugStats?.());
}

async function readLabelDebugStats(page) {
  return page.evaluate(() => window.__helios?._labels?.debugStats?.() ?? null);
}

async function readControllerLabelIds(page) {
  return page.evaluate(() => (
    window.__helios?._labels?._visibleEntries?.map((entry) => Number(entry.id)) ?? []
  ));
}

function idsFor(entries, role = 'base', options = {}) {
  const minOpacity = Number(options.minOpacity ?? 0);
  return entries
    .filter((entry) => (
      (role ? entry.role === role : true)
      && Number.isFinite(entry.id)
      && Number(entry.opacity ?? 1) > minOpacity
    ))
    .map((entry) => entry.id);
}

function adjacentChurn(samples) {
  let max = 0;
  for (let i = 1; i < samples.length; i += 1) {
    const prev = new Set(samples[i - 1]);
    const next = new Set(samples[i]);
    let shared = 0;
    for (const id of next) if (prev.has(id)) shared += 1;
    max = Math.max(max, (prev.size - shared) + (next.size - shared));
  }
  return max;
}

function adjacentJaccard(samples) {
  let min = 1;
  for (let i = 1; i < samples.length; i += 1) {
    const prev = new Set(samples[i - 1]);
    const next = new Set(samples[i]);
    const union = new Set([...prev, ...next]);
    let shared = 0;
    for (const id of next) if (prev.has(id)) shared += 1;
    min = Math.min(min, union.size ? shared / union.size : 1);
  }
  return min;
}

function jaccard(a, b) {
  const prev = new Set(a);
  const next = new Set(b);
  const union = new Set([...prev, ...next]);
  if (!union.size) return 1;
  let shared = 0;
  for (const id of next) if (prev.has(id)) shared += 1;
  return shared / union.size;
}

async function findNodeHit(page) {
  return page.evaluate(async () => {
    const helios = window.__helios;
    await helios.renderAttributeTracking?.();
    const targets = helios.attributeTracker?.lastTargets;
    if (!targets?.node) return null;
    const all = await helios.renderer.readPixels(targets.node, {
      x: 0,
      y: 0,
      width: targets.node.width,
      height: targets.node.height,
    });
    const bytes = all instanceof Uint8Array ? all : new Uint8Array(all);
    const decode = (offset) => bytes[offset] + (bytes[offset + 1] << 8) + (bytes[offset + 2] << 16) + (bytes[offset + 3] << 24) - 1;
    for (let y = 0; y < targets.node.height; y += 1) {
      for (let x = 0; x < targets.node.width; x += 1) {
        const index = decode((y * targets.node.width + x) * 4);
        if (index >= 0) return { x, y, index };
      }
    }
    return null;
  });
}

test.describe('svg labels overlay', () => {
  test.describe.configure({ mode: 'serial' });

  test('labels are optional, capped, and deterministic for same view', async ({ page }) => {
    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=800');
    await waitForHelios(page);

    const initialCount = (await readLabelSnapshot(page)).length;
    expect(initialCount).toBe(0);

    await enableLabels(page, { maxVisible: 25 });
    await waitForLabels(page);
    await page.waitForTimeout(220);

    const first = await readLabelSnapshot(page);
    expect(first.length).toBeGreaterThan(0);
    expect(first.length).toBeLessThanOrEqual(25);
    for (const entry of first) {
      expect(Number.isFinite(entry.id)).toBeTruthy();
      expect(Number.isFinite(entry.x)).toBeTruthy();
      expect(Number.isFinite(entry.y)).toBeTruthy();
    }

    const idsA = first.map((entry) => entry.id);
    await page.evaluate(() => {
      window.__helios.labels({ enabled: false });
      window.__helios.requestRender();
    });
    await page.waitForFunction(() => {
      const texts = Array.from(document.querySelectorAll('svg.helios-layer-svg .helios-label-layer text'));
      return texts.filter((el) => getComputedStyle(el).display !== 'none').length === 0;
    });

    await enableLabels(page, { maxVisible: 25 });
    await waitForLabels(page);
    await page.waitForTimeout(220);
    const idsB = (await readLabelSnapshot(page)).map((entry) => entry.id).sort((a, b) => a - b);
    for (const id of idsA) expect(idsB).toContain(id);
    expect(idsB.length).toBeLessThanOrEqual(25);
  });

  test('labels reposition when camera pans', async ({ page }) => {
    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=800');
    await waitForHelios(page);
    await enableLabels(page, { maxVisible: 20 });
    await waitForLabels(page);

    const before = await readLabelSnapshot(page);
    const first = before[0];
    expect(first).toBeTruthy();

    const canvas = page.locator('canvas.helios-layer-canvas3d').first();
    const box = await canvas.boundingBox();
    expect(box).toBeTruthy();

    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5 + 100, box.y + box.height * 0.5 + 40);
    await page.mouse.up();

    await page.waitForTimeout(120);
    const after = await readLabelSnapshot(page);
    const match = after.find((entry) => entry.id === first.id);
    expect(match).toBeTruthy();
    expect(Math.abs(match.x - first.x) + Math.abs(match.y - first.y)).toBeGreaterThan(1);
  });

  test('selected labels for filtered-out nodes are removed without fade linger', async ({ page }) => {
    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=200');
    await waitForHelios(page);

    await page.evaluate(() => {
      window.__helios.behavior.selection.selectNodes([10, 20], { mode: 'replace' });
      window.__helios.labels({
        enabled: true,
        selectionMode: 'selected-only',
        selectedOnlySpaceAware: false,
        source: '$id',
        maxVisible: 8,
        stabilityFadeMs: 800,
      });
      window.__helios.requestRender();
    });
    await page.waitForFunction(() => {
      const ids = Array.from(document.querySelectorAll('svg.helios-layer-svg .helios-label-layer text'))
        .filter((el) => getComputedStyle(el).display !== 'none')
        .map((el) => Number(el.dataset.nodeId));
      return ids.includes(10) && ids.includes(20);
    });

    await page.evaluate(() => {
      window.__helios.setGraphFilter({
        nodeSelection: new Uint32Array([20]),
        scope: 'render',
      });
      window.__helios.requestRender();
    });
    await page.waitForFunction(() => {
      const filter = window.__helios.getGraphFilter?.();
      return filter?.enabled === true && filter.nodeCount === 1;
    });
    await page.waitForFunction(() => {
      const ids = Array.from(document.querySelectorAll('svg.helios-layer-svg .helios-label-layer text'))
        .filter((el) => getComputedStyle(el).display !== 'none')
        .map((el) => Number(el.dataset.nodeId));
      return ids.includes(20) && !ids.includes(10);
    });

    const after = await readLabelSnapshot(page);
    const ids = after.map((entry) => entry.id);
    expect(ids).toContain(20);
    expect(ids).not.toContain(10);
  });

  test('@webgpu default app labels turn over progressively during 3D rotation and settle on release', async ({ page }) => {
    test.setTimeout(60_000);
    await page.goto('/?session=0');
    await waitForHelios(page);
    const runtime = await page.evaluate(() => ({
      navigatorGpu: Boolean(navigator.gpu),
      deviceType: window.__helios?.renderer?.device?.type ?? null,
    }));
    test.skip(runtime.navigatorGpu !== true || runtime.deviceType !== 'webgpu', 'WebGPU is unavailable in this browser session.');
    await enableLabels(page, {
      maxVisible: 120,
      selectionMode: 'ranked',
    });
    await waitForLabels(page, 24);
    const initialVisibleCount = idsFor(
      await readLabelSnapshot(page),
      'base',
      { minOpacity: 0.5 },
    ).length;
    expect(initialVisibleCount).toBeGreaterThanOrEqual(40);
    expect(initialVisibleCount).toBeLessThanOrEqual(120);
    await resetLabelDebugStats(page);

    const canvas = page.locator('canvas.helios-layer-canvas3d');
    expect(await canvas.count()).toBe(1);
    const box = await canvas.boundingBox();
    expect(box).toBeTruthy();
    const samples = [idsFor(await readLabelSnapshot(page), 'base', { minOpacity: 0.5 })];
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.mouse.down();
    for (let i = 1; i <= 60; i += 1) {
      const t = i / 60;
      await page.mouse.move(
        box.x + box.width * 0.5 + Math.sin(t * Math.PI * 1.2) * 80,
        box.y + box.height * 0.5 + Math.sin(t * Math.PI * 0.8) * 45,
        { steps: 3 },
      );
      await page.waitForTimeout(100);
      if (i % 5 === 0) {
        samples.push(idsFor(await readLabelSnapshot(page), 'base', { minOpacity: 0.5 }));
      }
    }
    const liveStats = await readLabelDebugStats(page);
    expect(liveStats.reprojectReconcileCount).toBeGreaterThan(0);
    expect(liveStats.motionRefreshCount).toBe(0);
    const liveEntered = liveStats.recentUpdates.reduce((sum, entry) => sum + entry.enteredIds.length, 0);
    const initialIds = new Set(samples[0]);
    const uniqueMotionIds = new Set(samples.flat());
    const changedIntervals = samples.slice(1).filter((ids, index) => (
      ids.some((id) => !new Set(samples[index]).has(id))
    ));
    const laterChangedIntervals = samples.slice(Math.ceil(samples.length / 2)).filter((ids, index) => (
      ids.some((id) => !new Set(samples[Math.ceil(samples.length / 2) + index - 1] ?? []).has(id))
    ));
    expect(liveEntered, JSON.stringify({
      liveStats,
      sampleSizes: samples.map((ids) => ids.length),
      sampleJaccard: samples.map((ids) => jaccard(samples[0], ids)),
    })).toBeGreaterThan(0);
    expect(changedIntervals.length).toBeGreaterThanOrEqual(4);
    expect(laterChangedIntervals.length).toBeGreaterThanOrEqual(2);
    expect(uniqueMotionIds.size - initialIds.size).toBeGreaterThanOrEqual(12);
    expect(liveStats.totalTemporalReplacements).toBeGreaterThan(0);
    await page.mouse.up();
    const releaseIds = idsFor(await readLabelSnapshot(page), 'base', { minOpacity: 0.5 });
    const releaseStats = await readLabelDebugStats(page);
    const fullAtRelease = releaseStats.fullReconcileCount;
    const postReleaseSamples = [];
    for (let i = 0; i < 50; i += 1) {
      await page.waitForTimeout(50);
      postReleaseSamples.push(idsFor(await readLabelSnapshot(page), 'base', { minOpacity: 0.5 }));
    }

    const stats = await readLabelDebugStats(page);
    expect(samples.every((ids) => ids.length > 0)).toBeTruthy();
    const releaseSet = new Set(releaseIds);
    expect(postReleaseSamples.every((ids) => ids.every((id) => releaseSet.has(id)))).toBeTruthy();
    expect(postReleaseSamples.every((ids, index) => (
      index === 0 || ids.length <= postReleaseSamples[index - 1].length
    ))).toBeTruthy();
    const postReleaseExitLimit = Math.max(8, Math.ceil(releaseIds.length * 0.1));
    expect(releaseIds.length - postReleaseSamples.at(-1).length).toBeLessThanOrEqual(postReleaseExitLimit);
    expect(stats.totalEntered).toBe(releaseStats.totalEntered);
    expect(stats.totalExited - releaseStats.totalExited).toBeLessThanOrEqual(postReleaseExitLimit);
    expect(stats.recentUpdates.some((entry) => entry.reason === 'view-settle')).toBeFalsy();
    expect(stats.recentUpdates.some((entry) => entry.reason === 'motion-pool-refresh')).toBeFalsy();
    expect(stats.fullReconcileCount).toBe(fullAtRelease);
    expect(stats.fullReconcileCount).toBe(0);
    expect(stats.transitionRefillCount).toBe(0);
    expect(Math.max(...stats.recentUpdates.map((entry) => entry.enteredIds.length), 0)).toBeLessThanOrEqual(4);
    expect(Math.max(...stats.recentUpdates.map((entry) => entry.candidateCount), 0)).toBeLessThanOrEqual(360);
  });

  test('@webgpu WebGPU small-world labels stay bounded during GPU layout and 3D rotation', async ({ page }) => {
    await page.goto('/?renderer=webgpu&layout=gpuforce&mode=3d&nodes=20000&dataset=small-world&session=0&restoreNetwork=0');
    await waitForHelios(page);
    const runtime = await page.evaluate(() => ({
      navigatorGpu: Boolean(navigator.gpu),
      deviceType: window.__helios?.renderer?.device?.type ?? null,
      graphLayer: window.__helios?.renderer?.graphLayer?.constructor?.name ?? null,
      layoutType: window.__helios?.layout?.()?.constructor?.name ?? null,
      delegateBackend: window.__helios?.positions?.()?.delegate?._webgpu ? 'webgpu' : null,
    }));
    test.skip(runtime.navigatorGpu !== true || runtime.deviceType !== 'webgpu', 'WebGPU is unavailable in this browser session.');
    expect(runtime.graphLayer).toBe('GraphLayerWebGPU');
    expect(runtime.layoutType).toBe('GpuForceLayout');
    expect(runtime.delegateBackend).toBe('webgpu');

    await enableLabels(page, {
      source: '$id',
      maxVisible: 24,
      stabilityFadeMs: 120,
    });
    await waitForLabels(page, 4);
    await resetLabelDebugStats(page);

    const canvas = page.locator('canvas.helios-layer-canvas3d').first();
    const box = await canvas.boundingBox();
    expect(box).toBeTruthy();
    const samples = [idsFor(await readLabelSnapshot(page), 'base', { minOpacity: 0.5 })];
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.mouse.down();
    for (let i = 1; i <= 6; i += 1) {
      await page.mouse.move(box.x + box.width * (0.5 + i * 0.035), box.y + box.height * (0.5 + i * 0.018), { steps: 2 });
      await page.waitForTimeout(90);
      samples.push(idsFor(await readLabelSnapshot(page), 'base', { minOpacity: 0.5 }));
    }
    await page.mouse.up();
    const releaseIds = idsFor(await readLabelSnapshot(page), 'base', { minOpacity: 0.5 });
    await page.waitForTimeout(800);
    const postStopIds = idsFor(await readLabelSnapshot(page), 'base', { minOpacity: 0.5 });
    samples.push(postStopIds);

    const stats = await readLabelDebugStats(page);
    const pools = await page.evaluate(() => {
      const labels = window.__helios?._labels;
      return {
        candidateEntries: labels?._candidateEntries?.length ?? 0,
        visibleEntries: labels?._visibleEntries?.length ?? 0,
        labelNodeById: labels?._labelNodeById?.size ?? 0,
        freeTextNodes: labels?._freeTextNodes?.length ?? 0,
        textPool: labels?._pool?.length ?? 0,
        records: labels?._stabilityEngine?.records?.size ?? 0,
      };
    });

    expect(samples.every((ids) => ids.length >= 8)).toBeTruthy();
    expect(adjacentChurn(samples)).toBeLessThanOrEqual(24);
    expect(jaccard(releaseIds, postStopIds)).toBeGreaterThanOrEqual(0.5);
    expect(stats.fullReconcileCount).toBe(0);
    expect(stats.motionRefreshCount).toBe(0);
    expect(stats.transitionRefillCount).toBe(0);
    expect(Math.max(...stats.recentUpdates.map((entry) => entry.enteredIds.length), 0)).toBeLessThanOrEqual(2);
    expect(Math.max(...stats.recentUpdates.map((entry) => entry.candidateCount), 0)).toBeLessThanOrEqual(72);
    expect(pools.candidateEntries).toBeLessThanOrEqual(72);
    expect(pools.records).toBeLessThanOrEqual(256);
    expect(pools.labelNodeById).toBeLessThanOrEqual(54);
    expect(pools.textPool).toBeLessThanOrEqual(80);
    expect(pools.freeTextNodes).toBeLessThanOrEqual(80);
  });

  test('default small-world labels stay coherent during 2D pan and wheel zoom', async ({ page }) => {
    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=1800&dataset=small-world&session=0&restoreNetwork=0');
    await waitForHelios(page);
    await enableLabels(page, {
      source: '$id',
      maxVisible: 24,
      stabilityFadeMs: 140,
    });
    await waitForLabels(page, 8);
    await resetLabelDebugStats(page);

    const canvas = page.locator('canvas.helios-layer-canvas3d').first();
    const box = await canvas.boundingBox();
    expect(box).toBeTruthy();
    const samples = [idsFor(await readLabelSnapshot(page))];
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await page.mouse.down();
    for (let i = 1; i <= 4; i += 1) {
      await page.mouse.move(box.x + box.width * 0.5 + i * 28, box.y + box.height * 0.5 + i * 10, { steps: 2 });
      await page.waitForTimeout(60);
      samples.push(idsFor(await readLabelSnapshot(page)));
    }
    const livePanStats = await readLabelDebugStats(page);
    expect(livePanStats.reprojectReconcileCount).toBeGreaterThan(0);
    expect(livePanStats.motionRefreshCount).toBe(0);
    await page.mouse.up();
    await page.mouse.wheel(0, -220);
    await page.waitForTimeout(120);
    samples.push(idsFor(await readLabelSnapshot(page)));
    await page.mouse.wheel(0, 180);
    await page.waitForTimeout(180);
    samples.push(idsFor(await readLabelSnapshot(page)));

    const stats = await readLabelDebugStats(page);
    expect(samples.every((ids) => ids.length >= 6)).toBeTruthy();
    expect(adjacentJaccard(samples)).toBeGreaterThanOrEqual(0.25);
    expect(adjacentChurn(samples)).toBeLessThanOrEqual(18);
    expect(Math.max(...stats.recentUpdates.map((entry) => entry.candidateCount), 0)).toBeLessThanOrEqual(72);
  });

  test('hover label is an overlay without destabilizing regular labels', async ({ page }) => {
    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=800&dataset=small-world&session=0&restoreNetwork=0');
    await waitForHelios(page);
    await enableLabels(page, {
      source: '$id',
      maxVisible: 10,
      stabilityFadeMs: 120,
    });
    await page.evaluate(() => {
      window.__helios._applyLabelsControllerConfig({
        hoveredNodeEnabled: true,
        hoveredNodeSource: '$id',
      }, { silent: true });
    });
    await waitForLabels(page, 4);
    const before = idsFor(await readLabelSnapshot(page), 'base', { minOpacity: 0.5 });
    const hoveredId = before[0];
    expect(Number.isFinite(hoveredId)).toBeTruthy();
    await page.evaluate((id) => {
      window.__helios._picking.hover = { kind: 'node', index: id, depth: null };
      window.__helios._labels?.requestFullReselect?.('hover-change');
      window.__helios._labels?.update?.({ timestamp: performance.now() });
      window.__helios.requestRender();
    }, hoveredId);
    await page.waitForFunction((id) => {
      const texts = Array.from(document.querySelectorAll('svg.helios-layer-svg .helios-label-layer text'));
      return texts.some((el) => (
        el.dataset.labelRole === 'hover'
        && Number(el.dataset.nodeId) === id
        && getComputedStyle(el).display !== 'none'
        && Number(getComputedStyle(el).opacity || 0) > 0.1
      ));
    }, hoveredId);

    const after = await readLabelSnapshot(page);
    const baseIds = idsFor(after, 'base', { minOpacity: 0.5 });
    const hoverIds = idsFor(after, 'hover');
    expect(baseIds.length).toBeLessThanOrEqual(10);
    expect(hoverIds.length).toBeGreaterThanOrEqual(1);
    expect(hoverIds).toContain(hoveredId);
    expect(adjacentJaccard([before, baseIds])).toBeGreaterThanOrEqual(0.75);
  });
});
