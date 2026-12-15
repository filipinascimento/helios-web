// The menu and its items: docs/ui/spec/06_windows_and_overlays.md, section 7.
// The dimension menu is ported from heliosweb-dev/tests/dimension-tool.mjs.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

const frames = (page, count = 2) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A box that is the space of its menus, with buttons to open them from.
// __menu(anchorId, items, options) opens a menu and records what it announces and what its items ran.
const desk = (attributes = '{}') => `({ lib, el }) => {
  const box = el('div', { id: 'desk', style: { position: 'relative', inlineSize: '700px', blockSize: '420px', overflow: 'hidden' }, ...(${attributes}) });
  lib.provide(box, 'overlay', new lib.OverlayLayer({ host: box }));
  window.__desk = box;
  window.__el = el;
  window.__log = [];
  for (const [id, left] of [['tool', 20], ['next', 140], ['far', 420]]) {
    // A tab stop of its own: Safari's Tab skips a plain button.
    box.append(el('button', { id, type: 'button', text: id, tabIndex: 0, style: { position: 'absolute', insetBlockStart: '20px', insetInlineStart: left + 'px', inlineSize: '80px', blockSize: '26px', padding: '0' } }));
  }
  window.__ran = (id) => () => { window.__log.push('run:' + id); };
  window.__menu = (anchorId, items, options = {}) => {
    const menu = lib.HeliosMenu.open(document.getElementById(anchorId), items, options);
    menu.addEventListener('helios-select', (event) => window.__log.push('select:' + event.detail.id + ':' + event.detail.checked));
    menu.addEventListener('helios-close', (event) => { if (event.target === menu) window.__log.push('close:' + event.detail.reason); });
    window.__last = menu;
    return menu;
  };
  window.__dimensions = (current = '2d') => window.__menu('tool', [
    { id: '2d', label: '2D', type: 'radio', checked: current === '2d', run: window.__ran('2d') },
    { id: '3d', label: '3D', type: 'radio', checked: current === '3d', run: window.__ran('3d') },
  ], { label: 'Dimensions', orientation: 'horizontal', placement: 'end' });
  window.__document = () => window.__menu('tool', [
    { id: 'rename', label: 'Rename…', icon: 'attributes', hint: 'F2', run: window.__ran('rename') },
    { id: 'duplicate', label: 'Duplicate', run: window.__ran('duplicate') },
    { type: 'separator' },
    { type: 'heading', label: 'More' },
    { id: 'locked', label: 'Reveal', disabled: true, run: window.__ran('locked') },
    { id: 'export', label: 'Export', items: [
      { id: 'png', label: 'Picture…', run: window.__ran('png') },
      { id: 'json', label: 'Workspace file…', run: window.__ran('json') },
    ] },
    { id: 'remove', label: 'Remove', danger: true, run: window.__ran('remove') },
  ], { label: 'Document' });
  return box;
}`;

const log = (page) => page.evaluate(() => window.__log.splice(0));
const focused = (page) => page.evaluate(() => {
  const active = document.activeElement;
  return active?.closest?.('.helios-menu-item')?.label ?? active?.id ?? active?.localName ?? null;
});

