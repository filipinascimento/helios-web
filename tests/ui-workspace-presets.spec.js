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

    // The panel the studio arrangement opened is in the arrangement the instance keeps, so the next interface shows it too.
    expect(await made({ preset: 'panels' })).toEqual({ preset: 'panels', rail: false, docks: true, toolbar: true, panels: ['mapping'], shortcuts: 'host' });
    expect(await made({ preset: 'viewer' })).toMatchObject({ preset: 'viewer', rail: false, toolbar: true, panels: [], shortcuts: 'host' });
    // Without a frame the panel of the kept arrangement floats in a window (07, section 2: a panel that is restored
    // in a dock a workspace does not have). The viewer before it showed none and kept the arrangement.
    expect(await made({ preset: 'none' })).toEqual({ preset: 'none', rail: false, docks: false, toolbar: false, panels: ['mapping'], shortcuts: 'none' });
    expect(await made({ preset: 'none', panels: false })).toMatchObject({ preset: 'none', panels: [] });
    expect((await made({})).panels).toEqual(['mapping']);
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
});
