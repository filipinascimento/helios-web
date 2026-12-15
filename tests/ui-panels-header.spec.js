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
});
