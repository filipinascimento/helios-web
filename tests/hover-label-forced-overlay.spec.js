import { test, expect } from '@playwright/test';
import { installLabelExperimentHarness } from './helpers/labelExperimentHarness.js';

test.beforeEach(async ({ page }) => installLabelExperimentHarness(page));

const DEFAULT_URL = process.env.HELIOS_LABEL_TEST_URL ?? '/?session=0';
const ACTIVE_OPACITY = 0.99;
const REQUIRED_HITS = 6;
const CHANGE_TOTAL_KEYS = Object.freeze([
  'additions',
  'removals',
  'replacements',
  'changes',
  'hardInvalid',
]);

async function waitForHelios(page) {
  await page.waitForFunction(() => {
    const diagnostics = window.__HELIOS_DIAGNOSTICS__;
    return Boolean(diagnostics && (diagnostics.ready || diagnostics.error));
  }, undefined, { timeout: 60_000 });
  const startup = await page.evaluate(() => window.__HELIOS_DIAGNOSTICS__);
  expect(startup.error ?? null).toBeNull();
  expect(startup.ready).toBe(true);
  await page.waitForFunction(() => Boolean(
    window.__helios?.behavior?.labels?.getDiagnostics,
  ));
  await page.evaluate(() => {
    window.__helios.labels({ mode: 'auto' });
    window.__helios.legends({ enabled: false });
  });
  // Picking targets include the canvas behind chrome. Expose it to the pointer.
  await page.addStyleTag({ content: '.helios-ui, .helios-quick-controls { display: none !important; }' });
}

