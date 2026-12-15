// The class names and attributes of 0.12 that the new components keep: docs/ui/spec/14_compatibility.md,
// section 10. compat-css-02: the selector of the heliosweb.io validator and the selectors helios-desktop reads find
// their elements in an interface over a real Helios instance. That the library's own sheets do not select by these
// names is tests/ui-compat-css.test.js.
import { expect, test } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

test.describe('the class names and attributes of 0.12', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 1200, height: 760 });
  });
  test.afterEach(() => watch.assertClean());

  test('compat-css-02: the validator selector and the selectors helios-desktop reads find their elements over a real instance', async ({ page }) => {
    await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
    await page.waitForFunction(() => window.__ui?.ready === true);
    await page.evaluate(() => window.__ui.create({}, { width: 1100, height: 700 }));
    const result = await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      lib.HeliosUI.deprecations = 'throw';
      const ui = new lib.HeliosUI({ helios, preset: 'studio', theme: 'light' });
      window.__lab = { ui };
      await ui.ready;
      ui.open('layout');
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      // The validator of heliosweb.io: every panel answers to .helios-ui-panel[data-panel-id].
      const panels = [...document.querySelectorAll('.helios-ui-panel[data-panel-id]')].map((panel) => panel.getAttribute('data-panel-id'));
      const all = document.querySelectorAll('helios-panel').length;
      // helios-desktop reads the theme from the root of the interface, and the parts of a dialog.
      const root = document.querySelector('.helios-ui[data-theme]');
      const answer = ui.dialogs.confirm({ heading: 'Remove', message: 'Remove the network?' });
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const dialog = document.querySelector('.helios-ui-dialog');
      const parts = ['__title', '__body', '__actions'].map((part) => Boolean(dialog?.querySelector(`.helios-ui-dialog${part}`)));
      dialog.querySelector('.helios-ui-dialog__actions helios-button').click();
      const answered = await answer;
      return { panels, all, root: [root === ui.element, root?.getAttribute('data-theme')], parts, answered };
    });
    expect(result.panels).toContain('layout');
    expect(result.panels).toHaveLength(result.all);
    expect(result.root).toEqual([true, 'light']);
    expect(result.parts).toEqual([true, true, true]);
    expect(result.answered).toBe(false);
  });
});
