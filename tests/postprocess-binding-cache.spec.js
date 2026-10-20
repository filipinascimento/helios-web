import { test, expect } from '@playwright/test';

test('postprocess bindings survive resize, density modes, AO quality, and export @webgpu', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && !/favicon|404/.test(message.text())) errors.push(message.text());
  });
  await page.goto('/tests/fixtures/demo.html?renderer=webgpu&mode=3d&layout=none&nodes=256');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  expect(await page.evaluate(() => window.__helios.renderer.device.type)).toBe('webgpu');
  await page.evaluate(async () => {
    const h = window.__helios;
    const gpu = h.renderer.device.device;
    window.__cacheValidationErrors = [];
    gpu.addEventListener('uncapturederror', (event) => window.__cacheValidationErrors.push(event.error.message));
    h.edgeTransparencyMode('weighted');
    h.shadedEnabled(true);
    h.ambientOcclusionEnabled(true);
    h.density({ enabled: true, property: 'Degree', qualityScale: 1 });
    h.labels({ mode: 'auto', source: '$index', maxVisible: 24, minScreenRadiusPx: 0 });
    window.__cacheFrames = async (count = 6) => {
      for (let i = 0; i < count; i++) {
        h.requestRender();
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      }
      await h.renderer.device.device.queue.onSubmittedWorkDone();
    };
    await window.__cacheFrames();
    window.__cacheRenderCount = 0;
    const originalRender = h.renderer.render;
    h.renderer.render = function (...args) {
      window.__cacheRenderCount++;
      return originalRender.apply(this, args);
    };
    window.__postprocessCreates = 0;
    const original = gpu.createBindGroup;
    gpu.createBindGroup = function (descriptor) {
      if (/^Helios (ao|density|weighted)/.test(descriptor.label ?? '')) window.__postprocessCreates++;
      return original.call(this, descriptor);
    };
  });
  const stable = await page.evaluate(async () => {
    await window.__cacheFrames(10);
    const h = window.__helios;
    return { created: window.__postprocessCreates, frames: window.__cacheRenderCount, width: h.layers.size.width,
      roles: [h.renderer.graphLayer.weightedBindingCache.groups.size,
        h.renderer.graphLayer.ambientOcclusion.bindingCache.groups.size,
        h._densityLayer.webgpuBindingCache.groups.size] };
  });
  expect(stable.roles).toEqual([1, 4, 2]);
  expect(stable.frames).toBeGreaterThanOrEqual(10);
  expect(stable.created).toBe(0);
  await page.setViewportSize({ width: 960, height: 640 });
  await page.evaluate(() => {
    document.querySelector('#app').style.width = '800px';
    document.querySelector('#app').style.height = '600px';
  });
  await expect.poll(() => page.evaluate(() => window.__helios.layers.size.width)).not.toBe(stable.width);
  const resized = await page.evaluate(async () => {
    await window.__cacheFrames();
    const h = window.__helios;
    const afterResize = window.__postprocessCreates;
    h.density({ colormap: 'interpolateViridis', compareProperty: 'Uniform', comparisonMode: 'logRatio' });
    h.ambientOcclusionQuality('high');
    h.ambientOcclusionMode('smooth');
    await window.__cacheFrames();
    return { afterResize, total: window.__postprocessCreates,
      logRatio: Boolean(h._densityLayer.webgpu.bindGroupCompositeLogRatio) };
  });
  expect(resized.afterResize).toBeGreaterThan(0);
  expect(resized.total).toBeGreaterThan(resized.afterResize);
  expect(resized.logRatio).toBe(true);
  const exported = await page.evaluate(async () => {
    const h = window.__helios;
    const blob = await h.exportFigureBlob({ format: 'png', width: 480, height: 320, scale: 1 });
    await window.__cacheFrames();
    const before = window.__postprocessCreates;
    const framesBefore = window.__cacheRenderCount;
    await window.__cacheFrames(10);
    return { bytes: blob.size, created: window.__postprocessCreates - before,
      frames: window.__cacheRenderCount - framesBefore,
      validationErrors: window.__cacheValidationErrors,
      labels: document.querySelectorAll('.helios-label-layer text[data-node-id]').length };
  });
  expect(exported.bytes).toBeGreaterThan(1000);
  expect(exported.created).toBe(0);
  expect(exported.frames).toBeGreaterThanOrEqual(10);
  expect(exported.labels).toBeGreaterThan(0);
  expect(exported.validationErrors).toEqual([]);
  expect(errors).toEqual([]);
});
