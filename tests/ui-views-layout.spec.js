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
  test('the panel has the title, the tab and the groups of the specification, and the id of the mockup opens it', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openLayout(page, { id: 'motion' });
    await expect(panel).toBeVisible();
    expect(await page.evaluate(() => {
      const { lib } = window.__ui;
      const spec = window.__shell.panels.get('layout');
      const panel = window.__shell.panel('layout');
      return {
        spec: [spec.name, spec.group, spec.icon, spec.width, Object.keys(spec.tabs ?? {}), spec.requires, spec.view === lib.HeliosLayoutView],
        view: [panel.viewInstance.localName, panel.viewInstance instanceof lib.HeliosView],
        open: window.__shell.arrangement.openKeys(),
        builtin: lib.BUILTIN_VIEWS.includes(lib.HeliosLayoutView),
        groups: lib.LAYOUT_GROUPS,
      };
    })).toEqual({
      spec: ['Layout', 'View', 'layout', 322, ['layout'], ['network'], true],
      view: ['helios-layout-view', true],
      open: ['layout'],
      builtin: true,
      groups: ['forces', 'temperature', 'solver', 'components'],
    });
    // A static layout: the algorithm, its start positions and the button that starts the force layout.
    expect(await groups(page)).toEqual([['position', 'Position nodes', [['Algorithm', 'layoutType', 'helios-select']]]]);
    expect(await chosen(page, 'Algorithm')).toBe('static');
    expect(await panel.getByRole('combobox', { name: 'Algorithm' }).locator('option').allTextContents())
      .toEqual(['Force (worker)', 'Force (GPU/WebGL2)', 'D3 Force 3D (worker)', 'Jitter (worker)', 'Static (no layout)']);
    expect(await panel.getByRole('combobox', { name: 'Start positions' }).locator('option').allTextContents())
      .toEqual(await page.evaluate(() => window.__ui.helios.behavior.layout.positionAttributeChoices().map((choice) => choice.label)));
    await expect(panel.getByRole('button', { name: 'Run force layout' })).toBeVisible();
    await expect(panel.locator('.helios-layout-monitor')).toHaveCount(0);
    // The button starts where the group starts, as wide as its text.
    expect(await page.evaluate(() => {
      const panel = window.__shell.panel('layout');
      const button = panel.querySelector('.helios-setting-row .helios-button').getBoundingClientRect();
      const label = panel.querySelector('.helios-setting-row__label').getBoundingClientRect();
      const select = panel.querySelector('.helios-select').getBoundingClientRect();
      return [Math.round(button.left - label.left), button.right < select.right - 40];
    })).toEqual([0, true]);
    watch.assertClean();
  });

  test('views-layout-01: with a static layout the tab shows "Run force layout"; pressing it starts the GPU force layout and the monitor replaces the button', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openLayout(page);
    expect((await engine(page))[0]).toBe('static');
    await panel.getByRole('button', { name: 'Run force layout' }).click();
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

  test('views-layout-02: the state, the buttons and the temperature of the monitor follow the engine, whoever started or stopped the layout', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openLayout(page);
    await useLayout(page, 'gpu-force');
    const monitor = panel.locator('.helios-layout-monitor');
    await page.evaluate(() => { window.__ui.helios.behavior.layout.start(); });
    await expect(monitor).toHaveAttribute('data-state', 'running');
    // Stopped from code.
    await page.evaluate(() => { window.__ui.helios.stopLayout('test'); });
    await expect(monitor).toHaveAttribute('data-state', 'stopped');
    await expect(monitor.locator('.helios-layout-monitor__state')).toHaveText('Paused');
    await expect(monitor.getByRole('button', { name: 'Run layout' })).toBeVisible();
    // Started by the tool of the canvas toolbar.
    await page.evaluate(async () => { await window.__shell.element.commands.run('view.layout-toggle'); });
    await expect(monitor).toHaveAttribute('data-state', 'running');
    await expect(monitor.getByRole('button', { name: 'Pause layout' })).toBeVisible();
    // The buttons of the monitor: pause, run, reheat.
    await monitor.getByRole('button', { name: 'Pause layout' }).click();
    expect(await engine(page)).toEqual(['gpu-force', 'stopped']);
    await expect(monitor).toHaveAttribute('data-state', 'stopped');
    const cooled = await page.evaluate(() => {
      const layout = window.__ui.helios.behavior.layout;
      return layout.parameter('alphaCurrent');
    });
    await monitor.getByRole('button', { name: 'Reheat layout' }).click();
    expect(await engine(page)).toEqual(['gpu-force', 'running']);
    expect(await page.evaluate(() => window.__ui.helios.behavior.layout.parameter('alphaCurrent'))).toBeGreaterThanOrEqual(cooled);
    await expect(monitor).toHaveAttribute('data-state', 'running');
    // The temperature falls while it runs, and the reading follows it.
    const reading = async () => Number(await monitor.locator('.helios-trace__reading').textContent());
    const first = await reading();
    await expect.poll(reading, { timeout: 15000 }).toBeLessThan(first);
    expect(await page.evaluate(() => window.__shell.panel('layout').querySelector('.helios-trace').samples.length)).toBeGreaterThan(1);
    // A layout without a temperature has the first line only.
    await useLayout(page, 'worker:force3d');
    await expect(panel.locator('.helios-layout-monitor')).toHaveAttribute('data-state', 'running');
    await expect(panel.locator('.helios-layout-monitor').getByText('Temperature')).toBeHidden();
    // Closing the panel leaves the layout running.
    await page.evaluate(() => { window.__shell.close('layout'); });
    await frames(page, 4);
    expect(await engine(page)).toEqual(['worker:force3d', 'running']);
    watch.assertClean();
  });

  test('views-layout-03: every binding of the descriptor of every built-in layout has exactly one row, in a group; the temperature is the monitor', async ({ page }) => {
    const watch = watchPage(page);
    await openLayout(page);
    const choices = await page.evaluate(() => window.__ui.helios.behavior.layout.choices().map((choice) => choice.value));
    expect(choices).toEqual(['worker:force3d', 'gpu-force', 'd3force3d', 'worker:jitter', 'static']);
    const controls = { boolean: 'helios-switch', select: 'helios-select', number: 'helios-value-control' };
    for (const type of choices) {
      await useLayout(page, type);
      const seen = await page.evaluate(() => {
        const layout = window.__ui.helios.behavior.layout;
        const panel = window.__shell.panel('layout');
        const descriptor = layout.descriptor();
        const rows = [...panel.querySelectorAll('.helios-setting')].filter((row) => row.key.startsWith('behaviors.layout.parameters.'));
        return {
          dynamic: descriptor.dynamic === true,
          bindings: descriptor.bindings.map((binding) => [binding.key, binding.type, binding.label, binding.group ?? null]),
          rows: rows.map((row) => [row.key.replace('behaviors.layout.parameters.', ''), row.controlElement?.localName ?? 'none', row.labelText, row.closest('.helios-setting-group')?.resolvedGroupId ?? null]),
          monitor: panel.querySelector('.helios-layout-monitor') !== null,
          temperature: panel.querySelector('.helios-layout-monitor__line[data-line="temperature"]')?.hidden === false,
          button: [...panel.querySelectorAll('.helios-button')].some((button) => button.label === 'Run force layout'),
          interaction: [...panel.querySelectorAll('.helios-setting')].filter((row) => row.key === 'behaviors.layout.pauseOnInteraction').map((row) => [row.labelText, row.controlElement?.localName, row.closest('.helios-setting-group')?.resolvedGroupId]),
          groups: [...panel.querySelectorAll('.helios-setting-group')].map((group) => group.resolvedGroupId),
        };
      });
      const shown = seen.bindings.filter(([key, kind]) => !(key === 'alphaCurrent' && kind === 'display'));
      // One row per binding, in the order of the descriptor within its group.
      expect(seen.rows.map(([key]) => key).sort(), type).toEqual(shown.map(([key]) => key).sort());
      for (const [key, control, label, group] of seen.rows) {
        const [, kind, name, named] = shown.find(([candidate]) => candidate === key);
        expect([key, control, label], type).toEqual([key, controls[kind], name]);
        // Every binding of a built-in layout names its group, and stands in it.
        expect(['forces', 'temperature', 'solver', 'components'], `${type}: ${key}`).toContain(named);
        expect(group, `${type}: ${key}`).toBe(named);
      }
      // A layout that runs by itself has the monitor and the fold "While interacting"; a static one the button.
      expect([seen.monitor, seen.button], type).toEqual([seen.dynamic, !seen.dynamic]);
      expect(seen.temperature, type).toBe(seen.bindings.some(([key, kind]) => key === 'alphaCurrent' && kind === 'display'));
      expect(seen.interaction, type).toEqual(seen.dynamic ? [['Pause on input', 'helios-switch', 'interaction']] : []);
      expect(seen.groups[0], type).toBe('position');
    }
    // The groups of the GPU force layout, as the labels of its bindings place them.
    await useLayout(page, 'gpu-force');
    expect((await groups(page)).map(([id, heading, rows]) => [id, heading, rows.map(([label]) => label)])).toEqual([
      ['position', 'Position nodes', ['Algorithm']],
      ['forces', 'Forces', ['Output scale', 'Link distance', 'Repulsion', 'Attraction', 'Gravity']],
      ['temperature', '', ['Velocity retention', 'Stop at min temp', 'Temp. decay', 'Temp. target', 'Temp. min']],
      ['solver', '', ['Neighbors / node', 'Rotation damping', 'Scheduling', 'Chunks', 'Repulsion samples', 'Sample churn', 'Normalize by', 'Eta', 'Max step', 'Min distance']],
      ['components', '', ['Components', 'Halo strength', 'Halo radius']],
      ['interaction', '', ['Pause on input']],
    ]);
    expect(await page.evaluate(() => [...window.__shell.panel('layout').querySelectorAll('.helios-disclosure')].map((fold) => [fold.heading, fold.name])))
      .toEqual([['Temperature & convergence', 'layout.temperature'], ['Solver & sampling', 'layout.solver'], ['Disconnected components', 'layout.components'], ['While interacting', 'layout.interaction']]);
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

  test('the start positions are applied when they are chosen', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openLayout(page);
    const start = panel.getByRole('combobox', { name: 'Start positions' });
    // The first positions the renderer has, read where the network keeps them.
    const positions = () => page.evaluate(() => {
      const { helios } = window.__ui;
      return helios.network.withBufferAccess(() => {
        const { view } = helios.network.getNodeAttributeBuffer('_helios_visuals_position');
        return Array.from(view.subarray(0, 18), (value) => Math.round(value * 100) / 100).join();
      });
    });
    const before = await positions();
    const random = () => page.evaluate(() => window.__ui.helios.behavior.layout.positionAttributeChoices().find((choice) => choice.value === '$random').label);
    await start.selectOption({ label: await random() });
    await expect.poll(() => page.evaluate(() => window.__ui.helios.behavior.layout.positionAttribute())).toBe('$random');
    await expect.poll(positions).not.toBe(before);
    // The applied positions are the current ones: the select shows "Current positions" again, and the same
    // choice gives other random positions.
    await expect(start.locator('option:checked')).toHaveText('Current positions');
    const first = await positions();
    await start.selectOption({ label: await random() });
    await expect.poll(positions).not.toBe(first);
    await expect(start.locator('option:checked')).toHaveText('Current positions');
    watch.assertClean();
  });

  test('a subclass places a binding in another group, draws a binding its own way, and replaces the built-in panel', async ({ page }) => {
    const watch = watchPage(page);
    await openLayout(page);
    await page.evaluate(async () => {
      const { lib } = window.__ui;
      class LabLayoutView extends lib.HeliosLayoutView {
        static tag = 'lab-layout-view';

        groupOfBinding(binding) {
          return binding.key === 'damping' ? 'forces' : super.groupOfBinding(binding);
        }

        renderBinding(ui, binding, context) {
          if (binding.key === 'kGravity') return ui.row('Pull to the centre', ui.note('fixed'));
          if (binding.key === 'eta') return null;
          return super.renderBinding(ui, binding, context);
        }
      }
      window.__shell.close('layout');
      window.__shell.panels.set(LabLayoutView);
      window.__ui.helios.behavior.layout.type('gpu-force');
      window.__shell.open('layout');
      await window.__shell.panel('layout').updateComplete;
    });
    await frames(page, 6);
    const drawn = await groups(page);
    expect(await page.evaluate(() => window.__shell.panel('layout').viewInstance.localName)).toBe('lab-layout-view');
    expect(drawn.find(([id]) => id === 'forces')[2].map(([label]) => label)).toEqual(['Output scale', 'Link distance', 'Repulsion', 'Attraction', 'Velocity retention']);
    expect(drawn.find(([id]) => id === 'temperature')[2].map(([label]) => label)).not.toContain('Velocity retention');
    expect(drawn.find(([id]) => id === 'solver')[2].map(([label]) => label)).not.toContain('Eta');
    await expect(page.locator('.helios-panel').getByText('Pull to the centre')).toBeVisible();
    // The rule on the labels, and a binding that names its group.
    expect(await page.evaluate(() => {
      const view = window.__shell.panel('layout').viewInstance;
      const of = (binding) => Object.getPrototypeOf(Object.getPrototypeOf(view)).groupOfBinding.call(view, binding);
      return [
        of({ key: 'a', label: 'Gravity' }), of({ key: 'b', label: 'Link distance' }), of({ key: 'c', label: 'Temp. decay' }), of({ key: 'd', label: 'Velocity retention' }),
        of({ key: 'e', label: 'Halo radius' }), of({ key: 'f', label: 'Components' }), of({ key: 'g', label: 'Theta' }), of({ key: 'h' }),
        of({ key: 'i', label: 'Theta', group: 'forces' }), of({ key: 'j', label: 'Gravity', group: 'components' }), of({ key: 'k', label: 'Gravity', group: 'elsewhere' }),
      ];
    })).toEqual(['forces', 'forces', 'temperature', 'temperature', 'components', 'components', 'solver', 'solver', 'forces', 'components', 'forces']);
    watch.assertClean();
  });
});
