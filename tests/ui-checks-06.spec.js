// Open checks of docs/ui/spec/06_windows_and_overlays.md.
import { expect, test } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

test.describe('windows and overlays', () => {
  test.describe.configure({ timeout: 90000 });

  test('windows-sheet-08: a dragged height of the phone sheet gives a data table inside it the added room', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 390, height: 664 });
    await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
    await page.waitForFunction(() => window.__ui?.ready === true);
    await page.evaluate(() => window.__ui.create({}, { width: 390, height: 664 }));
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      window.__shell = new lib.HeliosUI({ helios, preset: 'studio', layout: 'phone', shortcuts: false });
      await window.__shell.ready;
      window.__shell.open('data', { tab: 'nodes' });
      await window.__shell.panel('data').updateComplete;
    });
    await frames(page, 4);
    const sheet = page.locator('.helios-sheet');
    const grip = sheet.locator('.helios-sheet__grip');
    await expect(sheet).toHaveCount(1);
    const read = () => page.evaluate(() => {
      const sheet = document.querySelector('.helios-sheet');
      const table = [...sheet.querySelectorAll('.helios-data-table__viewport')].find((viewport) => viewport.checkVisibility());
      const box = sheet.getBoundingClientRect();
      return { size: sheet.size, top: box.top, height: box.height, center: box.left + box.width / 2, table: table ? table.getBoundingClientRect().height : 0 };
    });
    await expect.poll(async () => (await read()).table).toBeGreaterThan(0);
    const before = await read();
    expect(before.size).toBe('half');

    // Drag the grip 120 pixels up.
    const handle = await grip.boundingBox();
    const x = handle.x + handle.width / 2;
    const y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let step = 1; step <= 10; step += 1) await page.mouse.move(x, y - 12 * step);
    await page.mouse.up();
    await frames(page, 4);
    const after = await read();
    expect(after.size).toBe('custom');
    // The sheet followed the drag (WebKit, driven with a mouse, starts the drag a few pixels late).
    expect(after.height - before.height).toBeGreaterThan(100);
    expect(after.height - before.height).toBeLessThanOrEqual(122);
    // The table takes the room the sheet gained.
    expect(after.table).toBeGreaterThan(before.table + 60);
    watch.assertClean();
  });
});
