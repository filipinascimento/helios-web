import { test, expect } from '@playwright/test';

const tools = ['pointer', 'add-node', 'move-nodes', 'add-edge', 'rectangle', 'lasso'];
const button = (page, tool) => page.locator('[data-helios-quick-control="' + tool + '"]');

async function open(page, mode = '2d') {
  const renderer = test.info().project.name === 'chromium-webgpu-headed' ? 'webgpu' : 'webgl';
  await page.goto('/tests/fixtures/demo.html?dataset=directed&inspector=edit&layout=none&renderer=' + renderer + '&mode=' + mode);
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  await page.evaluate(() => {
    const h = window.__helios;
    h.editing(true);
    h.cameraControls({ autoFit: false, followTarget: false, orbit: false });
    h.stopCameraTransition();
  });
  const box = await page.locator('.helios-layer-canvas3d').boundingBox();
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height * 0.72) };
}

const pose = page => page.evaluate(() => {
  const c = window.__helios.renderer.camera;
  return { zoom: c.zoom, distance: c.distance, pan: [...c.pan2D], rotation: [...c.rotation] };
});

for (const mode of ['2d', '3d']) {
  test('every tool zooms and only area tools reserve a background drag in ' + mode, async ({ page }) => {
    const { x, y } = await open(page, mode);
    const scale = mode === '2d' ? 'zoom' : 'distance';
    const movement = mode === '2d' ? 'pan' : 'rotation';
    for (const name of tools) {
      await button(page, name).click();
      await page.mouse.move(x, y);
      const before = await pose(page);
      await page.mouse.wheel(0, -95);
      await expect.poll(async () => (await pose(page))[scale]).not.toBe(before[scale]);
      await page.mouse.wheel(0, 95);
      await expect.poll(async () => (await pose(page))[scale]).toBeCloseTo(before[scale], 4);
      await page.evaluate(({ x, y }) => {
        const target = document.elementFromPoint(x, y);
        for (const [type, scale] of [['gesturestart', 1], ['gesturechange', 1.2], ['gestureend', 1.2]]) {
          target.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale, clientX: x, clientY: y }));
        }
      }, { x, y });
      const zoomed = await pose(page);
      expect(zoomed[scale]).toBeCloseTo(before[scale] * (mode === '2d' ? 1.2 : 1 / 1.2), 4);
      await page.mouse.down();
      await page.mouse.move(x + 25, y + 18, { steps: 3 });
      await page.mouse.up();
      if (name === 'rectangle' || name === 'lasso') {
        expect((await pose(page))[movement]).toEqual(zoomed[movement]);
      } else {
        await expect.poll(async () => (await pose(page))[movement]).not.toEqual(zoomed[movement]);
      }
      expect(await page.evaluate(() => [window.__helios.network.nodeCount, window.__helios.network.edgeCount])).toEqual([2, 5]);
      await expect(button(page, name)).toHaveAttribute('aria-pressed', 'true');
    }
  });
}

test('two-finger zoom takes over every tool without editing or clearing the selection', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Uses the Chromium touch input protocol.');
  const { x, y } = await open(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, xs) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: xs.map((cx, i) => ({ id: i + 1, x: cx, y })),
  });
  for (const name of tools) {
    await button(page, name).click();
    await page.evaluate(() => window.__helios.behavior.selection.selectNodes([1]));
    const before = await pose(page);
    await touch('touchStart', [x - 25, x + 25]);
    await touch('touchMove', [x - 45, x + 45]);
    await expect.poll(async () => (await pose(page)).zoom).toBeGreaterThan(before.zoom * 1.3);
    await touch('touchMove', [x - 25, x + 25]);
    await touch('touchEnd', []);
    await expect(button(page, name)).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => {
      const h = window.__helios;
      return [h.network.nodeCount, h.network.edgeCount, [...h.behavior.selection.state.selectedNodes], h.renderer.camera._activePointers.size];
    })).toEqual([2, 5, [1], 0]);
  }
  await cdp.detach();
});

