// What a page written for 0.12 shows with the new HeliosUI:
// docs/ui/spec/14_compatibility.md, section 2 (compat-page-01's body,
// compat-page-03). Run with HeliosUI.deprecations = 'warn'.
import { expect, test } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

async function engine(page, { width = 1300, height = 800 } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
}

const shownPanels = (page) => page.evaluate(() => [...window.__shell.element.querySelectorAll('.helios-panel')]
  .filter((panel) => panel.checkVisibility()).map((panel) => panel.panelId).sort());

test.describe('a page written for 0.12', () => {
  test('compat-page-01: the quick start of the 0.12 guide (docs/UI.md, lines 14 to 29) runs without an error and shows its panels, with no rail', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'warn';
      // The guide's code, with `HeliosUI` of the new library.
      const ui = new lib.HeliosUI({ helios, theme: 'dark' });
      window.__shell = ui;
      ui.createDemoPanel();
      ui.createLayoutPanel();
      ui.createLegendsPanel();
      ui.createCameraPanel();
      ui.createSelectionPanel();
      ui.createMetricsPanel();
      await ui.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      return {
        preset: ui.preset.id,
        rail: ui.navigationRail === null && ui.element.querySelector('.helios-navigation-rail') === null,
        theme: ui.theme,
        left: ui.arrangement.keys('left'),
        right: ui.arrangement.keys('right'),
      };
    });
    expect(result).toEqual({
      preset: 'panels',
      rail: true,
      theme: 'dark',
      left: ['data', 'export', 'workspace', 'scene', 'analyze'],
      right: ['layout', 'legends', 'camera', 'inspect'],
    });
    expect(await shownPanels(page)).toEqual(['analyze', 'camera', 'data', 'export', 'inspect', 'layout', 'legends', 'scene', 'workspace']);
    // Six factories, six notices; nothing else is said.
    expect(watch.warnings.filter((text) => text.startsWith('[helios-web]'))).toHaveLength(6);
    expect(watch.warnings.filter((text) => text.includes('preset'))).toEqual([]);
    watch.assertClean();
  });

  test('compat-page-03: a factory called after an awaited timer opens its panel in the studio, with one notice that names preset: "panels"', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'warn';
      const ui = new lib.HeliosUI({ helios, layout: 'desktop', documents: false });
      window.__shell = ui;
      await new Promise((resolve) => setTimeout(resolve, 50));
      const camera = ui.createCameraPanel();
      ui.createLayoutPanel();
      await ui.ready;
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      return {
        preset: ui.preset.id,
        rail: ui.element.querySelector('.helios-navigation-rail')?.checkVisibility() ?? false,
        camera: [camera.id, ui.arrangement.dockOf('camera'), camera.element.isConnected, camera.element.checkVisibility()],
      };
    });
    expect(result).toEqual({ preset: 'studio', rail: true, camera: ['helios-ui-camera', 'right', true, true] });
    const named = watch.warnings.filter((text) => text.includes('preset: "panels"'));
    expect(named).toHaveLength(1);
    expect(named[0]).toContain('createCameraPanel was called on an interface that has the "studio" preset');
    watch.assertClean();
  });
});
