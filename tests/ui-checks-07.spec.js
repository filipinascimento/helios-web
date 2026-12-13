// Open checks of docs/ui/spec/07_docks_and_arrangement.md.
import { expect, test } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';
import { boxes, frames, mountWorkspace, panelOf } from './ui-docks-helpers.js';

const SIDES = Object.freeze(['left', 'right', 'top', 'bottom']);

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

// Shows the Layout panel alone, pinned, in one dock, and waits until the engine was told the room it takes.
async function dockLayout(page, side) {
  await page.evaluate(async (side) => {
    const ui = window.__shell;
    // Closed first, so that the graph has all of its room before the panel takes its part.
    for (const id of ui.arrangement.openKeys()) ui.close(id);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    ui.open('layout', { pin: true });
    ui.arrangement.move('layout', side);
    await ui.panel('layout').updateComplete;
  }, side);
  await frames(page, 6);
  expect(await page.evaluate(() => [window.__shell.arrangement.openKeys(), window.__shell.arrangement.dockOf('layout'), window.__shell.panel('layout').dock])).toEqual([['layout'], side, side]);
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

  // Whether a legend of the engine lies under the Layout panel.
  const legendUnderPanel = (page) => page.evaluate(() => {
    const legends = [...document.querySelectorAll('.helios-legend')].map((legend) => legend.getBoundingClientRect()).filter((box) => box.width && box.height);
    const panel = window.__shell.panel('layout').getBoundingClientRect();
    const crosses = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    return { legends: legends.length, under: legends.filter((box) => crosses(box, panel)).map((box) => [Math.round(box.left), Math.round(box.top), Math.round(box.width), Math.round(box.height)]) };
  });

  const showLegends = (page) => page.evaluate(() => {
    const { helios } = window.__ui;
    helios.density({ enabled: true, property: 'Uniform' });
    helios.legends({ enabled: true, showDensity: true });
  });

  test('docks-insets-03: a legend drawn by the engine does not lie under a panel opened in each of the four docks', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await studio(page);
    await showLegends(page);
    const seen = new Set();
    for (const side of SIDES) {
      await dockLayout(page, side);
      await expect.poll(async () => (await legendUnderPanel(page)).legends, side).toBeGreaterThan(0);
      await expect.poll(async () => (await legendUnderPanel(page)).under, side).toEqual([]);
      // The legends moved for the panel: they are not where they were for the dock before.
      seen.add(JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.helios-legend')].map((legend) => Math.round(legend.getBoundingClientRect().left)))));
    }
    expect(seen.size).toBeGreaterThan(1);
    watch.assertClean();
  });

  test('docks-insets-03: a legend does not lie under a panel moved from the row above to the row below', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await studio(page);
    await showLegends(page);
    await dockLayout(page, 'top');
    await expect.poll(async () => (await legendUnderPanel(page)).under).toEqual([]);
    await page.evaluate(() => { window.__shell.arrangement.move('layout', 'bottom'); });
    await frames(page, 6);
    expect(await page.evaluate(() => window.__shell.panel('layout').dock)).toBe('bottom');
    await expect.poll(async () => (await legendUnderPanel(page)).legends).toBeGreaterThan(0);
    await expect.poll(async () => (await legendUnderPanel(page)).under).toEqual([]);
    expect(await page.evaluate(() => [window.__shell.insets.top, window.__shell.insets.bottom > 100])).toEqual([8, true]);
    watch.assertClean();
  });

  test('docks-insets-04: a change of the canvas background reaches the pixel under each glass panel, in each dock, and not under a solid one', async ({ page, browserName }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await studio(page);
    // One pixel of the page, as shown.
    const pixel = async (x, y) => {
      const png = await page.screenshot({ clip: { x: Math.round(x), y: Math.round(y), width: 1, height: 1 } });
      return page.evaluate(async (encoded) => {
        const image = new Image();
        image.src = `data:image/png;base64,${encoded}`;
        await image.decode();
        const context = document.createElement('canvas').getContext('2d');
        context.drawImage(image, 0, 0);
        return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
      }, png.toString('base64'));
    };
    // The pixel under the panel, near its top start corner, with a red and then a blue canvas.
    const through = async (side) => {
      const box = await page.evaluate(() => {
        const rect = window.__shell.panel('layout').getBoundingClientRect();
        return { x: rect.left, y: rect.top, height: rect.height };
      });
      const x = box.x + 5;
      const y = box.y + Math.min(22, box.height / 2);
      const colors = [];
      for (const value of ['#ff0000', '#0000ff']) {
        await page.evaluate((value) => { window.__ui.helios.background(value); }, value);
        await frames(page, 6);
        colors.push(await pixel(x, y));
      }
      return { side, red: colors[0], blue: colors[1] };
    };
    const reaches = ({ red, blue }) => red[0] > blue[0] + 3 && blue[2] > red[2] + 3;
    await page.evaluate(() => { window.__shell.settings.set('ui.surface', 'glass'); });
    for (const side of SIDES) {
      await dockLayout(page, side);
      const seen = await through(side);
      expect(reaches(seen), `glass, ${side}: ${JSON.stringify(seen)} (${browserName})`).toBe(true);
    }
    await page.evaluate(() => { window.__shell.settings.set('ui.surface', 'solid'); });
    for (const side of SIDES) {
      await dockLayout(page, side);
      const seen = await through(side);
      expect(seen.red, `solid, ${side}`).toEqual(seen.blue);
    }
    watch.assertClean();
  });
});
