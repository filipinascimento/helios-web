// The bar and the tab bar: docs/ui/spec/08_bars_and_tools.md, section 1, and
// docs/ui/spec/05_panels.md, section 4. Ported from heliosweb-dev/tests/adaptive-tabs.mjs.
// The checks that need a panel header (inline layout, docks) are in ui-panels-header.spec.js.
import { test, expect } from '@playwright/test';
import { mountCustom, openGallery, watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

const MAPPING = [
  { id: 'nodes', label: 'Nodes', icon: 'nodes' },
  { id: 'edges', label: 'Edges', icon: 'edges' },
  { id: 'labels', label: 'Labels', icon: 'labels' },
  { id: 'density', label: 'Density', icon: 'density' },
  { id: 'legends', label: 'Legends', icon: 'legends' },
];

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

  test('bars-bar-01: the abstract bar cannot be created or defined', async ({ page }) => {
    await openGallery(page);
    const result = await page.evaluate(() => {
      const { HeliosBar, defineElement } = window.__ui.lib;
      const names = [];
      try { new HeliosBar(); } catch (error) { names.push(error.constructor.name); }
      try { defineElement(HeliosBar); } catch (error) { names.push(error.constructor.name); }
      return names;
    });
    expect(result).toEqual(['TypeError', 'TypeError']);
  });

  test('the tab list has its role, name, orientation, and tabs that name what they control', async ({ page }) => {
    await mountCustom(page, mapping, { width: 710 });
    await frames(page);
    const result = await page.evaluate(async () => {
      const bar = window.__ui.element;
      const content = document.createElement('div');
      bar.after(content);
      bar.controls = content;
      await bar.updateComplete;
      const tabs = [...bar.querySelectorAll('[role="tab"]')];
      return {
        role: bar.getAttribute('role'),
        name: bar.getAttribute('aria-label'),
        orientation: bar.getAttribute('aria-orientation'),
        names: tabs.map((tab) => tab.getAttribute('aria-label')),
        types: tabs.map((tab) => `${tab.localName}:${tab.type}`),
        controls: tabs.map((tab) => tab.getAttribute('aria-controls')),
        contentId: content.id,
      };
    });
    expect(result.role).toBe('tablist');
    expect(result.name).toBe('Mapping & style');
    expect(result.orientation).toBe('horizontal');
    expect(result.names).toEqual(MAPPING.map((tab) => tab.label));
    expect(new Set(result.types)).toEqual(new Set(['button:button']));
    expect(result.contentId).not.toBe('');
    expect(new Set(result.controls)).toEqual(new Set([result.contentId]));
  });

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

  test('panels-tabs-02: compact tabs have equal widths, fill the bar, and 18 pixel icons', async ({ page }) => {
    await mountCustom(page, mapping, { width: 322 });
    await frames(page);
    const state = await read(page);
    expect(state.compact).toBe(true);
    expect(Math.max(...state.widths) - Math.min(...state.widths)).toBeLessThan(1);
    expect(Math.abs(state.excess)).toBeLessThan(1);
    expect(state.glyph).toBe(18);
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

  test('from right to left ArrowLeft goes to the next tab', async ({ page }) => {
    await mountCustom(page, mapping, { width: 710 });
    await page.evaluate(() => { window.__ui.scope.dir = 'rtl'; });
    await frames(page);
    await page.locator('helios-tab-bar [role="tab"]').nth(0).focus();
    await page.keyboard.press('ArrowLeft');
    expect((await read(page)).value).toBe('edges');
    await page.keyboard.press('ArrowRight');
    expect((await read(page)).value).toBe('nodes');
  });

  test('bars-bar-03: a disabled tab is skipped by the arrows and cannot be chosen; a hidden tab is not shown', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosTabBar, {
      label: 'Data',
      tabs: [
        { id: 'nodes', label: 'Nodes', icon: 'nodes' },
        { id: 'edges', label: 'Edges', icon: 'edges', disabled: true },
        { id: 'secret', label: 'Secret', icon: 'panel', hidden: true },
        { id: 'attributes', label: 'Attributes', icon: 'attributes' },
      ],
    }), { width: 500 });
    await frames(page);
    await page.locator('helios-tab-bar [role="tab"]').nth(0).focus();
    await page.keyboard.press('ArrowRight');
    let state = await read(page);
    expect(state.value).toBe('attributes');
    expect(state.widths.length, 'the hidden tab takes no room').toBe(3);
    await page.locator('helios-tab-bar [data-item-id="edges"]').click({ force: true });
    state = await read(page);
    expect(state.value).toBe('attributes');
    // The selected tab becomes hidden: the first tab that can be chosen is selected.
    const next = await page.evaluate(async () => {
      const bar = window.__ui.element;
      bar.tabs = bar.tabs.map((tab) => (tab.id === 'attributes' ? { ...tab, hidden: true } : tab));
      await bar.updateComplete;
      return bar.value;
    });
    expect(next).toBe('nodes');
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

  test('a changed list keeps the buttons of the tabs that stay', async ({ page }) => {
    await mountCustom(page, mapping, { width: 710 });
    await frames(page);
    const result = await page.evaluate(async () => {
      const bar = window.__ui.element;
      const before = new Map([...bar.querySelectorAll('[role="tab"]')].map((tab) => [tab.dataset.itemId, tab]));
      bar.value = 'labels';
      bar.tabs = [
        { id: 'legends', label: 'Legends', icon: 'legends' },
        { id: 'labels', label: 'Captions', icon: 'labels' },
        { id: 'extra', label: 'Extra' },
        { id: 'nodes', label: 'Nodes', icon: 'edges' },
      ];
      await bar.updateComplete;
      const after = [...bar.querySelectorAll('[role="tab"]')];
      return {
        order: after.map((tab) => tab.dataset.itemId),
        same: after.map((tab) => before.get(tab.dataset.itemId) === tab),
        text: after.map((tab) => tab.querySelector('.helios-tab-bar__label').textContent),
        icons: after.map((tab) => tab.querySelector('svg')?.dataset.icon ?? null),
        value: bar.value,
        selected: after.filter((tab) => tab.getAttribute('aria-selected') === 'true').map((tab) => tab.dataset.itemId),
      };
    });
    expect(result.order).toEqual(['legends', 'labels', 'extra', 'nodes']);
    expect(result.same).toEqual([true, true, false, true]);
    expect(result.text).toEqual(['Legends', 'Captions', 'Extra', 'Nodes']);
    expect(result.icons).toEqual(['legends', 'labels', null, 'edges']);
    expect(result.value).toBe('labels');
    expect(result.selected).toEqual(['labels']);
  });

  test('panels-tabs-08: tabs with long names and no icons keep their labels at 240 pixels and scroll', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosTabBar, {
      label: 'Reports',
      tabs: ['Quarterly summary', 'Regional breakdown', 'Annual comparison'].map((label, index) => ({ id: `t${index}`, label })),
    }), { width: 240 });
    await frames(page, 4);
    let state = await read(page);
    expect(state.labelsShown).toEqual([true, true, true]);
    expect(state.overflow).toBeGreaterThan(20);
    expect(state.hints).toEqual(['right']);
    // The names are the text itself: no aria-label, no tooltip.
    expect(await page.evaluate(() => [...window.__ui.element.querySelectorAll('[role="tab"]')].map((tab) => [tab.getAttribute('aria-label'), tab.getAttribute('data-helios-tooltip'), tab.textContent]))).toEqual([
      [null, null, 'Quarterly summary'], [null, null, 'Regional breakdown'], [null, null, 'Annual comparison'],
    ]);
    // Every tab is reachable: the keyboard brings the last one into view.
    await page.locator('helios-tab-bar [role="tab"]').nth(0).focus();
    await page.keyboard.press('End');
    await frames(page, 4);
    state = await read(page);
    expect(state.value).toBe('t2');
    const visible = await page.evaluate(() => {
      const bar = window.__ui.element;
      const track = bar.trackElement.getBoundingClientRect();
      const tab = bar.tabElement('t2').getBoundingClientRect();
      return tab.left >= track.left - 1 && tab.right <= track.right + 1;
    });
    expect(visible).toBe(true);
    expect(state.hints).toEqual(['left']);
  });

  test('a mixed list hides only the labels of tabs that have an icon', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosTabBar, {
      label: 'Mixed',
      tabs: [{ id: 'nodes', label: 'Nodes', icon: 'nodes' }, { id: 'plain', label: 'A plain tab with a long name' }, { id: 'edges', label: 'Edges', icon: 'edges' }],
    }), { width: 200 });
    await frames(page, 4);
    const state = await read(page);
    expect(state.compact).toBe(true);
    expect(state.labelsShown).toEqual([false, true, false]);
  });

  test('display fixes what shows, whatever the width', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosTabBar, {
      label: 'Scene',
      display: 'icons',
      tabs: [{ id: 'canvas', label: 'Scene', icon: 'scene-tab' }, { id: 'camera', label: 'Camera', icon: 'camera' }],
    }), { width: 710 });
    await frames(page);
    expect((await read(page)).labelsShown).toEqual([false, false]);
    await page.evaluate(async () => { window.__ui.element.display = 'labels'; await window.__ui.element.updateComplete; });
    await resize(page, 60);
    let state = await read(page);
    expect(state.compact).toBe(false);
    expect(state.labelsShown).toEqual([true, true]);
    await page.evaluate(async () => { window.__ui.element.display = 'auto'; await window.__ui.element.updateComplete; });
    await frames(page, 4);
    state = await read(page);
    expect(state.compact).toBe(true);
  });

  test('panels-tabs-09: in touch mode at 320 pixels every tab is at least 36 by 36 and reachable', async ({ page }) => {
    await mountCustom(page, mapping, { width: 300, size: 'touch' });
    await frames(page, 4);
    const state = await read(page);
    expect(state.compact).toBe(true);
    expect(Math.min(...state.widths)).toBeGreaterThanOrEqual(36);
    expect(Math.min(...state.heights)).toBeGreaterThanOrEqual(36);
    expect(state.overflow).toBeLessThanOrEqual(1);
    // Each tab can be pressed where it is.
    for (const id of ['legends', 'nodes', 'density']) {
      await page.locator(`helios-tab-bar [data-item-id="${id}"]`).click();
      expect((await read(page)).value).toBe(id);
    }
  });

  test('panels-tabs-10: the fit runs at most once per frame while the width changes, and not at all while it does not', async ({ page }) => {
    await mountCustom(page, mapping, { width: 710 });
    await frames(page, 4);
    const result = await page.evaluate(async () => {
      const { element: bar, frame } = window.__ui;
      let fits = 0;
      const original = bar.fit;
      bar.fit = function fit() { fits += 1; return original.call(this); };
      let rendered = 0;
      const frameOnce = () => new Promise((resolve) => requestAnimationFrame(() => { rendered += 1; resolve(); }));
      // A drag: several width changes per frame, over twenty frames.
      for (let step = 0; step < 20; step += 1) {
        for (let part = 0; part < 4; part += 1) {
          frame.style.inlineSize = `${700 - step * 20 - part * 5}px`;
          frame.getBoundingClientRect();
        }
        await frameOnce();
      }
      await frameOnce();
      await frameOnce();
      const moving = fits;
      const frames = rendered;
      // Nothing changes: nothing runs.
      for (let step = 0; step < 10; step += 1) await frameOnce();
      // A change that leaves the width alone: nothing runs either.
      frame.style.blockSize = '80px';
      for (let step = 0; step < 4; step += 1) await frameOnce();
      return { moving, frames, still: fits - moving, compact: bar.compact };
    });
    expect(result.moving).toBeGreaterThan(5);
    expect(result.moving).toBeLessThanOrEqual(result.frames);
    expect(result.still).toBe(0);
    expect(result.compact).toBe(true);
  });

  test('a managed bar does not fit itself: it asks, and its container sets what shows', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosTabBar, {
      label: 'Managed',
      managed: true,
      tabs: [{ id: 'nodes', label: 'Nodes', icon: 'nodes' }, { id: 'edges', label: 'Edges', icon: 'edges' }],
    }), { width: 60 });
    await frames(page, 4);
    const result = await page.evaluate(async () => {
      const bar = window.__ui.element;
      const before = bar.compact;
      let requests = 0;
      bar.addEventListener('helios-fit-request', () => { requests += 1; });
      bar.tabs = [...bar.tabs, { id: 'labels', label: 'Labels', icon: 'labels' }];
      await bar.updateComplete;
      bar.setCompact(true);
      const overflowing = bar.overflowing;
      const attribute = bar.hasAttribute('data-icons-only');
      await bar.updateComplete;
      return { before, requests, attribute, compact: bar.compact, overflowing, tooltips: bar.querySelectorAll('[data-helios-tooltip]').length };
    });
    expect(result.before, 'too narrow, and still with labels').toBe(false);
    expect(result.requests).toBe(1);
    expect(result.attribute, 'at once, for a measurement right after').toBe(true);
    expect(result.compact).toBe(true);
    expect(result.tooltips).toBe(3);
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

  const state = (page) => page.evaluate(() => {
    const bar = document.querySelector('lab-toolbar');
    const items = [...bar.querySelectorAll('[data-bar-item]')];
    return {
      role: bar.getAttribute('role'),
      name: bar.getAttribute('aria-label'),
      orientation: bar.getAttribute('aria-orientation'),
      stops: items.filter((item) => item.tabIndex === 0).map((item) => item.dataset.itemId),
      focused: document.activeElement?.dataset?.itemId ?? document.activeElement?.className ?? null,
      separators: [...bar.trackElement.children].map((child) => (child.matches('.helios-bar__separator') ? '|' : child.dataset.itemId)),
      separatorRoles: [...bar.querySelectorAll('.helios-bar__separator')].map((separator) => `${separator.getAttribute('role')}:${separator.getAttribute('aria-orientation')}`),
      titles: bar.querySelectorAll('[title]').length,
    };
  });

  test('bars-bar-02, -03, -05: one tab stop that the arrows move without wrapping; a disabled item is skipped; groups are separated', async ({ page }) => {
    await mountCustom(page, toolbar, { width: 600 });
    await frames(page);
    let now = await state(page);
    expect(now.role).toBe('toolbar');
    expect(now.name).toBe('Lab tools');
    expect(now.orientation).toBe('horizontal');
    expect(now.stops).toEqual(['fit']);
    expect(now.separators).toEqual(['fit', 'reset', '|', 'pick', 'lasso', '|', 'export']);
    expect(new Set(now.separatorRoles)).toEqual(new Set(['separator:vertical']));
    expect(now.titles).toBe(0);
    await page.locator('.before').focus();
    await page.keyboard.press('Tab');
    expect((await state(page)).focused).toBe('fit');
    await page.keyboard.press('ArrowLeft');
    expect((await state(page)).focused, 'a toolbar does not wrap').toBe('fit');
    await page.evaluate(() => {
      const bar = document.querySelector('lab-toolbar');
      bar.querySelector('[data-item-id="reset"]').disabled = true;
      bar.refreshItems();
    });
    await page.keyboard.press('ArrowRight');
    expect((await state(page)).focused).toBe('pick');
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowRight');
    now = await state(page);
    expect(now.focused).toBe('export');
    expect(now.stops).toEqual(['export']);
    // Up and down do nothing in a horizontal bar.
    await page.keyboard.press('ArrowUp');
    expect((await state(page)).focused).toBe('export');
    // Tab leaves; Shift+Tab returns to the item that had focus last.
    await page.keyboard.press('Tab');
    expect((await state(page)).focused).toBe('after');
    await page.keyboard.press('Shift+Tab');
    expect((await state(page)).focused).toBe('export');
    // A group that is hidden takes its separator with it.
    await page.evaluate(() => {
      const bar = document.querySelector('lab-toolbar');
      bar.querySelector('[data-item-id="export"]').hidden = true;
      bar.refreshItems();
    });
    now = await state(page);
    expect(now.separators).toEqual(['fit', 'reset', '|', 'pick', 'lasso', 'export']);
    expect(now.stops.length).toBe(1);
  });

  test('a vertical bar moves with up and down, and its separators are horizontal', async ({ page }) => {
    await mountCustom(page, toolbar, { width: 600 });
    await page.evaluate(async () => {
      const bar = document.querySelector('lab-toolbar');
      bar.orientation = 'vertical';
      await bar.updateComplete;
    });
    await frames(page);
    let now = await state(page);
    expect(now.orientation).toBe('vertical');
    expect(new Set(now.separatorRoles)).toEqual(new Set(['separator:horizontal']));
    const boxes = await page.evaluate(() => [...document.querySelectorAll('lab-toolbar [data-bar-item]')].map((item) => item.getBoundingClientRect().top));
    expect([...boxes].sort((a, b) => a - b)).toEqual(boxes);
    expect(new Set(boxes).size).toBe(boxes.length);
    await page.locator('lab-toolbar [data-item-id="fit"]').focus();
    await page.keyboard.press('ArrowRight');
    expect((await state(page)).focused).toBe('fit');
    await page.keyboard.press('ArrowDown');
    now = await state(page);
    expect(now.focused).toBe('reset');
    expect(now.stops).toEqual(['reset']);
  });

  test('items given as children, also after the bar was built, go to the track and join the tab order', async ({ page }) => {
    await mountCustom(page, toolbar, { width: 600 });
    await frames(page);
    const result = await page.evaluate(async () => {
      const bar = document.querySelector('lab-toolbar');
      const late = document.createElement('button');
      late.type = 'button';
      late.textContent = 'late';
      late.dataset.barItem = '';
      late.dataset.itemId = 'late';
      late.dataset.group = 'file';
      bar.append(late);
      await new Promise((resolve) => setTimeout(resolve, 0));
      bar.focusItem('late');
      return { inTrack: late.parentNode === bar.trackElement, focused: document.activeElement === late, items: bar.items.map((item) => item.dataset.itemId) };
    });
    expect(result.inTrack).toBe(true);
    expect(result.focused).toBe(true);
    expect(result.items).toEqual(['fit', 'reset', 'pick', 'lasso', 'export', 'late']);
    const now = await state(page);
    expect(now.stops).toEqual(['late']);
    expect(now.separators).toEqual(['fit', 'reset', '|', 'pick', 'lasso', '|', 'export', 'late']);
  });

  test('overflow: wrap takes further lines; scroll keeps one line, with hints and no scrollbar', async ({ page }) => {
    await mountCustom(page, toolbar, { width: 120 });
    const measure = () => page.evaluate(() => {
      const bar = document.querySelector('lab-toolbar');
      const track = bar.trackElement;
      const tops = new Set([...bar.querySelectorAll('[data-bar-item]')].map((item) => Math.round(item.getBoundingClientRect().top)));
      return {
        lines: tops.size,
        overflow: track.scrollWidth - track.clientWidth,
        scrollbar: track.offsetHeight - track.clientHeight,
        hints: [...bar.querySelectorAll(':scope > .helios-scroll-hint')].filter((hint) => !hint.hidden).map((hint) => hint.dataset.edge),
      };
    });
    const set = async (overflow) => {
      await page.evaluate(async (overflow) => { const bar = document.querySelector('lab-toolbar'); bar.overflow = overflow; await bar.updateComplete; }, overflow);
      await frames(page, 4);
    };
    await set('wrap');
    let now = await measure();
    expect(now.lines).toBeGreaterThan(1);
    expect(now.hints).toEqual([]);
    await set('scroll');
    now = await measure();
    expect(now.lines).toBe(1);
    expect(now.overflow).toBeGreaterThan(10);
    expect(now.scrollbar, 'no scrollbar takes space').toBe(0);
    expect(now.hints).toEqual(['right']);
    // The keyboard brings an item into view; the hints follow.
    await page.locator('lab-toolbar [data-item-id="fit"]').focus();
    await page.keyboard.press('End');
    await frames(page, 4);
    now = await measure();
    expect(now.hints).toEqual(['left']);
    await set('none');
    expect((await measure()).hints).toEqual([]);
  });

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

  test('overflow menu: items that change, another overflow, a vertical bar, right to left, and a subclass that describes its items', async ({ page }) => {
    await mountCustom(page, toolbar, { width: 120 });
    await setMenu(page);
    let now = await fitted(page);
    const movedAtFirst = now.moved;
    expect(movedAtFirst.length).toBeGreaterThan(0);
    // An item is hidden by the host: it is in neither place, and the others move up.
    const result = await page.evaluate(async () => {
      const bar = document.querySelector('lab-toolbar');
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const out = {};
      const fit = bar.querySelector('[data-item-id="fit"]');
      fit.hidden = true;
      bar.refreshItems();
      await frame();
      out.hidden = [fit.hasAttribute('data-bar-moved'), bar.movedItems.includes(fit), fit.getClientRects().length];
      fit.hidden = false;
      // An item added later comes before "More".
      const added = document.createElement('button');
      added.type = 'button';
      added.textContent = 'added';
      added.dataset.barItem = '';
      added.dataset.itemId = 'added';
      bar.append(added);
      await frame();
      out.added = [bar.movedItems.at(-1) === added, bar.trackElement.lastElementChild === bar.moreElement];
      added.remove();
      bar.refreshItems();
      // Another overflow: every item is back, and the mark is gone.
      bar.overflow = 'wrap';
      await bar.updateComplete;
      await frame();
      out.wrap = [bar.movedItems.length, bar.moreElement, bar.querySelectorAll('[data-bar-moved]').length, [...bar.querySelectorAll('[data-item-id]')].every((item) => item.getClientRects().length > 0), bar.querySelectorAll('[data-bar-more]').length];
      // Taken out of the page and put back: fitted again.
      bar.overflow = 'menu';
      await bar.updateComplete;
      await frame();
      const parent = bar.parentNode;
      const next = bar.nextSibling;
      bar.remove();
      out.removed = [bar.movedItems.length, bar.querySelectorAll('[hidden]').length];
      parent.insertBefore(bar, next);
      await frame();
      out.back = [bar.movedItems.map((item) => item.dataset.itemId), bar.querySelectorAll('[data-bar-more]').length];
      // Its "More" still opens the menu.
      bar.moreElement.click();
      await frame();
      out.menu = document.querySelectorAll('.helios-menu').length;
      document.querySelector('.helios-menu').close();
      return out;
    });
    expect(result.hidden).toEqual([false, false, 0]);
    expect(result.added).toEqual([true, true]);
    expect(result.wrap).toEqual([0, null, 0, true, 0]);
    expect(result.removed).toEqual([0, 0]);
    expect(result.back).toEqual([movedAtFirst, 1]);
    expect(result.menu).toBe(1);

    // From right to left the items that stay are the first ones, and "More" is at the left.
    await page.evaluate(() => { window.__ui.frame.dir = 'rtl'; document.querySelector('lab-toolbar').refreshItems(); });
    await frames(page, 4);
    now = await fitted(page);
    expect(now.moved).toEqual(movedAtFirst);
    expect(now.inside).toBe(true);
    expect(await page.evaluate(() => {
      const bar = document.querySelector('lab-toolbar');
      return bar.moreElement.getBoundingClientRect().left < bar.querySelector('[data-item-id="fit"]').getBoundingClientRect().left;
    })).toBe(true);
    await page.evaluate(() => { window.__ui.frame.dir = 'ltr'; });

    // A vertical bar measures its height, and its menu opens beside it.
    const vertical = await page.evaluate(async () => {
      const bar = document.querySelector('lab-toolbar');
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      window.__ui.frame.style.inlineSize = '300px';
      bar.orientation = 'vertical';
      bar.style.blockSize = '70px';
      bar.style.inlineSize = '80px';
      await bar.updateComplete;
      await frame();
      const box = bar.trackElement.getBoundingClientRect();
      const more = bar.moreElement;
      const out = { moved: bar.movedItems.length, inside: more.getBoundingClientRect().bottom <= box.bottom + 0.5, all: bar.movedItems.length + [...bar.querySelectorAll('[data-item-id]')].filter((item) => item.getClientRects().length).length };
      more.click();
      await frame();
      const menu = document.querySelector('.helios-menu').getBoundingClientRect();
      out.beside = Math.round(menu.left - more.getBoundingClientRect().right);
      document.querySelector('.helios-menu').close();
      return out;
    });
    expect(vertical.moved).toBeGreaterThan(0);
    expect(vertical.inside).toBe(true);
    expect(vertical.all).toBe(5);
    expect(vertical.beside).toBe(4);

    // A subclass says how an item is shown in the menu, and builds its own "More".
    const custom = await page.evaluate(async () => {
      const { lib } = window.__ui;
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      class CommandBar extends lib.HeliosBar {
        static tag = 'lab-command-bar';
        static role = 'toolbar';
        renderItems() {
          return ['open', 'save', 'share'].map((id) => this.el('button', { type: 'button', text: id, dataset: { barItem: '', itemId: id } }));
        }
        menuItemFor(item) {
          return { ...super.menuItemFor(item), label: `Do ${item.dataset.itemId}`, hint: 'F5' };
        }
        renderMore() {
          return this.el('button', { type: 'button', text: '…', 'aria-label': 'Other commands', dataset: { barItem: '', mine: '' } });
        }
      }
      lib.defineElement(CommandBar);
      const bar = lib.createElement(document, CommandBar, { label: 'Commands', overflow: 'menu', style: { inlineSize: '70px' } });
      window.__ui.frame.append(bar);
      await bar.updateComplete;
      await frame();
      const out = { more: bar.moreElement?.hasAttribute('data-mine'), haspopup: bar.moreElement?.getAttribute('aria-haspopup'), moved: bar.movedItems.map((item) => item.dataset.itemId) };
      bar.moreElement.click();
      await frame();
      const menu = [...document.querySelectorAll('.helios-menu')].at(-1);
      out.entries = menu.itemElements.map((item) => `${item.itemId}|${item.label}|${item.hint}`);
      menu.close();
      return out;
    });
    expect(custom.more).toBe(true);
    expect(custom.haspopup).toBe('menu');
    expect(custom.moved.length).toBeGreaterThan(0);
    expect(custom.entries).toEqual(custom.moved.map((id) => `${id}|Do ${id}|F5`));
  });
});
