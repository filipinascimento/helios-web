import { test, expect } from '@playwright/test';

test('isolated SVG workload moves, fades, replaces, and measures without graph resources', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/scripts/performance/safari-labels/svg-isolation.html');
  await expect(page.locator('#stage text')).toHaveCount(100);
  await expect(page.locator('canvas')).toHaveCount(0);
  const initial = await page.locator('#stage text').first().getAttribute('transform');
  await page.locator('#stage').hover();
  await page.mouse.wheel(0, -250);
  await expect(page.locator('#stage text').first()).not.toHaveAttribute('transform', initial);
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(page.locator('#stage text').first()).toHaveAttribute('transform', initial);
  await page.evaluate(() => window.__svgIsolation.setTime(6000));
  expect(await page.locator('#stage text').first().getAttribute('transform')).not.toEqual(initial);
  await expect(page.locator('#stage text')).toHaveCount(100);
  const report = await page.evaluate(() => window.__svgIsolation.benchmark({ counts: [100],
    conditions: ['combined', 'hidden', 'empty'], repetitions: 1, duration: 600, warmup: 100 }));
  expect(report.complete).toBe(true);
  expect(report.trials).toHaveLength(3);
  expect(report.trials.every(t => t.valid)).toBe(true);
  expect(report.trials[0].samples.every(s => s.domCount === 100)).toBe(true);
  expect(report.trials[1].samples.every(s => s.domCount === 100)).toBe(true);
  expect(report.trials[2].samples.every(s => s.domCount === 0)).toBe(true);
  await expect(page.locator('#stage text')).toHaveCount(100);
  expect(await page.evaluate(() => Boolean(window.__helios))).toBe(false);
  expect(errors).toEqual([]);
});

test('isolated SVG benchmark rejects hidden-page measurements and restores preview', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/scripts/performance/safari-labels/svg-isolation.html');
  const report = await page.evaluate(async () => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    const report = await window.__svgIsolation.benchmark({ counts: [100], conditions: ['combined'], repetitions: 1, duration: 100, warmup: 20 });
    delete document.hidden;
    return report;
  });
  expect(report.complete).toBe(false);
  expect(report.failure).toContain('Page became hidden');
  await expect(page.getByRole('button', { name: 'Play interaction' })).toBeEnabled();
  await expect(page.locator('#stage text')).toHaveCount(100);
});