function sameArray(left, right) {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

function sameObject(left, right) {
  return Object.keys(left).length === Object.keys(right).length
    && Object.entries(left).every(([key, value]) => value === right[key]);
}

async function readPersistentState(page) {
  return page.evaluate((changeTotalKeys) => {
    const diagnostics = window.__helios.behavior.labels.getDiagnostics({ includeHistory: false });
    const membership = (diagnostics.displayed ?? [])
      .map((entry) => `${Number(entry.identityEpoch ?? 0)}:${Number(entry.id)}`)
      .sort();
    const changeTotals = Object.fromEntries(
      changeTotalKeys.map((key) => [key, Number(diagnostics.totals?.[key] ?? 0)]),
    );
    const transition = diagnostics.transition ?? {};
    const asyncState = diagnostics.async ?? {};
    return {
      membership,
      changeTotals,
      settled: membership.length > 0
        && transition.quiescent === true
        && transition.needsAnotherTick !== true
        && transition.pendingTransaction == null
        && ((Number(transition.targetOnlyCount ?? 0) === 0
          && Number(transition.displayOnlyCount ?? 0) === 0)
          || (transition.stableWithCanonicalMismatch === true
            && Number(transition.stableMismatchCount ?? 0) === Number(transition.targetOnlyCount ?? 0)))
        && Number(asyncState.inFlightReductionCount ?? 0) === 0
        && Number(asyncState.pendingReductionCount ?? 0) === 0,
    };
  }, CHANGE_TOTAL_KEYS);
}

async function waitForStablePersistentState(page) {
  const deadline = Date.now() + 45_000;
  let previous = null;
  let stableSamples = 0;
  while (Date.now() < deadline) {
    const current = await readPersistentState(page);
    if (
      current.settled
      && previous?.settled
      && sameArray(previous.membership, current.membership)
      && sameObject(previous.changeTotals, current.changeTotals)
    ) {
      stableSamples += 1;
      if (stableSamples >= 3) return current;
    } else {
      stableSamples = 0;
    }
    previous = current;
    await page.waitForTimeout(100);
  }
  throw new Error(`Label membership did not settle: ${JSON.stringify(previous)}`);
}

/**
 * Read the renderer's node-picking target and return exact, visible hit pixels.
 * Candidate centroids are snapped back to a pixel that actually contains the
 * same encoded node ID, so this does not depend on a guessed screen-space grid.
 */
async function findExactNodeHits(page, excludedIds, count = REQUIRED_HITS, preferIncluded = false) {
  return page.evaluate(async ({ excluded, needed, preferIncluded }) => {
    const helios = window.__helios;
    await helios._ensureIndexPickingTargets?.();
    const target = helios.indexPickingTracker?.lastTargets?.node;
    if (!target || !helios.renderer?.readPixels) return [];

    const pixelsRaw = await helios.renderer.readPixels(target, {
      x: 0,
      y: 0,
      width: target.width,
      height: target.height,
    });
    const pixels = pixelsRaw instanceof Uint8Array ? pixelsRaw : new Uint8Array(pixelsRaw);
    const decode = (offset) => (
      (pixels[offset] ?? 0)
      + ((pixels[offset + 1] ?? 0) << 8)
      + ((pixels[offset + 2] ?? 0) << 16)
      + ((pixels[offset + 3] ?? 0) * 0x1000000)
      - 1
    );

    const statsById = new Map();
    for (let y = 0; y < target.height; y += 1) {
      for (let x = 0; x < target.width; x += 1) {
        const id = decode((y * target.width + x) * 4);
        if (!Number.isInteger(id) || id < 0) continue;
        let stats = statsById.get(id);
        if (!stats) {
          stats = { id, count: 0, sumX: 0, sumY: 0 };
          statsById.set(id, stats);
        }
        stats.count += 1;
        stats.sumX += x;
        stats.sumY += y;
      }
    }

    const excludedSet = new Set(excluded);
    const size = helios.size ?? helios.renderer?.size ?? {
      width: 1,
      height: 1,
      devicePixelRatio: 1,
    };
    const pixelRatio = Number(size.devicePixelRatio ?? 1) || 1;
    const resolutionScale = Number(helios._picking?.options?.resolutionScale ?? 1) || 1;
    const targetPixelsPerCssPixel = pixelRatio * resolutionScale;
    const minimumSpacing = 24 * targetPixelsPerCssPixel;
    const ranked = [...statsById.values()]
      .map((stats) => ({
        ...stats,
        centerX: stats.sumX / stats.count,
        centerY: stats.sumY / stats.count,
      }))
      .sort((left, right) => (
        (Number(excludedSet.has(left.id)) - Number(excludedSet.has(right.id))) * (preferIncluded ? -1 : 1)
        || right.count - left.count
        || left.id - right.id
      ));

    const selected = [];
    for (const candidate of ranked) {
      if (selected.some((entry) => (
        Math.hypot(entry.centerX - candidate.centerX, entry.centerY - candidate.centerY)
          < minimumSpacing
      ))) continue;
      selected.push({ ...candidate, pixelX: -1, pixelY: -1, distance: Infinity });
      if (selected.length >= needed) break;
    }

    const selectedById = new Map(selected.map((entry) => [entry.id, entry]));
    for (let y = 0; y < target.height; y += 1) {
      for (let x = 0; x < target.width; x += 1) {
        const id = decode((y * target.width + x) * 4);
        const candidate = selectedById.get(id);
        if (!candidate) continue;
        const distance = ((x - candidate.centerX) ** 2) + ((y - candidate.centerY) ** 2);
        if (distance >= candidate.distance) continue;
        candidate.distance = distance;
        candidate.pixelX = x;
        candidate.pixelY = y;
      }
    }

    const isWebGL = helios.renderer?.device?.type === 'webgl2';
    return selected
      .filter((entry) => entry.pixelX >= 0 && entry.pixelY >= 0)
      .map((entry) => ({
        id: entry.id,
        x: (entry.pixelX + 0.5) / targetPixelsPerCssPixel,
        y: (isWebGL
          ? target.height - entry.pixelY - 0.5
          : entry.pixelY + 0.5) / targetPixelsPerCssPixel,
      }));
  }, { excluded: excludedIds, needed: count, preferIncluded });
}

async function readHoverEvidence(page) {
  return page.evaluate(({ activeOpacity, changeTotalKeys }) => {
    const isVisible = (node) => {
      const style = getComputedStyle(node);
      const opacity = Number(style.opacity || node.getAttribute('opacity') || 1);
      return style.display !== 'none'
        && style.visibility !== 'hidden'
        && opacity >= activeOpacity;
    };
    const rect = (node) => {
      const bounds = node.getBoundingClientRect();
      return {
        left: bounds.left,
        top: bounds.top,
        right: bounds.right,
        bottom: bounds.bottom,
        width: bounds.width,
        height: bounds.height,
      };
    };
    const overlaps = (left, right) => (
      Math.min(left.right, right.right) - Math.max(left.left, right.left) > 0.25
      && Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top) > 0.25
    );

    const helios = window.__helios;
    const diagnostics = helios.behavior.labels.getDiagnostics({ includeHistory: false });
    const hoverNodes = Array.from(document.querySelectorAll(
      'svg.helios-layer-svg .helios-label-hover-layer text[data-node-id]',
    )).filter(isVisible);
    const baseNodes = Array.from(document.querySelectorAll(
      'svg.helios-layer-svg .helios-label-layer text[data-node-id]',
    )).filter((node) => isVisible(node) && node.dataset.labelState !== 'exiting');
    const hoverNode = hoverNodes[0] ?? null;
    const hoverRect = hoverNode ? rect(hoverNode) : null;
    const viewportNode = document.querySelector('canvas.helios-layer-canvas3d');
    const viewportRect = viewportNode ? rect(viewportNode) : null;
    const overlapIds = hoverRect
      ? baseNodes
        .filter((node) => overlaps(hoverRect, rect(node)))
        .map((node) => Number(node.dataset.nodeId))
      : [];

    return {
      pickedId: Number(helios._picking?.hover?.index ?? -1),
      hoverIds: hoverNodes.map((node) => Number(node.dataset.nodeId)),
      state: hoverNode?.dataset.labelState ?? null,
      text: hoverNode?.textContent?.trim() ?? '',
      opacity: hoverNode ? Number(getComputedStyle(hoverNode).opacity || 1) : 0,
      hoverRect,
      viewportRect,
      withinViewport: Boolean(hoverRect && viewportRect)
        && hoverRect.left >= viewportRect.left - 0.5
        && hoverRect.top >= viewportRect.top - 0.5
        && hoverRect.right <= viewportRect.right + 0.5
        && hoverRect.bottom <= viewportRect.bottom + 0.5,
      overlapIds,
      diagnosticHover: { ...(diagnostics.hover ?? {}) },
      membership: (diagnostics.displayed ?? [])
        .map((entry) => `${Number(entry.identityEpoch ?? 0)}:${Number(entry.id)}`)
        .sort(),
      changeTotals: Object.fromEntries(
        changeTotalKeys.map((key) => [key, Number(diagnostics.totals?.[key] ?? 0)]),
      ),
    };
  }, { activeOpacity: ACTIVE_OPACITY, changeTotalKeys: CHANGE_TOTAL_KEYS });
}

