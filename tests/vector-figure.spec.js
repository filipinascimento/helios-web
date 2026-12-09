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

for (const backend of ['webgl', 'webgpu']) {
  test(`editable 3D SVG matches the renderer on both sides of a node crossing ${backend} ${backend === 'webgpu' ? '@webgpu' : ''}`, async ({
    page,
  }) => {
    await page.goto(`/?dataset=edge-styles&renderer=${backend}&mode=3d&layout=none&session=0`);
    await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
    const samples = await page.evaluate(async () => {
      const h = window.__helios;
      h.nodeMapper.channel('shape').constant('square').done();
      h.nodeMapper.channel('color').constant('#00ff00').done();
      h.edgeMapper
        .channel('color')
        .from('weight')
        .transform((w) => (w > 0.7 ? '#0000ff' : '#ff0000'))
        .done();
      h.edgeMapper.channel('decoration').constant('solid').done();
      h.nodeSizeBase(42).nodeSizeScale(0).nodeOpacityBase(1).nodeOpacityScale(0);
      h.edgeWidthBase(8).edgeWidthScale(0).edgeOpacityBase(1).edgeOpacityScale(0);
      h.edgeWidthClampToNodeDiameter(false).edgeDepthWrite(true).nodeBlendWithEdges(false);
      h.edgeTransparencyMode('alpha').ambientOcclusionEnabled(false).shadedEnabled(false);
      // The red edge slopes through the center of the green billboard at z=0.
      h.network.withBufferAccess(() => {
        const positions = h.network.getNodeAttributeBuffer('_helios_visuals_position');
        positions.view.set([
          -100, 0, -65, 100, 0, 65, 0, 0, 0, 0, 100, 0, -90, -65, -70, 90, -65, 70, 50, -110, 0, 50, -15, 0,
        ]);
        positions.bumpVersion();
      });
      const camera = h.renderer.camera;
      camera.near = 5;
      camera.far = 650;
      const results = [];
      for (const [projection, rotation] of [
        ['orthographic', [0, 0, 0, 1]],
        ['perspective', [0, 1, 0, 0]],
      ]) {
        camera.setProjectionMode(projection);
        h.setCameraPose({ target: [0, 0, 0], pan3D: [0, 0, 0], distance: 380, rotation });
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const { viewProjection: m, viewport } = camera.getUniforms();
        const project = (x, y, z) => {
          const w = m[3] * x + m[7] * y + m[11] * z + m[15];
          return [
            ((1 + (m[0] * x + m[4] * y + m[8] * z + m[12]) / w) * viewport.width) / 2,
            ((1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) * viewport.height) / 2,
          ];
        };
        const probes = [-9, 9].map((x) => project(x, 0, x * 0.65));
        // Sample the projected intersection of the sloping red edge and a flat blue edge.
        const [ax, ay] = project(-90, -65, -70),
          [bx, by] = project(90, -65, 70);
        const [crossX] = project(50, -110, 0);
        probes.push([crossX, ay + ((by - ay) * (crossX - ax)) / (bx - ax)]);
        for (const format of ['png', 'svg']) {
          const blob = await h.exportFigureBlob({ format, svgMode: 'vector', preset: 'window', includeLegends: false });
          const url = URL.createObjectURL(blob);
          try {
            const image = new Image();
            image.src = url;
            await image.decode();
            const canvas = document.createElement('canvas');
            canvas.width = image.width;
            canvas.height = image.height;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(image, 0, 0);
            results.push(
              probes.map(([x, y]) => {
                const [r, g, b] = ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
                return r > g + 80 && r > b + 80
                  ? 'red'
                  : g > r + 80 && g > b + 80
                    ? 'node'
                    : b > r + 80 && b > g + 80
                      ? 'blue'
                      : 'other';
              }),
            );
          } finally {
            URL.revokeObjectURL(url);
          }
        }
      }
      return results;
    });
    expect(samples).toEqual([
      ['node', 'red', 'red'],
      ['node', 'red', 'red'],
      ['red', 'node', 'blue'],
      ['red', 'node', 'blue'],
    ]);
  });
}
