import { test, expect } from '@playwright/test';

function panelByTitle(page, title) {
  return page.locator('.helios-ui-panel', {
    has: page.locator('.helios-ui-panel__title', { hasText: title }),
  }).first();
}

function rowByTitle(scope, title) {
  return scope.locator(
    `xpath=.//*[contains(@class,"helios-ui-row")][.//*[contains(@class,"helios-ui-label__title") and normalize-space()="${title}"]]`,
  ).first();
}

test('labels UI exposes product presets and behavior-owned limits', async ({ page }) => {
  await page.goto('/?sessionless=1');
  await page.waitForFunction(() => Boolean(window.__helios?.ready && window.__heliosUI));

  const scenePanel = panelByTitle(page, 'Scene');
  await expect(scenePanel).toBeVisible();
  await scenePanel.getByRole('button', { name: 'Labels' }).first().click();

  const mode = scenePanel.locator('select[aria-label="Label Mode"]').first();
  const stability = scenePanel.locator('select[aria-label="Label stability"]').first();
  const responsiveness = scenePanel.locator('select[aria-label="Label responsiveness"]').first();
  await expect(mode).toBeVisible();
  await expect(stability).toBeVisible();
  await expect(responsiveness).toBeVisible();
  await expect(scenePanel.getByText('Use Available Space', { exact: true })).toHaveCount(0);
  await expect(scenePanel.getByText('Motion Hysteresis', { exact: true })).toHaveCount(0);
  await expect(scenePanel.getByText('Transition Pool Factor', { exact: true })).toHaveCount(0);

  await expect(mode).toHaveValue('selected-only');
  await mode.selectOption('auto');
  await stability.selectOption('stable');
  await responsiveness.selectOption('responsive');

  const maxVisibleInput = rowByTitle(scenePanel, 'Max Visible').locator('input[type="number"]').first();
  const minRadiusInput = rowByTitle(scenePanel, 'Min Screen Radius').locator('input[type="number"]').first();
  await maxVisibleInput.fill('37');
  await maxVisibleInput.dispatchEvent('change');
  await minRadiusInput.fill('4.5');
  await minRadiusInput.dispatchEvent('change');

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
