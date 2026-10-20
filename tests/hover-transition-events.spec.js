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

    let node = null;
    let background = null;
    const stepX = Math.max(1, Math.floor(target.width / 24));
    const stepY = Math.max(1, Math.floor(target.height / 24));
    for (let y = 0; y < target.height; y += 1) {
      for (let x = 0; x < target.width; x += 1) {
        const index = decode((y * target.width + x) * 4);
        if (!node && index >= 0) node = { x, y, index };
        if (!background && x % stepX === 0 && y % stepY === 0 && index === -1) {
          background = { x, y };
        }
        if (node && background) break;
      }
      if (node && background) break;
    }
    if (!node || !background) return null;

    const size = helios.size ?? helios.renderer?.size ?? {};
    const pixelRatio = size.devicePixelRatio ?? 1;
    const scale = helios.attributeTracker?.options?.resolutionScale ?? 1;
    const isWebGL = helios.renderer?.device?.type === 'webgl2';
    const toCanvas = (point) => ({
      ...point,
      x: point.x / (pixelRatio * scale),
      y: (isWebGL ? target.height - 1 - point.y : point.y) / (pixelRatio * scale),
    });
    return { node: toCanvas(node), background: toCanvas(background) };
  });
}

test('real pointer hover emits combined and split node transition events', async ({ page }) => {
  await page.goto('/tests/fixtures/standalone-pick.html?renderer=webgl');
  await page.waitForFunction(() => window.__helios || window.__heliosError);
  expect(await page.evaluate(() => window.__heliosError ?? null)).toBeNull();

  await page.evaluate(async () => {
    const { EVENTS } = await import('/src/index.js');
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

  const coordinates = await findNodeAndBackgroundCoordinates(page);
  expect(coordinates).not.toBeNull();
  const canvas = page.locator('canvas');
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box.x + coordinates.node.x, box.y + coordinates.node.y);
  await expect.poll(() => page.evaluate(() => window.__hoverTransitions.entered.length)).toBe(1);

  await page.mouse.move(box.x + coordinates.background.x, box.y + coordinates.background.y);
  await expect.poll(() => page.evaluate(() => window.__hoverTransitions.left.length)).toBe(1);

  const events = await page.evaluate(() => window.__hoverTransitions);
  expect(events.entered[0]).toMatchObject({ state: 'in', index: coordinates.node.index });
  expect(events.left[0]).toMatchObject({ state: 'out', index: coordinates.node.index });
  expect(events.combined).toEqual([
    expect.objectContaining({ state: 'in', index: coordinates.node.index }),
    expect.objectContaining({ state: 'out', index: coordinates.node.index }),
  ]);
});
