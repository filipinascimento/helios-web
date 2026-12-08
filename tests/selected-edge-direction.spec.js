import { expect, test } from '@playwright/test';

for (const renderer of ['webgl', 'webgpu']) {
  test(`${renderer === 'webgpu' ? '@webgpu ' : ''}selected edge direction matches drawn and picked reciprocal edges`, async ({ page }) => {
    await page.goto(`/?dataset=parallel-edges&renderer=${renderer}&mode=2d&session=0&routing=offset`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready && !window.__helios._pendingFrameNetwork);
    await page.evaluate(() => {
      const h = window.__helios;
      h.network.removeEdges([1, 3, 4, 5, 6, 7]);
      h.edgeMapper.channel('decoration').constant('solid').done();
      h._applyMappersSafely();
      h.interactionRenderOrder(true);
      h.behavior.selection.selectNodes([0]);
      // Hide inherited selection so the remaining visible and pickable IDs are unambiguous.
      h.edgeStateStyle('SELECTED', { widthMul: 0 });
    });
    const probe = () => page.evaluate(async () => {
      const { probeParallelEdges } = await import('/tests/fixtures/parallel-edge-probe.js');
      return probeParallelEdges('offset');
    });
    const selection = page.getByRole('combobox', { name: 'Selected edge direction', includeHidden: true });
    await expect(selection).toHaveValue('both');
    // Keep node size and geometry constant while recording each edge's pick coordinates.
    await page.evaluate(() => { window.__helios.behavior.selection.update({ selectedConnectedEdges: false }); });
    await expect(selection).toBeDisabled();
    const baseline = await probe();
    expect(baseline.ids).toEqual([0, 2]);
    await page.evaluate(() => { window.__helios.behavior.selection.update({ selectedConnectedEdges: true }); });
    for (const [direction, visible] of [['outgoing', [2]], ['incoming', [0]], ['both', []]]) {
      await selection.selectOption(direction, { force: true });
      const result = await probe();
      expect(result.ids, direction).toEqual(visible);
      expect(result.misses, direction).toEqual([]);
      expect(result.gaps, direction).toEqual([]);
      if (direction !== 'both') {
        const last = await page.evaluate(() => {
          const n = window.__helios.network;
          return n.withBufferAccess(() => n.edgeIndices.at(-1), { edgeIndices: true });
        });
        expect(last).toBe(direction === 'outgoing' ? 0 : 2);
      }
      const picked = await page.evaluate(async points => {
        const tracker = window.__helios.attributeTracker;
        return Promise.all(points.map(async xy => (await tracker.pick(...xy)).edge));
      }, [baseline.pickPoints[0], baseline.pickPoints[2]]);
      expect(picked).toEqual([0, 2].map(id => visible.includes(id) ? id : -1));
    }
    await selection.selectOption('outgoing', { force: true });
    await page.evaluate(() => { window.__helios.behavior.selection.selectEdges([2]); });
    expect((await probe()).ids).toEqual([]);
    await page.evaluate(() => {
      const s = window.__helios.behavior.selection;
      s.selectEdges([], { mode: 'replace' });
      s.selectNodes([0, 1], { mode: 'replace' });
    });
    expect((await probe()).ids).toEqual([]);
  });
}
