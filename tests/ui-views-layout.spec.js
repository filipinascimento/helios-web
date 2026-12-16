// The Layout view: docs/ui/spec/12_views_appearance_and_output.md, section 3.
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance with the interface over it and the Layout panel open. The interface is `window.__shell`.
async function openLayout(page, { mode = '2d', id = 'layout', width = 1000, height = 760 } = {}) {
  await page.goto(`/tests/fixtures/ui-engine.html?renderer=webgl&mode=${mode}`);
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(([width, height]) => window.__ui.create({}, { width, height }), [width, height]);
  await page.evaluate(async ([id]) => {
    const { lib, helios } = window.__ui;
    window.__shell = new lib.HeliosUI({ helios, preset: 'panels', layout: 'desktop', shortcuts: false });
    await window.__shell.ready;
    window.__shell.open(id);
    await window.__shell.panel('layout').updateComplete;
  }, [id]);
  await frames(page);
  return page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Layout', exact: true }) });
}

// The groups of the panel: [id, heading, [[label, key without the prefix, control]]].
const groups = (page) => page.evaluate(() => [...window.__shell.panel('layout').querySelectorAll('.helios-setting-group')]
  .map((group) => [group.resolvedGroupId, group.heading, [...group.querySelectorAll('.helios-setting')]
    .map((row) => [row.labelText, row.key.replace('behaviors.layout.', ''), row.controlElement?.localName ?? 'none'])]));

// The algorithm, as the engine has it, and whether it runs.
const engine = (page) => page.evaluate(() => {
  const layout = window.__ui.helios.behavior.layout;
  return [layout.type(), layout.runState()];
});

const state = (page, key) => page.evaluate((key) => window.__ui.helios.states.get(key), key);

// The value the select of a row holds, by the label of the row.
const chosen = (page, label) => page.evaluate((label) => [...window.__shell.panel('layout').querySelectorAll('.helios-setting')]
  .find((row) => row.labelText === label)?.controlElement?.value ?? null, label);

// Sets the algorithm from code, and waits until the panel shows its rows.
async function useLayout(page, type) {
  await page.evaluate((type) => { window.__ui.helios.behavior.layout.type(type); }, type);
  await expect.poll(() => page.evaluate(() => window.__shell.panel('layout').querySelector('.helios-setting')?.controlElement?.value)).toBe(type);
  await frames(page, 4);
}

