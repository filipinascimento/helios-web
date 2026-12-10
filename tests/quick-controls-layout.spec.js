import { expect, test } from '@playwright/test';

test('quick tool rows wrap inside the canvas and leave the empty corner available', async ({ page }) => {
  await page.goto('/tests/fixtures/demo.html?renderer=webgl&nodes=24&layout=none');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  await page.evaluate(() => {
    const h = window.__helios;
    h._quickControlsConfig.areaSelection = true;
    h._setupQuickControls();
    h.density({ enabled: true, property: 'Uniform' });
    h.legends({ showDensity: true, showNodeColor: false, placements: { density: 'top-right' } });
  });
  const controls = page.locator('.helios-quick-controls');
  const tools = controls.locator('.helios-quick-controls__tools button:visible');
  const rowWidths = () => page.evaluate(() => window.__helios._quickControls.legendExclusion.rowWidths);
  await expect(tools).toHaveCount(3);
  const [initialWidth] = await rowWidths();
  await page.evaluate(() => { window.__helios.editing(true); });
  await expect(tools).toHaveCount(6);
  await page.evaluate(() => { window.__helios.behavior.selection.setNodeSelected(0, true); });
  await expect(tools).toHaveCount(7);
  expect((await rowWidths())[0]).toBeCloseTo(initialWidth * 7 / 3);

  for (const width of [640, 320, 164]) {
    await page.locator('#app').evaluate((node, w) => { node.style.width = w + 'px'; }, width);
    await expect.poll(() => page.evaluate(() => window.__helios.layers.size.width)).toBe(width);
    const layout = await controls.evaluate(root => {
      const rect = element => element.getBoundingClientRect();
      const plot = rect(document.querySelector('.helios-layer-canvas3d'));
      const logo = rect(root.querySelector('[data-helios-quick-control="helios"]'));
      const column = Array.from(root.querySelectorAll(':scope > button'), rect);
      const row = Array.from(root.querySelectorAll('.helios-quick-controls__tools button:not([hidden])'), rect);
      const hit = document.elementFromPoint(row[0].left + 2, Math.max(...row.map(b => b.bottom)) + 8);
      return {
        aligned: column.every(button => button.left === logo.left),
        inside: row.every(button => button.left >= plot.left && button.right < logo.left),
        tops: new Set(row.map(button => button.top)).size,
        firstTop: row[0].top,
        logoTop: logo.top,
        blankAcceptsGraphInput: hit === document.querySelector('.helios-layer-canvas3d'),
      };
    });
    expect(layout.aligned).toBe(true);
    expect(layout.inside).toBe(true);
    expect(layout.firstTop).toBe(layout.logoTop);
    if (width === 164) expect(layout.tops).toBeGreaterThan(1);
    else expect(layout.tops).toBe(1);
    expect(layout.blankAcceptsGraphInput).toBe(true);
    expect((await rowWidths()).length).toBe(layout.tops);
    await expect.poll(() => page.evaluate(() => {
      const legend = document.querySelector('.helios-legend[data-legend-kind="density"]')?.getBoundingClientRect();
      if (!legend) return ['missing density legend'];
      const overlaps = [];
      for (const button of document.querySelectorAll('.helios-quick-controls__button:not([hidden])')) {
        const b = button.getBoundingClientRect();
        if (b.bottom > legend.top && b.right > legend.left && b.left < legend.right && b.top < legend.bottom) {
          overlaps.push([button.dataset.heliosQuickControl, b.x, b.y, b.width, legend.x, legend.y, legend.width, legend.height]);
        }
      }
      return overlaps;
    }), `Legend collision at canvas width ${width}`).toEqual([]);
  }

  const logo = controls.getByRole('button', { name: 'Helios links' });
  await logo.click();
  const menu = await controls.getByRole('menu').boundingBox();
  const anchor = await logo.boundingBox();
  expect(menu.x).toBeGreaterThanOrEqual(0);
  expect(menu.x + menu.width).toBeLessThan(anchor.x);
  expect(anchor.x - (menu.x + menu.width)).toBeLessThan(15);
  await logo.click();
  const expandedRows = await rowWidths();
  await page.evaluate(() => { window.__helios.editing(false); });
  await expect(tools).toHaveCount(3);
  expect((await rowWidths()).length).toBeLessThan(expandedRows.length);
});

test('edit tools align their plus and minus badges in the lower right', async ({ page }) => {
  await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&dataset=directed&inspector=edit');
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
  await page.evaluate(() => { window.__helios.editing(true); });
  const anchors = [];
  for (const name of ['add-node', 'add-edge']) {
    const tool = page.locator('[data-helios-quick-control="' + name + '"]');
    const geometry = () => tool.evaluate(button => {
      const svg = button.querySelector('svg');
      const circles = [...svg.querySelectorAll('circle')].map(circle => circle.getBBox());
      const badge = svg.lastElementChild.getBBox();
      return {
        x: badge.x + badge.width / 2, y: badge.y + badge.height / 2,
        right: Math.max(...circles.map(c => c.x + c.width)),
        bottom: Math.max(...circles.map(c => c.y + c.height)),
      };
    });
    const before = await geometry();
    expect(before.x).toBeGreaterThan(before.right);
    expect(before.y).toBeGreaterThan(before.bottom);
    anchors.push([before.x, before.y]);
    await tool.click();
    await page.keyboard.down('Shift');
    await expect(tool).toHaveAttribute('aria-label', /^Remove /);
    expect(await geometry()).toEqual(before);
    await page.keyboard.up('Shift');
  }
  expect(anchors[0]).toEqual(anchors[1]);
});
