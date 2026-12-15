// The Mapping & style view, tab Density: docs/ui/spec/12_views_appearance_and_output.md, section 2.5, with the checks
// views-mapping-03 and 08 (the port of heliosweb-dev/tests/mapping-layers.mjs lines 31 to 40 and 71 to 72).
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance with node attributes of every kind, the interface over it and the Density tab open.
async function openDensity(page, { open = { tab: 'density' }, enabled = false } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(() => window.__ui.create({}, { width: 1000, height: 760 }));
  await page.evaluate(async ([open, enabled]) => {
    const { lib, helios, AttributeType } = window.__ui;
    const network = helios.network;
    network.defineNodeAttribute('Score', AttributeType.Float, 1);
    network.defineNodeAttribute('rank10', AttributeType.Integer, 1);
    network.defineNodeAttribute('rank9', AttributeType.Integer, 1);
    network.defineNodeAttribute('Topic', AttributeType.String, 1);
    network.defineNodeAttribute('Pair', AttributeType.Float, 2);
    network.defineNodeAttribute('_lab_private', AttributeType.Float, 1);
    network.defineEdgeAttribute('Weight', AttributeType.Float, 1);
    if (enabled) helios.states.set('density.enabled', true, { source: 'ui' });
    window.__shell = new lib.HeliosUI({ helios, preset: 'panels', layout: 'desktop', shortcuts: false });
    await window.__shell.ready;
    window.__shell.open('mapping', open);
    await window.__shell.panel('mapping').updateComplete;
  }, [open, enabled]);
  await frames(page);
  return page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Mapping & style', exact: true }) });
}
const density = (page) => page.evaluate(() => {
  const config = window.__ui.helios.density();
  return { enabled: config.enabled, property: config.property, compareProperty: config.compareProperty, comparisonMode: config.comparisonMode, bandwidth: config.bandwidth, colormap: config.colormap };
});
const setNumber = async (input, value) => {
  await input.fill(String(value));
  await input.press('Tab');
};

test.describe('mapping view: density', () => {

  test('views-mapping-03: with density off the settings are hidden and kept; a typed bandwidth survives off and on and another tab', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openDensity(page);
    const show = panel.getByRole('switch', { name: 'Show density' });
    const bandwidth = panel.getByRole('spinbutton', { name: 'Bandwidth' });
    await expect(show).toHaveAttribute('aria-checked', 'false');
    // The switch names what it shows and hides; the three groups are in it.
    const region = () => show.evaluate((element) => {
      const region = document.getElementById(element.getAttribute('aria-controls'));
      return [region?.hidden, region?.contains(element), [...region.querySelectorAll('.helios-setting-group')].map((group) => group.resolvedGroupId)];
    });
    expect(await region()).toEqual([true, false, ['field', 'comparison', 'sampling']]);
    await expect(bandwidth).toBeHidden();
    const comparison = panel.locator('.helios-setting-group__title', { hasText: /^Comparison$/ });
    await expect(comparison).toBeHidden();

    await show.click();
    expect((await density(page)).enabled).toBe(true);
    await expect(comparison).toBeVisible();
    await setNumber(bandwidth, 14);
    expect((await density(page)).bandwidth).toBe(14);
    await page.evaluate(() => { window.__row = document.querySelector('.helios-setting[key="density.bandwidth"]'); });
    await show.click();
    expect((await density(page)).enabled).toBe(false);
    await expect(bandwidth).toBeHidden();
    expect(await region()).toEqual([true, false, ['field', 'comparison', 'sampling']]);
    await show.click();
    await expect(bandwidth).toHaveValue('14');
    expect(await page.evaluate(() => window.__row === document.querySelector('.helios-setting[key="density.bandwidth"]') && window.__row.isConnected)).toBe(true);

    // Another tab and back.
    await panel.getByRole('tab', { name: 'Labels' }).click();
    await panel.getByRole('tab', { name: 'Density' }).click();
    await expect(bandwidth).toHaveValue('14');
    // The layer turned off from code hides the settings the same way.
    await page.evaluate(() => window.__ui.helios.states.set('density.enabled', false, { source: 'ui' }));
    await expect(bandwidth).toBeHidden();
    watch.assertClean();
  });

  test('views-mapping-08: a density configuration made in the tab survives a snapshot of the state and its restore', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openDensity(page, { enabled: true });
    await panel.getByRole('combobox', { name: 'Property' }).selectOption({ label: 'Score' });
    await setNumber(panel.getByRole('spinbutton', { name: 'Bandwidth' }), 12.5);
    await panel.locator('.helios-setting[key="density.colormap"] .helios-palette-picker').evaluate((element) => { element.commit('interpolateViridis'); });
    await panel.getByRole('combobox', { name: 'Compare with' }).selectOption({ label: 'Degree' });
    await panel.getByRole('radiogroup', { name: 'Comparison' }).getByRole('radio', { name: 'Log ratio' }).click();
    await panel.getByText('Sampling & relief').click();
    await panel.getByRole('radiogroup', { name: 'Background' }).getByRole('radio', { name: 'Match' }).click();
    const saved = await page.evaluate(() => JSON.parse(JSON.stringify(window.__ui.helios.states.snapshot().overrides)));
    const kept = Object.keys(saved).filter((key) => key.startsWith('density.') || key.startsWith('mapping.density.')).sort();
    expect(kept).toEqual(expect.arrayContaining(['density.bandwidth', 'density.colormap', 'density.compareProperty', 'density.comparisonMode', 'density.enabled', 'density.property']));

    // A new instance, with the same network, takes the state back.
    await page.evaluate(() => window.__shell.destroy?.());
    await page.evaluate(() => window.__ui.create({}, { width: 1000, height: 760 }));
    const restored = await page.evaluate((saved) => {
      const { helios, AttributeType } = window.__ui;
      helios.network.defineNodeAttribute('Score', AttributeType.Float, 1);
      helios.states.restore(saved);
      const config = helios.density();
      return [config.enabled, config.property, config.bandwidth, config.colormap, config.compareProperty, config.comparisonMode];
    }, saved);
    expect(restored).toEqual([true, 'Score', 12.5, 'interpolateViridis', 'Degree', 'logRatio']);
    watch.assertClean();
  });
});
