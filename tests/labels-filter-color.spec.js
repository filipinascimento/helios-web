import { test, expect } from '@playwright/test';
import { AttributeType } from 'helios-network';

for (const renderer of ['webgl', 'webgpu']) for (const mode of ['2d', '3d']) {
  test(`${mode} labels stay filtered through color changes and camera motion ${renderer === 'webgpu' ? '@webgpu' : 'WebGL'}`, async ({ page }) => {
    test.setTimeout(60_000);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(`/tests/fixtures/demo.html?renderer=${renderer}&mode=${mode}&layout=none&nodes=256`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    await page.evaluate(type => {
      const h = window.__helios;
      h.stopLayout('labels-filter-test');
      h.cameraControls({ autoFit: false, orbit: false, followTarget: false });
      h.network.defineNodeAttribute('label_filter_group', type, 1);
      h.network.withBufferAccess(() => {
        const view = h.network.getNodeAttributeBuffer('label_filter_group').view;
        for (let i = 0; i < view.length; i++) view[i] = i;
      });
      h.network.bumpNodeAttributeVersion('label_filter_group');
      h.labels({ mode: 'auto', maxVisible: 30 });
      h.labelMapper.channel('color').from('label_filter_group').threshold([128], ['#115577', '#997733']).done();
      window.__labelTestGpuErrors = [];
      h.renderer.device.device?.addEventListener('uncapturederror', event => window.__labelTestGpuErrors.push(event.error.message));
    }, AttributeType.Float);
    const ids = () => page.locator('.helios-label-layer text[data-node-id]').evaluateAll(nodes => nodes
      .filter(node => Number(node.style.opacity || 1) > 0.05)
      .map(node => Number(node.dataset.nodeId)));
    await expect.poll(async () => (await ids()).length).toBeGreaterThan(0);
    const backend = await page.evaluate(() => window.__helios.renderer.device.type);
    expect(backend).toBe(renderer === 'webgpu' ? 'webgpu' : 'webgl2');
    await page.evaluate(() => {
      const h = window.__helios;
      window.__beforeLabelColor = h.network.withBufferAccess(() =>
        Array.from(h.network.getNodeAttributeBuffer('_helios_visuals_color').view.slice(0, 12)));
      h.setGraphFilter({ nodeQuery: 'label_filter_group < 128', scope: 'render' });
      if (!h.behavior.mappers.setChannelConfig('node', 'color', { type: 'colormap',
        attributes: '$index', domain: [0, 255], colormap: 'interpolateViridis', clamp: true })) throw Error('Color mapper unavailable');
      const pose = h.cameraPose();
      h.setCameraPose(h.mode() === '3d' ? { distance: pose.distance * 0.85 } : { zoom: pose.zoom * 1.15 }, { source: 'ui' });
    });
    await expect.poll(async () => {
      const current = await ids(); return current.length > 0 && current.every(id => id < 128);
    }, { timeout: 10_000 }).toBe(true);
    await expect.poll(() => page.evaluate(() => {
      const h = window.__helios;
      const after = h.network.withBufferAccess(() => Array.from(h.network.getNodeAttributeBuffer('_helios_visuals_color').view.slice(0, 12)));
      return after.some((value, index) => value !== window.__beforeLabelColor[index]);
    })).toBe(true);
    await expect(page.locator('.helios-label-layer text[data-node-id]').first()).toHaveAttribute('fill', '#115577');
    await page.evaluate(() => { window.__helios.setGraphFilter({ nodeQuery: 'label_filter_group < 0', scope: 'render' }); });
    await expect.poll(ids, { timeout: 10_000 }).toEqual([]);
    await page.evaluate(() => { window.__helios.clearGraphFilter(); });
    await expect.poll(async () => (await ids()).length, { timeout: 10_000 }).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.__labelTestGpuErrors)).toEqual([]);
    expect(errors).toEqual([]);
  });
}
