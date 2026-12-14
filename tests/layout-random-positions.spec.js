import { test, expect } from '@playwright/test';

for (const renderer of ['webgpu', 'webgl']) {
  for (const mode of ['3d', '2d']) {
    test(`WS ${renderer} ${mode} position menu applies fresh random coordinates while running and stopped @webgpu`, async ({ page }) => {
      test.setTimeout(60_000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(`/?session=0&renderer=${renderer}`);
      await page.waitForFunction(() => window.__HELIOS_DIAGNOSTICS__?.ready);
      expect(await page.evaluate(() => window.__helios.renderer.device.type)).toBe(renderer === 'webgl' ? 'webgl2' : renderer);
      expect(await page.evaluate(() => window.__HELIOS_SYNTHETIC_DATASET__?.model)).toBe('watts-strogatz');
      await page.evaluate(async mode => {
        const h = window.__helios;
        await h.setMode(mode, { animate: false });
        const read = () => h.network.withBufferAccess(() => Array.from(h.network.getNodeAttributeBuffer('_helios_visuals_position').view));
        window.__positionActions = [];
        const apply = h.setLayoutPositionsFromNodeAttribute;
        h.setLayoutPositionsFromNodeAttribute = function (name, ...args) {
          const before = read();
          const wrote = apply.call(this, name, ...args);
          const after = read();
          const l = h.layout();
          // Queue a real GPU readback before the next force step can move the seed.
          const snapshot = l.positionDelegate.snapshotNodePositions(l._buildDelegateContext());
          window.__positionActions.push({ name, before, after, snapshot });
          return wrote;
        };
      }, mode);
      // The position menu of the 0.12 Layout panel is "Start positions" of the Layout view. The app opens the
      // Workspace panel first, so the Layout panel is opened here; an option is chosen by its label.
      await page.evaluate(async () => {
        await window.__heliosUI.ready;
        window.__heliosUI.open('layout');
      });
      const menu = page.locator('[panel-id="layout"]').getByRole('combobox', { name: 'Start positions' });
      const random = () => menu.locator('option').filter({ hasText: /^Random positions/ }).first().textContent();
      let actionCount = 0;
      for (const running of [true, false]) {
        await page.evaluate(running => {
          const h = window.__helios;
          if (running) h.startLayout(); else h.stopLayout();
        }, running);
        for (let repeat = 0; repeat < 2; repeat++) {
          await menu.selectOption({ label: await random() });
          actionCount++;
          expect(await page.evaluate(() => window.__positionActions.length)).toBe(actionCount);
          const result = await page.evaluate(async () => {
            const action = window.__positionActions.at(-1);
            const gpu = await action.snapshot;
            let changed = 0, maxError = 0, nonzeroZ = 0;
            for (let i = 0; i < action.after.length; i++) {
              if (action.before[i] !== action.after[i]) changed++;
              maxError = Math.max(maxError, Math.abs(action.after[i] - gpu[i]));
              if (i % 3 === 2 && action.after[i] !== 0) nonzeroZ++;
            }
            return { name: action.name, changed, maxError, nonzeroZ, count: action.after.length };
          });
          expect(result.name).toBe('$random');
          expect(result.changed).toBeGreaterThan(result.count * (mode === '3d' ? 0.95 : 0.6));
          expect(result.maxError).toBeLessThan(0.001);
          if (mode === '2d') expect(result.nonzeroZ).toBe(0);
          else expect(result.nonzeroZ).toBeGreaterThan(0);
        }
      }
      expect(errors).toEqual([]);
    });
  }
}
