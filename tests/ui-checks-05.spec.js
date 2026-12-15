// Open checks of docs/ui/spec/05_panels.md that run in a browser.
import { expect, test } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A workspace over a settings store and a registry of its own, in a box: `window.__ws`. `saved` is what an earlier visit
// saved (the values of its store); `extension` installs the two extension panels before the workspace is made. In the
// page: `window.__install()` installs them into the registry of the workspace that is shown.
async function visit(page, { saved = {}, extension = false } = {}) {
  if (!(await page.evaluate(() => Boolean(window.__ui?.lib && window.__ui.stage)).catch(() => false))) await openGallery(page);
  await page.evaluate(({ saved, extension }) => {
    const { lib, stage } = window.__ui;
    window.__box?.remove();
    const registry = new lib.UIRegistry({ parent: lib.defaultRegistry });
    const settings = new lib.MemorySettings({}, saved);
    // The extension: a panel with two tabs and a field kept in the store, and a panel with one view.
    window.__install = () => {
      settings.register('lab.insights.sample', { type: 'number', default: 10, ui: { label: 'Sample size' } });
      registry.panels.register({
        id: 'lab.insights',
        name: 'Custom insights',
        group: 'Data',
        tabs: { summary: 'Summary', parameters: 'Parameters' },
        render({ body, tab }) {
          if (tab === 'parameters') body.append(lib.createElement(document, lib.HeliosNumberField, { key: 'lab.insights.sample', label: 'Sample size', min: 1, max: 100 }));
          else body.append(Object.assign(document.createElement('p'), { textContent: 'Insights' }));
        },
      });
      registry.panels.register({
        id: 'lab.readout',
        name: 'Custom readout',
        group: 'Data',
        render({ body }) { body.append(Object.assign(document.createElement('output'), { textContent: 'Readout' })); },
      });
    };
    if (extension) window.__install();
    const box = document.createElement('div');
    Object.assign(box.style, { position: 'relative', flex: 'none', inlineSize: '1300px', blockSize: '800px', overflow: 'hidden' });
    const workspace = lib.createElement(document, lib.HeliosWorkspace, { registry, settings, theme: 'dark' });
    box.append(workspace);
    stage.append(box);
    Object.assign(window, { __box: box, __ws: workspace, __settings: settings });
  }, { saved, extension });
  await frames(page, 4);
}

// Where each panel is: its dock, its tab, whether it is pinned, and the value of the field.
const placements = (page) => page.evaluate(() => {
  const ws = window.__ws;
  const read = (id) => {
    const panel = ws.panel(id);
    if (!panel) return null;
    const tab = panel.querySelector('[role="tab"][aria-selected="true"]');
    return { dock: ws.arrangement.dockOf(id), tab: tab ? tab.textContent.trim() : null, pinned: ws.arrangement.panel(id)?.pinned ?? null, shown: panel.checkVisibility() };
  };
  const field = ws.panel('lab.insights')?.querySelector('input');
  return { insights: read('lab.insights'), readout: read('lab.readout'), sample: field && field.checkVisibility() ? field.value : null };
});

const save = (page) => page.evaluate(() => structuredClone(window.__settings.snapshot()));

// A Helios instance of the engine fixture and the interface over it: `window.__shell`.
async function studio(page, { width = 1300, height = 800, options = {} } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
  await page.evaluate(async (options) => {
    const { lib, helios } = window.__ui;
    window.__shell = new lib.HeliosUI({ helios, preset: 'studio', layout: 'desktop', shortcuts: false, ...options });
    await window.__shell.ready;
  }, options);
  await frames(page);
}

test.describe('panels', () => {
  test.describe.configure({ timeout: 90000 });

  test('panels-registry-04: a panel registered before the workspace restores its arrangement opens with its saved tab and field values', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await visit(page, { extension: true });
    await page.evaluate(() => { window.__ws.open('lab.insights', { place: 'left', tab: 'parameters', pin: true }); });
    await frames(page, 3);
    const field = page.getByRole('spinbutton', { name: 'Sample size' });
    await field.fill('37');
    await field.press('Enter');
    expect(await page.evaluate(() => window.__settings.get('lab.insights.sample'))).toBe(37);
    const saved = await save(page);

    // The next visit installs the extension first, then the workspace restores what was saved.
    await visit(page, { saved, extension: true });
    expect(await placements(page)).toEqual({ insights: { dock: 'left', tab: 'Parameters', pinned: true, shown: true }, readout: null, sample: '37' });
    watch.assertClean();
  });

  test('panels-state-01: a panel closed on its second tab in the left dock opens again in the left dock, on its second tab', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1400, height: 900 });
    await visit(page, { extension: true });
    await page.evaluate(() => { window.__ws.open('lab.insights', { place: 'left' }); });
    await frames(page, 3);
    const panel = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Custom insights', exact: true }) });
    await panel.getByRole('tab', { name: 'Parameters', exact: true }).click();
    expect(await placements(page)).toMatchObject({ insights: { dock: 'left', tab: 'Parameters' } });
    await panel.getByRole('button', { name: 'Close Custom insights' }).click();
    await expect(panel).toHaveCount(0);
    expect(await page.evaluate(() => window.__ws.isOpen('lab.insights'))).toBe(false);
    // Without a place or a tab: where it was, as it was.
    await page.evaluate(() => { window.__ws.open('lab.insights'); });
    await frames(page, 3);
    expect(await placements(page)).toMatchObject({ insights: { dock: 'left', tab: 'Parameters', shown: true } });
    watch.assertClean();
  });
});
