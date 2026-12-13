// The panel header: docs/ui/spec/05_panels.md, sections 3 and 4.
// Ported from heliosweb-dev/tests/adaptive-tabs.mjs.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

const resize = async (page, width) => {
  await page.evaluate((width) => { window.__ui.frame.style.inlineSize = `${width}px`; }, width);
  await frames(page, 4);
};

// A header as a panel gives it. `window.headerProps` may override properties.
const header = (name, tabs) => `({ lib, el }) => {
  const TABS = {
    scene: [{ id: 'canvas', label: 'Scene', icon: 'scene-tab' }, { id: 'camera', label: 'Camera', icon: 'camera' }, { id: 'advanced', label: 'Rendering', icon: 'rendering' }],
    mapping: ['nodes', 'edges', 'labels', 'density', 'legends'].map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1), icon: id })),
    none: null,
  };
  return el(lib.HeliosPanelHeader, {
    heading: ${JSON.stringify(name)},
    icon: 'scene',
    tabs: TABS[${JSON.stringify(tabs)}],
    movable: true,
    actions: [
      { id: 'pin', icon: 'pin', label: 'Keep ${name} open', hint: 'Keep panel open', pressed: false },
      { id: 'arrange', icon: 'more', label: 'Arrange ${name}', hint: 'Arrange panel' },
      { id: 'close', icon: 'close', label: 'Close ${name}', hint: 'Close' },
    ],
  });
}`;

const read = (page) => page.evaluate(() => {
  const head = window.__ui.element;
  const box = (element) => { if (!element) return null; const { left, top, right, bottom, width, height } = element.getBoundingClientRect(); return { left, top, right, bottom, width, height }; };
  const bar = head.tabBar;
  const buttons = [...head.querySelectorAll('.helios-panel-header__actions > *')];
  return {
    layout: head.layout,
    attribute: head.getAttribute('data-tab-layout'),
    compact: bar ? bar.compact : null,
    head: box(head),
    title: box(head.titleElement),
    titleCut: head.titleElement.scrollWidth > head.titleElement.clientWidth + 1,
    tabs: box(bar),
    actions: box(head.querySelector('.helios-panel-header__actions')),
    buttons: buttons.map(box),
    headOverflow: head.scrollWidth - head.clientWidth,
    barOverflow: bar ? bar.trackElement.scrollWidth - bar.trackElement.clientWidth : 0,
    grip: box(head.querySelector('.helios-panel-header__grip')),
    cursor: getComputedStyle(head).cursor,
    titles: head.querySelectorAll('[title]').length,
  };
});

