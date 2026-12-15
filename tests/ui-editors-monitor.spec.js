// The layout monitor and its trace: docs/ui/spec/10_editors.md, section 8, and
// docs/ui/spec/09_data_and_charts.md, section 10.5.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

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
