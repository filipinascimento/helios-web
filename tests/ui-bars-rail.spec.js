import { expect, test } from '@playwright/test';
import { frames, mountWorkspace, resizeBox } from './ui-docks-helpers.js';
import { expectForcedBoundaries, mountCustom, openGallery, readBoundaries, watchPage } from './ui-helpers.js';

// The navigation rail (08, section 6): the launcher of panels at the start edge of a workspace.

const settle = (page) => page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

// A rail in a box, with what a workspace gives it: `window.__r`.
async function mountRail(page, { props = {}, expanded = false, strip = false, width = 0, height = 900, network = true, documents = 'saved', commands = true, focus = 'data', open = ['data', 'scene'], files = true } = {}) {
  await page.addInitScript((options) => { window.__railOptions = options; }, { props, expanded, strip, width, height, network, documents, commands, focus, open, files });
  await mountCustom(page, ({ lib, el, scope, settings }) => {
    const options = window.__railOptions;
    const r = { calls: [], events: [] };
    const registry = new lib.UIRegistry({ parent: lib.defaultRegistry });
    for (const panel of [
      { id: 'workspace', name: 'Workspace', shortName: 'Home', group: 'Project', icon: 'workspace' },
      { id: 'data', name: 'Network data', shortName: 'Data', group: 'Data', icon: 'data', openTab: 'nodes', tabs: { network: 'Network', nodes: 'Nodes' } },
      { id: 'inspect', name: 'Inspect & select', shortName: 'Inspect', group: 'Data', icon: 'inspect' },
      { id: 'analyze', name: 'Analyze', group: 'Data', icon: 'analyze' },
      { id: 'mapping', name: 'Appearance', shortName: 'Style', group: 'View', icon: 'mapping' },
      { id: 'layout', name: 'Layout', group: 'View', icon: 'layout-run' },
      { id: 'scene', name: 'Scene', group: 'View', icon: 'scene' },
      { id: 'export', name: 'Export', group: 'Output', icon: 'export' },
    ]) registry.panels.register({ ...panel, render() {} });
    const listeners = new Set();
    const arrangement = {
      focus: options.focus,
      open: new Set(options.open),
      isOpen: (id) => arrangement.open.has(id),
      openKeys: () => [...arrangement.open],
      subscribe: (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
      set(focus, open) {
        arrangement.focus = focus;
        arrangement.open = new Set(open);
        for (const listener of [...listeners]) listener({ type: 'focus' });
      },
    };
    const state = { selectedNodes: new Set([1, 2, 3]), selectedEdges: new Set() };
    scope.helios = {
      network: { nodeCount: 77, edgeCount: 254, on: () => () => {} },
      behaviors: { has: () => true, get: (name) => (name === 'selection' ? { state } : null) },
      scheduler: { getLayoutState: () => 'stopped' },
      on: () => () => {},
    };
    scope.registry = registry;
    scope.capabilities = { helios: true, network: options.network, selection: true, files: options.files };
    if (options.documents) {
      const model = new EventTarget();
      model.state = options.documents;
      model.current = () => ({ id: 'demo', saved: null });
      model.save = async () => { r.calls.push(['documents.save']); };
      scope.documents = model;
    }
    if (options.commands) {
      const collection = new lib.CommandCollection();
      r.enabled = { 'network.save': true, 'arrange.open': true };
      collection.set({ id: 'panel.open', run: (argument) => { r.calls.push(['panel.open', argument]); arrangement.set(argument.id, [...arrangement.open, argument.id]); } });
      for (const id of ['arrange.open', 'network.open', 'network.save', 'workspace.save']) {
        collection.set({ id, enabled: () => r.enabled[id] !== false, run: (argument) => { r.calls.push([id, argument?.source?.localName ?? null]); } });
      }
      scope.commands = collection;
      r.commands = collection;
    }
    lib.provide(scope, 'arrangement', arrangement);
    if (options.expanded) settings.register(lib.RAIL_EXPANDED_KEY, { type: 'boolean', default: true });
    const rail = el(lib.HeliosNavigationRail, options.strip ? { orientation: 'horizontal', ...options.props } : options.props);
    rail.addEventListener('helios-rail-select', (event) => {
      r.events.push([event.detail.kind, event.detail.id, event.detail.tab]);
      if (r.cancel) event.preventDefault();
    });
    rail.addEventListener('helios-rail-toggle', (event) => { r.events.push(['toggle', event.detail.expanded]); });
    Object.assign(r, { rail, registry, arrangement, scope, settings, lib });
    window.__r = r;
    return el('div', {
      id: 'rail-box',
      style: {
        position: 'relative',
        display: 'flex',
        flexDirection: options.strip ? 'column' : 'row',
        justifyContent: options.strip ? 'flex-end' : 'flex-start',
        inlineSize: options.strip ? `${options.width || 390}px` : 'max-content',
        blockSize: `${options.height}px`,
        overflow: 'hidden',
      },
    }, rail);
  });
  await page.evaluate(() => window.__r.rail.updateComplete);
  await settle(page);
}

// What the rail shows.
const read = (page) => page.evaluate(() => {
  const { rail } = window.__r;
  const tools = rail.querySelector('.helios-navigation-rail__tools');
  const face = (button) => button.querySelector('.helios-navigation-rail__item-label').textContent;
  const shown = (element) => Boolean(element) && element.getClientRects().length > 0;
  return {
    expanded: rail.expanded,
    items: [...tools.querySelectorAll('[data-rail-item], .helios-navigation-rail__separator')].filter(shown).map((node) => (
      node.matches('[data-rail-item]') ? `${node.dataset.panel ?? `!${node.dataset.action}`}:${face(node)}` : '—')),
    names: [...tools.querySelectorAll('[data-rail-item]')].map((button) => button.getAttribute('aria-label')),
    current: [...tools.querySelectorAll('[aria-current="true"]')].map((button) => button.dataset.panel),
    open: [...tools.querySelectorAll('[data-open]')].map((button) => button.dataset.panel),
    disabled: [...tools.querySelectorAll('[data-rail-item]:disabled')].map((button) => button.dataset.panel ?? `!${button.dataset.action}`),
    stops: [...tools.querySelectorAll('[data-rail-item]')].filter((button) => button.tabIndex === 0).map((button) => button.dataset.panel ?? `!${button.dataset.action}`),
  };
});

const box = (page, selector) => page.evaluate((selector) => {
  const { rail } = window.__r;
  const element = selector === ':rail' ? rail : rail.querySelector(selector);
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  const round = (value) => Math.round(value * 10) / 10;
  return { left: round(rect.left), top: round(rect.top), right: round(rect.right), bottom: round(rect.bottom), width: round(rect.width), height: round(rect.height) };
}, selector);

test.describe('navigation rail', () => {
  test('bars-rail-01: collapsed it is 68 wide with 61 by 44 buttons; expanded 173 wide with 156 by 32 buttons', async ({ page }) => {
    const watch = watchPage(page);
    await mountRail(page);
    expect(await box(page, ':rail')).toMatchObject({ width: 68, height: 900 });
    for (const id of ['workspace', 'data', 'scene', 'export']) {
      expect(await box(page, `[data-panel="${id}"]`)).toMatchObject({ width: 61, height: 44 });
    }
    expect(await box(page, '[data-panel="data"] svg')).toMatchObject({ width: 21, height: 21 });
    expect(await page.evaluate(() => {
      const { rail } = window.__r;
      const button = rail.panelButton('data');
      const style = getComputedStyle(button);
      const icon = getComputedStyle(button.querySelector('svg'));
      const icons = button.getBoundingClientRect().top < button.querySelector('.helios-navigation-rail__item-label').getBoundingClientRect().top;
      return { direction: style.flexDirection, font: style.fontSize, stroke: String(Number.parseFloat(icon.strokeWidth)), over: icons, padding: getComputedStyle(rail.trackElement).padding, gap: getComputedStyle(rail.trackElement).rowGap };
    })).toEqual({ direction: 'column', font: '11px', stroke: '1.65', over: true, padding: '5px 3px', gap: '3px' });
    // Short names in the column; the name is what assistive technology and the tooltip give.
    expect((await read(page)).items).toEqual([
      'workspace:Home', '—', 'data:Data', 'inspect:Inspect', 'analyze:Analyze', '—', 'mapping:Style', 'layout:Layout', 'scene:Scene', '—', 'export:Export',
      '—', '!network.open:Open network', '!network.save:Save network',
    ]);
    expect((await read(page)).names).toEqual(['Workspace', 'Network data', 'Inspect & select', 'Analyze', 'Appearance', 'Layout', 'Scene', 'Export', 'Open network', 'Save network']);
    // The lines between the groups: one pixel, with a margin of 4 by 8.
    expect(await page.evaluate(() => {
      const style = getComputedStyle(window.__r.rail.querySelector('.helios-navigation-rail__separator'));
      return [style.height, style.margin];
    })).toEqual(['1px', '4px 8px']);

    await page.evaluate(async () => { window.__r.rail.toggle(true); await window.__r.rail.updateComplete; });
    await settle(page);
    expect(await box(page, ':rail')).toMatchObject({ width: 173, height: 900 });
    for (const id of ['workspace', 'data', 'scene', 'export']) {
      expect(await box(page, `[data-panel="${id}"]`)).toMatchObject({ width: 156, height: 32 });
    }
    expect(await page.evaluate(() => {
      const { rail } = window.__r;
      const style = getComputedStyle(rail.panelButton('data'));
      return { direction: style.flexDirection, font: style.fontSize, padding: style.padding, gap: style.columnGap, track: getComputedStyle(rail.trackElement).padding };
    })).toEqual({ direction: 'row', font: '13px', padding: '5px 7px', gap: '8px', track: '8px' });
    expect((await read(page)).items).toEqual([
      'workspace:Workspace', '—', 'data:Network data', 'inspect:Inspect & select', 'analyze:Analyze', '—', 'mapping:Appearance', 'layout:Layout', 'scene:Scene', '—', 'export:Export',
      '—', '!network.open:Open network', '!network.save:Save network',
    ]);
    watch.assertClean();
  });

  test('anatomy: a navigation landmark with one toolbar inside; the brand, the foot and the status', async ({ page }) => {
    const watch = watchPage(page);
    await mountRail(page);
    expect(await page.evaluate(() => {
      const { rail } = window.__r;
      const tools = rail.querySelector('.helios-navigation-rail__tools');
      return {
        tag: rail.localName,
        role: [rail.getAttribute('role'), rail.getAttribute('aria-label')],
        tools: [tools.getAttribute('role'), tools.getAttribute('aria-label'), tools.getAttribute('aria-orientation')],
        parts: [...rail.trackElement.children].filter((part) => !part.hidden).map((part) => part.className.split('__')[1]),
        foot: [...rail.querySelector('.helios-navigation-rail__foot').children].map((part) => part.localName),
        mark: [rail.querySelector('.helios-navigation-rail__mark svg').dataset.icon, rail.querySelector('.helios-navigation-rail__mark').getBoundingClientRect().width],
        word: rail.querySelector('.helios-navigation-rail__brand-name').getClientRects().length,
        fill: getComputedStyle(rail).backgroundColor !== 'rgba(0, 0, 0, 0)',
      };
    })).toEqual({
      tag: 'helios-navigation-rail',
      role: ['navigation', 'Workspace navigation'],
      tools: ['toolbar', 'Workspace tools', 'vertical'],
      parts: ['brand', 'tools', 'foot'],
      foot: ['button', 'helios-status-bar'],
      mark: ['helios', 23],
      word: 0,
      fill: true,
    });
    await expect(page.getByRole('navigation', { name: 'Workspace navigation' })).toBeVisible();
    await expect(page.getByRole('toolbar', { name: 'Workspace tools' }).getByRole('button')).toHaveCount(10);
    // Collapsed: no room for the counts. They are not drawn and stay in the page as the live region (the class
    // of a text for a screen reader alone). The save state is the last item of the rail, the word under the icon.
    const status = () => page.evaluate(() => {
      const bar = window.__r.rail.statusElement;
      const facts = bar.querySelector('.helios-status-bar__facts');
      const rect = facts.getBoundingClientRect();
      return {
        orientation: bar.orientation,
        facts: [...facts.querySelectorAll('.helios-status-bar__item')].filter((item) => !item.hidden).map((item) => item.dataset.itemId),
        drawn: !facts.classList.contains('helios-visually-hidden') && rect.width > 1 && rect.height > 1 && getComputedStyle(facts).clipPath === 'none',
        live: [facts.getAttribute('role'), facts.getAttribute('aria-live')],
        face: bar.saveElement.dataset.face,
        word: bar.saveElement.textContent,
        last: bar.saveElement.getBoundingClientRect().bottom >= window.__r.rail.arrangeElement.getBoundingClientRect().bottom,
      };
    });
    expect(await status()).toEqual({ orientation: 'vertical', facts: ['counts', 'selection'], drawn: false, live: ['status', 'polite'], face: 'stacked', word: 'Saved', last: true });
    // The bar is as tall as its save item: the facts that are not drawn take no room.
    expect(await page.evaluate(() => {
      const bar = window.__r.rail.statusElement;
      const facts = bar.querySelector('.helios-status-bar__facts').getBoundingClientRect();
      return [bar.compact, bar.getBoundingClientRect().height === bar.saveElement.getBoundingClientRect().height, [facts.width, facts.height]];
    })).toEqual([true, true, [1, 1]]);
    expect(await box(page, '.helios-status-bar__save')).toMatchObject({ width: 61, height: 43 });
    // The foot stands at the bottom of the column.
    expect((await box(page, '.helios-navigation-rail__foot')).bottom).toBe(900 + (await box(page, ':rail')).top - 5);

    await page.evaluate(async () => { window.__r.rail.toggle(true); await window.__r.rail.updateComplete; });
    await settle(page);
    expect(await status()).toEqual({ orientation: 'vertical', facts: ['counts', 'selection'], drawn: true, live: ['status', 'polite'], face: 'beside', word: 'Saved', last: true });
    expect(await page.evaluate(() => window.__r.rail.statusElement.compact)).toBe(false);
    expect(await page.evaluate(() => window.__r.rail.statusElement.itemElement('counts').textContent)).toBe('Network77 nodes · 254 edges');
    expect(await box(page, '.helios-status-bar__save')).toMatchObject({ width: 156, height: 32 });
    expect(await page.evaluate(() => {
      const { rail } = window.__r;
      const word = rail.querySelector('.helios-navigation-rail__brand-name');
      return [word.textContent, word.getClientRects().length, rail.arrangeElement.textContent, rail.arrangeElement.getAttribute('aria-label')];
    })).toEqual(['Helios', 1, 'Arrange', 'Arrange workspace']);

    // Without the status: no bar at the foot, and it is back when asked for.
    expect(await page.evaluate(async () => {
      const { rail } = window.__r;
      rail.showStatus = false;
      await rail.updateComplete;
      const without = [rail.statusElement, rail.querySelector('helios-status-bar')];
      rail.showStatus = true;
      await rail.updateComplete;
      return [without, rail.statusElement?.localName];
    })).toEqual([[null, null], 'helios-status-bar']);
    watch.assertClean();
  });

  test('the tooltip of the fold button follows its name when the keyboard presses it', async ({ page, browserName }) => {
    const watch = watchPage(page);
    await mountRail(page);
    const tooltip = page.getByRole('tooltip');
    // The focus arrives with the keyboard: from a button before the rail.
    await page.evaluate(() => {
      const before = document.createElement('button');
      before.id = 'before';
      before.textContent = 'before';
      // Out of the flow: nothing moves, and the page does not scroll when the focus leaves it.
      before.style.cssText = 'position: fixed; inset-block-end: 4px; inset-inline-end: 4px;';
      window.__r.rail.before(before);
      before.focus();
    });
    // Safari gives Tab to fields only, and Option+Tab to everything.
    await page.keyboard.press(browserName === 'webkit' ? 'Alt+Tab' : 'Tab');
    await expect(page.getByRole('button', { name: 'Expand navigation' })).toBeFocused();
    await expect(tooltip).toHaveText('Expand navigation');
    // The press: the button says what it does now, and so does the tooltip that is shown for it.
    await page.keyboard.press('Enter');
    await expect(page.getByRole('button', { name: 'Collapse navigation' })).toBeFocused();
    await expect(tooltip).toHaveText('Collapse navigation');
    await expect(tooltip).toHaveCount(1);
    // It is placed against the button where the button is now.
    await expect.poll(() => page.evaluate(() => {
      const tip = document.querySelector('[role="tooltip"]').getBoundingClientRect();
      const fold = window.__r.rail.foldElement.getBoundingClientRect();
      return [Math.abs((tip.left + tip.right) / 2 - (fold.left + fold.right) / 2) <= 1 || Math.round(tip.left) <= 8, Math.round(tip.top - fold.bottom)];
    })).toEqual([true, 4]);
    await page.keyboard.press('Enter');
    await expect(tooltip).toHaveText('Expand navigation');
    watch.assertClean();
  });

  test('bars-rail-02: the fold button toggles the rail, its name and aria-expanded; the state is the setting ui.rail.expanded', async ({ page }) => {
    const watch = watchPage(page);
    await mountRail(page);
    const fold = page.getByRole('button', { name: 'Expand navigation' });
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    expect(await page.evaluate(() => [window.__r.rail.foldElement.querySelector('svg').dataset.icon, window.__r.settings.get('ui.rail.expanded'), window.__r.settings.entry('ui.rail.expanded').scope])).toEqual(['chevron-right', false, 'user']);
    // The write is an edit of the user.
    await page.evaluate(() => {
      window.__r.writes = [];
      window.__r.settings.subscribe('ui.rail.expanded', (change) => { window.__r.writes.push([change?.value ?? window.__r.settings.get('ui.rail.expanded'), change?.source ?? null]); });
    });
    await fold.click();
    const collapse = page.getByRole('button', { name: 'Collapse navigation' });
    await expect(collapse).toHaveAttribute('aria-expanded', 'true');
    await expect(fold).toHaveCount(0);
    expect(await page.evaluate(() => {
      const { rail, settings, writes, events } = window.__r;
      return [rail.expanded, rail.hasAttribute('data-expanded'), rail.foldElement.querySelector('svg').dataset.icon, settings.get('ui.rail.expanded'), writes, events.splice(0)];
    })).toEqual([true, true, 'chevron-left', true, [[true, 'ui']], [['toggle', true]]]);
    expect((await box(page, ':rail')).width).toBe(173);
    // The name is the tooltip too. (The pointer leaves first: the button moved away under it.)
    await page.mouse.move(400, 500);
    await collapse.hover();
    await expect(page.getByRole('tooltip')).toHaveText('Collapse navigation');

    // The state survives: another rail on the same settings starts expanded, and both follow the key.
    expect(await page.evaluate(async () => {
      const { lib, rail, scope, settings } = window.__r;
      const second = lib.createElement(document, lib.HeliosNavigationRail, {});
      scope.append(second);
      await second.updateComplete;
      const started = second.expanded;
      settings.set('ui.rail.expanded', false);
      await Promise.all([rail.updateComplete, second.updateComplete]);
      const followed = [rail.expanded, second.expanded, rail.foldElement.getAttribute('aria-label')];
      // A host that sets the property changes the setting.
      second.expanded = true;
      await Promise.all([second.updateComplete]);
      await rail.updateComplete;
      const set = [settings.get('ui.rail.expanded'), rail.expanded];
      second.remove();
      return { started, followed, set };
    })).toEqual({ started: true, followed: [false, false, 'Expand navigation'], set: [true, true] });

    // Without a settings store the property alone is the state.
    expect(await page.evaluate(async () => {
      const { lib } = window.__r;
      const alone = lib.createElement(document, lib.HeliosNavigationRail, {});
      window.__ui.stage.append(alone);
      await alone.updateComplete;
      alone.foldElement.click();
      await alone.updateComplete;
      const state = [alone.expanded, alone.foldElement.getAttribute('aria-expanded'), alone.foldElement.getAttribute('aria-label')];
      alone.remove();
      return state;
    })).toEqual([true, 'true', 'Collapse navigation']);
    watch.assertClean();
  });

  test('bars-rail-03: the button of the panel in focus has aria-current; another open panel has data-open', async ({ page }) => {
    const watch = watchPage(page);
    await mountRail(page);
    expect(await read(page)).toMatchObject({ current: ['data'], open: ['scene'], stops: ['data'] });
    // The look: the panel in focus on the current fill with the icon in the active colour; the open one with a line inside the edge.
    expect(await page.evaluate(() => {
      const { rail } = window.__r;
      const probe = document.createElement('span');
      probe.style.cssText = 'background: var(--helios-ui-rail-current-bg); color: var(--helios-ui-active)';
      rail.append(probe);
      const wanted = getComputedStyle(probe);
      const current = rail.panelButton('data');
      const result = {
        fill: getComputedStyle(current).backgroundColor === wanted.backgroundColor,
        icon: getComputedStyle(current.querySelector('.helios-navigation-rail__item-icon')).color === wanted.color,
        glow: getComputedStyle(current.querySelector('.helios-navigation-rail__item-icon')).filter.startsWith('drop-shadow'),
        line: getComputedStyle(rail.panelButton('scene')).boxShadow.includes('2px 0px 0px 0px inset'),
        none: getComputedStyle(rail.panelButton('layout')).boxShadow,
      };
      probe.remove();
      return result;
    })).toEqual({ fill: true, icon: true, glow: true, line: true, none: 'none' });

    // A change of the arrangement writes the attributes of the buttons it concerns, and nothing else.
    expect(await page.evaluate(async () => {
      const { rail, arrangement } = window.__r;
      let records = [];
      const seen = new MutationObserver((list) => { records.push(...list); });
      seen.observe(rail, { subtree: true, childList: true, attributes: true, characterData: true });
      arrangement.set('scene', ['data', 'scene', 'layout']);
      await new Promise((resolve) => setTimeout(resolve, 50));
      const first = records.map((record) => `${record.target.dataset.panel}:${record.attributeName}`).sort();
      records = [];
      // Told again with nothing changed: nothing is written.
      arrangement.set('scene', ['data', 'scene', 'layout']);
      await new Promise((resolve) => setTimeout(resolve, 50));
      seen.disconnect();
      return [first, records.length];
    })).toEqual([['data:aria-current', 'data:data-open', 'data:tabindex', 'layout:data-open', 'scene:aria-current', 'scene:data-open', 'scene:tabindex'], 0]);
    expect(await read(page)).toMatchObject({ current: ['scene'], open: ['data', 'layout'], stops: ['scene'] });
    // Nothing in focus.
    await page.evaluate(() => { window.__r.arrangement.set(null, []); });
    expect(await read(page)).toMatchObject({ current: [], open: [] });
    watch.assertClean();
  });

  test('pressing a panel button tells the host and runs panel.open; the button of the panel in focus leaves it open', async ({ page }) => {
    const watch = watchPage(page);
    await mountRail(page);
    await page.getByRole('button', { name: 'Layout' }).click();
    expect(await page.evaluate(() => [window.__r.events.splice(0), window.__r.calls.splice(0)])).toEqual([[['panel', 'layout', null]], [['panel.open', { id: 'layout', focus: true }]]]);
    expect(await read(page)).toMatchObject({ current: ['layout'], open: ['data', 'scene'] });
    // A panel that names the tab it opens at.
    await page.getByRole('button', { name: 'Network data' }).click();
    expect(await page.evaluate(() => [window.__r.events.splice(0), window.__r.calls.splice(0)])).toEqual([[['panel', 'data', 'nodes']], [['panel.open', { id: 'data', tab: 'nodes', focus: true }]]]);
    // Pressed again: it stays open and in focus.
    await page.getByRole('button', { name: 'Network data' }).click();
    expect(await read(page)).toMatchObject({ current: ['data'], open: ['layout', 'scene'] });
    await page.evaluate(() => { window.__r.calls.length = 0; window.__r.events.length = 0; });

    // A host that keeps its panels elsewhere cancels the event: no command runs.
    await page.evaluate(() => { window.__r.cancel = true; });
    await page.getByRole('button', { name: 'Scene' }).click();
    expect(await page.evaluate(() => [window.__r.events.splice(0), window.__r.calls.splice(0)])).toEqual([[['panel', 'scene', null]], []]);
    await page.evaluate(() => { window.__r.cancel = false; });

    // The actions and Arrange run their commands, with the rail as the source.
    await page.getByRole('button', { name: 'Open network' }).click();
    await page.getByRole('button', { name: 'Arrange workspace' }).click();
    await page.getByRole('button', { name: 'Save workspace' }).click();
    await expect.poll(() => page.evaluate(() => window.__r.calls)).toEqual([['network.open', 'helios-navigation-rail'], ['arrange.open', 'helios-navigation-rail'], ['workspace.save', 'helios-status-bar']]);
    expect(await page.evaluate(() => window.__r.events)).toEqual([['action', 'network.open', null], ['arrange', 'arrange.open', null]]);
    // Tooltips: the name, always.
    await page.getByRole('button', { name: 'Inspect & select' }).hover();
    await expect(page.getByRole('tooltip')).toHaveText('Inspect & select');
    watch.assertClean();
  });

  test('bars-rail-04: with no network open every panel button except Workspace is disabled', async ({ page }) => {
    const watch = watchPage(page);
    await mountRail(page, { network: false, focus: 'workspace', open: ['workspace'] });
    expect(await read(page)).toMatchObject({
      disabled: ['data', 'inspect', 'analyze', 'mapping', 'layout', 'scene', 'export'],
      current: ['workspace'],
      stops: ['workspace'],
    });
    await expect(page.getByRole('button', { name: 'Workspace', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Network data' })).toBeDisabled();
    // The arrow keys pass what cannot be pressed.
    await page.getByRole('button', { name: 'Workspace', exact: true }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('button', { name: 'Open network' })).toBeFocused();
    // A network opens: every panel can be opened, and the buttons are the same elements.
    expect(await page.evaluate(async () => {
      const { rail, scope } = window.__r;
      const before = rail.panelButton('data');
      scope.capabilities = { helios: true, network: true, selection: true, files: true };
      await rail.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      await rail.updateComplete;
      return [rail.panelButton('data') === before, before.disabled];
    })).toEqual([true, false]);
    expect((await read(page)).disabled).toEqual([]);
    watch.assertClean();
  });

  test('bars-rail-05: a panel registered later appears in its group, the others keep their elements, and the focused button keeps focus', async ({ page }) => {
    const watch = watchPage(page);
    await mountRail(page);
    await page.getByRole('button', { name: 'Inspect & select' }).focus();
    const result = await page.evaluate(async () => {
      const { rail, registry } = window.__r;
      const before = new Map(['workspace', 'data', 'inspect', 'analyze', 'mapping', 'export'].map((id) => [id, rail.panelButton(id)]));
      let added = [];
      const seen = new MutationObserver((records) => { for (const record of records) added.push(...[...record.addedNodes].filter((node) => node.nodeType === 1)); });
      seen.observe(rail.querySelector('.helios-navigation-rail__tools'), { subtree: true, childList: true });
      registry.panels.register({ id: 'lab.counts', name: 'Counts', group: 'Data', icon: 'analyze', render() {} });
      await rail.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      await rail.updateComplete;
      seen.disconnect();
      return {
        kept: [...before].every(([id, button]) => rail.panelButton(id) === button),
        built: added.map((node) => node.dataset.panel ?? node.className.split('__')[1]),
        focus: document.activeElement === before.get('inspect'),
      };
    });
    expect(result).toEqual({ kept: true, built: ['lab.counts'], focus: true });
    expect((await read(page)).items.slice(0, 7)).toEqual(['workspace:Home', '—', 'data:Data', 'inspect:Inspect', 'analyze:Analyze', 'lab.counts:Counts', '—']);

    // A place in its group, a group of its own, and a panel that leaves.
    await page.evaluate(async () => {
      const { rail, registry } = window.__r;
      registry.panels.register({ id: 'lab.first', name: 'First of view', shortName: 'First', group: 'View', order: -5, render() {} });
      registry.panels.register({ id: 'lab.notes', name: 'Notes', group: 'Lab', render() {} });
      registry.panels.unregister('analyze');
      await rail.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      await rail.updateComplete;
    });
    expect((await read(page)).items).toEqual([
      'workspace:Home', '—', 'data:Data', 'inspect:Inspect', 'lab.counts:Counts', '—', 'lab.first:First', 'mapping:Style', 'layout:Layout', 'scene:Scene', '—', 'export:Export', '—', 'lab.notes:Notes',
      '—', '!network.open:Open network', '!network.save:Save network',
    ]);
    await expect(page.getByRole('button', { name: 'Inspect & select' })).toBeFocused();
    expect(await page.evaluate(() => window.__r.rail.panelButton('analyze'))).toBe(null);
    watch.assertClean();
  });

  test('the home panel is first even when a host registered its panels before it', async ({ page }) => {
    const watch = watchPage(page);
    await mountRail(page);
    expect(await page.evaluate(async () => {
      const { lib, scope } = window.__r;
      const registry = new lib.UIRegistry({ parent: lib.defaultRegistry });
      registry.panels.register({ id: 'lab.early', name: 'Early', group: 'Lab', render() {} });
      registry.panels.register({ id: 'scene', name: 'Scene', render() {} });
      registry.panels.register({ id: 'workspace', name: 'Workspace', shortName: 'Home', group: 'Project', render() {} });
      registry.panels.register({ id: 'lab.project', name: 'Project notes', shortName: 'Notes', group: 'Project', render() {} });
      const rail = lib.createElement(document, lib.HeliosNavigationRail, { actions: [] });
      const inner = lib.createElement(document, lib.HeliosScope, { registry }, [rail]);
      scope.append(inner);
      await rail.updateComplete;
      const items = [...rail.querySelectorAll('.helios-navigation-rail__tools [data-rail-item], .helios-navigation-rail__separator')]
        .map((node) => node.dataset.panel ?? '—');
      inner.remove();
      return items;
    })).toEqual(['workspace', 'lab.project', '—', 'lab.early', '—', 'scene']);
    watch.assertClean();
  });

  test('bars-rail-06: a panel that requires a capability has no button while it is missing', async ({ page }) => {
    const watch = watchPage(page);
    await mountRail(page);
    await page.evaluate(async () => {
      const { rail, registry, scope } = window.__r;
      registry.panels.register({ id: 'lab.history', name: 'History', group: 'Project', requires: ['storage'], render() {} });
      registry.panels.register({ id: 'lab.table', name: 'Table', group: 'Data', requires: ['network'], render() {} });
      scope.capabilities = { helios: true, network: false, selection: true, files: true, storage: false };
      await rail.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      await rail.updateComplete;
    });
    // Without a network a panel is disabled, not absent: it is where the user will find it.
    let state = await read(page);
    expect(state.items.filter((item) => item.startsWith('lab.'))).toEqual(['lab.table:Table']);
    expect(state.disabled).toContain('lab.table');
    await page.evaluate(async () => {
      const { rail, scope } = window.__r;
      scope.capabilities = { helios: true, network: true, selection: true, files: true, storage: true };
      await rail.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      await rail.updateComplete;
    });
    state = await read(page);
    expect(state.items.slice(0, 3)).toEqual(['workspace:Home', 'lab.history:History', '—']);
    expect(state.disabled).toEqual([]);
    watch.assertClean();
  });

  test('the actions: shown when the scope can run them, disabled while their command is, and a host\'s own', async ({ page }) => {
    const watch = watchPage(page);
    await mountRail(page);
    const actions = async () => (await read(page)).items.filter((item) => item.startsWith('!'));
    expect(await actions()).toEqual(['!network.open:Open network', '!network.save:Save network']);
    // A command that is not enabled: the button is there and cannot be pressed. Arrange too.
    await page.evaluate(() => {
      Object.assign(window.__r.enabled, { 'network.save': false, 'arrange.open': false });
      window.__r.commands.refresh();
    });
    expect((await read(page)).disabled).toEqual(['!network.save']);
    await expect(page.getByRole('button', { name: 'Arrange workspace' })).toBeDisabled();
    await page.evaluate(() => {
      Object.assign(window.__r.enabled, { 'network.save': true, 'arrange.open': true });
      window.__r.commands.refresh();
    });
    expect((await read(page)).disabled).toEqual([]);
    await expect(page.getByRole('button', { name: 'Arrange workspace' })).toBeEnabled();

    // A command that leaves takes its button along; so does a capability the action requires.
    await page.evaluate(async () => {
      window.__r.commands.unregister('network.save');
      await window.__r.rail.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      await window.__r.rail.updateComplete;
    });
    expect(await actions()).toEqual(['!network.open:Open network']);
    await page.evaluate(async () => {
      const { rail, scope } = window.__r;
      scope.capabilities = { helios: true, network: true, selection: true, files: false };
      await rail.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      await rail.updateComplete;
    });
    expect(await actions()).toEqual([]);
    expect((await read(page)).items.at(-1)).toBe('export:Export');

    // A host's own actions, with a short face for the narrow column, and a name from the strings.
    await page.evaluate(async () => {
      const { rail, scope, lib } = window.__r;
      scope.strings = { 'rail.action.lab.snapshot.label': 'Save a snapshot' };
      rail.actions = [
        { id: 'lab.snapshot', command: 'arrange.open', icon: 'figure', label: 'Snapshot (unused)', shortLabel: 'Snapshot' },
        { id: 'lab.compare', command: 'workspace.save', label: 'Compare runs' },
        { id: 'lab.missing', command: 'lab.none', label: 'Nothing to run' },
        ...lib.RAIL_ACTIONS,
      ];
      await rail.updateComplete;
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      await rail.updateComplete;
    });
    expect(await actions()).toEqual(['!lab.snapshot:Snapshot', '!lab.compare:Compare runs']);
    await expect(page.getByRole('button', { name: 'Save a snapshot' })).toBeVisible();
    await page.evaluate(() => { window.__r.calls.length = 0; });
    await page.getByRole('button', { name: 'Save a snapshot' }).click();
    await expect.poll(() => page.evaluate(() => window.__r.calls)).toEqual([['arrange.open', 'helios-navigation-rail']]);
    watch.assertClean();
  });

  test('keyboard: the panel buttons and the actions are one stop with arrow keys; the fold button, Arrange and the save state are stops of their own', async ({ page, browserName }) => {
    const watch = watchPage(page);
    await mountRail(page);
    // Safari moves to buttons with Tab only when the system setting allows it: the stops are read from the tree.
    expect(await page.evaluate(() => {
      const { rail } = window.__r;
      return [...rail.querySelectorAll('button')].filter((button) => button.tabIndex === 0 && !button.disabled && button.getClientRects().length)
        .map((button) => button.getAttribute('aria-label'));
    })).toEqual(['Expand navigation', 'Network data', 'Arrange workspace', 'Saved. Save workspace']);
    await page.getByRole('button', { name: 'Network data' }).focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('button', { name: 'Inspect & select' })).toBeFocused();
    await page.keyboard.press('Home');
    await expect(page.getByRole('button', { name: 'Workspace', exact: true })).toBeFocused();
    await page.keyboard.press('End');
    await expect(page.getByRole('button', { name: 'Save network' })).toBeFocused();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('button', { name: 'Open network' })).toBeFocused();
    // Sideways keys are not the rail's in a column.
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('button', { name: 'Open network' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__r.calls)).toEqual([['network.open', 'helios-navigation-rail']]);
    if (browserName !== 'webkit') {
      await page.keyboard.press('Tab');
      await expect(page.getByRole('button', { name: 'Arrange workspace' })).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(page.getByRole('button', { name: 'Open network' })).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(page.getByRole('button', { name: 'Expand navigation' })).toBeFocused();
    }
    watch.assertClean();
  });

  test('bars-rail-07: as a strip it is 47 high, its buttons at least 54 by 46; the buttons scroll sideways and the first stays in view', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 600, height: 900 });
    await mountRail(page, { strip: true, width: 390, height: 300 });
    const rail = await box(page, ':rail');
    const frame = await page.evaluate(() => { const rect = document.getElementById('rail-box').getBoundingClientRect(); return { left: rect.left, right: rect.right, bottom: rect.bottom }; });
    expect(rail).toMatchObject({ width: 390, height: 47 });
    expect(rail.bottom).toBe(frame.bottom);
    const sizes = await page.evaluate(() => [...window.__r.rail.querySelectorAll('[data-rail-item]')].map((button) => { const rect = button.getBoundingClientRect(); return [button.dataset.panel ?? button.dataset.action, rect.width, rect.height]; }));
    expect(sizes).toHaveLength(10);
    for (const [, width, height] of sizes) {
      expect(width).toBeGreaterThanOrEqual(54);
      expect(height).toBe(46);
    }
    expect(await page.evaluate(() => {
      const { rail } = window.__r;
      const shown = (selector) => rail.querySelector(selector).getClientRects().length > 0;
      const tools = rail.querySelector('.helios-navigation-rail__tools');
      const scroll = rail.querySelector('.helios-navigation-rail__scroll');
      return {
        brand: shown('.helios-navigation-rail__brand'),
        separators: [...rail.querySelectorAll('.helios-navigation-rail__separator')].filter((line) => line.getClientRects().length).length,
        orientation: tools.getAttribute('aria-orientation'),
        first: rail.panelButton('workspace').parentElement === tools,
        scrolls: [scroll.scrollWidth > scroll.clientWidth, getComputedStyle(scroll).overflowX, rail.trackElement.scrollWidth <= rail.trackElement.clientWidth],
        line: getComputedStyle(rail).borderTopWidth,
        face: rail.statusElement.saveElement.dataset.face,
        // The facts are in the strip for a screen reader alone: one pixel that is clipped away.
        facts: [rail.statusElement.compact, rail.statusElement.querySelectorAll('.helios-status-bar__item').length,
          ...['width', 'height'].map((side) => rail.statusElement.querySelector('.helios-status-bar__facts').getBoundingClientRect()[side])],
        labels: [rail.panelButton('mapping').textContent, rail.arrangeElement.textContent],
      };
    })).toEqual({
      brand: false, separators: 0, orientation: 'horizontal', first: true, scrolls: [true, 'auto', true], line: '1px', face: 'stacked', facts: [true, 2, 1, 1], labels: ['Style', 'Arrange'],
    });
    // Arrange and the save state end the strip, each at least 48 by 46.
    const arrange = await box(page, '.helios-navigation-rail__arrange');
    const save = await box(page, '.helios-status-bar__save');
    expect(arrange.width).toBeGreaterThanOrEqual(48);
    expect(save.width).toBeGreaterThanOrEqual(48);
    expect([arrange.height, save.height]).toEqual([46, 46]);
    expect(save.right).toBeLessThanOrEqual(frame.right);
    expect(arrange.right).toBeLessThanOrEqual(save.left + 1);

    // A hint at the end; scrolled to the end, a hint at the start, and the first button where it was.
    const hints = () => page.evaluate(() => [...window.__r.rail.querySelectorAll('.helios-scroll-hint')].filter((hint) => hint.getClientRects().length && getComputedStyle(hint).visibility !== 'hidden' && getComputedStyle(hint).opacity !== '0').map((hint) => hint.dataset.edge));
    await expect.poll(hints).toEqual(['right']);
    const home = await box(page, '[data-panel="workspace"]');
    await page.evaluate(() => { const scroll = window.__r.rail.querySelector('.helios-navigation-rail__scroll'); scroll.scrollLeft = scroll.scrollWidth; });
    await expect.poll(hints).toEqual(['left']);
    expect(await box(page, '[data-panel="workspace"]')).toEqual(home);
    expect(home.left).toBeGreaterThanOrEqual(frame.left);
    const last = await box(page, '[data-action="network.save"]');
    expect(last.right).toBeLessThanOrEqual(arrange.left + 1);
    expect((await box(page, '[data-panel="data"]')).right).toBeLessThanOrEqual(home.right + 1);
    // The keys along the strip.
    await page.getByRole('button', { name: 'Workspace', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('button', { name: 'Network data' })).toBeFocused();
    const shown = await box(page, '[data-panel="data"]');
    expect(shown.left).toBeGreaterThanOrEqual(home.right - 1);
    // An open panel that is not in focus: the line inside the top edge.
    expect(await page.evaluate(() => getComputedStyle(window.__r.rail.panelButton('scene')).boxShadow)).toContain('0px 2px 0px 0px inset');
    watch.assertClean();
  });

  test('bars-rail-08: in a short window the column scrolls as a whole and a hint down is shown', async ({ page }) => {
    const watch = watchPage(page);
    await mountRail(page, { height: 500 });
    const hints = () => page.evaluate(() => [...window.__r.rail.querySelectorAll('.helios-scroll-hint')].filter((hint) => hint.getClientRects().length && getComputedStyle(hint).visibility !== 'hidden' && getComputedStyle(hint).opacity !== '0').map((hint) => hint.dataset.edge));
    expect(await page.evaluate(() => {
      const track = window.__r.rail.trackElement;
      return [track.scrollHeight > track.clientHeight, getComputedStyle(track).overflowY, window.__r.rail.getBoundingClientRect().height];
    })).toEqual([true, 'auto', 500]);
    await expect.poll(hints).toEqual(['down']);
    // The hint scrolls most of a page; at the end the hint points up, and the save state is in view.
    await page.locator('.helios-scroll-hint[data-edge="down"]').click();
    await expect.poll(() => page.evaluate(() => window.__r.rail.trackElement.scrollTop)).toBeGreaterThan(100);
    await page.evaluate(() => { const track = window.__r.rail.trackElement; track.scrollTop = track.scrollHeight; });
    await expect.poll(hints).toEqual(['up']);
    const save = await box(page, '.helios-status-bar__save');
    const rail = await box(page, ':rail');
    expect(save.bottom).toBeLessThanOrEqual(rail.bottom);
    expect(save.top).toBeGreaterThan(rail.top);
    // In a window that is tall enough nothing scrolls and there is no hint.
    await page.evaluate(() => { document.getElementById('rail-box').style.blockSize = '900px'; });
    await expect.poll(hints).toEqual([]);
    watch.assertClean();
  });

  test('bars-rail-10: with brand false and a panelFilter the rail shows no mark and only the chosen panels; a host\'s own mark', async ({ page }) => {
    const watch = watchPage(page);
    await mountRail(page, { expanded: true });
    expect(await page.evaluate(async () => {
      const { rail } = window.__r;
      rail.brand = false;
      rail.panelFilter = (panel) => ['workspace', 'data', 'scene'].includes(panel.id);
      rail.actions = [];
      await rail.updateComplete;
      const shown = (selector) => rail.querySelector(selector).getClientRects().length > 0;
      return {
        mark: shown('.helios-navigation-rail__mark'),
        word: shown('.helios-navigation-rail__brand-name'),
        fold: shown('.helios-navigation-rail__fold'),
        panels: [...rail.querySelectorAll('[data-rail-item]')].map((button) => button.dataset.panel ?? button.dataset.action),
        gone: rail.panelButton('layout'),
      };
    })).toEqual({ mark: false, word: false, fold: true, panels: ['workspace', 'data', 'scene'], gone: null });
    expect((await read(page)).items).toEqual(['workspace:Workspace', '—', 'data:Network data', '—', 'scene:Scene']);

    expect(await page.evaluate(async () => {
      const { rail, registry } = window.__r;
      registry.icons.set('lab.mark', 'M4 4h16v16H4z');
      rail.brand = { icon: 'lab.mark', label: 'Lab' };
      rail.panelFilter = null;
      await rail.updateComplete;
      const mark = rail.querySelector('.helios-navigation-rail__mark svg');
      return [mark.dataset.icon, mark.querySelector('path').getAttribute('d'), rail.querySelector('.helios-navigation-rail__brand-name').textContent, rail.querySelectorAll('[data-panel]').length];
    })).toEqual(['lab.mark', 'M4 4h16v16H4z', 'Lab', 8]);
    watch.assertClean();
  });

  test('a child with slot="switch" stands under the brand', async ({ page }) => {
    const watch = watchPage(page);
    await mountRail(page);
    expect(await page.evaluate(async () => {
      const { rail } = window.__r;
      const before = rail.switchElement.hidden;
      const button = document.createElement('button');
      button.type = 'button';
      button.slot = 'switch';
      button.textContent = 'Research topics';
      rail.append(button);
      await new Promise((resolve) => setTimeout(resolve, 30));
      await rail.updateComplete;
      const parts = [...rail.trackElement.children].filter((part) => !part.hidden).map((part) => part.className.split('__')[1] ?? part.localName);
      return { before, parts, inside: button.parentElement === rail.switchElement, top: button.getBoundingClientRect().top < rail.panelButton('workspace').getBoundingClientRect().top };
    })).toEqual({ before: true, parts: ['brand', 'switch', 'tools', 'foot'], inside: true, top: true });
    watch.assertClean();
  });
});

