// Open checks of docs/ui/spec/07_docks_and_arrangement.md.
import { expect, test } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';
import { boxes, frames, mountWorkspace, panelOf } from './ui-docks-helpers.js';

// A Helios instance of the engine fixture and the studio over it: `window.__shell`.
async function studio(page, { width = 1300, height = 800 } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
  await page.evaluate(async () => {
    const { lib, helios } = window.__ui;
    window.__shell = new lib.HeliosUI({ helios, preset: 'studio', layout: 'desktop', shortcuts: false });
    await window.__shell.ready;
  });
  await frames(page, 3);
}

test.describe('docks and the arrangement', () => {
  test.describe.configure({ timeout: 120000 });

  test('docks-ends-01: a panel dragged to the top edge docks above, and the two side docks keep their panels', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1500, height: 1000 });
    await mountWorkspace(page, { width: 1380, height: 900 });
    await page.evaluate(() => {
      window.__ws.open('workspace', { place: 'left', pin: true });
      window.__ws.open('inspect', { place: 'right', pin: true });
      window.__ws.open('data', { place: 'right' });
    });
    await frames(page);
    const origin = await page.evaluate(() => {
      const box = window.__box.getBoundingClientRect();
      return { x: box.left, y: box.top };
    });
    // Lift the panel by its header, carry it over the graph, and push it to the top edge.
    const head = await panelOf(page, 'data').locator('helios-panel-header').boundingBox();
    await page.mouse.move(head.x + 48, head.y + 14);
    await page.mouse.down();
    await page.mouse.move(head.x + 56, head.y + 22, { steps: 3 });
    await page.mouse.move(origin.x + 700, origin.y + 340, { steps: 5 });
    await frames(page, 2);
    await page.mouse.move(origin.x + 720, origin.y + 2, { steps: 5 });
    await frames(page, 2);
    await page.mouse.up();
    await frames(page, 4);
    const placed = await page.evaluate(() => ({
      top: window.__model.keys('top'),
      left: window.__model.keys('left'),
      right: window.__model.keys('right'),
      dock: window.__ws.panel('data').dock,
    }));
    expect(placed).toEqual({ top: ['data'], left: ['workspace'], right: ['inspect'], dock: 'top' });
    // The row above spans the canvas area, and the graph starts below it.
    const b = await boxes(page);
    expect(Math.abs(b.panels.data.left - b.area.left)).toBeLessThan(1);
    expect(Math.abs(b.panels.data.right - b.area.right)).toBeLessThan(1);
    expect(Math.abs(b.area.top - b.top.bottom)).toBeLessThan(1);
    expect(b.panels.workspace).not.toBeNull();
    expect(b.panels.inspect).not.toBeNull();
    watch.assertClean();
  });

  test('docks-insets-02: dragging a dock divider tells the engine its insets at most once per frame', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1400, height: 800 });
    await openGallery(page);
    await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      const host = document.createElement('div');
      Object.assign(host.style, { position: 'relative', flex: 'none', inlineSize: '1300px', blockSize: '560px', overflow: 'hidden' });
      stage.append(host);
      // A frame counter, and each call of overlayInsets with the frame it came in.
      window.__frame = 0;
      const tick = () => { window.__frame += 1; requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      window.__told = [];
      const helios = { overlayInsets: (insets) => { window.__told.push({ frame: window.__frame, right: insets.right }); } };
      lib.HeliosUI.deprecations = 'silent';
      const ui = new lib.HeliosUI({ preset: 'panels', helios, container: host });
      ui.createPanel({ id: 'right', dock: 'right', width: 300 });
      window.__shell = ui;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    });
    const handle = page.getByRole('separator', { name: 'Resize right dock', exact: true });
    const from = await handle.boundingBox();
    const x = from.x + from.width / 2;
    const y = from.y + 40;
    await page.evaluate(() => { window.__told.length = 0; });
    await page.mouse.move(x, y);
    await page.mouse.down();
    // Many moves, several between two frames.
    for (let step = 1; step <= 40; step += 1) await page.mouse.move(x - 2 * step, y);
    await frames(page, 2);
    await page.mouse.up();
    await frames(page, 3);
    const told = await page.evaluate(() => window.__told.slice());
    // The engine followed the drag.
    expect(told.length).toBeGreaterThan(1);
    expect(told.at(-1).right).toBeGreaterThan(told[0].right);
    const perFrame = new Map();
    for (const { frame } of told) perFrame.set(frame, (perFrame.get(frame) ?? 0) + 1);
    expect([...perFrame].filter(([, count]) => count > 1)).toEqual([]);
    watch.assertClean();
  });
});
