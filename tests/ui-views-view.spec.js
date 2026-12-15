// The view class: docs/ui/spec/11_views_project_and_data.md, section 1.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

const number = (label, value = 1, max = 100) => ({ type: 'number', default: value, ui: { label, controller: 'number', min: 0, max, step: 1 } });
const toggle = (label, value = false) => ({ type: 'boolean', default: value, ui: { label, controller: 'toggle' } });
const SETTINGS = {
  'lab.sample.enabled': toggle('Highlight hubs', true),
  'lab.sample.threshold': number('Threshold', 12),
  'lab.sample.limit': number('Limit', 5),
  'lab.sample.depth': number('Depth', 3),
  'lab.sample.rim': toggle('Rim light'),
  'lab.fog.enabled': toggle('Fog'),
};

// Defines window.__view: a view with four tabs that records what it drew. `make(el, lib, registry)` returns the page content.
const page0 = (make) => `({ lib, el, scope }) => {
  const log = window.__view = { drawn: [], groups: [], aborted: [], refreshed: [], slow: null, rows: 3, lib };
  class SampleView extends lib.HeliosView {
    static tag = 'lab-sample-view';
    static id = 'lab.sample';
    static title = 'Sample';
    static shortName = 'Smp';
    static group = 'Data';
    static icon = 'analyze';
    static tabs = { settings: 'Settings', list: 'List', broken: 'Broken', tall: 'Tall' };
    static openTab = 'settings';
    static sections = { highlight: { name: 'Highlight', tab: 'settings' }, depth: { name: 'Depth', tab: 'settings' } };
    static width = 400;
    static keys = ['lab.sample'];
    static requires = ['helios'];
    static refreshOn = ['network', 'capabilities', 'lab'];
    renderSettingsTab(ui, context) {
      log.drawn.push('settings');
      context.signal.addEventListener('abort', () => log.aborted.push('settings'));
      return [this.renderHighlightGroup(ui, context), this.renderLimitsGroup(ui, context), ui.part('depth', 'Depth', ui.setting('lab.sample.depth'))];
    }
    renderHighlightGroup(ui) {
      log.groups.push('highlight');
      return ui.part('highlight', 'Highlight',
        ui.setting('lab.sample.enabled'),
        ui.more('Fine tuning', ui.setting('lab.sample.threshold')));
    }
    renderLimitsGroup(ui) {
      log.groups.push('limits');
      const rows = [];
      for (let index = 0; index < log.rows; index += 1) rows.push(el('button', { type: 'button', class: 'lab-row', text: 'Row ' + index }));
      return ui.group({ id: 'limits', title: 'Limits' }, ui.setting('lab.sample.limit'), ...rows);
    }
    async renderListTab(ui, { signal }) {
      log.drawn.push('list');
      signal.addEventListener('abort', () => log.aborted.push('list'));
      await new Promise((resolve) => { log.slow = resolve; });
      return ui.group('Rows', el('p', { text: 'Listed rows' }));
    }
    renderBrokenTab() {
      log.drawn.push('broken');
      if (!log.mended) throw new Error('No data to show');
      return el('p', { text: 'Mended' });
    }
    renderTallTab(ui) {
      log.drawn.push('tall');
      const blocks = [];
      for (let index = 0; index < 30; index += 1) blocks.push(el('p', { text: 'Line ' + index, style: { margin: '0', blockSize: '30px' } }));
      return [ui.group('Lines', ...blocks), ui.group({ id: 'foot', title: 'Foot' }, ui.more('Details', el('button', { type: 'button', id: 'deep', text: 'Deep' })), el('button', { type: 'button', id: 'second', text: 'Second' }))];
    }
  }
  log.View = SampleView;
  const registry = new lib.UIRegistry({ parent: lib.defaultRegistry });
  log.registry = registry;
  scope.registry = registry;
  scope.capabilities = { helios: true, network: true };
  log.scope = scope;
  return (${make})(el, lib, registry, SampleView, scope);
}`;

