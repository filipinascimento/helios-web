// The layout monitor and its trace: docs/ui/spec/10_editors.md, section 8, and
// docs/ui/spec/09_data_and_charts.md, section 10.5.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

const SETTINGS = {
  'lab.repulsion': { type: 'number', default: 1, ui: { label: 'Repulsion', controller: 'slider', min: 0, max: 5, step: 0.01 } },
};

// Defines window.__layout: what the monitor asks of a layout behavior, with a record of what was called.
const LAYOUT = `(options = {}) => {
  const target = new EventTarget();
  const layout = {
    run: options.state ?? 'stopped',
    alpha: 1,
    calls: [],
    listeners: 0,
    temperature: options.temperature !== false,
    runState() { return this.run; },
    start() { this.calls.push('start'); this.run = 'running'; this.say('start'); },
    stop(reason) { this.calls.push('stop:' + reason); this.run = 'stopped'; this.say('stop'); },
    reheat(reason) { this.calls.push('reheat:' + reason); this.alpha = 1; this.say('reheat'); },
    say(reason, more = {}) { target.dispatchEvent(new CustomEvent('change', { detail: { reason, ...more } })); },
    descriptor() {
      this.calls.push('descriptor');
      const bindings = this.temperature ? [{
        key: 'alphaCurrent', label: 'Temp.', type: 'display',
        get: () => this.alpha,
        format: (value) => Number(value).toFixed(4),
        history: { length: 5, sampleMs: 1000, scale: 'log', min: () => 0.001, max: 1 },
      }] : [];
      return { key: this.temperature ? 'gpu-force' : 'jitter', dynamic: true, bindings };
    },
    on(type, handler) {
      this.listeners += 1;
      target.addEventListener(type, handler);
      return () => { this.listeners -= 1; target.removeEventListener(type, handler); };
    },
  };
  return layout;
}`;

const inGroup = (options = '{}') => `({ lib, el, settings }) => {
  const layout = window.__layout = (${LAYOUT})(${options});
  const ui = new lib.SettingsBuilder({ settings, owner: 'lab' });
  return ui.group('Position nodes', ui.setting('lab.repulsion'), el(lib.HeliosLayoutMonitor, { id: 'monitor', layout }));
}`;