test.describe('navigation rail in a workspace', () => {
  test('the rail option: a column in the first cell of the frame; the canvas area and the insets start after it', async ({ page }) => {
    const watch = watchPage(page);
    await mountWorkspace(page, { props: { rail: true } });
    const read = () => page.evaluate(() => {
      const ws = window.__ws;
      const rail = ws.navigationRail;
      const rect = (element) => { const box = element.getBoundingClientRect(); const origin = ws.getBoundingClientRect(); return { left: box.left - origin.left, top: box.top - origin.top, width: box.width, height: box.height }; };
      return {
        rail: rail ? rect(rail) : null,
        area: rect(ws.querySelector('.helios-workspace__canvas-area')),
        orientation: rail?.orientation ?? null,
        marked: ws.hasAttribute('data-rail'),
        insets: ws.insets,
      };
    });
    let state = await read();
    expect(state.rail).toEqual({ left: 0, top: 0, width: 68, height: 815 });
    expect(state.area).toMatchObject({ left: 68, width: 1300 - 68 });
    expect(state).toMatchObject({ orientation: 'vertical', marked: true });
    expect(state.insets.left).toBe(68);
    await expect(page.getByRole('navigation', { name: 'Workspace navigation' })).toBeVisible();

    // bars-rail-03, with real panels: two pinned panels, one in focus.
    await page.evaluate(() => {
      window.__ws.open('data', { pin: true });
      window.__ws.open('scene', { pin: true });
    });
    await frames(page, 4);
    expect(await page.evaluate(() => {
      const rail = window.__ws.navigationRail;
      return [rail.panelButton('scene').getAttribute('aria-current'), rail.panelButton('data').hasAttribute('data-open'), rail.panelButton('data').getAttribute('aria-current'), rail.panelButton('layout').hasAttribute('data-open')];
    })).toEqual(['true', true, null, false]);
    // Pressing a button opens the panel through the workspace, at the tab the panel names.
    await page.getByRole('navigation').getByRole('button', { name: 'Layout' }).click();
    await frames(page, 4);
    expect(await page.evaluate(() => [window.__model.focus, window.__model.isOpen('layout'), window.__ws.navigationRail.panelButton('layout').getAttribute('aria-current')])).toEqual(['layout', true, 'true']);
    // A dock at the left stands beside the rail, and the left inset is both.
    state = await read();
    expect(state.insets.left).toBeGreaterThanOrEqual(68);

    // The fold button: 173 wide, and the canvas area follows. The command does the same.
    await page.getByRole('button', { name: 'Expand navigation' }).click();
    await frames(page, 4);
    state = await read();
    expect(state.rail.width).toBe(173);
    expect(state.area.left).toBe(173);
    expect(await page.evaluate(() => window.__settings.get('ui.rail.expanded'))).toBe(true);
    expect(await page.evaluate(async () => [await window.__ws.commands.run('rail.toggle'), window.__settings.get('ui.rail.expanded')])).toEqual([true, false]);
    await frames(page, 4);
    expect((await read()).rail.width).toBe(68);

    // The option as an object, and none.
    await page.evaluate(async () => {
      window.__ws.rail = { brand: false, showStatus: false, panelFilter: (panel) => panel.id !== 'export' };
      await window.__ws.updateComplete;
      await window.__ws.navigationRail.updateComplete;
    });
    expect(await page.evaluate(() => {
      const rail = window.__ws.navigationRail;
      return [rail.brand, rail.showStatus, rail.panelButton('export'), rail.panelButton('scene')?.localName];
    })).toEqual([false, false, null, 'button']);
    await page.evaluate(async () => { window.__ws.rail = false; await window.__ws.updateComplete; });
    await frames(page, 4);
    state = await read();
    expect(state).toMatchObject({ rail: null, marked: false });
    expect(state.area.left).toBe(0);
    expect(await page.evaluate(() => document.querySelectorAll('helios-navigation-rail, .helios-workspace__rail').length)).toBe(0);
    watch.assertClean();
  });

  test('bars-rail-09: pressing "Arrange workspace" opens the arrange dialog; a workspace that cannot be arranged disables it', async ({ page }) => {
    const watch = watchPage(page);
    await mountWorkspace(page, { props: { rail: true } });
    await page.evaluate(() => { window.__ws.open('data', { pin: true }); });
    await frames(page, 4);
    const arrange = page.getByRole('navigation').getByRole('button', { name: 'Arrange workspace' });
    await arrange.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText('Arrange workspace');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await page.evaluate(async () => { window.__ws.arrangeable = false; await window.__ws.updateComplete; window.__ws.commands.refresh(); });
    await expect(arrange).toBeDisabled();
    // The actions of files are there while the scope may use files, and gone when it may not.
    const fileActions = () => page.evaluate(() => ['network.open', 'network.save'].map((id) => window.__ws.navigationRail.actionButton(id) !== null));
    expect(await fileActions()).toEqual([true, true]);
    await page.evaluate(async () => { window.__ws.capabilities.set('files', false); await window.__ws.updateComplete; window.__ws.commands.refresh(); });
    await expect.poll(fileActions).toEqual([false, false]);
    watch.assertClean();
  });

  test('on a phone the rail is a strip along the bottom, under the sheet; in a shallow landscape window it spans the bottom', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1000, height: 900 });
    await mountWorkspace(page, { width: 390, height: 844, props: { rail: true } });
    await page.evaluate(() => { window.__ws.open('data'); });
    await frames(page, 5);
    const read = () => page.evaluate(() => {
      const ws = window.__ws;
      const origin = ws.getBoundingClientRect();
      const rect = (element) => { if (!element || !element.getClientRects().length) return null; const box = element.getBoundingClientRect(); return { left: Math.round(box.left - origin.left), top: Math.round(box.top - origin.top), right: Math.round(box.right - origin.left), bottom: Math.round(box.bottom - origin.top) }; };
      return {
        layout: [ws.getAttribute('data-layout'), ws.hasAttribute('data-landscape')],
        orientation: ws.navigationRail.orientation,
        rail: rect(ws.navigationRail),
        sheet: rect(ws.querySelector('helios-sheet')),
        area: rect(ws.querySelector('.helios-workspace__canvas-area')),
        insets: ws.insets,
      };
    });
    let state = await read();
    expect(state.layout).toEqual(['phone', false]);
    expect(state.orientation).toBe('horizontal');
    expect(state.rail).toEqual({ left: 0, top: 844 - 47, right: 390, bottom: 844 });
    expect(state.sheet.bottom).toBe(state.rail.top);
    expect(state.area.bottom).toBe(state.sheet.top);
    const buttons = await page.evaluate(() => [...window.__ws.navigationRail.querySelectorAll('[data-rail-item]')].map((button) => { const box = button.getBoundingClientRect(); return [box.width, box.height]; }));
    for (const [width, height] of buttons) {
      expect(width).toBeGreaterThanOrEqual(54);
      expect(height).toBeGreaterThanOrEqual(46);
    }
    await page.getByRole('navigation').getByRole('button', { name: 'Workspace', exact: true }).click();
    await frames(page, 4);
    expect(await page.evaluate(() => [window.__model.focus, window.__ws.navigationRail.panelButton('workspace').getAttribute('aria-current')])).toEqual(['workspace', 'true']);

    // Shallow landscape: the panel beside the graph, the strip under both.
    await resizeBox(page, 844, 390);
    await frames(page, 4);
    state = await read();
    expect(state.layout).toEqual(['phone', true]);
    expect(state.rail).toEqual({ left: 0, top: 390 - 47, right: 844, bottom: 390 });
    expect(state.sheet.bottom).toBe(state.rail.top);
    expect(state.area.bottom).toBe(state.rail.top);
    expect(state.sheet.left).toBe(state.area.right);
    expect(await page.evaluate(() => window.__ws.navigationRail.getAttribute('data-layout'))).toBe('phone-landscape');

    // A desktop again: the column.
    await resizeBox(page, 1300, 815);
    await frames(page, 4);
    state = await read();
    expect(state.orientation).toBe('vertical');
    expect(state.rail).toEqual({ left: 0, top: 0, right: 68, bottom: 815 });
    watch.assertClean();
  });
});

