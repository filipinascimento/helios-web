import { expect, test } from '@playwright/test';

const tool = (page, name) => page.locator('[data-helios-quick-control="' + name + '"]');

async function openGraph(page, mode) {
  const renderer = test.info().project.name === 'chromium-webgpu-headed' ? 'webgpu' : 'webgl';
  await page.setViewportSize({ width: 1400, height: 850 });
  await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&layout=none&mode=${mode}&dataset=directed&inspector=edit`);
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  const move = tool(page, 'move-nodes');
  expect(await page.evaluate(() => window.__helios.editing())).toBe(false);
  await expect(move).toBeVisible();
  await expect(tool(page, 'add-node')).toBeHidden();
  await expect(tool(page, 'add-edge')).toBeHidden();
  expect(await move.evaluate(el => el.nextElementSibling?.dataset.heliosQuickControl)).toBe('pointer');
  await page.evaluate(() => {
    const h = window.__helios;
    h.stopLayout();
    h.disableNodePicking();
    h.disableEdgePicking();
    window.moveClicks = 0;
    h.on('graph:click', () => window.moveClicks++);
  });
  await move.click();
  await expect(move).toHaveAttribute('aria-pressed', 'true');
}

async function snapshot(page) {
  return page.evaluate(() => {
    const h = window.__helios;
    const camera = h.renderer.camera;
    const m = camera.getUniforms().viewProjection;
    const rect = h.layers.canvas.getBoundingClientRect();
    return h.network.withBufferAccess(() => {
      const values = h.network.getNodeAttributeBuffer('_helios_visuals_position').view;
      return [0, 1].map(id => {
        const [x, y, z] = values.subarray(3 * id, 3 * id + 3);
        const clip = i => m[i] * x + m[i + 4] * y + m[i + 8] * z + m[i + 12];
        return { pos: [x, y, z], x: rect.left + (1 + clip(0) / clip(3)) * rect.width / 2,
          y: rect.top + (1 - clip(1) / clip(3)) * rect.height / 2, pinned: h._nodeMoves?.pins.has(id) ?? false };
      });
    });
  });
}

for (const mode of ['2d', '3d']) {
  test(`Move nodes drags a group at the picked depth and changes pinning on release in ${mode}`, async ({ page }) => {
    await openGraph(page, mode);
    await page.evaluate(() => { window.__helios.behavior.selection.selectNodes([0, 1]); });
    const before = await snapshot(page);
    const anchor = before[1];
    // Grab near the edge of the node. Its projected center should move by
    // exactly the mouse displacement at this node's depth.
    await page.mouse.move(anchor.x + 3, anchor.y + 2);
    await page.mouse.down();
    await page.mouse.move(anchor.x + 35, anchor.y - 23, { steps: 3 });
    // Toggling topology editing during a drag keeps the gesture and tool active.
    await page.evaluate(() => { window.__helios.editing(true).editing(false); });
    await expect(tool(page, 'move-nodes')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.down('Alt');
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await expect.poll(async () => (await snapshot(page)).map(n => n.pinned)).toEqual([true, true]);
    const after = await snapshot(page);
    expect(Math.abs(after[1].x - anchor.x - 32)).toBeLessThan(2);
    expect(Math.abs(after[1].y - anchor.y + 25)).toBeLessThan(2);
    for (let i = 0; i < 3; i++) {
      expect(after[0].pos[i] - before[0].pos[i]).toBeCloseTo(after[1].pos[i] - before[1].pos[i], 3);
    }

    // Escape restores an already pinned group's positions and lock state.
    await page.mouse.move(after[1].x, after[1].y);
    await page.mouse.down();
    await page.mouse.move(after[1].x + 24, after[1].y);
    await expect.poll(async () => (await snapshot(page))[1].x).toBeGreaterThan(after[1].x + 20);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await snapshot(page)).toEqual(after);
    await tool(page, 'move-nodes').click();

    // Drag a node outside the selection. Its previous persistent pin clears
    // on release, and the selected node stays put.
    await page.evaluate(() => { window.__helios.behavior.selection.selectNodes([1], { mode: 'replace' }); });
    await page.mouse.move(after[0].x, after[0].y);
    await page.mouse.down();
    await page.mouse.move(after[0].x - 12, after[0].y + 26);
    await page.mouse.up();
    await expect.poll(async () => (await snapshot(page)).map(n => n.pinned)).toEqual([false, true]);
    expect((await snapshot(page))[1].pos).toEqual(after[1].pos);
    expect(await page.evaluate(() => [...window.__helios.behavior.selection.state.selectedNodes])).toEqual([1]);
    expect(await page.evaluate(() => window.moveClicks)).toBe(0);
  });
}

test('Move nodes shows a pin beside the pointer only while a drag will pin', async ({ page }) => {
  await openGraph(page, '2d');
  const surface = page.locator('[data-helios-move-tool]');
  const [node] = await snapshot(page);
  await page.mouse.move(node.x, node.y);
  await page.keyboard.down('Alt');
  await expect(surface).toHaveCSS('cursor', 'grab');
  await page.mouse.down();
  await page.mouse.move(node.x + 20, node.y + 15);
  await expect(surface).toHaveCSS('cursor', /data:image\/svg\+xml/);

  // Toggling the modifier with a stationary pointer changes what dropping will do.
  await page.keyboard.up('Alt');
  await expect(surface).toHaveCSS('cursor', 'grabbing');
  await page.keyboard.down('Alt');
  await expect(surface).toHaveCSS('cursor', /data:image\/svg\+xml/);
  await page.mouse.up();
  await expect(surface).toHaveCSS('cursor', 'grab');
  await expect.poll(async () => (await snapshot(page))[0].pinned).toBe(true);
  await page.keyboard.up('Alt');
});

test('a click keeps selection and pin state, and Escape cancels a pending drag', async ({ page }) => {
  await openGraph(page, '2d');
  const before = await snapshot(page);
  const node = before[0];
  await page.mouse.click(node.x, node.y);
  expect(await page.evaluate(() => [...window.__helios.behavior.selection.state.selectedNodes])).toEqual([]);
  expect(await snapshot(page)).toEqual(before);
  await page.mouse.move(node.x, node.y);
  await page.mouse.down();
  await page.mouse.move(node.x + 50, node.y);
  await expect.poll(async () => (await snapshot(page))[0].x).toBeGreaterThan(node.x + 35);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(tool(page, 'pointer')).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(async () => (await snapshot(page)).map(n => n.pinned)).toEqual([false, false]);
});

test.describe('touch move', () => {
  test.use({ hasTouch: true });
  test('touch drag moves a node and touch cancellation restores its prior lock', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Uses the Chromium touch drag protocol');
    await openGraph(page, '2d');
    const client = await page.context().newCDPSession(page);
    const touch = (type, x, y) => client.send('Input.dispatchTouchEvent', {
      type, touchPoints: x == null ? [] : [{ x, y, id: 1, radiusX: 2, radiusY: 2 }],
    });
    let [node] = await snapshot(page);
    await touch('touchStart', node.x, node.y);
    await touch('touchMove', node.x + 45, node.y);
    await touch('touchEnd');
    await expect.poll(async () => (await snapshot(page))[0].x).toBeGreaterThan(node.x + 40);
    [node] = await snapshot(page);
    await touch('touchStart', node.x, node.y);
    await touch('touchMove', node.x, node.y + 24);
    await expect.poll(async () => (await snapshot(page))[0].y).toBeGreaterThan(node.y + 20);
    await touch('touchCancel');
    await expect.poll(async () => (await snapshot(page))[0]).toEqual(node);
    expect(await page.evaluate(() => window.moveClicks)).toBe(0);
    await client.detach();
  });
});

test('removing and reusing the hit ID invalidates an in-flight GPU pick', async ({ page }) => {
  await openGraph(page, '2d');
  const [node] = await snapshot(page);
  await page.evaluate(() => {
    const h = window.__helios;
    const pick = h._pickInspectorTarget.bind(h);
    h._pickInspectorTarget = async (x, y) => {
      const hit = await pick(x, y);
      await new Promise(resolve => { window.releaseMovePick = resolve; });
      return hit;
    };
    const begin = h._beginNodeMove.bind(h);
    window.moveBegins = 0;
    h._beginNodeMove = ids => { window.moveBegins++; return begin(ids); };
  });
  await page.mouse.move(node.x, node.y);
  await page.mouse.down();
  await page.mouse.move(node.x + 40, node.y);
  await page.waitForFunction(() => typeof window.releaseMovePick === 'function');
  await page.evaluate(() => {
    const h = window.__helios;
    h.editing(true);
    h.network.removeNodes([0]);
    h.addNode({ position: [30, 10, 0] });
    window.releaseMovePick();
  });
  await page.mouse.up();
  expect(await page.evaluate(() => window.moveBegins)).toBe(0);
  expect((await snapshot(page))[0].pos).toEqual([30, 10, 0]);
});

for (const mode of ['2d', '3d']) {
  test('wheel zoom during a mouse drag keeps the grabbed node under the pointer in ' + mode, async ({ page }) => {
    await openGraph(page, mode);
    const [node] = await snapshot(page);
    await page.mouse.move(node.x, node.y);
    await page.mouse.down();
    await page.mouse.move(node.x + 35, node.y + 15);
    await expect.poll(async () => (await snapshot(page))[0].x).toBeCloseTo(node.x + 35, 0);
    const cameraSize = () => page.evaluate(() => {
      const c = window.__helios.renderer.camera;
      return c.mode === '2d' ? c.zoom : c.distance;
    });
    const before = await cameraSize();
    await page.mouse.wheel(0, -180);
    await expect.poll(cameraSize).not.toBe(before);
    await page.mouse.move(node.x + 55, node.y - 10);
    await page.mouse.up();
    const [after] = await snapshot(page);
    expect(Math.abs(after.x - node.x - 55)).toBeLessThan(1.5);
    expect(Math.abs(after.y - node.y + 10)).toBeLessThan(1.5);
  });
}

test('a touchscreen pinch restores a node already being moved', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Uses the Chromium touch input protocol.');
  await openGraph(page, '2d');
  const [node] = await snapshot(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, dxs) => cdp.send('Input.dispatchTouchEvent', {
    type, touchPoints: dxs.map((dx, i) => ({ id: i + 1, x: node.x + dx, y: node.y })),
  });
  const initialZoom = await page.evaluate(() => window.__helios.renderer.camera.zoom);
  await touch('touchStart', [0]);
  await touch('touchMove', [28]);
  await expect.poll(async () => (await snapshot(page))[0].pos).not.toEqual(node.pos);
  await touch('touchStart', [28, 82]);
  await touch('touchMove', [10, 98]);
  await touch('touchEnd', []);
  expect((await snapshot(page))[0].pos).toEqual(node.pos);
  expect(await page.evaluate(() => window.__helios.renderer.camera.zoom)).toBeGreaterThan(initialZoom);
});