async function waitForForcedHover(page, expectedId) {
  await expect.poll(async () => {
    const evidence = await readHoverEvidence(page);
    return {
      pickedId: evidence.pickedId,
      hoverIds: evidence.hoverIds,
      state: evidence.state,
      hasText: evidence.text.length > 0,
      opaque: evidence.opacity >= ACTIVE_OPACITY,
      requestedId: Number(evidence.diagnosticHover.requestedId ?? -1),
      renderedId: Number(evidence.diagnosticHover.renderedId ?? -1),
      rendered: evidence.diagnosticHover.rendered === true,
    };
  }, {
    message: `forced hover label for node ${expectedId}`,
    timeout: 10_000,
  }).toEqual({
    pickedId: expectedId,
    hoverIds: [expectedId],
    state: 'hover',
    hasText: true,
    opaque: true,
    requestedId: expectedId,
    renderedId: expectedId,
    rendered: true,
  });
}

function assertHoverEvidence(evidence, expectedId, baseline, hit = null) {
  const context = JSON.stringify({ expectedId, evidence, baseline });
  expect(evidence.hoverIds, context).toEqual([expectedId]);
  expect(evidence.text.length, context).toBeGreaterThan(0);
  expect(evidence.state, context).toBe('hover');
  expect(evidence.withinViewport, context).toBe(true);
  expect(evidence.overlapIds, context).toEqual([]);
  if (hit && evidence.hoverRect && evidence.viewportRect) {
    const hoverCenterX = (evidence.hoverRect.left + evidence.hoverRect.right) * 0.5;
    const hoverCenterY = (evidence.hoverRect.top + evidence.hoverRect.bottom) * 0.5;
    const pickedX = evidence.viewportRect.left + hit.x;
    const pickedY = evidence.viewportRect.top + hit.y;
    const offsetPx = Math.hypot(hoverCenterX - pickedX, hoverCenterY - pickedY);
    const maximumLocalOffsetPx = Math.max(
      96,
      evidence.hoverRect.width + evidence.hoverRect.height + 24,
    );
    expect(offsetPx, context).toBeLessThanOrEqual(maximumLocalOffsetPx);
  }
  expect(evidence.membership, context).toEqual(baseline.membership);
  expect(evidence.changeTotals, context).toEqual(baseline.changeTotals);
}

