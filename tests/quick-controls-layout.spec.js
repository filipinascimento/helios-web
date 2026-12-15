import { expect, test } from '@playwright/test';

// The canvas toolbar the engine mounts for its `quickControls` option, over a real graph. The parts of the
// toolbar itself are tested in tests/ui-bars-canvas.spec.js.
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
  const tools = controls.locator('.helios-canvas-toolbar__row [data-bar-item]:visible');
  // What the legends keep clear of beside the column: the box of the row.
  const rowBox = () => page.evaluate(() => window.__helios._quickControls.legendExclusion.rows[0]);
  await expect(tools).toHaveCount(4);
  await expect.poll(async () => (await rowBox())?.width ?? 0).toBeGreaterThan(0);
  const initial = await rowBox();
  await page.evaluate(() => { window.__helios.editing(true); });
  await expect(tools).toHaveCount(6);
  await page.evaluate(() => { window.__helios.behavior.selection.setNodeSelected(0, true); });
  await expect(tools).toHaveCount(7);
  // Three more tools of 35 pixels: the legends keep clear of the longer row.
  await expect.poll(async () => (await rowBox()).width).toBe(initial.width + 3 * 35);

  let oneLine = 0;
  for (const width of [640, 320, 164]) {
    await page.locator('#app').evaluate((node, w) => { node.style.width = w + 'px'; }, width);
    await expect.poll(() => page.evaluate(() => window.__helios.layers.size.width)).toBe(width);
    const layout = await controls.evaluate(root => {
      const rect = element => element.getBoundingClientRect();
      const plot = rect(document.querySelector('.helios-layer-canvas3d'));
      const logo = rect(root.querySelector('[data-helios-quick-control="helios"]'));
      const joint = rect(root.querySelector('.helios-canvas-toolbar__joint'));
      const rowFrame = rect(root.querySelector('.helios-canvas-toolbar__row'));
      const column = Array.from(root.querySelectorAll('.helios-canvas-toolbar__column [data-bar-item]'), rect);
      const row = Array.from(root.querySelectorAll('.helios-canvas-toolbar__row [data-bar-item]'), rect).filter(box => box.width > 0);
      const hit = document.elementFromPoint(row[0].left + 2, Math.max(...row.map(b => b.bottom)) + 8);
      return {
        // The corner has no border at its left, where the row joins it: its middle is half a pixel from that of the column.
        aligned: column.every(button => button.left === column[0].left) && Math.abs((column[0].left + column[0].right) - (logo.left + logo.right)) <= 1,
        inside: row.every(button => button.left >= plot.left && button.right <= joint.left),
        tops: new Set(row.map(button => button.top)).size,
        rowTop: rowFrame.top,
        rowWidth: rowFrame.width,
        rowHeight: rowFrame.height,
        // From where the row may start to the corner.
        room: joint.left - rect(root).left,
        cornerTop: joint.top,
        blankAcceptsGraphInput: hit === document.querySelector('.helios-layer-canvas3d'),
      };
    });
    expect(layout.aligned).toBe(true);
    expect(layout.inside).toBe(true);
    expect(layout.rowTop).toBe(layout.cornerTop);
    // The row takes more lines only where one line does not fit between its start and the corner.
    if (width === 640) {
      expect(layout.tops).toBe(1);
      oneLine = layout.rowWidth;
    } else {
      expect(layout.tops > 1).toBe(layout.room < oneLine);
    }
    if (width === 164) expect(layout.tops).toBeGreaterThan(1);
    expect(layout.blankAcceptsGraphInput).toBe(true);
    // The legends keep clear of every line of the row.
    await expect.poll(async () => { const box = await rowBox(); return box.bottom - box.top; }).toBe(layout.rowHeight);
    await expect.poll(() => page.evaluate(() => {
      const legend = document.querySelector('.helios-legend[data-legend-kind="density"]')?.getBoundingClientRect();
      if (!legend) return ['missing density legend'];
      const overlaps = [];
      for (const button of document.querySelectorAll('.helios-quick-controls [data-bar-item]')) {
        const b = button.getBoundingClientRect();
        if (!b.width || !b.height) continue;
        if (b.bottom > legend.top && b.right > legend.left && b.left < legend.right && b.top < legend.bottom) {
          overlaps.push([button.dataset.heliosQuickControl, b.x, b.y, b.width, legend.x, legend.y, legend.width, legend.height]);
        }
      }
      return overlaps;
    }), `Legend collision at canvas width ${width}`).toEqual([]);
  }

  // The links open under the corner, inside the page.
  const logo = controls.getByRole('button', { name: 'Helios Web links' });
  await logo.click();
  const menu = await page.getByRole('navigation', { name: 'Helios Web links' }).boundingBox();
  const anchor = await logo.boundingBox();
  expect(menu.x).toBeGreaterThanOrEqual(0);
  expect(menu.y).toBeGreaterThanOrEqual(anchor.y + anchor.height);
  expect(menu.y - (anchor.y + anchor.height)).toBeLessThan(15);
  await logo.click();
  await expect(page.getByRole('navigation', { name: 'Helios Web links' })).toHaveCount(0);
  const expanded = await rowBox();
  await page.evaluate(() => { window.__helios.editing(false); });
  await expect(tools).toHaveCount(4);
  // Fewer tools need fewer lines.
  await expect.poll(async () => { const box = await rowBox(); return box.bottom - box.top; }).toBeLessThan(expanded.bottom - expanded.top);
});
