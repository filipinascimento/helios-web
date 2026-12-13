// Open checks of docs/ui/spec/03_controls.md.
import { expect, test } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

test.describe('controls in a view', () => {
  test('controls-segmented-04: after the Mapping view redraws its tab for a choice, the focus is on the selected segment', async ({ page }) => {
    const watch = watchPage(page);
    await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
    await page.waitForFunction(() => window.__ui?.ready === true);
    await page.evaluate(() => window.__ui.create({}, { width: 1000, height: 760 }));
    await page.evaluate(async () => {
      const { lib, helios } = window.__ui;
      // The labels off: the rows below the Visibility choice are made when it first leaves Off.
      helios.labels({ mode: 'off' });
      window.__shell = new lib.HeliosUI({ helios, preset: 'panels', layout: 'desktop', shortcuts: false });
      await window.__shell.ready;
      window.__shell.open('mapping', { tab: 'labels' });
      await window.__shell.panel('mapping').updateComplete;
    });
    await frames(page);
    const panel = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Mapping & style', exact: true }) });
    const group = panel.getByRole('radiogroup', { name: 'Visibility' });
    // What has the focus, and how many rows the tab shows.
    const read = () => page.evaluate(() => {
      const active = document.activeElement;
      const tab = window.__shell.panel('mapping');
      return {
        focused: active?.getAttribute('role') === 'radio' ? active.textContent.trim() : `${active?.localName}`,
        checked: active?.getAttribute('aria-checked') ?? null,
        rows: [...tab.querySelectorAll('.helios-setting-row')].filter((row) => row.checkVisibility()).length > 1 ? 'many' : 'one',
      };
    });
    expect(await read()).toMatchObject({ rows: 'one' });
    await group.getByRole('radio', { checked: true }).focus();
    expect(await read()).toEqual({ focused: 'Off', checked: 'true', rows: 'one' });

    // The keyboard: the next choice makes the rows below, and the focus stays on the chosen segment.
    await page.keyboard.press('ArrowRight');
    await expect.poll(read).toMatchObject({ rows: 'many' });
    await frames(page);
    const first = await read();
    expect(first.checked).toBe('true');
    expect(first.focused).not.toBe('Off');
    await page.keyboard.press('ArrowLeft');
    await expect.poll(read).toMatchObject({ rows: 'one' });
    await frames(page);
    expect(await read()).toEqual({ focused: 'Off', checked: 'true', rows: 'one' });

    // The pointer: the same.
    await group.getByRole('radio', { name: 'Selected only' }).click();
    await expect.poll(read).toMatchObject({ rows: 'many' });
    await frames(page);
    expect(await read()).toEqual({ focused: 'Selected only', checked: 'true', rows: 'many' });
    await group.getByRole('radio', { name: 'Off' }).click();
    await expect.poll(read).toMatchObject({ rows: 'one' });
    await frames(page);
    expect(await read()).toEqual({ focused: 'Off', checked: 'true', rows: 'one' });
    watch.assertClean();
  });
});
