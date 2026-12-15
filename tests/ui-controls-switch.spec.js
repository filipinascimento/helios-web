import { test, expect } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

test.describe('controls: HeliosControl and HeliosSwitch', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('controls-switch-02: click, Space and Enter each toggle aria-checked and dispatch change once', async ({ page }) => {
    await openGallery(page, { component: 'switch', state: 'off' });
    await page.evaluate(() => {
      window.events = [];
      for (const type of ['input', 'change']) {
        document.addEventListener(type, (event) => window.events.push([type, event.detail.value, event.detail.previous, event.composed && event.bubbles]));
      }
    });
    const control = page.getByRole('switch', { name: 'Show labels' });
    await expect(control).toHaveAttribute('aria-checked', 'false');
    await control.click();
    await expect(control).toHaveAttribute('aria-checked', 'true');
    await control.focus();
    await page.keyboard.press('Space');
    await expect(control).toHaveAttribute('aria-checked', 'false');
    await page.keyboard.press('Enter');
    await expect(control).toHaveAttribute('aria-checked', 'true');
    expect(await page.evaluate(() => window.events)).toEqual([
      ['input', true, undefined, true], ['change', true, false, true],
      ['input', false, undefined, true], ['change', false, true, true],
      ['input', true, undefined, true], ['change', true, false, true],
    ]);
  });

  test('controls-base-03, controls-base-05: echoes are ignored while interacting and uncommitted writes are throttled to a frame', async ({ page }) => {
    await openGallery(page);
    const result = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      class LabNumber extends lib.HeliosControl {
        static tag = 'lab-number';
        static properties = { value: { type: Number, default: 0 }, min: { type: Number }, max: { type: Number }, step: { type: Number } };
        drag(value) { this.commit(value, { final: false }); }
        drop(value) { this.commit(value); }
        press() { this.beginInteraction(); }
        abandon() { this.cancelInteraction(); }
        normalizeValue(value) { return Math.min(this.max ?? Infinity, Math.max(this.min ?? -Infinity, Number(value))); }
      }
      LabNumber.define();
      const settings = new lib.MemorySettings({ 'demo.size': { type: 'number', default: 1, ui: { label: 'Size', min: 0, max: 10, step: 0.5 } } });
      const writes = [];
      const set = settings.set.bind(settings);
      settings.set = (key, value, options) => { writes.push([value, options?.source]); return set(key, value, options); };
      const scope = Object.assign(new lib.HeliosScope(), { settings });
      const element = Object.assign(new LabNumber(), { key: 'demo.size' });
      scope.append(element);
      stage.append(scope);
      await element.updateComplete;
      const events = [];
      element.addEventListener('input', (event) => events.push(['input', event.detail.value]));
      element.addEventListener('change', (event) => events.push(['change', event.detail.value, event.detail.previous, event.detail.key]));
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
      const out = { entry: [element.min, element.max, element.step, element.label, element.defaultValue] };

      // Ten uncommitted values in one frame are one store write.
      for (let value = 2; value <= 6.5; value += 0.5) element.drag(value);
      out.interacting = element.interacting;
      out.writesBeforeFrame = writes.length;
      await frame();
      out.writesAfterFrame = writes.splice(0);
      // An echo and an outside write during the interaction do not move the control.
      set('demo.size', 9, { source: 'api' });
      out.heldDuringDrag = element.value;
      // The final commit writes immediately, and the control then shows the stored value.
      element.drag(7);
      element.drop(8);
      out.finalWrites = writes.splice(0);
      out.afterDrop = [element.value, settings.get('demo.size'), element.interacting, element.status];
      await frame();
      out.noLateWrite = writes.length;
      out.events = events.splice(0);
      // Values are normalized before they are written.
      element.drop(50);
      out.clamped = [element.value, settings.get('demo.size')];
      // An abandoned interaction restores the value from before it.
      element.press();
      element.drag(3);
      await frame();
      element.abandon();
      out.abandoned = [element.value, settings.get('demo.size'), element.interacting];
      // A final commit of the unchanged value is silent.
      events.length = 0;
      writes.length = 0;
      element.drop(10);
      out.silent = [events.length, writes.length];
      return out;
    });
    expect(result.entry).toEqual([0, 10, 0.5, 'Size', 1]);
    expect(result.interacting).toBe(true);
    expect(result.writesBeforeFrame).toBe(0);
    expect(result.writesAfterFrame).toEqual([[6.5, 'ui']]);
    expect(result.heldDuringDrag).toBe(6.5);
    expect(result.finalWrites).toEqual([[8, 'ui']]);
    expect(result.afterDrop).toEqual([8, 8, false, 'changed']);
    expect(result.noLateWrite).toBe(0);
    expect(result.events.filter(([type]) => type === 'change')).toEqual([['change', 8, 1, 'demo.size']]);
    expect(result.events.filter(([type]) => type === 'input').map(([, value]) => value)).toEqual([2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 8]);
    expect(result.clamped).toEqual([10, 10]);
    expect(result.abandoned).toEqual([10, 10, false]);
    expect(result.silent).toEqual([0, 0]);
  });

  test('controls-base-06: a store that applies a change asynchronously makes the control busy, and a failure restores the value', async ({ page }) => {
    await openGallery(page);
    const result = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      const settings = new lib.MemorySettings({ 'demo.dimension': { type: 'boolean', default: false, ui: { label: '3D' } } });
      const set = settings.set.bind(settings);
      let release;
      let fail = false;
      settings.set = (key, value, options) => {
        if (options?.reason === 'rollback') return set(key, value, options);
        return new Promise((resolve, reject) => {
          release = () => {
            if (fail) reject(new Error('The view cannot change.'));
            else { set(key, value, options); resolve(); }
          };
        });
      };
      const scope = Object.assign(new lib.HeliosScope(), { settings });
      const element = Object.assign(new lib.HeliosSwitch(), { key: 'demo.dimension' });
      scope.append(element);
      stage.append(scope);
      await element.updateComplete;
      const out = {};
      const pending = element.commit(true);
      await element.updateComplete;
      out.busy = element.getAttribute('aria-busy');
      element.click();   // ignored while busy
      out.heldValue = element.value;
      release();
      await pending;
      await element.updateComplete;
      out.done = [element.hasAttribute('aria-busy'), element.value, settings.get('demo.dimension')];
      fail = true;
      const failing = element.commit(false);
      release();
      out.error = await failing.then(() => 'none', (error) => error.message);
      await element.updateComplete;
      out.restored = [element.hasAttribute('aria-busy'), element.value, settings.get('demo.dimension')];
      return out;
    });
    expect(result).toEqual({ busy: 'true', heldValue: true, done: [false, true, true], error: 'The view cannot change.', restored: [false, true, true] });
  });

  test('a store that refuses the way back as well: one failure is reported and no rejection is left unhandled', async ({ page }) => {
    await openGallery(page);
    const result = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      const settings = new lib.MemorySettings({ 'demo.dimension': { type: 'boolean', default: false, ui: { label: '3D' } } });
      const writes = [];
      // Every write fails a moment later, the one that goes back too.
      settings.set = (key, value, options) => {
        writes.push([value, options?.reason ?? null]);
        return new Promise((resolve, reject) => { setTimeout(() => reject(new Error('The view cannot change.')), 20); });
      };
      const unhandled = [];
      window.addEventListener('unhandledrejection', (event) => unhandled.push(String(event.reason?.message ?? event.reason)));
      const scope = Object.assign(new lib.HeliosScope(), { settings });
      const element = Object.assign(new lib.HeliosSwitch(), { key: 'demo.dimension' });
      const failures = [];
      element.addEventListener('helios-error', (event) => failures.push(event.detail.error.message));
      scope.append(element);
      stage.append(scope);
      await element.updateComplete;
      // The caller ignores the promise, as a press does.
      element.commit(true);
      await new Promise((resolve) => { setTimeout(resolve, 120); });
      await element.updateComplete;
      return { writes, failures, unhandled, shown: [element.hasAttribute('aria-busy'), element.value, settings.get('demo.dimension')] };
    });
    expect(result).toEqual({
      writes: [[true, null], [false, 'rollback']],
      failures: ['The view cannot change.'],
      unhandled: [],
      shown: [false, false, false],
    });
  });
});
