import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';

for (const renderer of ['webgl', 'webgpu']) {
  test(`density splats reuse style edits and match forced redraws ${renderer === 'webgpu' ? '@webgpu' : 'WebGL'}`, async ({ page }) => {
    test.setTimeout(90_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&mode=3d&layout=none&nodes=128`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    await page.evaluate(async () => {
      const h = window.__helios;
      h.layers.canvas.dataset.densityTest = 'true';
      h.edgeTransparencyMode('weighted');
      h.shadedEnabled(true);
      h.ambientOcclusionEnabled(true);
      h.density({ enabled: true, property: 'Degree', qualityScale: 1 });
      const layer = h._densityLayer;
      window.__splatDraws = 0;
      window.__densityGpuErrors = [];
      h.renderer.device.device?.addEventListener('uncapturederror', (event) => window.__densityGpuErrors.push(event.error.message));
      const name = h.renderer.device.type === 'webgpu' ? 'renderWebGPUSplatPass' : 'renderWebGLSplatPass';
      const original = layer[name];
      layer[name] = function (...args) {
        if (window.__forceDensityRedraw) this._splatCache = new WeakMap();
        const result = original.apply(this, args);
        if (result !== false) window.__splatDraws++;
        return result;
      };
      window.__densityFrames = async (count = 4) => {
        for (let i = 0; i < count; i++) {
          h.requestRender();
          await new Promise(requestAnimationFrame);
          await new Promise(requestAnimationFrame);
        }
        await h.renderer.device.device?.queue.onSubmittedWorkDone();
      };
      await window.__densityFrames();
    });
    const canvas = page.locator('canvas[data-density-test="true"]');
    const snapshot = async () => PNG.sync.read(await canvas.screenshot()).data;
    for (const mode of ['difference', 'logRatio']) {
      await page.evaluate(async (mode) => {
        window.__helios.density({ comparisonMode: mode, compareProperty: mode === 'logRatio' ? 'Uniform' : 'None',
          topographic: false, weightScale: 1000, logRatioRange: 3 });
        await window.__densityFrames();
        window.__splatDraws = 0;
      }, mode);
      const before = await snapshot();
      const draws = await page.evaluate(async () => {
        window.__helios.density({ topographic: true, weightScale: 100, logRatioRange: 1,
          colormap: 'interpolateViridis', logRatioColormap: 'interpolateRdBu',
          epsilon: 1e-5, logRatioZScore: true, logRatioSupportCorrection: false });
        await window.__densityFrames();
        return window.__splatDraws;
      });
      expect(draws).toBe(0);
      const cached = await snapshot();
      expect(cached.equals(before)).toBe(false);
      const forcedDraws = await page.evaluate(async () => {
        window.__forceDensityRedraw = true;
        await window.__densityFrames();
        window.__forceDensityRedraw = false;
        return window.__splatDraws;
      });
      expect(forcedDraws).toBeGreaterThan(0);
      expect((await snapshot()).equals(cached), `${mode} cached and freshly accumulated images`).toBe(true);
    }
    const invalidations = await page.evaluate(async () => {
      const h = window.__helios;
      const changes = [];
      const check = async (change) => {
        window.__splatDraws = 0;
        await change();
        await window.__densityFrames();
        changes.push(window.__splatDraws);
      };
      await check(() => h.setCameraPose({ mode: '3d', distance: 600 }, { source: 'test', applyState: false }));
      await check(() => h.density({ bandwidth: 15 }));
      await check(() => h.density({ qualityScale: 0.5 }));
      await check(() => {
        h.network.withBufferAccess(() => { h.network.getNodeAttributeBuffer('_helios_visuals_position').view[0] += 50; });
        h.visuals.bumpNodeAttributes('_helios_visuals_position');
        h.visuals.markPositionsDirty();
        h.scheduler.requestGeometry();
      });
      await check(() => h.behavior.selection.selectNodes([3], { mode: 'replace' }));
      await check(() => h.behavior.selection.selectNodes([5], { mode: 'replace' }));
      let exportSize = 0;
      await check(async () => { exportSize = (await h.exportFigureBlob({ format: 'png', width: 320, height: 240, scale: 2 })).size; });
      window.__splatDraws = 0;
      await window.__densityFrames();
      return { changes, exportSize, stableDraws: window.__splatDraws, errors: window.__densityGpuErrors };
    });
    expect(invalidations.changes.every((count) => count > 0)).toBe(true);
    expect(invalidations.stableDraws).toBe(0);
    expect(invalidations.exportSize).toBeGreaterThan(1000);
    expect(invalidations.errors).toEqual([]);
    expect(errors).toEqual([]);
  });
}
