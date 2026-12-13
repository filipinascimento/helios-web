// What the replaced 0.12 Layout panel cases of tests/layoutBehavior.test.js asserted and no other test of the
// new Layout view does. docs/ui/spec/14_compatibility.md, section 13; the view: 12, section 3.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance with the interface over it and the Layout panel open, as tests/ui-views-layout.spec.js opens it.
async function openLayout(page, { width = 1000, height = 760 } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
  await page.evaluate(async () => {
    const { lib, helios } = window.__ui;
    window.__shell = new lib.HeliosUI({ helios, preset: 'panels', layout: 'desktop', shortcuts: false });
    await window.__shell.ready;
    window.__shell.open('layout');
    await window.__shell.panel('layout').updateComplete;
  });
  await frames(page);
  return page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Layout', exact: true }) });
}

async function useLayout(page, type) {
  await page.evaluate((type) => { window.__ui.helios.behavior.layout.type(type); }, type);
  await expect.poll(() => page.evaluate(() => window.__shell.panel('layout').querySelector('.helios-setting')?.controlElement?.value)).toBe(type);
  await frames(page, 4);
}

const runState = (page) => page.evaluate(() => window.__ui.helios.behavior.layout.runState());

test.describe('replaced cases of the 0.12 Layout panel', () => {
  test('layoutBehavior (replaced): choosing "Static (no layout)" for a running layout leaves no layout running', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openLayout(page);
    await useLayout(page, 'gpu-force');
    await page.evaluate(() => { window.__ui.helios.behavior.layout.start(); });
    await expect.poll(() => runState(page)).toBe('running');
    await panel.getByRole('combobox', { name: 'Algorithm' }).selectOption({ label: 'Static (no layout)' });
    await expect.poll(() => page.evaluate(() => window.__ui.helios.behavior.layout.type())).toBe('static');
    await expect.poll(() => runState(page)).not.toBe('running');
    await expect(panel.getByRole('button', { name: 'Run force layout' })).toBeVisible();
    watch.assertClean();
  });

  test('layoutBehavior (replaced): "Pause on input" writes the behavior and its state key, which is no longer at its default', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openLayout(page);
    await useLayout(page, 'gpu-force');
    const key = 'behaviors.layout.pauseOnInteraction';
    const before = await page.evaluate(() => window.__ui.helios.behavior.layout.pauseOnInteraction());
    await page.evaluate(() => { for (const fold of window.__shell.panel('layout').querySelectorAll('.helios-disclosure')) fold.open = true; });
    const toggle = panel.getByRole('switch', { name: 'Pause on input' });
    await expect(toggle).toHaveAttribute('aria-checked', String(before));
    await toggle.click();
    await expect.poll(() => page.evaluate(() => window.__ui.helios.behavior.layout.pauseOnInteraction())).toBe(!before);
    await expect.poll(() => page.evaluate((key) => window.__ui.helios.states.get(key), key)).toBe(!before);
    expect(await page.evaluate((key) => window.__ui.helios.states.status(key).state, key)).not.toBe('default');
    await expect(toggle).toHaveAttribute('aria-checked', String(!before));
    watch.assertClean();
  });

  test('layoutBehavior (replaced): the pause button acts on a primary press only, once per press', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openLayout(page);
    await useLayout(page, 'gpu-force');
    await page.evaluate(() => {
      const layout = window.__ui.helios.behavior.layout;
      window.__stops = [];
      const stop = layout.stop.bind(layout);
      layout.stop = (...args) => { window.__stops.push(args[0] ?? null); return stop(...args); };
      layout.start();
    });
    const monitor = panel.locator('.helios-layout-monitor');
    await expect(monitor).toHaveAttribute('data-state', 'running');
    const pause = monitor.getByRole('button', { name: 'Pause layout' });
    // One primary press is one stop.
    await pause.click();
    await expect(monitor).toHaveAttribute('data-state', 'stopped');
    await frames(page);
    expect(await page.evaluate(() => window.__stops.length)).toBe(1);
    expect(await runState(page)).toBe('stopped');
    // Running again, a press with the middle button (the case of 0.12) does nothing. It comes last: Firefox
    // starts its autoscroll on a middle press, and the press that ends it is not a click.
    await page.evaluate(() => { window.__ui.helios.behavior.layout.start(); });
    await expect(monitor).toHaveAttribute('data-state', 'running');
    await pause.click({ button: 'middle' });
    await frames(page);
    expect(await page.evaluate(() => window.__stops.length)).toBe(1);
    expect(await runState(page)).toBe('running');
    watch.assertClean();
  });

  test('layoutBehavior (replaced): starting and stopping the layout leaves every parameter key at its default and warns about nothing', async ({ page }) => {
    const watch = watchPage(page);
    await openLayout(page);
    await useLayout(page, 'gpu-force');
    const overridden = () => page.evaluate(() => {
      const { helios } = window.__ui;
      return [...window.__shell.panel('layout').querySelectorAll('.helios-setting')]
        .map((row) => row.key)
        .filter((key) => key.includes('.parameters.') && helios.states.status(key).state !== 'default');
    });
    expect(await overridden()).toEqual([]);
    await page.evaluate(() => { window.__ui.helios.behavior.layout.start(); });
    await expect.poll(() => runState(page)).toBe('running');
    await frames(page, 6);
    await page.evaluate(() => { window.__ui.helios.stopLayout('test'); });
    await expect.poll(() => runState(page)).toBe('stopped');
    await frames(page, 4);
    expect(await overridden()).toEqual([]);
    watch.assertClean();
  });
});