test('forced hover labels remain visible, collision-exclusive, and transition-neutral', async ({ page, baseURL }) => {
  test.setTimeout(75_000);
  const url = new URL(DEFAULT_URL, baseURL);
  url.searchParams.set('layout', 'none');
  if (!url.searchParams.has('nodes')) url.searchParams.set('nodes', '512');
  await page.goto(url.href);
  await waitForHelios(page);
  expect(new URL(page.url()).search).toBe(url.search);

  await page.evaluate(() => {
    const helios = window.__helios;
    helios.stopLayout('hover-label-forced-overlay-test');
    helios.cameraControls({ autoFit: false, orbit: false, followTarget: false });
    helios._resetHover?.('hover-label-forced-overlay-test');
    helios.requestRender();
  });

  const baseline = await waitForStablePersistentState(page);
  const baselineIds = baseline.membership.map((key) => Number(key.split(':').at(-1)));
  const hits = await findExactNodeHits(page, baselineIds, REQUIRED_HITS);
  expect(hits.length, JSON.stringify(hits)).toBeGreaterThanOrEqual(REQUIRED_HITS);

  const canvas = page.locator('canvas.helios-layer-canvas3d').first();
  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();

  // Every exact picking-buffer hit must produce the one forced label, including
  // cold IDs that are absent from the persistent displayed set.
  for (const hit of hits) {
    await page.mouse.move(canvasBox.x + hit.x, canvasBox.y + hit.y);
    await waitForForcedHover(page, hit.id);
    assertHoverEvidence(await readHoverEvidence(page), hit.id, baseline, hit);
  }

  // Exercise newest-wins switching faster than the picker's normal cadence.
  // Intermediate picks may coalesce, but the final exact hit must replace any
  // stale overlay rather than disappear or leave two hover labels behind.
  const rapidHits = [...hits].reverse();
  for (const hit of rapidHits) {
    await page.mouse.move(canvasBox.x + hit.x, canvasBox.y + hit.y);
    await page.waitForTimeout(10);
  }
  const finalHit = rapidHits.at(-1);
  await waitForForcedHover(page, finalHit.id);
  assertHoverEvidence(await readHoverEvidence(page), finalHit.id, baseline, finalHit);

  // Policy toggles must not require leaving and re-entering the same node.
  // HoverBehavior still owns the current hit, so re-enabling restores the
  // forced overlay immediately from that authoritative state.
  await page.evaluate(() => window.__helios.behavior.hover.update({ hoverLabel: false }));
  await expect.poll(async () => (await readHoverEvidence(page)).hoverIds, {
    message: 'forced hover overlay clears while the policy is disabled',
    timeout: 2_000,
  }).toEqual([]);
  await page.evaluate(() => window.__helios.behavior.hover.update({ hoverLabel: true }));
  await waitForForcedHover(page, finalHit.id);
  assertHoverEvidence(await readHoverEvidence(page), finalHit.id, baseline, finalHit);

  await page.mouse.move(canvasBox.x + canvasBox.width + 8, canvasBox.y + canvasBox.height + 8);
  await expect.poll(async () => (await readHoverEvidence(page)).hoverIds, {
    message: 'forced hover overlay clears after pointer leave',
    timeout: 2_000,
  }).toEqual([]);
  const after = await readPersistentState(page);
  expect(after.membership).toEqual(baseline.membership);
  expect(after.changeTotals).toEqual(baseline.changeTotals);
});

