import { test, expect } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

test.describe('controls: HeliosControl and HeliosSwitch', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('controls-switch-01: the track is 35 by 20 in both modes and the target is 36 high in touch mode', async ({ page }) => {
    for (const size of ['pointer', 'touch']) {
      await openGallery(page, { component: 'switch', state: 'on', size });
      const box = await page.evaluate(() => {
        const element = window.__ui.element;
        const track = element.querySelector('.helios-switch__track').getBoundingClientRect();
        const thumb = element.querySelector('.helios-switch__thumb').getBoundingClientRect();
        return { track: [track.width, track.height], thumb: [thumb.width, thumb.height], host: element.getBoundingClientRect().height, offset: thumb.left - track.left };
      });
      expect(box.track).toEqual([35, 20]);
      expect(box.thumb).toEqual([12, 12]);
      expect(box.offset).toBe(1 + 18);   // border, then the on margin
      if (size === 'touch') expect(box.host).toBeGreaterThanOrEqual(36);
      else expect(box.host).toBe(26);
    }
  });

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

  test('controls-base-02: assigning value from code dispatches nothing', async ({ page }) => {
    await openGallery(page, { component: 'switch', state: 'off' });
    const events = await page.evaluate(async () => {
      const seen = [];
      const element = window.__ui.element;
      element.addEventListener('input', () => seen.push('input'));
      element.addEventListener('change', () => seen.push('change'));
      element.value = true;
      await element.updateComplete;
      return { seen, checked: element.getAttribute('aria-checked') };
    });
    expect(events).toEqual({ seen: [], checked: 'true' });
  });

  test('controls-switch-03, controls-base-04: bound, toggling writes the key and an outside write updates the switch', async ({ page }) => {
    await openGallery(page, { component: 'switch', state: 'bound' });
    const control = page.getByRole('switch', { name: 'Shaded' });
    await expect(control).toHaveAttribute('data-state', 'default');
    await control.click();
    expect(await page.evaluate(() => window.__ui.settings.get('demo.shaded'))).toBe(true);
    await expect(control).toHaveAttribute('data-state', 'changed');
    await page.evaluate(() => window.__ui.settings.set('demo.shaded', false, { source: 'api' }));
    await expect(control).toHaveAttribute('aria-checked', 'false');
    await page.evaluate(() => window.__ui.settings.set('demo.shaded', true, { source: 'api' }));
    await expect(control).toHaveAttribute('aria-checked', 'true');
    await page.evaluate(() => window.__ui.element.reset());
    await expect(control).toHaveAttribute('aria-checked', 'false');
    await expect(control).toHaveAttribute('data-state', 'default');
  });

  test('controls-base-08: metadata comes from the entry and a value set on the element wins', async ({ page }) => {
    await openGallery(page, { component: 'switch', state: 'bound' });
    const result = await page.evaluate(async () => {
      const { lib, scope, element } = window.__ui;
      const own = Object.assign(new lib.HeliosSwitch(), { key: 'demo.shaded', label: 'My own name' });
      scope.append(own);
      await own.updateComplete;
      const html = document.createElement('div');
      html.innerHTML = `<${lib.HeliosSwitch.definedTag} key="demo.labels" label="From markup"></${lib.HeliosSwitch.definedTag}>`;
      const fromMarkup = html.firstElementChild;
      scope.append(fromMarkup);
      await fromMarkup.updateComplete;
      // Changing the key takes the new entry's label, since the host never set one.
      element.key = 'demo.labels';
      await element.updateComplete;
      return {
        fromEntry: element.getAttribute('aria-label'), own: own.getAttribute('aria-label'), markup: fromMarkup.getAttribute('aria-label'),
        value: element.value, defaultValue: element.defaultValue, markupValue: fromMarkup.value,
      };
    });
    expect(result).toEqual({ fromEntry: 'Show labels', own: 'My own name', markup: 'From markup', value: true, defaultValue: true, markupValue: true });
  });

  test('controls-base-07: a key with no entry disables the control, names it by the key and warns once', async ({ page }) => {
    await openGallery(page, { component: 'switch', state: 'missing' });
    const control = page.getByRole('switch', { name: 'demo.nothing' });
    await expect(control).toHaveAttribute('aria-disabled', 'true');
    await control.click({ force: true });
    await expect(control).toHaveAttribute('aria-checked', 'false');
    await page.evaluate(async () => {
      const { lib, scope } = window.__ui;
      const again = Object.assign(new lib.HeliosSwitch(), { key: 'demo.nothing' });
      scope.append(again);
      await again.updateComplete;
    });
    expect(watch.warnings.filter((text) => text.includes('demo.nothing'))).toHaveLength(1);
  });

  test('controls-base-09: unbound, reset restores defaultValue and the status returns to default', async ({ page }) => {
    await openGallery(page, { component: 'switch', state: 'off' });
    const result = await page.evaluate(async () => {
      const element = window.__ui.element;
      element.defaultValue = false;
      await element.updateComplete;
      const out = [element.status];
      element.click();
      await element.updateComplete;
      out.push(element.status, element.dataset.state);
      element.reset();
      await element.updateComplete;
      out.push(element.status, element.value, element.dataset.state);
      return out;
    });
    expect(result).toEqual(['default', 'changed', 'changed', 'default', false, 'default']);
  });

  test('controls-base-10: disabled leaves the tab order and blocks commit; read only and busy block commit', async ({ page }) => {
    await openGallery(page, { component: 'switch', state: 'disabled' });
    const control = page.getByRole('switch', { name: 'Show labels' });
    await expect(control).toHaveAttribute('aria-disabled', 'true');
    expect(await page.evaluate(() => window.__ui.element.tabIndex)).toBe(-1);
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => document.activeElement === window.__ui.element)).toBe(false);
    await control.click({ force: true });
    await expect(control).toHaveAttribute('aria-checked', 'true');
    const opacity = await page.evaluate(() => [getComputedStyle(window.__ui.element).opacity, getComputedStyle(window.__ui.element).getPropertyValue('--helios-ui-disabled-opacity').trim()]);
    expect(opacity[0]).toBe(opacity[1]);
    const states = await page.evaluate(async () => {
      const element = window.__ui.element;
      element.disabled = false;
      element.readOnly = true;
      await element.updateComplete;
      element.click();
      const readOnly = [element.value, element.getAttribute('aria-readonly'), element.tabIndex];
      element.readOnly = false;
      element.busy = true;
      await element.updateComplete;
      element.click();
      const busy = [element.value, element.getAttribute('aria-busy')];
      element.busy = false;
      await element.updateComplete;
      element.click();
      return { readOnly, busy, after: element.value };
    });
    expect(states).toEqual({ readOnly: [true, 'true', 0], busy: [true, 'true'], after: false });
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

  test('controls-switch-04: under reduced motion the thumb has no transition', async ({ page }) => {
    await openGallery(page, { component: 'switch', state: 'on' });
    const duration = () => page.evaluate(() => getComputedStyle(window.__ui.element.querySelector('.helios-switch__thumb')).transitionDuration);
    await page.emulateMedia({ reducedMotion: 'no-preference', colorScheme: 'dark' });
    expect(await duration()).not.toBe('0s');
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });
    expect(await duration()).toBe('0s');
  });

  test('controls-switch: colours come from tokens in every theme, and the text shows only when given', async ({ page }) => {
    const seen = new Set();
    for (const theme of ['dark', 'light', 'high-contrast']) {
      await openGallery(page, { component: 'switch', state: 'text', theme });
      await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });   // read colours, not transitions
      const colors = await page.evaluate(async () => {
        const element = window.__ui.element;
        const track = element.querySelector('.helios-switch__track');
        const on = getComputedStyle(track).backgroundColor;
        const text = element.querySelector('.helios-switch__text').textContent;
        element.value = false;
        await element.updateComplete;
        return { on, off: getComputedStyle(track).backgroundColor, text, offText: element.querySelector('.helios-switch__text').textContent };
      });
      expect(colors.on).not.toBe(colors.off);
      expect(colors.text).toBe('On');
      expect(colors.offText).toBe('Off');
      seen.add(colors.on);
    }
    expect(seen.size).toBe(3);
    await openGallery(page, { component: 'switch', state: 'on' });
    expect(await page.evaluate(() => getComputedStyle(window.__ui.element.querySelector('.helios-switch__text')).display)).toBe('none');
  });
});
