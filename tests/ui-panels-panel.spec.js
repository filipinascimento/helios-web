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

  test('panels-panel-01: three tabs give a tab list named after the panel and a tab panel labelled by the selected tab', async ({ page }) => {
    await mountCustom(page, lab(), { settings: SETTINGS, width: 322 });
    const panel = page.locator('helios-panel');
    await expect(page.getByRole('region', { name: 'Custom insights' })).toHaveCount(1);
    await expect(panel.getByRole('heading', { name: 'Custom insights', level: 2 })).toBeVisible();
    const list = panel.getByRole('tablist', { name: 'Custom insights' });
    await expect(list.getByRole('tab')).toHaveCount(3);
    await expect(list.getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true');
    await expect(panel.getByRole('tabpanel', { name: 'Summary' })).toHaveCount(1);
    const wiring = await page.evaluate(() => {
      const panel = window.__ui.element;
      const content = panel.contentElement;
      const tabs = [...panel.querySelectorAll('[role="tab"]')];
      const selected = tabs.find((tab) => tab.getAttribute('aria-selected') === 'true');
      return {
        controls: tabs.every((tab) => tab.getAttribute('aria-controls') === content.id),
        labelled: content.getAttribute('aria-labelledby') === selected.id,
        order: [...panel.children].map((child) => child.localName),
        dataTab: panel.getAttribute('data-tab'),
        tab: panel.tab,
        dock: panel.getAttribute('data-dock'),
        open: panel.opened,
      };
    });
    expect(wiring).toEqual({ controls: true, labelled: true, order: ['helios-panel-header', 'helios-scroll-area'], dataTab: 'summary', tab: 'summary', dock: 'external', open: true });
    await panel.getByRole('tab', { name: 'Parameters' }).click();
    await expect(panel.getByRole('tabpanel', { name: 'Parameters' })).toHaveCount(1);
    await expect(panel.getByRole('spinbutton', { name: 'Sample size' })).toBeVisible();
  });

  test('panels-panel-02 and panels-header-01: one tab has no tab list; three tabs make a 72 pixel header', async ({ page }) => {
    await mountCustom(page, `({ lib, el }) => el('div', null,
      el(lib.HeliosPanel, { id: 'one', view: { id: 'lab.readout', name: 'Custom readout', render({ body }) { body.append(el('p', { text: 'Readout mounted' })); } } }),
      el(lib.HeliosPanel, { id: 'three', view: { id: 'lab.three', name: 'Three', icon: 'scene', tabs: { a: 'Alpha', b: 'Beta', c: 'Gamma' }, tabIcons: { a: 'nodes', b: 'edges', c: 'labels' }, render() {} } }))`, { width: 322 });
    const one = page.locator('#one');
    await expect(one.getByText('Readout mounted')).toBeVisible();
    await expect(one.getByRole('tab')).toHaveCount(0);
    await expect(one.getByRole('tablist')).toHaveCount(0);
    await expect(one.getByRole('tabpanel')).toHaveCount(0);
    const sizes = await page.evaluate(() => ({
      one: document.querySelector('#one helios-panel-header').getBoundingClientRect().height,
      three: document.querySelector('#three helios-panel-header').getBoundingClientRect().height,
      layout: document.querySelector('#three helios-panel-header').getAttribute('data-tab-layout'),
      tabs: Object.keys(document.querySelector('#one').spec.tabs),
      tab: document.querySelector('#one').tab,
    }));
    expect(Math.abs(sizes.one - 36)).toBeLessThanOrEqual(1);
    expect(Math.abs(sizes.three - 72)).toBeLessThanOrEqual(1);
    expect(sizes.layout).toBe('stacked');
    expect(sizes.tabs).toEqual(['main']);
    expect(sizes.tab).toBe('main');
  });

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

  test('panels-panel-04: closing aborts the signal; afterwards an event does not reach the view', async ({ page }) => {
    await mountCustom(page, lab(), { settings: SETTINGS, width: 322 });
    const panel = page.locator('helios-panel');
    await page.evaluate(() => window.__life.network.dispatchEvent(new Event('changed')));
    expect((await life(page)).heard).toEqual(['summary']);
    // A listener may keep the panel open.
    await page.evaluate(() => { window.__keep = (event) => event.preventDefault(); window.__ui.element.addEventListener('helios-before-close', window.__keep); });
    await panel.getByRole('button', { name: 'Close Custom insights' }).click();
    await expect(panel).toBeVisible();
    expect((await life(page)).stops).toEqual([]);
    await page.evaluate(() => window.__ui.element.removeEventListener('helios-before-close', window.__keep));
    await panel.getByRole('button', { name: 'Close Custom insights' }).click();
    await expect(panel).toBeHidden();
    expect(await life(page)).toMatchObject({ stops: ['summary'], cleanups: ['summary'] });
    expect(await eventsOf(page, 'helios-close')).toEqual([{ reason: 'user' }]);
    await page.evaluate(() => window.__life.network.dispatchEvent(new Event('changed')));
    expect((await life(page)).heard).toEqual(['summary']);
    expect(await page.evaluate(() => {
      const panel = window.__ui.element;
      return [panel.opened, panel.bodyElement.childElementCount, panel.tabSignal.aborted, panel.hasAttribute('data-open')];
    })).toEqual([false, 0, true, false]);
    // Opened again, the panel draws again.
    await page.evaluate(() => window.__ui.element.open());
    await expect(panel.getByRole('spinbutton', { name: 'Diffuse' })).toBeVisible();
    expect((await life(page)).starts).toEqual(['summary', 'summary']);
  });

  test('panels-panel-05 and core-life-01: a view that throws shows its message and "Try again"; a second panel keeps working', async ({ page }) => {
    await mountCustom(page, `({ lib, el }) => {
      window.__fail = true;
      window.__draws = 0;
      const broken = { id: 'lab.broken', name: 'Broken view', tabs: { a: 'Alpha', b: 'Beta' }, render({ body, tab }) {
        window.__draws += 1;
        body.append(el('p', { text: 'Half drawn' }));
        if (window.__fail) throw new Error('No data for ' + tab);
        body.append(el('p', { text: 'Drawn ' + tab }));
      } };
      const fine = { id: 'lab.fine', name: 'Fine view', render({ body }) { body.append(el('p', { text: 'Still here' })); } };
      return el('div', null, el(lib.HeliosPanel, { id: 'broken', view: broken }), el(lib.HeliosPanel, { id: 'fine', view: fine }));
    }`, { width: 322 });
    const broken = page.locator('#broken');
    const alert = broken.getByRole('alert');
    await expect(alert).toContainText('Broken view could not be shown');
    await expect(alert).toContainText('No data for a');
    await expect(broken.getByText('Half drawn')).toHaveCount(0);
    await expect(page.locator('#fine').getByText('Still here')).toBeVisible();
    // The error is logged once, and the tabs still work.
    expect(watch.errors.length).toBe(1);
    expect(watch.errors[0]).toContain('the panel "lab.broken" could not show its tab "a"');
    await broken.getByRole('tab', { name: 'Beta' }).click();
    await expect(alert).toContainText('No data for b');
    expect(watch.errors.length).toBe(2);
    await page.evaluate(() => { window.__fail = false; });
    await alert.getByRole('button', { name: 'Try again' }).click();
    await expect(broken.getByText('Drawn b')).toBeVisible();
    await expect(broken.getByRole('alert')).toHaveCount(0);
    expect(await page.evaluate(() => window.__draws)).toBe(3);
    watch.errors.length = 0;
  });

  test('panels-panel-06: a tab the panel does not have gives the first tab; resolveTab maps an old id; openTab opens first', async ({ page }) => {
    await mountCustom(page, `({ lib, el }) => {
      const spec = (${LAB})(el);
      return el('div', null,
        el(lib.HeliosPanel, { id: 'unknown', view: spec, tab: 'nonexistent' }),
        el(lib.HeliosPanel, { id: 'mapped', view: spec, tab: 'debug' }),
        el(lib.HeliosPanel, { id: 'opens', view: { ...spec, id: 'lab.opens', openTab: 'parameters' } }));
    }`, { settings: SETTINGS, width: 322 });
    const shown = () => page.evaluate(() => ['unknown', 'mapped', 'opens'].map((id) => {
      const panel = document.getElementById(id);
      return [panel.tab, panel.getAttribute('data-tab'), panel.querySelector('[role="tab"][aria-selected="true"]').textContent.trim()];
    }));
    expect(await shown()).toEqual([['summary', 'summary', 'Summary'], ['history', 'history', 'History'], ['parameters', 'parameters', 'Parameters']]);
    await page.evaluate(() => {
      document.getElementById('unknown').tab = 'debug';
      document.getElementById('mapped').show('nope');
      document.getElementById('opens').setAttribute('tab', 'history');
    });
    await frames(page);
    expect(await shown()).toEqual([['history', 'history', 'History'], ['summary', 'summary', 'Summary'], ['history', 'history', 'History']]);
  });

  test('a tab whose capabilities the scope lacks is not listed; it returns with the capability, and a shown tab that goes gives way to the first', async ({ page }) => {
    await mountCustom(page, `({ lib, el }) => {
      const spec = (${LAB})(el);
      return window.__record(el(lib.HeliosPanel, { id: 'gated', view: { ...spec, id: 'lab.gated', tabRequires: { parameters: ['lab'], history: ['files'] } } }));
    }`, { settings: SETTINGS, width: 322 });
    const panel = page.locator('#gated');
    // The scope may use files and lacks "lab": that tab is not listed, and asking for it shows the first tab.
    await page.evaluate(() => { window.__ui.scope.capabilities = { lab: false }; });
    await expect(panel.getByRole('tab')).toHaveText(['Summary', 'History']);
    await page.evaluate(() => { document.getElementById('gated').show('parameters'); });
    await frames(page);
    expect(await page.evaluate(() => [document.getElementById('gated').tab, document.getElementById('gated').getAttribute('data-tab')])).toEqual(['summary', 'summary']);
    // With the capability the tab is listed in its place and can be shown.
    await page.evaluate(() => { window.__ui.scope.capabilities = { lab: true }; });
    await expect(panel.getByRole('tab')).toHaveText(['Summary', 'Parameters', 'History']);
    await panel.getByRole('tab', { name: 'Parameters' }).click();
    await expect(panel.getByRole('tab', { name: 'Parameters' })).toHaveAttribute('aria-selected', 'true');
    const before = await life(page);
    // The capability goes while its tab is shown: the first tab is shown, and the lifetime of the tab ends once.
    await page.evaluate(() => { window.__ui.scope.capabilities = { lab: false }; });
    await expect(panel.getByRole('tab')).toHaveText(['Summary', 'History']);
    await expect(panel.getByRole('tab', { name: 'Summary' })).toHaveAttribute('aria-selected', 'true');
    const after = await life(page);
    expect(after.stops.length - before.stops.length).toBe(1);
    expect(after.stops.at(-1)).toBe('parameters');
    expect(after.starts.at(-1)).toBe('summary');
    // A capability that changes nothing of the tabs draws nothing again.
    await page.evaluate(() => { window.__ui.scope.capabilities = { lab: false, other: true }; });
    await frames(page);
    expect((await life(page)).starts.length).toBe(after.starts.length);
    // When no tab can be used, the first stays.
    await page.evaluate(() => {
      const panel = document.getElementById('gated');
      panel.view = { ...window.__lab, id: 'lab.none', tabRequires: { summary: ['lab'], parameters: ['lab'], history: ['lab'] } };
    });
    await frames(page);
    expect(await page.evaluate(() => [document.getElementById('gated').tab, document.getElementById('gated').querySelectorAll('[role="tab"]').length])).toEqual(['summary', 0]);
  });

  test('panels-panel-07: the width is limited to 240 to 650 pixels', async ({ page }) => {
    await mountCustom(page, lab(), { settings: SETTINGS, width: 322 });
    expect(await page.evaluate(() => {
      const { lib, element: panel } = window.__ui;
      const out = [panel.width];
      panel.width = 100;
      out.push(panel.width);
      panel.width = 900;
      out.push(panel.width);
      panel.width = 400.4;
      out.push(panel.width);
      const wide = new lib.HeliosPanel();
      wide.view = { ...window.__lab, id: 'lab.wide', width: 390 };
      window.__ui.frame.append(wide);
      return wide.updateComplete.then(() => [...out, wide.width, lib.clampPanelWidth(10), lib.clampPanelWidth(1000), wide.serializeState().width]);
    })).toEqual([322, 240, 650, 400, 390, 240, 650, 390]);
  });

  test('panels-panel-08: the 0.12 attributes and methods work', async ({ page }) => {
    await mountCustom(page, `({ el }) => {
      const holder = el('div');
      holder.innerHTML = '<helios-panel heading="Notes" panel-icon="data" collapsed dock="free"><p>Body text</p></helios-panel>';
      return holder;
    }`, { width: 322 });
    const panel = page.locator('helios-panel');
    await expect(panel.getByRole('heading', { name: 'Notes' })).toBeVisible();
    await expect(panel.getByText('Body text')).toBeHidden();
    expect(await page.evaluate(() => {
      const panel = document.querySelector('helios-panel');
      return [panel.collapsed, panel.icon, panel.querySelector('.helios-panel-header__icon').dataset.icon, panel.dock, panel.getAttribute('data-dock'),
        panel.spec, panel.ensureBuilt() === panel, panel.querySelector('p').parentNode === panel.bodyElement];
    })).toEqual([true, 'data', 'data', 'float', 'float', null, true, true]);
    // The properties of the 0.12 element: `panelIcon` is `icon`, `panelId` the attribute `panel-id`, `bodyEl` the body.
    expect(await page.evaluate(async () => {
      const panel = document.querySelector('helios-panel');
      const read = panel.panelIcon;
      panel.panelIcon = 'layout';
      panel.panelId = 'notes';
      await panel.updateComplete;
      const out = [read, panel.icon, panel.panelIcon, panel.querySelector('.helios-panel-header__icon').dataset.icon, panel.getAttribute('panel-id'), panel.heading, panel.bodyEl === panel.bodyElement];
      panel.panelIcon = 'data';
      await panel.updateComplete;
      return out;
    })).toEqual(['data', 'layout', 'layout', 'layout', 'notes', 'Notes', true]);
    await page.evaluate(() => document.querySelector('helios-panel').setCollapsed(false));
    await expect(panel.getByText('Body text')).toBeVisible();
    await page.evaluate(() => document.querySelector('helios-panel').toggleCollapsed());
    await expect(panel.getByText('Body text')).toBeHidden();
    await page.evaluate(() => {
      const panel = document.querySelector('helios-panel');
      panel.toggleCollapsed();
      const note = document.createElement('p');
      note.textContent = 'Replaced';
      panel.setContent(note);
      // Content appended to the panel goes to its body.
      const late = document.createElement('p');
      late.textContent = 'Added later';
      panel.append(late);
    });
    await expect(panel.getByText('Replaced')).toBeVisible();
    await expect(panel.getByText('Added later')).toBeVisible();
    await expect(panel.getByText('Body text')).toHaveCount(0);
    expect(await page.evaluate(() => [...document.querySelector('helios-panel').children].map((child) => child.localName))).toEqual(['helios-panel-header', 'helios-scroll-area']);
  });

  test('panels-panel-09: a collapsed panel keeps its view alive and shows the same elements when expanded', async ({ page }) => {
    await mountCustom(page, lab(`{ collapsible: true, style: {} }`), { settings: SETTINGS, width: 322 });
    const panel = page.locator('helios-panel');
    await page.evaluate(() => { window.__before = window.__ui.element.querySelector('helios-setting'); });
    await panel.getByRole('button', { name: 'Collapse Custom insights' }).click();
    await expect(panel.getByRole('spinbutton', { name: 'Diffuse' })).toBeHidden();
    await expect(panel.getByRole('tablist')).toHaveCount(0);
    await expect(panel.getByRole('heading', { name: 'Custom insights' })).toBeVisible();
    expect(await life(page)).toMatchObject({ starts: ['summary'], stops: [], cleanups: [] });
    expect(await eventsOf(page, 'helios-collapse-change')).toEqual([{ collapsed: true }]);
    expect(await page.evaluate(() => {
      const panel = window.__ui.element;
      return [panel.collapsed, panel.hasAttribute('data-collapsed'), panel.tabSignal.aborted, Math.round(panel.getBoundingClientRect().height) < 60, panel.serializeState().collapsed];
    })).toEqual([true, true, false, true, true]);
    // A refresh waits until the panel is expanded.
    await page.evaluate(() => window.__ui.element.refresh('network'));
    await frames(page);
    expect((await life(page)).starts).toEqual(['summary']);
    await page.evaluate(() => { window.__life.starts.length = 0; window.__ui.element.refresh('x'); });
    await panel.getByRole('button', { name: 'Expand Custom insights' }).click();
    await expect(panel.getByRole('tablist')).toHaveCount(1);
    await frames(page);
    expect((await life(page)).starts).toEqual(['summary']);
    // Without a pending refresh, expanding shows the very same elements.
    await page.evaluate(() => { window.__before = window.__ui.element.querySelector('helios-setting'); });
    await panel.getByRole('button', { name: 'Collapse Custom insights' }).click();
    await panel.getByRole('button', { name: 'Expand Custom insights' }).click();
    await expect(panel.getByRole('spinbutton', { name: 'Diffuse' })).toBeVisible();
    expect(await page.evaluate(() => window.__before === window.__ui.element.querySelector('helios-setting') && window.__before.isConnected)).toBe(true);
    expect((await life(page)).starts).toEqual(['summary']);
  });

  test('panels-panel-11: a docked panel has no border, radius or shadow of its own; in a window it has no background either', async ({ page }) => {
    await mountCustom(page, lab(`{ dock: 'right' }`), { settings: SETTINGS, width: 322 });
    const styles = () => page.evaluate(() => {
      const style = getComputedStyle(window.__ui.element);
      return { radius: style.borderTopLeftRadius, shadow: style.boxShadow, border: style.borderTopWidth, image: style.backgroundImage, color: style.backgroundColor, filter: style.backdropFilter ?? style.webkitBackdropFilter };
    });
    expect(await styles()).toMatchObject({ radius: '0px', shadow: 'none', border: '0px' });
    await page.evaluate(() => { window.__ui.element.dock = 'float'; });
    await frames(page);
    expect(await styles()).toMatchObject({ radius: '0px', shadow: 'none', border: '0px', image: 'none', color: 'rgba(0, 0, 0, 0)', filter: 'none' });
    expect(await page.evaluate(() => window.__ui.element.getAttribute('data-dock'))).toBe('float');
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

  test('panels-header-05: the header actions are named after the panel, report what was pressed, and follow the panel\'s properties', async ({ page }) => {
    await mountCustom(page, lab(), { settings: SETTINGS, width: 322 });
    const panel = page.locator('helios-panel');
    const pin = panel.getByRole('button', { name: 'Keep Custom insights open' });
    await expect(pin).toHaveAttribute('aria-pressed', 'false');
    await pin.click();
    await expect(pin).toHaveAttribute('aria-pressed', 'true');
    expect(await eventsOf(page, 'helios-pin-change')).toEqual([{ pinned: true }]);
    expect(await page.evaluate(() => [window.__ui.element.pinned, window.__ui.element.hasAttribute('data-pinned')])).toEqual([true, true]);
    // A value set by the container is not a press.
    await page.evaluate(() => { window.__ui.element.pinned = false; });
    await expect(pin).toHaveAttribute('aria-pressed', 'false');
    expect((await eventsOf(page, 'helios-pin-change')).length).toBe(1);
    await panel.getByRole('button', { name: 'Arrange Custom insights' }).click();
    expect(await eventsOf(page, 'helios-arrange-request')).toEqual([{ panelId: 'lab.insights', anchor: 'Arrange Custom insights' }]);
    await expect(panel.getByRole('button', { name: 'Collapse Custom insights' })).toHaveCount(0);
    expect(await page.evaluate(() => [...window.__ui.element.querySelectorAll('.helios-panel-header__actions > *')].map((button) => button.dataset.actionId))).toEqual(['pin', 'arrange', 'close']);
    // The buttons are kept when the list changes: only the new one is created.
    await page.evaluate(() => {
      const panel = window.__ui.element;
      window.__buttons = [...panel.querySelectorAll('.helios-panel-header__actions > *')];
      panel.dock = 'sheet';
      panel.sheetSize = 'half';
      panel.arrangeable = false;
    });
    const sheet = panel.getByRole('button', { name: 'Change sheet height · half' });
    await expect(sheet).toBeVisible();
    await sheet.click();
    expect(await eventsOf(page, 'helios-sheet-size-request')).toEqual([{ panelId: 'lab.insights' }]);
    expect(await page.evaluate(() => {
      const buttons = [...window.__ui.element.querySelectorAll('.helios-panel-header__actions > *')];
      return [buttons.map((button) => button.dataset.actionId), buttons[1] === window.__buttons[0], buttons[2] === window.__buttons[2]];
    })).toEqual([['sheet', 'pin', 'close'], true, true]);
    await page.evaluate(() => Object.assign(window.__ui.element, { closable: false, pinnable: false, dock: 'left' }));
    await expect(panel.locator('.helios-panel-header__actions > *')).toHaveCount(0);
    await page.evaluate(() => window.__ui.element.setAttribute('closable', 'true'));
    await expect(panel.getByRole('button', { name: 'Close Custom insights' })).toBeVisible();
  });

  test('a subclass adds an action, a service of the render context and its own error display', async ({ page }) => {
    await mountCustom(page, `({ lib, el }) => {
      class LabPanel extends lib.HeliosPanel {
        static tag = 'lab-panel';
        static actions = [
          { id: 'help', icon: 'search', label: (panel) => 'Help on ' + panel.heading, run: (panel, { anchor }) => { window.__help = [panel.panelId, anchor.getAttribute('aria-label')]; } },
          ...lib.HeliosPanel.actions.filter((action) => action.id === 'close'),
        ];
        createContext(tab, signal) { return { ...super.createContext(tab, signal), lab: { answer: 42 } }; }
        renderError(error) { return el('p', { class: 'lab-error', text: 'Lab says: ' + error.message }); }
      }
      window.__sawContext = null;
      const spec = { id: 'lab.custom', name: 'Custom', tabs: { a: 'Alpha', b: 'Beta' }, render(context) {
        window.__sawContext = { keys: Object.keys(context).sort(), answer: context.lab.answer, tab: context.tab, body: context.body === context.panel.bodyElement, ui: typeof context.ui.group, params: context.params, settings: context.settings === window.__ui?.settings };
        if (context.tab === 'b') throw new Error('nothing for b');
        context.body.append(el('p', { text: 'Drawn' }));
      } };
      return el(LabPanel, { view: spec, params: { channel: 'size' } });
    }`, { width: 322 });
    const panel = page.locator('lab-panel');
    await expect(panel.getByText('Drawn')).toBeVisible();
    expect(await page.evaluate(() => window.__sawContext)).toMatchObject({
      keys: ['body', 'helios', 'lab', 'panel', 'params', 'settings', 'signal', 'tab', 'ui'], answer: 42, tab: 'a', body: true, ui: 'function', params: { channel: 'size' },
    });
    await panel.getByRole('button', { name: 'Help on Custom' }).click();
    expect(await page.evaluate(() => window.__help)).toEqual(['lab.custom', 'Help on Custom']);
    expect(await page.evaluate(() => [...document.querySelector('lab-panel').querySelectorAll('.helios-panel-header__actions > *')].map((button) => button.dataset.actionId))).toEqual(['help', 'close']);
    // The classes of the panel it extends are on the host: its rules apply.
    await expect(panel).toHaveClass(/helios-panel/);
    await panel.getByRole('tab', { name: 'Beta' }).click();
    await expect(panel.locator('.lab-error')).toHaveText('Lab says: nothing for b');
    expect(watch.errors.length).toBe(1);
    watch.errors.length = 0;
  });

  test('focus: a press marks the panel once; focusPanel moves focus to the selected tab; Escape closes an unpinned panel in a window only', async ({ page }) => {
    await mountCustom(page, `({ lib, el }) => {
      const spec = (${LAB})(el);
      const single = { id: 'lab.single', name: 'Single', render({ body, ui }) { body.append(ui.group('Only', ui.setting('lab.depth'))); } };
      return el('div', null, window.__record(el(lib.HeliosPanel, { id: 'first', view: spec, style: { blockSize: '200px' } })), el(lib.HeliosPanel, { id: 'second', view: single }));
    }`, { settings: SETTINGS, width: 322 });
    const first = page.locator('#first');
    await first.getByRole('heading', { name: 'Custom insights' }).click();
    expect(await eventsOf(page, 'helios-panel-focus')).toEqual([{ panelId: 'lab.insights' }]);
    await first.getByRole('spinbutton', { name: 'Diffuse' }).focus();
    expect((await eventsOf(page, 'helios-panel-focus')).length).toBe(1);
    // The workspace keeps one focused panel: it takes the mark away, and the next press sets it again.
    await page.evaluate(() => document.getElementById('first').removeAttribute('data-focus'));
    await first.getByRole('heading', { name: 'Custom insights' }).click();
    expect((await eventsOf(page, 'helios-panel-focus')).length).toBe(2);
    await expect(first).toHaveAttribute('data-focus', '');
    const focused = () => page.evaluate(() => {
      const active = document.activeElement;
      return [active.getAttribute('role') ?? active.localName, active.getAttribute('aria-label') ?? active.textContent.trim(), active.closest('helios-panel')?.id];
    });
    expect(await page.evaluate(() => document.getElementById('first').focusPanel())).toBe(true);
    expect(await focused()).toEqual(['tab', 'Summary', 'first']);
    expect(await page.evaluate(() => document.getElementById('second').focusPanel())).toBe(true);
    expect((await focused())[2]).toBe('second');
    await expect(page.locator('#second')).toHaveAttribute('data-focus', '');
    expect(await page.evaluate(() => document.getElementById('first').focusPanel({ target: 'pin' }))).toBe(true);
    expect(await focused()).toEqual(['button', 'Keep Custom insights open', 'first']);
    // In a dock Escape is left to the fields.
    await page.keyboard.press('Escape');
    await expect(first).toBeVisible();
    await page.evaluate(() => Object.assign(document.getElementById('first'), { dock: 'float', pinned: true }));
    await page.keyboard.press('Escape');
    await expect(first).toBeVisible();
    await page.evaluate(() => { document.getElementById('first').pinned = false; });
    await page.keyboard.press('Escape');
    await expect(first).toBeHidden();
    expect(await eventsOf(page, 'helios-close')).toEqual([{ reason: 'escape' }]);
  });

  test('panels-state-02: the state round-trips; the 0.12 shape gives a floating panel at that position; one event per change', async ({ page }) => {
    await mountCustom(page, lab(), { settings: SETTINGS, width: 322 });
    expect(await page.evaluate(() => window.__ui.element.serializeState())).toEqual({ key: 'lab.insights', tab: 'summary', dock: 'external', pinned: false, width: 322 });
    await page.evaluate(() => { window.__life.events.length = 0; window.__ui.element.restoreState({ position: { x: 40, y: 80 }, dock: 'free', width: 900, collapsed: true, junk: 1, key: 'other' }); });
    await frames(page);
    expect(await page.evaluate(() => {
      const panel = window.__ui.element;
      return [panel.dock, panel.width, panel.position, panel.collapsed, panel.panelId, panel.serializeState()];
    })).toEqual(['float', 650, { x: 40, y: 80 }, true, 'lab.insights', { key: 'lab.insights', tab: 'summary', dock: 'float', pinned: false, width: 650, x: 40, y: 80, collapsed: true }]);
    const changes = await eventsOf(page, 'helios-state-change');
    expect(changes.length).toBe(1);
    expect(changes[0].state).toMatchObject({ dock: 'float', width: 650, collapsed: true });
    await page.evaluate(() => { window.__life.events.length = 0; window.__ui.element.restoreState({ tab: 'history', pinned: true, height: 300, collapsed: false }); });
    await frames(page);
    await expect(page.locator('helios-panel').getByText('Nothing was run yet.')).toBeVisible();
    expect(await page.evaluate(() => window.__ui.element.serializeState())).toEqual({ key: 'lab.insights', tab: 'history', dock: 'float', pinned: true, width: 650, x: 40, y: 80, height: 300 });
    // A second panel restored from the state of the first shows the same.
    expect(await page.evaluate(async () => {
      const { lib, element, frame } = window.__ui;
      const copy = new lib.HeliosPanel();
      copy.view = window.__lab;
      copy.restoreState(element.serializeState());
      frame.append(copy);
      await copy.updateComplete;
      await copy.updateComplete;
      return copy.serializeState();
    })).toEqual({ key: 'lab.insights', tab: 'history', dock: 'float', pinned: true, width: 650, x: 40, y: 80, height: 300 });
  });

  test('panels-registry-02: a view named by id is found in the registry, appears when it is registered, and is drawn again when it is replaced', async ({ page }) => {
    await mountCustom(page, `({ lib, el, scope }) => {
      const registry = window.__registry = new lib.UIRegistry({ parent: lib.defaultRegistry });
      scope.registry = registry;
      window.__stops = [];
      window.__late = (name, text) => ({ id: 'lab.late', name, icon: 'data', render({ body, signal }) {
        signal.addEventListener('abort', () => window.__stops.push(text));
        body.append(el('p', { text }));
      } });
      return el(lib.HeliosPanel, { view: 'lab.late' });
    }`, { width: 322 });
    const panel = page.locator('helios-panel');
    await expect(panel.getByText('There is no panel named "lab.late".')).toBeVisible();
    await page.evaluate(() => window.__registry.panels.register(window.__late('Late panel', 'Late content')));
    await expect(panel.getByText('Late content')).toBeVisible();
    await expect(panel.getByRole('heading', { name: 'Late panel' })).toBeVisible();
    expect(await page.evaluate(() => [window.__ui.element.panelId, window.__ui.element.spec.id, window.__ui.element.icon])).toEqual(['lab.late', 'lab.late', 'data']);
    expect(await page.evaluate(() => {
      try {
        window.__registry.panels.register(window.__late('Again', 'Again'));
        return 'registered';
      } catch (error) {
        return error.message;
      }
    })).toContain('already registered');
    await page.evaluate(() => window.__registry.panels.register(window.__late('Replaced panel', 'New content'), { replace: true }));
    await expect(panel.getByText('New content')).toBeVisible();
    await expect(panel.getByText('Late content')).toHaveCount(0);
    await expect(panel.getByRole('heading', { name: 'Replaced panel' })).toBeVisible();
    expect(await page.evaluate(() => window.__stops)).toEqual(['Late content']);
    await page.evaluate(() => window.__registry.panels.unregister('lab.late'));
    await expect(panel.getByText('There is no panel named "lab.late".')).toBeVisible();
    expect(await page.evaluate(() => window.__stops)).toEqual(['Late content', 'New content']);
  });

  test('panels-section-07 in the page: a section shown alone has the section\'s name, no tabs and the group without its heading bar', async ({ page }) => {
    await mountCustom(page, `({ lib, el, scope }) => {
      const spec = (${LAB})(el);
      const registry = new lib.UIRegistry({ parent: lib.defaultRegistry });
      registry.panels.register(spec);
      scope.registry = registry;
      return el('div', null,
        el(lib.HeliosPanel, { id: 'direct', view: spec, section: 'shading' }),
        el(lib.HeliosPanel, { id: 'byid', view: 'shading' }),
        el(lib.HeliosPanel, { id: 'missing', view: spec, section: 'nowhere' }));
    }`, { settings: SETTINGS, width: 322 });
    for (const id of ['direct', 'byid']) {
      const panel = page.locator(`#${id}`);
      await expect(panel.getByRole('heading', { name: 'Shading' })).toBeVisible();
      await expect(panel.getByRole('tablist')).toHaveCount(0);
      await expect(panel.getByRole('spinbutton', { name: 'Specular' })).toBeVisible();
      await expect(panel.getByRole('spinbutton', { name: 'Sample size' })).toHaveCount(0);
      await expect(panel.getByRole('button', { name: 'Open Shading as a separate panel' })).toHaveCount(0);
      expect(await page.evaluate((id) => {
        const panel = document.getElementById(id);
        const group = panel.sectionElement('shading');
        return [panel.panelId, panel.heading, panel.icon, panel.getAttribute('data-tab'), panel.serializeState().tab, group.headingHidden, group.parentNode === panel.bodyElement, panel.bodyElement.childElementCount, panel.querySelectorAll('.helios-setting-group__heading:not([hidden])').length];
      }, id)).toEqual(['shading', 'Shading', 'analyze', null, null, true, true, 1, 0]);
    }
    // The owner's tab was drawn into an element that is never shown, and that draw ended at once.
    expect(await life(page)).toMatchObject({ starts: ['parameters', 'parameters'], stops: ['parameters', 'parameters'], cleanups: ['parameters', 'parameters'] });
    // The controls are bound to the store all the same.
    await page.evaluate(() => window.__ui.settings.set('lab.specular', 2));
    await expect(page.locator('#direct').getByRole('spinbutton', { name: 'Specular' })).toHaveValue('2');
    await expect(page.locator('#missing').getByText('The panel Custom insights has no section "nowhere" on this tab.')).toBeVisible();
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

  test('panels-columns-01 and -04: in a row dock the groups of a tab that declares columns flow into columns, and each panel decides by its own width', async ({ page }) => {
    await mountCustom(page, `({ lib, el }) => {
      const spec = (${LAB})(el);
      return el('div', { style: { display: 'flex', gap: '8px', alignItems: 'flex-start' } },
        el('div', { id: 'wide', style: { inlineSize: '900px', flex: 'none' } }, el(lib.HeliosPanel, { view: spec, dock: 'bottom', style: { blockSize: '170px' } })),
        el('div', { id: 'slim', style: { inlineSize: '500px', flex: 'none' } }, el(lib.HeliosPanel, { view: spec, dock: 'bottom', style: { blockSize: '170px' } })));
    }`, { settings: SETTINGS });
    await page.setViewportSize({ width: 1500, height: 700 });
    await frames(page, 4);
    const read = (id) => page.evaluate((id) => {
      const panel = document.querySelector(`#${id} helios-panel`);
      const body = panel.bodyElement;
      const header = panel.headerElement;
      const scroller = panel.contentElement.scroller;
      const boxes = body.columnElements.map((column) => column.getBoundingClientRect());
      return {
        columns: body.columns,
        layout: header.layout,
        header: Math.round(header.getBoundingClientRect().height),
        gutter: panel.contentElement.gutter,
        contentScrolls: scroller.scrollHeight > scroller.clientHeight + 1,
        widths: boxes.map((box) => Math.round(box.width)),
        inside: boxes.every((box) => box.bottom <= panel.getBoundingClientRect().bottom + 1),
        headerAbove: header.getBoundingClientRect().bottom <= panel.contentElement.getBoundingClientRect().top + 1,
      };
    }, id);
    const wide = await read('wide');
    expect(wide).toMatchObject({ columns: 3, layout: 'inline', header: 36, gutter: 'auto', contentScrolls: false, inside: true, headerAbove: true });
    expect(Math.max(...wide.widths) - Math.min(...wide.widths)).toBeLessThanOrEqual(12);
    // 500 pixels are under the 580 where columns begin.
    expect(await read('slim')).toMatchObject({ columns: 0, layout: 'stacked', gutter: 'stable' });
    // A tab that declares no columns is stacked at any width.
    await page.locator('#wide').getByRole('tab', { name: 'Parameters' }).click();
    await frames(page, 3);
    expect(await read('wide')).toMatchObject({ columns: 0, layout: 'inline', gutter: 'stable' });
    await page.locator('#wide').getByRole('tab', { name: 'Summary' }).click();
    await frames(page, 3);
    expect((await read('wide')).columns).toBe(3);
    // The second panel crosses the threshold alone when its row grows.
    await page.evaluate(() => { document.getElementById('slim').style.inlineSize = '640px'; });
    await frames(page, 4);
    expect(await read('slim')).toMatchObject({ columns: 2, gutter: 'auto' });
    expect((await read('wide')).columns).toBe(3);
    // Out of a row dock the same panel is stacked.
    await page.evaluate(() => { document.querySelector('#wide helios-panel').dock = 'right'; });
    await frames(page, 4);
    expect(await read('wide')).toMatchObject({ columns: 0, layout: 'stacked', gutter: 'stable' });
  });

  test('panels-header-03: at 710, 390, 322, 255 and 240 pixels the tabs and actions lie inside the header, above the content', async ({ page }) => {
    await mountCustom(page, lab(), { settings: SETTINGS, width: 710 });
    for (const width of [710, 390, 322, 255, 240]) {
      await page.evaluate((width) => { window.__ui.frame.style.inlineSize = `${width}px`; }, width);
      await frames(page, 4);
      const result = await page.evaluate(() => {
        const panel = window.__ui.element;
        const header = panel.headerElement;
        const head = header.getBoundingClientRect();
        const content = panel.contentElement.getBoundingClientRect();
        const inside = (element) => { const box = element.getBoundingClientRect(); return box.left >= head.left - 0.5 && box.right <= head.right + 0.5 && box.top >= head.top - 0.5 && box.bottom <= head.bottom + 0.5; };
        const title = header.titleElement.getBoundingClientRect();
        return {
          tabs: inside(header.tabBar),
          actions: [...header.querySelectorAll('.helios-panel-header__actions > *')].every(inside),
          above: head.bottom <= content.top + 0.5,
          title: title.width > 20 && title.height > 8,
          sideways: panel.scrollWidth - panel.clientWidth,
        };
      });
      expect(result, `at ${width}`).toEqual({ tabs: true, actions: true, above: true, title: true, sideways: 0 });
    }
  });

  test('a schema draws a panel of settings; its tab shows the sections of that tab', async ({ page }) => {
    await mountCustom(page, `({ lib, el }) => el(lib.HeliosPanel, { view: {
      id: 'lab.schema', name: 'Schema panel', tabs: { one: 'One', two: 'Two' },
      schema: { id: 'lab.schema', sections: [
        { id: 'sampling', title: 'Sampling', tab: 'one', items: ['lab.size'] },
        { id: 'shading', title: 'Shading', tab: 'two', items: ['lab.specular', 'lab.rough'] },
      ] },
    } })`, { settings: SETTINGS, width: 322 });
    const panel = page.locator('helios-panel');
    await expect(panel.getByRole('spinbutton', { name: 'Sample size' })).toBeVisible();
    await expect(panel.getByRole('spinbutton', { name: 'Specular' })).toHaveCount(0);
    await panel.getByRole('tab', { name: 'Two' }).click();
    await expect(panel.getByRole('spinbutton', { name: 'Specular' })).toBeVisible();
    await expect(panel.getByRole('spinbutton', { name: 'Sample size' })).toHaveCount(0);
    await panel.getByRole('spinbutton', { name: 'Roughness' }).fill('2');
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.__ui.settings.get('lab.rough'))).toBe(2);
  });

  test('a view class is created once, draws each tab, and receives refresh; a render function is drawn again once per frame with its scroll kept', async ({ page }) => {
    await mountCustom(page, `({ lib, el }) => {
      const log = window.__view = { created: 0, activated: [], refreshed: [], sections: [], draws: 0 };
      class CountsView {
        static id = 'lab.counts';
        static title = 'Counts';
        static tabs = { all: 'All', hubs: 'Hubs' };
        static sections = { top: { name: 'Top ten', tab: 'hubs' } };
        constructor() { log.created += 1; }
        activate({ tab, signal, params, body, panel }) {
          log.activated.push([tab, params.limit ?? null, body === panel.bodyElement, this.panel === panel, signal.aborted]);
          body.append(el('p', { text: 'Counts of ' + tab }));
        }
        refresh(reason, detail) { log.refreshed.push([reason, detail ?? null]); }
        renderSection(id, { signal }) {
          log.sections.push([id, signal.aborted]);
          const group = el(lib.HeliosSettingGroup, { heading: 'Top ten', section: id }, el('p', { text: 'Ten rows' }));
          return group;
        }
      }
      const tall = { id: 'lab.tall', name: 'Tall', render({ body }) {
        log.draws += 1;
        for (let index = 0; index < 40; index += 1) body.append(el('p', { text: 'Row ' + index, style: { margin: '0', blockSize: '24px' } }));
      } };
      return el('div', null,
        el(lib.HeliosPanel, { id: 'counts', view: CountsView, params: { limit: 5 } }),
        el(lib.HeliosPanel, { id: 'top', view: CountsView, section: 'top' }),
        el(lib.HeliosPanel, { id: 'tall', view: tall, style: { blockSize: '200px' } }));
    }`, { width: 322 });
    const counts = page.locator('#counts');
    await expect(counts.getByRole('heading', { name: 'Counts' })).toBeVisible();
    await expect(counts.getByText('Counts of all')).toBeVisible();
    await counts.getByRole('tab', { name: 'Hubs' }).click();
    await expect(counts.getByText('Counts of hubs')).toBeVisible();
    await expect(counts.getByText('Counts of all')).toHaveCount(0);
    await page.evaluate(() => document.getElementById('counts').refresh('network', { nodes: 3 }));
    await expect(page.locator('#top').getByText('Ten rows')).toBeVisible();
    await expect(page.locator('#top').getByRole('heading', { name: 'Top ten' })).toBeVisible();
    expect(await page.evaluate(() => {
      const panel = document.getElementById('counts');
      return { ...window.__view, instance: panel.viewInstance?.constructor.name, sectionInstance: document.getElementById('top').viewInstance !== panel.viewInstance };
    })).toEqual({
      created: 2,
      activated: [['all', 5, true, true, false], ['hubs', 5, true, true, false]],
      refreshed: [['network', { nodes: 3 }]],
      sections: [['top', false]],
      draws: 1,
      instance: 'CountsView',
      sectionInstance: true,
    });
    // Ten requests in one frame draw once, and the place in the list is kept.
    await page.evaluate(() => {
      const panel = document.getElementById('tall');
      panel.contentElement.scroller.scrollTop = 300;
      for (let index = 0; index < 10; index += 1) panel.refresh('network');
    });
    await frames(page, 3);
    expect(await page.evaluate(() => [window.__view.draws, document.getElementById('tall').contentElement.scroller.scrollTop])).toEqual([2, 300]);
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

  test('header="none" and header="tabs": the host draws its own header, or only the tabs show', async ({ page }) => {
    await mountCustom(page, `({ lib, el }) => {
      const spec = (${LAB})(el);
      return el('div', null,
        el(lib.HeliosPanel, { id: 'none', view: spec, header: 'none' }),
        el(lib.HeliosPanel, { id: 'tabs', view: spec, header: 'tabs', headingLevel: 4 }),
        el(lib.HeliosPanel, { id: 'onlyone', view: { id: 'lab.one', name: 'One view', render({ body }) { body.append(el('p', { text: 'One' })); } }, header: 'tabs' }));
    }`, { settings: SETTINGS, width: 322 });
    const none = page.locator('#none');
    await expect(none.locator('helios-panel-header')).toBeHidden();
    await expect(none.getByRole('spinbutton', { name: 'Diffuse' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Custom insights' })).toHaveCount(2);
    expect(await page.evaluate(() => {
      const panel = document.getElementById('none');
      return [panel.getAttribute('aria-label'), panel.hasAttribute('aria-labelledby'), panel.contentElement.getAttribute('role')];
    })).toEqual(['Custom insights', false, null]);
    const tabs = page.locator('#tabs');
    await expect(tabs.getByRole('tab')).toHaveCount(3);
    await expect(tabs.locator('helios-panel-header').getByRole('heading')).toHaveCount(0);
    await expect(tabs.locator('.helios-panel-header__actions')).toBeHidden();
    await tabs.getByRole('tab', { name: 'History' }).click();
    await expect(tabs.getByRole('tabpanel', { name: 'History' })).toHaveCount(1);
    // With one view there are no tabs to show: the header takes no room.
    await expect(page.locator('#onlyone helios-panel-header')).toBeHidden();
    await expect(page.locator('#onlyone').getByText('One', { exact: true })).toBeVisible();
  });
});
