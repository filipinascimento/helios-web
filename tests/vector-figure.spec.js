import { expect, test } from '@playwright/test';

for (const backend of ['webgl', 'webgpu']) {
  test(`exports editable mapped geometry on ${backend} ${backend === 'webgpu' ? '@webgpu' : ''}`, async ({ page }) => {
    await page.goto(`/?dataset=parallel-edges&renderer=${backend}&mode=2d&session=0&routing=curved&loops=1`);
    await page.waitForFunction(() => window.__helios?.renderer?.graphLayer?.activeLoopMode);
    const results = await page.evaluate(async () => {
      const h = window.__helios;
      const before = h._captureFigureBitmap;
      h._captureFigureBitmap = () => {
        throw new Error('vector export requested a bitmap');
      };
      try {
        const blob = await h.exportFigureBlob({ format: 'svg', includeLabels: true, includeLegends: true });
        const text = await blob.text();
        const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
        return {
          errors: doc.querySelector('parsererror')?.textContent,
          images: doc.querySelectorAll('image').length,
          shapes: doc.querySelectorAll('[data-node-id] polygon').length,
          nodeCount: h.network.nodeCount,
          nodes: doc.querySelectorAll('[data-node-id]').length,
          ids: [...doc.querySelectorAll('[data-edge-id]')].map((edge) => edge.id),
          edgeCount: h.network.edgeCount,
          curves: [...doc.querySelectorAll('[data-edge-id] path')].map((path) => path.getAttribute('d')),
          heads: doc.querySelectorAll('[data-arrowhead]').length,
          dashed: doc.querySelectorAll('[stroke-dasharray]').length,
          finite: !text.includes('NaN') && !text.includes('Infinity'),
        };
      } finally {
        h._captureFigureBitmap = before;
      }
    });
    expect(results.errors).toBeUndefined();
    expect(results.images).toBe(0);
    expect(results.nodes).toBe(results.nodeCount);
    expect(results.shapes).toBeGreaterThan(0);
    expect(new Set(results.ids).size).toBe(results.edgeCount);
    expect(results.curves.some((path) => path.includes(' C'))).toBeTruthy();
    expect(results.curves.some((path) => path.includes(' A'))).toBeTruthy();
    expect(results.heads).toBeGreaterThan(0);
    expect(results.dashed).toBeGreaterThan(0);
    expect(results.finite).toBeTruthy();
  });
}

test('Figure panel reports active effects for full SVG and clears the warning for hybrid and PNG', async ({ page }) => {
  await page.goto('/?renderer=webgl&layout=none&mode=2d&dataset=parallel-edges&session=0&interface=studio&documents=0');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  await page.locator('helios-navigation-rail').getByRole('button', { name: 'Export' }).click();
  const panel = page.locator('helios-panel[panel-id="export"]');
  await panel.getByRole('tab', { name: 'Figure', exact: true }).click();
  const warning = panel.getByRole('img', { name: /preserve these effects/ });
  await panel.getByRole('radio', { name: 'SVG', exact: true }).click();
  await page.evaluate(() => {
    window.__helios.edgeTransparencyMode('alpha');
    window.__helios.shadedEnabled(false);
    window.__helios.densityEnabled(false);
  });
  await expect(warning).toBeHidden();
  await page.evaluate(() => {
    window.__helios.densityEnabled(true);
  });
  await expect(warning).toBeVisible();
  await expect(panel).not.toContainText('density field');
  const tooltip = page.getByRole('tooltip').filter({ hasText: /density field/ });
  await expect(tooltip).toBeHidden();
  await warning.hover();
  await expect(tooltip).toBeVisible();
  await page.evaluate(() => {
    window.__helios.shadedEnabled(true);
  });
  await expect(warning).toHaveAccessibleName(/node lighting/);
  await warning.focus();
  await expect(tooltip).toContainText('node lighting');
  await warning.press('Escape');
  await expect(tooltip).toBeHidden();
  await panel.getByRole('combobox', { name: 'SVG content', exact: true }).selectOption({ label: 'Hybrid' });
  await expect(warning).toBeHidden();
  await panel.getByRole('combobox', { name: 'SVG content', exact: true }).selectOption({ label: 'Vector' });
  await expect(warning).toBeVisible();
  await panel.getByRole('radio', { name: 'PNG', exact: true }).click();
  await expect(warning).toBeHidden();
});

for (const backend of ['webgl', 'webgpu']) {
  test(`editable 3D SVG depth-sorts whole objects on ${backend} ${backend === 'webgpu' ? '@webgpu' : ''}`, async ({ page }) => {
    await page.goto(`/?dataset=edge-styles&renderer=${backend}&mode=3d&layout=none&session=0`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const views = await page.evaluate(async () => {
      const h = window.__helios;
      h.network.withBufferAccess(() => {
        const positions = h.network.getNodeAttributeBuffer('_helios_visuals_position');
        positions.view.set([
          -100, 0, -65, 100, 0, 65, 0, 50, 40, 0, -50, -40,
          -90, -65, -70, 90, -65, 70, 50, -110, 0, 50, -15, 0,
        ]);
        positions.bumpVersion();
      });
      const results = [];
      for (const [projection, rotation] of [
        ['orthographic', [0, 0, 0, 1]],
        ['perspective', [0, 1, 0, 0]],
      ]) {
        h.renderer.camera.setProjectionMode(projection);
        h.setCameraPose({ target: [0, 0, 0], pan3D: [0, 0, 0], distance: 380, rotation });
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const blob = await h.exportFigureBlob({ format: 'svg', svgMode: 'vector', includeLabels: false, includeLegends: false });
        const doc = new DOMParser().parseFromString(await blob.text(), 'image/svg+xml');
        const graph = doc.getElementById('node-0').parentElement;
        results.push({
          ids: Array.from(graph.children, element => element.id),
          references: graph.querySelectorAll('use').length,
          depthClips: doc.querySelectorAll('clipPath[id^="edge-depth-"]').length,
          heads: graph.querySelectorAll('[data-edge-id] [data-arrowhead]').length,
          dashes: graph.querySelectorAll('[data-edge-id] [stroke-dasharray]').length,
        });
      }
      return results;
    });
    const expected = ['node-0', 'node-3', 'edge-0', 'node-2', 'node-1'];
    for (const [i, view] of views.entries()) {
      expect(view.ids).toHaveLength(12);
      expect(new Set(view.ids).size).toBe(12);
      expect(view.ids.filter(id => expected.includes(id))).toEqual(i === 0 ? expected : [...expected].reverse());
      expect(view.references).toBe(0);
      expect(view.depthClips).toBe(0);
      expect(view.heads).toBeGreaterThan(0);
      expect(view.dashes).toBeGreaterThan(0);
    }
  });
}