test.describe('navigation rail over a real graph', () => {
  // A Helios instance and the interface over it, as tests/ui-bars-workspace.spec.js.
  async function open(page, options = {}) {
    await page.setViewportSize({ width: 1400, height: 760 });
    await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
    await page.waitForFunction(() => window.__ui?.ready === true);
    await page.evaluate(async (more) => {
      await window.__ui.create({}, { width: 1300, height: 640 });
      const { lib, helios } = window.__ui;
      window.__ui.ui = new lib.HeliosUI({ preset: 'panels', helios, layerName: 'workspace', theme: 'dark', layout: 'desktop', ...more });
      await window.__ui.ui.element.updateComplete;
    }, options);
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  }

  test('the rail option of HeliosUI: the engine keeps clear of the rail, and the foot shows the counts of the network', async ({ page }) => {
    const watch = watchPage(page);
    await open(page, { rail: true });
    const read = () => page.evaluate(() => {
      const { ui, helios } = window.__ui;
      const rail = ui.navigationRail;
      const origin = document.getElementById('canvas').getBoundingClientRect();
      const rect = rail.getBoundingClientRect();
      return {
        tag: rail.localName,
        box: [rect.left - origin.left, rect.top - origin.top, rect.width, rect.height],
        insets: [ui.insets.left, helios._baseOverlayInsets.left],
        column: Math.round(origin.right - ui.canvasToolbar.columnElement.getBoundingClientRect().right),
      };
    });
    await expect.poll(async () => (await read()).insets).toEqual([68, 68]);
    let state = await read();
    expect(state).toMatchObject({ tag: 'helios-navigation-rail', box: [0, 0, 68, 640] });
    // Expanded: the counts of the network at the foot, and the engine told the wider rail.
    await page.getByRole('button', { name: 'Expand navigation' }).click();
    await expect.poll(async () => (await read()).insets).toEqual([173, 173]);
    expect((await read()).column).toBe(state.column);
    const counts = await page.evaluate(() => {
      const { helios, ui } = window.__ui;
      const status = ui.navigationRail.statusElement;
      return { nodes: helios.network.nodeCount, edges: helios.network.edgeCount, shown: status.itemElement('counts').textContent, selected: status.itemElement('selection').textContent };
    });
    expect(counts.nodes).toBeGreaterThan(0);
    expect(counts.shown).toBe(`Network${counts.nodes} nodes · ${counts.edges} edges`);
    expect(counts.selected).toContain('0 selected');
    await page.evaluate(() => {
      const selection = window.__ui.helios.behavior.selection;
      for (const index of [0, 1, 2]) selection.setNodeSelected(index, true);
    });
    await expect.poll(() => page.evaluate(() => window.__ui.ui.navigationRail.statusElement.itemElement('selection').textContent)).toContain('3 selected');
    // No document model in this interface: no save button. The file actions are there, since the scope may use files.
    expect(await page.evaluate(() => {
      const rail = window.__ui.ui.navigationRail;
      return [rail.statusElement.saveElement.getClientRects().length, rail.actionButton('network.open') !== null, rail.arrangeElement.disabled];
    })).toEqual([0, true, false]);
    watch.assertClean();
  });

  test('without the option there is no rail', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    expect(await page.evaluate(() => [window.__ui.ui.navigationRail, document.querySelectorAll('helios-navigation-rail').length, window.__ui.ui.insets.left])).toEqual([null, 0, 0]);
    watch.assertClean();
  });
});

