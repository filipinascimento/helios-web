import { test, expect } from '@playwright/test';

// The Labels tab of Mapping & style (the 0.12 Scene panel's Labels tab).
async function openLabels(page) {
  await page.evaluate(async () => {
    await window.__heliosUI.ready;
    window.__heliosUI.open('mapping', { tab: 'labels' });
  });
  const panel = page.locator('helios-panel[panel-id="mapping"]').first();
  await expect(panel.getByRole('tab', { name: 'Labels', exact: true })).toHaveAttribute('aria-selected', 'true');
  return panel;
}

test('labels UI exposes product presets and behavior-owned limits', async ({ page }) => {
  await page.goto('/?sessionless=1&interface=studio&documents=0');
  await page.waitForFunction(() => Boolean(window.__helios?.ready && window.__heliosUI));

  const scenePanel = await openLabels(page);
  await expect(scenePanel).toBeVisible();

  const mode = scenePanel.getByRole('radiogroup', { name: 'Visibility' });
  // "Stability" and "Responsiveness" are in the fold "Visibility budget".
  await scenePanel.getByText('Visibility budget', { exact: true }).click();
  const stability = scenePanel.getByRole('combobox', { name: 'Stability', exact: true });
  const responsiveness = scenePanel.getByRole('combobox', { name: 'Responsiveness', exact: true });
  await expect(mode).toBeVisible();
  await expect(stability).toBeVisible();
  await expect(responsiveness).toBeVisible();
  await expect(scenePanel.getByText('Use Available Space', { exact: true })).toHaveCount(0);
  await expect(scenePanel.getByText('Motion Hysteresis', { exact: true })).toHaveCount(0);
  await expect(scenePanel.getByText('Transition Pool Factor', { exact: true })).toHaveCount(0);

  await expect(mode.getByRole('radio', { name: 'Selected only', exact: true })).toHaveAttribute('aria-checked', 'true');
  await mode.getByRole('radio', { name: 'Auto labels', exact: true }).click();
  await stability.selectOption({ label: 'Stable' });
  await responsiveness.selectOption({ label: 'Responsive' });

  const maxVisibleInput = scenePanel.getByRole('spinbutton', { name: 'Maximum labels', exact: true });
  const minRadiusInput = scenePanel.getByRole('spinbutton', { name: 'Minimum screen radius', exact: true });
  await maxVisibleInput.fill('37');
  await maxVisibleInput.press('Enter');
  await minRadiusInput.fill('4.5');
  await minRadiusInput.press('Enter');

  await expect.poll(() => page.evaluate(() => {
    const labels = window.__helios.behavior.labels;
    return {
      mode: labels.mode(),
      stability: labels.stability(),
      responsiveness: labels.responsiveness(),
      maxVisible: labels.maxVisible(),
      minScreenRadiusPx: labels.minScreenRadius(),
    };
  })).toEqual({
    mode: 'auto',
    stability: 'stable',
    responsiveness: 'responsive',
    maxVisible: 37,
    minScreenRadiusPx: 4.5,
  });
});
