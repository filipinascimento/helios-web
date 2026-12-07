import { expect, test } from '@playwright/test';

test('@webgpu draw every combination of fully mapped node- and edge-sourced channels within ten slots', async ({ page }) => {
  await page.goto('/tests/fixtures/demo.html?renderer=webgpu&dataset=directed&mode=2d');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  const result = await page.evaluate(async () => {
    const { drawFullyMappedEdges } = await import('./mapped-edge-bindings.js');
    return drawFullyMappedEdges(window.__helios.renderer.graphLayer);
  });
  expect(result.nodeCount).toBe(8);
  expect(result.counts).toEqual(Array(16).fill(10));
  expect(result.limit).toBeGreaterThanOrEqual(10);
});

test('WebGL2 binds every combination of fully mapped node- and edge-sourced channels', async ({ page }) => {
  await page.goto('/tests/fixtures/demo.html?renderer=webgl&dataset=directed&mode=2d');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  const counts = await page.evaluate(async () => {
    const { drawFullyMappedWebGLEdges } = await import('./mapped-edge-bindings.js');
    return drawFullyMappedWebGLEdges(window.__helios);
  });
  expect(counts).toHaveLength(16);
  expect(Math.min(...counts)).toBeGreaterThanOrEqual(8);
});