// The buttons of the rail are drawn without a box: under forced colours each has a boundary (02, section 6.3).
test.describe('navigation rail under forced colours', () => {
  const buttons = '.helios-navigation-rail__item, .helios-navigation-rail__arrange';
  // The clear distance between the lines of two boxes that follow each other, along `axis` (0: x, 1: y).
  const distances = (items, axis) => {
    const sorted = [...items].sort((a, b) => a.box[axis] - b.box[axis]);
    return sorted.slice(1).map((item, index) => {
      const previous = sorted[index];
      const inset = (one) => -one.offset - one.width;
      return Math.round(((item.box[axis] + inset(item)) - (previous.box[axis] + previous.box[axis + 2] - inset(previous))) * 100) / 100;
    });
  };

  // How far the text of each button is from the inner edge of its line, at its two ends.
  const textRoom = (items) => items.filter((item) => item.text).map((item) => {
    const inset = -item.offset;
    return Math.min(item.text[0] - (item.box[0] + inset), item.box[0] + item.box[2] - inset - (item.text[0] + item.text[1]));
  });

  test('theme-14: in the column every button of the rail has a boundary in ButtonBorder, one pixel inside its box, and the focus ring takes its place', async ({ page }) => {
    const watch = watchPage(page);
    await openGallery(page, { component: 'navigation-rail', state: 'default' });
    const { forced } = await expectForcedBoundaries(page, buttons, { offset: -2, least: 9, focus: '.helios-navigation-rail__item' });
    // Two buttons, one above the other, show two boxes with room between: no line runs along another.
    expect(Math.min(...distances(forced.items, 1))).toBeGreaterThanOrEqual(5);
    // The name stands at the foot of its button: its line is 2 pixels or more above the boundary.
    const room = await page.evaluate(() => [...document.querySelectorAll('.helios-navigation-rail__item-label, .helios-navigation-rail__arrange-label')]
      .filter((label) => label.checkVisibility())
      .map((label) => {
        const button = label.closest('button');
        const inset = -parseFloat(getComputedStyle(button).outlineOffset);
        return Math.round((button.getBoundingClientRect().bottom - inset - label.getBoundingClientRect().bottom) * 100) / 100;
      }));
    expect(room.length).toBe(forced.items.length);
    expect(Math.min(...room)).toBeGreaterThanOrEqual(2);
    await page.emulateMedia({ forcedColors: 'none' });
    await expectForcedBoundaries(page, '.helios-navigation-rail__fold', { offset: -1 });
    watch.assertClean();
  });

  test('theme-14: in the strip the buttons touch and their boxes do not; the save state has the same boundary, and the two rules of the foot are not drawn', async ({ page }) => {
    const watch = watchPage(page);
    await openGallery(page, { component: 'navigation-rail', state: 'strip' });
    const strip = `${buttons}, .helios-status-bar__save`;
    const rules = () => page.evaluate(() => ['.helios-navigation-rail__arrange', '.helios-navigation-rail__status'].map((selector) => {
      const style = getComputedStyle(document.querySelector(selector));
      return [style.borderInlineStartWidth, style.borderInlineStartColor];
    }));
    const plain = await rules();
    const { before, forced } = await expectForcedBoundaries(page, strip, { offset: -3, sameBox: false, least: 4, focus: '.helios-status-bar__save' });
    // A button has 6 pixels at its two ends there, so a long name is 3 pixels from the line. A button with a short
    // name has its least width, and is as wide as it was; none changed its height.
    expect(Math.min(...textRoom(forced.items))).toBeGreaterThanOrEqual(3);
    const wider = forced.items.map((item, index) => Math.round((item.box[2] - before.items[index].box[2]) * 100) / 100);
    expect(Math.min(...wider)).toBe(0);
    expect(wider.filter((value) => value === 0).length).toBeGreaterThan(4);
    expect(Math.max(...wider)).toBeLessThanOrEqual(6);
    expect(forced.items.map((item) => item.box[3])).toEqual(before.items.map((item) => item.box[3]));
    // The panel buttons of the strip touch (they have no gap, and those past the edge are scrolled to): their
    // boxes are 4 pixels apart. Arrange and the save state, at the end, are apart by that or more.
    const panels = await readBoundaries(page, '.helios-navigation-rail__item');
    expect(panels.items.length).toBeGreaterThan(4);
    expect(distances(panels.items, 0)).toEqual(panels.items.slice(1).map(() => 4));
    const foot = await readBoundaries(page, '.helios-navigation-rail__arrange, .helios-status-bar__save');
    expect(foot.items.length).toBe(2);
    expect(Math.min(...distances(foot.items, 0))).toBeGreaterThanOrEqual(4);
    expect(forced.items.length).toBe(panels.items.length + 2);
    // The rules at the start of Arrange and of the status would run 2 pixels beside a box: they keep their width
    // and take the colour of the page.
    const now = await rules();
    expect(now.map(([width]) => width)).toEqual(plain.map(([width]) => width));
    expect(now.map(([, color]) => color)).toEqual([forced.system.Canvas, forced.system.Canvas]);
    expect(plain.map(([, color]) => color)).not.toContain(forced.system.Canvas);
    watch.assertClean();
  });

  test('theme-14: in forced colours the panel in focus is filled with Highlight, and an open one has a bar of Highlight along the edge the rail stands at', async ({ page }) => {
    const watch = watchPage(page);
    const read = () => page.evaluate(() => {
      const items = [...document.querySelectorAll('.helios-navigation-rail__item')].filter((item) => item.checkVisibility());
      const current = items.find((item) => item.getAttribute('aria-current') === 'true');
      // A system colour depends on the colour scheme of the element that uses it: the probe stands beside the item.
      const probe = document.createElement('span');
      probe.style.position = 'absolute';
      current.parentElement.append(probe);
      const system = {};
      for (const name of ['Highlight', 'HighlightText', 'Canvas']) {
        probe.style.color = name;
        system[name] = getComputedStyle(probe).color;
      }
      probe.remove();
      const open = items.find((item) => item.hasAttribute('data-open'));
      const other = items.find((item) => !item.hasAttribute('data-open') && item.getAttribute('aria-current') !== 'true');
      // The bar of an item: what its ::before draws, or null when it draws nothing.
      const bar = (item) => {
        const style = getComputedStyle(item, '::before');
        return style.content === 'none' ? null : { fill: style.backgroundColor, inline: parseFloat(style.inlineSize), block: parseFloat(style.blockSize), position: style.position };
      };
      const box = open.getBoundingClientRect();
      return {
        system,
        current: [getComputedStyle(current).backgroundColor, getComputedStyle(current).color, getComputedStyle(current.querySelector('.helios-navigation-rail__item-icon')).color],
        open: bar(open),
        other: bar(other),
        box: [box.width, box.height],
      };
    });
    for (const [state, along] of [['default', 'block'], ['strip', 'inline']]) {
      await page.emulateMedia({ forcedColors: 'none' });
      await openGallery(page, { component: 'navigation-rail', state });
      const plain = await read();
      // Without forced colours the line of an open item is a shadow: nothing else is drawn.
      expect(plain.open, state).toBeNull();
      expect(plain.current[0], state).not.toBe(plain.system.Highlight);
      await page.emulateMedia({ forcedColors: 'active' });
      const forced = await read();
      expect(forced.system.Highlight, state).not.toBe(forced.system.Canvas);
      expect(forced.current, state).toEqual([forced.system.Highlight, forced.system.HighlightText, forced.system.HighlightText]);
      // The bar is 3 pixels thick, runs along the item inside its boundary, and takes no room.
      expect(forced.open?.fill, state).toBe(forced.system.Highlight);
      expect(forced.open.position, state).toBe('absolute');
      const [thick, long] = along === 'block' ? [forced.open.inline, forced.open.block] : [forced.open.block, forced.open.inline];
      expect(thick, state).toBe(3);
      expect(long, state).toBeCloseTo((along === 'block' ? forced.box[1] - 8 : forced.box[0] - 10), 1);
      expect(forced.box, state).toEqual(plain.box);
      // An item that is neither in focus nor open has no bar.
      expect(forced.other, state).toBeNull();
    }
    watch.assertClean();
  });
});
