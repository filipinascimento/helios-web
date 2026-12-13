import { test, expect } from '@playwright/test';

function formatBrowserErrors(errors) {
  return errors.map((e) => {
    if (!e) return 'Unknown error';
    const message = String(e.message ?? e);
    const stack = e.stack ? `\n${e.stack}` : '';
    return `${message}${stack}`;
  }).join('\n\n');
}

// Collects every uncaught error and every console.error of the page; warnings and info are kept for debugging.
function collectErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => {
    errors.push(error);
  });
  page.on('console', (msg) => {
    // Fail on console.error; keep warnings/info for normal debugging.
    if (msg.type() !== 'error') return;
    errors.push(new Error(`console.error: ${msg.text()}`));
  });
  return errors;
}

async function expectNoErrors(errors, testInfo) {
  if (errors.length) {
    await testInfo.attach('browser-errors', {
      body: formatBrowserErrors(errors),
      contentType: 'text/plain',
    });
  }
  expect(errors, formatBrowserErrors(errors)).toHaveLength(0);
}

test.describe('ui boot', () => {
  test('docs main app boots without errors', async ({ page }, testInfo) => {
    const errors = collectErrors(page);

    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=2000&debugPanel=1&interface=studio');

    await page.waitForFunction(() => Boolean(window.__helios && window.__helios.ready));
    await page.waitForFunction(() => Boolean(window.__heliosUI));
    await page.evaluate(() => window.__heliosUI.ready);

    // Sanity check that the interface is there: the rail offers the panels.
    const rail = page.locator('helios-navigation-rail');
    await expect(rail).toBeVisible();
    const panelCount = await rail.getByRole('button', { name: 'Analyze' }).count();
    expect(panelCount).toBeGreaterThan(0);
    // The 0.12 Metrics and Camera panels started collapsed: the panel and the section that hold them start closed.
    // (The 0.12 Debug panel is the Diagnostics fold of the Workspace panel, which the start arrangement opens.)
    expect(await page.evaluate(() => ['analyze', 'camera'].map((id) => window.__heliosUI.isOpen(id))))
      .toEqual([false, false]);

    await expectNoErrors(errors, testInfo);
  });

  test('the demo fixture boots the studio without errors', async ({ page }, testInfo) => {
    const errors = collectErrors(page);

    await page.goto('/tests/fixtures/demo.html?renderer=webgl&interface=studio&size=1300x800');

    await page.waitForFunction(() => {
      const diag = window.__HELIOS_DIAGNOSTICS__;
      return Boolean(diag && (diag.ready || diag.error));
    });
    expect(await page.evaluate(() => window.__HELIOS_DIAGNOSTICS__.error ?? null)).toBeNull();
    await page.waitForFunction(() => Boolean(window.__heliosUI));
    await page.evaluate(() => window.__heliosUI.ready);

    const rail = page.locator('helios-navigation-rail');
    await expect(rail).toBeVisible();
    expect(await rail.getByRole('button', { name: 'Analyze' }).count()).toBeGreaterThan(0);

    await expectNoErrors(errors, testInfo);
  });
});
