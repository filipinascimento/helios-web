// The `ui` option of the engine: it creates the workspace interface, with the studio preset unless one is named.
// docs/ui/spec/17_phases_and_tasks.md, tasks P6.7 and P11.1; docs/ui/spec/14_compatibility.md, section 2.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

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
  test('a ui object that names a preset creates the workspace interface, ready when the instance is', async ({ page }) => {
    const watch = watchPage(page);
    await create(page, { ui: { preset: 'studio' } });
    const studio = await read(page);
    expect(studio.workspace).toBe(true);
    expect(studio.preset).toBe('studio');
    // The rail of the preset with every registered panel, one canvas toolbar (the engine's own stands back), the docks.
    expect(studio.rail).toEqual(studio.expectedRail);
    expect(studio.rail).toEqual(expect.arrayContaining(['Mapping', 'Layout', 'Scene', 'Arrange']));
    expect(studio.toolbars).toBe(1);
    expect(studio.docks).toBeGreaterThan(0);
    // The interface shows the theme the instance read from the page, and the key of the theme stays at its default:
    // a session does not carry a theme nobody chose.
    expect(studio.theme).toBe(studio.dark ? 'dark' : 'light');
    expect(studio.shown).toBe(studio.theme);
    expect(studio.themeKey).toBe('default');

    // The interface is the instance's: a panel opens in a dock over the canvas, with the settings of the instance.
    await page.evaluate(async () => {
      const panel = window.__ui.helios.ui.open('scene', { pin: true });
      await panel.updateComplete;
    });
    await frames(page);
    const scene = page.locator('#canvas helios-dock helios-panel[panel-id="scene"]');
    await expect(scene.getByRole('heading', { name: 'Scene & effects' })).toBeVisible();
    await scene.getByRole('switch', { name: /^Dimension/ }).click();
    await expect.poll(() => page.evaluate(() => window.__ui.helios.mode())).toBe('3d');

    // The instance takes its interface with it.
    expect(await page.evaluate(() => {
      const { helios } = window.__ui;
      helios.destroy();
      return [helios.ui, document.querySelectorAll('helios-workspace, helios-panel, helios-navigation-rail').length];
    })).toEqual([null, 0]);
    watch.assertClean();
  });

  test('the options of the interface go with the preset: its theme and its panels; the theme of the instance is the theme of the interface', async ({ page }) => {
    const watch = watchPage(page);
    await create(page, { ui: { preset: 'studio', theme: 'dark', panels: ['scene', 'layout'] } });
    const dark = await read(page);
    expect([dark.workspace, dark.preset, dark.theme, dark.shown, dark.dark]).toEqual([true, 'studio', 'dark', 'dark', true]);
    // The panels the option names, and the actions that open and save a network.
    expect(dark.rail).toEqual(['Layout', 'Scene', 'Open network', 'Save network', 'Arrange']);
    expect(dark.themeKey).toBe('default');

    await create(page, { ui: { preset: 'studio', theme: 'light' } });
    const light = await read(page);
    expect([light.theme, light.shown, light.dark]).toEqual(['light', 'light', false]);

    // A theme given to the instance is the theme of an interface that names none.
    await create(page, { theme: 'dark', ui: { preset: 'viewer' } });
    const viewer = await read(page);
    expect([viewer.workspace, viewer.preset, viewer.theme, viewer.shown, viewer.dark]).toEqual([true, 'viewer', 'dark', 'dark', true]);
    expect(viewer.rail).toBeNull();
    expect(viewer.toolbars).toBe(1);

    // `preset: 'none'`: nothing over the graph, and the panels where the host mounts them.
    await create(page, { ui: { preset: 'none' } });
    const none = await read(page);
    expect([none.workspace, none.preset, none.rail, none.docks]).toEqual([true, 'none', null, 0]);
    expect(await page.evaluate(async () => {
      const side = document.createElement('aside');
      side.id = 'sidebar';
      side.style.inlineSize = '340px';
      document.body.append(side);
      const panel = window.__ui.helios.ui.mount('scene', side);
      await panel.updateComplete;
      return [panel.panelId, side.contains(panel), document.querySelectorAll('#canvas helios-panel').length];
    })).toEqual(['scene', true, 0]);
    watch.assertClean();
  });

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

  test('compat-page-02: new Helios(network, { ui: true }) shows the studio preset; ui: { panels: [...] } shows a rail with exactly those panels', async ({ page }) => {
    const watch = watchPage(page);
    await create(page, { ui: true });
    const all = await read(page);
    expect([all.workspace, all.preset]).toEqual([true, 'studio']);
    expect(all.rail).toEqual(all.expectedRail);
    expect(all.rail).toEqual(expect.arrayContaining(['Overview', 'Data', 'Mapping', 'Layout', 'Scene', 'Export']));

    // The names of 0.12 are accepted and mapped (14, section 6.2): `mappers` is Mapping & style, `layout` is Layout.
    await page.evaluate(() => { window.__ui.lib.HeliosUI.deprecations = 'silent'; });
    await create(page, { ui: { panels: ['mappers', 'layout'] } });
    const listed = await read(page);
    expect([listed.workspace, listed.preset]).toEqual([true, 'studio']);
    // After the panels come the actions of the rail, which are not panels: the two file actions and "Arrange".
    expect(listed.rail).toEqual(['Mapping', 'Layout', 'Open network', 'Save network', 'Arrange']);
    // The new ids are listed the same way.
    await create(page, { ui: { panels: ['scene', 'export'] } });
    expect((await read(page)).rail).toEqual(['Scene', 'Export', 'Open network', 'Save network', 'Arrange']);
    await page.evaluate(() => { window.__ui.lib.HeliosUI.deprecations = 'warn'; });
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

  test('ui: false builds no interface, the option left out builds the studio unless debug is false, and a preset nobody registered is an error that names the registered ones', async ({ page }) => {
    const watch = watchPage(page);
    await create(page, { ui: false });
    expect(await page.evaluate(() => [window.__ui.helios.ui, document.querySelectorAll('#canvas helios-workspace').length])).toEqual([null, 0]);
    // As in 0.12, an instance that says nothing about `ui` has the interface unless `debug` is `false`.
    await create(page, { ui: undefined });
    expect((await read(page)).preset).toBe('studio');
    await create(page, { ui: undefined, debug: false });
    expect(await page.evaluate(() => window.__ui.helios.ui)).toBeNull();

    const refused = await page.evaluate(async () => {
      try { await window.__ui.create({ ui: { preset: 'nothing' } }); return 'created'; } catch (error) { return `${error.constructor.name}: ${error.message}`; }
    });
    expect(refused).toBe('RangeError: Helios UI: no preset is registered as "nothing". Registered: studio, panels, viewer, none.');
    watch.assertClean();
  });

  test('0.12 shapes of the option on a workspace: panelOptions reach the factory of each listed panel, the panels preset shows the classic arrangement, and debug is a capability', async ({ page }) => {
    const watch = watchPage(page);
    // Options for a listed panel go to its 0.12 factory; a name that is not listed gets nothing, as in 0.12.
    await create(page, {
      ui: {
        preset: 'studio',
        panels: ['camera', 'layout'],
        panelOptions: { camera: { dock: 'left', collapsed: true }, layout: {}, mappers: { dock: 'left' } },
      },
    });
    expect(await page.evaluate(() => {
      const ui = window.__ui.helios.ui;
      const model = ui.arrangement;
      return {
        camera: [model.isOpen('camera'), model.dockOf('camera'), model.panel('camera')?.collapsed === true],
        // The empty options of `layout` call no factory: the arrangement of the preset decides where it is.
        legacyIds: [...document.querySelectorAll('#canvas helios-panel[data-panel-id^="helios-ui-"]')].map((panel) => panel.dataset.panelId),
        mapping: model.isOpen('mapping'),
      };
    })).toEqual({ camera: [true, 'left', true], legacyIds: ['helios-ui-camera'], mapping: false });
    const notices = watch.warnings.filter((text) => text.startsWith('[helios-web] '));
    expect(notices.find((text) => text.includes('ui.panelOptions')))
      .toBe('[helios-web] The option ui.panelOptions is deprecated and will be removed in 1.0. Use ui.open(id, { params }) and ui.panels.configure(id, options). See https://heliosweb.io/docs/ui/migrating');
    expect(notices.some((text) => text.includes('createCameraPanel'))).toBe(true);
    expect(notices.some((text) => text.includes('createLayoutPanel') || text.includes('createMappersPanel'))).toBe(false);

    // The `panels` preset of an interface the engine builds: the standard set of 0.12 in the two side docks.
    await create(page, { ui: { preset: 'panels' } });
    expect(await page.evaluate(() => {
      const model = window.__ui.helios.ui.arrangement;
      return { left: model.keys('left'), right: model.keys('right'), rails: document.querySelectorAll('#canvas helios-navigation-rail').length };
    })).toEqual({
      left: ['scene', 'data', 'analyze', 'mapping', 'filters'],
      right: ['layout', 'legends', 'camera', 'inspect'],
      rails: 0,
    });
    // An arrangement the host names is the one shown.
    await create(page, { ui: { preset: 'panels', arrangement: 'inspect-data' } });
    expect(await page.evaluate(() => window.__ui.helios.ui.arrangement.isOpen('camera'))).toBe(false);

    // The engine option `debug` is on unless it is `false`, and added the Debug panel to the panels of 0.12: it is
    // the capability that shows Diagnostics. What the host says about the capability comes first.
    await create(page, { ui: { preset: 'studio' } });
    expect(await page.evaluate(() => window.__ui.helios.ui.capabilities.allows(['debug']))).toBe(true);
    await create(page, { debug: false, ui: { preset: 'studio' } });
    expect(await page.evaluate(() => window.__ui.helios.ui.capabilities.allows(['debug']))).toBe(false);
    await create(page, { ui: { preset: 'studio', capabilities: { debug: false } } });
    expect(await page.evaluate(() => window.__ui.helios.ui.capabilities.allows(['debug']))).toBe(false);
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

  test('the palettes of the interface are the colormaps of the engine, also those registerColormap adds later', async ({ page }) => {
    const watch = watchPage(page);
    await create(page, { ui: { preset: 'panels' } });
    const result = await page.evaluate(() => {
      const { helios, registerColormap, lib } = window.__ui;
      const registry = helios.ui.registry;
      // The registry of this interface has the palettes itself, not only through the registry it inherits from.
      const own = (key) => registry.palettes.get(key) != null && (registry.palettes.own?.(key) ?? registry.palettes.has(key));
      const out = { builtin: ['interpolateViridis', 'category18', 'cmasher_fusion'].map(own), before: registry.palettes.get('lab:heat') ?? null };

      const remove = registerColormap('lab:heat', (t) => `rgb(${Math.round(t * 255)}, 0, 0)`);
      const entry = registry.palettes.get('lab:heat');
      out.added = [entry?.key, entry?.family, entry?.kind, entry?.colors(3).length, lib.paletteCatalog(registry).some((palette) => palette.key === 'lab:heat')];
      // The engine draws with it by the same name.
      helios.density({ enabled: true, colormap: 'lab:heat' });
      out.density = helios.density().activeColormap ?? helios.density().colormap;
      helios.density(false);

      remove();
      out.removed = [registry.palettes.get('lab:heat') ?? null, registry.palettes.get('interpolateViridis') != null];

      // An interface that is gone no longer follows.
      const second = registerColormap('lab:cold', ['#001133', '#99ccff']);
      out.second = registry.palettes.get('lab:cold')?.kind;
      helios.destroy();
      second();
      const third = registerColormap('lab:late', ['#000000', '#ffffff']);
      out.late = registry.palettes.get('lab:late') ?? null;
      third();
      return out;
    });
    expect(result.builtin).toEqual([true, true, true]);
    expect(result.before).toBeNull();
    expect(result.added).toEqual(['lab:heat', 'custom', 'sequential', 3, true]);
    expect(result.density).toBe('lab:heat');
    expect(result.removed).toEqual([null, true]);
    expect(result.second).toBe('categorical');
    expect(result.late).toBeNull();
    watch.assertClean();
  });
});
