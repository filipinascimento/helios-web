// Open checks of docs/ui/spec/08_bars_and_tools.md: the example tool of section 3 over a real Helios instance.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const LEGENDS = 'behaviors.legends.enabled';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

test.describe('ui-checks 08: tools', () => {
  test('bars-tool-06: the legends tool of the example toggles the legends, and the Legends switch of the Mapping view follows with its mark', async ({ page }) => {
    const watch = watchPage(page);
    await page.setViewportSize({ width: 1300, height: 860 });
    await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
    await page.waitForFunction(() => window.__ui?.ready === true);
    await page.evaluate(() => window.__ui.create({}, { width: 1200, height: 760 }));
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      const ui = new lib.HeliosUI({ helios, preset: 'studio', shortcuts: false });
      window.__shell = ui;
      await ui.ready;
      // The example of section 3, word for word.
      const key = 'behaviors.legends.enabled';
      ui.tools.register({
        id: 'lab.legends',
        group: 'view',
        order: 25,                                   // after Fit (20), before Layout (30)
        icon: 'legends',
        label: (helios) => helios.states.get(key) ? 'Hide legends' : 'Show legends',
        pressed: (helios) => helios.states.get(key),
        run: (helios) => helios.states.set(key, !helios.states.get(key), { source: 'ui' }),
        watch: [key],
      });
      ui.open('mapping', { tab: 'legends' });
      await ui.panel('mapping').updateComplete;
    });
    await frames(page);
    const toolbar = page.locator('helios-canvas-toolbar');
    const panel = page.locator('helios-panel[panel-id="mapping"]');
    const show = panel.getByRole('switch', { name: 'Show legends' });
    const mark = panel.locator(`.helios-setting[key="${LEGENDS}"] .helios-setting-row__label .helios-setting-mark`);
    const markShown = () => mark.evaluate((element) => element.getAttribute('data-state') !== 'default' && getComputedStyle(element).visibility === 'visible');
    const enabled = () => page.evaluate((key) => [window.__ui.helios.states.get(key), window.__ui.helios.legends().enabled], LEGENDS);

    expect(await enabled()).toEqual([true, true]);
    await expect(show).toHaveAttribute('aria-checked', 'true');
    expect(await markShown()).toBe(false);
    const tool = toolbar.getByRole('button', { name: 'Hide legends', exact: true });
    await expect(tool).toHaveAttribute('aria-pressed', 'true');

    // A press turns the legends off: the tool's name and state change in place, the switch and its mark follow.
    const element = await tool.elementHandle();
    await tool.click();
    expect(await enabled()).toEqual([false, false]);
    const off = toolbar.getByRole('button', { name: 'Show legends', exact: true });
    await expect(off).toHaveAttribute('aria-pressed', 'false');
    expect(await off.evaluate((button, before) => button === before, element)).toBe(true);
    await expect(show).toHaveAttribute('aria-checked', 'false');
    await expect(mark).toHaveAttribute('data-state', 'changed');
    await expect.poll(markShown).toBe(true);

    // A second press turns them on again, and the switch follows.
    await off.click();
    expect(await enabled()).toEqual([true, true]);
    await expect(toolbar.getByRole('button', { name: 'Hide legends', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(show).toHaveAttribute('aria-checked', 'true');
    watch.assertClean();
  });
});
