import { expect, test } from '@playwright/test';

for (const engine of ['d3force3d', 'jitter']) {
  test(`${engine} follows stable IDs when a sparse layout filter changes during a tick`, async ({ page }) => {
    await page.goto(`/tests/fixtures/demo.html?renderer=webgl&nodes=128&layout=${engine}&mode=3d`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const result = await page.evaluate(async engine => {
      const h = window.__helios;
      h.stopLayout();
      h.scheduler.stop();
      const layout = h.layout();
      const reply = () => new Promise((resolve, reject) => {
        const worker = layout.worker;
        const receive = ({ data }) => {
          if (data.type !== 'positions') return;
          worker.removeEventListener('message', receive);
          worker.removeEventListener('error', fail);
          resolve();
        };
        const fail = event => reject(new Error(event.message));
        worker.addEventListener('message', receive);
        worker.addEventListener('error', fail, { once: true });
      });
      const tick = () => {
        const done = reply();
        layout.step();
        return done;
      };
      if (layout.pending) await reply();
      h.network.nodeAttribute('subsetA', (_value, id) => Number(id === 0 || id >= 126));
      h.network.nodeAttribute('subsetB', (_value, id) => Number(id === 5 || id >= 126));
      const filter = name => h.setGraphFilter({ scope: 'render+layout', nodeQuery: name + ' > 0' });
      const read = id => h.visuals.withBufferAccess(() => Array.from(h.visuals.nodePositions.subarray(id * 3, id * 3 + 3)));
      const write = (id, xyz) => h.visuals.withBufferAccess(() => h.visuals.nodePositions.set(xyz, id * 3));
      filter('subsetA');
      const activeIds = () => layout.network.withBufferAccess(() => Array.from(layout.network.nodeIndices), { nodeIndices: true });
      const first = activeIds();
      const pinned = [-19, 31, 9];
      layout.setNodeConstraints(new Map([[126, pinned]]));
      await tick();
      await tick();
      const survivor = read(127);
      // Stop applying forces, leaving only D3's existing velocity.
      if (engine === 'd3force3d') layout.setSettings({ forcesStrength: 0, gravity: 0, viscosity: 0, recenter: false });
      const stale = tick();
      filter('subsetB');
      const second = activeIds();
      write(0, [799, 72, -8]);
      const hidden = read(0);
      await stale;
      const afterStale = read(0);
      await tick();
      return { first, second, hidden, afterStale, afterTick: read(0), pinned: read(126),
        survivor, moving: read(127) };
    }, engine);
    expect(result.first).toEqual([0, 126, 127]);
    expect(result.second).toEqual([5, 126, 127]);
    expect(result.afterStale).toEqual(result.hidden);
    expect(result.afterTick).toEqual(result.hidden);
    expect(result.pinned).toEqual([-19, 31, 9]);
    expect(result.moving).not.toEqual(result.survivor);
  });
}
