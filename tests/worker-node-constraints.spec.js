import { expect, test } from '@playwright/test';

for (const kind of ['force3d', 'jitter', 'd3-force-3d']) {
  test(`${kind} holds edits and releases the final position across worker ticks and ID reuse`, async ({ page }) => {
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&nodes=8&layout=none');
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const result = await page.evaluate(async kind => {
      const { WorkerLayout } = await import('/src/layouts/Layout.js');
      const { D3Force3DLayout } = await import('/src/layouts/d3force3dLayoutWorker.js');
      const h = window.__helios;
      h.stopLayout();
      h.scheduler.stop();
      const n = h.network;
      const d3 = kind === 'd3-force-3d';
      const layout = d3 ? new D3Force3DLayout(n, h.visuals, { mode: '3d' })
        : new WorkerLayout(n, h.visuals, { layout: kind, mode: '3d', depth: 10 });
      await layout.initialize();
      const read = id => h.visuals.withBufferAccess(() =>
        Array.from(h.visuals.nodePositions.subarray(3 * id, 3 * id + 3)));
      const tick = () => {
        const worker = layout.worker;
        const reply = new Promise((resolve, reject) => {
          const received = ({ data }) => {
            if (data.type !== 'positions') return;
            worker.removeEventListener('message', received);
            worker.removeEventListener('error', failed);
            resolve();
          };
          const failed = event => reject(new Error(event.message));
          worker.addEventListener('message', received);
          worker.addEventListener('error', failed, { once: true });
        });
        layout.step();
        return reply;
      };
      try {
        const firstReply = tick();
        const pins = new Map([[1, [31, -47, 59]], [4, [-73, -61, 20]]]);
        layout.setNodeConstraints(pins);
        const immediate = read(1);
        await firstReply;
        const whilePending = read(1);
        const initialNeighbor = read(2);
        await tick();
        await tick();
        const held = read(1);
        const movedNeighbor = read(2);
        // Change and release without a worker step in between. Freeze ordinary
        // forces on the next step so its starting position can be checked exactly.
        const oldTick = tick();
        pins.set(1, [-123, 44, 88]);
        layout.setNodeConstraints(pins, [1]);
        pins.delete(1);
        layout.setNodeConstraints(pins, [1]);
        await oldTick;
        const release = read(1);
        layout.setSettings(d3 ? { forcesStrength: 0, gravity: 0, viscosity: 1, recenter: false }
          : { jitter: 0, kGravity: 0, kAttraction: 0, kRepulsion: 0, damping: 0, recenter: false });
        await tick();
        const afterRelease = read(1);

        pins.set(1, [9, 8, 7]);
        layout.setNodeConstraints(pins);
        const stale = tick();
        n.removeNodes([1]);
        const [reused] = n.addNodes(1);
        h.visuals.withBufferAccess(() => h.visuals.nodePositions.set([63, 29, -12], 3 * reused));
        await stale;
        const afterReuse = read(reused);
        await tick();
        const afterRebuild = read(reused);
        n.addNodes(n.nodeCapacity);
        await tick();
        const pinnedAfterGrowth = read(4);

        pins.delete(1);
        pins.delete(4);
        layout.setNodeConstraints(pins);
        layout.setSettings(d3 ? { gravity: 0.5, viscosity: 0.1 }
          : { jitter: 3, kGravity: 0.5, eta: 1 });
        await tick();
        const mobileAgain = read(4);
        return { immediate, whilePending, held, movedNeighbor, initialNeighbor,
          release, afterRelease, reused, afterReuse, afterRebuild, pinnedAfterGrowth, mobileAgain };
      } finally {
        layout.dispose();
      }
    }, kind);
    for (const phase of ['immediate', 'whilePending', 'held']) {
      expect(result[phase], phase).toEqual([31, -47, 59]);
    }
    expect(result.movedNeighbor).not.toEqual(result.initialNeighbor);
    expect(result.release).toEqual([-123, 44, 88]);
    expect(result.afterRelease).toEqual(result.release);
    expect(result.reused).toBe(1);
    expect(result.afterReuse).toEqual([63, 29, -12]);
    expect(result.afterRebuild).toEqual(result.afterReuse);
    expect(result.pinnedAfterGrowth).toEqual([-73, -61, 20]);
    expect(result.mobileAgain).not.toEqual(result.pinnedAfterGrowth);
  });
}