for (const mode of ['2d', '3d']) {
  test(`${mode} hover labels stay local at resized viewport margins during camera animation`, async ({ page, baseURL }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1000, height: 700 });
    const url = new URL(DEFAULT_URL, baseURL);
    url.searchParams.set('nodes', '2000');
    url.searchParams.set('layout', 'none');
    url.searchParams.set('mode', mode);
    await page.goto(url.href);
    await waitForHelios(page);
    expect(await page.evaluate(() => window.__HELIOS_SYNTHETIC_DATASET__?.model)).toBe('watts-strogatz');
    if (process.env.HELIOS_REQUIRE_WEBGPU === '1') {
      expect(await page.evaluate(() => window.__helios.renderer.device.type)).toBe('webgpu');
    }
    await page.evaluate(async mode => {
      const h = window.__helios;
      h.stopLayout('hover-margin-test');
      // Keep picking pixels close to their projected centers even after zooming.
      h.nodeSizeBase(1.5).nodeSizeScale(0);
      h.labels({ minScreenRadiusPx: 0 });
      h.cameraControls({ autoFit: false, orbit: false, followTarget: false });
      await h.setMode(mode, { animate: false });
    }, mode);
    await waitForStablePersistentState(page);
    const alignment = await page.evaluate(() => {
      const system = window.__helios.behavior.labels._system;
      const nodes = [...document.querySelectorAll('.helios-label-layer text')];
      const originX = document.querySelector('svg.helios-layer-svg').getBoundingClientRect().left;
      const entries = new Map([...system._entryByKey.values()].map(entry => [entry.id, entry]));
      const above = nodes.filter(node => {
        const entry = entries.get(Number(node.dataset.nodeId));
        return entry?.slot === 'above'
          && Math.abs(Number(node.dataset.offsetX) + entry.widthPx / 2) < 0.01;
      });
      return {
        aboveCount: above.length,
        allMiddle: nodes.every(node => getComputedStyle(node).textAnchor === 'middle'),
        maxCenterError: Math.max(0, ...above.map(node => {
          const rect = node.getBoundingClientRect();
          return Math.abs((rect.left + rect.right) / 2 - originX - Number(node.dataset.anchorX));
        })),
      };
    });
    console.log(JSON.stringify({ mode, alignment }));
    expect(alignment.aboveCount).toBeGreaterThan(0);
    expect(alignment.allMiddle).toBe(true);
    expect(alignment.maxCenterError).toBeLessThan(0.05);
    await page.evaluate(() => {
      const h = window.__helios;
      h._queueCameraControlPose({ ...h.cameraPose(), zoom: h.cameraPose().zoom * 1.1,
        distance: h.cameraPose().distance * 0.9 }, { animate: true, durationMs: 1000 });
    });
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.waitForFunction(() => {
      const h = window.__helios;
      return h.renderer.camera.viewport.width === 1400 && h.renderer.camera.viewport.height === 900
        && !h._cameraControlRuntime.controlPoseActive;
    });
    const dimensions = await page.evaluate(() => ({
      camera: window.__helios.renderer.camera.viewport,
      surface: window.__helios.size,
    }));
    expect(dimensions.camera).toEqual(dimensions.surface);

    // Wait for the zoom to take effect before capturing exact picking pixels.
    const beforeZoom = await page.evaluate(() => window.__helios.cameraPose());
    await page.mouse.move(700, 450);
    await page.mouse.wheel(0, -1000);
    await page.waitForFunction(({ zoom, distance }) => {
      const h = window.__helios;
      const pose = h.cameraPose();
      return (pose.zoom > zoom || pose.distance < distance)
        && !h._cameraControlRuntime.controlPoseActive && !h._picking.suppressHover;
    }, beforeZoom);
    let marginIds = [];
    if (mode === '2d') {
      // Align four nodes to the resized camera, independent of the grid spacing.
      marginIds = await page.evaluate(() => {
        const h = window.__helios;
        const camera = h.renderer.camera;
        const { width, height } = camera.viewport;
        const inset = 24;
        const marginPoints = [
          [inset, height / 2], [width - inset, height / 2],
          [width / 2, inset], [width / 2, height - inset],
        ];
        const firstId = h.network.nodeCount - marginPoints.length;
        h.network.withBufferAccess(() => {
          const positions = h.network.getNodeAttributeBuffer('_helios_visuals_position');
          marginPoints.forEach(([x, y], index) => {
            positions.view.set([
              (x - width / 2 - camera.pan2D[0]) / camera.zoom,
              (height / 2 - y - camera.pan2D[1]) / camera.zoom,
              0,
            ], (firstId + index) * 3);
          });
          positions.bumpVersion();
        });
        h.scheduler.requestGeometry();
        return marginPoints.map((_, index) => firstId + index);
      });
      await page.waitForFunction(() => !window.__helios.scheduler._needsGeometry);
    }
    const hits = await findExactNodeHits(page, marginIds, 1000, true);
    expect(hits.length).toBeGreaterThan(10);
    const selected = marginIds.length ? marginIds.map(id => {
      const hit = hits.find(candidate => candidate.id === id);
      expect(hit, `pickable margin node ${id}`).toBeDefined();
      return hit;
    }) : [
      hits.reduce((a, b) => a.x < b.x ? a : b),
      hits.reduce((a, b) => a.x > b.x ? a : b),
      hits.reduce((a, b) => a.y < b.y ? a : b),
      hits.reduce((a, b) => a.y > b.y ? a : b),
    ];
    expect(selected[0].x).toBeLessThan(48);
    expect(1400 - selected[1].x).toBeLessThan(48);
    expect(selected[2].y).toBeLessThan(48);
    expect(900 - selected[3].y).toBeLessThan(48);
    const evidence = [];
    for (const hit of selected) {
      await page.mouse.move(hit.x, hit.y);
      await waitForForcedHover(page, hit.id);
      const current = await readHoverEvidence(page);
      const r = current.hoverRect;
      const distance = Math.hypot((r.left + r.right) / 2 - hit.x, (r.top + r.bottom) / 2 - hit.y);
      expect(current.withinViewport, JSON.stringify({ hit, current })).toBe(true);
      expect(distance, JSON.stringify({ hit, current })).toBeLessThan(r.width / 2 + r.height / 2 + 24);
      evidence.push({ hit, distance, rect: r });
    }
    await page.screenshot({ path: testInfo.outputPath(`hover-margins-${mode}.png`) });
    console.log(JSON.stringify({ mode, dimensions, evidence }));
  });
}

