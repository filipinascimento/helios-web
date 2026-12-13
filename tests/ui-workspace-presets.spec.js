// The presets of the interface, its readiness and the option `panels`:
// docs/ui/spec/13_shell_and_documents.md, sections 1 to 3. Sections that open
// as panels in the docks: docs/ui/spec/05_panels.md, section 7.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance; the test makes the interface, as `window.__shell`.
async function engine(page, { mode = '2d', width = 1100, height = 700 } = {}) {
  await page.goto(`/tests/fixtures/ui-engine.html?renderer=webgl&mode=${mode}`);
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
}

// What the interface shows: its parts, by what is in the page.
const parts = (page) => page.evaluate(() => {
  const ui = window.__shell;
  const root = ui.element;
  const shown = (selector) => [...root.querySelectorAll(selector)].some((element) => element.checkVisibility());
  return {
    preset: root.preset,
    rail: shown('.helios-navigation-rail'),
    docks: root.querySelectorAll('.helios-dock').length > 0,
    toolbar: shown('.helios-canvas-toolbar'),
    panels: [...root.querySelectorAll('.helios-panel')].filter((panel) => panel.checkVisibility()).map((panel) => panel.panelId),
    shortcuts: root.shortcutTarget,
  };
});

test.describe('presets of the interface', () => {
  test('shell-preset-01: each built-in preset shows its parts, and the default is the studio', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const made = async (options) => {
      await page.evaluate(async (options) => {
        const { lib, helios } = window.__ui;
        window.__shell?.destroy();
        window.__shell = new lib.HeliosUI({ helios, layout: 'desktop', ...options });
        await window.__shell.ready;
      }, options);
      await frames(page);
      return parts(page);
    };
    expect(await made({})).toMatchObject({ preset: 'studio', rail: true, docks: true, toolbar: true, shortcuts: 'document' });
    // The built-in presets are registered with the other built-ins, and a host may replace one.
    expect(await page.evaluate(() => {
      const { lib } = window.__ui;
      return [lib.DEFAULT_PRESET, lib.BUILTIN_PRESETS.map((preset) => preset.id), lib.BUILTIN_PRESETS.map((preset) => lib.defaultRegistry.presets.get(preset.id)?.id)];
    })).toEqual(['studio', ['studio', 'panels', 'viewer', 'none'], ['studio', 'panels', 'viewer', 'none']]);
    expect(await page.evaluate(() => window.__shell.preset)).toEqual({
      id: 'studio', frame: true, rail: true, docks: true, toolbar: true, status: true, documents: true, arrangement: 'explore', panels: true, shortcuts: 'document',
    });
    // The rail lists the built-in panel.
    await expect(page.locator('.helios-navigation-rail').getByRole('button', { name: 'Scene' })).toBeVisible();

    // The overview the studio arrangement opened is in the arrangement the instance keeps, so the next interface shows it too.
    expect(await made({ preset: 'panels' })).toEqual({ preset: 'panels', rail: false, docks: true, toolbar: true, panels: ['workspace'], shortcuts: 'host' });
    expect(await made({ preset: 'viewer' })).toMatchObject({ preset: 'viewer', rail: false, toolbar: true, panels: [], shortcuts: 'host' });
    // Without a frame the overview of the kept arrangement floats in a window (07, section 2: a panel that is restored
    // in a dock a workspace does not have). The viewer before it showed none and kept the arrangement.
    expect(await made({ preset: 'none' })).toEqual({ preset: 'none', rail: false, docks: false, toolbar: false, panels: ['workspace'], shortcuts: 'none' });
    expect(await made({ preset: 'none', panels: false })).toMatchObject({ preset: 'none', panels: [] });
    expect((await made({})).panels).toEqual(['workspace']);
    watch.assertClean();
  });

  test('shell-preset-02: an option wins over the preset, a preset may be an object or a registered one, and an unknown one is an error', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const made = async (options, registered = null) => {
      await page.evaluate(async ([options, registered]) => {
        const { lib, helios } = window.__ui;
        window.__shell?.destroy();
        const registry = new lib.UIRegistry({ parent: lib.defaultRegistry });
        if (registered) registry.presets.register(registered);
        window.__shell = new lib.HeliosUI({ helios, layout: 'desktop', registry, ...options });
        await window.__shell.ready;
      }, [options, registered]);
      await frames(page);
      return parts(page);
    };
    // The studio without its rail and toolbar, with shortcuts of the workspace only.
    expect(await made({ preset: 'studio', rail: false, toolbar: false, shortcuts: 'workspace' })).toMatchObject({ preset: 'studio', rail: false, toolbar: false, shortcuts: 'host' });
    // The panels preset with a rail.
    expect(await made({ preset: 'panels', rail: {} })).toMatchObject({ preset: 'panels', rail: true });
    // The viewer with panels after all.
    expect(await made({ preset: 'viewer', panels: ['scene'] })).toMatchObject({ preset: 'viewer' });
    expect(await page.evaluate(() => { window.__shell.open('scene'); return window.__shell.isOpen('scene'); })).toBe(true);
    // A preset of the host's, by object and by id.
    expect(await made({ preset: { id: 'lab', rail: true, toolbar: false, shortcuts: false } })).toMatchObject({ preset: 'lab', rail: true, toolbar: false, shortcuts: 'none' });
    expect(await made({ preset: 'kiosk' }, { id: 'kiosk', docks: true, toolbar: false, panels: ['scene'] })).toMatchObject({ preset: 'kiosk', rail: false, toolbar: false });
    expect(await page.evaluate(() => window.__shell.preset.panels)).toEqual(['scene']);
    // An unknown preset.
    expect(await page.evaluate(() => {
      const { lib, helios } = window.__ui;
      window.__shell.destroy();
      window.__shell = null;
      const out = [];
      for (const preset of ['nowhere', 7]) {
        try { new lib.HeliosUI({ helios, preset }); } catch (error) { out.push([error.constructor.name, error.message.includes('nowhere') || error.message.includes('preset')]); }
      }
      return [out, helios.layers.layers.has('ui')];
    })).toEqual([[['RangeError', true], ['TypeError', true]], false]);
    watch.assertClean();
  });

  test('shell-workspace-03: the interface says when it is ready: a promise, an event on the object and on the element, and data-ready', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    expect(await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      const seen = [];
      const ui = new lib.HeliosUI({ helios, preset: 'panels' });
      window.__shell = ui;
      ui.addEventListener('helios-ui-ready', () => seen.push('object'));
      ui.element.addEventListener('helios-ui-ready', () => seen.push('element'));
      const before = [ui.element.hasAttribute('data-ready'), ui.element.ready];
      const value = await ui.ready;
      const after = [ui.element.hasAttribute('data-ready'), ui.element.ready, value];
      // Ready is said once, and the promise stays settled.
      ui.setTheme('light');
      await ui.element.updateComplete;
      await ui.ready;
      return { before, after, seen: seen.sort(), docks: ui.element.querySelectorAll('.helios-dock').length > 0 };
    })).toEqual({ before: [false, false], after: [true, true, undefined], seen: ['element', 'object'], docks: true });
    watch.assertClean();
  });

  test('the option panels says which panels may open and which the rail lists; a section follows its panel, and a panel of the host may always open', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      const registry = new lib.UIRegistry({ parent: lib.defaultRegistry });
      registry.panels.register({ id: 'notes', name: 'Notes', render: ({ body }) => { body.textContent = 'Notes body'; } });
      registry.panels.register({ id: 'extras', name: 'Extras', render: ({ body }) => { body.textContent = 'Extras body'; } });
      window.__shell = new lib.HeliosUI({ helios, preset: 'studio', arrangement: null, layout: 'desktop', registry, panels: ['scene', 'notes'] });
      await window.__shell.ready;
    });
    await frames(page);
    const rail = page.locator('.helios-navigation-rail');
    await expect(rail.getByRole('button', { name: 'Notes' })).toBeVisible();
    await expect(rail.getByRole('button', { name: 'Scene' })).toBeVisible();
    await expect(rail.getByRole('button', { name: 'Extras' })).toHaveCount(0);
    expect(await page.evaluate(() => {
      const ui = window.__shell;
      const allowed = ['scene', 'notes', 'extras', 'shading'].map((id) => ui.element.allows(id));
      const opened = ui.open('extras');
      // Pinned, so that the next panel does not take the place of the one before.
      ui.open('notes', { pin: true });
      ui.open('shading', { pin: true });
      ui.toggle('extras');
      const own = ui.createPanel({ id: 'mine', title: 'Mine', content: 'Mine body' });
      return { allowed, opened: opened === undefined || opened === null, open: ['notes', 'shading', 'extras', own.id ?? 'mine'].map((id) => ui.isOpen(id)) };
    })).toEqual({ allowed: [true, true, false, true], opened: true, open: [true, true, false, true] });
    // One warning names the panel that was not opened.
    expect(watch.warnings.filter((text) => text.includes('"extras"')).length).toBe(1);
    watch.warnings.length = 0;
    // No panels at all.
    expect(await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      window.__shell.destroy();
      window.__shell = new lib.HeliosUI({ helios, preset: 'panels', panels: false });
      await window.__shell.ready;
      window.__shell.open('scene');
      return [window.__shell.isOpen('scene'), window.__shell.element.allows('scene')];
    })).toEqual([false, false]);
    expect(watch.warnings.filter((text) => text.includes('"scene"')).length).toBe(1);
    watch.warnings.length = 0;
    watch.assertClean();
  });

  test('panels-section-03 to -06 in the docks: a detached section opens opposite its owner, pinned; its group exists once; closing either panel leaves the other working', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      window.__shell = new lib.HeliosUI({ helios, preset: 'panels', layout: 'desktop', shortcuts: false });
      await window.__shell.ready;
      window.__shell.open('scene', { place: 'left' });
    });
    await frames(page);
    const count = () => page.evaluate(() => [...document.querySelectorAll('.helios-setting-group')].filter((group) => group.section === 'shading').length);
    const scene = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Scene & effects' }) });
    expect(await count()).toBe(1);
    await page.evaluate(() => { window.__group = window.__shell.panel('scene').sectionElement('shading'); });
    await scene.getByRole('button', { name: 'Open Shading as a separate panel' }).click();
    const own = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Shading', exact: true }) });
    await expect(own.getByRole('switch', { name: 'Enable shading' })).toBeVisible();
    // One group: the very element the owner drew, in the panel of the section; a row in its place.
    expect(await count()).toBe(1);
    expect(await page.evaluate(() => {
      const ui = window.__shell;
      const state = ui.arrangement.state;
      return {
        same: ui.panel('shading').sectionElement('shading') === window.__group,
        lent: ui.panel('scene').lentSections,
        dock: [ui.arrangement.dockOf('scene'), ui.arrangement.dockOf('shading')],
        pinned: state.panels.shading.pinned,
      };
    })).toEqual({ same: true, lent: ['shading'], dock: ['left', 'right'], pinned: true });
    const row = scene.locator('.helios-panel__detached');
    await expect(row).toContainText('Shading');
    await own.getByRole('switch', { name: 'Enable shading' }).click();
    expect(await page.evaluate(() => window.__ui.helios.shadedEnabled())).toBe(true);
    // The owner's other tab and back: still one group, in the panel of the section.
    await scene.getByRole('tab', { name: 'Camera' }).click();
    await scene.getByRole('tab', { name: 'Scene', exact: true }).click();
    await expect(row).toHaveCount(1);
    expect(await count()).toBe(1);
    await expect(own.getByText('Diffuse intensity')).toBeVisible();
    // The owner closes: the section's panel draws its own group, bound to the engine.
    await page.evaluate(() => { window.__shell.close('scene'); });
    await expect(own.getByRole('switch', { name: 'Enable shading' })).toHaveAttribute('aria-checked', 'true');
    expect(await count()).toBe(1);
    await own.getByRole('switch', { name: 'Enable shading' }).click();
    expect(await page.evaluate(() => window.__ui.helios.shadedEnabled())).toBe(false);
    // The owner opens again: the group it draws moves to the section's panel.
    await page.evaluate(() => { window.__shell.open('scene', { place: 'left' }); });
    await expect(row).toHaveCount(1);
    expect(await count()).toBe(1);
    await own.getByRole('switch', { name: 'Enable shading' }).click();
    expect(await page.evaluate(() => window.__ui.helios.shadedEnabled())).toBe(true);
    // The section's panel closes: the same element is back in the owner.
    await page.evaluate(() => {
      window.__shown = window.__shell.panel('shading').sectionElement('shading');
      window.__shell.close('shading');
    });
    await expect(row).toHaveCount(0);
    expect(await page.evaluate(() => {
      const owner = window.__shell.panel('scene');
      const back = owner.sectionElement('shading');
      return [back === window.__shown, back.headingHidden, owner.lentSections];
    })).toEqual([true, false, []]);
    await expect(scene.getByRole('switch', { name: 'Enable shading' })).toHaveAttribute('aria-checked', 'true');
    expect(await count()).toBe(1);
    watch.assertClean();
  });

  test('the theme of the interface follows a choice in the key ui.theme, and a theme chosen through the interface is written to it; the host\'s theme stays while nothing is chosen', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const read = () => page.evaluate(() => {
      const ui = window.__shell;
      const states = window.__ui.helios.states;
      return { theme: ui.theme, key: states.get('ui.theme'), chosen: states.status('ui.theme').state !== 'default', attribute: ui.element.getAttribute('data-helios-theme') };
    });
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      window.__default = helios.states.get('ui.theme');
      // The host's theme is the other one than the key's default.
      window.__given = window.__default === 'dark' ? 'light' : 'dark';
      window.__shell = new lib.HeliosUI({ helios, preset: 'panels', theme: window.__given });
      await window.__shell.ready;
    });
    const [fallback, given] = await page.evaluate(() => [window.__default, window.__given]);
    // Nothing chosen: the theme the host gave, and the key untouched.
    expect(await read()).toEqual({ theme: given, key: fallback, chosen: false, attribute: given });
    // A choice in the key.
    await page.evaluate(() => { window.__ui.helios.states.set('ui.theme', 'high-contrast', { source: 'ui' }); });
    await frames(page);
    expect(await read()).toEqual({ theme: 'high-contrast', key: 'high-contrast', chosen: true, attribute: 'high-contrast' });
    // A theme chosen through the interface is written to the key.
    await page.evaluate(() => { window.__shell.setTheme('light'); });
    await frames(page);
    expect(await read()).toEqual({ theme: 'light', key: 'light', chosen: true, attribute: 'light' });
    expect(await page.evaluate(() => window.__shell.toggleTheme())).toBe('dark');
    await frames(page);
    expect(await read()).toMatchObject({ theme: 'dark', key: 'dark' });
    // A new interface over the same instance starts with the choice, whatever theme it is given.
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      window.__shell.destroy();
      window.__shell = new lib.HeliosUI({ helios, preset: 'panels', theme: 'light' });
      await window.__shell.ready;
    });
    expect(await read()).toMatchObject({ theme: 'dark', key: 'dark', attribute: 'dark' });
    watch.assertClean();
  });

  test('without a preset the interface is the studio, and panels alone when a panel is created in the task that constructs it; a preset that is named is kept', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const notices = () => watch.warnings.filter((text) => text.includes('createPanel was called on an interface'));
    // What a page written for 0.12 does: the interface, then its panels, in one task.
    const built = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      window.__shell = new lib.HeliosUI({ helios, layout: 'desktop' });
      const ui = window.__shell;
      const before = [ui.preset.id, ui.element.preset, ui.element.querySelector('.helios-navigation-rail') === null];
      const panel = ui.createPanel({ id: 'lab-overview', title: 'Overview', content: 'Thirty-six nodes', dock: 'top-right' });
      const after = [ui.preset.id, ui.element.preset, panel.element.localName];
      await ui.ready;
      return { before, after, rail: ui.element.querySelector('.helios-navigation-rail') === null, arrangement: ui.element.defaultArrangement };
    });
    expect(built).toEqual({ before: ['studio', 'panels', true], after: ['panels', 'panels', 'helios-panel'], rail: true, arrangement: null });
    await frames(page);
    expect(await parts(page)).toEqual({ preset: 'panels', rail: false, docks: true, toolbar: true, panels: ['lab-overview'], shortcuts: 'host' });
    expect(await page.evaluate(() => window.__shell.preset)).toMatchObject({ id: 'panels', rail: false, arrangement: null, shortcuts: 'workspace' });
    // A panel that is created later changes nothing, and says nothing.
    await page.evaluate(() => { window.__shell.createPanel({ id: 'lab-notes', title: 'Notes', content: 'None', dock: 'top-left' }); });
    await frames(page);
    expect((await parts(page)).rail).toBe(false);
    expect(notices()).toHaveLength(0);

    // Nothing created in that task: the studio, with its rail, its shortcuts and its arrangement, when the task ends.
    const studio = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      window.__shell.destroy();
      window.__shell = new lib.HeliosUI({ helios, layout: 'desktop' });
      const ui = window.__shell;
      const before = [ui.preset.id, ui.element.querySelector('.helios-navigation-rail') === null, ui.element.shortcutTarget];
      // The end of the task, before anything is drawn: the parts are there, made in the first update of the workspace.
      await Promise.resolve();
      const settled = [ui.preset.id, ui.element.preset, ui.element.shortcutTarget, ui.element.defaultArrangement, ui.element.querySelector('.helios-navigation-rail') !== null];
      await ui.ready;
      return { before, settled, rail: ui.element.querySelector('.helios-navigation-rail') !== null };
    });
    expect(studio).toEqual({ before: ['studio', true, 'host'], settled: ['studio', 'studio', 'document', 'explore', true], rail: true });
    await frames(page);
    expect(await parts(page)).toMatchObject({ preset: 'studio', rail: true, docks: true, toolbar: true, shortcuts: 'document' });
    // One canvas toolbar, made once.
    expect(await page.evaluate(() => window.__shell.element.querySelectorAll('.helios-canvas-toolbar').length)).toBe(1);
    // A panel created later opens in that workspace, and one notice names the preset of a 0.12 page.
    await page.evaluate(() => {
      window.__shell.createPanel({ id: 'lab-overview', title: 'Overview', content: 'Thirty-six nodes', dock: 'top-right' });
      window.__shell.createPanel({ id: 'lab-notes', title: 'Notes', content: 'None', dock: 'top-right' });
    });
    await frames(page);
    expect(await parts(page)).toMatchObject({ preset: 'studio', rail: true, panels: ['lab-overview', 'lab-notes'] });
    expect(notices()).toHaveLength(1);
    expect(notices()[0]).toContain('preset: "panels"');

    // A preset that is named is kept, whatever is created when; and nothing is said.
    for (const preset of ['studio', 'panels']) {
      await page.evaluate(async (preset) => {
        const { lib, helios } = window.__ui;
        window.__shell.destroy();
        window.__shell = new lib.HeliosUI({ helios, layout: 'desktop', preset });
        window.__shell.createPanel({ id: 'lab-overview', title: 'Overview', content: 'Thirty-six nodes', dock: 'top-right' });
        await window.__shell.ready;
      }, preset);
      await frames(page);
      expect(await parts(page)).toMatchObject({ preset, rail: preset === 'studio', panels: ['lab-overview'] });
    }
    expect(notices()).toHaveLength(1);

    // An interface that is destroyed in the task that made it makes no parts afterwards.
    expect(await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      window.__shell.destroy();
      const ui = new lib.HeliosUI({ helios, layout: 'desktop' });
      const element = ui.element;
      ui.destroy();
      await Promise.resolve();
      await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      window.__shell = new lib.HeliosUI({ helios, layout: 'desktop', preset: 'panels' });
      // Not returned in the task that made the interface: its start runs in microtasks, and a promise that settles
      // among them can be collected before the browser reports it ("Promise was collected", in Chromium).
      await window.__shell.ready;
      return [element.isConnected, element.querySelector('.helios-navigation-rail') === null, element.rail ?? null];
    })).toEqual([false, true, null]);
    watch.assertClean();
  });

  test('the arrangement of an interface that named no preset: the one of the studio, or the one the host gives, applied when the task ends', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    // The host's arrangement, over the one of the studio.
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      window.__shell = new lib.HeliosUI({ helios, layout: 'desktop', arrangement: { panels: [{ key: 'scene', dock: 'right' }] } });
      await window.__shell.ready;
    });
    await frames(page);
    expect(await parts(page)).toMatchObject({ preset: 'studio', rail: true, panels: ['scene'] });
    watch.assertClean();
  });

  test('a default arrangement that the workspace is given in the task it enters the page in is applied; one that is given later waits for a reset', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const open = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      window.__shell = new lib.HeliosUI({ helios, layout: 'desktop', preset: 'panels' });
      const workspace = window.__shell.element;
      // In the same task.
      workspace.defaultArrangement = { panels: [{ key: 'scene', dock: 'left' }] };
      await window.__shell.ready;
      const first = workspace.arrangement.openKeys();
      window.__shell.close('scene');
      // Later: nothing opens by itself.
      workspace.defaultArrangement = { panels: [{ key: 'scene', dock: 'right' }] };
      await workspace.updateComplete;
      const later = workspace.arrangement.openKeys();
      workspace.resetArrangement();
      return { first, later, reset: [workspace.arrangement.openKeys(), workspace.arrangement.dockOf('scene')] };
    });
    expect(open).toEqual({ first: ['scene'], later: [], reset: [['scene'], 'right'] });
    watch.assertClean();
  });
});
