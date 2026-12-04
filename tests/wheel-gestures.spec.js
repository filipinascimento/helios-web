import { test, expect } from '@playwright/test';
import { exerciseTrackpadZoom } from './helpers/trackpadZoom.js';

async function waitForReady(page) {
  await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__ != null);
  const diag = await page.evaluate(() => window.__HELIOS_DIAGNOSTICS__);
  expect(diag?.ready, diag?.error ?? 'fixture did not become ready').toBe(true);
}

test.describe('wheel gestures', () => {
  for (const mode of ['2d', '3d']) {
    test(`wheel and trackpad pinch compose on the ${mode} camera`, async ({ page }) => {
      await page.goto(`/tests/fixtures/wheel-gestures.html?mode=${mode}`);
      await waitForReady(page);
      await page.locator('canvas.helios-layer-canvas3d').scrollIntoViewIfNeeded();
      const result = await page.evaluate(exerciseTrackpadZoom);
      expect(result.mode).toBe(mode);
      expect(result.wheel).toBeCloseTo(Math.exp(0.12), 8);
      expect(result.afterWheelReversal).toBeCloseTo(1, 8);
      expect(result.gesture).toBeCloseTo(1.5, 8);
      expect(result.afterPinchReversal).toBeCloseTo(1, 8);
      expect(result.anchorDrift).toBeLessThan(0.001);
      expect(result.consumed.every(Boolean)).toBe(true);
      expect(result.pageMoved).toBe(false);
    });
  }

  test('suppresses wheel bubbling by default', async ({ page }) => {
    await page.goto('/tests/fixtures/wheel-gestures.html?suppress=1&renderer=webgl');
    await waitForReady(page);

    const root = page.locator('.helios-root');
    const canvas = page.locator('canvas.helios-layer-canvas3d');
    await expect(root).toBeVisible();
    await expect(root).toHaveCSS('overscroll-behavior', 'none');
    await expect(root).toHaveCSS('touch-action', 'none');
    await expect(canvas).toHaveCSS('touch-action', 'none');

    await page.evaluate(() => {
      const canvas = document.querySelector('canvas.helios-layer-canvas3d');
      if (!canvas) throw new Error('missing helios canvas');
      canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 240, bubbles: true, cancelable: true }));
    });

    const bubbled = await page.evaluate(() => window.__wheelBubbled);
    expect(bubbled).toBe(0);
  });

  test('can opt out and allow wheel bubbling', async ({ page }) => {
    await page.goto('/tests/fixtures/wheel-gestures.html?suppress=0&renderer=webgl');
    await waitForReady(page);

    const root = page.locator('.helios-root');
    const canvas = page.locator('canvas.helios-layer-canvas3d');
    await expect(root).toHaveCSS('touch-action', 'auto');
    await expect(canvas).toHaveCSS('touch-action', 'auto');

    await page.evaluate(() => {
      const canvas = document.querySelector('canvas.helios-layer-canvas3d');
      if (!canvas) throw new Error('missing helios canvas');
      canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 240, bubbles: true, cancelable: true }));
    });

    const bubbled = await page.evaluate(() => window.__wheelBubbled);
    expect(bubbled).toBeGreaterThan(0);
  });
});
