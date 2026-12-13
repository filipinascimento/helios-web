import { test, expect } from '@playwright/test';

async function waitForDiagnostics(page) {
  await page.waitForFunction(() =>
    Boolean(window.__helios && window.__helios.ready && window.__HELIOS_DIAGNOSTICS__?.ready === true),
  );
}

test('8K export availability does not change with window aspect ratio', async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 1000 });
  await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=64&interface=studio&documents=0');
  await waitForDiagnostics(page);

  const maxBitmapDimension = await page.evaluate(() =>
    window.__helios?.getFigureExportCapabilities?.({ supersampling: 1 })?.maxBitmapDimension ?? 0,
  );
  test.skip(maxBitmapDimension < 8192, `Renderer limit is ${maxBitmapDimension}px`);

  await page.locator('helios-navigation-rail').getByRole('button', { name: 'Export' }).click();
  const exportPanel = page.locator('helios-panel[panel-id="export"]');
  await exportPanel.getByRole('tab', { name: 'Figure' }).click();
  await exportPanel.getByRole('combobox', { name: 'Size' }).selectOption({ label: '8K' });

  const exportButton = exportPanel.getByRole('button', { name: 'Export', exact: true });
  await expect(exportButton).toBeEnabled();

  await page.setViewportSize({ width: 1400, height: 800 });
  await expect(exportButton).toBeEnabled();
});