const inPanel = page0(`(el, lib, registry, SampleView) => {
  registry.panels.register(SampleView);
  return el(lib.HeliosPanel, { id: 'panel', view: 'lab.sample', style: { blockSize: '320px' } });
}`);

const groups = (page, selector = '#panel') => page.evaluate((selector) => [...document.querySelector(selector).querySelectorAll('.helios-setting-group')]
  .filter((group) => group.getClientRects().length).map((group) => group.resolvedGroupId), selector);

test.describe('view', () => {

  test('views-view-02: an async tab says "Loading…" after a moment, and a tab left while it was drawn appends nothing', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, inPanel, { settings: SETTINGS, width: 400 });
    const panel = page.locator('#panel');
    await panel.getByRole('tab', { name: 'List' }).click();
    // Nothing at first, then the note.
    expect(await page.evaluate(() => document.getElementById('panel').bodyElement.childElementCount)).toBe(0);
    await expect(panel.getByRole('status').filter({ hasText: 'Loading…' })).toBeVisible();
    // The tab is left before its rows arrive.
    await panel.getByRole('tab', { name: 'Tall' }).click();
    await expect(panel.getByText('Line 0')).toBeVisible();
    await page.evaluate(() => { window.__view.slow(); });
    await frames(page, 3);
    await expect(panel.getByText('Listed rows')).toHaveCount(0);
    await expect(panel.getByText('Loading…')).toHaveCount(0);
    expect(await page.evaluate(() => window.__view.aborted)).toEqual(['settings', 'list']);
    // Shown again and left to finish: the rows are there and the note is gone.
    await panel.getByRole('tab', { name: 'List' }).click();
    await page.evaluate(() => { window.__view.slow(); });
    await expect(panel.getByText('Listed rows')).toBeVisible();
    await expect(panel.getByText('Loading…')).toHaveCount(0);
    expect(await groups(page)).toEqual(['rows']);
    watch.assertClean();
  });

  test('views-view-03: a tab that throws shows the message and "Try again"; the other tabs still work', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, inPanel, { settings: SETTINGS, width: 400 });
    const panel = page.locator('#panel');
    await panel.getByRole('tab', { name: 'Broken' }).click();
    const alert = panel.getByRole('alert');
    await expect(alert).toContainText('No data to show');
    await expect(alert.getByRole('button', { name: 'Try again' })).toBeVisible();
    expect(watch.errors.some((line) => line.includes('could not show its tab "broken"'))).toBe(true);
    watch.errors.length = 0;
    await panel.getByRole('tab', { name: 'Settings' }).click();
    expect(await groups(page)).toEqual(['highlight', 'limits', 'depth']);
    await panel.getByRole('tab', { name: 'Broken' }).click();
    await expect(alert).toBeVisible();
    watch.errors.length = 0;
    await page.evaluate(() => { window.__view.mended = true; });
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(panel.getByText('Mended')).toBeVisible();
    await expect(alert).toHaveCount(0);
    watch.assertClean();
  });

  test('views-view-04: a redraw keeps the scroll position, the open folds and the focused control', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, inPanel, { settings: SETTINGS, width: 400 });
    const panel = page.locator('#panel');
    // A control with a key, in a fold the user opened.
    await panel.getByText('Fine tuning').click();
    const threshold = panel.getByRole('spinbutton', { name: 'Threshold' });
    await threshold.focus();
    await page.evaluate(() => {
      const { View } = window.__view;
      window.__before = { field: document.activeElement, drawn: window.__view.drawn.length };
      document.getElementById('panel').refresh('network');
    });
    await frames(page, 4);
    expect(await page.evaluate(() => {
      const panel = document.getElementById('panel');
      const active = document.activeElement;
      return {
        drawn: window.__view.drawn.length - window.__before.drawn,
        another: active !== window.__before.field,
        focused: active.closest('.helios-setting')?.key ?? null,
        fold: [...panel.querySelectorAll('.helios-disclosure')].map((fold) => [fold.heading, fold.open]),
      };
    })).toEqual({ drawn: 1, another: true, focused: 'lab.sample.threshold', fold: [['Fine tuning', true]] });

    // A fold the user closed stays closed, the list stays where it was scrolled to, and a control without a key is found by its group and its place.
    await panel.getByRole('tab', { name: 'Tall' }).click();
    await panel.getByText('Details').click();
    await page.evaluate(() => {
      const panel = document.getElementById('panel');
      panel.contentElement.scroller.scrollTop = 420;
      document.getElementById('second').focus({ preventScroll: true });
      window.__before = { drawn: window.__view.drawn.length, element: document.getElementById('second') };
      for (let index = 0; index < 10; index += 1) panel.refresh('lab');
      // A reason the view does not name draws nothing.
      panel.refresh('selection');
    });
    await frames(page, 4);
    expect(await page.evaluate(() => {
      const panel = document.getElementById('panel');
      return {
        drawn: window.__view.drawn.length - window.__before.drawn,
        scroll: panel.contentElement.scroller.scrollTop,
        focus: [document.activeElement.id, document.activeElement !== window.__before.element],
        fold: [...panel.querySelectorAll('.helios-disclosure')].map((fold) => [fold.heading, fold.open]),
      };
    })).toEqual({ drawn: 1, scroll: 420, focus: ['second', true], fold: [['Details', true]] });
    await panel.getByText('Details').click();
    await page.evaluate(() => { document.getElementById('panel').refresh('lab'); });
    await frames(page, 4);
    expect(await page.evaluate(() => [...document.getElementById('panel').querySelectorAll('.helios-disclosure')].map((fold) => fold.open))).toEqual([false]);

    // Focus that has nowhere to return to goes to the tab.
    await panel.getByRole('tab', { name: 'Settings' }).click();
    await panel.locator('.lab-row').nth(2).focus();
    await page.evaluate(() => { window.__view.rows = 1; document.getElementById('panel').refresh('lab'); });
    await frames(page, 4);
    await expect(panel.getByRole('tab', { name: 'Settings' })).toBeFocused();
    // Focus outside the panel is left alone.
    await page.evaluate(() => {
      const other = document.createElement('button');
      other.id = 'outside';
      other.textContent = 'Outside';
      document.body.append(other);
      other.focus();
      document.getElementById('panel').refresh('lab');
    });
    await frames(page, 4);
    await expect(page.locator('#outside')).toBeFocused();
    watch.assertClean();
  });

  test('views-view-08: ten refresh calls in one frame draw once; a collapsed panel draws nothing until it is expanded', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, inPanel, { settings: SETTINGS, width: 400 });
    await frames(page);
    const drawn = () => page.evaluate(() => window.__view.drawn.length);
    expect(await drawn()).toBe(1);
    await page.evaluate(() => {
      const panel = document.getElementById('panel');
      for (let index = 0; index < 10; index += 1) panel.refresh('network');
    });
    await frames(page, 4);
    expect(await drawn()).toBe(2);
    // Collapsed: asked five times, it waits.
    await page.evaluate(async () => {
      const panel = document.getElementById('panel');
      panel.setCollapsed(true);
      await panel.updateComplete;
      for (let index = 0; index < 5; index += 1) panel.refresh('network');
    });
    await frames(page, 6);
    expect(await drawn()).toBe(2);
    await page.evaluate(() => { document.getElementById('panel').setCollapsed(false); });
    await expect.poll(drawn).toBe(3);
    await frames(page, 4);
    expect(await drawn()).toBe(3);
    // Expanded with nothing missed: nothing is drawn.
    await page.evaluate(async () => {
      const panel = document.getElementById('panel');
      panel.setCollapsed(true);
      await panel.updateComplete;
      panel.setCollapsed(false);
    });
    await frames(page, 6);
    expect(await drawn()).toBe(3);
    // A view that left the page hears nothing more.
    await page.evaluate(() => {
      const panel = document.getElementById('panel');
      window.__gone = panel.viewInstance;
      panel.remove();
      window.__gone.refresh('network');
      window.__gone.redraw();
    });
    await frames(page, 4);
    expect(await drawn()).toBe(3);
    watch.assertClean();
  });
});
