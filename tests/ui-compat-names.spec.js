// The panel names of 0.12 and of the design mockup:
// docs/ui/spec/14_compatibility.md, section 6.2 (compat-names-01).
// Table-driven over src/ui/compat/names.js. Run with HeliosUI.deprecations = 'warn'.
import { expect, test } from '@playwright/test';
import { watchPage } from './ui-helpers.js';
import { LEGACY_PANEL_NAMES } from '../src/ui/compat/names.js';

async function engine(page, { width = 1300, height = 800 } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
}

// The tab the panel is asked for (the Workspace view reads `debug` as its History tab with Diagnostics open).
const SHOWN_TAB = {};

test.describe('compat-names-01: each name of section 6.2', () => {
  test('ui.open(name) opens the panel, section or tab of its row, and a name of 0.12 or of the mockup says so once', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const rows = LEGACY_PANEL_NAMES.map((row) => ({ name: row.name, id: row.id, tab: row.tab, section: row.section, current: row.current }));
    const result = await page.evaluate(async (rows) => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'warn';
      const ui = new lib.HeliosUI({ helios, layout: 'desktop', preset: 'panels', documents: false, capabilities: { debug: true } });
      window.__shell = ui;
      await ui.ready;
      const out = {};
      for (const row of rows) {
        ui.open(row.name);
        const key = row.section ?? row.id;
        const panel = ui.panel(key);
        out[row.name] = {
          open: ui.isOpen(key),
          others: ui.arrangement.openKeys().filter((other) => other !== key),
          tab: row.section ? null : (panel?.tab ?? null),
          found: ui.panel(row.name) === panel,
        };
        ui.close(key);
      }
      return out;
    }, rows);
    for (const row of rows) {
      const wanted = row.tab && !row.section ? (SHOWN_TAB[row.tab] ?? row.tab) : null;
      const shown = result[row.name];
      expect({ ...shown, tab: wanted ? shown.tab : null }, row.name).toEqual({ open: true, others: [], tab: wanted, found: true });
    }
    // One notice per name that is neither an id nor a section of this version, naming what replaces it.
    for (const row of LEGACY_PANEL_NAMES) {
      const notices = watch.warnings.filter((text) => text.startsWith(`[helios-web] The panel name "${row.name}" (in ui.open())`));
      expect(notices.length, row.name).toBe(row.current ? 0 : 1);
    }
    expect(watch.warnings.find((text) => text.includes('"selection"'))).toBe(`[helios-web] The panel name "selection" (in ui.open()) is deprecated and will be removed in 1.0. Use ui.open('inspect', { tab: 'select' }). See https://heliosweb.io/docs/ui/migrating`);
    watch.assertClean();
  });

  test('the option panels takes the names: true, "default" and "all" are every panel; a list allows what its names resolve to; data brings Export and Workspace', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'warn';
      const out = {};
      for (const panels of [true, 'default', 'all']) {
        const ui = new lib.HeliosUI({ helios, layout: 'desktop', preset: 'panels', panels });
        await ui.ready;
        out[String(panels)] = ['scene', 'data', 'inspect', 'analyze', 'mapping', 'layout', 'export', 'workspace'].every((id) => ui.element.allows(id));
        ui.destroy();
      }
      const ui = new lib.HeliosUI({ helios, layout: 'desktop', preset: 'panels', panels: ['camera', 'mappers', 'selection', 'data', 'style'] });
      window.__shell = ui;
      await ui.ready;
      out.list = ['camera', 'scene', 'mapping', 'inspect', 'data', 'export', 'workspace', 'layout', 'analyze'].map((id) => [id, ui.element.allows(id)]);
      return out;
    });
    expect(result).toEqual({
      true: true,
      default: true,
      all: true,
      list: [['camera', true], ['scene', false], ['mapping', true], ['inspect', true], ['data', true], ['export', true], ['workspace', true], ['layout', false], ['analyze', false]],
    });
    expect(watch.warnings.filter((text) => text.includes('(in the option panels)')).map((text) => text.match(/"([a-z]+)"/)[1])).toEqual(['mappers', 'selection', 'style']);
    watch.assertClean();
  });

  test('section 2: a studio whose option panels shares no panel with its arrangement opens the first listed panel in the right dock', async ({ page }) => {
    const watch = watchPage(page);
    await engine(page);
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'silent';
      const ui = new lib.HeliosUI({ helios, layout: 'desktop', preset: 'studio', documents: false, panels: ['camera', 'layout', 'legends', 'selection'] });
      window.__shell = ui;
      await ui.ready;
      const rail = [...ui.navigationRail.querySelectorAll('[data-panel-id], [data-panel]')].map((item) => item.dataset.panelId ?? item.dataset.panel);
      return { right: ui.arrangement.keys('right'), left: ui.arrangement.keys('left'), rail };
    });
    expect(result.right).toEqual(['camera']);
    expect(result.left).toEqual([]);
    watch.assertClean();
  });
});
