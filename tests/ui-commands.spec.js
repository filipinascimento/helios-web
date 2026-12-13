// Commands, shortcuts and capabilities in a workspace: docs/ui/spec/08_bars_and_tools.md, section 8,
// and docs/ui/spec/01_architecture.md, section 8.3.
import { expect, test } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

// Interfaces in hosts of their own, each with a panel that holds a text field and a button. Runs in the page.
async function mountInterfaces(page, { count = 1, options = {} } = {}) {
  await openGallery(page);
  await page.evaluate(({ count, options }) => {
    const { lib, stage } = window.__ui;
    lib.HeliosUI.deprecations = 'throw';
    window.__ran = [];
    window.__interfaces = [];
    for (let index = 0; index < count; index += 1) {
      const host = document.createElement('div');
      host.id = `host-${index}`;
      Object.assign(host.style, { position: 'relative', flex: 'none', inlineSize: '640px', blockSize: '360px', overflow: 'hidden' });
      stage.append(host);
      const ui = new lib.HeliosUI({ preset: 'panels', container: host, ...options });
      const field = Object.assign(document.createElement('input'), { type: 'text', value: 'abc', className: 'host-field' });
      field.setAttribute('aria-label', `Notes ${index}`);
      const button = Object.assign(document.createElement('button'), { type: 'button', textContent: `Plain ${index}`, className: 'host-button' });
      const content = document.createElement('div');
      content.append(field, button);
      ui.createPanel({ id: 'controls', title: `Controls ${index}`, content });
      window.__interfaces.push(ui);
    }
    window.__interface = window.__interfaces[0];
  }, { count, options });
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

const settle = (page) => page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 30)));

