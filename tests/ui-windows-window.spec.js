// The window and the window manager: docs/ui/spec/06_windows_and_overlays.md, sections 1 and 2.
// The fitting rules are ported from heliosweb-dev/tests/float-fit.mjs.
import { test, expect } from '@playwright/test';
import { expectForcedBoundaries, mountCustom, openGallery, watchPage } from './ui-helpers.js';

const GAP = 8;
const LEAST = 160;

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

const SETTINGS = Object.fromEntries(Array.from({ length: 8 }, (unused, index) => [
  `lab.n${index}`,
  { type: 'number', default: index, ui: { label: `Value ${index + 1}`, controller: 'number', min: 0, max: 100, step: 1 } },
]));

// A box that is the space its windows float in, with helpers on the page:
// __openPanel(options, props) and __openNotes(options, lines) open a window and record its events.
const desk = (width = 1000, height = 640, attributes = '{}') => `({ lib, el }) => {
  const box = el('div', { id: 'desk', style: { position: 'relative', inlineSize: '${width}px', blockSize: '${height}px', overflow: 'hidden' }, ...(${attributes}) });
  lib.provide(box, 'overlay', new lib.OverlayLayer({ host: box }));
  const keys = ${JSON.stringify(Object.keys(SETTINGS))};
  const life = window.__life = { starts: 0, stops: 0 };
  window.__spec = {
    id: 'lab.values',
    name: 'Values',
    icon: 'analyze',
    tabs: { numbers: 'Numbers', notes: 'Notes' },
    render({ body, ui, tab, signal }) {
      life.starts += 1;
      signal.addEventListener('abort', () => { life.stops += 1; });
      if (tab === 'numbers') body.append(ui.group('Numbers', ...keys.map((key) => ui.setting(key))));
      else body.append(el('p', { text: 'Nothing here.' }));
    },
  };
  window.__desk = box;
  window.__el = el;
  window.__events = [];
  window.__record = (win) => {
    for (const type of ['helios-window-move', 'helios-window-resize', 'helios-window-front', 'helios-close', 'helios-open']) {
      win.addEventListener(type, (event) => { if (event.target === win) window.__events.push({ type, detail: { ...event.detail } }); });
    }
    return win;
  };
  window.__openPanel = (options = {}, props = {}) => window.__record(lib.HeliosWindow.open(box, el(lib.HeliosPanel, { view: window.__spec, ...props }), options));
  window.__openNotes = (options = {}, lines = 2) => window.__record(lib.HeliosWindow.open(
    box,
    el('div', null, ...Array.from({ length: lines }, (unused, index) => el('p', { text: 'Line ' + (index + 1) + ' of the notes.' }))),
    { heading: 'Notes', ...options },
  ));
  return box;
}`;

// Opens a window with one of the page helpers and keeps it as window.__win (or the given name).
const open = async (page, helper, options = {}, extra = undefined, name = 'win') => {
  await page.evaluate(({ helper, options, extra, name }) => { window[`__${name}`] = window[helper](options, extra); }, { helper, options, extra, name });
  await frames(page, 3);
};

// The window's box in the coordinates of the desk, and how far its content scrolls.
const read = (page, name = 'win') => page.evaluate((name) => {
  const win = window[`__${name}`];
  const space = window.__desk.getBoundingClientRect();
  const box = win.getBoundingClientRect();
  const scroller = (win.panel ? win.panel.contentElement : win.querySelector('.helios-window__content')).scroller;
  return {
    left: box.left - space.left,
    top: box.top - space.top,
    right: box.right - space.left,
    bottom: box.bottom - space.top,
    width: box.width,
    height: box.height,
    range: scroller.scrollHeight - scroller.clientHeight,
    x: win.x,
    y: win.y,
    w: win.width,
    h: win.height,
    connected: win.isConnected,
    hidden: win.hidden,
  };
}, name);

const resizeDesk = async (page, width, height) => {
  await page.evaluate(([width, height]) => {
    window.__desk.style.inlineSize = `${width}px`;
    window.__desk.style.blockSize = `${height}px`;
  }, [width, height]);
  await frames(page, 3);
};

const events = (page, type) => page.evaluate((type) => window.__events.filter((event) => event.type === type).map((event) => event.detail), type);
const near = (a, b, tolerance = 0.5) => Math.abs(a - b) <= tolerance;

// Presses the title bar and starts a move.
const grab = async (page, locator) => {
  const head = await locator.boundingBox();
  await page.mouse.move(head.x + 60, head.y + 14);
  await page.mouse.down();
  await page.mouse.move(head.x + 68, head.y + 22, { steps: 3 });
  return { x: head.x + 68, y: head.y + 22 };
};

// Drags the grip by a distance and lets go.
const dragGrip = async (page, grip, dx, dy) => {
  const corner = await grip.boundingBox();
  const from = { x: corner.x + corner.width / 2, y: corner.y + corner.height / 2 };
  const viewport = page.viewportSize();
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + dx, Math.min(viewport.height - 1, from.y + dy), { steps: 4 });
  await frames(page, 2);
  await page.mouse.up();
  await frames(page, 2);
};

