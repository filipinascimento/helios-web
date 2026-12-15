// The deprecated 0.12 surface of HeliosUI in a page: the panel factories, the
// panel object, the panel manager and the accessor bindings.
// docs/ui/spec/14_compatibility.md, sections 5 to 8 (compat-api-01 to -05,
// compat-layer-02 for these names). Run with HeliosUI.deprecations = 'warn'.
import { expect, test } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

// A Helios instance on the engine fixture; the test makes the interface, as `window.__shell`.
async function engine(page, { width = 1300, height = 800 } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
}

test.describe('the 0.12 panel factories and the panel object', () => {
});

test.describe('the panel manager and the state of the interface', () => {
  test('serializeState writes the new shape and the 0.12 part under the 0.12 ids; restoreState reads both shapes', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'silent';
      const ui = new lib.HeliosUI({ helios, layout: 'desktop' });
      window.__shell = ui;
      ui.createLayoutPanel();
      ui.createCameraPanel({ dock: 'free', position: { x: 300, y: 80 } });
      await ui.ready;
      const saved = JSON.parse(JSON.stringify(ui.serializeState()));
      const out = {
        keys: Object.keys(saved).sort(),
        theme: saved.theme === ui.theme,
        version: saved.arrangement.version,
        legacy: Object.keys(saved.panels),
        dockOrder: saved.dockOrder,
        camera: saved.panels['helios-ui-camera'],
      };
      // The 0.12 shape: the camera in the left dock, the layout floating.
      ui.restoreState({ panels: { 'helios-ui-camera': { dock: 'top-left', collapsed: true }, 'helios-ui-layout': { dock: 'free', position: { x: 40, y: 50 } } }, dockOrder: { left: ['helios-ui-camera'] } });
      out.after012 = [ui.arrangement.dockOf('camera'), ui.arrangement.panel('camera').collapsed, ui.arrangement.dockOf('layout'), ui.arrangement.panel('layout').x];
      ui.restoreState(saved);
      out.afterNew = [ui.arrangement.dockOf('camera'), ui.arrangement.dockOf('layout')];
      return out;
    });
    expect(result).toEqual({
      keys: ['arrangement', 'dockOrder', 'interface', 'panels', 'theme'],
      theme: true,
      version: 2,
      legacy: ['helios-ui-layout', 'helios-ui-camera'],
      dockOrder: { left: [], right: ['helios-ui-layout'] },
      camera: { id: 'helios-ui-camera', dock: 'free', position: { x: 300, y: 80 }, lastFreePosition: { x: 300, y: 80 }, width: 322, collapsed: false },
      after012: ['left', true, 'float', 40],
      afterNew: ['float', 'right'],
    });
    watch.assertClean();
  });
});

test.describe('accessor bindings', () => {
  test('compat-api-05: bindHeliosAccessor("nodeSizeScale") writes the engine and the Node scale row, and hears helios.nodeSizeScale(3)', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'warn';
      const ui = new lib.HeliosUI({ helios, layout: 'desktop', preset: 'panels' });
      window.__shell = ui;
      await ui.ready;
      ui.open('mapping', { tab: 'nodes', pin: true });
      const settle = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      await settle();
      const attribute = ui.bindHeliosAccessor('nodeSizeScale');
      const heard = [];
      attribute.subscribe((value) => heard.push(value), { immediate: false });
      attribute.write(2);
      await settle();
      // The Node scale row: the setting of the key, and the control it drew.
      const row = [...ui.panel('mapping').querySelectorAll('*')].find((element) => element.key === 'behaviors.appearance.nodeSizeScale' && 'controlElement' in element);
      const rowValue = () => row?.controlElement?.value ?? null;
      const out = { engine: helios.nodeSizeScale(), setting: ui.settings.get('behaviors.appearance.nodeSizeScale'), row: rowValue(), value: attribute.value(), storageKey: attribute.meta.storageKey ?? null };
      helios.nodeSizeScale(3);
      await settle();
      out.heard = [...heard];
      out.after = [attribute.value(), ui.settings.get('behaviors.appearance.nodeSizeScale'), rowValue()];
      return out;
    });
    expect(result.engine).toBe(2);
    expect(result.setting).toBe(2);
    expect(result.value).toBe(2);
    expect(result.row).toBe(2);
    expect(result.heard).toEqual([2, 3]);
    expect(result.after).toEqual([3, 3, 3]);
    expect(watch.warnings.filter((text) => text.startsWith('[helios-web] ui.bindHeliosAccessor() is deprecated'))).toHaveLength(1);
    watch.assertClean();
  });
});
