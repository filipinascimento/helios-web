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
});