test.describe('window', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 1300, height: 1000 });
  });
  test.afterEach(() => watch.assertClean());

  test('windows-window-01 to -04: a floating panel shows all of its content, ends above the bottom edge of a shorter space, moves up in a very short one and left in a narrow one, and returns', async ({ page }) => {
    await mountCustom(page, desk(), { settings: SETTINGS });
    await open(page, '__openPanel', { x: 600, y: 150 });
    const downHint = page.locator('#desk .helios-window .helios-scroll-hint[data-edge="down"]:not([hidden])');

    // With room below it, the window is as tall as its content.
    const whole = await read(page);
    expect(whole.left).toBe(600);
    expect(whole.top).toBe(150);
    expect(whole.width).toBe(322);
    expect(whole.range).toBe(0);
    await expect(downHint).toHaveCount(0);
    expect(whole.height).toBeGreaterThan(300);

    // In a shorter space it stays where it is, ends above the bottom edge and scrolls.
    await resizeDesk(page, 1000, 360);
    const short = await read(page);
    expect(near(short.bottom, 360 - GAP)).toBe(true);
    expect(near(short.top, whole.top) && near(short.left, whole.left)).toBe(true);
    expect(short.range).toBeGreaterThan(40);
    await expect(downHint).toHaveCount(1);

    // When too little of it would remain, it moves up.
    await resizeDesk(page, 1000, 240);
    const low = await read(page);
    expect(low.top).toBeLessThan(whole.top);
    expect(low.bottom).toBeLessThanOrEqual(240 - GAP + 0.5);
    expect(near(low.height, LEAST)).toBe(true);

    // A narrower space moves it left. It returns when the space grows again.
    await resizeDesk(page, 700, 640);
    const narrow = await read(page);
    expect(narrow.right).toBeLessThanOrEqual(700.5);
    expect(narrow.left).toBeLessThan(whole.left);
    expect(near(narrow.top, whole.top)).toBe(true);
    await resizeDesk(page, 1000, 640);
    const back = await read(page);
    expect(near(back.left, whole.left) && near(back.top, whole.top) && near(back.height, whole.height)).toBe(true);
    // The chosen position never changed.
    expect([back.x, back.y]).toEqual([600, 150]);

    // A window without a chosen height is at most three quarters of its space.
    await resizeDesk(page, 1000, 480);
    await page.evaluate(() => window.__win.moveTo(600, 20));
    await frames(page, 2);
    expect(near((await read(page)).height, 360)).toBe(true);
  });

  test('windows-window-05: the grip sets width and height, a shorter window scrolls, a taller one stops above the bottom edge, and pressing the grip twice returns the height to the content', async ({ page }) => {
    await mountCustom(page, desk(), { settings: SETTINGS });
    await open(page, '__openPanel', { x: 600, y: 150 });
    const whole = await read(page);
    const grip = page.getByRole('button', { name: 'Resize panel', exact: true });

    await dragGrip(page, grip, -60, -150);
    const smaller = await read(page);
    expect(near(smaller.height, whole.height - 150, 1)).toBe(true);
    expect(near(smaller.width, whole.width - 60, 1)).toBe(true);
    expect(near(smaller.left, whole.left) && near(smaller.top, whole.top)).toBe(true);
    expect(smaller.range).toBeGreaterThan(100);
    expect(await page.evaluate(() => window.__win.hasAttribute('data-sized'))).toBe(true);
    expect((await events(page, 'helios-window-resize')).at(-1)).toEqual({ width: smaller.w, height: smaller.h });
    expect(smaller.w).toBe(262);

    await dragGrip(page, grip, 60, 400);
    const tall = await read(page);
    expect(near(tall.bottom, 640 - GAP, 1)).toBe(true);
    expect(near(tall.width, whole.width, 1)).toBe(true);
    expect(tall.range).toBe(0);

    // The limits: 240 to 650 wide, 160 high at least.
    await dragGrip(page, grip, -400, -600);
    const least = await read(page);
    expect([least.width, least.height]).toEqual([240, LEAST]);
    await page.evaluate(() => window.__win.moveTo(100, 150));
    await frames(page, 2);
    await dragGrip(page, grip, 700, 0);
    expect((await read(page)).width).toBe(650);

    await grip.dblclick();
    await frames(page, 2);
    const fitted = await read(page);
    expect(fitted.h).toBeNull();
    expect(await page.evaluate(() => window.__win.hasAttribute('data-sized'))).toBe(false);
    expect(fitted.range).toBe(0);
    expect((await events(page, 'helios-window-resize')).at(-1)).toEqual({ width: 650, height: null });
  });

  test('windows-window-06: while it is dragged past the bottom edge the window keeps its height and is solid; dropped there it moves up to show 160 pixels', async ({ page }) => {
    await mountCustom(page, desk(), { settings: SETTINGS });
    await open(page, '__openPanel', { x: 600, y: 150 });
    const whole = await read(page);
    const header = page.locator('#desk .helios-window .helios-panel-header');

    const from = await grab(page, header);
    await page.mouse.move(from.x - 200, from.y + 400, { steps: 5 });
    await frames(page, 2);
    const held = await read(page);
    expect(near(held.height, whole.height)).toBe(true);
    expect(held.bottom).toBeGreaterThan(640);
    expect(near(held.left, whole.left - 192, 1) && near(held.top, whole.top + 408, 1)).toBe(true);
    expect(await page.evaluate(() => window.__win.hasAttribute('data-moving'))).toBe(true);
    // A moving surface is solid: no blur behind it.
    expect(await page.evaluate(() => getComputedStyle(window.__win).backdropFilter)).toBe('none');
    // Nothing is announced before the window is dropped.
    expect(await events(page, 'helios-window-move')).toEqual([]);

    await page.mouse.up();
    await frames(page, 2);
    const dropped = await read(page);
    expect(near(dropped.top, 640 - GAP - LEAST) && near(dropped.height, LEAST)).toBe(true);
    await expect(page.locator('#desk .helios-window .helios-scroll-hint[data-edge="down"]:not([hidden])')).toHaveCount(1);
    expect(await page.evaluate(() => window.__win.hasAttribute('data-moving'))).toBe(false);
    // The position that was chosen is where the window was dropped, and the panel carries it.
    expect([dropped.x, dropped.y]).toEqual([408, 558]);
    expect(await events(page, 'helios-window-move')).toEqual([{ x: 408, y: 558 }]);
    expect(await page.evaluate(() => window.__win.panel.serializeState())).toMatchObject({ key: 'lab.values', dock: 'float', x: 408, y: 558, width: 322 });

    // Escape during a move puts the window back.
    const again = await grab(page, header);
    await page.mouse.move(again.x - 100, again.y - 300, { steps: 4 });
    await frames(page, 2);
    await page.keyboard.press('Escape');
    await frames(page, 2);
    const kept = await read(page);
    expect([kept.x, kept.y, kept.top]).toEqual([408, 558, dropped.top]);
    await page.mouse.up();
    expect(await events(page, 'helios-window-move')).toHaveLength(1);

    // A press on a button of the title bar does not move the window.
    const pin = page.getByRole('button', { name: 'Keep Values open' });
    const box = await pin.boundingBox();
    await page.mouse.move(box.x + 6, box.y + 6);
    await page.mouse.down();
    await page.mouse.move(box.x + 60, box.y + 6, { steps: 4 });
    await page.mouse.up();
    await frames(page, 2);
    expect((await read(page)).x).toBe(408);
  });

  test('windows-window-07 and windows-manager-01: a press inside a window that lies under another raises it, and nothing is disconnected', async ({ page }) => {
    await mountCustom(page, desk(), { settings: SETTINGS });
    await open(page, '__openPanel', { x: 100, y: 40 }, undefined, 'a');
    await open(page, '__openNotes', { x: 380, y: 80, width: 300, height: 220 }, 6, 'b');
    const top = (x, y) => page.evaluate(([x, y]) => {
      const space = window.__desk.getBoundingClientRect();
      const hit = document.elementFromPoint(space.left + x, space.top + y)?.closest('.helios-window');
      return hit === window.__a ? 'a' : hit === window.__b ? 'b' : null;
    }, [x, y]);
    const state = () => page.evaluate(() => ({
      order: window.__a.manager.windows.map((each) => (each === window.__a ? 'a' : 'b')),
      focus: [window.__a.hasAttribute('data-focus'), window.__b.hasAttribute('data-focus')],
      dom: [...window.__a.parentNode.children].map((each) => (each === window.__a ? 'a' : 'b')),
      life: { ...window.__life },
      fronts: window.__events.filter((event) => event.type === 'helios-window-front').length,
    }));

    // The window opened last is on top where the two overlap.
    expect(await top(400, 150)).toBe('b');
    expect(await state()).toMatchObject({ order: ['a', 'b'], focus: [false, true], dom: ['a', 'b'], life: { starts: 1, stops: 0 }, fronts: 0 });

    // Type in a field of the lower window: it is raised, and it stays raised.
    const field = page.locator('#desk .helios-window').first().getByRole('spinbutton').first();
    await field.click();
    await field.fill('41');
    expect(await top(400, 150)).toBe('a');
    const raised = await state();
    expect(raised).toMatchObject({ order: ['b', 'a'], focus: [true, false], dom: ['a', 'b'], life: { starts: 1, stops: 0 }, fronts: 1 });
    // The field kept its focus and its text: the window was not moved in the document.
    expect(await page.evaluate(() => document.activeElement?.value)).toBe('41');

    // Raising by the manager, and by keyboard focus.
    expect(await page.evaluate(() => window.__b.bringToFront())).toBe(true);
    expect(await page.evaluate(() => window.__b.bringToFront())).toBe(false);
    expect(await top(400, 150)).toBe('b');
    expect(await page.evaluate(() => document.activeElement?.value)).toBe('41');
    await page.keyboard.press('Tab');
    expect(await top(400, 150)).toBe('a');
    expect((await state()).fronts).toBe(3);
  });

  test('windows-window-08: arrow keys on the grip resize by 16 pixels, with Shift by 1, Enter returns the height to the content, and Escape during a drag restores the size', async ({ page }) => {
    await mountCustom(page, desk(), { settings: SETTINGS });
    await open(page, '__openPanel', { x: 200, y: 60 });
    const whole = await read(page);
    const grip = page.getByRole('button', { name: 'Resize panel', exact: true });
    await grip.focus();

    await page.keyboard.press('ArrowRight');
    await frames(page, 2);
    expect((await read(page)).width).toBe(338);
    await page.keyboard.press('Shift+ArrowLeft');
    await frames(page, 2);
    expect((await read(page)).width).toBe(337);
    // A width change leaves the height to the content.
    expect((await read(page)).h).toBeNull();

    await page.keyboard.press('ArrowUp');
    await frames(page, 2);
    const shorter = await read(page);
    expect(near(shorter.height, whole.height - 16, 1)).toBe(true);
    expect(shorter.h).toBe(Math.round(whole.height) - 16);
    await page.keyboard.press('Shift+ArrowDown');
    await frames(page, 2);
    expect((await read(page)).h).toBe(shorter.h + 1);
    expect((await events(page, 'helios-window-resize')).at(-1)).toEqual({ width: 337, height: shorter.h + 1 });

    await page.keyboard.press('Enter');
    await frames(page, 2);
    expect((await read(page)).h).toBeNull();
    expect(near((await read(page)).height, whole.height, 1)).toBe(true);

    // Escape during a drag of the grip: the size at the start.
    const before = await read(page);
    const corner = await grip.boundingBox();
    await page.mouse.move(corner.x + 9, corner.y + 9);
    await page.mouse.down();
    await page.mouse.move(corner.x + 89, corner.y - 91, { steps: 4 });
    await frames(page, 2);
    expect((await read(page)).width).toBe(before.width + 80);
    const count = (await events(page, 'helios-window-resize')).length;
    await page.keyboard.press('Escape');
    await frames(page, 2);
    await page.mouse.up();
    const after = await read(page);
    expect([after.width, after.h]).toEqual([before.width, null]);
    expect(await events(page, 'helios-window-resize')).toHaveLength(count);
  });

  test('windows-window-09: a window with content of a host has a title bar with the heading and a close button, moves by that bar and scrolls its content', async ({ page }) => {
    await mountCustom(page, desk());
    await open(page, '__openNotes', { x: 80, y: 60, width: 300, icon: 'data' }, 3);
    const dialog = page.getByRole('dialog', { name: 'Notes' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('heading', { name: 'Notes', level: 2 })).toBeVisible();
    await expect(dialog.getByText('Line 3 of the notes.')).toBeVisible();
    expect(await page.evaluate(() => ({
      content: window.__win.getAttribute('data-content'),
      panel: window.__win.panel,
      inBody: window.__win.bodyElement.textContent.includes('Line 1'),
      inLayer: window.__win.parentNode.classList.contains('helios-window-layer'),
      layerFirst: window.__win.parentNode === window.__desk.querySelector('.helios-overlay-layer').firstElementChild,
    }))).toEqual({ content: 'host', panel: null, inBody: true, inLayer: true, layerFirst: true });

    // The bar moves the window.
    const from = await grab(page, dialog.locator('.helios-window__header'));
    await page.mouse.move(from.x + 120, from.y + 50, { steps: 4 });
    await frames(page, 2);
    await page.mouse.up();
    await frames(page, 2);
    const moved = await read(page);
    expect([moved.left, moved.top]).toEqual([208, 118]);
    expect(await events(page, 'helios-window-move')).toEqual([{ x: 208, y: 118 }]);

    // A sized window scrolls its content, with a hint.
    await page.evaluate(() => window.__win.resizeTo(300, 20));
    await frames(page, 3);
    const sized = await read(page);
    expect(sized.height).toBe(LEAST);
    await page.evaluate(() => { window.__win.minHeight = 90; window.__win.resizeTo(300, 90); });
    await frames(page, 3);
    expect((await read(page)).range).toBeGreaterThan(10);
    await expect(dialog.locator('.helios-scroll-hint[data-edge="down"]:not([hidden])')).toHaveCount(1);

    // The close button closes it, and the manager takes it out of the page.
    await dialog.getByRole('button', { name: 'Close Notes' }).click();
    await frames(page, 2);
    expect(await events(page, 'helios-close')).toEqual([{ reason: 'user' }]);
    expect(await page.evaluate(() => ({ connected: window.__win.isConnected, open: window.__win.opened, windows: window.__ui.lib.HeliosWindow.managerFor(window.__desk).windows.length }))).toEqual({ connected: false, open: false, windows: 0 });
  });

  test('windows-window-10: the window and the panel inside it have one material between them, a frame and a shadow', async ({ page }) => {
    await mountCustom(page, desk(), { settings: SETTINGS });
    await open(page, '__openPanel', { x: 100, y: 40 });
    const styles = await page.evaluate(() => {
      const frame = getComputedStyle(window.__win);
      const panel = getComputedStyle(window.__win.panel);
      return {
        panelBackground: panel.backgroundColor,
        panelImage: panel.backgroundImage,
        panelFilter: panel.backdropFilter,
        panelBorder: panel.borderTopWidth,
        dock: window.__win.panel.dock,
        movable: window.__win.panel.movable,
        frameBackground: frame.backgroundColor,
        border: `${frame.borderTopWidth} ${frame.borderTopStyle} ${frame.borderTopColor}`,
        radius: frame.borderTopLeftRadius,
        shadow: frame.boxShadow,
        position: frame.position,
        ownHeader: window.__win.headerElement.hidden,
      };
    });
    expect(styles).toMatchObject({
      panelBackground: 'rgba(0, 0, 0, 0)',
      panelImage: 'none',
      panelFilter: 'none',
      panelBorder: '0px',
      dock: 'float',
      movable: true,
      border: '1px solid rgb(59, 72, 87)',
      radius: '6px',
      position: 'absolute',
      ownHeader: true,
    });
    expect(styles.frameBackground).not.toBe('rgba(0, 0, 0, 0)');
    expect(styles.shadow).toContain('48px');
    // The panel header is the title bar: the window is named by the panel's title.
    await expect(page.getByRole('dialog', { name: 'Values' })).toBeVisible();
    await expect(page.locator('#desk .helios-panel-header__grip')).toBeVisible();
  });

  test('windows-manager-02: windows opened without a position are a step apart, the newest on top, and cascade() places them again', async ({ page }) => {
    await mountCustom(page, desk());
    for (const name of ['a', 'b', 'c']) await open(page, '__openNotes', { width: 260, heading: name.toUpperCase() }, 2, name);
    const places = async () => {
      const boxes = [];
      for (const name of ['a', 'b', 'c']) {
        const box = await read(page, name);
        boxes.push([box.left, box.top]);
      }
      return boxes;
    };
    // The default place: 30% of the width and 80 from the top.
    expect(await places()).toEqual([[300, 80], [324, 104], [348, 128]]);
    expect(await page.evaluate(() => window.__a.manager.windows.map((each) => each.heading))).toEqual(['A', 'B', 'C']);
    expect(await page.evaluate(() => window.__a.manager.front.heading)).toBe('C');
    expect(await page.evaluate(() => [window.__a.x, window.__a.y])).toEqual([null, null]);

    // The place of a window that was closed is free for the next one.
    await page.evaluate(() => window.__b.close());
    await open(page, '__openNotes', { width: 260, heading: 'D' }, 2, 'd');
    expect((await read(page, 'd')).left).toBe(324);

    // A window that was given a position has no place in the cascade.
    await page.evaluate(() => { window.__a.moveTo(40, 40); window.__a.manager.cascade(); });
    await frames(page, 2);
    expect([(await read(page, 'a')).left, (await read(page, 'c')).left, (await read(page, 'd')).left]).toEqual([40, 300, 324]);
  });

  test('windows-manager-03: the order from back to front is kept by the manager, and opening in that order gives the same stack', async ({ page }) => {
    await mountCustom(page, desk());
    for (const name of ['a', 'b', 'c']) await open(page, '__openNotes', { x: 100 + 40 * 'abc'.indexOf(name), y: 60 + 30 * 'abc'.indexOf(name), width: 260, heading: name.toUpperCase() }, 4, name);
    await page.evaluate(() => window.__a.bringToFront());
    const order = () => page.evaluate(() => window.__ui.lib.HeliosWindow.managerFor(window.__desk).windows.map((each) => ({ heading: each.heading, x: each.x, y: each.y })));
    const saved = await order();
    expect(saved.map((each) => each.heading)).toEqual(['B', 'C', 'A']);
    const hit = () => page.evaluate(() => {
      const space = window.__desk.getBoundingClientRect();
      return document.elementFromPoint(space.left + 200, space.top + 160)?.closest('.helios-window')?.heading;
    });
    expect(await hit()).toBe('A');

    await page.evaluate((saved) => {
      for (const each of [window.__a, window.__b, window.__c]) each.close();
      for (const each of saved) window.__openNotes({ x: each.x, y: each.y, width: 260, heading: each.heading }, 4);
    }, saved);
    await frames(page, 3);
    expect((await order()).map((each) => each.heading)).toEqual(['B', 'C', 'A']);
    expect(await hit()).toBe('A');
  });

  test('windows-manager-04: while the space changes size each window is fitted once per frame at most', async ({ page }) => {
    await mountCustom(page, desk());
    await open(page, '__openNotes', { x: 700, y: 60, width: 260 }, 2, 'a');
    await open(page, '__openNotes', { x: 500, y: 300, width: 260 }, 2, 'b');
    const result = await page.evaluate(async () => {
      const calls = { a: [], b: [] };
      let frame = 0;
      for (const name of ['a', 'b']) {
        const each = window[`__${name}`];
        const fit = each.fit;
        each.fit = function spy() { calls[name].push(frame); return fit.call(this); };
      }
      for (let step = 0; step < 6; step += 1) {
        // Several size changes within one frame.
        for (const width of [900, 880, 860]) {
          window.__desk.style.inlineSize = `${width - step * 30}px`;
          window.__desk.getBoundingClientRect();
        }
        await new Promise((resolve) => requestAnimationFrame(() => resolve()));
        frame += 1;
      }
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      return calls;
    });
    for (const name of ['a', 'b']) {
      expect(result[name].length).toBeGreaterThan(0);
      expect(new Set(result[name]).size).toBe(result[name].length);
    }
    // And the windows followed: the space is 710 wide now.
    expect((await read(page, 'a')).right).toBeLessThanOrEqual(710.5);
  });

  test('a window written in the markup of a scope moves to the window layer and opens; closing hides it and open() shows it again', async ({ page }) => {
    await mountCustom(page, `({ el }) => {
      const host = el('div', { id: 'host' });
      host.innerHTML = '<helios-window id="notes" heading="Notes" x="40" y="60" width="300"><p>Any content.</p></helios-window>';
      return host;
    }`);
    await frames(page, 3);
    const notes = page.getByRole('dialog', { name: 'Notes' });
    await expect(notes).toBeVisible();
    await expect(notes.getByText('Any content.')).toBeVisible();
    const state = () => page.evaluate(() => {
      const element = document.getElementById('notes');
      const box = element.getBoundingClientRect();
      return {
        inHost: Boolean(document.querySelector('#host #notes')),
        inLayer: element.parentNode?.classList.contains('helios-window-layer') ?? false,
        layerOfScope: element.closest('.helios-overlay-layer')?.parentNode === window.__ui.scope,
        open: element.opened,
        hidden: element.hidden,
        box: [box.left, box.top, box.width],
        fixed: getComputedStyle(element.closest('.helios-overlay-layer')).position,
      };
    });
    // The scope has no box of its own: its windows float over the page.
    expect(await state()).toEqual({ inHost: false, inLayer: true, layerOfScope: true, open: true, hidden: false, box: [40, 60, 300], fixed: 'fixed' });

    const closed = page.evaluate(() => new Promise((resolve) => document.getElementById('notes').addEventListener('helios-close', (event) => resolve(event.detail.reason), { once: true })));
    await notes.getByRole('button', { name: 'Close Notes' }).click();
    expect(await closed).toBe('user');
    expect(await state()).toMatchObject({ inLayer: true, open: false, hidden: true });
    await expect(notes).toBeHidden();

    await page.evaluate(() => document.getElementById('notes').open());
    await frames(page, 2);
    expect(await state()).toMatchObject({ inLayer: true, open: true, hidden: false, box: [40, 60, 300] });

    // The viewport is its space.
    await page.setViewportSize({ width: 300, height: 400 });
    await frames(page, 3);
    expect((await state()).box).toEqual([0, 60, 300]);
    await page.setViewportSize({ width: 1300, height: 1000 });
    await frames(page, 3);
    expect((await state()).box).toEqual([40, 60, 300]);

    // Removing it for good closes it.
    const removed = page.evaluate(() => new Promise((resolve) => document.getElementById('notes').addEventListener('helios-close', (event) => resolve(event.detail.reason), { once: true })));
    await page.evaluate(() => document.getElementById('notes').remove());
    expect(await removed).toBe('removed');
  });

  test('the window closes with its panel: the close button, Escape in an unpinned panel, and a panel that is taken out', async ({ page }) => {
    await mountCustom(page, desk(), { settings: SETTINGS });
    const gone = () => page.evaluate(() => ({
      connected: window.__win.isConnected,
      windows: window.__win.manager?.windows.length ?? window.__ui.lib.HeliosWindow.managerFor(window.__desk).windows.length,
      life: { ...window.__life },
      reasons: window.__events.filter((event) => event.type === 'helios-close').map((event) => event.detail.reason),
    }));

    await open(page, '__openPanel', { x: 100, y: 40 });
    await page.getByRole('button', { name: 'Close Values' }).click();
    await frames(page, 2);
    expect(await gone()).toEqual({ connected: false, windows: 0, life: { starts: 1, stops: 1 }, reasons: ['user'] });

    await open(page, '__openPanel', { x: 100, y: 40 });
    await page.getByRole('tab', { name: 'Notes' }).focus();
    await page.keyboard.press('Escape');
    await frames(page, 2);
    expect(await gone()).toMatchObject({ connected: false, windows: 0, reasons: ['user', 'escape'] });

    // A pinned panel stays on Escape.
    await open(page, '__openPanel', { x: 100, y: 40 }, { pinned: true });
    await page.getByRole('tab', { name: 'Notes' }).focus();
    await page.keyboard.press('Escape');
    await frames(page, 2);
    expect((await gone()).connected).toBe(true);

    // The panel is taken out, as a dock does: the window has nothing left to show.
    const starts = (await gone()).life.starts;
    await page.evaluate(() => { window.__taken = window.__win.panel; window.__desk.append(window.__taken); });
    await frames(page, 2);
    const after = await gone();
    expect(after).toMatchObject({ connected: false, windows: 0 });
    expect(after.reasons.at(-1)).toBe('empty');
    // The panel went on living: its tab was not drawn again.
    expect(after.life.starts).toBe(starts);
    expect(await page.evaluate(() => ({ open: window.__taken.opened, inDesk: window.__taken.parentNode === window.__desk }))).toEqual({ open: true, inDesk: true });

    // close() of the window closes the panel inside.
    await open(page, '__openPanel', { x: 100, y: 40 });
    const stops = (await gone()).life.stops;
    expect(await page.evaluate(() => window.__win.close())).toBe(true);
    await frames(page, 2);
    expect((await gone()).life.stops).toBe(stops + 1);
  });

  test('Alt and an arrow key with focus in the title bar move the window by 16 pixels, with Shift by 1', async ({ page }) => {
    await mountCustom(page, desk(), { settings: SETTINGS });
    await open(page, '__openPanel', { x: 200, y: 100 });
    await page.getByRole('tab', { name: 'Numbers' }).focus();
    await page.keyboard.press('Alt+ArrowRight');
    await page.keyboard.press('Alt+ArrowDown');
    await page.keyboard.press('Alt+Shift+ArrowLeft');
    await frames(page, 2);
    const moved = await read(page);
    expect([moved.left, moved.top, moved.x, moved.y]).toEqual([215, 116, 215, 116]);
    expect(await events(page, 'helios-window-move')).toEqual([{ x: 216, y: 100 }, { x: 216, y: 116 }, { x: 215, y: 116 }]);
    // The arrow did not also change the tab.
    await expect(page.getByRole('tab', { name: 'Numbers' })).toHaveAttribute('aria-selected', 'true');
    // Without Alt the arrow belongs to the tabs.
    await page.keyboard.press('ArrowRight');
    await frames(page, 2);
    expect((await read(page)).x).toBe(215);

    // In the content, Alt and an arrow do nothing to the window.
    await page.getByRole('tab', { name: 'Numbers' }).click();
    await page.locator('#desk .helios-window').getByRole('spinbutton').first().focus();
    await page.keyboard.press('Alt+ArrowRight');
    await frames(page, 2);
    expect((await read(page)).x).toBe(215);

    // A window with content of a host: focus on its close button.
    await open(page, '__openNotes', { x: 500, y: 100, width: 260 }, 2, 'notes');
    await page.getByRole('button', { name: 'Close Notes' }).focus();
    await page.keyboard.press('Alt+ArrowUp');
    await frames(page, 2);
    expect((await read(page, 'notes')).y).toBe(84);
  });

  test('the panel carries the place and the size: a window takes them from its panel, writes them back, and follows a restored state', async ({ page }) => {
    await mountCustom(page, desk(), { settings: SETTINGS });
    // A panel that remembers where it floated.
    await page.evaluate(() => {
      const panel = window.__el(window.__ui.lib.HeliosPanel, { view: window.__spec });
      panel.restoreState({ key: 'lab.values', dock: 'float', x: 420, y: 90, width: 400, height: 260 });
      window.__win = window.__record(window.__ui.lib.HeliosWindow.open(window.__desk, panel));
    });
    await frames(page, 3);
    const first = await read(page);
    expect([first.left, first.top, first.width, first.height]).toEqual([420, 90, 400, 260]);
    expect([first.x, first.y, first.w, first.h]).toEqual([420, 90, 400, 260]);

    // What the window is given wins, and is written to the panel.
    await page.evaluate(() => window.__win.close());
    await page.evaluate(() => {
      const panel = window.__el(window.__ui.lib.HeliosPanel, { view: window.__spec });
      panel.restoreState({ dock: 'right', width: 300 });
      window.__win = window.__record(window.__ui.lib.HeliosWindow.open(window.__desk, panel, { x: 50, y: 70, width: 360 }));
    });
    await frames(page, 3);
    expect(await page.evaluate(() => window.__win.panel.serializeState())).toMatchObject({ dock: 'float', x: 50, y: 70, width: 360 });
    expect((await read(page)).width).toBe(360);

    // A resize is written to the panel.
    await dragGrip(page, page.getByRole('button', { name: 'Resize panel', exact: true }), 20, -40);
    const sized = await read(page);
    expect(await page.evaluate(() => window.__win.panel.serializeState())).toMatchObject({ width: 380, height: sized.h });

    // An arrangement is restored on the panel: the window follows.
    await page.evaluate(() => window.__win.panel.restoreState({ dock: 'float', x: 300, y: 200, width: 280, height: null }));
    await frames(page, 3);
    const restored = await read(page);
    expect([restored.left, restored.top, restored.width, restored.h]).toEqual([300, 200, 280, null]);
  });

  test('a subclass changes the rule that keeps the window in view and the grip; the manager of a scope is found from any of its elements', async ({ page }) => {
    await mountCustom(page, desk());
    const result = await page.evaluate(async () => {
      const { lib } = window.__ui;
      class SnapWindow extends lib.HeliosWindow {
        static tag = 'lab-snap-window';

        fitFrame(chosen, bounds) {
          const frame = super.fitFrame(chosen, bounds);
          return { ...frame, left: Math.round(frame.left / 50) * 50, top: Math.round(frame.top / 50) * 50 };
        }

        renderGrip() {
          const grip = super.renderGrip();
          grip.dataset.lab = 'grip';
          return grip;
        }
      }
      lib.defineElement(SnapWindow);
      const made = SnapWindow.open(window.__desk, window.__el('p', { text: 'Snapped' }), { heading: 'Snap', x: 130, y: 70, width: 260 });
      await made.updateComplete;
      const manager = lib.HeliosWindow.managerFor(window.__desk);
      const inside = lib.HeliosWindow.managerFor(made.bodyElement);
      const outside = lib.HeliosWindow.managerFor(window.__ui.scope);
      return {
        isSnap: made instanceof SnapWindow,
        tag: made.localName,
        classes: [made.classList.contains('helios-window'), made.classList.contains('lab-snap-window')],
        place: [made.frame.x, made.frame.y, made.frame.width],
        grip: made.gripElement.dataset.lab,
        gripClass: made.gripElement.classList.contains('helios-window__grip'),
        sameManager: manager === inside && manager === made.manager,
        otherScope: manager !== outside,
        isManager: manager instanceof lib.WindowManager,
        role: lib.BUILTIN_COMPONENTS.window === lib.HeliosWindow,
        bounds: manager.bounds,
        layer: manager.layer === window.__desk.querySelector('.helios-window-layer'),
      };
    });
    expect(result).toEqual({
      isSnap: true,
      tag: 'lab-snap-window',
      classes: [true, true],
      place: [150, 50, 260],
      grip: 'grip',
      gripClass: true,
      sameManager: true,
      otherScope: true,
      isManager: true,
      role: true,
      bounds: { width: 1000, height: 640 },
      layer: true,
    });
  });

  test('names, the tooltip of the grip, and a window that cannot be resized, closed or moved', async ({ page }) => {
    await mountCustom(page, desk(), { settings: SETTINGS });
    await open(page, '__openPanel', { x: 100, y: 40 });
    const grip = page.getByRole('button', { name: 'Resize panel', exact: true });
    await grip.hover();
    await expect(page.locator('.helios-tooltip')).toHaveText('Resize panel · press twice to fit the content');
    await page.mouse.move(5, 5);
    // The grip is the last stop of the Tab key in its window, and has no native title.
    expect(await page.evaluate(() => ({
      last: window.__win.lastElementChild === window.__win.gripElement,
      title: window.__win.gripElement.hasAttribute('title'),
      tag: window.__win.gripElement.localName,
      cursor: getComputedStyle(window.__win.gripElement).cursor,
      size: [window.__win.gripElement.offsetWidth, window.__win.gripElement.offsetHeight],
      corner: [
        Math.round(window.__win.getBoundingClientRect().right - window.__win.gripElement.getBoundingClientRect().right),
        Math.round(window.__win.getBoundingClientRect().bottom - window.__win.gripElement.getBoundingClientRect().bottom),
      ],
    }))).toEqual({ last: true, title: false, tag: 'button', cursor: 'nwse-resize', size: [18, 18], corner: [1, 1] });

    await open(page, '__openNotes', { x: 500, y: 40, width: 260, props: { resizable: false, closable: false, movable: false } }, 2, 'fixed');
    const fixed = page.getByRole('dialog', { name: 'Notes' });
    await expect(fixed.getByRole('button')).toHaveCount(0);
    const from = await grab(page, fixed.locator('.helios-window__header'));
    await page.mouse.move(from.x + 100, from.y + 100, { steps: 3 });
    await page.mouse.up();
    await frames(page, 2);
    expect((await read(page, 'fixed')).left).toBe(500);
    // A window of a host names its grip after itself.
    await page.evaluate(() => { window.__fixed.resizable = true; });
    await expect(fixed.getByRole('button', { name: 'Resize window', exact: true })).toBeVisible();
    // Without a heading the window still has a name.
    await page.evaluate(() => { window.__fixed.heading = ''; });
    await expect(page.getByRole('dialog', { name: 'Window', exact: true })).toBeVisible();
  });

  test('in a right-to-left page the grip is at the left corner and the right edge stays where it is', async ({ page }) => {
    await mountCustom(page, desk(1000, 640, `{ dir: 'rtl' }`), { settings: SETTINGS });
    await open(page, '__openPanel', { x: 400, y: 60 });
    const before = await read(page);
    const grip = page.getByRole('button', { name: 'Resize panel', exact: true });
    const corner = await grip.boundingBox();
    const box = await page.locator('#desk .helios-window').boundingBox();
    expect(Math.round(corner.x - box.x)).toBe(1);
    expect(await grip.evaluate((element) => getComputedStyle(element).cursor)).toBe('nesw-resize');

    await dragGrip(page, grip, -50, -30);
    const after = await read(page);
    expect(after.width).toBe(before.width + 50);
    expect(near(after.right, before.right)).toBe(true);
    expect(after.left).toBe(before.left - 50);
    expect(after.x).toBe(350);

    // The left arrow grows it, as the drag to the left does.
    await grip.focus();
    await page.keyboard.press('ArrowLeft');
    await frames(page, 2);
    const grown = await read(page);
    expect([grown.width, grown.left]).toEqual([after.width + 16, after.left - 16]);
    expect(near(grown.right, before.right)).toBe(true);
  });

  test('stacking numbers are given out again before they grow without limit, and the order holds', async ({ page }) => {
    await mountCustom(page, desk());
    await open(page, '__openNotes', { x: 100, y: 40, width: 260, height: 220 }, 2, 'a');
    await open(page, '__openNotes', { x: 140, y: 80, width: 260, height: 220 }, 2, 'b');
    await open(page, '__openNotes', { x: 180, y: 120, width: 260, height: 220 }, 2, 'c');
    const result = await page.evaluate(() => {
      const manager = window.__a.manager;
      const all = [window.__a, window.__b, window.__c];
      for (let index = 0; index < 2500; index += 1) manager.bringToFront(all[index % 3]);
      const space = window.__desk.getBoundingClientRect();
      const numbers = all.map((each) => Number(each.style.zIndex));
      return {
        most: Math.max(...numbers),
        distinct: new Set(numbers).size,
        order: manager.windows.map((each) => 'abc'[all.indexOf(each)]),
        byNumber: [...all].sort((one, two) => Number(one.style.zIndex) - Number(two.style.zIndex)).map((each) => 'abc'[all.indexOf(each)]),
        top: 'abc'[all.indexOf(document.elementFromPoint(space.left + 300, space.top + 200)?.closest('.helios-window'))],
      };
    });
    expect(result.most).toBeLessThanOrEqual(1000);
    expect(result.distinct).toBe(3);
    // 2500 raises in turn: the last raised is "a" (index 2499 is "a").
    expect(result.order).toEqual(['b', 'c', 'a']);
    expect(result.byNumber).toEqual(result.order);
    expect(result.top).toBe('a');
  });

  test('outside any scope a window floats over the page, in the layer of the document, under the tooltips', async ({ page }) => {
    await mountCustom(page, `({ el }) => el('div', { id: 'plain' })`);
    const result = await page.evaluate(async () => {
      const { lib } = window.__ui;
      const outside = document.createElement('div');
      document.body.append(outside);
      const made = lib.HeliosWindow.open(outside, lib.createElement(document, 'p', { text: 'Free' }), { heading: 'Free', x: 30, y: 40, width: 250 });
      await made.updateComplete;
      window.__free = made;
      const layer = made.closest('.helios-overlay-layer');
      const windows = made.parentNode;
      return {
        layerInBody: layer.parentNode === document.body,
        detached: layer.hasAttribute('data-detached'),
        windowsFirst: layer.firstElementChild === windows,
        zWindows: Number(getComputedStyle(windows).zIndex),
        box: [made.getBoundingClientRect().left, made.getBoundingClientRect().top],
        layerEvents: getComputedStyle(windows).pointerEvents,
        windowEvents: getComputedStyle(made).pointerEvents,
        manager: lib.HeliosWindow.managerFor(document.body) === made.manager,
      };
    });
    expect(result).toEqual({ layerInBody: true, detached: true, windowsFirst: true, zWindows: 4, box: [30, 40], layerEvents: 'none', windowEvents: 'auto', manager: true });
    // A tooltip of the window is drawn above it.
    await page.getByRole('button', { name: 'Close Free' }).hover();
    await expect(page.locator('.helios-tooltip')).toHaveText('Close');
    expect(await page.evaluate(() => {
      const tip = document.querySelector('.helios-tooltip');
      return Number(getComputedStyle(tip).zIndex) > Number(getComputedStyle(window.__free.parentNode).zIndex) && tip.parentNode === window.__free.closest('.helios-overlay-layer');
    })).toBe(true);
    await page.evaluate(() => window.__free.close());
  });
});

