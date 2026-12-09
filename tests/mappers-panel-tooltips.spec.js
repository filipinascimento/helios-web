import { test, expect } from '@playwright/test';

async function waitForDiagnostics(page) {
  await page.waitForFunction(() => {
    const diag = window.__HELIOS_DIAGNOSTICS__;
    return diag && diag.ready;
  });
  return page.evaluate(() => window.__HELIOS_DIAGNOSTICS__);
}

async function ensureMappersPanelVisible(page) {
  const panel = page.locator('.helios-ui-panel[data-panel-id="helios-ui-mappers"]').first();
  if (await panel.isVisible()) return panel;
  await page.evaluate(() => {
    const behavior = window.__helios?.behavior?.interface;
    behavior?.openControlsSurface?.();
    behavior?.activateControl?.('helios-ui-mappers');
  });
  await expect(panel).toBeVisible();
  return panel;
}

test.describe('mappers panel', () => {
  test('shows tooltips for editor labels', async ({ page }) => {
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&nodes=50&mappers=1');
    const diagnostics = await waitForDiagnostics(page);
    expect(diagnostics.ready).toBe(true);
    await ensureMappersPanelVisible(page);

    const typeLabel = page.locator('.helios-ui-label__title', { hasText: 'Type' }).first();
    await expect(typeLabel).toBeVisible();

    await typeLabel.hover();

    const tooltips = page.locator('.helios-ui-tooltip[data-open="true"]');
    await expect(tooltips.first()).toBeVisible();
    await expect(tooltips.first()).toContainText('Select the compatible mapper type');
  });
});

test('mapper target icons share one row and show their names on hover and focus', async ({ page }) => {
  await page.goto('/?dataset=edge-styles&renderer=webgl&mode=2d&layout=none&session=0');
  await waitForDiagnostics(page);
  const panel = await ensureMappersPanelVisible(page);
  const bar = panel.locator('.helios-ui-tabs__bar').first();
  const channel = bar.getByRole('combobox', { name: 'Visual channel' });
  const buttons = bar.getByRole('button');
  for (const name of ['Nodes', 'Edges', 'Labels', 'Density']) {
    const button = bar.getByRole('button', { name, exact: true });
    await expect(button.locator('svg')).toBeVisible();
    await button.hover();
    const tooltip = page.getByRole('tooltip').filter({ hasText: new RegExp('^' + name + '$') });
    await expect(tooltip).toBeVisible();
    const tip = await tooltip.boundingBox();
    const icon = await button.boundingBox();
    expect(tip.y).toBeGreaterThanOrEqual(0);
    expect(tip.y + tip.height).toBeLessThanOrEqual(icon.y);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    if (name === 'Density') await expect(channel).toBeHidden();
  }

  const labels = bar.getByRole('button', { name: 'Labels' });
  await page.mouse.move(0, 0);
  await bar.getByRole('button', { name: 'Edges' }).focus();
  await page.keyboard.press('Tab');
  await expect(labels).toBeFocused();
  await expect(page.getByRole('tooltip').filter({ hasText: /^Labels$/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await channel.selectOption('outlineColor');
  const rects = await buttons.evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().y));
  expect(new Set(rects).size).toBe(1);
  const last = await buttons.last().boundingBox();
  const select = await channel.boundingBox();
  const panelRect = await panel.boundingBox();
  expect(last.x + last.width).toBeLessThanOrEqual(select.x);
  expect(select.y + select.height / 2).toBeGreaterThan(last.y);
  expect(select.y + select.height / 2).toBeLessThan(last.y + last.height);
  expect(select.x + select.width).toBeLessThanOrEqual(panelRect.x + panelRect.width);
});