test.describe('layout monitor', () => {
  test('edit-monitor-01: the state and the name stand in the label column, the buttons and the trace in the control column, and the reading under a number field, at any width', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, inGroup(`{ state: 'running' }`), { settings: SETTINGS, width: 322 });
    await frames(page);
    const edges = () => page.evaluate(() => {
      const span = (element) => {
        const rect = element.getBoundingClientRect();
        return [Math.round(rect.left), Math.round(rect.right)];
      };
      const find = (selector) => span(document.querySelector(selector));
      return {
        label: find('.helios-setting-row__label'),
        slider: find('.helios-value-control .helios-slider'),
        number: find('.helios-value-control .helios-number-field'),
        state: find('.helios-layout-monitor__state'),
        buttons: find('.helios-layout-monitor__buttons'),
        name: find('.helios-layout-monitor__name'),
        trace: find('.helios-trace__chart'),
        reading: find('.helios-trace__reading'),
      };
    });
    const aligned = async () => {
      const at = await edges();
      expect(at.state, 'the state stands in the label column').toEqual(at.label);
      expect(at.name, 'Temperature stands in the label column').toEqual(at.label);
      expect(at.buttons[0], 'the buttons start where the controls start').toBe(at.slider[0]);
      expect(at.trace, 'the trace spans the width of a slider').toEqual(at.slider);
      expect(at.reading, 'the reading stands under the number fields').toEqual(at.number);
      return at;
    };
    const docked = await aligned();
    await page.evaluate(() => { window.__ui.frame.style.inlineSize = '390px'; });
    await frames(page);
    await aligned();
    await page.evaluate(() => { window.__ui.frame.style.inlineSize = '600px'; });
    await frames(page);
    const wide = await aligned();
    const width = ([left, right]) => right - left;
    expect(width(wide.trace)).toBeGreaterThan(width(docked.trace) + 100);
    expect(width(wide.reading)).toBe(width(docked.reading));
    // The dot, the word and the buttons: their sizes.
    expect(await page.evaluate(() => {
      const box = (selector) => { const rect = document.querySelector(selector).getBoundingClientRect(); return [Math.round(rect.width), Math.round(rect.height)]; };
      return { dot: box('.helios-layout-monitor__dot'), button: box('.helios-layout-monitor__buttons .helios-icon-button'), chart: box('.helios-trace__chart')[1] };
    })).toEqual({ dot: [6, 6], button: [29, 25], chart: 21 });
    watch.assertClean();
  });

  test('the tooltip of the run button follows its name when the keyboard presses it', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, inGroup(), { settings: SETTINGS, width: 322 });
    const monitor = page.locator('#monitor');
    const tooltip = page.getByRole('tooltip');
    // The focus arrives with the keyboard: from a button before the monitor.
    await page.evaluate(() => {
      const before = document.createElement('button');
      before.id = 'before';
      before.textContent = 'before';
      // Out of the flow: nothing moves, and the page does not scroll when the focus leaves it.
      before.style.cssText = 'position: fixed; inset-block-end: 4px; inset-inline-end: 4px;';
      document.getElementById('monitor').before(before);
      before.focus();
    });
    await page.keyboard.press('Tab');
    await expect(monitor.getByRole('button', { name: 'Run layout' })).toBeFocused();
    await expect(tooltip).toHaveText('Run layout');
    await page.keyboard.press('Enter');
    await expect(monitor.getByRole('button', { name: 'Pause layout' })).toBeFocused();
    await expect(tooltip).toHaveText('Pause layout');
    await expect(tooltip).toHaveCount(1);
    await page.keyboard.press('Enter');
    await expect(monitor.getByRole('button', { name: 'Run layout' })).toBeFocused();
    await expect(tooltip).toHaveText('Run layout');
    watch.assertClean();
  });

  test('edit-monitor-02: a press shows the new state and icon at once; run reheats and starts, pause stops, reheat starts a stopped layout; what the layout says is followed', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, inGroup(), { settings: SETTINGS, width: 322 });
    const monitor = page.locator('#monitor');
    const read = () => page.evaluate(() => {
      const monitor = document.getElementById('monitor');
      const [run, reheat] = monitor.querySelectorAll('.helios-icon-button');
      return { state: monitor.dataset.state, word: monitor.querySelector('.helios-layout-monitor__word').textContent, run: [run.icon, run.label], reheat: [reheat.icon, reheat.label], value: monitor.state };
    });
    expect(await read()).toEqual({ state: 'stopped', word: 'Paused', run: ['play', 'Run layout'], reheat: ['reheat', 'Reheat layout'], value: 'stopped' });
    // The state is a status: a change of it is read out. The reading of the trace is not.
    await expect(monitor.locator('.helios-layout-monitor__state')).toHaveAttribute('role', 'status');
    await expect(monitor.locator('.helios-layout-monitor__state')).toHaveText('Paused');
    await expect(monitor.locator('.helios-trace__reading')).toHaveAttribute('aria-live', 'off');
    // The press and what is shown, in one task.
    expect(await page.evaluate(() => {
      const monitor = document.getElementById('monitor');
      monitor.querySelector('.helios-icon-button').click();
      return [monitor.dataset.state, monitor.querySelector('.helios-layout-monitor__word').textContent, monitor.querySelector('.helios-icon-button').icon, window.__layout.calls.filter((call) => call !== 'descriptor')];
    })).toEqual(['running', 'Running', 'pause', ['reheat:ui:layout', 'start']]);
    await expect(monitor.getByRole('button', { name: 'Pause layout' })).toBeVisible();
    await monitor.getByRole('button', { name: 'Pause layout' }).click();
    expect(await read()).toMatchObject({ state: 'stopped', word: 'Paused', run: ['play', 'Run layout'] });
    expect(await page.evaluate(() => window.__layout.calls.filter((call) => call !== 'descriptor').slice(2))).toEqual(['stop:ui:layout']);
    // Reheat starts a stopped layout, and only heats a running one.
    await monitor.getByRole('button', { name: 'Reheat layout' }).click();
    expect(await read()).toMatchObject({ state: 'running', word: 'Running' });
    await monitor.getByRole('button', { name: 'Reheat layout' }).click();
    expect(await page.evaluate(() => window.__layout.calls.filter((call) => call !== 'descriptor').slice(3))).toEqual(['reheat:ui:layout', 'start', 'reheat:ui:layout']);
    // The layout came to rest, and was stopped by something else.
    await page.evaluate(() => { window.__layout.run = 'idle'; window.__layout.say('layout-changed'); });
    expect(await read()).toMatchObject({ state: 'idle', word: 'Idle', run: ['pause', 'Pause layout'] });
    await page.evaluate(() => { window.__layout.run = 'stopped'; window.__layout.say('layout-stop'); });
    expect(await read()).toMatchObject({ state: 'stopped', word: 'Paused', run: ['play', 'Run layout'] });
    // The reason is the host's to give; toggle and reheat are methods too.
    expect(await page.evaluate(() => {
      const monitor = document.getElementById('monitor');
      const from = window.__layout.calls.length;
      monitor.reason = 'lab:panel';
      monitor.toggle();
      monitor.toggle();
      monitor.reheat();
      return window.__layout.calls.slice(from).filter((call) => call !== 'descriptor');
    })).toEqual(['reheat:lab:panel', 'start', 'stop:lab:panel', 'reheat:lab:panel', 'start']);
    // A change of a parameter does not ask for the descriptor again; another layout does.
    expect(await page.evaluate(() => {
      const layout = window.__layout;
      const count = () => layout.calls.filter((call) => call === 'descriptor').length;
      const before = count();
      layout.say('parameter', { key: 'repulsion' });
      layout.say('parameters', { keys: ['repulsion'] });
      const afterParameters = count();
      layout.say('type');
      return [afterParameters - before, count() - afterParameters];
    })).toEqual([0, 1]);
    watch.assertClean();
  });

  test('edit-monitor-03: the trace takes a sample when the time has passed while the layout runs, and none while it is stopped', async ({ page }) => {
    const watch = watchPage(page);
    await page.clock.install();
    await mountCustom(page, inGroup(`{ state: 'running' }`), { settings: SETTINGS, width: 322 });
    const samples = () => page.evaluate(() => document.getElementById('monitor').traceElement.samples.length);
    const watching = () => page.evaluate(() => document.getElementById('monitor').traceElement.watching);
    await expect.poll(watching).toBe(true);
    // The first sample is taken when the trace is given what to read.
    expect(await samples()).toBe(1);
    await expect(page.locator('.helios-trace__reading')).toHaveText('1.0000');
    await page.evaluate(() => { window.__layout.alpha = 0.5; });
    await page.clock.runFor(900);
    expect(await samples()).toBe(1);
    await page.clock.runFor(400);
    expect(await samples()).toBe(2);
    await expect(page.locator('.helios-trace__reading')).toHaveText('0.5000');
    // The samples that are kept: five, as the binding says.
    for (let step = 0; step < 6; step += 1) await page.clock.runFor(1200);
    expect(await samples()).toBe(5);
    // Stopped: no sample, however long.
    await page.evaluate(() => { window.__layout.stop('test'); });
    const stopped = await samples();
    await page.clock.runFor(5000);
    expect(await samples()).toBe(stopped);
    expect(await page.evaluate(() => document.getElementById('monitor').traceElement.paused)).toBe(true);
    // Running again: samples again, after the ones it had.
    await page.evaluate(() => { window.__layout.alpha = 0.25; window.__layout.start(); });
    expect(await samples()).toBe(5);
    await page.clock.runFor(1600);
    expect(await samples()).toBe(5);
    expect(await page.evaluate(() => document.getElementById('monitor').traceElement.samples.at(-1))).toBe(0.25);
    expect(await page.evaluate(() => document.getElementById('monitor').traceElement.paused)).toBe(false);
    // Another algorithm with the same quantity starts a trace of its own.
    await page.evaluate(() => { window.__layout.descriptor = () => ({ key: 'd3force3d', dynamic: true, bindings: [{ key: 'alphaCurrent', type: 'display', get: () => 0.75 }] }); window.__layout.say('type'); });
    expect(await page.evaluate(() => document.getElementById('monitor').traceElement.samples)).toEqual([0.75]);
    await expect(page.locator('.helios-trace__reading')).toHaveText('0.75');
    watch.assertClean();
  });

  test('edit-monitor-04: a layout without a temperature shows the first line only; a layout that gets one shows the trace', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, inGroup(`{ state: 'running', temperature: false }`), { settings: SETTINGS, width: 322 });
    const monitor = page.locator('#monitor');
    await expect(monitor.getByText('Running')).toBeVisible();
    await expect(monitor.getByText('Temperature')).toBeHidden();
    await expect(monitor.locator('.helios-trace')).toBeHidden();
    expect(await page.evaluate(() => document.getElementById('monitor').traceElement.samples)).toEqual([]);
    await page.evaluate(() => { window.__layout.temperature = true; window.__layout.say('type'); });
    await expect(monitor.getByText('Temperature')).toBeVisible();
    await expect(monitor.getByRole('img', { name: 'Recent layout temperature' })).toBeVisible();
    await expect(page.locator('.helios-trace__reading')).toHaveText('1.0000');
    // Another quantity of the descriptor, by its key.
    await page.evaluate(() => { document.getElementById('monitor').quantity = 'energy'; });
    await expect(monitor.getByText('Temperature')).toBeHidden();
    watch.assertClean();
  });

  test('edit-monitor-05: removing the monitor ends its timer and what it listened to, and leaves the layout running; without a layout the buttons are off', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, inGroup(`{ state: 'running' }`), { settings: SETTINGS, width: 322 });
    await expect.poll(() => page.evaluate(() => document.getElementById('monitor').traceElement.watching)).toBe(true);
    expect(await page.evaluate(() => window.__layout.listeners)).toBe(1);
    expect(await page.evaluate(() => {
      const monitor = document.getElementById('monitor');
      const trace = monitor.traceElement;
      window.__monitor = monitor;
      monitor.remove();
      return { watching: trace.watching, listeners: window.__layout.listeners, state: window.__layout.runState(), calls: window.__layout.calls.filter((call) => call.startsWith('stop')) };
    })).toEqual({ watching: false, listeners: 0, state: 'running', calls: [] });
    // Back in the page it follows again.
    await page.evaluate(() => { document.querySelector('.helios-setting-group').append(window.__monitor); });
    await expect.poll(() => page.evaluate(() => [window.__layout.listeners, window.__monitor.traceElement.watching])).toEqual([1, true]);
    // No layout: nothing to run.
    await page.evaluate(() => { window.__monitor.layout = null; });
    await expect(page.locator('#monitor').getByRole('button', { name: 'Run layout' })).toBeDisabled();
    await expect(page.locator('#monitor').getByRole('button', { name: 'Reheat layout' })).toBeDisabled();
    expect(await page.evaluate(() => [window.__layout.listeners, window.__monitor.state])).toEqual([0, 'stopped']);
    watch.assertClean();
  });
});

