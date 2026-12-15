// Open checks of docs/ui/spec/01_architecture.md that run in a browser.
import { expect, test } from '@playwright/test';
import { resetByMark, watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance of the engine fixture, with the options of the engine.
async function engine(page, { mode = '2d', width = 1100, height = 700, options = {} } = {}) {
  await page.goto(`/tests/fixtures/ui-engine.html?renderer=webgl&mode=${mode}`);
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([options, width, height]) => window.__ui.create(options, { width, height }), [options, width, height]);
}

// The interface over the instance: `window.__shell`.
async function shell(page, options = {}) {
  await page.evaluate(async (options) => {
    const { lib, helios } = window.__ui;
    window.__shell = new lib.HeliosUI({ helios, shortcuts: false, ...options });
    await window.__shell.ready;
  }, options);
  await frames(page);
}

test.describe('architecture: definition, packaging and lifetime', () => {
  test.describe.configure({ timeout: 90000 });

  test('core-settings-07, controls-modeswitch-05: the 2D/3D button of the canvas toolbar moves the thumb and the mark of the Dimension switch in the Scene view', async ({ page }) => {
    const watch = watchPage(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await engine(page, { width: 1300, height: 800 });
    await shell(page, { preset: 'studio', layout: 'desktop' });
    await page.evaluate(async () => {
      window.__shell.open('scene');
      await window.__shell.panel('scene').updateComplete;
    });
    await frames(page);
    const panel = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Scene & effects' }) });
    const dimension = panel.getByRole('switch', { name: /^Dimension/ });
    await expect(dimension).toHaveCount(1);
    // Where the thumb lies in the switch, and the mark of its row.
    const shown = () => dimension.evaluate((control) => {
      const thumb = control.querySelector('.helios-mode-switch__thumb').getBoundingClientRect();
      const box = control.getBoundingClientRect();
      const mark = control.closest('.helios-setting-row')?.querySelector('.helios-setting-mark') ?? null;
      return {
        checked: control.getAttribute('aria-checked'),
        thumb: thumb.left - box.left < box.width / 4 ? 'start' : 'end',
        mark: mark && getComputedStyle(mark).visibility === 'visible' ? mark.getAttribute('data-state') : 'hidden',
      };
    });
    const toolbar = page.locator('helios-canvas-toolbar');
    const choose = async (from, to) => {
      await toolbar.getByRole('button', { name: `Dimension: ${from}`, exact: true }).click();
      await page.getByRole('menuitemradio', { name: to, exact: true }).click();
      await expect(toolbar.getByRole('button', { name: `Dimension: ${to}`, exact: true })).toBeVisible();
      await expect.poll(() => page.evaluate(() => window.__ui.helios.mode())).toBe(to.toLowerCase());
    };
    expect(await shown()).toEqual({ checked: 'false', thumb: 'start', mark: 'hidden' });
    await choose('2D', '3D');
    await expect.poll(shown).toEqual({ checked: 'true', thumb: 'end', mark: 'changed' });
    // A dimension that was chosen and taken back is still a choice: the mark stays until it is reset, as the
    // engine counts an override (the mockup compared the value with the default, and hid the mark here).
    await choose('3D', '2D');
    await expect.poll(shown).toEqual({ checked: 'false', thumb: 'start', mark: 'changed' });
    const mark = panel.locator('.helios-setting-row', { has: page.getByRole('switch', { name: /^Dimension/ }) }).locator('.helios-setting-mark');
    await resetByMark(mark);
    await expect.poll(shown).toEqual({ checked: 'false', thumb: 'start', mark: 'hidden' });
    expect(await page.evaluate(() => [window.__ui.helios.mode(), window.__ui.helios.states.status('scene.dimension').state])).toEqual(['2d', 'default']);
    // From 3D the mark returns to the default the way a choice is made: the toolbar follows, and the mark hides.
    await choose('2D', '3D');
    await expect.poll(shown).toEqual({ checked: 'true', thumb: 'end', mark: 'changed' });
    await resetByMark(mark);
    await expect(toolbar.getByRole('button', { name: 'Dimension: 2D', exact: true })).toBeVisible();
    await expect.poll(shown).toEqual({ checked: 'false', thumb: 'start', mark: 'hidden' });
    expect(await page.evaluate(() => [window.__ui.helios.mode(), window.__ui.helios.states.status('scene.dimension').state])).toEqual(['2d', 'default']);
    watch.assertClean();
  });
});