for (const mode of ['2d', '3d']) {
  test(`${mode} hover anchors to the node center when entering and crossing a large node`, async ({ page, baseURL }, testInfo) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1400, height: 900 });
    const url = new URL(DEFAULT_URL, baseURL);
    url.searchParams.set('nodes', '100');
    url.searchParams.set('layout', 'none');
    url.searchParams.set('mode', mode);
    await page.goto(url.href);
    await waitForHelios(page);
    await page.evaluate(async mode => {
      const h = window.__helios;
      h.stopLayout('hover-center-test');
      // Give the anchor test an actual large node to cross at the current zoom.
      h.nodeSizeBase(12);
      h.cameraControls({ autoFit: false, orbit: false, followTarget: false });
      await h.setMode(mode, { animate: false });
    }, mode);
    await page.waitForFunction(() => !window.__helios._cameraControlRuntime.controlPoseActive);
    const span = await page.evaluate(async () => {
      const h = window.__helios;
      await h._ensureIndexPickingTargets();
      const t = h.indexPickingTracker.lastTargets.node;
      const raw = await h.renderer.readPixels(t, { x: 0, y: 0, width: t.width, height: t.height });
      const pixels = new Uint8Array(raw.buffer ?? raw, raw.byteOffset ?? 0, raw.byteLength);
      const decode = offset => pixels[offset] + (pixels[offset + 1] << 8)
        + (pixels[offset + 2] << 16) + pixels[offset + 3] * 0x1000000 - 1;
      const ratio = h.size.devicePixelRatio * h._picking.options.resolutionScale;
      let best = null;
      for (let y = Math.ceil(120 * ratio); y < t.height - 120 * ratio; y += 4) {
        let start = 0;
        let id = -1;
        for (let x = 0; x <= t.width; x++) {
          const next = x < t.width ? decode((y * t.width + x) * 4) : -1;
          if (next === id) continue;
          const length = x - start;
          if (id >= 0 && start > 150 * ratio && x < t.width - 150 * ratio
            && length > (best?.length ?? 40 * ratio)) best = { id, start, end: x, y, length };
          start = x;
          id = next;
        }
      }
      if (!best) return null;
      const origin = h.layers.canvas3d?.getBoundingClientRect?.()
        ?? document.querySelector('canvas.helios-layer-canvas3d').getBoundingClientRect();
      const y = (h.renderer.device.type === 'webgl2' ? t.height - best.y - 0.5 : best.y + 0.5) / ratio;
      return { id: best.id, width: best.length / ratio,
        left: { x: origin.left + (best.start + best.length * 0.25) / ratio, y: origin.top + y },
        right: { x: origin.left + (best.start + best.length * 0.75) / ratio, y: origin.top + y } };
    });
    expect(span).not.toBeNull();
    const results = [];
    for (const point of [span.left, span.right, span.left]) {
      await page.mouse.move(point.x, point.y);
      await waitForForcedHover(page, span.id);
      await expect.poll(() => page.evaluate(id => {
        const h = window.__helios;
        const s = h.behavior.labels._system;
        const world = s.observer._worldById.get(id);
        const n = document.querySelector('.helios-label-hover-layer text');
        if (!world || !n) return Infinity;
        const m = h.renderer.camera.viewProjectionMatrix;
        const { x, y, z } = world;
        const w = m[3] * x + m[7] * y + m[11] * z + m[15];
        const px = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * 0.5 + 0.5) * h.size.width;
        const py = (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * 0.5) * h.size.height;
        return Math.hypot(Number(n.dataset.anchorX) - px, Number(n.dataset.anchorY) - py);
      }, span.id), { timeout: 3000 }).toBeLessThan(0.01);
      results.push(await page.evaluate(() => {
        const n = document.querySelector('.helios-label-hover-layer text');
        return { x: Number(n.dataset.anchorX), y: Number(n.dataset.anchorY) };
      }));
    }
    expect(Math.hypot(results[0].x - results[1].x, results[0].y - results[1].y)).toBeLessThan(0.01);
    // Re-enter from the opposite side: the new entry pixel must not choose a new anchor.
    await page.mouse.move(1410, 910);
    await page.mouse.move(span.right.x, span.right.y);
    await waitForForcedHover(page, span.id);
    await expect.poll(() => page.evaluate(() => window.__helios.behavior.labels._system._lastHoverRender.anchorSource))
      .toBe('projection');
    await page.screenshot({ path: testInfo.outputPath(`hover-node-center-${mode}.png`) });
    console.log(JSON.stringify({ mode, span, anchors: results }));
  });
}

