import { test, expect } from '@playwright/test';

for (const backend of ['webgl', 'webgpu']) {
  test(`rectangle and lasso select rendered IDs with working filters and gestures ${backend === 'webgpu' ? '@webgpu' : 'WebGL2'}`, async ({ page }) => {
    await page.goto('/tests/fixtures/standalone-pick.html?renderer=' + backend);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const initial = await page.evaluate(async () => {
      const h = window.__helios;
      h.stopLayout();
      h.cameraControls({autoFit:false, orbit:false, followTarget:false});
      h.stopCameraTransition();
      const s = h.behavior.selection;
      window.areaClicks = 0;
      h.on('graph:click', () => { window.areaClicks++; });
      h.disableNodePicking();
      const full = { rectangle: [0, 0, h.size.width, h.size.height] };
      const ids = await h.getNodeIndicesInArea(full);
      const stillDisabled = !h._picking.node.enabled;
      h.enableNodePicking({hoverEnabled:false});
      h.setGraphFilter({ nodeQuery:'weight < 0.5', scope:'render' });
      const filtered = await h.getNodeIndicesInArea(full);
      h.clearGraphFilter();
      s.areaTool('rectangle');
      return {ids: ids.sort(), filtered, stillDisabled, camera: Array.from(h.renderer.camera.pan2D)};
    });
    expect(initial.ids).toEqual([0,1]);
    expect(initial.filtered).toEqual([0]);
    expect(initial.stillDisabled).toBe(true);
    const tool = page.locator('[data-helios-area-tool]');
    const box = await tool.boundingBox();
    const drag = async points => {
      await page.mouse.move(box.x + points[0][0], box.y + points[0][1]);
      await page.mouse.down();
      for (const [x,y] of points.slice(1)) await page.mouse.move(box.x + x, box.y + y, {steps:3});
      await page.mouse.up();
    };
    const ids = () => page.evaluate(() => Array.from(window.__helios.behavior.selection.state.selectedNodes).sort());
    await drag([[42, 54], [box.width / 2 - 1, box.height - 42]]);
    await expect.poll(ids).toEqual([0]);
    await page.evaluate(() => { window.__helios.behavior.selection.areaTool('lasso'); });
    await page.keyboard.down('Shift');
    await drag([[box.width/2 + 1, 54], [box.width - 42, 54], [box.width - 42, box.height - 42], [box.width/2 + 1, box.height - 42]]);
    await page.keyboard.up('Shift');
    await expect.poll(ids).toEqual([0,1]);
    await page.keyboard.down('Alt');
    await drag([[box.width/2 + 1, 54], [box.width - 42, 54], [box.width - 42, box.height - 42], [box.width/2 + 1, box.height - 42]]);
    await page.keyboard.up('Alt');
    await expect.poll(ids).toEqual([0]);
    // Cancel an in-progress drag. The next click belongs to normal graph picking again.
    await page.mouse.move(box.x + 50, box.y + 60);
    await page.mouse.down();
    await page.mouse.move(box.x + 85, box.y + 90);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await tool.count()).toBe(0);
    expect(await page.evaluate(() => window.areaClicks)).toBe(0);
    const finalPan = await page.evaluate(() => Array.from(window.__helios.renderer.camera.pan2D));
    finalPan.forEach((value, index) => expect(value).toBeCloseTo(initial.camera[index], 7));
    expect(await ids()).toEqual([0]);
    await page.mouse.click(box.x + 50, box.y + 60);
    await expect.poll(() => page.evaluate(() => window.areaClicks)).toBe(1);
  });
}

test.describe('area tool clicks', () => {
  test.use({ hasTouch: true });

  test('rectangle and lasso clear only nodes on click or tap and keep them on Shift-click', async ({ page }) => {
    await page.goto('/tests/fixtures/standalone-pick.html?renderer=webgl');
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const selected = () => page.evaluate(() => {
      const { selectedNodes, selectedEdges } = window.__helios.behavior.selection.state;
      return { nodes: [...selectedNodes], edges: [...selectedEdges] };
    });
    for (const tool of ['rectangle', 'lasso']) {
      await page.evaluate(tool => {
        const selection = window.__helios.behavior.selection;
        selection.areaTool(tool);
        selection.selectNodes([0, 1]);
        selection.selectEdges([0]);
      }, tool);
      const surface = page.locator(`[data-helios-area-tool="${tool}"]`);
      const box = await surface.boundingBox();
      const point = { x: box.width / 2, y: box.height / 2 };
      await surface.click({ position: point, modifiers: ['Shift'] });
      expect(await selected()).toEqual({ nodes: [0, 1], edges: [0] });
      await surface.click({ position: point });
      expect(await selected()).toEqual({ nodes: [], edges: [0] });
      await page.evaluate(() => { window.__helios.behavior.selection.selectNodes([1]); });
      await surface.tap({ position: point });
      expect(await selected()).toEqual({ nodes: [], edges: [0] });
      await expect(surface).toBeVisible();
    }
  });
});
