// The toolbar and its tools: docs/ui/spec/08_bars_and_tools.md, sections 2 and 3.
import { expect, test } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

// A scope with an instance as the tools read it, a settings store and a registry of its own. Runs in the page.
// `window.__t` holds what a test needs: `helios`, `settings`, `registry`, `scope`, `calls`, and `bar(props)` to add a toolbar.
async function mountScope(page, { instance = true } = {}) {
  await openGallery(page, { theme: 'dark' });
  await page.evaluate(({ instance }) => {
    const { lib, stage } = window.__ui;
    const handlers = new Map();
    const state = { editing: false, fit: true, running: true };
    const helios = {
      state,
      network: {},
      storage: null,
      behaviors: { has: (id) => id === 'selection' },
      editing: () => state.editing,
      mode: () => '2d',
      on(type, handler) {
        if (!handlers.has(type)) handlers.set(type, new Set());
        handlers.get(type).add(handler);
        return () => handlers.get(type).delete(handler);
      },
      fire(type) { for (const handler of [...(handlers.get(type) ?? [])]) handler({ type }); },
      listeners: () => [...handlers].filter(([, set]) => set.size).map(([type]) => type).sort(),
    };
    const settings = new lib.MemorySettings({ 'behaviors.legends.enabled': { type: 'boolean', default: false } });
    const registry = new lib.UIRegistry({ parent: lib.defaultRegistry });
    // The built-in tools read a real instance (tests/ui-bars-builtin.spec.js): here the registry has the tools of each test only.
    for (const { id } of lib.BUILTIN_TOOLS) registry.tools.unregister(id);
    const scope = new lib.HeliosScope();
    Object.assign(scope, { settings, registry, theme: 'dark' });
    if (instance) scope.helios = helios;
    stage.append(scope);
    const calls = [];
    window.__t = {
      helios, settings, registry, scope, calls, state,
      bar(props = {}) {
        const bar = lib.createElement(document, lib.HeliosToolbar, props);
        scope.append(bar);
        return bar;
      },
      // What a screen reader is told of each button.
      read(bar) {
        return [...bar.querySelectorAll('[data-bar-item]')].filter((item) => !item.hidden && !item.hasAttribute('data-bar-more')).map((item) => ({
          id: item.dataset.itemId,
          role: item.getAttribute('role') ?? item.localName,
          name: item.getAttribute('aria-label') ?? item.textContent.trim(),
          pressed: item.getAttribute('aria-pressed'),
          disabled: item.disabled === true,
        }));
      },
    };
  }, { instance });
}

const frames = (page, count = 2) => page.evaluate((count) => new Promise((resolve) => {
  const step = (left) => (left ? requestAnimationFrame(() => step(left - 1)) : resolve());
  step(count);
}), count);

