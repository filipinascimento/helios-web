// The panel: docs/ui/spec/05_panels.md, sections 2, 7, 8 and 9.
// Lifetimes are ported from heliosweb-dev/tests/studio-panel.mjs, lines 100 to 122.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

const number = (label, value = 1, max = 100) => ({ type: 'number', default: value, ui: { label, controller: 'number', min: 0, max, step: 1 } });
const SETTINGS = {
  'lab.size': number('Sample size', 12),
  'lab.diffuse': number('Diffuse', 1, 2),
  'lab.specular': number('Specular', 1, 2),
  'lab.rough': number('Roughness', 1, 2),
  'lab.depth': number('Depth', 3),
  'lab.flag': { type: 'boolean', default: false, ui: { label: 'Keep order', controller: 'toggle' } },
};

// Defines window.__lab: a panel with three tabs that records its lifetimes.
const LAB = `(el) => {
  const life = window.__life = { starts: [], stops: [], cleanups: [], signals: {}, heard: [], network: new EventTarget(), events: [] };
  const spec = {
    id: 'lab.insights',
    name: 'Custom insights',
    icon: 'analyze',
    tabs: { summary: 'Summary', parameters: 'Parameters', history: 'History' },
    tabIcons: { summary: 'overview', parameters: 'attributes', history: 'history' },
    sections: { shading: { name: 'Shading', tab: 'parameters' } },
    columns: { summary: true },
    resolveTab: (tab) => (tab === 'debug' ? 'history' : tab),
    render({ body, tab, ui, signal }) {
      life.starts.push(tab);
      life.signals[tab] = signal;
      signal.addEventListener('abort', () => life.stops.push(tab));
      life.network.addEventListener('changed', () => life.heard.push(tab), { signal });
      if (tab === 'summary') {
        body.append(
          ui.group('Totals', ui.setting('lab.diffuse'), ui.setting('lab.rough'), ui.setting('lab.depth')),
          ui.group('Order', ui.setting('lab.flag')),
          ui.group('Sample', ui.setting('lab.size')));
      } else if (tab === 'parameters') {
        body.append(ui.group('Sampling', ui.setting('lab.size')), ui.part('shading', 'Shading', ui.setting('lab.specular')));
      } else {
        body.append(el('p', { text: 'Nothing was run yet.' }));
      }
      return () => life.cleanups.push(tab);
    },
  };
  window.__lab = spec;
  window.__record = (panel) => {
    for (const type of ['helios-tab-change', 'helios-pin-change', 'helios-collapse-change', 'helios-panel-focus', 'helios-arrange-request',
      'helios-sheet-size-request', 'helios-state-change', 'helios-before-close', 'helios-close', 'helios-open']) {
      panel.addEventListener(type, (event) => { if (event.target === panel) life.events.push({ type, detail: { ...event.detail, anchor: event.detail?.anchor?.getAttribute?.('aria-label') } }); });
    }
    return panel;
  };
  return spec;
}`;

const lab = (props = '{}') => `({ lib, el }) => {
  const spec = (${LAB})(el);
  return window.__record(el(lib.HeliosPanel, { view: spec, style: { blockSize: '320px' }, ...(${props}) }));
}`;

const life = (page) => page.evaluate(() => {
  const { starts, stops, cleanups, heard, events } = window.__life;
  return { starts, stops, cleanups, heard, events: events.map((event) => event.type) };
});
const eventsOf = (page, type) => page.evaluate((type) => window.__life.events.filter((event) => event.type === type).map((event) => event.detail), type);

