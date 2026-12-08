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

for (const renderer of ['webgl', 'webgpu']) {
  test(`${renderer === 'webgpu' ? '@webgpu ' : ''}incremental edits upload only dirty endpoint pages`, async ({ page }) => {
    await page.goto(`/?dataset=ws&nodes=10000&seed=47&layout=none&mode=2d&session=0&renderer=${renderer}`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready && !window.__helios._pendingFrameNetwork);
    const result = await page.evaluate(async () => {
      const { probeEndpointUploads } = await import('/tests/fixtures/parallel-edge-probe.js');
      return probeEndpointUploads();
    });
    expect(result.released).toBe(true);
    expect(result.idle).toBe(0);
    expect(result.batchCalls).toBeGreaterThan(0);
    expect(result.batchCalls).toBeLessThan(128);
    for (const bytes of result.bytes) {
      expect(bytes).toBeGreaterThan(0);
      expect(bytes).toBeLessThan(result.full / 16);
    }
  });
}

for (const renderer of ['webgl', 'webgpu']) {
  test(`${renderer === 'webgpu' ? '@webgpu ' : ''}topology edits wake an idle routed view`, async ({ page }) => {
    await page.goto(`/?dataset=parallel-edges&renderer=${renderer}&routing=offset&mode=2d&layout=none&session=0`);
    await page.waitForFunction(() => window.__helios?.network?.__heliosEdgeLaneSnapshot?.capacity > 0);
    const waitForLanes = () => page.waitForFunction(() => {
      const n = window.__helios.network;
      return n.__heliosEdgeLaneSnapshot?.version === n.getTopologyVersions().edge;
    });
    const readLanes = () => page.evaluate(() => {
      const n = window.__helios.network;
      return n.withBufferAccess(() => {
        const data = n.__heliosRoutedEndpoints;
        const laneOffset = data.byteOffset + n.__heliosEdgeLaneSnapshot.capacity * 8;
        return Array.from(new Float32Array(data.buffer, laneOffset, 3));
      });
    });
    const initial = await readLanes();
    const added = await page.evaluate(() => {
      const { network, scheduler } = window.__helios;
      const request = scheduler.requestRender.bind(scheduler);
      let requests = 0;
      scheduler.requestRender = () => { requests++; return request(); };
      try {
        const [id] = network.addEdges([[0, 1]]);
        return { id, requests };
      } finally {
        scheduler.requestRender = request;
      }
    });
    expect(added.requests).toBeGreaterThan(0);
    await waitForLanes();
    expect(await readLanes()).not.toEqual(initial);
    await page.evaluate(id => { window.__helios.network.removeEdges([id]); }, added.id);
    await waitForLanes();
    expect(await readLanes()).toEqual(initial);
  });
}

for (const renderer of ['webgl', 'webgpu']) {
  for (const mode of ['2d', '3d']) {
    test(`${renderer === 'webgpu' ? '@webgpu ' : ''}${mode} clockwise curves follow the directed endpoints`, async ({ page }) => {
      await page.goto(`/?dataset=parallel-edges&renderer=${renderer}&mode=${mode}&session=0&routing=clockwise`);
      await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready && !window.__helios._pendingFrameNetwork);
      const probe = () => page.evaluate(async () => {
        const { probeParallelEdges } = await import('/tests/fixtures/parallel-edge-probe.js');
        return probeParallelEdges('clockwise');
      });
      // Isolate two forward edges and one reverse so nearby rows cannot affect the pixel scan.
      await page.evaluate(() => { window.__helios.network.removeEdges([3, 4, 5, 6, 7]); });
      const mixed = await probe();
      expect(mixed.ids).toEqual([0, 1, 2]);
      expect(mixed.signedOffsets[0]).toBeGreaterThan(2);
      expect(mixed.signedOffsets[1]).toBeGreaterThan(mixed.signedOffsets[0] + 2);
      expect(mixed.signedOffsets[2]).toBeLessThan(-2);
      expect(mixed.misses).toEqual([]);
      expect(mixed.gaps).toEqual([]);
      // Losing the last parallel pair changes shaders. The remaining edge still bends.
      await page.evaluate(() => { window.__helios.network.removeEdges([1, 2]); });
      const single = await probe();
      expect(single.ids).toEqual([0]);
      expect(single.signedOffsets[0]).toBeGreaterThan(2);
      expect(single.gaps).toEqual([]);
      expect(single.misses).toEqual([]);
    });
  }
}
