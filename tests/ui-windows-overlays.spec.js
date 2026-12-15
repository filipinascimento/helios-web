// Rules for every overlay: docs/ui/spec/06_windows_and_overlays.md, section 10.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

// A scope with a box and an overlay layer of its own, as a workspace has.
const desk = () => `({ lib, el }) => {
  const box = el('div', { id: 'desk', style: { position: 'relative', inlineSize: '700px', blockSize: '420px', overflow: 'hidden' } });
  lib.provide(box, 'overlay', new lib.OverlayLayer({ host: box }));
  lib.provide(box, 'tooltips', lib.contextOf(box, 'overlay').tooltips);
  lib.contextOf(box, 'overlay').tooltips.delegate(box);
  box.append(el('button', { id: 'opener', type: 'button', text: 'Open', tabIndex: 0 }));
  window.__desk = box;
  window.__el = el;
  window.__log = [];
  return box;
}`;

test.describe('windows: rules for every overlay', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 900, height: 700 });
  });
  test.afterEach(() => watch.assertClean());

  test('windows-all-01: with a tooltip over a menu over a dialog, Escape closes them one at a time, the topmost first', async ({ page }) => {
    await mountCustom(page, desk());
    await page.locator('#opener').focus();
    await page.evaluate(() => {
      const { lib } = window.__ui;
      const el = window.__el;
      const more = el('button', { id: 'more', type: 'button', text: 'More', tabIndex: 0 });
      more.addEventListener('click', () => {
        // A menu written with its items, so that an item carries a tooltip.
        const menu = el(lib.HeliosMenu, { anchor: more, label: 'More' },
          el(lib.HeliosMenuItem, { itemId: 'reveal', label: 'Reveal', attrs: { 'data-helios-tooltip': 'Shows the file in its folder', 'data-helios-tooltip-kind': 'hint' } }),
          el(lib.HeliosMenuItem, { itemId: 'remove', label: 'Remove' }));
        menu.addEventListener('helios-select', (event) => window.__log.push('select:' + event.detail.id));
        menu.addEventListener('helios-close', () => menu.remove());
        more.after(menu);
        menu.open();
        window.__menuElement = menu;
      });
      window.__dialog = lib.HeliosDialog.open(window.__desk, { heading: 'File', body: [el('p', { text: 'A dialog with a menu.' }), more] });
      // The events of what the dialog holds pass through it: the target tells them apart.
      window.__dialog.addEventListener('helios-close', (event) => window.__log.push((event.target === window.__dialog ? 'dialog:' : 'inside:') + event.detail.reason));
    });
    const dialog = page.getByRole('dialog', { name: 'File' });
    await expect(dialog).toBeVisible();
    // The keyboard opens the menu from the button in the dialog.
    await page.locator('#more').focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu', { name: 'More' });
    await expect(menu).toBeVisible();
    // The menu lies in a layer of the dialog, above it, and can be pressed.
    const where = await page.evaluate(() => {
      const menu = window.__menuElement;
      const box = menu.getBoundingClientRect();
      const layer = menu.parentNode;
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + 12);
      return {
        layer: layer.className,
        inDialog: window.__dialog.dialogElement.contains(layer),
        topLayer: layer.matches(':popover-open'),
        hit: menu.contains(hit),
        below: Math.round(box.top - document.getElementById('more').getBoundingClientRect().bottom),
        outerLayer: window.__ui.lib.contextOf(window.__desk, 'overlay').popovers.count,
      };
    });
    expect(where).toEqual({ layer: 'helios-overlay-layer', inDialog: true, topLayer: true, hit: true, below: 4, outerLayer: 0 });
    // Focus on the first item shows its tooltip at once, in the same layer, above the menu.
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip).toHaveText('Shows the file in its folder');
    await expect(tooltip).toBeVisible();
    expect(await page.evaluate(() => {
      const tip = document.querySelector('.helios-tooltip');
      const box = tip.getBoundingClientRect();
      return [tip.parentNode === window.__menuElement.parentNode, document.querySelectorAll('.helios-tooltip').length, getComputedStyle(tip).zIndex > getComputedStyle(window.__menuElement).zIndex, box.width > 0];
    })).toEqual([true, 1, true, true]);

    // Escape: the tooltip only.
    await page.keyboard.press('Escape');
    await expect(tooltip).toHaveCount(0);
    await expect(menu).toBeVisible();
    await expect(dialog).toBeVisible();
    // Escape: the menu only; focus is back on the button in the dialog.
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await expect(page.locator('#more')).toBeFocused();
    // Escape: the dialog; focus is back where it was before the dialog.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('#opener')).toBeFocused();
    expect(await page.evaluate(() => window.__log)).toEqual(['inside:escape', 'dialog:escape']);
  });

  test('a menu in a dialog is pressed with the pointer, and closes with the dialog', async ({ page }) => {
    await mountCustom(page, desk());
    await page.evaluate(() => {
      const { lib } = window.__ui;
      const el = window.__el;
      const more = el('button', { id: 'more', type: 'button', text: 'More' });
      more.addEventListener('click', () => {
        window.__menuElement = lib.HeliosMenu.open(more, [{ id: 'one', label: 'One' }, { id: 'two', label: 'Two' }], { label: 'More' });
        window.__menuElement.addEventListener('helios-select', (event) => window.__log.push('select:' + event.detail.id));
        window.__menuElement.addEventListener('helios-close', (event) => window.__log.push('menu:' + event.detail.reason));
      });
      window.__dialog = lib.HeliosDialog.open(window.__desk, { heading: 'File', body: [more] });
    });
    const dialog = page.getByRole('dialog', { name: 'File' });
    await page.locator('#more').click();
    const menu = page.getByRole('menu', { name: 'More' });
    await menu.getByRole('menuitem', { name: 'Two' }).click();
    await expect(menu).toHaveCount(0);
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => window.__log.splice(0))).toEqual(['menu:select', 'select:two']);
    // A press on the dialog, outside the menu, closes the menu only.
    await page.locator('#more').click();
    await expect(menu).toBeVisible();
    await dialog.getByRole('heading', { name: 'File' }).click();
    await expect(menu).toHaveCount(0);
    await expect(dialog).toBeVisible();
    expect(await page.evaluate(() => window.__log.splice(0))).toEqual(['menu:outside']);
    // The dialog closes: what it opened closes with it, and its layer leaves the top layer.
    await page.locator('#more').click();
    await expect(menu).toBeVisible();
    await page.evaluate(() => window.__dialog.close('api'));
    await expect(dialog).toHaveCount(0);
    await expect(menu).toHaveCount(0);
    expect(await page.evaluate(() => [window.__log.splice(0), document.querySelectorAll(':popover-open').length, document.querySelectorAll('.helios-menu').length])).toEqual([['menu:parent'], 0, 0]);
  });

  test('the tooltip of a control in a dialog is shown above the dialog, by the dialog and not by the scope around it', async ({ page }) => {
    await mountCustom(page, desk());
    await page.evaluate(() => {
      const { lib } = window.__ui;
      const el = window.__el;
      const marked = el('button', { id: 'marked', type: 'button', text: 'Marked', tabIndex: 0, attrs: { 'data-helios-tooltip': 'Written in the page' } });
      window.__dialog = lib.HeliosDialog.open(window.__desk, { heading: 'Tips', body: [marked] });
    });
    const dialog = page.getByRole('dialog', { name: 'Tips' });
    await expect(dialog).toBeVisible();
    const state = () => page.evaluate(() => {
      const outer = window.__ui.lib.contextOf(window.__desk, 'tooltips');
      const tips = [...document.querySelectorAll('.helios-tooltip')];
      const box = tips[0]?.getBoundingClientRect();
      return {
        count: tips.length,
        text: tips[0]?.textContent ?? null,
        inDialog: tips[0] ? window.__dialog.dialogElement.contains(tips[0]) : null,
        painted: box ? document.elementsFromPoint(box.left + box.width / 2, box.top + box.height / 2).length > 0 && box.width > 0 : null,
        outerShows: outer.anchor !== null,
      };
    });
    // The close button of the dialog: its name, shown by the dialog's own layer. Focus comes to it with the
    // keyboard from the control after it: where Tab goes past the two ends of a modal dialog is the browser's
    // matter, and Chrome 158 does not go where Chromium 149 went.
    await page.locator('#marked').focus();
    await page.keyboard.press('Shift+Tab');
    await expect(dialog.getByRole('button', { name: 'Close dialog' })).toBeFocused();
    await expect(page.getByRole('tooltip')).toHaveText('Close dialog');
    expect(await state()).toEqual({ count: 1, text: 'Close dialog', inDialog: true, painted: true, outerShows: false });
    // An element marked in the page, inside the dialog: the same.
    await page.keyboard.press('Tab');
    await expect(page.locator('#marked')).toBeFocused();
    await expect(page.getByRole('tooltip')).toHaveText('Written in the page');
    expect(await state()).toEqual({ count: 1, text: 'Written in the page', inDialog: true, painted: true, outerShows: false });
    // Escape hides the tooltip and leaves the dialog.
    await page.keyboard.press('Escape');
    await expect(page.getByRole('tooltip')).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
});
