// The `ui` option of the engine: a `ui` object that names a preset creates the workspace interface.
// docs/ui/spec/17_phases_and_tasks.md, task P6.7; docs/ui/spec/14_compatibility.md, section 2.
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

// What the instance has as its interface.
const read = (page) => page.evaluate(() => {
  const { lib, helios } = window.__ui;
  const canvas = document.querySelector('#canvas');
  const rail = canvas.querySelector('helios-navigation-rail');
  const workspace = canvas.querySelector('helios-workspace');
  return {
    workspace: helios.ui instanceof lib.HeliosUI,
    preset: helios.ui?.preset?.id ?? null,
    theme: helios.ui?.theme ?? null,
    shown: workspace?.getAttribute('theme') ?? null,
    themeKey: helios.states.status('ui.theme')?.state ?? null,
    rail: rail ? [...rail.querySelectorAll('button')].map((button) => button.textContent.trim()).filter(Boolean) : null,
    toolbars: canvas.querySelectorAll('helios-canvas-toolbar').length,
    docks: canvas.querySelectorAll('helios-dock').length,
    dark: helios.states.get('behaviors.appearance.clearColor')?.[0] < 0.5,
  };
});

test.describe('the ui option of the engine', () => {
  test('a ui object that names a preset creates the workspace interface, ready when the instance is', async ({ page }) => {
    const watch = watchPage(page);
    await create(page, { ui: { preset: 'studio' } });
    const studio = await read(page);
    expect(studio.workspace).toBe(true);
    expect(studio.preset).toBe('studio');
    // The rail of the preset with every registered panel, one canvas toolbar (the engine's own stands back), the docks.
    expect(studio.rail).toEqual(['Mapping', 'Layout', 'Scene', 'Arrange']);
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
    expect(dark.rail).toEqual(['Layout', 'Scene', 'Arrange']);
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

  test('without a preset the 0.12 interface is created, and a preset nobody registered is an error that names the registered ones', async ({ page }) => {
    const watch = watchPage(page);
    for (const ui of [true, { panels: ['camera'] }]) {
      await create(page, { ui });
      expect(await page.evaluate(() => {
        const { lib, helios } = window.__ui;
        return [Boolean(helios.ui), helios.ui instanceof lib.HeliosUI, typeof helios.ui.createPanel, document.querySelectorAll('#canvas helios-workspace').length];
      })).toEqual([true, false, 'function', 0]);
    }
    // `ui: false`, and no `ui` at all: no interface.
    await create(page, { ui: false });
    expect(await page.evaluate(() => window.__ui.helios.ui)).toBeNull();

    const refused = await page.evaluate(async () => {
      try { await window.__ui.create({ ui: { preset: 'nothing' } }); return 'created'; } catch (error) { return `${error.constructor.name}: ${error.message}`; }
    });
    expect(refused).toBe('RangeError: Helios UI: no preset is registered as "nothing". Registered: studio, panels, viewer, none.');
    watch.assertClean();
  });
});