for (const mode of ['2d', '3d']) {
  test(`${mode} independent label styles inherit, customize and clear on real WS`, async ({ page, baseURL }, testInfo) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 1400, height: 900 });
    const url = new URL(DEFAULT_URL, baseURL);
    url.searchParams.set('layout', 'none');
    url.searchParams.set('mode', mode);
    if (!url.searchParams.has('nodes')) url.searchParams.set('nodes', '512');
    await page.goto(url.href);
    await waitForHelios(page);
    expect(await page.evaluate(() => window.__HELIOS_SYNTHETIC_DATASET__?.model)).toBe('watts-strogatz');
    const expectedBackend = process.env.HELIOS_REQUIRE_WEBGPU === '1' ? 'webgpu'
      : process.env.HELIOS_LABEL_TEST_URL?.includes('renderer=webgl') ? 'webgl2' : null;
    if (expectedBackend) expect(await page.evaluate(() => window.__helios.renderer.device.type)).toBe(expectedBackend);
    await page.evaluate(async mode => {
      const h = window.__helios;
      h.stopLayout('label-style-test');
      h.cameraControls({ autoFit: false, orbit: false, followTarget: false });
      await h.setMode(mode, { animate: false });
      h.behavior.selection.clearSelection();
      h.labels({ fontFamily: 'Arial', fontSizeScale: 1, fill: '#123456', outlineColor: '#010203', outlineWidth: 1 });
    }, mode);
    await waitForStablePersistentState(page);
    const ids = await page.locator('.helios-label-layer text[data-node-id]').evaluateAll(nodes => nodes.map(node => Number(node.dataset.nodeId)));
    const hits = await findExactNodeHits(page, ids, 1, true);
    expect(hits.length).toBeGreaterThan(0);
    const hit = hits[0];
    const box = await page.locator('canvas.helios-layer-canvas3d').first().boundingBox();
    const base = page.locator(`.helios-label-layer text[data-node-id="${hit.id}"]`);
    const hovered = page.locator(`.helios-label-hover-layer text[data-node-id="${hit.id}"]`);
    const paint = async locator => locator.evaluate(node => {
      const css = getComputedStyle(node);
      return { size: parseFloat(css.fontSize), weight: css.fontWeight, fill: css.fill, outline: css.stroke, family: css.fontFamily };
    });
    const expectStyle = async (locator, size, weight, fill = 'rgb(18, 52, 86)') => {
      await expect(locator).toHaveCount(1, { timeout: 10_000 });
      await expect.poll(async () => {
        const actual = await paint(locator);
        return Math.abs(actual.size - size) < 0.01 && actual.weight === weight && actual.fill === fill;
      }, { timeout: 10_000 }).toBe(true);
    };
    const leaveCanvas = async () => {
      await page.mouse.move(box.x + box.width + 8, box.y + box.height + 8);
      await expect(hovered).toHaveCount(0, { timeout: 10_000 });
    };
    await expectStyle(base, 12, '400');
    await page.mouse.move(box.x + hit.x, box.y + hit.y);
    await waitForForcedHover(page, hit.id);
    await expectStyle(hovered, 12 + 8 / 3, '700');
    expect((await paint(hovered)).family).toBe('Arial');
    const pointerBeforeWrap = await page.evaluate(() => ({ ...window.__helios._picking.pointer }));
    await page.evaluate(() => window.__helios.labels({ maxChars: 2, maxRows: 2 }));
    await expect.poll(() => hovered.locator('tspan').allTextContents()).toEqual(['no', 'd…']).catch(async error => {
      const state = await page.evaluate(() => ({
        hover: window.__helios.behavior.labels.getDiagnostics({ includeHistory: false }).hover,
        hoveredNode: window.__helios.behavior.hover.state.hoveredNode,
        pointer: window.__helios._picking.pointer,
        overlay: [...document.querySelectorAll('.helios-label-hover-layer text')].map(node => ({ id: node.dataset.nodeId, text: node.textContent })),
      }));
      console.log('hover-wrap-state', JSON.stringify({ expectedId: hit.id, pointerBeforeWrap, ...state }));
      await testInfo.attach('hover-wrap-state', { contentType: 'application/json', body: JSON.stringify(state) });
      throw error;
    });
    await page.evaluate(() => window.__helios.labels({ maxChars: 45 }));
    await expect.poll(() => hovered.locator('tspan').allTextContents()).toEqual([`node-${hit.id}`]);
    await page.evaluate(() => window.__helios.labels({ hoverStyle: {
      fontSizeDeltaPt: 4, fontWeight: 500, fill: '#ff0000', outlineColor: '#00ff00', fontFamily: 'serif',
    } }));
    await expectStyle(hovered, 12 + 16 / 3, '500', 'rgb(255, 0, 0)');
    expect((await paint(hovered)).outline).toBe('rgb(0, 255, 0)');
    await page.evaluate(() => window.__helios.labels({ hoverStyle: null, fontSizeScale: 1.5 }));
    await expectStyle(hovered, 18, '400');
    await leaveCanvas();
    await page.evaluate(id => {
      const h = window.__helios;
      h.labels({ fontSizeScale: 1 });
      h.nodeState([id], 'HIGHLIGHTED', { mode: 'add' });
    }, hit.id);
    await expectStyle(base, 12, '700');
    await page.evaluate(id => window.__helios.behavior.selection.setNodeSelected(id, true), hit.id);
    await expectStyle(base, 12 + 8 / 3, '700');
    await page.evaluate(() => window.__helios.labels({
      selectedStyle: { fontSizeDeltaPt: 6, fontWeight: 600, fill: '#ff0000' },
      highlightedStyle: { fontWeight: 800, fill: '#008000' },
      hoverStyle: { fontSizeDeltaPt: 2, fontWeight: 'bold' },
    }));
    await expectStyle(base, 20, '600', 'rgb(255, 0, 0)');
    await page.mouse.move(box.x + hit.x, box.y + hit.y);
    await waitForForcedHover(page, hit.id);
    await expectStyle(hovered, 12 + 8 / 3, '700'); // Independent from selected red +6pt.
    await leaveCanvas();
    await page.evaluate(id => window.__helios.behavior.selection.setNodeSelected(id, false), hit.id);
    await expectStyle(base, 12, '800', 'rgb(0, 128, 0)');
    await page.evaluate(() => window.__helios.labels({ highlightedStyle: null }));
    await expectStyle(base, 12, '400');
    await page.evaluate(id => {
      const h = window.__helios;
      h.labels({ selectedStyle: null });
      h.behavior.selection.setNodeSelected(id, true);
    }, hit.id);
    await expectStyle(base, 12, '400');
  });
}