test.describe('menu', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 900, height: 700 });
  });
  test.afterEach(() => watch.assertClean());

  test('windows-menu-01, -03 and -04: the dimension menu shows two radio items, focuses the checked one, Escape changes nothing and a choice runs once', async ({ page }) => {
    await mountCustom(page, desk());
    const tool = page.locator('#tool');
    await tool.focus();
    await page.evaluate(() => { window.__dimensions(); });
    await frames(page);

    // 01: two radio items, the current one checked; the trigger says what it opened.
    const menu = page.getByRole('menu', { name: 'Dimensions' });
    await expect(menu).toBeVisible();
    await expect(menu).toHaveAttribute('aria-orientation', 'horizontal');
    const items = menu.getByRole('menuitemradio');
    await expect(items).toHaveCount(2);
    expect(await items.evaluateAll((list) => list.map((item) => [item.textContent.trim(), item.getAttribute('aria-checked')]))).toEqual([['2D', 'true'], ['3D', 'false']]);
    await expect(tool).toHaveAttribute('aria-expanded', 'true');
    await expect(tool).toHaveAttribute('aria-haspopup', 'menu');
    expect(await tool.getAttribute('aria-controls')).toBe(await menu.getAttribute('id'));
    // The items lie in a row beside the tool.
    const boxes = await page.evaluate(() => {
      const rect = (element) => { const box = element.getBoundingClientRect(); return [Math.round(box.left), Math.round(box.top), Math.round(box.right), Math.round(box.bottom)]; };
      return { tool: rect(document.getElementById('tool')), menu: rect(window.__last), items: window.__last.itemElements.map(rect) };
    });
    expect(boxes.menu[0]).toBe(boxes.tool[2] + 4);
    // Level with the tool (windows-menu-02): the row of items is centred on it.
    expect(Math.abs((boxes.menu[1] + boxes.menu[3]) - (boxes.tool[1] + boxes.tool[3]))).toBeLessThanOrEqual(1);
    expect(Math.abs((boxes.items[0][1] + boxes.items[0][3]) - (boxes.tool[1] + boxes.tool[3]))).toBeLessThanOrEqual(1);
    expect(boxes.items[0][1]).toBe(boxes.items[1][1]);
    expect(boxes.items[1][0]).toBeGreaterThan(boxes.items[0][2]);
    // A square each, as a tool is.
    expect(boxes.items[0][2] - boxes.items[0][0]).toBeGreaterThanOrEqual(boxes.items[0][3] - boxes.items[0][1]);

    // 03: focus is on the checked item; an arrow moves to the other, and around; Escape closes and changes nothing.
    expect(await focused(page)).toBe('2D');
    await page.keyboard.press('ArrowRight');
    expect(await focused(page)).toBe('3D');
    await page.keyboard.press('ArrowRight');
    expect(await focused(page)).toBe('2D');
    await page.keyboard.press('ArrowLeft');
    expect(await focused(page)).toBe('3D');
    // The keys of a column do nothing in a row.
    await page.keyboard.press('ArrowDown');
    expect(await focused(page)).toBe('3D');
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(tool).toBeFocused();
    await expect(tool).toHaveAttribute('aria-expanded', 'false');
    expect(await log(page)).toEqual(['close:escape']);

    // 04: choosing an item closes the menu and runs it once.
    await page.evaluate(() => { window.__dimensions(); });
    await frames(page);
    await menu.getByRole('menuitemradio', { name: '3D' }).click();
    await expect(menu).toHaveCount(0);
    expect(await log(page)).toEqual(['close:select', 'select:3d:true', 'run:3d']);
    await expect(tool).toBeFocused();
    // Opened on the other choice, focus starts there.
    await page.evaluate(() => { window.__dimensions('3d'); });
    await frames(page);
    expect(await focused(page)).toBe('3D');
    await page.keyboard.press('Enter');
    await expect(menu).toHaveCount(0);
    expect(await log(page)).toEqual(['close:select', 'select:3d:true', 'run:3d']);
  });

  test('the keyboard in a column: arrows wrap and skip what cannot be chosen, Home and End, Enter and Space, and Tab closes and moves on', async ({ page }) => {
    await mountCustom(page, desk());
    await page.locator('#tool').focus();
    await page.evaluate(() => { window.__document(); });
    await frames(page);
    const menu = page.getByRole('menu', { name: 'Document' });
    // Roles: plain items, a separator, and a heading that is not an item.
    await expect(menu.getByRole('menuitem')).toHaveCount(5);
    await expect(menu.getByRole('separator')).toHaveCount(1);
    await expect(menu.getByRole('menuitem', { name: 'Reveal' })).toHaveAttribute('aria-disabled', 'true');
    await expect(menu.getByRole('menuitem', { name: 'Export' })).toHaveAttribute('aria-haspopup', 'menu');
    // The hint is part of the row; the item is named by its label and hint.
    await expect(menu.getByRole('menuitem', { name: 'Rename… F2' })).toBeVisible();

    expect(await focused(page)).toBe('Rename…');
    const walk = [];
    for (const key of ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'ArrowUp', 'End', 'Home', 'ArrowRight']) {
      await page.keyboard.press(key);
      walk.push(await focused(page));
    }
    // The separator, the heading and the disabled item are skipped; the last leads to the first and back.
    expect(walk).toEqual(['Duplicate', 'Export', 'Remove', 'Rename…', 'Remove', 'Export', 'Duplicate', 'Rename…', 'Remove', 'Rename…', 'Rename…']);

    // Space activates.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect(menu).toHaveCount(0);
    expect(await log(page)).toEqual(['close:select', 'select:duplicate:false', 'run:duplicate']);

    // A disabled item is not run by a press.
    await page.evaluate(() => { window.__document(); });
    await frames(page);
    await menu.getByRole('menuitem', { name: 'Reveal' }).click({ force: true });
    await expect(menu).toBeVisible();
    expect(await log(page)).toEqual([]);

    // Tab closes the menu and moves on from the trigger.
    await page.keyboard.press('Tab');
    await expect(menu).toHaveCount(0);
    await expect(page.locator('#next')).toBeFocused();
    expect(await log(page)).toEqual(['close:tab']);
  });

  test('windows-menu-08: a menu taller than its space scrolls with the keyboard: the item a key moved focus to is in view, and the page does not scroll', async ({ page }) => {
    await mountCustom(page, desk());
    await page.evaluate(() => {
      window.__menu('tool', Array.from({ length: 40 }, (unused, index) => ({ id: `item-${index}`, label: index === 30 ? 'Zebra' : `Item ${index + 1}` })), { label: 'Long' });
    });
    await frames(page);
    // Where the item in focus is in the menu, and how far the menu and the page are scrolled.
    const read = () => page.evaluate(() => {
      const menu = document.querySelector('.helios-menu[role="menu"]');
      const box = menu.getBoundingClientRect();
      const item = document.activeElement.closest('helios-menu-item').getBoundingClientRect();
      const [top, bottom] = [box.top + menu.clientTop, box.top + menu.clientTop + menu.clientHeight];
      return {
        label: document.activeElement.textContent.trim(),
        inView: item.top >= top - 0.5 && item.bottom <= bottom + 0.5,
        scrolled: Math.round(menu.scrollTop),
        most: menu.scrollHeight - menu.clientHeight,
        page: [window.scrollX, window.scrollY, document.scrollingElement.scrollTop],
      };
    });
    const first = await read();
    expect(first).toMatchObject({ label: 'Item 1', inView: true, scrolled: 0, page: [0, 0, 0] });
    expect(first.most).toBeGreaterThan(100);
    await page.keyboard.press('End');
    const last = await read();
    expect(last).toMatchObject({ label: 'Item 40', inView: true, page: [0, 0, 0] });
    expect(last.scrolled).toBeGreaterThan(100);
    await page.keyboard.press('Home');
    expect(await read()).toMatchObject({ label: 'Item 1', inView: true, scrolled: 0, page: [0, 0, 0] });
    // Step by step every item is in view when it has focus, and the menu scrolls no further than it must.
    let before = 0;
    for (let step = 0; step < 39; step += 1) {
      await page.keyboard.press('ArrowDown');
      const now = await read();
      expect(now.inView, now.label).toBe(true);
      expect(now.scrolled, now.label).toBeGreaterThanOrEqual(before);
      expect(now.scrolled - before, now.label).toBeLessThanOrEqual(40);
      before = now.scrolled;
    }
    // Past the end the arrow wraps to the first item, which is in view again; a letter shows its item too.
    await page.keyboard.press('ArrowDown');
    expect(await read()).toMatchObject({ label: 'Item 1', inView: true, scrolled: 0 });
    await page.keyboard.press('z');
    expect(await read()).toMatchObject({ label: 'Zebra', inView: true, page: [0, 0, 0] });
    await page.keyboard.press('ArrowUp');
    expect(await read()).toMatchObject({ label: 'Item 30', inView: true });
  });

  test('a submenu: the arrow opens it and leaves it, Escape closes it alone, and a choice in it closes every menu', async ({ page }) => {
    await mountCustom(page, desk());
    await page.locator('#tool').focus();
    await page.evaluate(() => { window.__document(); });
    await frames(page);
    const root = page.getByRole('menu', { name: 'Document' });
    const sub = page.getByRole('menu', { name: 'Export' });
    const exportItem = root.getByRole('menuitem', { name: 'Export' });
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowUp');
    expect(await focused(page)).toBe('Export');
    // ArrowRight opens it beside the item, and focus is on its first item.
    await page.keyboard.press('ArrowRight');
    await expect(sub).toBeVisible();
    await frames(page);
    expect(await focused(page)).toBe('Picture…');
    await expect(exportItem).toHaveAttribute('aria-expanded', 'true');
    const boxes = await page.evaluate(() => {
      const item = window.__last.itemElements.find((candidate) => candidate.itemId === 'export').getBoundingClientRect();
      const child = [...document.querySelectorAll('.helios-menu')].at(-1).getBoundingClientRect();
      return { gap: Math.round(child.left - item.right), level: Math.abs(Math.round(child.top - item.top)) };
    });
    expect(boxes).toEqual({ gap: 2, level: 0 });
    // Keys in the submenu are its own.
    await page.keyboard.press('ArrowDown');
    expect(await focused(page)).toBe('Workspace file…');
    // ArrowLeft leaves it: focus is back on the item it opened from.
    await page.keyboard.press('ArrowLeft');
    await expect(sub).toHaveCount(0);
    await expect(root).toBeVisible();
    expect(await focused(page)).toBe('Export');
    await expect(exportItem).toHaveAttribute('aria-expanded', 'false');
    // Enter opens it too; Escape closes the submenu only.
    await page.keyboard.press('Enter');
    await expect(sub).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sub).toHaveCount(0);
    await expect(root).toBeVisible();
    expect(await focused(page)).toBe('Export');
    expect(await log(page)).toEqual([]);
    // A press opens it; a choice in it closes both, announced on the menu that was opened first.
    await exportItem.click();
    await expect(sub).toBeVisible();
    await sub.getByRole('menuitem', { name: 'Workspace file…' }).click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    expect(await log(page)).toEqual(['close:select', 'select:json:false', 'run:json']);
    await expect(page.locator('#tool')).toBeFocused();
  });
});
