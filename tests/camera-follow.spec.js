import { test, expect } from '@playwright/test';

for (const [renderer, mode] of [['webgl', '2d'], ['webgpu', '2d'], ['webgl', '3d'], ['webgpu', '3d']]) {
  test(`double-click follows the first node as the layout moves in ${mode} on ${renderer}${renderer === 'webgpu' ? ' @webgpu' : ''}`, async ({ page }) => {
    await page.goto(`/?dataset=edge-styles&mode=${mode}&session=0&renderer=${renderer}`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const point = await page.evaluate(async (mode) => {
      const h = window.__helios;
      const { GpuForceLayout } = await import('/src/layouts/GpuForceLayout.js');
      h.stopCameraTransition();
      h.cameraControls({ autoFit: false, orbit: false });
      const layout = new GpuForceLayout(h.network, h.visuals, {
        mode, componentForces: 'off', recenter: false, outputScale: 1,
        kRepulsion: 0, kAttraction: 0, kGravity: 0, autoStopAtAlphaMin: false,
      });
      h.layout(layout);
      h.startLayout();
      const delegate = layout.getPositionDelegate();
      const context = h._buildPositionDelegateContext();
      const positions = new Float32Array(3 * h.network.nodeCount);
      for (let id = 1; id < h.network.nodeCount; id++) positions.set([100 + 10 * id, 70, 0], id * 3);
      window.moveFollowTarget = x => {
        positions[0] = x;
        if (!delegate.writePositionSnapshot(positions, context)) throw new Error('Unable to position nodes');
      };
      window.moveFollowTarget(0);
      h.setCameraPose({ zoom: 1, distance: 500, rotation: [0, 0, 0, 1], pan2D: [0, 0, 0], target: [0, 0, 0] });
      window.clicks = [];
      h.on('graph:click', e => window.clicks.push(e.detail.node));
      const rect = h.layers.canvas.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    }, mode);
    await page.mouse.click(point.x, point.y);
    await expect.poll(() => page.evaluate(() => window.clicks[0])).toBe(0);
    // Move node 0 out from under the pointer between the two native clicks.
    await page.evaluate(() => window.moveFollowTarget(60));
    await page.waitForFunction(async () => {
      const h = window.__helios, r = h.layers.canvas.getBoundingClientRect();
      await h._ensureIndexPickingTargets();
      return (await h.indexPickingTracker.pick(r.width / 2, r.height / 2)).node === -1;
    });
    await page.mouse.down({ clickCount: 2 });
    await page.mouse.up({ clickCount: 2 });
    await expect.poll(() => page.evaluate(() => window.__helios.cameraFollowNodes())).toEqual([0]);
    for (const x of [60, 100, -70]) {
      await page.evaluate(x => window.moveFollowTarget(x), x);
      await expect.poll(() => page.evaluate(() => window.__helios.renderer.camera.target[0])).toBeCloseTo(x, 0);
    }
    expect(await page.evaluate(() => window.__helios.scheduler.layoutEnabled)).toBe(true);
    const background = await page.evaluate(async () => {
      const h = window.__helios, rect = h.layers.canvas.getBoundingClientRect();
      await h._ensureIndexPickingTargets();
      const hit = await h.indexPickingTracker.pick(rect.width / 2, rect.height / 4);
      return { node: hit.node, x: rect.left + rect.width / 2, y: rect.top + rect.height / 4 };
    });
    expect(background.node).toBe(-1);
    await page.mouse.dblclick(background.x, background.y);
    await expect.poll(() => page.evaluate(() => window.__helios.cameraFollowNodes())).toEqual([]);
  });
}
