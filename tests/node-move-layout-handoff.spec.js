import { expect, test } from '@playwright/test';

for (const renderer of ['webgl', 'webgpu']) {
  test('dragged positions and locks survive live layout changes on ' + (renderer === 'webgpu' ? 'WebGPU @webgpu' : 'WebGL2'), async ({ page }) => {
    await page.goto('/tests/fixtures/demo.html?layout=gpuforce&nodes=64&mode=3d&renderer=' + renderer);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const result = await page.evaluate(async () => {
      const h = window.__helios;
      h.editing(true);
      const id = 7;
      const drag = await h._beginNodeMove([id]);
      const expected = Array.from(drag.positions, (v, axis) => v + [20, -35, 18][axis]);
      drag.move([20, -35, 18]);
      const frames = async (count = 5) => {
        for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame);
      };
      await frames();
      const gpuHeld = Array.from(await h.layout().readNodePositions([id]));
      drag.finish(true);
      await frames();
      const gpuPinned = Array.from(await h.layout().readNodePositions([id]));
      const worker = h.createLayout({ type: 'd3force3d' });
      h.layout(worker);
      while (worker.isPositionHandoffPending()) await frames(1);
      await frames();
      const read = () => h.visuals.withBufferAccess(() => Array.from(h.visuals.nodePositions.slice(id * 3, id * 3 + 3)));
      const workerPinned = read();
      h.stopLayout();
      const paused = await h._beginNodeMove([id]);
      paused.move([9, 0, 0]);
      paused.finish(false);
      await frames();
      const workerReleased = read();
      return { expected, gpuHeld, gpuPinned, workerPinned, workerReleased, state: h.scheduler.getLayoutState() };
    });
    for (let k = 0; k < 3; k++) {
      for (const coords of [result.gpuHeld, result.gpuPinned, result.workerPinned]) {
        expect(coords[k]).toBeCloseTo(result.expected[k], 3);
      }
      expect(result.workerReleased[k]).toBeCloseTo(result.expected[k] + (k === 0 ? 9 : 0), 3);
    }
    expect(result.state).toBe('stopped');
  });
}
