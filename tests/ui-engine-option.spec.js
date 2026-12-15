// The `ui` option of the engine: it creates the workspace interface, with the studio preset unless one is named.
// docs/ui/spec/17_phases_and_tasks.md, tasks P6.7 and P11.1; docs/ui/spec/14_compatibility.md, section 2.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

// Makes the instance of the page with the options of the engine. Resolves when `helios.ready` did.
async function create(page, options, size = { width: 1100, height: 700 }) {
  if (!(await page.evaluate(() => window.__ui?.ready === true).catch(() => false))) {
    await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
    await page.waitForFunction(() => window.__ui?.ready === true);
  }
  await page.evaluate(([options, size]) => window.__ui.create(options, size), [options, size]);
}

// The labels the rail shows for the panels an interface has: by group (Project, Data, View, Output), in the order they
// were registered within a group, then the "Arrange" button.
const expectedRail = (ui) => {
  const groups = ['Project', 'Data', 'View', 'Output'];
  return ui.panels.list()
    .map((spec, index) => ({ spec, index }))
    .sort((a, b) => (groups.indexOf(a.spec.group) - groups.indexOf(b.spec.group)) || (a.index - b.index))
    .map(({ spec }) => spec.shortName || spec.name)
    // The actions come after the panels: opening and saving a network, where the host allows files.
    .concat(ui.capabilities.allows(['files']) ? ['network.open', 'network.save'].filter((id) => ui.commands.has(id)).map((id) => ui.commands.get(id).label) : [])
    .concat('Arrange');
};

// What the instance has as its interface.
const read = (page) => page.evaluate((expectedRailSource) => {
  const { lib, helios } = window.__ui;
  // eslint-disable-next-line no-new-func
  const expectedRail = new Function(`return (${expectedRailSource})`)();
  const canvas = document.querySelector('#canvas');
  const rail = canvas.querySelector('helios-navigation-rail');
  const workspace = canvas.querySelector('helios-workspace');
  return {
    workspace: helios.ui instanceof lib.HeliosUI,
    expectedRail: helios.ui instanceof lib.HeliosUI ? expectedRail(helios.ui) : null,
    preset: helios.ui?.preset?.id ?? null,
    theme: helios.ui?.theme ?? null,
    shown: workspace?.getAttribute('theme') ?? null,
    themeKey: helios.states.status('ui.theme')?.state ?? null,
    rail: rail ? [...rail.querySelectorAll('button')].map((button) => button.textContent.trim()).filter(Boolean) : null,
    toolbars: canvas.querySelectorAll('helios-canvas-toolbar').length,
    docks: canvas.querySelectorAll('helios-dock').length,
    dark: helios.states.get('behaviors.appearance.clearColor')?.[0] < 0.5,
  };
}, expectedRail.toString());

test.describe('the ui option of the engine', () => {

  test('shell-ui-01: new HeliosUI({ helios }) gives the studio preset over the canvas, and Helios({ ui: true }) does the same', async ({ page }) => {
    const watch = watchPage(page);
    // The engine builds it.
    await create(page, { ui: true });
    const built = await read(page);
    expect([built.workspace, built.preset, built.toolbars]).toEqual([true, 'studio', 1]);
    expect(built.rail).toEqual(built.expectedRail);
    // The workspace is over the canvas: the same box.
    const over = () => page.evaluate(() => {
      const canvas = document.querySelector('#canvas').getBoundingClientRect();
      const workspace = document.querySelector('#canvas helios-workspace').getBoundingClientRect();
      return [workspace.left - canvas.left, workspace.top - canvas.top, workspace.width - canvas.width, workspace.height - canvas.height].map(Math.round);
    });
    expect(await over()).toEqual([0, 0, 0, 0]);

    // A host builds it over an instance that has none.
    await create(page, { ui: false });
    expect(await page.evaluate(() => window.__ui.helios.ui)).toBeNull();
    const made = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      const ui = new lib.HeliosUI({ helios });
      window.__made = ui;
      await ui.ready;
      const rail = ui.element.querySelector('helios-navigation-rail');
      return { preset: ui.preset.id, rail: Boolean(rail), panels: ui.panels.list().length, inCanvas: document.querySelector('#canvas').contains(ui.element) };
    });
    expect(made.preset).toBe('studio');
    expect([made.rail, made.inCanvas]).toEqual([true, true]);
    expect(made.panels).toBeGreaterThan(5);
    expect(await over()).toEqual([0, 0, 0, 0]);
    await page.evaluate(() => { window.__made.destroy(); window.__made = null; });
    watch.assertClean();
  });

  test('shell-preset-03: a 0.12 page with ui: true and no further code shows the studio preset; one that called createLayoutPanel() shows that panel', async ({ page }) => {
    const watch = watchPage(page);
    // A 0.12 page that only passes `ui: true`.
    await create(page, { ui: true });
    expect((await read(page)).preset).toBe('studio');

    // A 0.12 page that builds its interface itself: construct, then create panels in the same task. It gets
    // exactly its panels, with no rail (the `panels` preset).
    await create(page, { ui: false });
    const own = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'silent';
      const ui = new lib.HeliosUI({ helios });
      window.__made = ui;
      ui.createLayoutPanel();
      await ui.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      return {
        preset: ui.preset.id,
        rail: ui.element.querySelector('helios-navigation-rail') !== null,
        shown: [...ui.element.querySelectorAll('helios-panel')].filter((panel) => panel.getBoundingClientRect().width > 0).map((panel) => panel.getAttribute('panel-id')),
      };
    });
    expect(own).toEqual({ preset: 'panels', rail: false, shown: ['layout'] });
    await page.evaluate(() => { window.__made.destroy(); window.__made = null; });

    // The same call on the interface the engine built for `ui: true` opens the panel in the studio.
    await create(page, { ui: true });
    const inStudio = await page.evaluate(async () => {
      const { helios } = window.__ui;
      helios.ui.createLayoutPanel();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      return { preset: helios.ui.preset.id, open: helios.ui.arrangement.isOpen('layout') };
    });
    expect(inStudio).toEqual({ preset: 'studio', open: true });
    await page.evaluate(() => { window.__ui.lib.HeliosUI.deprecations = 'warn'; });
    watch.assertClean();
  });

  test('an instance is destroyed at once with every panel open: no view attaches a behavior again while the behaviors are detached', async ({ page }) => {
    const watch = watchPage(page);
    // The Layout view reads `helios.behavior.layout` when a state changes; the teardown of the behaviors announces
    // changes. The engine used to detach its behaviors with the interface still listening, and never finished.
    await create(page, { ui: { preset: 'panels' } });
    const result = await page.evaluate(async () => {
      const { helios } = window.__ui;
      const ui = helios.ui;
      const open = ui.arrangement.openKeys().length;
      const started = performance.now();
      helios.destroy();
      const took = performance.now() - started;
      return {
        open,
        quick: took < 2000,
        ui: helios.ui,
        workspaces: document.querySelectorAll('#canvas helios-workspace').length,
        // A destroyed instance creates no behavior for whoever still asks.
        behavior: helios.getBehavior('layout'),
      };
    });
    expect(result).toEqual({ open: 9, quick: true, ui: null, workspaces: 0, behavior: null });
    // The page is alive, and the next instance starts.
    await create(page, { ui: { preset: 'studio' } });
    expect(await page.evaluate(() => window.__ui.helios.ui.preset.id)).toBe('studio');
    watch.assertClean();
  });
});
