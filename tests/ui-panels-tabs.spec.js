// The bar and the tab bar: docs/ui/spec/08_bars_and_tools.md, section 1, and
// docs/ui/spec/05_panels.md, section 4. Ported from heliosweb-dev/tests/adaptive-tabs.mjs.
// The checks that need a panel header (inline layout, docks) are in ui-panels-header.spec.js.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

const mapping = ({ lib, el }) => el(lib.HeliosTabBar, {
  label: 'Mapping & style',
  tabs: [
    { id: 'nodes', label: 'Nodes', icon: 'nodes' },
    { id: 'edges', label: 'Edges', icon: 'edges' },
    { id: 'labels', label: 'Labels', icon: 'labels' },
    { id: 'density', label: 'Density', icon: 'density' },
    { id: 'legends', label: 'Legends', icon: 'legends' },
  ],
});

// The neighbours of a bar in a keyboard walk carry tabindex="0": Safari's Tab
// skips a plain button without one, and the walk is then the same in every engine.

const resize = async (page, width) => {
  await page.evaluate((width) => { window.__ui.frame.style.inlineSize = `${width}px`; }, width);
  await frames(page, 4);
};

const read = (page) => page.evaluate(() => {
  const bar = window.__ui.element;
  const track = bar.trackElement;
  const css = getComputedStyle(track);
  const tabs = [...bar.querySelectorAll('[role="tab"]')].filter((tab) => !tab.hidden);
  const widths = tabs.map((tab) => tab.getBoundingClientRect().width);
  const heights = tabs.map((tab) => tab.getBoundingClientRect().height);
  return {
    compact: bar.compact,
    attribute: bar.hasAttribute('data-icons-only'),
    value: bar.value,
    selected: tabs.filter((tab) => tab.getAttribute('aria-selected') === 'true').map((tab) => tab.dataset.itemId),
    stops: tabs.filter((tab) => tab.tabIndex === 0).map((tab) => tab.dataset.itemId),
    labelsShown: tabs.map((tab) => tab.querySelector('.helios-tab-bar__label').getClientRects().length > 0),
    widths,
    heights,
    glyph: tabs[0]?.querySelector('svg')?.getBoundingClientRect().width ?? 0,
    excess: track.clientWidth - widths.reduce((sum, width) => sum + width, 0) - (parseFloat(css.columnGap) || 0) * (widths.length - 1),
    overflow: track.scrollWidth - track.clientWidth,
    focused: document.activeElement?.dataset?.itemId ?? null,
    hints: [...bar.querySelectorAll(':scope > .helios-scroll-hint')].filter((hint) => !hint.hidden).map((hint) => hint.dataset.edge).sort(),
    titles: bar.querySelectorAll('[title]').length,
  };
});

