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
  await page.goto('/?renderer=webgl&layout=none&mode=2d&dataset=parallel-edges&session=0');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  const panel = page.locator('helios-panel[heading="Data"]').first();
  await panel.getByRole('button', { name: 'Figure', exact: true }).click();
  const format = panel.locator('.helios-ui-row', { hasText: 'Format' }).locator('select').last();
  const warning = panel.getByRole('img', { name: /SVG export warning/ });
  await format.selectOption('svg');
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
  await panel.getByLabel('SVG content', { exact: true }).selectOption('hybrid');
  await expect(warning).toBeHidden();
  await panel.getByLabel('SVG content', { exact: true }).selectOption('vector');
  await expect(warning).toBeVisible();
  await format.selectOption('png');
  await expect(warning).toBeHidden();
});
