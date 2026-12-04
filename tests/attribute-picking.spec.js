import { test, expect } from '@playwright/test';

async function runPickFlow(page, renderer) {
  const query = new URLSearchParams({ nodes: '4', layout: 'none', mode: '2d', renderer, pickTest: '1' });
  await page.goto(`/tests/fixtures/demo.html?${query}`);
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready, null, { timeout: 15_000 });

  const { rendererType, picks } = await page.evaluate(async () => {
    const helios = window.__helios;
    helios.stopCameraTransition();
    await helios.renderAttributeTracking();

    const { camera, device } = helios.renderer;
    const { width, height } = document.querySelector('canvas').getBoundingClientRect();
    const { viewProjection } = camera.getUniforms();
    const centers = helios.network.withBufferAccess(() => {
      const { view } = helios.network.getNodeAttributeBuffer('_helios_visuals_position');
      return Array.from(helios.network.nodeIndices, (id) => {
        const offset = id * 3;
        const x = view[offset];
        const y = view[offset + 1];
        const z = view[offset + 2];
        const clipX = viewProjection[0] * x + viewProjection[4] * y + viewProjection[8] * z + viewProjection[12];
        const clipY = viewProjection[1] * x + viewProjection[5] * y + viewProjection[9] * z + viewProjection[13];
        const clipW = viewProjection[3] * x + viewProjection[7] * y + viewProjection[11] * z + viewProjection[15];
        return {
          id,
          x: (clipX / clipW + 1) * width / 2,
          y: (1 - clipY / clipW) * height / 2,
        };
      });
    }, { nodeIndices: true });

    const picks = [];
    for (const center of centers) {
      const picked = await helios.pickAttributesAt(center.x, center.y);
      picks.push({ ...center, pickedId: picked.node });
    }
    return { rendererType: device.type, picks };
  });

  expect(rendererType).toBe(renderer === 'webgl' ? 'webgl2' : 'webgpu');
  expect(picks.map(({ id }) => id)).toEqual([0, 1, 2, 3]);
  for (const { id, x, y, pickedId } of picks) {
    expect(pickedId, `node ${id} at projected center (${x.toFixed(1)}, ${y.toFixed(1)})`).toBe(id);
  }
}

test('attribute picking works in headless chromium (webgl)', async ({ page }) => {
  await runPickFlow(page, 'webgl');
});

test('@webgpu attribute picking works in headed webgpu when available', async ({ page }) => {
  await page.goto('/tests/fixtures/blank.html');
  const supported = await page.evaluate(() => Boolean(navigator.gpu));
  test.skip(!supported, 'WebGPU not available in browser');
  await runPickFlow(page, 'webgpu');
});