test.describe('panel', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 1100, height: 700 });
  });
  test.afterEach(() => watch.assertClean());

  test('panels-panel-03: changing tab aborts the previous tab\'s signal once and calls its cleanup', async ({ page }) => {
    await mountCustom(page, lab(), { settings: SETTINGS, width: 322 });
    const panel = page.locator('helios-panel');
    expect(await life(page)).toMatchObject({ starts: ['summary'], stops: [], cleanups: [] });
    expect(await page.evaluate(() => window.__ui.element.tabSignal === window.__life.signals.summary)).toBe(true);
    await panel.getByRole('tab', { name: 'Parameters' }).click();
    expect(await life(page)).toMatchObject({ starts: ['summary', 'parameters'], stops: ['summary'], cleanups: ['summary'] });
    expect(await eventsOf(page, 'helios-tab-change')).toEqual([{ tab: 'summary', previous: null }, { tab: 'parameters', previous: 'summary' }]);
    expect(await page.evaluate(() => {
      const panel = window.__ui.element;
      return [panel.tabSignal === window.__life.signals.parameters, window.__life.signals.summary.aborted, panel.tabSignal.aborted, panel.getAttribute('data-tab'), panel.getAttribute('tab')];
    })).toEqual([true, true, false, 'parameters', 'parameters']);
    // The tab that is shown is not drawn again by a press.
    await panel.getByRole('tab', { name: 'Parameters' }).click();
    expect((await life(page)).starts).toEqual(['summary', 'parameters']);
    // show() without an argument is a redraw.
    await page.evaluate(() => window.__ui.element.show());
    expect(await life(page)).toMatchObject({ starts: ['summary', 'parameters', 'parameters'], stops: ['summary', 'parameters'], cleanups: ['summary', 'parameters'] });
    expect((await eventsOf(page, 'helios-tab-change')).length).toBe(2);
    // The keyboard chooses a tab too: selection follows focus.
    await panel.getByRole('tab', { name: 'Parameters' }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(panel.getByRole('tabpanel', { name: 'History' })).toHaveCount(1);
    await expect(panel.getByText('Nothing was run yet.')).toBeVisible();
  });

  test('panels-panel-12: moving a panel keeps the tab\'s lifetime, its elements and a value that was typed but not committed', async ({ page }) => {
    await mountCustom(page, `({ lib, el }) => {
      const spec = (${LAB})(el);
      const panel = window.__record(el(lib.HeliosPanel, { id: 'moved', view: spec, tab: 'parameters', style: { blockSize: '260px' } }));
      return el('div', null, el('div', { id: 'right', style: { inlineSize: '322px' } }, panel), el('div', { id: 'bottom', style: { inlineSize: '700px' } }), el('div', { id: 'window', style: { inlineSize: '300px' } }));
    }`, { settings: SETTINGS });
    const field = page.locator('#moved').getByRole('spinbutton', { name: 'Sample size' });
    await field.focus();
    await field.selectText();
    await page.keyboard.type('37');
    await page.evaluate(() => { window.__before = [...document.querySelectorAll('#moved helios-setting, #moved helios-setting-group')]; });
    for (const [host, dock] of [['bottom', 'bottom'], ['window', 'float'], ['right', 'right']]) {
      await page.evaluate(([host, dock]) => {
        const panel = document.getElementById('moved');
        document.getElementById(host).append(panel);
        panel.dock = dock;
      }, [host, dock]);
      await frames(page, 2);
      expect(await page.evaluate(() => {
        const panel = document.getElementById('moved');
        const now = [...panel.querySelectorAll('helios-setting, helios-setting-group')];
        return {
          same: now.length === window.__before.length && now.every((element, index) => element === window.__before[index]),
          aborted: panel.tabSignal.aborted,
          typed: panel.querySelector('input[type="number"], input').value,
          host: panel.parentNode.id,
          open: panel.opened,
        };
      })).toEqual({ same: true, aborted: false, typed: '37', host, open: true });
    }
    expect(await life(page)).toMatchObject({ starts: ['parameters'], stops: [], cleanups: [] });
    expect(await eventsOf(page, 'helios-close')).toEqual([]);
    // What was typed is still in the field (above), and it is committed as usual. A browser that
    // sends a blur when a focused field leaves the document has committed it already.
    await field.focus();
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.__ui.settings.get('lab.size'))).toBe(37);
    // A panel that leaves the document for good ends its lifetime, and draws again when it returns.
    await page.evaluate(() => { window.__gone = document.getElementById('moved'); window.__gone.remove(); });
    await frames(page, 1);
    expect(await life(page)).toMatchObject({ stops: ['parameters'], cleanups: ['parameters'] });
    expect(await eventsOf(page, 'helios-close')).toEqual([{ reason: 'removed' }]);
    await page.evaluate(() => document.getElementById('right').append(window.__gone));
    await expect(page.locator('#moved').getByRole('spinbutton', { name: 'Sample size' })).toBeVisible();
    expect((await life(page)).starts).toEqual(['parameters', 'parameters']);
  });

  test('core-life-03: a tab that is still drawing when another is shown leaves nothing behind', async ({ page }) => {
    await mountCustom(page, `({ lib, el }) => {
      const state = window.__async = { release: {}, cleanups: [], aborted: [] };
      const spec = { id: 'lab.slow', name: 'Slow view', tabs: { a: 'Alpha', b: 'Beta', c: 'Gamma' },
        async render({ body, tab, signal }) {
          await new Promise((resolve, reject) => { state.release[tab] = { resolve, reject }; });
          if (signal.aborted) { state.aborted.push(tab); return () => state.cleanups.push(tab); }
          body.append(el('p', { text: 'Loaded ' + tab }));
          return () => state.cleanups.push(tab);
        } };
      return el(lib.HeliosPanel, { view: spec });
    }`, { width: 322 });
    const panel = page.locator('helios-panel');
    await panel.getByRole('tab', { name: 'Beta' }).click();
    await page.evaluate(() => window.__async.release.a.resolve());
    await frames(page, 1);
    await expect(panel.getByText('Loaded a')).toHaveCount(0);
    // The cleanup of a draw that ended after its tab went is called at once.
    expect(await page.evaluate(() => [window.__async.aborted, window.__async.cleanups])).toEqual([['a'], ['a']]);
    // A draw that fails after its tab went is ignored.
    await panel.getByRole('tab', { name: 'Gamma' }).click();
    await page.evaluate(() => window.__async.release.b.reject(new Error('too late')));
    await frames(page, 1);
    await expect(panel.getByRole('alert')).toHaveCount(0);
    await page.evaluate(() => window.__async.release.c.resolve());
    await expect(panel.getByText('Loaded c')).toBeVisible();
    expect(await page.evaluate(() => window.__ui.element.bodyElement.childElementCount)).toBe(1);
    // A draw that fails while its tab is shown is reported.
    await panel.getByRole('tab', { name: 'Alpha' }).click();
    await page.evaluate(() => window.__async.release.a.reject(new Error('could not load')));
    await expect(panel.getByRole('alert')).toContainText('could not load');
    expect(await page.evaluate(() => window.__async.cleanups)).toEqual(['a', 'c']);
    expect(watch.errors.length).toBe(1);
    watch.errors.length = 0;
  });

  test('panels-section-03 and -04: a lent section exists once, leaves a "Show panel" row, and the same element returns when its panel closes', async ({ page }) => {
    await mountCustom(page, `({ lib, el }) => {
      const spec = (${LAB})(el);
      return el('div', null,
        el(lib.HeliosPanel, { id: 'owner', view: spec, tab: 'parameters' }),
        el(lib.HeliosPanel, { id: 'part', view: spec, section: 'shading' }));
    }`, { settings: SETTINGS, width: 322 });
    const owner = page.locator('#owner');
    const part = page.locator('#part');
    const count = () => page.evaluate(() => [...document.querySelectorAll('helios-setting-group')].filter((group) => group.section === 'shading').length);
    // Before the hand-over each panel drew its own.
    expect(await count()).toBe(2);
    expect(await page.evaluate(() => {
      const owner = document.getElementById('owner');
      window.__group = owner.sectionElement('shading');
      window.__next = window.__group.nextElementSibling;
      window.__previous = window.__group.previousElementSibling;
      return [owner.lendSection('shading', document.getElementById('part')), owner.lentSections];
    })).toEqual([true, ['shading']]);
    expect(await count()).toBe(1);
    const row = owner.locator('.helios-panel__detached');
    await expect(row).toContainText('Shading');
    await expect(owner.getByRole('spinbutton', { name: 'Specular' })).toHaveCount(0);
    await expect(part.getByRole('spinbutton', { name: 'Specular' })).toBeVisible();
    expect(await page.evaluate(() => {
      const group = window.__group;
      const row = document.querySelector('#owner .helios-panel__detached');
      return [group.parentNode === document.getElementById('part').bodyElement, group.headingHidden, row.previousElementSibling === window.__previous, document.getElementById('part').sectionElement('shading') === group];
    })).toEqual([true, true, true, true]);
    // "Show panel" focuses the section's panel and its pin.
    await row.getByRole('button', { name: 'Show panel' }).click();
    expect(await page.evaluate(() => [document.activeElement.getAttribute('aria-label'), document.activeElement.closest('helios-panel').id, document.getElementById('part').hasAttribute('data-focus')])).toEqual(['Keep Shading open', 'part', true]);
    // Changing the owner's tab leaves the section where it is; coming back hands over what was drawn then.
    await owner.getByRole('tab', { name: 'Summary' }).click();
    await expect(part.getByRole('spinbutton', { name: 'Specular' })).toBeVisible();
    expect(await count()).toBe(1);
    await owner.getByRole('tab', { name: 'Parameters' }).click();
    await expect(row).toHaveCount(1);
    expect(await count()).toBe(1);
    await expect(part.getByRole('spinbutton', { name: 'Specular' })).toBeVisible();
    // Closing the section's panel puts the very element it showed back in its place.
    expect(await page.evaluate(() => {
      const part = document.getElementById('part');
      window.__shown = part.sectionElement('shading');
      part.close();
      const owner = document.getElementById('owner');
      const back = owner.sectionElement('shading');
      return [back === window.__shown, back.parentNode === owner.bodyElement, back.headingHidden, owner.querySelectorAll('.helios-panel__detached').length, owner.lentSections, back.previousElementSibling?.localName];
    })).toEqual([true, true, false, 0, [], 'helios-setting-group']);
    await expect(part).toBeHidden();
    await expect(owner.getByRole('spinbutton', { name: 'Specular' })).toBeVisible();
    await expect(owner.getByRole('button', { name: 'Open Shading as a separate panel' })).toBeVisible();
    expect(await count()).toBe(1);
  });

  test('core-life-04: when Helios shows another network the view is asked to refresh, and a panel that left hears nothing', async ({ page }) => {
    await mountCustom(page, `({ lib, el, scope }) => {
      const helios = window.__helios = new EventTarget();
      scope.helios = helios;
      const log = window.__log = { draws: 0, refreshed: [], saw: [] };
      class NetView {
        static id = 'lab.net';
        static title = 'Network view';
        activate({ body }) { body.append(el('p', { text: 'A view' })); }
        refresh(reason) { log.refreshed.push(reason); }
      }
      const plain = { id: 'lab.plain', name: 'Plain', render({ body, helios }) { log.draws += 1; log.saw.push(helios === window.__helios); body.append(el('p', { text: 'Drawn ' + log.draws })); } };
      return el('div', null, el(lib.HeliosPanel, { id: 'view', view: NetView }), el(lib.HeliosPanel, { id: 'plain', view: plain }));
    }`, { width: 322 });
    await expect(page.locator('#plain').getByText('Drawn 1')).toBeVisible();
    await page.evaluate(() => {
      window.__helios.dispatchEvent(new CustomEvent('network:replaced'));
      window.__helios.dispatchEvent(new CustomEvent('network:replaced'));
    });
    await expect(page.locator('#plain').getByText('Drawn 2')).toBeVisible();
    await frames(page, 2);
    expect(await page.evaluate(() => window.__log)).toEqual({ draws: 2, refreshed: ['network', 'network'], saw: [true, true] });
    // A panel that was removed no longer listens to Helios.
    await page.evaluate(() => { document.getElementById('view').remove(); document.getElementById('plain').remove(); });
    await frames(page, 1);
    await page.evaluate(() => window.__helios.dispatchEvent(new CustomEvent('network:replaced')));
    await frames(page, 2);
    expect(await page.evaluate(() => window.__log)).toMatchObject({ draws: 2, refreshed: ['network', 'network'] });
  });
});