test.describe('the toolbar and its tools', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 1300, height: 800 });
  });
  test.afterEach(() => watch.assertClean());

  test('bars-tool-01: each kind of tool gives its button the stated role and attributes', async ({ page }) => {
    await mountScope(page);
    await page.evaluate(() => {
      const t = window.__t;
      const custom = () => {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.textContent = '12 selected';
        return chip;
      };
      window.__bar = t.bar({
        label: 'Kinds',
        content: [
          { id: 'lab.run', group: 'lab', icon: 'fit', label: 'Fit network', run: () => t.calls.push('run') },
          { id: 'lab.toggle', group: 'lab', icon: 'legends', label: 'Show legends', pressed: () => t.state.fit, run: () => { t.state.fit = !t.state.fit; }, watch: [] },
          { id: 'lab.a', group: 'set', icon: 'lasso', label: 'Lasso', exclusive: 'pointer', run: () => t.calls.push('a') },
          { id: 'lab.b', group: 'set', icon: 'pointer', label: 'Pointer', exclusive: 'pointer', run: () => t.calls.push('b') },
          { id: 'lab.menu', group: 'more', text: '2D', label: 'Dimension: 2D', menuOrientation: 'horizontal', menu: () => [
            { id: '2d', type: 'radio', label: '2D', checked: true, run: () => t.calls.push('2d') },
            { id: '3d', type: 'radio', label: '3D', run: () => t.calls.push('3d') },
          ] },
          { id: 'lab.chip', group: 'more', label: 'Selection', render: custom },
        ],
      });
    });
    await frames(page);
    const bar = page.locator('helios-toolbar');
    await expect(bar).toHaveRole('toolbar');
    await expect(bar).toHaveAccessibleName('Kinds');
    expect(await page.evaluate(() => window.__t.read(window.__bar))).toEqual([
      { id: 'lab.run', role: 'button', name: 'Fit network', pressed: null, disabled: false },
      { id: 'lab.toggle', role: 'button', name: 'Show legends', pressed: 'true', disabled: false },
      { id: 'lab.a', role: 'button', name: 'Lasso', pressed: 'false', disabled: false },
      { id: 'lab.b', role: 'button', name: 'Pointer', pressed: 'false', disabled: false },
      { id: 'lab.menu', role: 'button', name: 'Dimension: 2D', pressed: null, disabled: false },
      { id: 'lab.chip', role: 'button', name: '12 selected', pressed: null, disabled: false },
    ]);
    // A button: its name is the label, and a press runs the tool.
    await bar.getByRole('button', { name: 'Fit network', exact: true }).click();
    // A toggle shows what the tool says after it ran.
    const toggle = bar.getByRole('button', { name: 'Show legends', exact: true });
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    // A set: pressing one releases the others; pressing the pressed one keeps it.
    const lasso = bar.getByRole('button', { name: 'Lasso', exact: true });
    const pointer = bar.getByRole('button', { name: 'Pointer', exact: true });
    await lasso.click();
    await expect(lasso).toHaveAttribute('aria-pressed', 'true');
    await expect(pointer).toHaveAttribute('aria-pressed', 'false');
    await pointer.click();
    await expect(pointer).toHaveAttribute('aria-pressed', 'true');
    await expect(lasso).toHaveAttribute('aria-pressed', 'false');
    await pointer.click();
    await expect(pointer).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => window.__t.calls.splice(0))).toEqual(['run', 'a', 'b', 'b']);
    // A text face: the face is not the name.
    const dimension = bar.getByRole('button', { name: 'Dimension: 2D', exact: true });
    await expect(dimension.locator('.helios-icon-button__text')).toHaveText('2D');
    expect(await dimension.locator('svg').count()).toBe(0);
    // A menu: the button says so, and opens it.
    await expect(dimension).toHaveAttribute('aria-haspopup', 'menu');
    await expect(dimension).toHaveAttribute('aria-expanded', 'false');
    await dimension.click();
    await expect(dimension).toHaveAttribute('aria-expanded', 'true');
    const menu = page.getByRole('menu', { name: 'Dimension: 2D', exact: true });
    await expect(menu).toBeVisible();
    expect(await dimension.getAttribute('aria-controls')).toBe(await menu.evaluate((element) => element.closest('helios-menu')?.id || element.id));
    expect(await menu.evaluate((element) => (element.closest('helios-menu') ?? element).orientation)).toBe('horizontal');
    await page.getByRole('menuitemradio', { name: '3D', exact: true }).click();
    await expect(menu).toHaveCount(0);
    await expect(dimension).toHaveAttribute('aria-expanded', 'false');
    expect(await page.evaluate(() => window.__t.calls.splice(0))).toEqual(['3d']);
    // A second press on the button closes the menu it opened.
    await dimension.click();
    await expect(page.getByRole('menu')).toHaveCount(1);
    await dimension.click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    // One stop in the Tab order; the arrow keys walk every item, the custom one too.
    await bar.getByRole('button', { name: 'Fit network', exact: true }).focus();
    for (let step = 0; step < 5; step += 1) await page.keyboard.press('ArrowRight');
    await expect(page.getByRole('button', { name: '12 selected', exact: true })).toBeFocused();
    expect(await page.evaluate(() => [...window.__bar.querySelectorAll('[data-bar-item]')].filter((item) => item.tabIndex === 0).length)).toBe(1);
    // Lines stand between the groups.
    expect(await page.evaluate(() => window.__bar.querySelectorAll('.helios-bar__separator').length)).toBe(2);
  });

  test('bars-tool-02: a tool is read when an entry of its watch list fires, once per frame, and not otherwise', async ({ page }) => {
    await mountScope(page);
    await page.evaluate(() => {
      const t = window.__t;
      t.reads = { camera: 0, key: 0, plain: 0 };
      window.__bar = t.bar({
        content: [
          { id: 'lab.camera', group: 'lab', icon: 'fit', label: 'Fit network', pressed: () => { t.reads.camera += 1; return t.state.fit; }, run() {}, watch: ['camera:change'] },
          { id: 'lab.key', group: 'lab', icon: 'legends', label: () => { t.reads.key += 1; return t.settings.get('behaviors.legends.enabled') ? 'Hide legends' : 'Show legends'; },
            pressed: () => t.settings.get('behaviors.legends.enabled'), run: () => t.settings.set('behaviors.legends.enabled', !t.settings.get('behaviors.legends.enabled')), watch: ['behaviors.legends.enabled'] },
          { id: 'lab.plain', group: 'lab', icon: 'plus', label: 'Zoom in', enabled: () => { t.reads.plain += 1; return true; }, run() {} },
        ],
      });
    });
    await frames(page, 3);
    const reads = () => page.evaluate(() => ({ ...window.__t.reads }));
    const start = await reads();
    // Idle: nothing is read.
    await frames(page, 6);
    expect(await reads()).toEqual(start);
    // Several events in one frame: one read, of the tool that watches the event only.
    const atOnce = await page.evaluate(() => {
      const { helios, state, reads } = window.__t;
      state.fit = false;
      helios.fire('camera:change');
      helios.fire('camera:change');
      helios.fire('camera:change');
      return { ...reads };
    });
    expect(atOnce).toEqual(start);   // not before the frame
    await frames(page, 2);
    expect(await reads()).toEqual({ ...start, camera: start.camera + 1 });
    await expect(page.getByRole('button', { name: 'Fit network', exact: true })).toHaveAttribute('aria-pressed', 'false');
    // An event nobody watches reads nothing.
    await page.evaluate(() => window.__t.helios.fire('mode:changed'));
    await frames(page, 2);
    expect(await reads()).toEqual({ ...start, camera: start.camera + 1 });
    // A settings key: the name and the state follow, and the element is the same one.
    const before = await page.evaluate(() => window.__bar.toolElement('lab.key'));
    await page.evaluate(() => { window.__before = window.__bar.toolElement('lab.key'); window.__t.settings.set('behaviors.legends.enabled', true); });
    await frames(page, 2);
    const legends = page.getByRole('button', { name: 'Hide legends', exact: true });
    await expect(legends).toHaveAttribute('aria-pressed', 'true');
    expect(await page.evaluate(() => window.__bar.toolElement('lab.key') === window.__before)).toBe(true);
    expect((await reads()).key).toBe(start.key + 1);
    expect(before).not.toBeNull();
    // A tool with values that change and no watch list is read after the selection or the layout changed, and says so once.
    await page.evaluate(() => window.__t.helios.fire('selection:changed'));
    await frames(page, 2);
    expect((await reads()).plain).toBe(start.plain + 1);
    expect(watch.warnings.filter((line) => line.includes('"lab.plain" has values that change and no watch list'))).toHaveLength(1);
    expect(watch.warnings.filter((line) => line.includes('no watch list'))).toHaveLength(1);
    // What is watched is exactly what the tools name (beside the three events the capabilities of the scope follow);
    // nothing of the toolbar is left when it goes.
    const ofScope = ['editing:changed', 'mode:changed', 'network:replaced'];
    expect(await page.evaluate(() => window.__t.helios.listeners())).toEqual(['camera:change', 'layout:changed', 'layout:start', 'layout:stop', 'selection:changed', ...ofScope].sort());
    await page.evaluate(() => window.__bar.remove());
    expect(await page.evaluate(() => window.__t.helios.listeners())).toEqual(ofScope);
    // After a press a tool is read too: what it did may have changed what it shows.
    await page.evaluate(() => { window.__t.scope.append(window.__bar); });
    await frames(page, 2);
    const again = await reads();
    await page.getByRole('button', { name: 'Fit network', exact: true }).click();
    await frames(page, 2);
    expect((await reads()).camera).toBe(again.camera + 1);
  });

  test('bars-tool-03: while a tool runs its button is busy, and a second press does nothing', async ({ page }) => {
    await mountScope(page);
    await page.evaluate(() => {
      const t = window.__t;
      window.__bar = t.bar({ content: [{ id: 'lab.export', group: 'lab', icon: 'export', label: 'Export', run: () => { t.calls.push('export'); return new Promise((resolve) => { t.finish = resolve; }); } }] });
      window.__bar.addEventListener('helios-tool-run', (event) => t.calls.push(`ran ${event.detail.id}`));
    });
    await frames(page);
    const button = page.getByRole('button', { name: 'Export', exact: true });
    await button.click();
    await expect(button).toHaveAttribute('aria-busy', 'true');
    await button.click({ force: true });
    await button.focus();
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.__t.calls.slice())).toEqual(['export']);
    await page.evaluate(() => window.__t.finish());
    await expect(button).not.toHaveAttribute('aria-busy', 'true');
    expect(await page.evaluate(() => window.__t.calls.splice(0))).toEqual(['export', 'ran lab.export']);
    await button.click();
    expect(await page.evaluate(() => window.__t.calls.slice())).toEqual(['export']);
    await page.evaluate(() => window.__t.finish());
  });

  test('bars-tool-04: a tool that fails shows an error notice with the message, and its button stays usable', async ({ page }) => {
    await mountScope(page);
    await page.evaluate(() => {
      const t = window.__t;
      t.fail = true;
      window.__bar = t.bar({
        content: [
          { id: 'lab.throws', group: 'lab', icon: 'export', label: 'Export', run: () => { t.calls.push('export'); if (t.fail) throw new Error('No network is open.'); } },
          { id: 'lab.rejects', group: 'lab', icon: 'import', label: 'Import', run: () => Promise.reject(new Error('The file could not be read.')) },
          { id: 'lab.menu', group: 'lab', icon: 'more', label: 'Choose', menu: () => { throw new Error('No choices.'); } },
        ],
      });
    });
    await frames(page);
    const notice = page.locator('helios-notice');
    const button = page.getByRole('button', { name: 'Export', exact: true });
    await button.click();
    await expect(notice).toContainText('No network is open.');
    expect(await notice.evaluate((element) => element.kind)).toBe('error');
    await expect(button).toBeEnabled();
    await expect(button).not.toHaveAttribute('aria-busy', 'true');
    await page.evaluate(() => { window.__t.fail = false; });
    await button.click();
    expect(await page.evaluate(() => window.__t.calls.splice(0))).toEqual(['export', 'export']);
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await expect(notice).toContainText('The file could not be read.');
    await expect(page.getByRole('button', { name: 'Import', exact: true })).not.toHaveAttribute('aria-busy', 'true');
    await page.getByRole('button', { name: 'Choose', exact: true }).click();
    await expect(notice).toContainText('No choices.');
    await expect(notice).toHaveCount(1);
    // Each was logged once, and nothing was left unhandled.
    const errors = watch.errors.splice(0);
    expect(errors.filter((line) => line.startsWith('console.error'))).toHaveLength(3);
    expect(errors.filter((line) => line.startsWith('pageerror'))).toEqual([]);
  });

  test('bars-toolbar-01, -02, bars-tool-05: the tools of the registry by group and order; a tool that is registered gets a button and the others keep theirs', async ({ page }) => {
    await mountScope(page);
    await page.evaluate(() => {
      const t = window.__t;
      const tool = (id, group, order, label) => ({ id, group, order, label, icon: 'fit', run: () => t.calls.push(id) });
      for (const spec of [
        tool('view.fit', 'view', 20, 'Fit network'), tool('view.layout', 'view', 30, 'Pause layout'), tool('view.zoom-in', 'view', 40, 'Zoom in'),
        tool('view.zoom-out', 'view', 50, 'Zoom out'), tool('select.lasso', 'select', 10, 'Lasso'), tool('select.pointer', 'select', 40, 'Pointer'),
      ]) t.registry.tools.register(spec);
      window.__view = t.bar({ tools: 'view', label: 'View' });
      window.__all = t.bar({ label: 'All' });
      window.__two = t.bar({ tools: ['select', 'view'], label: 'Two' });
      window.__ids = t.bar({ toolIds: ['view.zoom-out', 'select.lasso', 'lab.missing'], label: 'Ids' });
      const markup = document.createElement('div');
      markup.innerHTML = '<helios-toolbar tools="select view" label="Markup"></helios-toolbar>';
      window.__markup = markup.firstElementChild;
      t.scope.append(markup);
    });
    await frames(page);
    const lists = () => page.evaluate(() => Object.fromEntries(['view', 'all', 'two', 'ids', 'markup'].map((name) => [name, window[`__${name}`].toolList])));
    expect(await lists()).toEqual({
      view: ['view.fit', 'view.layout', 'view.zoom-in', 'view.zoom-out'],
      all: ['view.fit', 'view.layout', 'view.zoom-in', 'view.zoom-out', 'select.lasso', 'select.pointer'],
      two: ['select.lasso', 'select.pointer', 'view.fit', 'view.layout', 'view.zoom-in', 'view.zoom-out'],
      ids: ['view.zoom-out', 'select.lasso'],
      markup: ['select.lasso', 'select.pointer', 'view.fit', 'view.layout', 'view.zoom-in', 'view.zoom-out'],
    });
    await expect(page.locator('helios-toolbar').first()).toHaveAccessibleName('View');
    // A tool with the order 25 stands between Fit (20) and the layout button (30); the other buttons are the same elements.
    const kept = await page.evaluate(async () => {
      const t = window.__t;
      const before = window.__view.toolList.map((id) => window.__view.toolElement(id));
      window.__remove = t.registry.tools.register({ id: 'lab.legends', group: 'view', order: 25, icon: 'legends', label: 'Show legends', run: () => t.calls.push('lab.legends') });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const after = window.__view.toolList.map((id) => window.__view.toolElement(id));
      return {
        list: window.__view.toolList,
        same: before.every((element) => after.includes(element) && element.isConnected),
        dom: [...window.__view.querySelectorAll('[data-bar-item]')].map((item) => item.dataset.itemId),
      };
    });
    expect(kept).toEqual({
      list: ['view.fit', 'lab.legends', 'view.layout', 'view.zoom-in', 'view.zoom-out'],
      same: true,
      dom: ['view.fit', 'lab.legends', 'view.layout', 'view.zoom-in', 'view.zoom-out'],
    });
    await page.locator('helios-toolbar').first().getByRole('button', { name: 'Show legends', exact: true }).click();
    expect(await page.evaluate(() => window.__t.calls.splice(0))).toEqual(['lab.legends']);
    // A tool that is replaced keeps its button, with the new name; one that is removed loses it.
    const replaced = await page.evaluate(async () => {
      const t = window.__t;
      const element = window.__view.toolElement('view.fit');
      t.registry.tools.set({ id: 'view.fit', group: 'view', order: 20, icon: 'fit', label: 'Frame network', run: () => t.calls.push('framed') });
      window.__remove();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return [window.__view.toolElement('view.fit') === element, element.label, window.__view.toolList, window.__view.toolElement('lab.legends')];
    });
    expect(replaced).toEqual([true, 'Frame network', ['view.fit', 'view.layout', 'view.zoom-in', 'view.zoom-out'], null]);
    await page.locator('helios-toolbar').first().getByRole('button', { name: 'Frame network', exact: true }).click();
    expect(await page.evaluate(() => window.__t.calls.splice(0))).toEqual(['framed']);
    // The groups shown can change; so can the tools given directly.
    expect(await page.evaluate(async () => {
      window.__view.tools = 'select';
      await window.__view.updateComplete;
      const first = window.__view.toolList;
      window.__view.content = [{ id: 'lab.only', group: 'lab', icon: 'fit', label: 'Only', run() {} }];
      await window.__view.updateComplete;
      const second = window.__view.toolList;
      window.__view.content = null;
      await window.__view.updateComplete;
      return [first, second, window.__view.toolList];
    })).toEqual([['select.lasso', 'select.pointer'], ['lab.only'], ['select.lasso', 'select.pointer']]);
  });

  test('a tool that needs a capability has a button only while the capability is there', async ({ page }) => {
    await mountScope(page);
    await page.evaluate(() => {
      const t = window.__t;
      t.selected = 0;
      window.__bar = t.bar({
        content: [
          { id: 'edit.delete', group: 'edit', icon: 'delete-selection', label: 'Delete selection', requires: ['editing', 'selection'], visible: () => t.selected > 0, run() {}, watch: ['selection:changed'] },
          { id: 'edit.add-node', group: 'edit', icon: 'add-node', label: 'Add node', requires: ['editing'], run() {} },
          { id: 'select.pointer', group: 'select', icon: 'pointer', label: 'Pointer', run() {} },
        ],
      });
    });
    await frames(page);
    const shown = () => page.evaluate(() => window.__t.read(window.__bar).map((item) => item.name));
    expect(await shown()).toEqual(['Pointer']);
    expect(await page.evaluate(() => [window.__bar.toolList, window.__bar.toolElement('edit.add-node')])).toEqual([['select.pointer'], null]);
    // Editing is turned on: the edit tools appear; Delete selection only with a selection.
    const pointer = await page.evaluate(() => { window.__pointer = window.__bar.toolElement('select.pointer'); const { helios, state } = window.__t; state.editing = true; helios.fire('editing:changed'); return true; });
    expect(pointer).toBe(true);
    await frames(page);
    expect(await shown()).toEqual(['Add node', 'Pointer']);
    expect(await page.evaluate(() => [window.__bar.toolList, window.__bar.toolElement('select.pointer') === window.__pointer])).toEqual([['edit.delete', 'edit.add-node', 'select.pointer'], true]);
    await page.evaluate(() => { const t = window.__t; t.selected = 3; t.helios.fire('selection:changed'); });
    await frames(page);
    expect(await shown()).toEqual(['Delete selection', 'Add node', 'Pointer']);
    await page.evaluate(() => { const t = window.__t; t.selected = 0; t.helios.fire('selection:changed'); });
    await frames(page);
    expect(await shown()).toEqual(['Add node', 'Pointer']);
    // Editing is turned off again.
    await page.evaluate(() => { const { helios, state } = window.__t; state.editing = false; helios.fire('editing:changed'); });
    await frames(page);
    expect(await shown()).toEqual(['Pointer']);
    // A capability the host sets.
    await page.evaluate(() => { window.__t.scope.capabilities = { editing: true }; });
    await frames(page, 3);
    expect(await shown()).toEqual(['Add node', 'Pointer']);
  });

  test('without an instance, tools that read one are disabled and the others work', async ({ page }) => {
    await mountScope(page, { instance: false });
    await page.evaluate(() => {
      const t = window.__t;
      window.__bar = t.bar({
        content: [
          { id: 'lab.needs', group: 'lab', icon: 'fit', label: (helios) => (helios.state.fit ? 'Fit is on' : 'Fit is off'), run: (helios) => { helios.state.fit = !helios.state.fit; }, watch: [] },
          { id: 'lab.free', group: 'lab', icon: 'history', label: 'Reset view', run: () => t.calls.push('reset') },
          { id: 'lab.pressed', group: 'lab', icon: 'legends', label: 'Legends', pressed: (helios) => helios.state.fit, run: () => t.calls.push('legends'), watch: [] },
        ],
      });
    });
    await frames(page);
    expect(await page.evaluate(() => window.__t.read(window.__bar))).toEqual([
      // A name that is read from the instance falls back to the id.
      { id: 'lab.needs', role: 'button', name: 'lab.needs', pressed: null, disabled: true },
      { id: 'lab.free', role: 'button', name: 'Reset view', pressed: null, disabled: false },
      { id: 'lab.pressed', role: 'button', name: 'Legends', pressed: 'false', disabled: false },
    ]);
    await page.getByRole('button', { name: 'Reset view', exact: true }).click();
    expect(await page.evaluate(() => window.__t.calls.splice(0))).toEqual(['reset']);
    // The instance arrives: the tools read it.
    await page.evaluate(() => { window.__t.scope.helios = window.__t.helios; });
    await frames(page, 3);
    expect(await page.evaluate(() => window.__t.read(window.__bar).map((item) => [item.name, item.pressed, item.disabled]))).toEqual([
      ['Fit is on', null, false], ['Reset view', null, false], ['Legends', 'true', false],
    ]);
    await page.getByRole('button', { name: 'Fit is on', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Fit is off', exact: true })).toBeVisible();
    expect(watch.warnings).toEqual([]);
  });

  test('a tool that runs a command is enabled as the command is, runs it, and shows its shortcut in the tooltip', async ({ page }) => {
    await mountScope(page);
    await page.evaluate(() => {
      const { lib } = window.__ui;
      const t = window.__t;
      t.on = false;
      t.registry.commands.register({ id: 'selection.delete', label: 'Delete selection', shortcut: 'Mod+Backspace', enabled: () => t.on, run: (argument) => { t.calls.push(['delete', argument?.event?.type ?? null, argument?.source === window.__bar, argument?.options?.zoomFactor ?? null]); } });
      t.registry.commands.register({ id: 'lab.broken', label: 'Broken', run: () => { throw new Error('No network is open.'); } });
      // The shortcuts a workspace would give its subtree.
      t.scope.shortcuts = new lib.Shortcuts({ commands: t.registry.commands, apple: false });
      window.__bar = t.bar({
        content: [
          { id: 'edit.delete', group: 'edit', icon: 'delete-selection', label: 'Delete selection', command: 'selection.delete' },
          { id: 'lab.broken', group: 'edit', icon: 'export', label: 'Broken', command: 'lab.broken' },
        ],
      });
    });
    await frames(page, 3);
    const button = page.getByRole('button', { name: 'Delete selection', exact: true });
    await expect(button).toBeDisabled();
    await page.evaluate(() => { window.__t.on = true; window.__t.registry.commands.refresh(); });
    await expect(button).toBeEnabled();
    await button.click();
    await frames(page);
    // The command is told the press, the toolbar and the options of the toolbar.
    expect(await page.evaluate(() => window.__t.calls.splice(0))).toEqual([['delete', 'click', true, null]]);
    // The shortcut is in the tooltip; the name stays the label.
    expect(await button.evaluate((element) => [element.label, element.hint])).toEqual(['Delete selection', 'Delete selection (Ctrl+⌫)']);
    // (The pointer leaves first: a tooltip is not shown again over what was just pressed.)
    await page.mouse.move(2, 2);
    await button.hover();
    await expect(page.getByRole('tooltip')).toHaveText('Delete selection (Ctrl+⌫)');
    // A command that fails is reported by the commands, once: here nobody listens, so it is logged.
    await page.getByRole('button', { name: 'Broken', exact: true }).click();
    await frames(page, 3);
    const errors = watch.errors.splice(0);
    expect(errors.filter((line) => line.startsWith('console.error'))).toHaveLength(1);
    expect(errors.filter((line) => line.startsWith('pageerror'))).toEqual([]);
    await expect(page.getByRole('button', { name: 'Broken', exact: true })).not.toHaveAttribute('aria-busy', 'true');
  });

  test('the frame, the size and the direction of a toolbar; tools that do not fit go to the menu of "More"', async ({ page }) => {
    await mountScope(page);
    await page.evaluate(() => {
      const t = window.__t;
      const tools = ['Add node', 'Add edge', 'Lasso', 'Rectangle', 'Move nodes', 'Pointer'].map((label, index) => ({
        id: `lab.${index}`, group: index < 2 ? 'edit' : 'select', icon: 'pointer', label, exclusive: 'pointer', run: () => t.calls.push(label),
      }));
      window.__plain = t.bar({ content: tools, label: 'Plain' });
      window.__framed = t.bar({ content: tools, label: 'Framed', material: 'solid', reverse: true });
      window.__compact = t.bar({ content: tools, label: 'Compact', size: 'compact', orientation: 'vertical' });
      const narrow = document.createElement('div');
      narrow.style.inlineSize = '150px';
      window.__narrow = window.__ui.lib.createElement(document, window.__ui.lib.HeliosToolbar, { content: tools, label: 'Narrow', overflow: 'menu', material: 'auto' });
      narrow.append(window.__narrow);
      t.scope.append(narrow);
    });
    await frames(page, 4);
    const measured = await page.evaluate(() => {
      const box = (element) => { const rect = element.getBoundingClientRect(); return [Math.round(rect.width), Math.round(rect.height)]; };
      const first = (bar) => bar.toolElement('lab.0');
      const icon = first(window.__plain).querySelector('svg').getBoundingClientRect();
      return {
        tool: box(first(window.__plain)),
        icon: [Math.round(icon.width), Math.round(icon.height)],
        stroke: getComputedStyle(first(window.__plain).querySelector('svg')).strokeWidth,
        plainFrame: [window.__plain.hasAttribute('data-frame'), getComputedStyle(window.__plain).borderTopWidth],
        framed: [window.__framed.getAttribute('data-material'), getComputedStyle(window.__framed).borderTopWidth, getComputedStyle(window.__framed).backgroundColor !== 'rgba(0, 0, 0, 0)'],
        auto: [window.__narrow.hasAttribute('data-frame'), window.__narrow.getAttribute('data-material')],
        // Reversed: the first tool is nearest the end.
        reversed: first(window.__framed).getBoundingClientRect().left > window.__framed.toolElement('lab.5').getBoundingClientRect().left,
        compact: box(first(window.__compact)),
        column: first(window.__compact).getBoundingClientRect().top < window.__compact.toolElement('lab.5').getBoundingClientRect().top
          && first(window.__compact).getBoundingClientRect().left === window.__compact.toolElement('lab.5').getBoundingClientRect().left,
        orientation: [window.__plain.getAttribute('aria-orientation'), window.__compact.getAttribute('aria-orientation')],
        moved: window.__narrow.movedItems.map((item) => item.dataset.itemId),
      };
    });
    expect(measured).toMatchObject({
      tool: [35, 35],
      icon: [21, 21],
      stroke: '1.8px',
      plainFrame: [false, '0px'],
      framed: ['solid', '1px', true],
      auto: [true, null],
      reversed: true,
      compact: [28, 28],
      column: true,
      orientation: ['horizontal', 'vertical'],
    });
    expect(measured.moved.length).toBeGreaterThan(0);
    // The menu of "More" lists the tools that do not fit as what they are: one of a set, pressed or not.
    const narrow = page.locator('helios-toolbar', { has: page.locator('[data-bar-more]') });
    await narrow.getByRole('button', { name: 'Pointer', exact: true }).or(narrow.getByRole('button', { name: 'More', exact: true })).last().click();
    const items = page.getByRole('menuitemradio');
    await expect(items.first()).toBeVisible();
    const last = page.getByRole('menuitemradio', { name: 'Pointer', exact: true });
    await expect(last).toHaveAttribute('aria-checked', 'false');
    await last.click();
    await frames(page, 3);
    expect(await page.evaluate(() => window.__t.calls.splice(0))).toEqual(['Pointer']);
    expect(await page.evaluate(() => window.__narrow.toolElement('lab.5').getAttribute('aria-pressed'))).toBe('true');

    // The track lays the items out and is nothing to a reader. It takes focus (and so stands in the accessibility
    // tree, between the bar and its items) only while it is the element that scrolls: a browser would make that a
    // tab stop of its own.
    expect(await page.evaluate(async () => {
      const says = (bar) => { const track = bar.querySelector('.helios-bar__track'); return [bar.overflow, track.getAttribute('role'), track.getAttribute('tabindex')]; };
      const out = { plain: says(window.__plain), menu: says(window.__narrow) };
      window.__plain.overflow = 'scroll';
      await window.__plain.updateComplete;
      out.scroll = says(window.__plain);
      window.__plain.overflow = 'none';
      await window.__plain.updateComplete;
      out.none = says(window.__plain);
      return out;
    })).toEqual({
      plain: ['wrap', 'presentation', null],
      menu: ['menu', 'presentation', null],
      scroll: ['scroll', 'presentation', '-1'],
      none: ['none', 'presentation', null],
    });
  });
});
