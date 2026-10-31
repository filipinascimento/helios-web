import { test, expect } from '@playwright/test';

async function waitForDiagnostics(page) {
  await page.waitForFunction(() => {
    const diag = window.__HELIOS_DIAGNOSTICS__;
    return diag && (diag.ready || diag.error);
  });
  const diag = await page.evaluate(() => window.__HELIOS_DIAGNOSTICS__);
  if (!diag.ready) {
    throw new Error(`Renderer diagnostics not ready: ${diag.error ?? 'unknown error'}`);
  }
  return diag;
}

test('webgpu renderer uses indirect graph layer @webgpu', async ({ page }) => {
  await page.goto('/tests/fixtures/demo.html?renderer=webgpu');
  const diagnostics = await waitForDiagnostics(page);
  expect(diagnostics.renderer.toLowerCase()).toContain('webgpu');

  const info = await page.evaluate(() => {
    const helios = window.__helios;
    const hasInterpolationApi = typeof helios?.interpolation === 'function';
    return {
      graphLayer: helios?.renderer?.graphLayer?.constructor?.name ?? null,
      hasInterpolationApi,
      interpolation: hasInterpolationApi ? helios.interpolation() : undefined,
    };
  });
  expect(info.graphLayer).toBe('GraphLayerWebGPU');
  expect(info.hasInterpolationApi).toBe(true);
  expect(info.interpolation).toMatchObject({
    enabled: false,
    mode: 'gpu',
  });
});

test('webgpu renderer creates only the requested edge geometry and retains both after demand @webgpu', async ({ page }) => {
  await page.goto('/tests/fixtures/blank.html');

  const info = await page.evaluate(async () => {
    document.body.innerHTML = '<div id="app" style="width:400px;height:300px;"></div>';
    const { createDeterministicHelios } = await import('/src/tests/deterministicNetwork.js');
    const { helios } = await createDeterministicHelios(document.getElementById('app'), 'webgpu');
    await new Promise((resolve) => setTimeout(resolve, 250));
    const graphLayer = helios?.renderer?.graphLayer;
    const device = helios?.renderer?.device?.device ?? null;
    const visualConfig = graphLayer?.getVisualConfig?.(helios.network) ?? null;
    const edgeVariant = graphLayer?.resolveEdgeVariant?.(visualConfig) ?? null;
    graphLayer.edgePipelineCache.clear();
    graphLayer.edgeQuadPipelineCache.clear();
    const active = graphLayer.getEffectiveEdgeRenderingMode();
    const other = active === 'quad' ? 'line' : 'quad';
    const request = (geometry) => graphLayer.getEdgePipelinesForMode(
      graphLayer.edgeTransparencyMode ?? 'alpha', device, true, edgeVariant,
      helios.renderer.device.sampleCount ?? 1, null, geometry,
    );
    const first = request(active);
    const second = request(other);
    const again = request(active);
    return {
      graphLayer: graphLayer.constructor.name,
      activeCreated: Boolean(first[active]),
      unusedAbsent: !first[other],
      otherCreated: Boolean(second[other]),
      activeRetained: second[active] === first[active] && again[active] === first[active],
      otherRetained: again[other] === second[other],
    };
  });

  expect(info.graphLayer).toBe('GraphLayerWebGPU');
  expect(info.activeCreated).toBe(true);
  expect(info.unusedAbsent).toBe(true);
  expect(info.otherCreated).toBe(true);
  expect(info.activeRetained).toBe(true);
  expect(info.otherRetained).toBe(true);
});
