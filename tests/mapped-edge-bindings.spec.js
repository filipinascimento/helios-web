import { expect, test } from '@playwright/test';

for (const routing of ['off', 'offset', 'curved', 'clockwise', 'self-loops']) {
  test(`@webgpu fully mapped channels with ${routing} routing fit within ten slots`, async ({ page }) => {
    await page.goto('/?renderer=webgpu&dataset=parallel-edges&mode=2d');
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const result = await page.evaluate(async routing => {
      const { drawFullyMappedEdges } = await import('/tests/fixtures/mapped-edge-bindings.js');
      return drawFullyMappedEdges(window.__helios.renderer.graphLayer, routing === 'self-loops' ? 'off' : routing, routing === 'self-loops');
    }, routing);
    expect(result.nodeCount).toBe(9);
    expect(result.counts).toEqual(Array(16).fill(10));
    expect(result.limit).toBeGreaterThanOrEqual(10);
  });

  test(`WebGL2 binds all fully mapped channels with ${routing} routing`, async ({ page }) => {
    await page.goto(`/?renderer=webgl&dataset=parallel-edges&mode=2d&loops=${Number(routing === 'self-loops')}`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const counts = await page.evaluate(async routing => {
      const { drawFullyMappedWebGLEdges } = await import('/tests/fixtures/mapped-edge-bindings.js');
      return drawFullyMappedWebGLEdges(window.__helios, routing === 'self-loops' ? 'off' : routing);
    }, routing);
    expect(counts).toHaveLength(16);
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(8);
  });
}
