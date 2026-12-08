import { expect, test } from '@playwright/test';

for (const renderer of ['webgl', 'webgpu']) {
  for (const mode of ['2d', '3d']) {
    test(`${renderer === 'webgpu' ? '@webgpu ' : ''}${mode} offsets and GPU bends keep three edges separately pickable`, async ({ page }) => {
      await page.goto(`/?dataset=parallel-edges&renderer=${renderer}&mode=${mode}&session=0`);
      await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready && !window.__helios._pendingFrameNetwork);
      const probe = routing => page.evaluate(async routing => {
        const { probeParallelEdges } = await import('/tests/fixtures/parallel-edge-probe.js');
        return probeParallelEdges(routing);
      }, routing);
      const offset = await probe('offset');
      const curved = await probe('curved');
      for (const result of [offset, curved]) {
        expect(result.backend).toBe(renderer === 'webgl' ? 'webgl2' : renderer);
        expect(result.misses).toEqual([]);
        expect(result.gaps).toEqual([]);
        expect(result.ids).toEqual([0, 1, 2]);
      }
      expect(curved.maxDistance).toBeGreaterThan(offset.maxDistance + 3);
      if (mode === '2d') {
        await page.evaluate(() => { window.__helios.setGraphFilter({ edgeQuery: 'weight > 0.25', scope: 'render' }); });
        const filtered = await probe('curved');
        expect(filtered.ids).toEqual([1, 2]);
        expect(filtered.misses).toEqual([]);
        expect(filtered.gaps).toEqual([]);
        await page.evaluate(() => {
          window.__helios.clearGraphFilter();
          window.__helios.network.removeEdges([1]);
        });
        const edited = await probe('offset');
        expect(edited.ids).toEqual([0, 2]);
        expect(edited.misses).toEqual([]);
        expect(edited.gaps).toEqual([]);
      }
      const off = await probe('off');
      expect(off.maxDistance).toBeLessThan(offset.maxDistance);
    });
  }
}
