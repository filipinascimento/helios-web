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

  test('a choice that takes time: the menu closes at once and the trigger is busy until the work is done', async ({ page }) => {
    await mountCustom(page, desk());
    await page.evaluate(() => {
      window.__menu('tool', [{ id: 'slow', label: 'Slow', run: () => new Promise((resolve) => { window.__finish = resolve; }) }]);
    });
    await frames(page);
    await page.getByRole('menuitem', { name: 'Slow' }).click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.locator('#tool')).toHaveAttribute('aria-busy', 'true');
    await page.evaluate(() => window.__finish());
    await expect(page.locator('#tool')).not.toHaveAttribute('aria-busy', 'true');
    expect(await page.locator('#tool').getAttribute('aria-busy')).toBeNull();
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

  test('windows-menu-05: a letter moves to the next item that starts with it; disabled items are skipped', async ({ page }) => {
    await mountCustom(page, desk());
    await page.evaluate(() => {
      window.__menu('tool', [
        { id: 'a', label: 'Rename' },
        { id: 'b', label: 'Remove' },
        { id: 'c', label: 'Reveal', disabled: true },
        { id: 'd', label: 'Duplicate' },
        { id: 'e', label: 'reset' },
      ], { label: 'Letters' });
    });
    await frames(page);
    const seen = [];
    for (const key of ['r', 'r', 'r', 'd', 'R', 'x']) {
      await page.keyboard.press(key);
      seen.push(await focused(page));
    }
    // A capital is the letter; a letter no item starts with moves nothing.
    expect(seen).toEqual(['Remove', 'reset', 'Rename', 'Duplicate', 'reset', 'reset']);
    await expect(page.getByRole('menu')).toBeVisible();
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

  test('check boxes and radio groups: a kept menu shows the new state, groups are separate, and the event tells the state', async ({ page }) => {
    await mountCustom(page, desk());
    await page.evaluate(() => {
      window.__menu('tool', [
        { id: 'all', label: 'All nodes', type: 'radio', group: 'labels' },
        { id: 'selected', label: 'Selected only', type: 'radio', group: 'labels', checked: true },
        { id: 'small', label: 'Small', type: 'radio', group: 'size', checked: true },
        { id: 'legend', label: 'Legend', type: 'checkbox', checked: true, keepOpen: true },
        { id: 'density', label: 'Density', type: 'checkbox' },
      ], { label: 'View' });
    });
    await frames(page);
    const menu = page.getByRole('menu', { name: 'View' });
    const checks = () => page.evaluate(() => Object.fromEntries(window.__last.itemElements.map((item) => [item.itemId, item.checked])));
    const marked = () => page.evaluate(() => window.__last.itemElements.map((item) => item.focusTarget.getAttribute('aria-checked')).join(' '));
    // Focus starts on the checked radio item.
    expect(await focused(page)).toBe('Selected only');
    // A kept check box: the menu stays, the state turns, each press announces it.
    await menu.getByRole('menuitemcheckbox', { name: 'Legend' }).click();
    await menu.getByRole('menuitemcheckbox', { name: 'Legend' }).click();
    await menu.getByRole('menuitemcheckbox', { name: 'Legend' }).click();
    await expect(menu).toBeVisible();
    expect(await log(page)).toEqual(['select:legend:false', 'select:legend:true', 'select:legend:false']);
    expect(await checks()).toEqual({ all: false, selected: true, small: true, legend: false, density: false });
    expect(await marked()).toBe('false true true false false');
    // The mark of a checked item is drawn, the others keep its room.
    expect(await page.evaluate(() => window.__last.itemElements.map((item) => [...item.querySelectorAll('.helios-menu-item__check, .helios-menu-item__dot')].filter((mark) => mark.getClientRects().length).length))).toEqual([0, 1, 1, 0, 0]);
    // A radio item unchecks the others of its group only, and closes the menu.
    await menu.getByRole('menuitemradio', { name: 'All nodes' }).click();
    await expect(menu).toHaveCount(0);
    expect(await log(page)).toEqual(['close:select', 'select:all:true']);
    expect(await checks()).toEqual({ all: true, selected: false, small: true, legend: false, density: false });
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

  test('right to left: the arrows of a row and of a submenu are mirrored', async ({ page }) => {
    await mountCustom(page, desk(`{ dir: 'rtl' }`));
    await page.evaluate(() => { window.__dimensions(); });
    await frames(page);
    expect(await focused(page)).toBe('2D');
    await page.keyboard.press('ArrowLeft');
    expect(await focused(page)).toBe('3D');
    await page.keyboard.press('ArrowRight');
    expect(await focused(page)).toBe('2D');
    await page.keyboard.press('Escape');
    await page.evaluate(() => { window.__menu('tool', [{ id: 'export', label: 'Export', items: [{ id: 'png', label: 'Picture' }] }], { label: 'Document' }); });
    await frames(page);
    await page.keyboard.press('ArrowLeft');
    const sub = page.getByRole('menu', { name: 'Export' });
    await expect(sub).toBeVisible();
    // The submenu opens towards the end, which is the left.
    expect(await page.evaluate(() => {
      const item = window.__last.itemElements[0].getBoundingClientRect();
      const child = [...document.querySelectorAll('.helios-menu')].at(-1).getBoundingClientRect();
      return Math.round(item.left - child.right);
    })).toBe(2);
    await page.keyboard.press('ArrowRight');
    await expect(sub).toHaveCount(0);
  });

  test('windows-menu-06: a menu of links only is navigation, with links that open in a new tab and keep their place in the tab order', async ({ page }) => {
    await mountCustom(page, desk());
    await page.evaluate(() => {
      window.__menu('tool', [
        { label: 'Documentation', href: 'https://example.org/docs' },
        { label: 'Source', href: 'https://example.org/source', target: '_self' },
        { type: 'separator' },
        { label: 'Offline', href: 'https://example.org/offline', disabled: true },
      ], { label: 'Links' });
      // The test follows no link.
      window.__last.addEventListener('click', (event) => event.preventDefault());
    });
    await frames(page);
    const nav = page.getByRole('navigation', { name: 'Links' });
    await expect(nav).toBeVisible();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect(page.getByRole('menuitem')).toHaveCount(0);
    // What opens a list of links promises no menu: it is a button that shows and hides what it controls.
    const anchorSays = () => page.locator('#tool').evaluate((button) => [button.getAttribute('aria-haspopup'), button.getAttribute('aria-expanded'), button.getAttribute('aria-controls')]);
    expect(await anchorSays()).toEqual([null, 'true', await nav.getAttribute('id')]);
    const links = await nav.locator('a').evaluateAll((list) => list.map((link) => [link.textContent.trim(), link.getAttribute('href'), link.getAttribute('target'), link.getAttribute('rel'), link.getAttribute('role'), link.getAttribute('tabindex'), link.getAttribute('aria-disabled')]));
    expect(links).toEqual([
      ['Documentation', 'https://example.org/docs', '_blank', 'noopener', null, null, null],
      ['Source', 'https://example.org/source', '_self', 'noopener', null, null, null],
      ['Offline', null, '_blank', 'noopener', null, null, 'true'],
    ]);
    // Focus starts on the first link; arrows and Tab both move between the links.
    expect(await focused(page)).toBe('Documentation');
    await page.keyboard.press('ArrowDown');
    expect(await focused(page)).toBe('Source');
    await page.keyboard.press('ArrowDown');
    expect(await focused(page)).toBe('Documentation');
    await expect(nav).toBeVisible();
    // Following a link closes the list.
    await nav.getByRole('link', { name: 'Source' }).click();
    await expect(nav).toHaveCount(0);
    expect(await log(page)).toEqual(['close:select', 'select::false']);
    expect(await anchorSays()).toEqual([null, 'false', null]);

    // A mixed menu is a menu: its link is an item of it.
    await page.evaluate(() => {
      window.__menu('tool', [{ id: 'about', label: 'About' }, { id: 'docs', label: 'Documentation', href: 'https://example.org/docs' }], { label: 'Help' });
      window.__last.addEventListener('click', (event) => event.preventDefault());
    });
    await frames(page);
    const menu = page.getByRole('menu', { name: 'Help' });
    await expect(menu.getByRole('menuitem')).toHaveCount(2);
    // A menu, and its button says so. The word follows the items: with the action gone it is a list of links again,
    // and with a word of its own the button keeps it.
    expect((await anchorSays())[0]).toBe('menu');
    expect(await page.evaluate(async () => {
      const menu = window.__last;
      const tool = document.getElementById('tool');
      const mixed = menu.items;
      menu.items = mixed.filter((item) => item.href);
      await menu.updateComplete;
      const links = [menu.getAttribute('role'), tool.getAttribute('aria-haspopup')];
      menu.items = mixed;
      await menu.updateComplete;
      const back = [menu.getAttribute('role'), tool.getAttribute('aria-haspopup')];
      return { links, back };
    })).toEqual({ links: ['navigation', null], back: ['menu', 'menu'] });
    await menu.getByRole('menuitem', { name: 'About' }).focus();
    expect(await menu.locator('a').evaluate((link) => [link.getAttribute('role'), link.tabIndex, link.parentNode.getAttribute('role')])).toEqual(['menuitem', -1, 'none']);
    // Space follows a link as Enter does.
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Space');
    await expect(menu).toHaveCount(0);
    expect(await log(page)).toEqual(['close:select', 'select:docs:false']);

    // The word a menu left on its button does not outlive what the button opens: the same button then shows a list
    // of links, and promises no menu. A button that says itself what it opens keeps its word, whatever opens.
    expect(await page.evaluate(async () => {
      const tool = document.getElementById('tool');
      const left = tool.getAttribute('aria-haspopup');
      const list = window.__menu('tool', [{ label: 'Documentation', href: 'https://example.org/docs' }], { label: 'More links', focusOnOpen: false });
      await list.updateComplete;
      const again = [list.getAttribute('role'), tool.getAttribute('aria-haspopup')];
      list.close('api');
      const next = document.getElementById('next');
      next.setAttribute('aria-haspopup', 'true');
      const other = window.__menu('next', [{ label: 'Documentation', href: 'https://example.org/docs' }], { label: 'More links', focusOnOpen: false });
      await other.updateComplete;
      const own = [other.getAttribute('role'), next.getAttribute('aria-haspopup')];
      other.close('api');
      return { left, again, own };
    })).toEqual({ left: 'menu', again: ['navigation', null], own: ['navigation', 'true'] });
  });

  test('items written in the page, items that change while the menu is open, the pointer, and the measures', async ({ page }) => {
    await mountCustom(page, desk());
    const result = await page.evaluate(async () => {
      const { lib } = window.__ui;
      const el = window.__el;
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const out = {};
      // Written in the page: the children are the items.
      const declared = el(lib.HeliosMenu, { id: 'declared', anchor: 'far', label: 'Declared' },
        el(lib.HeliosMenuItem, { itemId: 'one', label: 'One' }),
        el(lib.HeliosMenuItem, { type: 'separator' }),
        el(lib.HeliosMenuItem, { itemId: 'two', label: 'Two', danger: true }));
      window.__desk.append(declared);
      const chosen = [];
      declared.addEventListener('helios-select', (event) => chosen.push([event.detail.id, event.detail.item === declared.itemElements[2]]));
      await frame();
      out.closed = [declared.opened, declared.getClientRects().length, declared.itemElements.length, declared.parentNode.id];
      await declared.open();
      await frame();
      out.open = [declared.opened, declared.parentNode.className, document.activeElement.label, declared.getAttribute('role')];
      declared.choose('two');
      await frame();
      out.chose = [chosen, declared.opened, declared.parentNode.id];

      // Items that change while it is open: the elements are kept.
      const menu = window.__menu('tool', [{ id: 'a', label: 'Alpha' }, { id: 'b', label: 'Beta' }, { id: 'c', label: 'Gamma' }], { label: 'Changing' });
      await frame();
      const before = menu.itemElements;
      menu.items = [{ id: 'a', label: 'Alpha 2', icon: 'pin' }, { id: 'z', label: 'Zeta', type: 'checkbox', checked: true }];
      await frame();
      const after = menu.itemElements;
      out.patched = [after.length, after[0] === before[0], after[1] === before[1], before[2].isConnected, after.map((item) => `${item.label}|${item.type}|${item.focusTarget.getAttribute('role')}|${item.focusTarget.getAttribute('aria-checked')}`)];
      out.icon = [after[0].querySelector('.helios-menu-item__icon').getClientRects().length, after[1].querySelector('.helios-menu-item__icon').getClientRects().length];

      // The measures of the specification.
      const style = getComputedStyle(menu);
      const list = getComputedStyle(menu.querySelector('.helios-menu__list'));
      const item = getComputedStyle(after[0]);
      out.measures = {
        minWidth: style.minInlineSize,
        radius: style.borderTopLeftRadius,
        padding: list.paddingTop,
        itemHeight: Math.round(after[0].getBoundingClientRect().height),
        itemPadding: item.paddingLeft,
        itemRadius: item.borderTopLeftRadius,
        gap: item.columnGap,
        icon: Math.round(after[0].querySelector('.helios-menu-item__icon').getBoundingClientRect().width),
        width: Math.round(menu.getBoundingClientRect().width),
      };
      menu.close();
      return out;
    });
    expect(result.closed).toEqual([false, 0, 3, 'desk']);
    expect(result.open).toEqual([true, 'helios-overlay-layer', 'One', 'menu']);
    expect(result.chose).toEqual([[['two', true]], false, 'desk']);
    expect(result.patched).toEqual([2, true, true, false, ['Alpha 2|item|menuitem|null', 'Zeta|checkbox|menuitemcheckbox|true']]);
    expect(result.icon).toEqual([1, 0]);
    expect(result.measures).toEqual({ minWidth: '165px', radius: '7px', padding: '4px', itemHeight: 26, itemPadding: '8px', itemRadius: '4px', gap: '8px', icon: 15, width: 165 });

    // Nothing stands between the menu and its items for a reader: the element that lays the items out has no role,
    // and when the items do not fit it is the menu that scrolls, not that element.
    const long = await page.evaluate(async () => {
      const menu = window.__menu('tool', Array.from({ length: 40 }, (unused, index) => ({ id: `item-${index}`, label: `Item ${index + 1}` })), { label: 'Long' });
      await menu.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const list = menu.querySelector('.helios-menu__list');
      const desk = window.__desk.getBoundingClientRect();
      const box = menu.getBoundingClientRect();
      const scrolls = (element) => element.scrollHeight > element.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(element).overflowY);
      menu.scrollTop = menu.scrollHeight;
      const out = {
        list: [list.getAttribute('role'), list.parentElement === menu, [...list.children].every((child) => child.localName === 'helios-menu-item'), scrolls(list), getComputedStyle(list).overflowY],
        menu: [menu.getAttribute('role'), scrolls(menu), box.height <= desk.height - 16 + 0.5, menu.scrollTop > 0],
      };
      menu.close('api');
      return out;
    });
    expect(long).toEqual({ list: ['none', true, true, false, 'visible'], menu: ['menu', true, true, true] });
    await page.evaluate(() => { window.__log.length = 0; });

    // The item under the pointer has focus: one highlight for the pointer and the keyboard.
    await page.evaluate(() => { window.__document(); });
    await frames(page);
    const menu = page.getByRole('menu', { name: 'Document' });
    await menu.getByRole('menuitem', { name: 'Remove' }).hover();
    expect(await focused(page)).toBe('Remove');
    await page.keyboard.press('ArrowUp');
    expect(await focused(page)).toBe('Export');
    // A disabled item under the pointer takes no focus.
    await menu.getByRole('menuitem', { name: 'Reveal' }).hover({ force: true });
    expect(await focused(page)).toBe('Export');
    // A press outside closes it.
    await page.locator('#far').click();
    await expect(menu).toHaveCount(0);
  });

  test('HeliosMenu.open takes content as a popover does: its menu item elements are the items', async ({ page }) => {
    await mountCustom(page, desk());
    const result = await page.evaluate(async () => {
      const { lib } = window.__ui;
      const el = window.__el;
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const one = el(lib.HeliosMenuItem, { itemId: 'one', label: 'One', run: window.__ran('one') });
      const two = el(lib.HeliosMenuItem, { itemId: 'two', label: 'Two', run: window.__ran('two') });
      const single = lib.HeliosMenu.open(document.getElementById('next'), el(lib.HeliosMenuItem, { itemId: 'only', label: 'Only' }), { label: 'Single' });
      await frame();
      const out = { single: [single instanceof lib.HeliosMenu, single.items, single.itemElements.map((item) => item.itemId)] };
      single.close();
      const menu = window.__menu('tool', [one, two], { label: 'Content' });
      await frame();
      out.open = [menu instanceof lib.HeliosMenu, menu.items, menu.itemElements[0] === one, menu.itemElements[1] === two, menu.getAttribute('role'), document.activeElement.closest('.helios-menu-item') === one];
      return out;
    });
    expect(result.single).toEqual([true, null, ['only']]);
    expect(result.open).toEqual([true, null, true, true, 'menu', true]);
    const menu = page.getByRole('menu', { name: 'Content' });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(menu).toHaveCount(0);
    expect(await log(page)).toEqual(['close:select', 'select:two:false', 'run:two']);
    // Made by open(), it leaves the page when it closes.
    expect(await page.evaluate(() => document.querySelectorAll('.helios-menu').length)).toBe(0);
  });

  test('a subclass of the menu opens its submenus as its own class', async ({ page }) => {
    await mountCustom(page, desk());
    const result = await page.evaluate(async () => {
      const { lib } = window.__ui;
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      class LabMenu extends lib.HeliosMenu {
        static tag = 'lab-menu';
      }
      lib.defineElement(LabMenu);
      const menu = LabMenu.open(document.getElementById('tool'), [{ id: 'more', label: 'More', items: [{ id: 'deep', label: 'Deep' }] }], { label: 'Lab' });
      const chosen = [];
      menu.addEventListener('helios-select', (event) => chosen.push(event.detail.id));
      await frame();
      menu.choose('more');
      await frame();
      const child = [...document.querySelectorAll('.helios-menu')].at(-1);
      const out = [menu instanceof LabMenu, child !== menu, child instanceof LabMenu, child.parentMenu === menu, menu.parentMenu, child.classList.contains('helios-popover')];
      child.choose('deep');
      await frame();
      return { out, chosen, left: document.querySelectorAll('.helios-menu').length };
    });
    expect(result).toEqual({ out: [true, true, true, true, null, true], chosen: ['deep'], left: 0 });
  });

  test('windows-menu-07: an item with a command shows the command\'s label and shortcut, is disabled while the command is, and runs it', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, ({ lib, el, scope }) => {
      const box = el('div', { id: 'desk', style: { position: 'relative', inlineSize: '700px', blockSize: '420px', overflow: 'hidden' } });
      lib.provide(box, 'overlay', new lib.OverlayLayer({ host: box }));
      box.append(el('button', { id: 'tool', type: 'button', text: 'tool', tabIndex: 0, style: { position: 'absolute', insetBlockStart: '20px', insetInlineStart: '20px' } }));
      const commands = new lib.CommandCollection();
      const state = { canSave: true, ran: [], failed: [] };
      commands.register({ id: 'lab.save', label: 'Save a snapshot', shortcut: 'Mod+Shift+S', enabled: () => state.canSave, run: (argument) => { state.ran.push(['lab.save', argument?.type ?? argument]); } });
      commands.register({ id: 'lab.fit', label: 'Fit everything', run: (argument) => { state.ran.push(['lab.fit', argument]); } });
      commands.register({ id: 'lab.broken', label: 'Break', run: () => { throw new Error('It broke'); } });
      commands.onError((error, spec) => state.failed.push([spec.id, error.message]));
      scope.commands = commands;
      scope.shortcuts = new lib.Shortcuts({ commands, apple: false });
      Object.assign(window, { __commands: commands, __state: state, __lib: lib });
      window.__open = () => {
        window.__picked = [];
        const menu = lib.HeliosMenu.open(document.getElementById('tool'), [
          { command: 'lab.save', icon: 'save' },
          { command: 'lab.fit', label: 'Fit', hint: 'F', argument: { padding: 12 } },
          { id: 'plain', label: 'Plain', run: () => state.ran.push(['plain']) },
          { command: 'lab.missing', label: 'Not here' },
          { command: 'lab.broken' },
        ], { label: 'Lab' });
        menu.addEventListener('helios-select', (event) => window.__picked.push(event.detail.id));
        window.__last = menu;
      };
      return box;
    });
    const rows = () => page.evaluate(() => window.__last.itemElements.map((item) => [item.itemId, item.label, item.hint, item.icon, item.disabled]));
    await page.evaluate(() => window.__open());
    await frames(page);
    expect(await rows()).toEqual([
      ['lab.save', 'Save a snapshot', 'Ctrl+Shift+S', 'save', false],
      ['lab.fit', 'Fit', 'F', '', false],
      ['plain', 'Plain', '', '', false],
      ['lab.missing', 'Not here', '', '', true],
      ['lab.broken', 'Break', '', '', false],
    ]);
    await expect(page.getByRole('menuitem', { name: 'Save a snapshot' })).toContainText('Ctrl+Shift+S');
    // The command cannot run: the item of the open menu is disabled, with the same element, and enabled again after.
    expect(await page.evaluate(async () => {
      const item = window.__last.itemElements[0];
      window.__state.canSave = false;
      window.__commands.refresh();
      await window.__last.updateComplete;
      const off = [window.__last.itemElements[0] === item, item.disabled, item.focusTarget.getAttribute('aria-disabled')];
      window.__last.choose('lab.save');
      const stillOpen = window.__last.opened;
      window.__state.canSave = true;
      window.__commands.refresh();
      await window.__last.updateComplete;
      return { off, stillOpen, ran: window.__state.ran.length, on: item.disabled };
    })).toEqual({ off: [true, true, 'true'], stillOpen: true, ran: 0, on: false });

    // A choice runs the command with the event of the choice, or with the item's argument.
    await page.getByRole('menuitem', { name: 'Save a snapshot' }).click();
    await expect(page.locator('.helios-menu')).toHaveCount(0);
    await page.evaluate(() => window.__open());
    await frames(page);
    await page.getByRole('menuitem', { name: 'Fit' }).click();
    await expect.poll(() => page.evaluate(() => window.__state.ran)).toEqual([['lab.save', 'click'], ['lab.fit', { padding: 12 }]]);
    expect(await page.evaluate(() => window.__picked)).toEqual(['lab.fit']);
    // A command that throws tells who listens for errors; the page has no unhandled rejection.
    await page.evaluate(() => window.__open());
    await frames(page);
    await page.getByRole('menuitem', { name: 'Break' }).click();
    await expect.poll(() => page.evaluate(() => window.__state.failed)).toEqual([['lab.broken', 'It broke']]);

    // A platform of Apple shows the key as its keyboards do (bars-commands-05, in a menu).
    await page.evaluate(async () => {
      const { __lib: lib, __commands: commands } = window;
      document.querySelector('helios-scope').shortcuts = new lib.Shortcuts({ commands, apple: true });
      window.__open();
      await window.__last.updateComplete;
    });
    await frames(page);
    expect((await rows())[0]).toEqual(['lab.save', 'Save a snapshot', '⇧⌘S', 'save', false]);
    await page.keyboard.press('Escape');
    // A menu outside a scope with commands: the item is there and cannot be chosen.
    expect(await page.evaluate(async () => {
      const { __lib: lib } = window;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'alone';
      document.body.append(button);
      const menu = lib.HeliosMenu.open(button, [{ command: 'lab.save', label: 'Save' }]);
      await menu.updateComplete;
      const state = [menu.itemElements[0].label, menu.itemElements[0].disabled];
      menu.close();
      button.remove();
      return state;
    })).toEqual(['Save', true]);
    watch.assertClean();
  });
});