test.describe('tab bar', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });
  test.afterEach(() => watch.assertClean());

  test('panels-tabs-01, -03, -06: labels at 710 pixels, icons only at 240 and 255, labels again when the bar grows; it never overflows', async ({ page }) => {
    await mountCustom(page, mapping, { width: 710 });
    await frames(page);
    let state = await read(page);
    expect(state.compact).toBe(false);
    expect(state.labelsShown).toEqual([true, true, true, true, true]);
    expect(state.value, 'the first tab is selected').toBe('nodes');
    for (const width of [240, 255]) {
      await resize(page, width);
      state = await read(page);
      expect(state.compact, `icons only at ${width}`).toBe(true);
      expect(state.attribute).toBe(true);
      expect(state.labelsShown).toEqual([false, false, false, false, false]);
      expect(state.overflow, `no overflow at ${width}`).toBeLessThanOrEqual(1);
    }
    // Both directions against the same elements.
    for (const width of [710, 300, 420, 240, 520, 340, 710]) {
      await resize(page, width);
      state = await read(page);
      expect(state.overflow, `no overflow at ${width}`).toBeLessThanOrEqual(1);
      expect(state.hints, `no scroll hints at ${width}`).toEqual([]);
    }
    expect(state.compact).toBe(false);
    expect(state.labelsShown).toEqual([true, true, true, true, true]);
    expect(state.titles, 'bars-bar-05: no title attribute').toBe(0);
  });

  test('panels-tabs-04, -06: a compact tab shows its name in a tooltip; ArrowRight selects the next tab and moves it; Escape removes it; growing removes it', async ({ page }) => {
    await mountCustom(page, mapping, { width: 240 });
    await frames(page);
    const tooltip = page.locator('.helios-tooltip');
    await page.locator('helios-tab-bar [role="tab"]').nth(0).hover();
    await expect(tooltip).toHaveText('Nodes');
    // The keyboard: Tab enters the bar at the selected tab.
    await page.mouse.move(0, 0);
    await page.keyboard.press('Tab');
    expect((await read(page)).focused).toBe('nodes');
    await page.keyboard.press('ArrowRight');
    await expect(tooltip).toHaveText('Edges');
    let state = await read(page);
    expect(state.value).toBe('edges');
    expect(state.selected).toEqual(['edges']);
    expect(state.focused).toBe('edges');
    await page.keyboard.press('Escape');
    await expect(tooltip).toHaveCount(0);
    expect((await read(page)).value, 'Escape changes nothing else').toBe('edges');
    // With labels there is no tooltip.
    await page.keyboard.press('ArrowRight');
    await expect(tooltip).toHaveText('Labels');
    await resize(page, 710);
    await expect(tooltip).toHaveCount(0);
    state = await read(page);
    expect(state.compact).toBe(false);
    expect(await page.evaluate(() => window.__ui.element.querySelectorAll('[data-helios-tooltip]').length)).toBe(0);
  });

  test('panels-tabs-05, bars-bar-02: one tab stop; End and Home move it; the arrows wrap; Tab leaves the bar', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el('div', {},
      el('button', { type: 'button', class: 'before', text: 'Before', attrs: { tabindex: '0' } }),
      el(lib.HeliosTabBar, {
        label: 'Mapping & style',
        tabs: ['nodes', 'edges', 'labels', 'density', 'legends'].map((id) => ({ id, label: id[0].toUpperCase() + id.slice(1), icon: id })),
      }),
      el('button', { type: 'button', class: 'after', text: 'After', attrs: { tabindex: '0' } })), { width: 710 });
    await page.evaluate(() => { window.__ui.element = window.__ui.element.querySelector('helios-tab-bar'); });
    await frames(page);
    expect((await read(page)).stops).toEqual(['nodes']);
    await page.locator('.before').focus();
    await page.keyboard.press('Tab');
    expect((await read(page)).focused).toBe('nodes');
    await page.keyboard.press('End');
    let state = await read(page);
    expect(state.stops).toEqual(['legends']);
    expect(state.value).toBe('legends');
    await page.keyboard.press('ArrowRight');
    state = await read(page);
    expect(state.stops, 'the arrows wrap').toEqual(['nodes']);
    await page.keyboard.press('ArrowLeft');
    expect((await read(page)).stops).toEqual(['legends']);
    await page.keyboard.press('Home');
    expect((await read(page)).stops).toEqual(['nodes']);
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    expect((await read(page)).stops).toEqual(['labels']);
    // Tab leaves the bar; Shift+Tab comes back to the selected tab.
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement.className)).toBe('after');
    await page.keyboard.press('Shift+Tab');
    expect((await read(page)).focused).toBe('labels');
    await page.keyboard.press('Shift+Tab');
    expect(await page.evaluate(() => document.activeElement.className)).toBe('before');
  });

  test('helios-change is fired by the user only, with the value and the previous one', async ({ page }) => {
    await mountCustom(page, mapping, { width: 710 });
    await frames(page);
    await page.evaluate(() => {
      window.events = [];
      window.__ui.element.addEventListener('helios-change', (event) => window.events.push(event.detail));
    });
    await page.evaluate(async () => { window.__ui.element.value = 'density'; await window.__ui.element.updateComplete; });
    expect(await page.evaluate(() => window.events)).toEqual([]);
    expect((await read(page)).selected).toEqual(['density']);
    await page.locator('helios-tab-bar [data-item-id="labels"]').click();
    await page.locator('helios-tab-bar [data-item-id="labels"]').click();
    await page.keyboard.press('ArrowRight');
    expect(await page.evaluate(() => window.events)).toEqual([
      { value: 'labels', previous: 'density' },
      { value: 'density', previous: 'labels' },
    ]);
    // A value that names no tab falls back to the first.
    await page.evaluate(async () => { window.__ui.element.value = 'nothing'; await window.__ui.element.updateComplete; });
    expect((await read(page)).value).toBe('nodes');
  });
});

