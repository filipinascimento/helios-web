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
  });
}

test('appearance control saves and restores the mixed node palette', async ({ page }) => {
  await page.goto('/?session=0&layout=none&mode=2d&renderer=webgl&nodes=32');
  const select = page.getByRole('combobox', { name: 'Node Shape', exact: true, includeHidden: true });
  await expect(select).toHaveCount(1);
  // Exercise the real control even when the user's Nodes section starts collapsed.
  await select.selectOption('by-id', { force: true });
  const restored = await page.evaluate(() => {
    const h = window.__helios;
    const behavior = h.behavior.appearance;
    const saved = behavior.serialize();
    h.nodeShape('square');
    behavior.restore(JSON.parse(JSON.stringify(saved)));
    return { shape: h.nodeShape(), stored: saved.options.nodeStyle.shape };
  });
  expect(restored).toEqual({ shape: 'by-id', stored: 'by-id' });
  await expect(select).toHaveValue('by-id');
});
