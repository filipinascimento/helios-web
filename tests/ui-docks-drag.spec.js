// Dragging a panel between the docks: docs/ui/spec/07_docks_and_arrangement.md, section 7.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';
import { boxes, frames, mountWorkspace, panelOf, resizeBox } from './ui-docks-helpers.js';

const near = (actual, expected, tolerance = 1) => expect(Math.abs(actual - expected), `${actual} is near ${expected}`).toBeLessThanOrEqual(tolerance);

// Where the box of the workspace starts in the page: the tests name points inside the box.
const originOf = (page) => page.evaluate(() => {
  const box = window.__box.getBoundingClientRect();
  return { x: box.left, y: box.top };
});

// What the guide shows, or null while no panel is dragged.
const guideOf = (page) => page.evaluate(() => {
  const guide = window.__box.querySelector('helios-dock-guide');
  if (!guide) return null;
  const { preview, hint } = guide.parts;
  return {
    hint: hint.textContent,
    preview: !preview.hidden,
    receiving: ['left', 'right', 'top', 'bottom'].filter((side) => window.__ws.frame.docks[side].hasAttribute('data-receiving')),
  };
});
const FLOATING = { hint: 'Float panel', preview: false, receiving: [] };
const docking = (side, hint) => ({ hint, preview: true, receiving: [side] });

// The box of the window a panel floats in, inside the box of the workspace.
const windowOf = (page, id) => page.evaluate((id) => {
  const origin = window.__box.getBoundingClientRect();
  const frame = window.__ws.panel(id)?.closest('helios-window');
  if (!frame) return null;
  const box = frame.getBoundingClientRect();
  return { left: box.left - origin.left, top: box.top - origin.top, right: box.right - origin.left, bottom: box.bottom - origin.top, width: box.width, height: box.height };
}, id);

// Presses the header of a panel `along` pixels from its left edge and `down` from its top, and carries the
// panel to a point over the graph. Gives where the pointer is inside the window.
async function lift(page, id, { along = 48, down = 14, to = { x: 700, y: 300 } } = {}) {
  const origin = await originOf(page);
  const head = await panelOf(page, id).locator('helios-panel-header').boundingBox();
  await page.mouse.move(head.x + along, head.y + down);
  await page.mouse.down();
  await page.mouse.move(head.x + along + 8, head.y + down + 8, { steps: 3 });
  await move(page, origin, to.x, to.y, 4);
  expect(await guideOf(page)).toEqual(FLOATING);
  const frame = await windowOf(page, id);
  return { origin, x: to.x - frame.left, y: to.y - frame.top, width: frame.width, header: head.height };
}

// Moves the pointer to a point of the box, and waits for the frame in which the drag takes the step.
async function move(page, origin, x, y, steps = 2) {
  await page.mouse.move(origin.x + x, origin.y + y, { steps });
  await frames(page, 2);
}