test.describe('bar', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });
  test.afterEach(() => watch.assertClean());

  const toolbar = ({ lib, el }) => {
    class LabToolbar extends lib.HeliosBar {
      static tag = 'lab-toolbar';
      static role = 'toolbar';
      renderItems() {
        return [['fit', 'view'], ['reset', 'view'], ['pick', 'tools'], ['lasso', 'tools'], ['export', 'file']].map(([id, group]) => this.el('button', {
          type: 'button', text: id, dataset: { barItem: '', itemId: id, group },
        }));
      }
    }
    if (!customElements.get('lab-toolbar')) lib.defineElement(LabToolbar);
    return el('div', {},
      el('button', { type: 'button', class: 'before', text: 'Before', attrs: { tabindex: '0' } }),
      el(LabToolbar, { label: 'Lab tools' }),
      el('button', { type: 'button', class: 'after', text: 'After', attrs: { tabindex: '0' } }));
  };

  // What the bar shows, and what is in the menu of its "More" item.
  const fitted = (page) => page.evaluate(() => {
    const bar = document.querySelector('lab-toolbar');
    const track = bar.trackElement;
    const box = track.getBoundingClientRect();
    const more = bar.moreElement;
    const shown = [...track.children].filter((child) => child.getClientRects().length);
    const all = [...track.querySelectorAll('[data-item-id]')];
    const widthOf = (element) => element.getBoundingClientRect().width;
    return {
      shown: shown.map((child) => (child.matches('.helios-bar__separator') ? '|' : child === more ? 'More' : child.dataset.itemId)),
      moved: bar.movedItems.map((item) => item.dataset.itemId),
      marked: all.filter((item) => item.hasAttribute('data-bar-moved')).map((item) => item.dataset.itemId),
      lastItem: bar.items.at(-1) === more ? 'More' : bar.items.at(-1)?.dataset.itemId,
      inside: shown.every((child) => child.getBoundingClientRect().right <= box.right + 0.5 && child.getBoundingClientRect().left >= box.left - 0.5),
      overflow: track.scrollWidth - track.clientWidth,
      // Room that is left, and what the first moved item would need.
      spare: Math.round(box.right - (shown.at(-1)?.getBoundingClientRect().right ?? box.left)),
      moreName: more ? [more.getAttribute('aria-label'), more.getAttribute('aria-haspopup'), more.getAttribute('aria-expanded')] : null,
      stops: bar.items.filter((item) => item.tabIndex === 0).length,
      widths: Object.fromEntries(all.map((item) => [item.dataset.itemId, Math.round(widthOf(item))])),
    };
  });
  const setMenu = async (page) => {
    await page.evaluate(async () => { const bar = document.querySelector('lab-toolbar'); bar.overflow = 'menu'; await bar.updateComplete; });
    await frames(page, 4);
  };

  test('bars-bar-04: with overflow menu the items that do not fit are in the menu of a last item "More", in order, at three widths', async ({ page }) => {
    await mountCustom(page, toolbar, { width: 600 });
    await setMenu(page);
    const all = ['fit', 'reset', 'pick', 'lasso', 'export'];
    // Wide enough: every item, no "More".
    let now = await fitted(page);
    expect(now.shown).toEqual(['fit', 'reset', '|', 'pick', 'lasso', '|', 'export']);
    expect(now.moved).toEqual([]);
    expect(now.lastItem).toBe('export');
    expect(now.moreName).toBeNull();
    expect(await page.locator('lab-toolbar [data-bar-more]').count()).toBe(0);

    const seen = [];
    for (const width of [150, 100, 60]) {
      await resize(page, width);
      now = await fitted(page);
      const kept = now.shown.filter((name) => name !== '|' && name !== 'More');
      // The last item is "More"; the items before it and the ones in the menu are all of them, in order.
      expect(now.shown.at(-1), `at ${width}`).toBe('More');
      expect(now.lastItem, `at ${width}`).toBe('More');
      expect([...kept, ...now.moved], `at ${width}`).toEqual(all);
      expect(now.marked).toEqual(now.moved);
      expect(now.moved.length, `at ${width}`).toBeGreaterThan(0);
      // What is shown fits; no line is drawn before "More".
      expect(now.inside, `at ${width}`).toBe(true);
      expect(now.overflow, `at ${width}`).toBe(0);
      expect(now.shown.at(-2), `at ${width}`).not.toBe('|');
      // As many as fit: the next one would not.
      const first = now.moved[0];
      const startsGroup = first === 'pick' || first === 'export';
      expect(now.spare, `at ${width}`).toBeLessThan(now.widths[first] === 0 ? 1000 : 2 + (startsGroup ? 9 : 0) + 60);
      expect(now.moreName).toEqual(['More', 'menu', 'false']);
      expect(now.stops).toBe(1);
      seen.push(now.moved.length);
    }
    // A narrower bar moves more.
    expect(seen[0]).toBeLessThan(seen[1]);
    expect(seen[1]).toBeLessThanOrEqual(seen[2]);

    // The menu lists them in order, with a line between groups.
    await page.evaluate(() => { window.__ui.frame.style.marginInlineStart = '200px'; });   // room for a menu that hangs from the end edge
    await resize(page, 100);
    now = await fitted(page);
    const moved = now.moved;
    await page.evaluate(() => {
      window.__presses = [];
      const bar = document.querySelector('lab-toolbar');
      bar.addEventListener('click', (event) => { if (event.target.dataset.itemId) window.__presses.push(event.target.dataset.itemId); });
      bar.querySelector('[data-item-id="lasso"]').setAttribute('aria-pressed', 'true');
      bar.querySelector('[data-item-id="export"]').disabled = true;
    });
    const more = page.locator('lab-toolbar [data-bar-more]');
    await more.click();
    const menu = page.getByRole('menu', { name: 'More' });
    await expect(menu).toBeVisible();
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    const listed = await page.evaluate(() => [...document.querySelector('.helios-menu').itemElements].map((item) => (item.type === 'separator' ? '|' : `${item.label}${item.type === 'checkbox' ? (item.checked ? ':on' : ':off') : ''}${item.disabled ? ':disabled' : ''}`)));
    const groupOf = { fit: 'view', reset: 'view', pick: 'tools', lasso: 'tools', export: 'file' };
    const expected = [];
    moved.forEach((id, index) => {
      if (index && groupOf[id] !== groupOf[moved[index - 1]]) expected.push('|');
      expected.push(id === 'lasso' ? 'lasso:on' : id === 'export' ? 'export:disabled' : id);
    });
    expect(listed).toEqual(expected);
    // The menu hangs 4 pixels below the "More" item, from its end edge. An overlay is placed on a whole pixel
    // (core/overlay.js), and in a window the bar of this page starts on a half one: the gap is 4, half a pixel more
    // or less.
    const place = await page.evaluate(() => {
      const menu = document.querySelector('.helios-menu').getBoundingClientRect();
      const more = document.querySelector('lab-toolbar [data-bar-more]').getBoundingClientRect();
      return [menu.top - more.bottom, Math.abs(menu.right - more.right)];
    });
    expect(Math.abs(place[0] - 4)).toBeLessThanOrEqual(0.5);
    expect(place[1]).toBeLessThanOrEqual(0.5);
    // A press on "More" again closes it.
    await more.click();
    await expect(menu).toHaveCount(0);
    // Choosing an entry presses the item, once, and focus is back on "More".
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(menu).toBeVisible();
    await frames(page);
    await page.keyboard.press('Enter');
    await expect(menu).toHaveCount(0);
    expect(await page.evaluate(() => window.__presses)).toEqual([moved[0]]);
    expect(await page.evaluate(() => document.activeElement === document.querySelector('lab-toolbar [data-bar-more]'))).toBe(true);
    // A disabled entry presses nothing.
    await more.click();
    await menu.getByRole('menuitem', { name: 'export' }).click({ force: true });
    expect(await page.evaluate(() => window.__presses)).toEqual([moved[0]]);

    // The bar grows under an open menu: the menu closes with its "More" item.
    await resize(page, 600);
    await expect(menu).toHaveCount(0);
    now = await fitted(page);
    expect(now.shown).toEqual(['fit', 'reset', '|', 'pick', 'lasso', '|', 'export']);
    expect(now.moved).toEqual([]);
    expect(now.marked).toEqual([]);
    expect(now.lastItem).toBe('lasso');   // the last one that can take focus: "export" is disabled
    // With focus on "More", a bar that grows shows every item and moves focus to its last item.
    await resize(page, 100);
    await more.focus();
    await resize(page, 600);
    now = await fitted(page);
    expect(now.moved).toEqual([]);
    expect(now.stops).toBe(1);
    expect(await page.evaluate(() => document.activeElement?.dataset?.itemId ?? null)).toBe('lasso');
    // With focus on an item that leaves the bar, focus goes to "More".
    await resize(page, 60);
    now = await fitted(page);
    expect(now.moved).toContain('lasso');
    expect(now.stops).toBe(1);
    expect(await page.evaluate(() => document.activeElement === document.querySelector('lab-toolbar').moreElement)).toBe(true);
  });
});
