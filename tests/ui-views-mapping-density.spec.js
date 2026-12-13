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

const state = (page, key) => page.evaluate((key) => window.__ui.helios.states.get(key), key);
const density = (page) => page.evaluate(() => {
  const config = window.__ui.helios.density();
  return { enabled: config.enabled, property: config.property, compareProperty: config.compareProperty, comparisonMode: config.comparisonMode, bandwidth: config.bandwidth, colormap: config.colormap };
});
const setNumber = async (input, value) => {
  await input.fill(String(value));
  await input.press('Tab');
};
// The rows that can be seen: [label, key].
const visibleRows = (page) => page.evaluate(() => [...window.__shell.panel('mapping').querySelectorAll('.helios-setting-row')]
  .filter((row) => row.checkVisibility()).map((row) => [row.labelText ?? row.label, row.key ?? '']));
// The zero colour of a palette of the interface's registry, as the view takes it.
const zero = (page, key, diverging = false) => page.evaluate(([key, diverging]) => {
  const entry = window.__shell.registry.palettes.get(key);
  const values = entry.values(diverging ? 3 : 2);
  return diverging ? values[1] : values[0];
}, [key, diverging]);
const close = (a, b) => Array.isArray(a) && Array.isArray(b) && a.every((value, index) => Math.abs(value - b[index]) < 0.003);