test.describe('dragging panels between the docks', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 1600, height: 1300 });
  });
  test.afterEach(() => watch.assertClean());

  test('docks-drag-01, -02, -09, -10: a panel is lifted by its title, shown where it would dock, and dropped with one change', async ({ page }) => {
    await mountWorkspace(page);
    await page.evaluate(() => window.__ws.open('data', { place: 'bottom', pin: true }));
    await frames(page);
    // After the panel drew: what it says about its first tab is not a change of the drag.
    await page.evaluate(() => {
      window.__changes = [];
      window.__renders = {};
      window.__model.subscribe((change) => window.__changes.push(change.operation));
    });
    const origin = await originOf(page);
    const before = await boxes(page);
    const inBody = await page.evaluate(() => document.body.childElementCount);

    // A press that moved less than six pixels is not a drag, and selects nothing.
    const title = await panelOf(page, 'data').getByRole('heading').boundingBox();
    await page.mouse.move(title.x + 10, title.y + 8);
    await page.mouse.down();
    await page.mouse.move(title.x + 14, title.y + 8, { steps: 4 });
    await frames(page, 2);
    expect(await guideOf(page)).toBeNull();
    expect(await page.evaluate(() => getSelection().toString())).toBe('');

    // Lifted: the panel is in a window that follows the pointer. The model has not changed.
    await move(page, origin, 620, 320, 5);
    expect(await guideOf(page)).toEqual(FLOATING);
    expect(await page.evaluate(() => [window.__ws.panel('data').dock, window.__model.dockOf('data'), window.__changes.length])).toEqual(['float', 'bottom', 0]);
    expect(await page.evaluate(() => getSelection().toString())).toBe('');
    const lifted = await windowOf(page, 'data');
    expect(lifted.width).toBe(390);
    // The guide is in the workspace, hidden from assistive technology, and takes no presses.
    expect(await page.evaluate(() => {
      const guide = window.__box.querySelector('helios-dock-guide');
      return [document.body.childElementCount, window.__ws.contains(guide), guide.getAttribute('aria-hidden'), getComputedStyle(guide).pointerEvents,
        [...guide.parts.markers.values()].map((marker) => marker.textContent)];
    })).toEqual([inBody, true, 'true', 'none', ['Dock above', 'Dock below', 'Dock left', 'Dock right']]);

    // At the bottom edge the preview spans the canvas area.
    await move(page, origin, 620, 813, 5);
    expect(await guideOf(page)).toEqual(docking('bottom', 'Dock below'));
    const preview = await page.evaluate(() => {
      const origin = window.__box.getBoundingClientRect();
      const guide = window.__box.querySelector('helios-dock-guide');
      const box = guide.parts.preview.getBoundingClientRect();
      const hidden = [...guide.parts.markers].filter(([, marker]) => getComputedStyle(marker).visibility === 'hidden').map(([side]) => side);
      return { left: box.left - origin.left, width: box.width, bottom: box.bottom - origin.top, shape: guide.parts.preview.dataset.shape, hidden };
    });
    expect(preview).toEqual({ left: before.area.left, width: before.area.width, bottom: 815, shape: 'panel', hidden: ['bottom'] });

    // Dropped: the panel is in the row again, at the height the row had. Nothing changed in the model.
    await page.mouse.up();
    await frames(page, 3);
    expect(await guideOf(page)).toBeNull();
    expect(await page.evaluate(() => getSelection().toString())).toBe('');
    const after = await boxes(page);
    expect(after.bottom).toEqual(before.bottom);
    expect(after.panels.data).toEqual(before.panels.data);
    expect(await page.evaluate(() => [window.__model.dockOf('data'), window.__changes, window.__box.querySelectorAll('helios-window').length,
      window.__ws.frame.docks.bottom.hasAttribute('data-receiving'), document.body.childElementCount])).toEqual(['bottom', [], 0, false, inBody]);
    // The panel is one element that was moved: it drew nothing again.
    expect(await page.evaluate(() => window.__renders)).toEqual({});

    // Dropped over the graph the panel floats where it was dropped: one change, and it is pinned.
    await page.evaluate(() => window.__model.setPinned('data', false));
    await page.evaluate(() => { window.__changes.length = 0; });
    const grip = await lift(page, 'data', { to: { x: 620, y: 320 } });
    await page.mouse.up();
    await frames(page, 3);
    const dropped = await windowOf(page, 'data');
    expect(await page.evaluate(() => [window.__model.dockOf('data'), window.__changes, window.__model.panel('data').pinned, window.__ws.panel('data').movable]))
      .toEqual(['float', ['move'], true, true]);
    near(dropped.left, 620 - grip.x);
    near(dropped.top, 320 - grip.y);
    expect(await page.evaluate(() => { const { x, y } = window.__model.panel('data'); return [x, y]; })).toEqual([Math.round(dropped.left), Math.round(dropped.top)]);
    expect((await boxes(page)).bottom).toBeNull();
  });

  test('docks-drag-03, -04: a panel docks at the right once it is pushed past where it stops, wherever its header was held', async ({ page }) => {
    await mountWorkspace(page, { width: 1440, height: 900 });
    await page.evaluate(() => window.__ws.open('mapping', { pin: true }));
    await frames(page);

    // Held near its left end, the panel meets the frame with the pointer far inside.
    let grip = await lift(page, 'mapping');
    const { origin } = grip;
    const meets = 1440 - (grip.width - grip.x);
    expect(meets + 16).toBeLessThan(1440 - 250);
    await move(page, origin, meets + 6, 300, 4);
    expect(await guideOf(page)).toEqual(FLOATING);
    expect((await windowOf(page, 'mapping')).right).toBe(1440);
    await move(page, origin, meets + 16, 300);
    expect(await guideOf(page)).toEqual(docking('right', 'Dock right'));
    // Easing off releases the dock, so a panel can still float flush with the frame.
    await move(page, origin, meets + 6, 300);
    expect(await guideOf(page)).toEqual(FLOATING);
    await page.mouse.up();
    await frames(page, 3);
    expect(await page.evaluate(() => window.__model.dockOf('mapping'))).toBe('float');
    expect((await windowOf(page, 'mapping')).right).toBe(1440);

    // A narrower workspace caps the width of a docked panel. Lifted, the panel is wider again, so its
    // right edge starts outside the frame. That is not a push until it is pushed further.
    await resizeBox(page, 1100, 900);
    expect((await windowOf(page, 'mapping')).right).toBe(1100);
    grip = await lift(page, 'mapping');
    await move(page, origin, 1100 - (grip.width - grip.x) + 16, 300, 4);
    expect(await guideOf(page)).toEqual(docking('right', 'Dock right'));
    await page.mouse.up();
    await frames(page, 3);
    expect(await page.evaluate(() => window.__model.dockOf('mapping'))).toBe('right');
    const head = await panelOf(page, 'mapping').locator('helios-panel-header').boundingBox();
    expect(head.width).toBeLessThan(grip.width - 24);
    await page.mouse.move(head.x + 48, head.y + 14);
    await page.mouse.down();
    await page.mouse.move(head.x + 48, head.y + 60, { steps: 4 });
    await frames(page, 2);
    expect(await guideOf(page)).toEqual(FLOATING);
    expect((await windowOf(page, 'mapping')).width).toBe(390);
    await page.mouse.move(head.x + 64, head.y + 60, { steps: 2 });
    await frames(page, 2);
    expect(await guideOf(page)).toEqual(docking('right', 'Dock right'));
    await page.mouse.up();
    await frames(page, 3);
    expect(await page.evaluate(() => window.__model.dockOf('mapping'))).toBe('right');
    await resizeBox(page, 1440, 900);
    expect((await boxes(page)).panels.mapping.right).toBe(1440);
  });

  test('docks-drag-05, -06, -07: the left edge, the firmer push above and below, and Escape', async ({ page }) => {
    await mountWorkspace(page, { width: 1440, height: 900 });
    await page.evaluate(() => {
      window.__ws.open('layout', { pin: true });
      window.__ws.open('mapping', { pin: true });
      window.__ws.open('export', { pin: true });
    });
    await frames(page);

    // Left: the frame is the edge of the graph.
    let grip = await lift(page, 'mapping', { along: 200 });
    const { origin } = grip;
    const area = (await boxes(page)).area;
    const meets = area.left + grip.x;
    expect(meets - 16).toBeGreaterThan(area.left + 150);
    await move(page, origin, meets - 6, 300, 4);
    expect(await guideOf(page)).toEqual(FLOATING);
    await move(page, origin, meets - 16, 300);
    expect(await guideOf(page)).toEqual(docking('left', 'Dock left'));
    await page.mouse.up();
    await frames(page, 3);
    expect(await page.evaluate(() => window.__model.dockOf('mapping'))).toBe('left');
    expect((await boxes(page)).panels.mapping.left).toBe(area.left);

    // Above takes a firmer push. A panel resting against the top edge still floats; it docks above
    // once the pointer reaches the edge of the workspace.
    grip = await lift(page, 'mapping', { to: { x: 400, y: 300 } });
    await move(page, origin, 400, grip.y - 8, 4);
    expect(await guideOf(page)).toEqual(FLOATING);
    expect((await windowOf(page, 'mapping')).top).toBe(0);
    await move(page, origin, 400, 2);
    expect(await guideOf(page)).toEqual(docking('top', 'Dock above'));
    await page.keyboard.press('Escape');
    await frames(page, 2);
    await page.mouse.up();
    expect(await guideOf(page)).toBeNull();
    expect(await page.evaluate(() => window.__model.dockOf('mapping'))).toBe('left');

    // Below: a panel is often taller than the space under it, so it stops only when its header reaches
    // the bottom edge. Hanging below the workspace is not a push. Beside the label of the dock below.
    const docked = (await boxes(page)).panels.mapping;
    grip = await lift(page, 'mapping', { down: 4, to: { x: 400, y: 300 } });
    await move(page, origin, 400, 600, 4);
    expect((await windowOf(page, 'mapping')).bottom).toBeGreaterThan(900 + 24);
    expect(await guideOf(page)).toEqual(FLOATING);
    const stops = 900 - grip.header + grip.y;
    await move(page, origin, 400, stops + 16, 4);
    expect(await guideOf(page)).toEqual(FLOATING);
    near((await windowOf(page, 'mapping')).top, 900 - grip.header);
    // 24 pixels past the place where the header stops, and still inside the workspace.
    expect(stops + 26).toBeLessThan(900 - 4);
    await move(page, origin, 400, stops + 26);
    expect(await guideOf(page)).toEqual(docking('bottom', 'Dock below'));
    // The label of a dock is a target too.
    await move(page, origin, 720, 600, 4);
    expect(await guideOf(page)).toEqual(FLOATING);
    await move(page, origin, 720, 900 - 24, 4);
    expect(await guideOf(page)).toEqual(docking('bottom', 'Dock below'));

    // Escape puts the panel back: the same dock, the same width, the model untouched.
    const snapshot = await page.evaluate(() => JSON.stringify(window.__model.snapshot()));
    await page.keyboard.press('Escape');
    await frames(page, 2);
    expect(await guideOf(page)).toBeNull();
    await page.mouse.up();
    await frames(page, 2);
    expect(await page.evaluate(() => [window.__model.dockOf('mapping'), window.__box.querySelectorAll('helios-window').length, window.__ws.panel('mapping').dock]))
      .toEqual(['left', 0, 'left']);
    expect(await page.evaluate(() => JSON.stringify(window.__model.snapshot()))).toBe(snapshot);
    expect((await boxes(page)).panels.mapping).toEqual(docked);

    // Its place among its neighbours too: the second of three panels goes back between the other two.
    const order = () => page.evaluate(() => window.__ws.frame.docks.right.panels.map((panel) => panel.panelId));
    await page.evaluate(() => window.__model.move('mapping', 'right', { before: 'export' }));
    await frames(page);
    expect(await order()).toEqual(['layout', 'mapping', 'export']);
    await lift(page, 'mapping');
    expect(await order()).toEqual(['layout', 'export']);
    await page.keyboard.press('Escape');
    await frames(page, 2);
    await page.mouse.up();
    expect(await order()).toEqual(['layout', 'mapping', 'export']);
    // The release after Escape is not a press on what is under the pointer.
    expect(await page.evaluate(() => window.__model.openKeys().sort())).toEqual(['export', 'layout', 'mapping']);
  });

  test('docks-drag-08: a panel dropped between two panels of a dock is inserted at the seam the bar showed', async ({ page }) => {
    await mountWorkspace(page, { width: 1440, height: 900 });
    await page.evaluate(() => {
      window.__ws.open('layout', { pin: true });
      window.__ws.open('export', { pin: true });
      window.__ws.open('analyze', { pin: true });
      window.__ws.open('workspace', { place: 'left', pin: true });
    });
    await frames(page);
    const { origin } = await lift(page, 'workspace');
    const placed = (await boxes(page)).panels;
    // Over the lower half of the first panel: before the second.
    await move(page, origin, placed.layout.left + 150, placed.layout.bottom - 20, 4);
    expect(await guideOf(page)).toEqual(docking('right', 'Dock right'));
    const bar = await page.evaluate(() => {
      const origin = window.__box.getBoundingClientRect();
      const preview = window.__box.querySelector('helios-dock-guide').parts.preview;
      const box = preview.getBoundingClientRect();
      return { left: box.left - origin.left, top: box.top - origin.top, width: box.width, height: box.height, shape: preview.dataset.shape };
    });
    expect(bar).toMatchObject({ left: placed.export.left, width: placed.export.width, height: 4, shape: 'bar' });
    near(bar.top, placed.export.top, 0.01);
    // The dock that receives the panel dims what its panels show.
    expect(await page.evaluate(() => getComputedStyle(window.__ws.panel('layout').querySelector('.helios-panel__content')).filter)).toBe('brightness(0.65)');
    await page.mouse.up();
    await frames(page, 3);
    expect(await page.evaluate(() => [window.__model.keys('right'), window.__model.keys('left'),
      getComputedStyle(window.__ws.panel('layout').querySelector('.helios-panel__content')).filter])).toEqual([['layout', 'workspace', 'export', 'analyze'], [], 'none']);
    const after = (await boxes(page)).panels;
    near(after.workspace.top, placed.export.top);
    expect(after.workspace.left).toBe(placed.export.left);

    // Below the last panel: at the end. A row takes a panel between two of its own in the same way.
    await page.evaluate(() => {
      window.__model.move('layout', 'bottom');
      window.__model.move('export', 'bottom');
    });
    await frames(page);
    const row = (await boxes(page)).panels;
    await lift(page, 'workspace');
    await move(page, origin, row.export.left + 30, row.export.top + 40, 4);
    expect(await guideOf(page)).toEqual(docking('bottom', 'Dock below'));
    const seam = await page.evaluate(() => {
      const origin = window.__box.getBoundingClientRect();
      const preview = window.__box.querySelector('helios-dock-guide').parts.preview;
      const box = preview.getBoundingClientRect();
      return { left: box.left - origin.left, width: box.width, height: box.height, shape: preview.dataset.shape };
    });
    expect(seam).toEqual({ left: row.export.left, width: 4, height: row.export.height, shape: 'bar' });
    await page.mouse.up();
    await frames(page, 3);
    expect(await page.evaluate(() => [window.__model.keys('bottom'), window.__model.keys('right')])).toEqual([['layout', 'workspace', 'export'], ['analyze']]);
  });

  test('docks-drag-11: a window keeps its size while it is dragged, and one dropped with only its header in view moves up', async ({ page }) => {
    await mountWorkspace(page, { width: 1440, height: 900 });
    await page.evaluate(() => window.__ws.open('inspect', { place: 'float', x: 500, y: 120, pin: true }));
    await frames(page);
    const whole = await windowOf(page, 'inspect');
    expect(whole).toMatchObject({ left: 500, top: 120 });
    const grip = await lift(page, 'inspect', { to: { x: 700, y: 600 } });
    const held = await windowOf(page, 'inspect');
    near(held.height, whole.height);
    expect(held.bottom).toBeGreaterThan(900);
    expect(await page.evaluate(() => window.__ws.panel('inspect').closest('helios-window').hasAttribute('data-moving'))).toBe(true);
    await move(page, grip.origin, 700, 850, 5);
    expect(await guideOf(page)).toEqual(FLOATING);
    await page.mouse.up();
    await frames(page, 3);
    const dropped = await windowOf(page, 'inspect');
    const limits = await page.evaluate(() => {
      const frame = window.__ws.panel('inspect').closest('helios-window');
      const content = frame.querySelector('.helios-panel__content .helios-scroll-area__viewport');
      return { least: frame.minHeight, gap: frame.edgeGap, range: content.scrollHeight - content.clientHeight, moving: frame.hasAttribute('data-moving'), dock: window.__model.dockOf('inspect') };
    });
    expect(limits).toMatchObject({ moving: false, dock: 'float' });
    expect(dropped.bottom).toBeLessThanOrEqual(900 - limits.gap + 0.5);
    near(dropped.top, 900 - limits.gap - limits.least);
    near(dropped.height, limits.least);
    expect(limits.range).toBeGreaterThan(40);
  });

  test('where panels are not dragged: the phone layout, a workspace that is not arrangeable, a panel that is not, and a host place', async ({ page }) => {
    await mountWorkspace(page, { width: 1440, height: 900 });
    const tried = async (id) => {
      const head = await panelOf(page, id).locator('helios-panel-header').boundingBox();
      await page.mouse.move(head.x + 48, head.y + 14);
      await page.mouse.down();
      await page.mouse.move(head.x + 60, head.y + 60, { steps: 4 });
      await frames(page, 2);
      const guide = await guideOf(page);
      await page.mouse.up();
      await frames(page, 2);
      return guide;
    };
    await page.evaluate(() => {
      window.__ws.open('layout', { pin: true });
      window.__ws.open('export', { place: 'float', x: 300, y: 200, pin: true });
    });
    await frames(page);
    expect(await page.evaluate(() => [window.__ws.panel('layout').movable, window.__ws.panel('export').movable])).toEqual([true, true]);
    // A button of the header is pressed, not dragged.
    const pin = await panelOf(page, 'layout').getByRole('button', { name: 'Arrange Layout' }).boundingBox();
    await page.mouse.move(pin.x + 5, pin.y + 5);
    await page.mouse.down();
    await page.mouse.move(pin.x - 60, pin.y + 80, { steps: 4 });
    await frames(page, 2);
    expect(await guideOf(page)).toBeNull();
    await page.mouse.up();

    // Not arrangeable: no panel is a handle, and a window stays where it is.
    await page.evaluate(() => { window.__ws.arrangeable = false; });
    await frames(page);
    expect(await page.evaluate(() => [window.__ws.panel('layout').movable, window.__ws.panel('export').movable, window.__ws.panel('export').closest('helios-window').movable]))
      .toEqual([false, false, false]);
    expect(await tried('layout')).toBeNull();
    expect(await tried('export')).toBeNull();
    expect(await windowOf(page, 'export')).toMatchObject({ left: 300, top: 200 });
    await page.evaluate(() => { window.__ws.arrangeable = true; });
    await frames(page);
    expect(await page.evaluate(() => [window.__ws.panel('layout').movable, window.__ws.panel('export').movable])).toEqual([true, true]);

    // A panel in a place of the host's is not moved by the workspace.
    await page.evaluate(() => {
      const aside = document.createElement('div');
      aside.id = 'aside';
      aside.style.inlineSize = '340px';
      window.__ui.stage.append(aside);
      window.__ws.mount('analyze', aside);
    });
    await frames(page);
    expect(await page.evaluate(() => window.__ws.panel('analyze').movable)).toBe(false);

    // The phone layout: panels are in the sheet, and a drag of the title row sizes the sheet.
    await resizeBox(page, 420, 700);
    expect(await page.evaluate(() => [window.__ws.getAttribute('data-layout'), window.__ws.panel('layout').movable, window.__ws.panel('export').movable])).toEqual(['phone', false, false]);
    expect(await tried(await page.evaluate(() => window.__model.focus))).toBeNull();
  });
});
