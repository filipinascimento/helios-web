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
});