test.describe('commands, shortcuts and capabilities of a workspace', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 1300, height: 800 });
  });
  test.afterEach(() => watch.assertClean());

  test('the workspace is the scope of its commands, its capabilities and its shortcuts', async ({ page }) => {
    await mountInterfaces(page, { options: { capabilities: { files: false, 'lab.gpu': true } } });
    const result = await page.evaluate(() => {
      const { lib } = window.__ui;
      const ui = window.__interface;
      const workspace = ui.element;
      const panel = workspace.querySelector('helios-panel');
      ui.commands.register({ id: 'lab.snapshot', label: 'Save a snapshot', shortcut: 'Mod+Shift+S', run() {} });
      // A command of the registry is one of the workspace too; one of the workspace is not one of the registry.
      ui.registry.commands.register({ id: 'lab.shared', label: 'Shared', run() {} });
      return {
        commands: [lib.contextOf(panel, 'commands') === ui.commands, ui.commands === workspace.commands, ui.commands instanceof lib.CommandCollection],
        inherited: [ui.commands.has('lab.shared'), ui.registry.commands.has('lab.snapshot'), ui.registry.commands.has('view.fit'), ui.commands.has('view.fit')],
        tools: ui.tools === ui.registry.tools,
        capabilities: [lib.contextOf(panel, 'capabilities') === ui.capabilities, ui.capabilities instanceof lib.Capabilities, ui.capabilities === workspace.capabilities],
        values: ['helios', 'files', 'lab.gpu', 'editing'].map((name) => ui.capabilities.has(name)),
        shortcuts: [lib.contextOf(panel, 'shortcuts') === ui.shortcuts, ui.shortcuts instanceof lib.Shortcuts],
        bindings: ui.shortcuts.list().map((binding) => [binding.command, binding.shortcut]),
        target: workspace.shortcutTarget,
        // Outside every scope: the commands of the default registry, and nothing but files.
        outside: [lib.contextOf(document.body, 'commands') === lib.defaultRegistry.commands, lib.contextOf(document.body, 'capabilities').snapshot().files, lib.contextOf(document.body, 'capabilities').has('helios'), lib.contextOf(document.body, 'shortcuts') ?? null],
      };
    });
    expect(result).toEqual({
      commands: [true, true, true],
      inherited: [true, false, false, true],
      tools: true,
      capabilities: [true, true, true],
      values: [false, false, true, false],
      shortcuts: [true, true],
      // The built-in shortcuts, then the host's.
      bindings: [['panel.next', 'F6'], ['panel.previous', 'Shift+F6'], ['workspace.save', 'Mod+S'], ['network.open', 'Mod+O'], ['selection.clear', 'Escape'], ['selection.delete', 'Delete'], ['selection.delete', 'Backspace'], ['lab.snapshot', 'Mod+Shift+S']],
      target: 'element',
      outside: [true, true, false, null],
    });
    // The host changes a capability while the interface runs, and its subscribers hear it.
    const heard = await page.evaluate(() => {
      const ui = window.__interface;
      const seen = [];
      ui.capabilities.subscribe(({ changed }) => seen.push(changed));
      ui.capabilities.set('files', true);
      ui.capabilities.set('files', true);
      return [seen, ui.capabilities.has('files')];
    });
    expect(heard).toEqual([[['files']], true]);
    // Away from the page the interface hears nothing; back in it, it does again.
    const away = await page.evaluate(() => {
      const ui = window.__interface;
      const workspace = ui.element;
      const host = workspace.parentElement;
      const capabilities = ui.capabilities;
      workspace.remove();
      const gone = ui.shortcuts;
      host.append(workspace);
      return [gone, ui.shortcuts instanceof window.__ui.lib.Shortcuts, ui.capabilities === capabilities, ui.capabilities.has('lab.gpu')];
    });
    expect(away).toEqual([null, true, true, true]);
  });

  test('a scope has the capabilities of its instance, and sets its own over them', async ({ page }) => {
    await openGallery(page);
    const result = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      const handlers = new Map();
      const state = { editing: false };
      const helios = {
        network: {},
        storage: { type: 'dummy' },
        behaviors: { has: (id) => id === 'selection' },
        editing: () => state.editing,
        mode: () => '2d',
        on(type, handler) { handlers.set(type, handler); return () => handlers.delete(type); },
      };
      const scope = document.createElement('helios-scope');
      const inner = document.createElement('helios-scope');
      const leaf = document.createElement('span');
      inner.append(leaf);
      scope.append(inner);
      stage.append(scope);
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const read = (element) => { const c = lib.contextOf(element, 'capabilities'); return ['helios', 'editing', 'selection', 'storage', 'files'].map((name) => c.has(name)); };
      const out = { bare: read(leaf) };
      scope.helios = helios;
      await frame();
      out.withInstance = read(leaf);
      const first = lib.contextOf(leaf, 'capabilities');
      state.editing = true;
      handlers.get('editing:changed')();
      out.afterEvent = read(leaf);
      // An inner scope without an instance and without capabilities of its own leaves them to the outer one.
      out.inherited = lib.contextOf(leaf, 'capabilities') === first;
      inner.capabilities = { files: false };
      await frame();
      out.innerOwn = [lib.contextOf(leaf, 'capabilities') !== first, ...read(leaf)];
      inner.capabilities = null;
      scope.capabilities = { editing: false, files: false };
      await frame();
      out.overridden = [lib.contextOf(leaf, 'capabilities') === first, ...read(leaf)];
      scope.capabilities = { files: false };
      await frame();
      out.released = read(leaf);
      // Capabilities that were made elsewhere are passed on as they are.
      const shared = new lib.Capabilities({ overrides: { 'lab.gpu': true } });
      scope.capabilities = shared;
      await frame();
      out.shared = lib.contextOf(leaf, 'capabilities') === shared;
      scope.remove();
      out.listening = handlers.size;
      return out;
    });
    expect(result).toEqual({
      bare: [false, false, false, false, true],
      withInstance: [true, false, true, false, true],
      afterEvent: [true, true, true, false, true],
      inherited: true,
      innerOwn: [true, false, false, false, false, false],
      overridden: [true, true, false, true, false, false],
      released: [true, true, true, false, false],
      shared: true,
      listening: 0,
    });
  });

  test('bars-commands-01, -02, -03: a shortcut runs its command wherever the focus is inside the workspace; typing wins; a disabled command leaves the key alone', async ({ page }) => {
    await mountInterfaces(page);
    await page.evaluate(() => {
      const ui = window.__interface;
      window.__canDelete = true;
      window.__defaults = [];
      // The host's own, in place of the built-in ones.
      ui.commands.set({ id: 'workspace.save', label: 'Save workspace', shortcut: 'Mod+S', run: (event) => { window.__ran.push(['save', event?.type ?? null]); } });
      ui.commands.set({ id: 'selection.delete', label: 'Delete selection', shortcut: ['Delete', 'Backspace'], enabled: () => window.__canDelete, run: () => { window.__ran.push(['delete']); } });
      ui.commands.set({ id: 'selection.clear', label: 'Clear selection', shortcut: 'Escape', shortcutScope: 'canvas', run: () => { window.__ran.push(['clear']); } });
      // What the browser would have done with the key, had no command taken it.
      ui.element.parentElement.addEventListener('keydown', (event) => { if (event.key !== 'Meta' && event.key !== 'Control') window.__defaults.push([event.key, event.defaultPrevented]); });
    });
    const ran = () => page.evaluate(() => window.__ran.splice(0));
    const defaults = () => page.evaluate(() => window.__defaults.splice(0));
    const field = page.getByRole('textbox', { name: 'Notes 0', exact: true });
    const plain = page.getByRole('button', { name: 'Plain 0', exact: true });

    // Mod+S: in a text field, on a button, on a button of the panel's header.
    await field.focus();
    await page.keyboard.press('ControlOrMeta+s');
    await plain.focus();
    await page.keyboard.press('ControlOrMeta+s');
    await page.locator('#host-0 helios-panel').getByRole('button', { name: 'Collapse Controls 0', exact: true }).focus();
    await page.keyboard.press('ControlOrMeta+s');
    await settle(page);
    expect(await ran()).toEqual([['save', 'keydown'], ['save', 'keydown'], ['save', 'keydown']]);
    expect(await defaults()).toEqual([['s', true], ['s', true], ['s', true]]);

    // In a text field Delete and Backspace edit the text.
    await field.focus();
    await field.evaluate((input) => input.setSelectionRange(3, 3));
    await page.keyboard.press('Backspace');
    await field.evaluate((input) => input.setSelectionRange(0, 0));
    await page.keyboard.press('Delete');
    await settle(page);
    expect(await field.inputValue()).toBe('b');
    expect(await ran()).toEqual([]);
    expect((await defaults()).filter(([key]) => key === 'Backspace' || key === 'Delete')).toEqual([['Backspace', false], ['Delete', false]]);

    // On a button they delete the selection; a command that is not enabled leaves the key to the browser.
    await plain.focus();
    await page.keyboard.press('Delete');
    await settle(page);
    expect(await ran()).toEqual([['delete']]);
    expect(await defaults()).toEqual([['Delete', true]]);
    await page.evaluate(() => { window.__canDelete = false; });
    await page.keyboard.press('Delete');
    await settle(page);
    expect(await ran()).toEqual([]);
    expect(await defaults()).toEqual([['Delete', false]]);

    // Escape clears the selection only with the focus on the graph: in a panel the key is the panel's.
    await page.keyboard.press('Escape');
    await settle(page);
    expect(await ran()).toEqual([]);
    await page.evaluate(() => { const workspace = window.__interface.element; workspace.tabIndex = -1; workspace.focus(); });
    await page.keyboard.press('Escape');
    await settle(page);
    expect(await ran()).toEqual([['clear']]);

    // A key pressed outside the workspace is not heard.
    await page.evaluate(() => {
      const outside = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Outside', id: 'outside' });
      window.__ui.stage.append(outside);
      outside.addEventListener('keydown', (event) => { if (event.key === 's') event.preventDefault(); });
      outside.focus();
    });
    await page.keyboard.press('ControlOrMeta+s');
    await settle(page);
    expect(await ran()).toEqual([]);
  });

  test('bars-commands-04: with two workspaces a shortcut runs the command of the one it was pressed in; in the document it is heard everywhere', async ({ page }) => {
    await mountInterfaces(page, { count: 2 });
    await page.evaluate(() => {
      window.__interfaces.forEach((ui, index) => {
        ui.commands.set({ id: 'workspace.save', label: 'Save workspace', shortcut: 'Mod+S', run: () => { window.__ran.push(`save ${index}`); } });
      });
      window.addEventListener('keydown', (event) => { if (event.key === 's' && (event.metaKey || event.ctrlKey)) event.preventDefault(); });
    });
    const ran = () => page.evaluate(() => window.__ran.splice(0));
    await page.getByRole('textbox', { name: 'Notes 1', exact: true }).focus();
    await page.keyboard.press('ControlOrMeta+s');
    await settle(page);
    expect(await ran()).toEqual(['save 1']);
    await page.getByRole('textbox', { name: 'Notes 0', exact: true }).focus();
    await page.keyboard.press('ControlOrMeta+s');
    await settle(page);
    expect(await ran()).toEqual(['save 0']);

    // Heard in the document: with the focus anywhere, and still once.
    await page.evaluate(() => { window.__interfaces[1].element.shortcutTarget = 'document'; });
    await settle(page);
    await page.evaluate(() => { document.activeElement?.blur(); });
    await page.keyboard.press('ControlOrMeta+s');
    await settle(page);
    expect(await ran()).toEqual(['save 1']);
    await page.getByRole('textbox', { name: 'Notes 1', exact: true }).focus();
    await page.keyboard.press('ControlOrMeta+s');
    await settle(page);
    expect(await ran()).toEqual(['save 1']);
    // And not at all.
    await page.evaluate(() => { for (const ui of window.__interfaces) ui.element.shortcutTarget = 'none'; });
    await settle(page);
    await page.keyboard.press('ControlOrMeta+s');
    await settle(page);
    expect(await ran()).toEqual([]);
    // The option of the interface.
    expect(await page.evaluate(() => {
      const { lib, stage } = window.__ui;
      const targets = [];
      for (const shortcuts of [undefined, 'document', 'host', false, 'elsewhere']) {
        const host = document.createElement('div');
        host.style.cssText = 'position: relative; inline-size: 200px; block-size: 120px;';
        stage.append(host);
        const ui = new lib.HeliosUI({ preset: 'panels', container: host, shortcuts });
        targets.push(ui.element.shortcutTarget);
        ui.destroy();
        host.remove();
      }
      return targets;
    })).toEqual(['element', 'document', 'host', 'none', 'element']);
  });

  test('bars-commands-06: a command that fails rejects and shows one error notice, from code, from a button and from a shortcut', async ({ page }) => {
    await mountInterfaces(page);
    await page.evaluate(() => {
      const { lib } = window.__ui;
      const ui = window.__interface;
      ui.commands.register({ id: 'lab.broken', label: 'Broken', shortcut: 'Mod+B', run: () => { throw new Error('No network is open.'); } });
      ui.commands.register({ id: 'lab.later', label: 'Later', run: () => Promise.reject(new Error('The file could not be read.')) });
      const button = lib.createElement(document, lib.HeliosButton, { label: 'Read file', command: 'lab.later' });
      ui.element.querySelector('helios-panel .host-field').after(button);
    });
    const notice = page.locator('#host-0 helios-notice');
    // What the page logged since the last look, and what it left unhandled.
    const logged = () => {
      const errors = watch.errors.splice(0);
      return { logged: errors.filter((line) => line.startsWith('console.error')).length, unhandled: errors.filter((line) => line.startsWith('pageerror')).length };
    };
    const outcome = await page.evaluate(() => window.__interface.commands.run('lab.broken').then(() => 'resolved', (error) => `rejected: ${error.message}`));
    expect(outcome).toBe('rejected: No network is open.');
    await expect(notice).toHaveCount(1);
    await expect(notice).toContainText('No network is open.');
    expect(await notice.evaluate((element) => element.kind)).toBe('error');
    // The error is logged too, once. (Firefox prints an error as its name.)
    expect(logged()).toEqual({ logged: 1, unhandled: 0 });

    // From a button: the same notice, and nothing is left unhandled in the page.
    await page.getByRole('button', { name: 'Read file', exact: true }).click();
    await expect(notice).toContainText('The file could not be read.');
    await expect(notice).toHaveCount(1);
    expect(logged()).toEqual({ logged: 1, unhandled: 0 });

    // From a shortcut.
    // A notice from code stands in the same place, and is replaced by the next one.
    expect(await page.evaluate(() => window.__interface.notify('Saved', { kind: 'success' })?.localName)).toBe('helios-notice');
    await expect(notice).toContainText('Saved');
    await expect(notice).toHaveCount(1);
    await page.getByRole('textbox', { name: 'Notes 0', exact: true }).focus();
    await page.keyboard.press('ControlOrMeta+b');
    await expect(notice).toContainText('No network is open.');
    expect(logged()).toEqual({ logged: 1, unhandled: 0 });
    // The button is usable again, and a command that is not registered rejects without a notice of its own kind.
    const missing = await page.evaluate(() => window.__interface.commands.run('lab.missing').then(() => 'resolved', (error) => error.constructor.name));
    expect(missing).toBe('RangeError');
  });

  test('the interface gives the collections of its registry, dialogs and menus', async ({ page }) => {
    await mountInterfaces(page);
    const members = await page.evaluate(() => {
      const ui = window.__interface;
      return ['panels', 'tools', 'commands', 'controls', 'components', 'analysis', 'generators', 'arrangements', 'themes', 'strings', 'icons']
        .filter((name) => ui[name] !== ui.registry[name]);
    });
    // The commands are the workspace's own, over those of the registry.
    expect(members).toEqual(['commands']);
    // A dialog over the workspace, answered with its buttons.
    const answer = page.evaluate(() => window.__interface.dialogs.confirm({ heading: 'Remove 12 nodes?', message: 'This cannot be undone.', confirmLabel: 'Remove', danger: true }));
    const dialog = page.locator('#host-0 helios-dialog');
    await expect(dialog.getByRole('heading', { name: 'Remove 12 nodes?', exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
    expect(await answer).toBe(true);
    await expect(dialog).toHaveCount(0);
    const text = page.evaluate(() => window.__interface.dialogs.prompt({ heading: 'Name the selection', label: 'Name', value: 'Hubs' }));
    await expect(dialog.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue('Hubs');
    await page.keyboard.press('Enter');
    expect(await text).toBe('Hubs');
    // A menu at an element of the interface.
    await page.evaluate(() => {
      const anchor = window.__interface.element.querySelector('.host-button');
      window.__interface.menus.open(anchor, [{ id: 'one', label: 'First', run: () => window.__ran.push('first') }, { id: 'two', label: 'Second' }]);
    });
    await page.getByRole('menuitem', { name: 'First', exact: true }).click();
    expect(await page.evaluate(() => window.__ran.splice(0))).toEqual(['first']);
    await expect(page.getByRole('menu')).toHaveCount(0);
    // Away from the page there is nowhere to show a notice.
    expect(await page.evaluate(() => { const ui = window.__interface; ui.element.remove(); return ui.notify('Nobody sees this'); })).toBe(null);
  });

  test('panels-panel-10: F6 moves the focus through the open panels in the order of the arrangement and wraps; each workspace cycles its own', async ({ page }) => {
    // The hosts are narrow: the desktop layout is asked for, so that every panel is shown.
    await mountInterfaces(page, { count: 2, options: { layout: 'desktop' } });
    await page.evaluate(() => {
      const ui = window.__interface;
      const content = (name) => {
        const input = Object.assign(document.createElement('input'), { type: 'text' });
        input.setAttribute('aria-label', name);
        return input;
      };
      ui.createPanel({ id: 'left', title: 'Left', content: content('In left'), dock: 'left', width: 180 });
      ui.createPanel({ id: 'right', title: 'Right', content: content('In right'), dock: 'right', width: 180 });
      ui.createPanel({ id: 'below', title: 'Below', content: content('In below'), dock: 'bottom' });
      window.__defaults = [];
      for (const each of window.__interfaces) {
        each.element.parentElement.addEventListener('keydown', (event) => { if (event.key === 'F6') window.__defaults.push(event.defaultPrevented); });
      }
    });
    await settle(page);
    // Where the keyboard focus is: the host and the panel.
    const where = () => page.evaluate(() => {
      const active = document.activeElement;
      return [active?.closest('[id^="host-"]')?.id ?? null, active?.closest('helios-panel')?.panelId ?? null, window.__interface.arrangement.focus];
    });
    const press = async (key) => { await page.keyboard.press(key); await settle(page); };
    expect(await page.evaluate(() => window.__interface.arrangement.openKeys())).toEqual(['left', 'right', 'below', 'controls']);
    // From the last panel F6 wraps to the first, then goes on in the order of the arrangement.
    await page.getByRole('textbox', { name: 'Notes 0', exact: true }).focus();
    const seen = [];
    for (let step = 0; step < 5; step += 1) {
      await press('F6');
      seen.push((await where()).slice(1));
    }
    expect(seen).toEqual([['left', 'left'], ['right', 'right'], ['below', 'below'], ['controls', 'controls'], ['left', 'left']]);
    expect(await page.evaluate(() => document.activeElement.getAttribute('aria-label'))).toBe('In left');
    // Shift+F6 goes back, and wraps.
    await press('Shift+F6');
    expect((await where())[1]).toBe('controls');
    await press('Shift+F6');
    expect((await where())[1]).toBe('below');
    expect(await page.evaluate(() => window.__defaults.splice(0))).toEqual(Array(7).fill(true));
    // From outside the panels: the first one, or the last one going back.
    const outside = () => page.evaluate(() => { const workspace = window.__interface.element; workspace.tabIndex = -1; workspace.focus(); });
    await outside();
    await press('F6');
    expect((await where())[1]).toBe('left');
    await outside();
    await press('Shift+F6');
    expect((await where())[1]).toBe('controls');
    // The other workspace cycles its own panels, and this one keeps its focused panel.
    await page.getByRole('textbox', { name: 'Notes 1', exact: true }).focus();
    await press('F6');
    expect(await where()).toEqual(['host-1', 'controls', 'controls']);
    expect(await page.evaluate(() => window.__interfaces.map((ui) => ui.arrangement.focus))).toEqual(['controls', 'controls']);
    await page.evaluate(() => window.__defaults.splice(0));

    // A host takes a built-in command away: the key is the browser's again.
    await page.getByRole('textbox', { name: 'In right', exact: true }).focus();
    expect(await page.evaluate(() => window.__interface.commands.unregister('panel.next'))).toBe(true);
    await press('F6');
    // (What the browser does with its own F6 differs: one of them moves the focus between the parts of the page.)
    expect(await page.evaluate(() => [window.__interface.commands.has('panel.next'), window.__defaults.splice(0)])).toEqual([false, [false]]);
    await page.getByRole('textbox', { name: 'In right', exact: true }).focus();
    // A command of the registry with that id shows through now; the other workspace keeps its own.
    await page.evaluate(() => {
      const [ui, other] = window.__interfaces;
      ui.registry.commands.register({ id: 'panel.next', label: 'Next of the lab', shortcut: 'F6', run: () => { window.__ran.push('registry'); } });
      window.__labels = [ui.commands.get('panel.next').label, other.commands.get('panel.next').label];
    });
    expect(await page.evaluate(() => window.__labels)).toEqual(['Next of the lab', 'Next panel']);
    await press('F6');
    expect((await where())[1]).toBe('right');
    expect(await page.evaluate(() => [window.__ran.splice(0), window.__defaults.splice(0)])).toEqual([['registry'], [true]]);
    // The host puts the built-in back over it, or its own in its place.
    await page.evaluate(() => {
      const { lib } = window.__ui;
      const ui = window.__interface;
      ui.commands.register(lib.workspaceCommands(ui.element).find((command) => command.id === 'panel.next'));
    });
    await press('F6');
    expect((await where())[1]).toBe('below');
    await page.evaluate(() => window.__interface.commands.set({ id: 'panel.next', label: 'Mine', shortcut: 'F6', run: () => { window.__ran.push('mine'); } }));
    await press('F6');
    expect((await where())[1]).toBe('below');
    expect(await page.evaluate(() => window.__ran.splice(0))).toEqual(['mine']);
    // Without an open panel the command is disabled and the key is left alone.
    await page.evaluate(() => {
      const other = window.__interfaces[1];
      other.close('controls');
      other.element.tabIndex = -1;
      other.element.focus();
      window.__defaults.length = 0;
    });
    await settle(page);
    await press('F6');
    expect(await page.evaluate(() => [window.__interfaces[1].commands.enabled('panel.next'), window.__defaults.splice(0)])).toEqual([false, [false]]);
  });

  test('the built-in commands are the workspace\'s own: named in its strings, kept over a change of registry, given to panels a host placed', async ({ page }) => {
    await openGallery(page);
    const result = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const hostOf = () => {
        const host = document.createElement('div');
        host.style.cssText = 'position: relative; flex: none; inline-size: 420px; block-size: 240px;';
        stage.append(host);
        return host;
      };
      const out = {};
      // Two workspaces written without a registry share the default one, and each has its own built-in commands.
      const one = lib.createElement(document, lib.HeliosWorkspace, { strings: { 'command.panel.next': 'Panel siguiente' } });
      const two = lib.createElement(document, lib.HeliosWorkspace, {});
      hostOf().append(one);
      hostOf().append(two);
      await frame();
      out.separate = [one.commands !== two.commands, one.commands.get('view.fit') !== two.commands.get('view.fit'), lib.defaultRegistry.commands.has('view.fit')];
      out.ids = one.commands.ids().join(' ') === lib.BUILTIN_COMMANDS.map((command) => command.id).join(' ');
      out.context = [lib.contextOf(one, 'commands') === one.commands, lib.contextOf(one.frame.area, 'commands') === one.commands];
      // The names are in the strings of the workspace, and follow them; a command the host replaced keeps its name.
      out.named = [one.commands.get('panel.next').label, two.commands.get('panel.next').label];
      one.commands.set({ id: 'selection.clear', label: 'Deselect', run() {} });
      one.strings = { 'command.panel.next': 'Suivant', 'command.selection.clear': 'Effacer' };
      await frame();
      out.renamed = [one.commands.get('panel.next').label, one.commands.get('selection.clear').label, one.commands.get('view.fit').label];
      // Another registry: the commands the host registered here stay, the inherited ones are those of the new registry.
      const first = new lib.UIRegistry({ parent: lib.defaultRegistry });
      const second = new lib.UIRegistry({ parent: lib.defaultRegistry });
      first.commands.register({ id: 'lab.first', label: 'First', run() {} });
      second.commands.register({ id: 'lab.second', label: 'Second', shortcut: 'Mod+J', run() {} });
      two.registry = first;
      await frame();
      two.commands.register({ id: 'lab.mine', label: 'Mine', run() {} });
      const commands = two.commands;
      const before = ['lab.first', 'lab.second', 'lab.mine', 'view.fit'].map((id) => commands.has(id));
      two.registry = second;
      await frame();
      out.swapped = [commands === two.commands, before, ['lab.first', 'lab.second', 'lab.mine', 'view.fit'].map((id) => commands.has(id))];
      out.bindings = two.shortcuts.list().map((binding) => binding.command).includes('lab.second');
      // A panel the host placed outside the frame runs the commands of the workspace.
      two.registry.panels.register({ id: 'notes', name: 'Notes', render: ({ body }) => { body.append(Object.assign(document.createElement('p'), { textContent: 'Notes' })); } });
      const aside = hostOf();
      two.mount('notes', aside);
      await frame();
      const panel = aside.querySelector('helios-panel');
      out.placed = [Boolean(panel), panel ? lib.contextOf(panel, 'commands') === two.commands : null];
      return out;
    });
    expect(result).toEqual({
      separate: [true, true, false],
      ids: true,
      context: [true, true],
      named: ['Panel siguiente', 'Next panel'],
      renamed: ['Suivant', 'Deselect', 'Fit network'],
      swapped: [true, [true, false, true, true], [false, true, true, true]],
      bindings: true,
      placed: [true, true],
    });
  });

  test('a button that runs Undo arrangement is enabled while there is an arrangement to return to', async ({ page }) => {
    await mountInterfaces(page);
    await page.evaluate(() => {
      const { lib } = window.__ui;
      const ui = window.__interface;
      const button = lib.createElement(document, lib.HeliosButton, { label: 'Undo arrangement', command: 'arrange.undo' });
      ui.element.querySelector('.host-field').after(button);
    });
    await settle(page);
    const undo = page.locator('#host-0').getByRole('button', { name: 'Undo arrangement', exact: true });
    await expect(undo).toBeDisabled();
    await page.evaluate(() => { window.__interface.arrange({ panels: [{ key: 'controls', dock: 'right' }] }); });
    await expect(undo).toBeEnabled();
    expect(await page.evaluate(() => window.__interface.arrangement.dockOf('controls'))).toBe('right');
    await undo.click();
    await expect(undo).toBeDisabled();
    expect(await page.evaluate(() => window.__interface.arrangement.dockOf('controls'))).toBe('float');
    // Reset arrangement, from code.
    expect(await page.evaluate(() => window.__interface.commands.run('arrange.reset'))).toBe(true);
    await expect(undo).toBeEnabled();
    expect(await page.evaluate(() => window.__interface.arrangement.openKeys())).toEqual([]);
  });

  test('a button that runs a command is enabled as the command is, after the commands are refreshed', async ({ page }) => {
    await mountInterfaces(page);
    await page.evaluate(() => {
      const { lib } = window.__ui;
      const ui = window.__interface;
      window.__on = false;
      ui.commands.set({ id: 'selection.delete', label: 'Delete selection', enabled: () => window.__on, run: () => { window.__ran.push('delete'); } });
      const button = lib.createElement(document, lib.HeliosButton, { label: 'Delete selection', command: 'selection.delete' });
      ui.element.querySelector('helios-panel .host-field').after(button);
    });
    const button = page.getByRole('button', { name: 'Delete selection', exact: true });
    await expect(button).toBeDisabled();
    await page.evaluate(() => { window.__on = true; window.__interface.commands.refresh(); });
    await expect(button).toBeEnabled();
    await button.click();
    await settle(page);
    expect(await page.evaluate(() => window.__ran.splice(0))).toEqual(['delete']);
    await page.evaluate(() => { window.__on = false; window.__interface.commands.refresh(); });
    await expect(button).toBeDisabled();
    // Replaced by a command that is always enabled.
    await page.evaluate(() => window.__interface.commands.set({ id: 'selection.delete', label: 'Delete selection', run: () => { window.__ran.push('other'); } }));
    await expect(button).toBeEnabled();
  });
});