test('a background drag released before the pick completes still moves the camera exactly once', async ({ page }) => {
  const { x, y } = await open(page);
  for (const name of ['add-edge', 'move-nodes']) {
    await button(page, name).click();
    const before = await pose(page);
    await page.evaluate(() => {
      const h = window.__helios;
      const pick = h._pickInspectorTarget.bind(h);
      h._pickInspectorTarget = async (...args) => {
        h._pickInspectorTarget = pick;
        const hit = await pick(...args);
        await new Promise(done => { window.releaseBackgroundPick = done; });
        return hit;
      };
    });
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 31, y - 17);
    await page.mouse.up();
    await page.waitForFunction(() => typeof window.releaseBackgroundPick === 'function');
    expect((await pose(page)).pan).toEqual(before.pan);
    await page.evaluate(() => { window.releaseBackgroundPick(); delete window.releaseBackgroundPick; });
    await expect.poll(async () => (await pose(page)).pan[0] - before.pan[0]).toBeCloseTo(31, 3);
    expect((await pose(page)).pan[1] - before.pan[1]).toBeCloseTo(17, 3);
    expect(await page.evaluate(() => window.__helios.renderer.camera._activePointers.size)).toBe(0);
  }
});

for (const mode of ['2d', '3d']) {
  test('graph cursor follows the gesture and respects host overrides in ' + mode, async ({ page }) => {
    const { x, y } = await open(page, mode);
    const canvas = page.locator('.helios-layer-canvas3d');
    await canvas.evaluate(el => el.style.setProperty('cursor', 'help', 'important'));
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 30, y + 12);
    await expect(canvas).toHaveCSS('cursor', mode === '2d' ? 'grabbing' : 'all-scroll');
    await page.evaluate(() => { window.__helios.interactionCursors(false); });
    await expect(canvas).toHaveCSS('cursor', 'help');
    expect(await canvas.evaluate(el => el.style.getPropertyPriority('cursor'))).toBe('important');
    await page.evaluate(() => { window.__helios.interactionCursors({ pan: 'move', rotate: 'move', lasso: 'cell' }); });
    await expect(canvas).toHaveCSS('cursor', 'move');
    await page.mouse.up();
    await expect(canvas).toHaveCSS('cursor', 'help');
    await button(page, 'lasso').click();
    const overlay = page.locator('[data-helios-area-tool="lasso"]');
    await expect(overlay).toHaveCSS('cursor', 'cell');
    await page.evaluate(() => { window.__helios.interactionCursors({ lasso: false }); });
    expect(await overlay.evaluate(el => el.style.cursor)).toBe('');
    await page.keyboard.press('Escape');
    await expect(overlay).toHaveCount(0);
    await expect(canvas).toHaveCSS('cursor', 'help');
  });
}

for (const mode of ['2d', '3d']) {
  test('zoom buttons keep the current viewport center after panning in ' + mode, async ({ page }) => {
    const { x, y } = await open(page, mode);
    await page.keyboard.down('Shift');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 84, y - 47, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    const anchor = await page.evaluate(() => {
      const c = window.__helios.renderer.camera;
      return c.mode === '2d'
        ? [-c.pan2D[0] / c.zoom, -c.pan2D[1] / c.zoom, 0]
        : Array.from(c.target, (v, i) => v + c.pan3D[i]);
    });
    expect(Math.hypot(...anchor)).toBeGreaterThan(1);
    const start = await pose(page);
    for (const name of ['zoom-in', 'zoom-out']) {
      await button(page, name).click();
      const pixelOffset = await page.evaluate(([x, y, z]) => {
        const h = window.__helios;
        const m = h.renderer.camera.getUniforms().viewProjection;
        const clip = i => m[i] * x + m[4 + i] * y + m[8 + i] * z + m[12 + i];
        const rect = h.layers.canvas.getBoundingClientRect();
        return Math.hypot(clip(0) * rect.width, clip(1) * rect.height) / (2 * clip(3));
      }, anchor);
      expect(pixelOffset).toBeLessThan(0.1);
      const current = await pose(page);
      const magnification = mode === '2d' ? current.zoom / start.zoom : start.distance / current.distance;
      if (name === 'zoom-in') expect(magnification).toBeGreaterThan(1);
      else expect(magnification).toBeCloseTo(1, 5);
    }
  });
}
