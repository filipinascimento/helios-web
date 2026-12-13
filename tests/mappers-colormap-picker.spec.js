import { test, expect } from '@playwright/test';

async function waitForDiagnostics(page) {
  await page.waitForFunction(() => {
    const diag = window.__HELIOS_DIAGNOSTICS__;
    return diag && diag.ready;
  });
  await page.waitForFunction(() => Boolean(window.__heliosUI));
  await page.evaluate(() => window.__heliosUI.ready);
  return page.evaluate(() => window.__HELIOS_DIAGNOSTICS__);
}

// The Nodes tab of Mapping & style, with the colour channel in the channel editor.
async function ensureMappersPanelVisible(page) {
  const panel = page.locator('helios-panel[panel-id="mapping"]');
  await page.evaluate(() => {
    window.__heliosUI.open('mapping', { tab: 'nodes', params: { channel: 'color' } });
  });
  await expect(panel.getByRole('group', { name: 'Color mapping' })).toBeVisible();
  return panel;
}

// The channel editor of the colour channel: the 0.12 "Type" row is its "Map with" row, reached through the
// source attribute (the index of a node, as the 0.12 default).
async function chooseColormap(panel) {
  const channel = panel.getByRole('group', { name: 'Color mapping' });
  const source = channel.getByRole('combobox', { name: 'Source attribute', exact: true });
  await source.selectOption({ label: 'Index' });
  // "Map with" is a list when the source offers more than one method, else the name of the one it offers.
  const method = channel.getByRole('combobox', { name: 'Map with', exact: true });
  if (await method.count()) await method.selectOption({ label: 'Color scale' });
  else await expect(channel.getByText('Color scale', { exact: true })).toBeVisible();
  return channel;
}

// The palette picker of a channel: its trigger, and the key it holds.
const paletteTrigger = (scope) => scope.getByRole('button', { name: /choose palette/i }).first();
const paletteKey = (trigger) => trigger.evaluate((button) => button.closest('helios-palette-picker').value);

test.describe('mappers panel colormap picker', () => {
  test('selects the canonical palette row for a mapper nickname', async ({ page }) => {
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&nodes=50&interface=studio&size=1300x800');
    await waitForDiagnostics(page);
    await page.evaluate(() => {
      const helios = window.__helios;
      helios.behavior.mappers.setChannelConfig('node', 'color', {
        type: 'colormap', attributes: '$index', colormap: 'viridis', domain: [0, 49],
      });
    });
    const panel = await ensureMappersPanelVisible(page);
    const display = paletteTrigger(panel);
    await expect.poll(() => paletteKey(display)).toBe('interpolateViridis');
    await display.click();
    const selected = page.getByRole('listbox', { name: 'Palettes' }).getByRole('option', { selected: true });
    await expect(selected).toHaveCount(1);
    await expect(selected).toHaveAccessibleName(/^Viridis/);
    expect(await paletteKey(display)).toBe('interpolateViridis');
    // Showing the palette rewrites nothing: the configuration keeps the nickname until a palette is chosen.
    const configured = () => page.evaluate(() => window.__helios.behavior.mappers.getChannelConfig?.('node', 'color')?.colormap ?? null);
    expect(await configured()).toBe('viridis');
    await page.keyboard.press('Escape');
    expect(await configured()).toBe('viridis');
  });

  test('shows searchable list with thumbnails', async ({ page }) => {
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&nodes=50&interface=studio&size=1300x800');
    const diagnostics = await waitForDiagnostics(page);
    expect(diagnostics.ready).toBe(true);
    const panel = await ensureMappersPanelVisible(page);

    const typeRow = await chooseColormap(panel);
    await expect(typeRow).toBeVisible();

    const display = paletteTrigger(typeRow);
    await expect(display).toBeVisible();
    await display.click();

    const popover = page.getByRole('dialog', { name: 'Choose palette' });
    await expect(popover).toBeVisible();

    const search = popover.getByRole('combobox', { name: 'Find a palette' });
    await expect(search).toBeVisible();
    await search.fill('CET');

    const items = popover.getByRole('option');
    await expect(items.first()).toBeVisible();

    // The strip of a row is drawn by its background.
    const thumb = await items.first().evaluate((row) => {
      const strip = row.querySelector('[aria-hidden="true"]');
      const box = strip?.getBoundingClientRect();
      return { visible: Boolean(box && box.width > 0 && box.height > 0), background: strip ? getComputedStyle(strip).backgroundImage : '' };
    });
    expect(thumb.visible).toBe(true);
    expect(thumb.background).toMatch(/gradient/);

    // The key of the first row: the entry of the picker whose name and family the row shows.
    const dataKey = await items.first().evaluate((row) => {
      const picker = row.closest('helios-palette-picker');
      const text = row.textContent.trim();
      return picker.entries.find((entry) => `${entry.label}${entry.family ?? ''}` === text)?.key ?? null;
    });
    expect(dataKey).toBeTruthy();

    await items.first().click();
    await expect.poll(() => paletteKey(display)).toBe(dataKey);
  });

  test('uses compact advanced switches for divergent and clamp controls', async ({ page }) => {
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&nodes=50&interface=studio&size=1300x800');
    const diagnostics = await waitForDiagnostics(page);
    expect(diagnostics.ready).toBe(true);
    const panel = await ensureMappersPanelVisible(page);

    const typeRow = await chooseColormap(panel);
    await expect(typeRow).toBeVisible();

    for (const title of ['Diverging', 'Clamp minimum', 'Clamp maximum']) {
      const row = typeRow.getByRole('switch', { name: title, exact: true });
      if (!(await row.isVisible())) await typeRow.getByText('Transform, limits & overrides', { exact: true }).click();
      await expect(row).toBeVisible();
      await expect(row).toHaveCount(1);
      await expect(typeRow.getByRole('radiogroup', { name: title, exact: true })).toHaveCount(0);
    }
  });
});