test.describe('window under forced colours', () => {
  test('theme-14: the grip has a boundary in ButtonBorder; its two outer sides fall on the border of the window, so the corner has one line', async ({ page }) => {
    await openGallery(page, { component: 'window', state: 'sized' });
    await expectForcedBoundaries(page, '.helios-window__grip', { offset: 0, least: 2 });
    const corner = await page.evaluate(() => [...document.querySelectorAll('.helios-window__grip')].filter((grip) => grip.checkVisibility()).map((grip) => {
      const frame = grip.closest('.helios-window');
      const style = getComputedStyle(frame);
      const [inner, outer] = [grip.getBoundingClientRect(), frame.getBoundingClientRect()];
      return {
        // The outline is drawn in the pixel outside the grip: that pixel is the border of the frame, which cuts it.
        // (The border is a line of the frame, which forced colours draw in a system colour as every border.)
        right: outer.right - inner.right,
        bottom: outer.bottom - inner.bottom,
        border: [style.borderRightWidth, style.borderBottomWidth, style.borderRightStyle, style.borderBottomStyle],
        clips: [style.overflowX, style.overflowY],
      };
    }));
    expect(corner.length).toBeGreaterThanOrEqual(2);
    for (const one of corner) {
      expect([one.right, one.bottom]).toEqual([1, 1]);
      expect(one.border).toEqual(['1px', '1px', 'solid', 'solid']);
      expect(one.clips).toEqual(['hidden', 'hidden']);
    }
  });
});
