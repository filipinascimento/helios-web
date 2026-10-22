import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';
import { AttributeType } from 'helios-network';

for (const renderer of ['webgl', 'webgpu']) {
  test(`density splats reuse style edits and match forced redraws ${renderer === 'webgpu' ? '@webgpu' : 'WebGL'}`, async ({ page }, testInfo) => {
    test.setTimeout(90_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&mode=3d&layout=none&nodes=128`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    await page.evaluate(async (floatType) => {
      const h = window.__helios;
      h.layers.canvas.dataset.densityTest = 'true';
      h.edgeTransparencyMode('weighted');
      h.shadedEnabled(true);
      h.ambientOcclusionEnabled(true);
      // Unequal fields make log-ratio style checks non-vacuous (the ring's
      // normalized Degree and Uniform fields would be identical).
      h.network.defineNodeAttribute('density_splat_weight', floatType, 1);
      h.network.withBufferAccess(() => {
        const weights = h.network.getNodeAttributeBuffer('density_splat_weight').view;
        for (let i = 0; i < weights.length; i++) weights[i] = 1 + i % 17;
      });
      h.network.bumpNodeAttributeVersion('density_splat_weight');
      h.density({ enabled: true, property: 'density_splat_weight', qualityScale: 1 });
      const layer = h._densityLayer;
      // Read a retained render target: completion of a WebGPU submission alone
      // does not make a DOM screenshot observe that frame's presentation.
      window.__densityTarget = h.renderer.createFramebuffer(h.layers.canvas.width, h.layers.canvas.height);
      h.renderer.setRenderTarget(window.__densityTarget);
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
    }, AttributeType.Float);
    const snapshot = async () => {
      const result = await page.evaluate(async () => {
        const h = window.__helios;
        const target = window.__densityTarget;
        const pixels = await h.renderer.readPixels(target, { x: 0, y: 0, width: target.width, height: target.height });
        const encoded = await new Promise((resolve, reject) => {
          const reader = new FileReader(); reader.onload = () => resolve(reader.result.split(',')[1]);
          reader.onerror = reject; reader.readAsDataURL(new Blob([pixels]));
        });
        return { encoded, width: target.width, height: target.height,
          bgra: h.renderer.device.format?.startsWith('bgra') === true };
      });
      const data = Buffer.from(result.encoded, 'base64');
      if (result.bgra) for (let i = 0; i < data.length; i += 4) [data[i], data[i + 2]] = [data[i + 2], data[i]];
      return { data, bytes: PNG.sync.write({ width: result.width, height: result.height, data }) };
    };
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
      expect(cached.data.equals(before.data), `${mode} style changed bitmap`).toBe(false);
      const forcedDraws = await page.evaluate(async () => {
        window.__forceDensityRedraw = true;
        await window.__densityFrames();
        window.__forceDensityRedraw = false;
        return window.__splatDraws;
      });
      expect(forcedDraws).toBeGreaterThan(0);
      const fresh = await snapshot();
      if (!fresh.data.equals(cached.data)) {
        await testInfo.attach(`${mode}-cached`, { body: cached.bytes, contentType: 'image/png' });
        await testInfo.attach(`${mode}-fresh`, { body: fresh.bytes, contentType: 'image/png' });
        await page.evaluate(async () => {
          window.__forceDensityRedraw = true;
          await window.__densityFrames();
          window.__forceDensityRedraw = false;
        });
        const again = await snapshot();
        await testInfo.attach(`${mode}-fresh-again`, { body: again.bytes, contentType: 'image/png' });
        const differences = (a, b) => {
          let changed = 0; let maximum = 0; let total = 0;
          for (let i = 0; i < a.length; i++) {
            const delta = Math.abs(a[i] - b[i]);
            changed += delta > 0 ? 1 : 0; maximum = Math.max(maximum, delta); total += delta;
          }
          return { changedChannels: changed, maxChannelDifference: maximum, meanChannelDifference: total / a.length };
        };
        await testInfo.attach(`${mode}-differences`, { body: JSON.stringify({
          cachedToFresh: differences(cached.data, fresh.data), freshToFresh: differences(fresh.data, again.data),
        }), contentType: 'application/json' });
      }
      expect(fresh.data.equals(cached.data), `${mode} cached and freshly accumulated images`).toBe(true);
    }
    const invalidations = await page.evaluate(async () => {
      const h = window.__helios;
      h.renderer.setRenderTarget(null);
      const target = window.__densityTarget;
      if (target.type === 'webgpu') { target.texture.destroy(); target.depthTexture?.destroy(); }
      else { const gl = h.renderer.device.gl; gl.deleteFramebuffer(target.handle); gl.deleteTexture(target.texture); gl.deleteRenderbuffer(target.depth); }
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
