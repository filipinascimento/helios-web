import { test, expect } from '@playwright/test';

async function waitForDiagnostics(page) {
  await page.waitForFunction(() => {
    const diag = window.__HELIOS_DIAGNOSTICS__;
    return diag && diag.ready;
  });
  return page.evaluate(() => window.__HELIOS_DIAGNOSTICS__);
}

// The Nodes tab of Mapping & style, with the colour channel in the channel editor.
async function ensureMappersPanelVisible(page) {
  await page.waitForFunction(() => Boolean(window.__heliosUI));
  await page.evaluate(() => window.__heliosUI.ready);
  const panel = page.locator('helios-panel[panel-id="mapping"]').first();
  await page.evaluate(() => {
    window.__heliosUI.open('mapping', { tab: 'nodes', params: { channel: 'color' } });
  });
  await expect(panel.getByRole('group', { name: 'Color mapping', exact: true })).toBeVisible();
  return panel;
}

test.describe('mappers panel', () => {
  test('shows tooltips for editor labels', async ({ page }) => {
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&nodes=50&interface=studio&size=1300x800');
    const diagnostics = await waitForDiagnostics(page);
    expect(diagnostics.ready).toBe(true);
    const panel = await ensureMappersPanelVisible(page);

    // The 0.12 "Type" is "Map with".
    const typeLabel = panel.getByRole('group', { name: 'Color mapping', exact: true }).getByText('Map with', { exact: true }).first();
    await expect(typeLabel).toBeVisible();

    const tooltips = page.getByRole('tooltip');
    // The panel may still be moving into its dock: the pointer comes back to the label until the tip shows.
    await expect(async () => {
      await page.mouse.move(0, 0);
      await typeLabel.hover();
      await expect(tooltips.first()).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15000 });
    await expect(tooltips.first()).toBeVisible();
    await expect(tooltips.first()).toContainText('Select the compatible mapper type');
  });
});