test.describe('layout view', () => {

  test('views-layout-01: with a static layout the tab shows "Run force layout"; pressing it starts the GPU force layout and the monitor replaces the button', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openLayout(page);
    expect((await engine(page))[0]).toBe('static');
    const run = panel.getByRole('button', { name: 'Run force layout' });
    const startBox = await panel.getByRole('combobox', { name: 'Start positions' }).boundingBox();
    const runBox = await run.boundingBox();
    expect(runBox.x).toBeCloseTo(startBox.x, 0);
    expect(runBox.width).toBeCloseTo(startBox.width, 0);
    await run.click();
    await expect(panel.locator('.helios-layout-monitor')).toHaveAttribute('data-state', 'running');
    await expect(panel.getByRole('button', { name: 'Run force layout' })).toHaveCount(0);
    expect(await engine(page)).toEqual(['gpu-force', 'running']);
    expect(await state(page, 'behaviors.layout.layoutType')).toBe('gpu-force');
    await expect.poll(() => chosen(page, 'Algorithm')).toBe('gpu-force');
    // The monitor: the state, the two buttons, and the temperature with its trace.
    const monitor = panel.locator('.helios-layout-monitor');
    await expect(monitor.locator('.helios-layout-monitor__state')).toHaveText('Running');
    await expect(monitor.getByRole('button', { name: 'Pause layout' })).toBeVisible();
    await expect(monitor.getByRole('button', { name: 'Reheat layout' })).toBeVisible();
    await expect(monitor.getByText('Temperature')).toBeVisible();
    await expect(monitor.locator('.helios-trace polyline[points]')).toBeAttached();
    await expect(monitor.locator('.helios-trace__reading')).toHaveText(/^\d\.\d{4}$/);
    // Its lines stand in the columns of the rows below (the port of layout-monitor.mjs).
    expect(await page.evaluate(() => {
      const panel = window.__shell.panel('layout');
      const span = (element) => { const rect = element.getBoundingClientRect(); return [Math.round(rect.left), Math.round(rect.right)]; };
      const find = (selector) => span(panel.querySelector(selector));
      const row = [...panel.querySelectorAll('.helios-setting')].find((setting) => setting.controlElement?.localName === 'helios-value-control');
      const at = {
        label: span(row.querySelector('.helios-setting-row__label')),
        slider: span(row.querySelector('.helios-slider')),
        number: span(row.querySelector('.helios-number-field')),
        state: find('.helios-layout-monitor__state'),
        buttons: find('.helios-layout-monitor__buttons'),
        name: find('.helios-layout-monitor__name'),
        trace: find('.helios-trace__chart'),
        reading: find('.helios-trace__reading'),
      };
      return {
        state: at.state.join() === at.label.join(),
        name: at.name.join() === at.label.join(),
        buttons: at.buttons[0] === at.slider[0],
        trace: at.trace.join() === at.slider.join(),
        reading: at.reading.join() === at.number.join(),
      };
    })).toEqual({ state: true, name: true, buttons: true, trace: true, reading: true });
    watch.assertClean();
  });

  test('a running layout follows each slider input before the pointer is released', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openLayout(page);
    const key = 'behaviors.layout.parameters.kGravity';
    for (const type of ['gpu-force', 'worker:force3d']) {
      await useLayout(page, type);
      await page.evaluate(() => { window.__ui.helios.behavior.layout.start(); });
      const row = panel.locator(`helios-setting[key="${key}"]`);
      const slider = row.locator('.helios-slider');
      await slider.scrollIntoViewIfNeeded();
      await row.locator('helios-value-control').evaluate((control) => {
        const h = window.__ui.helios;
        window.__drag = [];
        control.addEventListener('input', ({ detail }) => {
          window.__drag.push([detail.value, h.states.get(control.key), h.behavior.layout.parameter('kGravity')]);
        });
      });
      const { x, y, width, height } = await slider.boundingBox();
      await page.mouse.move(x + width * 0.25, y + height / 2);
      await page.mouse.down();
      await page.mouse.move(x + width * 0.75, y + height / 2, { steps: 6 });
      const samples = await page.evaluate(() => window.__drag);
      await page.mouse.up();
      expect(samples.length).toBeGreaterThan(1);
      for (const [value, stored, applied] of samples) expect([stored, applied]).toEqual([value, value]);
      await frames(page);
      expect(await state(page, key)).toBe(samples.at(-1)[0]);
    }
    watch.assertClean();
  });

  test('views-layout-04: changing "Repulsion" changes the parameter of the layout and its state key, which is kept; a parameter changed from code shows in its row, and no row is made again', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openLayout(page);
    await useLayout(page, 'gpu-force');
    const key = 'behaviors.layout.parameters.kRepulsion';
    const field = panel.getByRole('spinbutton', { name: 'Repulsion' });
    await expect(field).toBeVisible();
    const before = await page.evaluate(() => window.__ui.helios.behavior.layout.parameter('kRepulsion'));
    expect(await state(page, key)).toBe(before);
    await page.evaluate(() => {
      const panel = window.__shell.panel('layout');
      window.__rows = [...panel.querySelectorAll('.helios-setting')];
      window.__monitor = panel.querySelector('.helios-layout-monitor');
    });
    await field.fill('2.5');
    await field.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__ui.helios.behavior.layout.parameter('kRepulsion'))).toBe(2.5);
    expect(await state(page, key)).toBe(2.5);
    // What a session keeps: the key is no longer at its default.
    expect(await page.evaluate((key) => window.__ui.helios.states.status(key).state, key)).not.toBe('default');
    // From code: the row follows.
    await page.evaluate(() => { window.__ui.helios.behavior.layout.parameter('kRepulsion', 0.75); });
    await expect(field).toHaveValue('0.75');
    await page.evaluate(() => { window.__ui.helios.behavior.layout.parameters({ kGravity: 0.01, kAttraction: 0.3 }); });
    await expect(panel.getByRole('spinbutton', { name: 'Gravity' })).toHaveValue('0.01');
    await expect(panel.getByRole('spinbutton', { name: 'Attraction' })).toHaveValue('0.3');
    await expect(panel.getByRole('switch', { name: 'Pause on input' })).toBeVisible();
    await expect(panel.getByRole('switch', { name: 'Stop at min temp' })).toBeHidden();
    // A switch and a select of the descriptor.
    await page.evaluate(() => { for (const fold of window.__shell.panel('layout').querySelectorAll('.helios-disclosure')) fold.open = true; });
    await panel.getByRole('switch', { name: 'Stop at min temp' }).click();
    const stop = await page.evaluate(() => window.__ui.helios.behavior.layout.parameter('autoStopAtAlphaMin'));
    expect(await state(page, 'behaviors.layout.parameters.autoStopAtAlphaMin')).toBe(stop);
    await expect(panel.getByRole('switch', { name: 'Stop at min temp' })).toHaveAttribute('aria-checked', String(stop));
    const scheduling = panel.getByRole('combobox', { name: 'Scheduling' });
    const other = await scheduling.locator('option').evaluateAll((options) => options.find((option) => !option.selected).textContent);
    await scheduling.selectOption({ label: other });
    await expect.poll(async () => String(await page.evaluate(() => window.__ui.helios.behavior.layout.parameter('layoutScheduling')))).toBe(String(await chosen(page, 'Scheduling')));
    expect(await page.evaluate(() => {
      const binding = window.__ui.helios.behavior.layout.descriptor().bindings.find((entry) => entry.key === 'layoutScheduling');
      return (binding.options ?? []).map((option) => String(option.label ?? option.value ?? option));
    })).toContain(other);
    // A parameter that may be zero keeps its zero: the field takes the limits of the value, the slider its own range.
    const target = panel.getByRole('spinbutton', { name: 'Temp. target' });
    expect(await page.evaluate(() => {
      const row = [...window.__shell.panel('layout').querySelectorAll('.helios-setting')].find((setting) => setting.key.endsWith('.alphaTarget'));
      const control = row.controlElement;
      return [control.value, control.min, control.max, control.softMin, control.softMax, control.scale];
    })).toEqual([0, 0, 1, 0.000001, 1, 'log']);
    await target.fill('0.2');
    await target.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__ui.helios.behavior.layout.parameter('alphaTarget'))).toBe(0.2);
    await target.fill('0');
    await target.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__ui.helios.behavior.layout.parameter('alphaTarget'))).toBe(0);
    // "Pause on input" is the key of the behavior.
    const pause = panel.getByRole('switch', { name: 'Pause on input' });
    const paused = await state(page, 'behaviors.layout.pauseOnInteraction');
    await pause.click();
    await expect.poll(() => page.evaluate(() => window.__ui.helios.behavior.layout.pauseOnInteraction())).toBe(!paused);
    await frames(page, 4);
    // Nothing was drawn again: the rows and the monitor are the elements they were.
    expect(await page.evaluate(() => {
      const panel = window.__shell.panel('layout');
      const rows = [...panel.querySelectorAll('.helios-setting')];
      return [rows.length === window.__rows.length && rows.every((row, index) => row === window.__rows[index]), panel.querySelector('.helios-layout-monitor') === window.__monitor];
    })).toEqual([true, true]);
    watch.assertClean();
  });

  test('views-layout-05: another algorithm shows the rows of its descriptor, keeps the focus on the Algorithm select, and leaves a running layout running', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openLayout(page);
    await useLayout(page, 'gpu-force');
    await page.evaluate(() => { window.__ui.helios.behavior.layout.start(); });
    expect(await engine(page)).toEqual(['gpu-force', 'running']);
    const algorithm = panel.getByRole('combobox', { name: 'Algorithm' });
    await algorithm.focus();
    await algorithm.selectOption({ label: 'D3 Force 3D (worker)' });
    await expect(panel.getByRole('spinbutton', { name: 'Force strength' })).toBeVisible();
    await frames(page, 4);
    expect(await engine(page)).toEqual(['d3force3d', 'running']);
    expect((await groups(page)).map(([id, , rows]) => [id, rows.map(([label]) => label)])).toEqual([
      ['position', ['Algorithm']],
      ['forces', ['Force strength', 'Gravity', 'Link distance']],
      ['temperature', ['Stop at min temp', 'Temp. decay', 'Temp. target', 'Temp. min']],
      ['solver', ['Force ratio', 'Repulsion exp.', 'Attraction exp.', 'Viscosity', 'Collision', 'Collision radius', 'Normalize by', 'Recenter']],
      ['interaction', ['Pause on input']],
    ]);
    await expect(algorithm).toBeFocused();
    expect(await chosen(page, 'Algorithm')).toBe('d3force3d');
    await expect(panel.locator('.helios-layout-monitor')).toHaveAttribute('data-state', 'running');
    // The rows show what the bindings of the new descriptor return.
    expect(await page.evaluate(() => {
      const layout = window.__ui.helios.behavior.layout;
      const panel = window.__shell.panel('layout');
      return [...panel.querySelectorAll('.helios-setting')].filter((row) => row.key.includes('.parameters.'))
        .every((row) => String(row.controlElement.value) === String(layout.parameter(row.key.split('.').pop())));
    })).toBe(true);
    // To a static layout and back with the keyboard: the button, then the monitor, and the focus stays.
    await algorithm.selectOption({ label: 'Static (no layout)' });
    await expect(panel.getByRole('button', { name: 'Run force layout' })).toBeVisible();
    await expect(algorithm).toBeFocused();
    expect((await groups(page)).map(([id]) => id)).toEqual(['position']);
    await algorithm.selectOption({ label: 'Jitter (worker)' });
    await expect(panel.locator('.helios-layout-monitor')).toBeVisible();
    await expect(algorithm).toBeFocused();
    expect((await groups(page)).map(([id, , rows]) => [id, rows.map(([label]) => label)])).toEqual([['position', ['Algorithm']], ['forces', ['Jitter']], ['interaction', ['Pause on input']]]);
    watch.assertClean();
  });
});
