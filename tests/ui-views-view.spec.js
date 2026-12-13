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
  test('views-view-01: registering a view class gives a panel with its title, tabs, sections and width, and each tab calls the method named after it', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, inPanel, { settings: SETTINGS, width: 400 });
    await frames(page);
    expect(await page.evaluate(() => {
      const { registry, View } = window.__view;
      const spec = registry.panels.get('lab.sample');
      const panel = document.getElementById('panel');
      const view = panel.viewInstance;
      return {
        spec: [spec.id, spec.name, spec.shortName, spec.group, spec.icon, Object.keys(spec.tabs), Object.keys(spec.sections), spec.width, spec.openTab, spec.keys, spec.requires, spec.view === View],
        abstract: (() => { try { return new window.__view.lib.HeliosView(); } catch (error) { return 'throws'; } })(),
        view: [view instanceof View, view.localName, view.hidden, view.parentElement === panel, view.panel === panel, view.tab, view.classList.contains('helios-view')],
        context: [view.settings === panel.context('settings'), view.registry === registry, view.helios ?? null, view.tabSignal.aborted],
      };
    })).toEqual({
      spec: ['lab.sample', 'Sample', 'Smp', 'Data', 'analyze', ['settings', 'list', 'broken', 'tall'], ['highlight', 'depth'], 400, 'settings', ['lab.sample'], ['helios'], true],
      abstract: 'throws',
      view: [true, 'lab-sample-view', true, true, true, 'settings', true],
      context: [true, true, null, false],
    });
    const panel = page.locator('#panel');
    await expect(panel.getByRole('heading', { name: 'Sample' })).toBeVisible();
    await expect(panel.getByRole('tab')).toHaveText(['Settings', 'List', 'Broken', 'Tall']);
    expect(await groups(page)).toEqual(['highlight', 'limits', 'depth']);
    await expect(panel.getByRole('switch', { name: 'Highlight hubs' })).toBeVisible();
    // The controls are bound through the builder of the panel: a write to the key shows.
    await page.evaluate(() => { document.getElementById('panel').context('settings').set('lab.sample.limit', 9); });
    await expect(panel.getByRole('spinbutton', { name: 'Limit' })).toHaveValue('9');
    // Another tab: the first one's lifetime ends, and the method of the new one is called.
    await panel.getByRole('tab', { name: 'Tall' }).click();
    await expect(panel.getByText('Line 0')).toBeVisible();
    expect(await page.evaluate(() => [window.__view.drawn, window.__view.aborted, document.getElementById('panel').viewInstance.tab])).toEqual([['settings', 'tall'], ['settings'], 'tall']);
    // The view asks for a tab itself: the panel shows it.
    await page.evaluate(() => { document.getElementById('panel').viewInstance.activate({ tab: 'settings' }); });
    await expect(panel.getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true');
    expect(await groups(page)).toEqual(['highlight', 'limits', 'depth']);
    watch.assertClean();
  });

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

  test('views-view-05: a contribution is drawn after the group it names, before another, and at the end with one warning for a group that is not there', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, inPanel, { settings: SETTINGS, width: 400 });
    const panel = page.locator('#panel');
    await page.evaluate(() => {
      const { registry } = window.__view;
      window.__seen = [];
      window.__undo = {};
      window.__undo.fog = registry.panels.extend('lab.sample', {
        id: 'lab.fog',
        tab: 'settings',
        after: 'highlight',
        render({ ui, tab, signal, view, settings }) {
          window.__seen.push([tab, signal.aborted, view.localName, Boolean(settings)]);
          return ui.group('Fog', ui.setting('lab.fog.enabled'));
        },
      });
      window.__undo.first = registry.panels.extend('lab.sample', { id: 'lab.first', before: 'highlight', render: ({ ui }) => ui.group({ id: 'first', title: 'First' }) });
      window.__undo.lost = registry.panels.extend('lab.sample', { id: 'lab.lost', tab: 'settings', after: 'nowhere', render: ({ ui }) => [ui.group('Lost')] });
      window.__undo.other = registry.panels.extend('lab.sample', { id: 'lab.tall', tab: 'tall', render: ({ ui }) => ui.group('Extra lines') });
      window.__undo.gated = registry.panels.extend('lab.sample', { id: 'lab.gated', tab: 'settings', requires: ['storage'], render: ({ ui }) => ui.group('Gated') });
    });
    await frames(page, 3);
    // The open panel drew its tab again, with the contributions in their places.
    expect(await groups(page)).toEqual(['first', 'highlight', 'fog', 'limits', 'depth', 'lost']);
    await expect(panel.getByRole('switch', { name: 'Fog' })).toBeVisible();
    expect(await page.evaluate(() => window.__seen.at(-1))).toEqual(['settings', false, 'lab-sample-view', true]);
    expect(watch.warnings.filter((line) => line.includes('"lab.lost"') && line.includes('"nowhere"'))).toHaveLength(1);
    // Drawn again: the warning is not repeated.
    await page.evaluate(() => { document.getElementById('panel').refresh('lab'); });
    await frames(page, 3);
    expect(watch.warnings.filter((line) => line.includes('"lab.lost"'))).toHaveLength(1);
    watch.warnings.length = 0;
    await panel.getByRole('tab', { name: 'Tall' }).click();
    expect(await groups(page)).toEqual(['lines', 'foot', 'extra-lines']);
    // A contribution leaves with the function extend returned.
    await panel.getByRole('tab', { name: 'Settings' }).click();
    await page.evaluate(() => { window.__undo.fog(); window.__undo.lost(); });
    await frames(page, 3);
    expect(await groups(page)).toEqual(['first', 'highlight', 'limits', 'depth']);
    // What a contribution requires.
    await page.evaluate(() => { window.__view.scope.capabilities = { helios: true, network: true, storage: true }; });
    await frames(page, 4);
    expect(await groups(page)).toEqual(['first', 'highlight', 'limits', 'depth', 'gated']);
    // A second contribution with the id of one that is there is an error.
    expect(await page.evaluate(() => {
      try {
        window.__view.registry.panels.extend('lab.sample', { id: 'lab.first', render() {} });
        return 'no error';
      } catch (error) {
        return error.message;
      }
    })).toBe('Helios UI: the panel "lab.sample" already has a contribution "lab.first".');
    watch.assertClean();
  });

  test('views-view-06: configure hides groups and tabs, orders the tabs and renames, in one registry only', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, page0(`(el, lib, registry, SampleView, scope) => {
      lib.defaultRegistry.panels.set(SampleView);
      window.__cleanup = () => lib.defaultRegistry.panels.unregister('lab.sample');
      const second = new lib.UIRegistry({ parent: lib.defaultRegistry });
      window.__view.second = second;
      return el('div', { style: { display: 'grid', gap: '12px' } },
        el(lib.HeliosPanel, { id: 'panel', view: 'lab.sample', style: { blockSize: '260px' } }),
        el(lib.HeliosScope, { registry: second }, el(lib.HeliosPanel, { id: 'other', view: 'lab.sample', style: { blockSize: '260px' } })));
    }`), { settings: SETTINGS, width: 400 });
    await frames(page);
    const panel = page.locator('#panel');
    const other = page.locator('#other');
    await page.evaluate(() => {
      const { registry } = window.__view;
      window.__undo = registry.panels.configure('lab.sample', {
        hiddenTabs: ['broken'],
        hiddenGroups: ['limits', 'depth'],
        tabOrder: ['tall', 'settings'],
        width: 360,
        name: 'Look',
      });
    });
    await frames(page, 4);
    await expect(panel.getByRole('tab')).toHaveText(['Tall', 'Settings', 'List']);
    await expect(panel.getByRole('heading', { name: 'Look' })).toBeVisible();
    await panel.getByRole('tab', { name: 'Settings' }).click();
    expect(await groups(page)).toEqual(['highlight']);
    expect(await page.evaluate(() => {
      const { registry, second, View } = window.__view;
      const spec = registry.panels.get('lab.sample');
      const plain = second.panels.get('lab.sample');
      return {
        spec: [spec.name, spec.shortName, spec.width, Object.keys(spec.sections), spec.hiddenGroups, spec.view === View, registry.panels.get('lab.sample') === spec, registry.panels.list().includes(spec)],
        plain: [plain.name, Object.keys(plain.tabs), plain.width, second.panels.configuration('lab.sample')],
        static: Object.keys(View.tabs),
      };
    })).toEqual({
      spec: ['Look', 'Smp', 360, ['highlight'], ['limits', 'depth'], true, true, true],
      plain: ['Sample', ['settings', 'list', 'broken', 'tall'], 400, null],
      static: ['settings', 'list', 'broken', 'tall'],
    });
    // The second workspace is as it was.
    await expect(other.getByRole('tab')).toHaveText(['Settings', 'List', 'Broken', 'Tall']);
    await expect(other.getByRole('heading', { name: 'Sample' })).toBeVisible();
    expect(await groups(page, '#other')).toEqual(['highlight', 'limits', 'depth']);
    // Undone: the panel is the class's again.
    await page.evaluate(() => { window.__undo(); });
    await frames(page, 4);
    await expect(panel.getByRole('tab')).toHaveText(['Settings', 'List', 'Broken', 'Tall']);
    await expect(panel.getByRole('heading', { name: 'Sample' })).toBeVisible();
    await page.evaluate(() => { window.__cleanup(); });
    watch.assertClean();
  });

  test('views-view-07: a subclass that overrides one group method changes that group only, and takes the place of the built-in in its registry', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, inPanel, { settings: SETTINGS, width: 400 });
    const panel = page.locator('#panel');
    await page.evaluate(() => {
      const { View, registry } = window.__view;
      class LabSampleView extends View {
        static tag = 'lab-sample-view-two';
        renderHighlightGroup(ui, context) {
          const group = super.renderHighlightGroup(ui, context);
          group.append(ui.setting('lab.sample.rim'));
          return group;
        }
      }
      registry.panels.set(LabSampleView);
    });
    await frames(page, 4);
    expect(await groups(page)).toEqual(['highlight', 'limits', 'depth']);
    await expect(panel.getByRole('switch', { name: 'Rim light' })).toBeVisible();
    expect(await page.evaluate(() => {
      const panel = document.getElementById('panel');
      const of = (id) => [...panel.querySelectorAll('.helios-setting-group')].find((group) => group.resolvedGroupId === id);
      return {
        tag: panel.viewInstance.localName,
        old: panel.querySelectorAll('lab-sample-view').length,
        highlight: [...of('highlight').querySelectorAll('.helios-setting')].map((setting) => setting.key),
        limits: [...of('limits').querySelectorAll('.helios-setting')].map((setting) => setting.key),
      };
    })).toEqual({ tag: 'lab-sample-view-two', old: 0, highlight: ['lab.sample.enabled', 'lab.sample.threshold', 'lab.sample.rim'], limits: ['lab.sample.limit'] });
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

  test('a section that opens as a panel is drawn by the method of its group, without the rest of its tab', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, page0(`(el, lib, registry, SampleView) => {
      registry.panels.register(SampleView);
      return el('div', { style: { display: 'grid', gap: '12px' } },
        el(lib.HeliosPanel, { id: 'part', view: 'highlight' }),
        el(lib.HeliosPanel, { id: 'depth', view: 'depth' }));
    }`), { settings: SETTINGS, width: 400 });
    await frames(page, 4);
    const part = page.locator('#part');
    await expect(part.getByRole('heading', { name: 'Highlight' })).toBeVisible();
    await expect(part.getByRole('switch', { name: 'Highlight hubs' })).toBeVisible();
    // The section "depth" has no method of its own: its tab is drawn apart and the group is taken out.
    await expect(page.locator('#depth').getByRole('spinbutton', { name: 'Depth' })).toBeVisible();
    expect(await page.evaluate(() => ({
      groups: window.__view.groups,
      tabs: window.__view.drawn,
      part: [...document.getElementById('part').querySelectorAll('.helios-setting')].map((setting) => setting.key),
      depth: [...document.getElementById('depth').querySelectorAll('.helios-setting')].map((setting) => setting.key),
    }))).toEqual({
      groups: ['highlight', 'highlight', 'limits'],
      tabs: ['settings'],
      part: ['lab.sample.enabled', 'lab.sample.threshold'],
      depth: ['lab.sample.depth'],
    });
    watch.assertClean();
  });

  test('a view without what it requires says so, and draws when the capability is there', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, page0(`(el, lib, registry, SampleView, scope) => {
      registry.panels.register(SampleView);
      scope.capabilities = { helios: false, network: false };
      return el(lib.HeliosPanel, { id: 'panel', view: 'lab.sample' });
    }`), { settings: SETTINGS, width: 400 });
    const panel = page.locator('#panel');
    await expect(panel.getByText('Open a network to use Sample.')).toBeVisible();
    expect(await page.evaluate(() => window.__view.drawn)).toEqual([]);
    // The workspace tells the views of a change of capabilities.
    await page.evaluate(() => {
      window.__view.scope.capabilities = { helios: true, network: true };
      document.getElementById('panel').refresh('capabilities');
    });
    await expect(panel.getByRole('switch', { name: 'Highlight hubs' })).toBeVisible();
    await expect(panel.getByText('Open a network to use Sample.')).toHaveCount(0);
    watch.assertClean();
  });

  test('a view on its own in a scope draws its tab in itself, follows the tab attribute, and shows its own error', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, page0(`(el, lib, registry, SampleView) => {
      const view = el(SampleView, { id: 'alone' });
      view.setAttribute('tab', 'settings');
      return view;
    }`), { settings: SETTINGS, width: 400 });
    const view = page.locator('#alone');
    await expect(view.getByRole('switch', { name: 'Highlight hubs' })).toBeVisible();
    expect(await page.evaluate(() => {
      const view = document.getElementById('alone');
      return {
        groups: [...view.querySelectorAll(':scope > .helios-setting-group')].map((group) => group.resolvedGroupId),
        panel: view.panel,
        display: getComputedStyle(view).display,
        signal: view.tabSignal.aborted,
      };
    })).toEqual({ groups: ['highlight', 'limits', 'depth'], panel: null, display: 'block', signal: false });
    // A bound control writes the store of the scope.
    await view.getByRole('switch', { name: 'Highlight hubs' }).click();
    expect(await page.evaluate(() => document.getElementById('alone').settings.get('lab.sample.enabled'))).toBe(false);
    // Another tab by the attribute, by activate, and the first tab without the attribute.
    await page.evaluate(() => { document.getElementById('alone').setAttribute('tab', 'tall'); });
    await expect(view.getByText('Line 0')).toBeVisible();
    await expect(view.getByRole('switch', { name: 'Highlight hubs' })).toHaveCount(0);
    await page.evaluate(() => { window.__signal = document.getElementById('alone').tabSignal; document.getElementById('alone').activate({ tab: 'broken' }); });
    const alert = view.getByRole('alert');
    await expect(alert).toContainText('This tab could not be shown.');
    await expect(alert).toContainText('No data to show');
    expect(await page.evaluate(() => [window.__signal.aborted, document.getElementById('alone').getAttribute('tab')])).toEqual([true, 'broken']);
    expect(watch.errors.some((line) => line.includes('could not show its tab "broken"'))).toBe(true);
    watch.errors.length = 0;
    await page.evaluate(() => { window.__view.mended = true; });
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(view.getByText('Mended')).toBeVisible();
    // A redraw on its own, and the end of its lifetime when it leaves the page.
    await page.evaluate(() => { document.getElementById('alone').setAttribute('tab', 'settings'); });
    await expect(view.getByRole('switch', { name: 'Highlight hubs' })).toBeVisible();
    await page.evaluate(() => {
      const view = document.getElementById('alone');
      window.__before = window.__view.drawn.length;
      window.__signal = view.tabSignal;
      for (let index = 0; index < 6; index += 1) view.refresh('network');
    });
    await frames(page, 4);
    expect(await page.evaluate(() => window.__view.drawn.length - window.__before)).toBe(1);
    expect(await page.evaluate(() => {
      const view = document.getElementById('alone');
      const signal = view.tabSignal;
      view.remove();
      return [window.__signal.aborted, signal.aborted, view.tabSignal.aborted];
    })).toEqual([true, true, true]);
    watch.assertClean();
  });

  test('a view hears what changed in the Helios instance of its scope, from its panel or by itself; it is drawn again for the reasons of refreshOn, and a render function for another network only', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, page0(`(el, lib, registry, SampleView, scope) => {
      const log = window.__view;
      log.heard = [];
      log.plain = 0;
      // A network and an instance that only dispatch events, as the hub needs them.
      const network = () => Object.assign(new EventTarget(), { on(type, handler) { this.addEventListener(type, handler); return () => this.removeEventListener(type, handler); } });
      const helios = window.__helios = Object.assign(new EventTarget(), { network: network() });
      window.__network = network;
      scope.helios = helios;
      class HearingView extends SampleView {
        static tag = 'lab-hearing-view';
        static id = 'lab.hearing';
        static refreshOn = ['attributes'];
        refresh(reason, detail) {
          log.heard.push([this.panel ? 'panel' : 'alone', reason, detail?.name ?? null]);
          super.refresh(reason, detail);
        }
      }
      registry.panels.register(HearingView);
      const alone = el(HearingView, { id: 'alone' });
      alone.setAttribute('tab', 'settings');
      const plain = { id: 'lab.plain', name: 'Plain', render({ body }) { log.plain += 1; body.append(el('p', { text: 'Plain ' + log.plain })); } };
      return el('div', null, el(lib.HeliosPanel, { id: 'panel', view: 'lab.hearing', style: { blockSize: '260px' } }), alone, el(lib.HeliosPanel, { id: 'plain', view: plain }));
    }`), { settings: SETTINGS, width: 420 });
    await expect(page.locator('#plain').getByText('Plain 1')).toBeVisible();
    await expect(page.locator('#alone').getByRole('switch', { name: 'Highlight hubs' })).toBeVisible();
    const emit = (target, type, detail) => page.evaluate(([target, type, detail]) => {
      (target === 'network' ? window.__helios.network : window.__helios).dispatchEvent(new CustomEvent(type, { detail }));
    }, [target, type, detail]);
    const heard = () => page.evaluate(() => window.__view.heard.splice(0).sort((a, b) => a[0].localeCompare(b[0])));
    const drawn = () => page.evaluate(() => [window.__view.drawn.length, window.__view.plain]);
    const before = await drawn();

    // An attribute: each view hears it once and is drawn again once, however often it is told in a frame.
    await page.evaluate(() => {
      for (const name of ['Topic', 'Field']) window.__helios.network.dispatchEvent(new CustomEvent('attribute:defined', { detail: { scope: 'node', name } }));
    });
    expect(await heard()).toEqual([['alone', 'attributes', 'Topic'], ['alone', 'attributes', 'Field'], ['panel', 'attributes', 'Topic'], ['panel', 'attributes', 'Field']]);
    await frames(page, 4);
    expect(await drawn()).toEqual([before[0] + 2, 1]);

    // The engine's own attributes are not told; the selection is heard and draws nothing.
    await emit('network', 'attribute:defined', { scope: 'node', name: '_helios_visuals_position' });
    expect(await heard()).toEqual([]);
    await emit('helios', 'selection:changed', {});
    await emit('helios', 'mode:changed', {});
    await emit('helios', 'editing:changed', { enabled: true });
    await emit('network', 'topology:changed', {});
    expect((await heard()).map(([who, reason]) => `${who}:${reason}`)).toEqual([
      'alone:selection', 'alone:dimension', 'alone:editing', 'alone:topology',
      'panel:selection', 'panel:dimension', 'panel:editing', 'panel:topology',
    ]);
    await frames(page, 4);
    expect(await drawn()).toEqual([before[0] + 2, 1]);

    // Another network: the render function is drawn again, and the new network is the one that is followed.
    await page.evaluate(() => {
      window.__old = window.__helios.network;
      window.__helios.network = window.__network();
      window.__helios.dispatchEvent(new CustomEvent('network:replaced', { detail: {} }));
    });
    await expect(page.locator('#plain').getByText('Plain 2')).toBeVisible();
    expect((await heard()).map(([who, reason]) => `${who}:${reason}`)).toEqual(['alone:network', 'panel:network']);
    await page.evaluate(() => {
      window.__old.dispatchEvent(new CustomEvent('topology:changed', { detail: {} }));
      window.__helios.network.dispatchEvent(new CustomEvent('attribute:removed', { detail: { scope: 'edge', name: 'weight' } }));
    });
    expect(await heard()).toEqual([['alone', 'attributes', 'weight'], ['panel', 'attributes', 'weight']]);
    await frames(page, 4);
    expect(await drawn()).toEqual([before[0] + 4, 2]);

    // What left the page hears nothing.
    await page.evaluate(() => { for (const id of ['panel', 'alone', 'plain']) document.getElementById(id).remove(); });
    await frames(page, 1);
    await emit('helios', 'selection:changed', {});
    await emit('network', 'attribute:defined', { scope: 'node', name: 'Late' });
    await emit('helios', 'network:replaced', {});
    await frames(page, 2);
    expect(await heard()).toEqual([]);
    expect(await drawn()).toEqual([before[0] + 4, 2]);
    watch.assertClean();
  });

  test('watch runs a function now and when one of its keys changes, until the signal ends; workspace is the workspace around the view, or null', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, inPanel, { settings: SETTINGS, width: 420 });
    await expect(page.getByRole('switch', { name: 'Highlight hubs' })).toBeVisible();
    expect(await page.evaluate(async () => {
      const panel = document.getElementById('panel');
      const view = panel.viewInstance;
      const settings = view.settings;
      const seen = [];
      const lifetime = new AbortController();
      view.watch(['lab.sample.limit', 'lab.sample.depth'], (get) => seen.push([get('lab.sample.limit'), get('lab.sample.depth'), get('lab.sample.rim')]), lifetime.signal);
      settings.set('lab.sample.limit', 7);
      settings.set('lab.sample.depth', 4);
      // A key that is not watched.
      settings.set('lab.sample.rim', true);
      settings.set('lab.sample.threshold', 30);
      const before = seen.length;
      lifetime.abort();
      settings.set('lab.sample.limit', 9);
      // A signal that ended already: nothing runs.
      const late = [];
      view.watch(['lab.sample.limit'], () => late.push(1), lifetime.signal);
      return { seen, before, after: seen.length, late, workspace: view.workspace };
    })).toEqual({ seen: [[5, 3, false], [7, 3, false], [7, 4, false]], before: 3, after: 3, late: [], workspace: null });
    watch.assertClean();
  });
});
