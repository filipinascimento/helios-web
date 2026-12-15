// The window and the window manager: docs/ui/spec/06_windows_and_overlays.md, sections 1 and 2.
// The fitting rules are ported from heliosweb-dev/tests/float-fit.mjs.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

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
});
