// The `tools` option of the interface: which tool groups the canvas toolbar shows.
// docs/ui/spec/13_shell_and_documents.md, section 1; docs/ui/spec/08_bars_and_tools.md, sections 3 and 5.
import { expect, test } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

// A Helios instance with editing on, and an interface over it with the options given. The interface is `window.__ui.ui`.
async function open(page, options = {}) {
  await page.setViewportSize({ width: 1400, height: 640 });
  if (!(await page.evaluate(() => window.__ui?.ready === true).catch(() => false))) {
    await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
    await page.waitForFunction(() => window.__ui?.ready === true);
  }
  await page.evaluate(async (options) => {
    window.__ui.ui?.destroy?.();
    await window.__ui.create({ editing: true, quickControls: { areaSelection: true } }, { width: 1300, height: 520 });
    const { lib, helios } = window.__ui;
    window.__ui.ui = new lib.HeliosUI({ preset: 'viewer', helios, shortcuts: false, layout: 'desktop', ...options });
    await window.__ui.ui.ready;
    await window.__ui.ui.canvasToolbar?.updateComplete;
  }, options);
  await frames(page);
}

// The groups of the tools that are drawn, and whether the corner button is there.
const shown = (page) => page.evaluate(() => {
  const bar = window.__ui.ui.canvasToolbar;
  const groups = new Set();
  for (const item of bar.querySelectorAll('[data-bar-item]')) {
    if (!item.getClientRects().length) continue;
    const id = item.dataset.itemId ?? '';
    if (id.includes('.')) groups.add(id.split('.')[0]);
  }
  const corner = bar.cornerElement;
  return { groups: [...groups].sort(), corner: Boolean(corner && corner.getClientRects().length) };
});

// Whether the row and the column of the toolbar have a box.
const parts = (page) => page.evaluate(() => {
  const bar = window.__ui.ui.canvasToolbar;
  return [bar.rowElement.getClientRects().length > 0, bar.columnElement.getClientRects().length > 0];
});

test.describe('the tools option of the interface', () => {
  test('every group is shown by default; false leaves a group out, and links: false the corner button', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    expect(await shown(page)).toEqual({ groups: ['edit', 'select', 'view'], corner: true });

    await open(page, { tools: { edit: false } });
    expect(await shown(page)).toEqual({ groups: ['select', 'view'], corner: true });

    expect(await parts(page)).toEqual([true, true]);

    // A part without a group has no box: no stub is left beside the corner.
    await open(page, { tools: { view: false, links: false } });
    expect(await shown(page)).toEqual({ groups: ['edit', 'select'], corner: false });
    expect(await parts(page)).toEqual([true, false]);

    await open(page, { tools: { edit: false, select: false } });
    expect(await shown(page)).toEqual({ groups: ['view'], corner: true });
    expect(await parts(page)).toEqual([false, true]);

    // `true` and a group that is not named change nothing.
    await open(page, { tools: { edit: true } });
    expect(await shown(page)).toEqual({ groups: ['edit', 'select', 'view'], corner: true });

    // What the `toolbar` option says in the toolbar's own terms comes first.
    await open(page, { tools: { edit: false, links: false }, toolbar: { rowTools: ['edit'] } });
    expect(await shown(page)).toEqual({ groups: ['edit', 'view'], corner: false });

    // The option is applied: it is not named as one that waits for a later version.
    expect(watch.warnings.filter((text) => text.includes('tools'))).toEqual([]);
    watch.assertClean();
  });
});
