import { expect, test } from '@playwright/test';

for (const renderer of ['webgl', 'webgpu']) {
  for (const mode of ['2d', '3d']) {
    test(`${renderer === 'webgpu' ? '@webgpu ' : ''}${mode} self-loop drawing and picking follow edits and the appearance switch`, async ({ page }) => {
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`/?dataset=parallel-edges&loops=1&mode=${mode}&session=0&renderer=${renderer}`);
      await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready && !window.__helios._pendingFrameNetwork);
      const control = page.locator('[aria-label="Show self-loops"]');
      await expect(control).toBeChecked();
      await control.evaluate(input => input.click());
      expect(await page.evaluate(() => window.__helios.edgeSelfLoops())).toBe(false);
      await control.evaluate(input => input.click());
      expect(await page.evaluate(() => window.__helios.behavior.appearance.serialize().options.edgeStyle.selfLoops)).toBe(true);
      const result = await page.evaluate(async () => {
        const { probeSelfLoops } = await import('/tests/fixtures/self-loop-probe.js');
        return probeSelfLoops();
      });
      expect(errors).toEqual([]);
      expect(result.backend).toBe(renderer === 'webgl' ? 'webgl2' : 'webgpu');
      expect(result.ranked).toMatchObject({ mode: 'ranked', ids: [8, 9], missed: 0 });
      expect(result.filtered).toMatchObject({ mode: 'ranked', ids: [9], missed: 0 });
      expect(result.solid).toMatchObject({ mode: 'single', ids: [9], missed: 0 });
      expect(result.solid.ink).toBeGreaterThan(result.single.ink);
      expect(result.hiddenHits).toEqual([-1, -1]);
      expect(result.single).toMatchObject({ mode: 'single', ids: [9], missed: 0 });
      for (const row of [result.off, result.empty]) expect(row).toMatchObject({ mode: '', ink: 0, ids: [] });
    });
  }
}