test.describe('mapping view: density', () => {
  test('the groups and rows of the specification, with the option lists of the network', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openDensity(page, { enabled: true });
    expect(await page.evaluate(() => [...window.__shell.panel('mapping').querySelectorAll('.helios-setting-group')].map((group) => [group.resolvedGroupId, group.heading])))
      .toEqual([['density', 'Density layer'], ['field', ''], ['comparison', 'Comparison'], ['sampling', '']]);
    await panel.getByText('Sampling & relief').click();
    expect(await visibleRows(page)).toEqual([
      ['Show density', 'density.enabled'],
      ['Property', 'density.property'],
      ['Bandwidth', 'density.bandwidth'],
      ['Weight', 'density.weightScale'],
      ['Palette', 'density.colormap'],
      ['Compare with', 'density.compareProperty'],
      ['Diverging palettes', 'mapping.density.diverging'],
      ['Focus', 'density.interactionFilter'],
      ['Resolution', 'density.qualityScale'],
      ['Bandwidth on zoom', 'density.scaleWithZoom'],
      ['Surface', 'density.topographic'],
      ['Background', 'mapping.density.matchBackground'],
    ]);
    // Uniform, Degree, then the numeric node attributes of dimension 1 in natural order.
    const property = panel.getByRole('combobox', { name: 'Property' });
    await expect(property.locator('option')).toHaveText(['Uniform', 'Degree', 'rank9', 'rank10', 'Score']);
    await expect(panel.getByRole('combobox', { name: 'Compare with' }).locator('option')).toHaveText(['None', 'Degree', 'rank9', 'rank10', 'Score']);
    await expect(panel.getByRole('combobox', { name: 'Focus' }).locator('option')).toHaveText(['Auto', 'All active', 'Selected', 'Highlighted', 'Selected, then highlighted']);
    const resolution = panel.getByRole('combobox', { name: 'Resolution' });
    await expect(resolution.locator('option')).toHaveText(['1/20', '1/10', '1/5', '1/4', '1/3', '1/2', '1']);
    // The engine's default, not the mockup's.
    expect(await panel.locator('.helios-setting[key="density.qualityScale"]').evaluate((row) => row.controlElement.value)).toBe(0.1);
    await resolution.selectOption({ label: '1/4' });
    expect(await state(page, 'density.qualityScale')).toBe(0.25);
    await panel.getByRole('radiogroup', { name: 'Surface' }).getByRole('radio', { name: 'Relief' }).click();
    expect(await page.evaluate(() => window.__ui.helios.density().topographic)).toBe(true);
    await panel.getByRole('radiogroup', { name: 'Bandwidth on zoom' }).getByRole('radio', { name: 'Scale' }).click();
    expect(await state(page, 'density.scaleWithZoom')).toBe(true);

    // A property chosen is the engine's; the comparison offers every other one.
    await property.selectOption({ label: 'Score' });
    expect((await density(page)).property).toBe('Score');
    await expect(panel.getByRole('combobox', { name: 'Compare with' }).locator('option')).toHaveText(['None', 'Uniform', 'Degree', 'rank9', 'rank10']);
    // An attribute defined later is offered in place: the rows stay.
    await page.evaluate(() => {
      window.__rows = [...window.__shell.panel('mapping').querySelectorAll('.helios-setting')];
      window.__ui.helios.network.defineNodeAttribute('Area', window.__ui.AttributeType.Double ?? window.__ui.AttributeType.Float, 1);
    });
    await expect(property.locator('option')).toHaveText(['Uniform', 'Degree', 'Area', 'rank9', 'rank10', 'Score']);
    expect(await page.evaluate(() => {
      const now = [...window.__shell.panel('mapping').querySelectorAll('.helios-setting')];
      return now.length === window.__rows.length && now.every((row, index) => row === window.__rows[index]);
    })).toBe(true);
    // A property that leaves the network is shown as missing.
    await page.evaluate(() => window.__ui.helios.network.removeNodeAttribute('Score'));
    await expect(property.locator('option')).toHaveText(['Uniform', 'Degree', 'Area', 'rank9', 'rank10', 'Score (missing)']);
    watch.assertClean();
  });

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

  test('a comparison: its rows follow the comparison and its mode in place, Diverging palettes follows the choice, and a property equal to it sets it back to None', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openDensity(page, { enabled: true });
    await panel.getByText('Sampling & relief').click();
    const diverging = panel.getByRole('switch', { name: 'Diverging palettes' });
    const compare = panel.getByRole('combobox', { name: 'Compare with' });
    await page.evaluate(() => {
      const panel = window.__shell.panel('mapping');
      window.__group = panel.querySelector('.helios-setting-group[group-id="comparison"]') ?? [...panel.querySelectorAll('.helios-setting-group')].find((group) => group.resolvedGroupId === 'comparison');
      window.__rows = [...panel.querySelectorAll('.helios-setting')];
    });
    await expect(diverging).toHaveAttribute('aria-checked', 'false');

    await compare.selectOption({ label: 'Degree' });
    expect((await density(page)).compareProperty).toBe('Degree');
    await expect(diverging).toHaveAttribute('aria-checked', 'true');
    const mode = panel.getByRole('radiogroup', { name: 'Comparison' });
    await expect(mode.getByRole('radio')).toHaveText(['Difference', 'Log ratio']);
    await expect(panel.getByRole('radiogroup', { name: 'Normalization' })).toBeVisible();
    await expect(panel.getByRole('radiogroup', { name: 'Normalization' }).getByRole('radio')).toHaveText(['Raw', 'Normalized']);
    await panel.getByRole('radiogroup', { name: 'Normalization' }).getByRole('radio', { name: 'Normalized' }).click();
    expect(await page.evaluate(() => window.__ui.helios.density().normalizeVs)).toBe(true);
    await expect(panel.getByText('Log ratio settings')).toBeHidden();
    // With diverging palettes the palette row edits the diverging palette.
    expect((await visibleRows(page)).filter(([label]) => label === 'Palette')).toEqual([['Palette', 'density.divergingColormap']]);

    // Log ratio: no Weight, no Normalization, and the fold with its four rows.
    await mode.getByRole('radio', { name: 'Log ratio' }).click();
    expect((await density(page)).comparisonMode).toBe('logRatio');
    await expect(panel.getByRole('spinbutton', { name: 'Weight' })).toBeHidden();
    await expect(panel.getByRole('radiogroup', { name: 'Normalization' })).toBeHidden();
    await expect(panel.getByText('Log ratio settings')).toBeVisible();
    await panel.getByText('Log ratio settings').click();
    await setNumber(panel.getByRole('spinbutton', { name: 'Range' }), 2);
    expect(await page.evaluate(() => window.__ui.helios.density().logRatioRange)).toBe(2);
    await panel.getByRole('switch', { name: 'Z-score' }).click();
    expect(await page.evaluate(() => window.__ui.helios.density().logRatioZScore)).toBe(true);
    expect((await visibleRows(page)).filter(([label]) => label === 'Palette')).toEqual([['Palette', 'density.logRatioColormap']]);
    // The group changed in place: the same group and the same rows.
    expect(await page.evaluate(() => {
      const panel = window.__shell.panel('mapping');
      const now = [...panel.querySelectorAll('.helios-setting')];
      return window.__group?.isConnected && now.length === window.__rows.length && now.every((row, index) => row === window.__rows[index]);
    })).toBe(true);

    // Rule 1: the property chosen equal to the comparison sets the comparison back to None.
    await panel.getByRole('combobox', { name: 'Property' }).selectOption({ label: 'Degree' });
    expect(await density(page)).toMatchObject({ property: 'Degree', compareProperty: 'None', comparisonMode: 'difference' });
    expect(await state(page, 'density.compareProperty')).toBe('None');
    await expect(compare).toHaveValue('None');
    await expect(mode).toBeHidden();
    await expect(panel.getByText('Log ratio settings')).toBeHidden();
    await expect(panel.getByRole('spinbutton', { name: 'Weight' })).toBeVisible();

    // A comparison chosen and then None: the diverging palettes go with it.
    await compare.selectOption({ label: 'Uniform' });
    await expect(diverging).toHaveAttribute('aria-checked', 'true');
    await compare.selectOption({ label: 'None' });
    await expect(diverging).toHaveAttribute('aria-checked', 'false');
    expect((await visibleRows(page)).filter(([label]) => label === 'Palette')).toEqual([['Palette', 'density.colormap']]);
    watch.assertClean();
  });

  test('the palette picker offers the palettes of the registry and writes the key of the one chosen', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openDensity(page, { enabled: true });
    const picker = panel.locator('.helios-setting[key="density.colormap"] .helios-palette-picker');
    expect(await picker.evaluate((element) => [element.kind, element.value, element.entries.length > 20, element.entries.every((entry) => entry.kind !== 'categorical')]))
      .toEqual(['sequential', 'interpolateOrRd', true, true]);
    await picker.evaluate((element) => { element.commit('interpolateViridis'); });
    expect((await density(page)).colormap).toBe('interpolateViridis');
    expect(await state(page, 'density.colormap')).toBe('interpolateViridis');
    // A palette set from code is shown.
    await page.evaluate(() => window.__ui.helios.states.set('density.colormap', 'interpolateBlues', { source: 'ui' }));
    await expect.poll(() => picker.evaluate((element) => element.value)).toBe('interpolateBlues');
    // With diverging palettes on, the picker of the diverging palette offers diverging palettes.
    await panel.getByText('Sampling & relief').click();
    await panel.getByRole('switch', { name: 'Diverging palettes' }).click();
    const divergingPicker = panel.locator('.helios-setting[key="density.divergingColormap"] .helios-palette-picker');
    await expect(divergingPicker).toBeVisible();
    await expect(picker).toBeHidden();
    expect(await divergingPicker.evaluate((element) => [element.kind, element.entries.every((entry) => entry.kind === 'diverging')])).toEqual(['diverging', true]);
    await divergingPicker.evaluate((element) => { element.commit('interpolateRdBu'); });
    expect(await page.evaluate(() => window.__ui.helios.density().divergingColormap)).toBe('interpolateRdBu');
    watch.assertClean();
  });

  test('Background "Match" sets the scene background to the zero colour of the density palette and follows it; "Manual" leaves it alone', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openDensity(page, { enabled: true });
    await panel.getByText('Sampling & relief').click();
    const background = () => state(page, 'behaviors.appearance.background');
    expect(close(await background(), await zero(page, 'interpolateOrRd'))).toBe(false);
    const match = panel.getByRole('radiogroup', { name: 'Background' });
    await expect(match.getByRole('radio')).toHaveText(['Manual', 'Match']);
    await match.getByRole('radio', { name: 'Match' }).click();
    expect(await state(page, 'mapping.density.matchBackground')).toBe('match');
    const orRd = await zero(page, 'interpolateOrRd');
    await expect.poll(async () => close(await background(), orRd)).toBe(true);
    // The palette changes: the background follows.
    await page.evaluate(() => window.__ui.helios.states.set('density.colormap', 'interpolateBlues', { source: 'ui' }));
    const blues = await zero(page, 'interpolateBlues');
    await expect.poll(async () => close(await background(), blues)).toBe(true);
    // A diverging palette: its middle colour. The engine's own name of the default diverging palette is found.
    await panel.getByRole('switch', { name: 'Diverging palettes' }).click();
    expect(await state(page, 'density.divergingColormap')).toBe('cmasher:prinsenvlag');
    const middle = await zero(page, 'cmasher_prinsenvlag', true);
    await expect.poll(async () => close(await background(), middle)).toBe(true);

    // Manual: nothing follows any more, and the background is left as it is.
    await match.getByRole('radio', { name: 'Manual' }).click();
    await page.evaluate(() => window.__ui.helios.states.set('density.divergingColormap', 'interpolateRdBu', { source: 'ui' }));
    await frames(page);
    expect(close(await background(), middle)).toBe(true);
    expect(close(middle, await zero(page, 'interpolateRdBu', true))).toBe(false);

    // As in 0.12, the background follows only while the view is shown: with the panel closed it is left alone.
    await match.getByRole('radio', { name: 'Match' }).click();
    const rdBu = await zero(page, 'interpolateRdBu', true);
    await expect.poll(async () => close(await background(), rdBu)).toBe(true);
    await page.evaluate(() => window.__shell.close('mapping'));
    await frames(page);
    await page.evaluate(() => window.__ui.helios.states.set('density.divergingColormap', 'interpolatePiYG', { source: 'ui' }));
    await frames(page);
    expect(close(await background(), rdBu)).toBe(true);
    // Shown again, it matches again.
    await page.evaluate(() => window.__shell.open('mapping', { tab: 'density' }));
    const piYG = await zero(page, 'interpolatePiYG', true);
    await expect.poll(async () => close(await background(), piYG)).toBe(true);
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
