import { expect, test } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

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
    const rail = el(lib.HeliosNavigationRail, options.strip ? { orientation: 'horizontal', ...options.props } : options.props);
    rail.addEventListener('helios-rail-select', (event) => {
      r.events.push([event.detail.kind, event.detail.id, event.detail.tab]);
      if (r.cancel) event.preventDefault();
    });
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

    // Restoring a minimized panel keeps the tab the user was on.
    await page.evaluate(() => { window.__r.arrangement.panel = (id) => id === 'data' ? { collapsed: true, tab: 'network' } : undefined; });
    await page.getByRole('button', { name: 'Network data' }).click();
    expect(await page.evaluate(() => [window.__r.events.splice(0), window.__r.calls.splice(0)])).toEqual([[['panel', 'data', 'network']], [['panel.open', { id: 'data', tab: 'network', focus: true }]]]);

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

  test('keyboard: the panel buttons and the actions are one stop with arrow keys; Arrange and the save state are stops of their own; the rail has no wide form', async ({ page, browserName }) => {
    const watch = watchPage(page);
    await mountRail(page);
    // Safari moves to buttons with Tab only when the system setting allows it: the stops are read from the tree.
    expect(await page.evaluate(() => {
      const { rail } = window.__r;
      return [...rail.querySelectorAll('button')].filter((button) => button.tabIndex === 0 && !button.disabled && button.getClientRects().length)
        .map((button) => button.getAttribute('aria-label'));
    })).toEqual(['Network data', 'Arrange workspace', 'Saved. Save workspace']);
    // The rail is the narrow column only: no button widens it, and the facts of the network are not drawn in it.
    expect(await page.evaluate(() => {
      const { rail } = window.__r;
      // The facts stay in the page for a screen reader, as one clipped pixel: nothing of them is drawn.
      const facts = rail.querySelector('.helios-status-bar__facts')?.getBoundingClientRect();
      return ['expanded' in rail, rail.querySelector('.helios-navigation-rail__fold'), !facts || (facts.width <= 1 && facts.height <= 1), Math.round(rail.getBoundingClientRect().width) <= 72];
    })).toEqual([false, null, true, true]);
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
    }
    watch.assertClean();
  });
});
