import { test, expect } from '@playwright/test';

for (const [backend, mode] of [['webgl', '2d'], ['webgl', '3d'], ['webgpu', '2d'], ['webgpu', '3d']]) {
  test(`${backend === 'webgpu' ? '@webgpu ' : ''}${mode} directed fixture preserves edge identities and picks the visible node contour`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 800, height: 600 });
    await page.goto(`/tests/fixtures/demo.html?dataset=directed&renderer=${backend}&mode=${mode}`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready || window.__heliosError);
    const fixture = await page.evaluate(() => {
      if (window.__heliosError) throw new Error(window.__heliosError);
      const { nodes, edges } = window.__HELIOS_SYNTHETIC_DATASET__;
      const h = window.__helios;
      h.stopCameraTransition();
      const endpoints = h.network.withBufferAccess(() => {
        const pairs = h.network.edgesView;
        return edges.map((id) => [pairs[2 * id], pairs[2 * id + 1]]);
      });
      return { nodes, edges, endpoints, backend: h.renderer.device.type };
    });
    expect(fixture.backend).toBe(backend === 'webgl' ? 'webgl2' : 'webgpu');
    const [a, b] = fixture.nodes;
    expect(new Set(fixture.edges).size).toBe(5);
    expect(fixture.endpoints).toEqual([[a, b], [b, a], [a, b], [a, a], [a, a]]);
    await testInfo.attach('straight-edge-baseline', { body: await page.screenshot(), contentType: 'image/png' });

    const hits = await page.evaluate(async (id) => {
      const { probeNodeContours } = await import('/tests/fixtures/node-contour-probes.js');
      return probeNodeContours(id);
    }, a);
    expect(hits.radius).toBeGreaterThan(8);
    expect(hits.radius).toBeLessThan(120);
    for (const [shape, probe] of Object.entries(hits.probes)) {
      expect(probe.area / hits.probes.circle.area, shape).toBeCloseTo(shape === 'star' ? 0.85 ** 2 : 1, 1);
      const { center, corner, centerAlpha, cornerAlpha } = probe;
      expect(probe.top, shape).toBe(shape === 'wye' ? -1 : a);
      expect(probe.topAlpha, shape).toBe(shape === 'wye' ? 0 : 255);
      const openBottom = shape === 'triangle' || shape === 'star';
      expect(probe.bottom, shape).toBe(openBottom ? -1 : a);
      expect(probe.bottomAlpha, shape).toBe(openBottom ? 0 : 255);
      expect(center, shape).toBe(a);
      expect(centerAlpha, shape).toBeGreaterThan(128);
      expect(cornerAlpha, shape).toBe(shape === 'square' ? 255 : 0);
      if (shape === 'square') expect(corner).toBe(a);
      else expect(corner, shape).not.toBe(a);
    }
    // Both IDs are in the same draw. A keeps a round corner and B a square
    // corner, including when the picker uses the separate depth pass in 3D.
    const mixed = await page.evaluate(async (ids) => {
      const { probeNodeContours } = await import('/tests/fixtures/node-contour-probes.js');
      const samples = [];
      for (const id of ids) {
        const { probes } = await probeNodeContours(id, ['by-id']);
        samples.push(probes['by-id']);
      }
      return samples;
    }, [a, b]);
    expect(mixed.map(({ center }) => center)).toEqual([a, b]);
    expect(mixed.map(({ corner }) => corner)).toEqual([-1, b]);
    expect(mixed.map(({ cornerAlpha }) => cornerAlpha)).toEqual([0, 255]);
    // Reverse the two assignments to distinguish attribute lookup from ID cycling.
    const mapped = await page.evaluate(async (ids) => {
      const { probeNodeContours } = await import('/tests/fixtures/node-contour-probes.js');
      const samples = [];
      for (const id of ids) samples.push((await probeNodeContours(id, ['mapped'])).probes.mapped);
      const h = window.__helios;
      const layer = h.renderer.graphLayer;
      const getResource = () => layer.nodeRenderStyle.buffer ?? layer.nodeRenderStyle.texture;
      const resource = getResource();
      h.network.withBufferAccess(() => {
        const words = h.network.getNodeAttributeBuffer('_helios_visuals_render_style').view;
        for (const id of ids) words[id] = (words[id] & 0xff) | 0xa5beef00;
      });
      h.network.bumpNodeAttributeVersion('_helios_visuals_render_style');
      h.nodeMapper.channel('shape').from('$index').threshold([0.5], ['triangle', 'wye']).done();
      h._applyMappersSafely();
      await h.renderAttributeTracking();
      const reuse = resource != null && resource === getResource();
      const codes = h.network.withBufferAccess(() => ids.map(id => h.network.getNodeAttributeBuffer('_helios_visuals_render_style').view[id]));
      h.nodeMapper.channel('shape').constant('square').done();
      h._applyMappersSafely();
      await h.renderAttributeTracking();
      return { samples, codes, reuse, released: layer.nodeRenderStyle == null };
    }, [a, b]);
    expect(mapped.samples.map(p => p.corner)).toEqual([a, -1]);
    expect(mapped.samples.map(p => p.cornerAlpha)).toEqual([255, 0]);
    expect(mapped.codes).toEqual([0xa5beef03, 0xa5beef06]);
    expect(mapped.reuse && mapped.released).toBe(true);
    const mappedStar = await page.evaluate(async (id) => {
      const { probeNodeContours } = await import('/tests/fixtures/node-contour-probes.js');
      return (await probeNodeContours(id, ['mapped'], 'star')).probes.mapped;
    }, a);
    expect(mappedStar.area / hits.probes.star.area).toBeCloseTo(1, 1);
  });
}

test('legacy appearance snapshots still restore the mixed node palette', async ({ page }) => {
  await page.goto('/?session=0&layout=none&mode=2d&renderer=webgl&nodes=32');
  await page.waitForFunction(() => Boolean(window.__helios?.behavior?.appearance));
  await expect(page.getByRole('combobox', { name: 'Node Shape', exact: true, includeHidden: true })).toHaveCount(0);
  const restored = await page.evaluate(() => {
    const h = window.__helios;
    const behavior = h.behavior.appearance;
    h.nodeShape('by-id');
    const saved = behavior.serialize();
    h.nodeShape('square');
    behavior.restore(JSON.parse(JSON.stringify(saved)));
    return { shape: h.nodeShape(), stored: saved.options.nodeStyle.shape };
  });
  expect(restored).toEqual({ shape: 'by-id', stored: 'by-id' });
});