test.describe('panel header', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });
  test.afterEach(() => watch.assertClean());

  test('panels-header-01: at 322 pixels with three tabs the header is 72 high and stacked', async ({ page }) => {
    await mountCustom(page, header('Scene & effects', 'scene'), { width: 322 });
    await frames(page, 4);
    const state = await read(page);
    expect(state.layout).toBe('stacked');
    expect(state.attribute).toBe('stacked');
    expect(Math.abs(state.head.height - 72)).toBeLessThanOrEqual(1);
    expect(state.compact).toBe(false);
    // The tabs are on their own line, below the title and the actions.
    expect(state.tabs.top).toBeGreaterThanOrEqual(state.title.bottom);
    expect(state.tabs.top).toBeGreaterThanOrEqual(state.actions.bottom - 1);
    expect(state.titles).toBe(0);
    // The title is a heading of level 2; the tab list is named after the panel.
    await expect(page.getByRole('heading', { level: 2, name: 'Scene & effects' })).toHaveCount(1);
    await expect(page.getByRole('tablist', { name: 'Scene & effects' })).toHaveCount(1);
    await expect(page.getByRole('tab')).toHaveCount(3);
  });

  test('panels-header-02, panels-tabs-07: in a wide row the header is 36 high and inline: title, tabs and actions on one line; stacked again where inline is not allowed', async ({ page }) => {
    await mountCustom(page, header('Mapping & style', 'mapping'), { width: 1612 });
    await page.evaluate(async () => { window.__ui.element.inlineAllowed = true; await window.__ui.element.updateComplete; });
    await frames(page, 4);
    let state = await read(page);
    expect(state.layout).toBe('inline');
    expect(Math.abs(state.head.height - 36)).toBeLessThanOrEqual(1);
    expect(state.compact, 'with labels').toBe(false);
    expect(state.tabs.left).toBeGreaterThanOrEqual(state.title.right);
    expect(state.actions.left).toBeGreaterThanOrEqual(state.tabs.right);
    expect(Math.abs((state.tabs.top + state.tabs.bottom) / 2 - (state.title.top + state.title.bottom) / 2)).toBeLessThanOrEqual(2);
    expect(state.actions.right).toBeLessThanOrEqual(state.head.right);
    expect(state.headOverflow).toBeLessThanOrEqual(0);
    // Back in a side dock at the same width: stacked.
    await page.evaluate(async () => { window.__ui.element.inlineAllowed = false; await window.__ui.element.updateComplete; });
    await frames(page, 4);
    state = await read(page);
    expect(state.layout).toBe('stacked');
    // A window 590 wide: stacked, with labels.
    await resize(page, 590);
    state = await read(page);
    expect(state.layout).toBe('stacked');
    expect(state.compact).toBe(false);
  });

  test('the inline header loses its labels before it gives up the line', async ({ page }) => {
    await mountCustom(page, header('Mapping & style', 'mapping'), { width: 1000 });
    await page.evaluate(async () => { window.__ui.element.inlineAllowed = true; await window.__ui.element.updateComplete; });
    await frames(page, 4);
    const seen = [];
    for (const width of [1000, 700, 640, 600, 585, 579, 640, 1000]) {
      await resize(page, width);
      const state = await read(page);
      seen.push(`${width}:${state.layout}:${state.compact ? 'icons' : 'labels'}`);
      expect(state.headOverflow, `the header does not overflow at ${width}`).toBeLessThanOrEqual(0);
      expect(state.barOverflow, `the tabs do not overflow at ${width}`).toBeLessThanOrEqual(1);
      expect(state.actions.right).toBeLessThanOrEqual(state.head.right + 0.5);
    }
    expect(seen[0]).toBe('1000:inline:labels');
    expect(seen[5], 'below 580 the header is stacked').toBe('579:stacked:labels');
    expect(seen[7]).toBe('1000:inline:labels');
    // A title so long that even icons do not fit on the line: stacked.
    await page.evaluate(async () => {
      const head = window.__ui.element;
      head.heading = 'A panel whose name is much longer than any built-in panel name would ever be, on purpose';
      await head.updateComplete;
    });
    await resize(page, 700);
    const state = await read(page);
    expect(state.layout).toBe('stacked');
    expect(state.headOverflow).toBeLessThanOrEqual(0);
  });

  test('panels-header-03: at 710, 390, 322, 255 and 240 pixels the tabs and the actions lie inside the header and the heading stays visible', async ({ page }) => {
    await mountCustom(page, header('Mapping & style', 'mapping'), { width: 710 });
    await frames(page, 4);
    const compact = {};
    for (const width of [710, 390, 322, 255, 240, 322, 710]) {
      await resize(page, width);
      const state = await read(page);
      compact[width] = state.compact;
      expect(Math.abs(state.head.width - width)).toBeLessThanOrEqual(1);
      expect(state.tabs.left).toBeGreaterThanOrEqual(state.head.left);
      expect(state.tabs.right).toBeLessThanOrEqual(state.head.right + 0.5);
      expect(state.actions.right).toBeLessThanOrEqual(state.head.right + 0.5);
      expect(state.tabs.bottom).toBeLessThanOrEqual(state.head.bottom + 0.5);
      expect(state.actions.bottom).toBeLessThanOrEqual(state.head.bottom + 0.5);
      expect(state.title.width, `the heading is visible at ${width}`).toBeGreaterThan(30);
      expect(state.barOverflow).toBeLessThanOrEqual(1);
      expect(state.layout).toBe('stacked');
    }
    expect(compact).toEqual({ 710: false, 390: false, 322: true, 255: true, 240: true });
  });

  test('panels-header-04: in touch mode the header buttons are 36 pixels high and the grip takes no room', async ({ page }) => {
    await mountCustom(page, header('Scene & effects', 'scene'), { width: 390 });
    await frames(page, 4);
    const pointer = await read(page);
    expect(pointer.grip.width).toBe(5);
    expect(pointer.cursor).toBe('grab');
    expect(pointer.buttons.map((button) => button.height)).toEqual([27, 27, 27]);
    await page.evaluate(() => window.__ui.scope.setAttribute('data-touch', ''));
    await frames(page, 4);
    const touch = await read(page);
    expect(touch.buttons.map((button) => button.height)).toEqual([36, 36, 36]);
    expect(touch.buttons.map((button) => button.width)).toEqual([36, 36, 36]);
    expect(touch.grip.width).toBe(0);
    // The icon follows the grip with no gap left over.
    const iconLeft = await page.evaluate(() => {
      const head = window.__ui.element;
      return head.querySelector('.helios-panel-header__icon').getBoundingClientRect().left - head.querySelector('.helios-panel-header__identity').getBoundingClientRect().left;
    });
    expect(iconLeft).toBeLessThanOrEqual(0.5);
    // A header that cannot be moved shows no grip and no grab cursor.
    await page.evaluate(async () => { window.__ui.scope.removeAttribute('data-touch'); window.__ui.element.movable = false; await window.__ui.element.updateComplete; });
    const fixed = await read(page);
    expect(fixed.grip.width).toBe(0);
    expect(fixed.cursor).not.toBe('grab');
  });

  test('panels-header-05: the actions are named after the panel, the pin is a toggle, and a press is reported', async ({ page }) => {
    await mountCustom(page, header('Scene & effects', 'scene'), { width: 322 });
    await frames(page, 4);
    await page.evaluate(() => {
      window.actions = [];
      window.__ui.element.addEventListener('helios-action', (event) => window.actions.push(event.detail));
    });
    const pin = page.getByRole('button', { name: 'Keep Scene & effects open' });
    await expect(pin).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByRole('button', { name: 'Close Scene & effects' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Arrange Scene & effects' })).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Arrange Scene & effects' })).not.toHaveAttribute('aria-pressed', /.*/);
    await pin.click();
    await expect(pin).toHaveAttribute('aria-pressed', 'true');
    await page.getByRole('button', { name: 'Close Scene & effects' }).click();
    expect(await page.evaluate(() => window.actions)).toEqual([{ id: 'pin', pressed: true }, { id: 'close', pressed: null }]);
    // The tooltip is the short text, not the name.
    await page.getByRole('button', { name: 'Arrange Scene & effects' }).hover();
    await expect(page.locator('.helios-tooltip')).toHaveText('Arrange panel');
  });

  test('a changed list of actions keeps the buttons that stay', async ({ page }) => {
    await mountCustom(page, header('Scene & effects', 'scene'), { width: 322 });
    await frames(page, 4);
    const result = await page.evaluate(async () => {
      const head = window.__ui.element;
      const before = { pin: head.actionElement('pin'), close: head.actionElement('close'), arrange: head.actionElement('arrange') };
      head.actions = [
        { id: 'collapse', icon: 'minus', label: 'Collapse Scene & effects' },
        { id: 'pin', icon: 'pin', label: 'Keep Scene & effects open', hint: 'Unpin panel', pressed: true },
        { id: 'arrange', icon: 'more', label: 'Arrange Scene & effects', hidden: true },
        { id: 'close', icon: 'close', label: 'Close Scene & effects', disabled: true },
      ];
      await head.updateComplete;
      await head.actionElement('pin').updateComplete;
      const now = [...head.querySelectorAll('.helios-panel-header__actions > *')];
      return {
        order: now.map((button) => button.dataset.actionId),
        samePin: head.actionElement('pin') === before.pin,
        sameClose: head.actionElement('close') === before.close,
        arrangeGone: head.actionElement('arrange') === null && !before.arrange.isConnected,
        pressed: head.actionElement('pin').getAttribute('aria-pressed'),
        disabled: head.actionElement('close').disabled,
      };
    });
    expect(result).toEqual({ order: ['collapse', 'pin', 'close'], samePin: true, sameClose: true, arrangeGone: true, pressed: 'true', disabled: true });
  });

  test('panels-header-06: a 60 character title is cut with an ellipsis, the actions keep their boxes, and the full title is a tooltip', async ({ page }) => {
    await mountCustom(page, header('Scene & effects', 'none'), { width: 322 });
    await frames(page, 4);
    const before = await read(page);
    expect(before.titleCut).toBe(false);
    const long = 'Betweenness centrality of the largest connected component A1';
    expect(long.length).toBe(60);
    await page.evaluate(async (long) => { window.__ui.element.heading = long; await window.__ui.element.updateComplete; }, long);
    await frames(page, 4);
    const after = await read(page);
    expect(after.titleCut).toBe(true);
    expect(after.buttons).toEqual(before.buttons);
    expect(after.head.height).toBe(before.head.height);
    expect(await page.evaluate(() => getComputedStyle(window.__ui.element.titleElement).textOverflow)).toBe('ellipsis');
    await page.locator('.helios-panel-header__title').hover();
    await expect(page.locator('.helios-tooltip')).toHaveText(long);
    // A title that fits has no tooltip.
    await page.mouse.move(0, 0);
    await page.evaluate(async () => { window.__ui.element.heading = 'Layout'; await window.__ui.element.updateComplete; });
    await frames(page, 4);
    expect(await page.evaluate(() => window.__ui.element.titleElement.hasAttribute('data-helios-tooltip'))).toBe(false);
    expect(after.titles).toBe(0);
  });

  test('panels-panel-02: with one view there is no tab list and no tab; the header is one line', async ({ page }) => {
    await mountCustom(page, header('Layout', 'none'), { width: 322 });
    await frames(page, 4);
    const count = () => page.evaluate(() => window.__ui.element.querySelectorAll('[role="tablist"], [role="tab"]').length);
    expect(await count()).toBe(0);
    expect(Math.abs((await read(page)).head.height - 36)).toBeLessThanOrEqual(1);
    // One tab is still no tab list; a second brings it, a removal takes it away.
    const result = await page.evaluate(async () => {
      const head = window.__ui.element;
      const out = [];
      const step = async (tabs) => { head.tabs = tabs; await head.updateComplete; out.push(head.querySelectorAll('[role="tablist"]').length); return head.tabBar; };
      await step([{ id: 'only', label: 'Only' }]);
      const first = await step([{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]);
      await step([{ id: 'a', label: 'A' }, { id: 'b', label: 'B', hidden: true }]);
      const second = await step([{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]);
      return { out, same: first === second };
    });
    expect(result).toEqual({ out: [0, 1, 0, 1], same: true });
  });

  test('Tab goes through the actions, then to the selected tab, then on; a chosen tab is reported', async ({ page }) => {
    await mountCustom(page, `({ lib, el }) => el('div', {},
      (${header('Scene & effects', 'scene')})({ lib, el }),
      el('button', { type: 'button', class: 'after', text: 'After', attrs: { tabindex: '0' } }))`, { width: 322 });
    await page.evaluate(() => {
      window.__ui.element = window.__ui.element.querySelector('helios-panel-header');
      window.changes = [];
      window.__ui.element.addEventListener('helios-change', (event) => window.changes.push(event.detail));
    });
    await frames(page, 4);
    await page.evaluate(() => window.__ui.element.actionElement('pin').focus());
    const order = [];
    for (let index = 0; index < 4; index += 1) {
      await page.keyboard.press('Tab');
      order.push(await page.evaluate(() => document.activeElement.getAttribute('aria-label') ?? document.activeElement.className));
    }
    expect(order).toEqual(['Arrange Scene & effects', 'Close Scene & effects', 'Scene', 'after']);
    await page.getByRole('tab', { name: 'Camera' }).click();
    expect(await page.evaluate(() => window.changes)).toEqual([{ value: 'camera', previous: 'canvas' }]);
    // Setting the tab from outside selects it without an event.
    await page.evaluate(async () => { window.__ui.element.tab = 'advanced'; await window.__ui.element.updateComplete; await window.__ui.element.tabBar.updateComplete; });
    await expect(page.getByRole('tab', { name: 'Rendering' })).toHaveAttribute('aria-selected', 'true');
    expect(await page.evaluate(() => window.changes.length)).toBe(1);
  });

  test('a press may start a drag from the title, the icon and the empty part, and not from a button or a tab', async ({ page }) => {
    await mountCustom(page, header('Scene & effects', 'scene'), { width: 420 });
    await frames(page, 4);
    const result = await page.evaluate(() => {
      const head = window.__ui.element;
      const at = (x, y) => document.elementFromPoint(x, y);
      const box = head.getBoundingClientRect();
      const actions = head.querySelector('.helios-panel-header__actions').getBoundingClientRect();
      return {
        area: head.dragArea === head,
        title: head.canDragFrom(head.titleElement),
        icon: head.canDragFrom(head.querySelector('.helios-panel-header__icon')),
        empty: head.canDragFrom(at(actions.left - 30, box.top + 16)),
        button: head.canDragFrom(head.actionElement('close')),
        insideButton: head.canDragFrom(head.actionElement('close').querySelector('svg')),
        tab: head.canDragFrom(head.tabBar.tabElement('camera')),
        tabStrip: head.canDragFrom(head.tabBar),
        outside: head.canDragFrom(document.body),
        nothing: head.canDragFrom(null),
      };
    });
    expect(result).toEqual({ area: true, title: true, icon: true, empty: true, button: false, insideButton: false, tab: false, tabStrip: false, outside: false, nothing: false });
  });

  test('panels-tabs-10: the fit runs at most once per frame while the width changes, and not while it does not', async ({ page }) => {
    await mountCustom(page, header('Mapping & style', 'mapping'), { width: 710 });
    await frames(page, 4);
    const result = await page.evaluate(async () => {
      const { element: head, frame } = window.__ui;
      let fits = 0;
      const original = head.fit;
      head.fit = function fit() { fits += 1; return original.call(this); };
      let barFits = 0;
      const barFit = head.tabBar.fit;
      head.tabBar.fit = function fit() { barFits += 1; return barFit.call(this); };
      let rendered = 0;
      const frameOnce = () => new Promise((resolve) => requestAnimationFrame(() => { rendered += 1; resolve(); }));
      for (let step = 0; step < 20; step += 1) {
        for (let part = 0; part < 4; part += 1) {
          frame.style.inlineSize = `${700 - step * 22 - part * 5}px`;
          frame.getBoundingClientRect();
        }
        await frameOnce();
      }
      await frameOnce();
      await frameOnce();
      const moving = fits;
      const frames = rendered;
      for (let step = 0; step < 10; step += 1) await frameOnce();
      return { moving, frames, still: fits - moving, barFits, layout: head.layout, compact: head.tabBar.compact };
    });
    expect(result.moving).toBeGreaterThan(5);
    expect(result.moving).toBeLessThanOrEqual(result.frames);
    expect(result.still, 'the height change of a layout switch does not start another fit').toBe(0);
    expect(result.barFits, 'the bar inside a header does not fit itself').toBe(0);
    expect(result.compact).toBe(true);
  });

  test('mode="tabs" shows only the tab bar; the heading level follows the property', async ({ page }) => {
    await mountCustom(page, header('Scene & effects', 'scene'), { width: 322 });
    await page.evaluate(async () => { const head = window.__ui.element; head.mode = 'tabs'; head.headingLevel = 4; await head.updateComplete; });
    await frames(page, 4);
    const state = await read(page);
    expect(state.title.width).toBe(0);
    expect(state.actions.width).toBe(0);
    expect(state.tabs.width).toBeGreaterThan(200);
    expect(Math.abs(state.head.height - 36)).toBeLessThanOrEqual(1);
    await expect(page.getByRole('tab')).toHaveCount(3);
    await expect(page.getByRole('button')).toHaveCount(0);
    expect(await page.evaluate(() => window.__ui.element.titleElement.getAttribute('aria-level'))).toBe('4');
  });
});