test.describe('trace', () => {
  test('a trace draws its samples in a box of 120 by 24, shows the newest as its reading, and keeps the last ones', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, ({ lib, el }) => {
      window.__values = [8, 4, 2, 1];
      return el(lib.HeliosTrace, { id: 'trace', paused: true, length: 3, read: () => window.__values.shift() });
    }, { width: 220 });
    const trace = page.locator('#trace');
    const read = () => page.evaluate(() => {
      const trace = document.getElementById('trace');
      const dot = trace.querySelector('.helios-trace__dot');
      return {
        samples: trace.samples,
        points: trace.querySelector('.helios-trace__line').getAttribute('points'),
        dot: [dot.getAttribute('x1'), dot.getAttribute('y1')],
        reading: trace.querySelector('.helios-trace__reading').value,
        box: trace.querySelector('.helios-trace__chart').getAttribute('viewBox'),
      };
    });
    // The first sample is taken when the trace has what to read.
    expect(await read()).toEqual({ samples: [8], points: '119,22', dot: ['119', '22'], reading: '8', box: '0 0 120 24' });
    await expect(trace.getByRole('img', { name: 'Recent layout temperature' })).toBeVisible();
    expect(await page.evaluate(() => { const trace = document.getElementById('trace'); return [trace.sample(), trace.sample(), trace.sample()]; })).toEqual([true, true, true]);
    expect(await read()).toMatchObject({ samples: [4, 2, 1], points: '1,2 60,15.33 119,22', dot: ['119', '22'], reading: '1' });
    // Nothing more to read: no sample.
    expect(await page.evaluate(() => document.getElementById('trace').sample())).toBe(false);
    // Bounds, a scale and a format change what is drawn, not what is kept.
    await page.evaluate(() => {
      const trace = document.getElementById('trace');
      Object.assign(trace, { scale: 'log', min: 0.01, max: 100, format: (value) => `${value.toFixed(1)} K`, label: 'Recent heat' });
    });
    await expect(trace.getByRole('img', { name: 'Recent heat' })).toBeVisible();
    expect(await read()).toMatchObject({ samples: [4, 2, 1], points: '1,8.99 60,10.49 119,12', reading: '1.0 K' });
    await page.evaluate(() => { document.getElementById('trace').clear(); });
    expect(await read()).toMatchObject({ samples: [], points: '', reading: '' });
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.helios-trace__dot')).display)).toBe('none');
    watch.assertClean();
  });

  test('a trace samples only while it can be seen and is not paused: no timer outside the viewport', async ({ page }) => {
    const watch = watchPage(page);
    await page.clock.install();
    await mountCustom(page, ({ lib, el }) => {
      window.__reads = 0;
      return el('div', {},
        el(lib.HeliosTrace, { id: 'trace', sampleMs: 400, read: () => { window.__reads += 1; return window.__reads; } }),
        el('div', { id: 'spacer', style: { blockSize: '3000px' } }));
    }, { width: 220 });
    const state = () => page.evaluate(() => [document.getElementById('trace').watching, document.getElementById('trace').samples.length]);
    await expect.poll(async () => (await state())[0]).toBe(true);
    await page.clock.runFor(450);
    await page.clock.runFor(450);
    expect((await state())[1]).toBe(3);
    // Paused: the timer runs and takes nothing.
    await page.evaluate(() => { document.getElementById('trace').paused = true; });
    await page.clock.runFor(2000);
    expect(await state()).toEqual([true, 3]);
    await page.evaluate(() => { document.getElementById('trace').paused = false; });
    await page.clock.runFor(450);
    expect((await state())[1]).toBe(4);
    // Out of the viewport: no timer.
    await page.evaluate(() => { document.getElementById('spacer').scrollIntoView({ block: 'end' }); });
    await expect.poll(async () => (await state())[0]).toBe(false);
    await page.clock.runFor(3000);
    expect(await state()).toEqual([false, 4]);
    await page.evaluate(() => { document.getElementById('trace').scrollIntoView(); });
    await expect.poll(async () => (await state())[0]).toBe(true);
    await page.clock.runFor(450);
    expect((await state())[1]).toBe(5);
    // Out of the page: no timer.
    await page.evaluate(() => { window.__trace = document.getElementById('trace'); window.__trace.remove(); });
    expect(await page.evaluate(() => window.__trace.watching)).toBe(false);
    watch.assertClean();
  });
});
