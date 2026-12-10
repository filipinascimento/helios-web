import { test, expect } from '@playwright/test';

async function findNodeAndBackgroundCoordinates(page) {
  return page.evaluate(async () => {
    const helios = window.__helios;
    await helios.renderAttributeTracking();
    const target = helios.attributeTracker?.lastTargets?.node;
    if (!target || !helios.renderer?.readPixels) return null;

    const result = await helios.renderer.readPixels(target, {
      x: 0,
      y: 0,
      width: target.width,
      height: target.height,
    });
    const bytes = result instanceof Uint8Array ? result : new Uint8Array(result);
    const decode = (offset) => (
      (bytes[offset] ?? 0)
      + ((bytes[offset + 1] ?? 0) << 8)
      + ((bytes[offset + 2] ?? 0) << 16)
      + ((bytes[offset + 3] ?? 0) << 24)
      - 1
    );

    const canvas = helios._getInteractionCanvas();
    const bounds = canvas.getBoundingClientRect();
    const isWebGL = helios.renderer?.device?.type === 'webgl2';
    const canvasPoint = (x, y) => ({
      x: (x + 0.5) * bounds.width / target.width,
      y: ((isWebGL ? target.height - 1 - y : y) + 0.5) * bounds.height / target.height,
    });
    const onCanvas = point => document.elementFromPoint(bounds.left + point.x, bounds.top + point.y) === canvas;
    let node = null;
    let background = null;
    const stepX = Math.max(1, Math.floor(target.width / 24));
    const stepY = Math.max(1, Math.floor(target.height / 24));
    for (let y = 0; y < target.height; y += 1) {
      for (let x = 0; x < target.width; x += 1) {
        const index = decode((y * target.width + x) * 4);
        if (!node && index >= 0) {
          const point = canvasPoint(x, y);
          if (onCanvas(point)) node = { ...point, index };
        }
        if (!background && x % stepX === 0 && y % stepY === 0 && index === -1) {
          const point = canvasPoint(x, y);
          if (onCanvas(point)) background = point;
        }
        if (node && background) break;
      }
      if (node && background) break;
    }
    if (!node || !background) return null;

    return { node, background };
  });
}

test('real pointer hover emits combined and split transitions when the pointer outruns a pixel read', async ({ page }) => {
  await page.goto('/tests/fixtures/standalone-pick.html?renderer=webgl');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready || window.__heliosError);
  expect(await page.evaluate(() => window.__heliosError ?? null)).toBeNull();

  await page.evaluate(async () => {
    const { EVENTS } = await import('/src/index.js');
    window.__helios.cameraControls({ autoFit: false });
    window.__hoverTransitions = { combined: [], entered: [], left: [] };
    window.__helios.on(EVENTS.NODE_HOVER, ({ detail }) => {
      window.__hoverTransitions.combined.push({ ...detail });
    });
    window.__helios.on(EVENTS.NODE_HOVER_IN, ({ detail }) => {
      window.__hoverTransitions.entered.push({ ...detail });
    });
    window.__helios.on(EVENTS.NODE_HOVER_OUT, ({ detail }) => {
      window.__hoverTransitions.left.push({ ...detail });
    });
    window.__helios.enableNodePicking({ resolutionScale: 1, trackDepth: true, maxFps: 60 });
  });

  // A pick is only valid for the camera pose where it was sampled.
  // Let the startup camera animation finish before choosing the two points.
  await page.waitForFunction(() => !window.__helios._cameraControlRuntime.controlPoseActive);
  const coordinates = await findNodeAndBackgroundCoordinates(page);
  expect(coordinates).not.toBeNull();
  const canvas = page.locator('canvas');
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  await page.evaluate(() => {
    const tracker = window.__helios.indexPickingTracker;
    const pick = tracker.pick.bind(tracker);
    tracker.pick = async (x, y) => {
      const result = await pick(x, y);
      if (result.node >= 0) {
        tracker.pick = pick;
        await new Promise(resolve => { window.__releaseHoverRead = resolve; });
      }
      return result;
    };
  });
  await page.mouse.move(box.x + coordinates.node.x, box.y + coordinates.node.y);
  await page.waitForFunction(() => typeof window.__releaseHoverRead === 'function');

  await page.mouse.move(box.x + coordinates.background.x, box.y + coordinates.background.y);
  await page.evaluate(() => window.__releaseHoverRead());
  await expect.poll(() => page.evaluate(() => window.__hoverTransitions.entered.length)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.__hoverTransitions.left.length)).toBe(1);

  const events = await page.evaluate(() => window.__hoverTransitions);
  expect(events.entered[0]).toMatchObject({ state: 'in', index: coordinates.node.index });
  expect(events.left[0]).toMatchObject({ state: 'out', index: coordinates.node.index });
  expect(events.combined).toEqual([
    expect.objectContaining({ state: 'in', index: coordinates.node.index }),
    expect.objectContaining({ state: 'out', index: coordinates.node.index }),
  ]);
});

for (const renderer of ['webgl', 'webgpu']) {
  const tag = renderer === 'webgpu' ? ' @webgpu' : '';
  test(`a stationary pointer follows moving nodes on ${renderer}${tag}`, async ({ page }) => {
    await page.goto(`/tests/fixtures/standalone-pick.html?renderer=${renderer}`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready || window.__heliosError);
    expect(await page.evaluate(() => window.__heliosError ?? null)).toBeNull();
    await page.evaluate(() => {
      const h = window.__helios;
      h.cameraControls({ autoFit: false });
      h.enableNodePicking({ resolutionScale: 1, maxFps: 20 });
    });
    expect(await page.evaluate(() => window.__helios.renderer.device.type))
      .toBe(renderer === 'webgl' ? 'webgl2' : renderer);
    await page.waitForFunction(() => !window.__helios._cameraControlRuntime.controlPoseActive);
    const { node } = await findNodeAndBackgroundCoordinates(page);
    const box = await page.locator('canvas').boundingBox();
    await page.mouse.move(box.x + node.x, box.y + node.y);
    const hovered = () => page.evaluate(() => window.__helios._picking.hover.index);
    await expect.poll(hovered).toBe(node.index);
    const canvas = page.locator('canvas');
    await expect(canvas).toHaveCSS('cursor', 'pointer');
    await page.evaluate(() => { window.__helios.interactionCursors({ hoverNode: 'help' }); });
    await expect(canvas).toHaveCSS('cursor', 'help');

    // Move the other node into the first one's place, keeping the camera and mouse still.
    await page.evaluate(() => {
      const h = window.__helios;
      const name = '_helios_visuals_position';
      h.network.withBufferAccess(() => {
        const positions = h.network.getNodeAttributeBuffer(name).view;
        const firstX = positions[0];
        positions[0] = positions[3];
        positions[3] = firstX;
      });
      h.visuals.bumpNodeAttributes(name);
      h.scheduler.requestRender();
    });
    await expect.poll(hovered).toBe(1 - node.index);
    await page.evaluate(() => { window.__helios.disableNodePicking(); });
    await expect(canvas).not.toHaveCSS('cursor', 'help');
  });
}
