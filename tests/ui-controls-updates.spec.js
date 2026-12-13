// How much work a change causes (docs/ui/spec/01_architecture.md, sections 4 and 16):
// a control is built once, and a change touches only the control it concerns.
import { test, expect } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

const COUNT = 300;

// A scope with many bound controls, as a full settings panel would hold.
async function mountMany(page) {
  await openGallery(page);
  return page.evaluate(async (count) => {
    const { lib, stage } = window.__ui;
    lib.defineHeliosUI();
    const kinds = [
      (key) => [{ type: 'number', default: 1, ui: { label: key, min: 0, max: 100, sliderMin: 0, sliderMax: 4, step: 0.01 } }, lib.HeliosValueControl],
      (key) => [{ type: 'boolean', default: false, ui: { label: key } }, lib.HeliosSwitch],
      (key) => [{ type: 'enum', default: 'a', ui: { label: key, options: ['a', 'b', 'c'] } }, lib.HeliosSelect],
      (key) => [{ type: 'vector', default: [0.2, 0.4, 0.6, 1], ui: { label: key } }, lib.HeliosColorField],
      (key) => [{ type: 'enum', default: 'a', ui: { label: key, options: ['a', 'b', 'c'] } }, lib.HeliosSegmented],
      (key) => [{ type: 'vector', default: [10, 20], ui: { label: key, min: 0, max: 100, step: 1 } }, lib.HeliosInterval],
    ];
    const entries = {};
    const classes = [];
    for (let index = 0; index < count; index += 1) {
      const key = `panel.setting${index}`;
      const [entry, type] = kinds[index % kinds.length](key);
      entries[key] = entry;
      classes.push([key, type]);
    }
    const settings = new lib.MemorySettings(entries);
    const scope = new lib.HeliosScope();
    scope.settings = settings;
    scope.theme = 'dark';
    const started = performance.now();
    const controls = classes.map(([key, type]) => lib.createElement(document, type, { key }));
    scope.append(...controls);
    stage.append(scope);
    await Promise.all(controls.map((control) => control.updateComplete));
    const built = performance.now() - started;
    // Count the update passes of every control from here on.
    window.updates = new Map();
    const update = lib.HeliosControl.prototype.update;
    lib.HeliosControl.prototype.update = function counted(changed) {
      window.updates.set(this, (window.updates.get(this) ?? 0) + 1);
      return update.call(this, changed);
    };
    Object.assign(window.__ui, { scope, settings, controls });
    return { built, nodes: scope.querySelectorAll('*').length, sheets: document.adoptedStyleSheets.length };
  }, COUNT);
}

test.describe('controls: the cost of a change', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('core-settings-02: a store change updates the one control bound to the key, and rebuilds nothing', async ({ page }) => {
    const mounted = await mountMany(page);
    // The style sheets are shared: their number does not grow with the number of controls.
    expect(mounted.sheets).toBeLessThan(30);
    const result = await page.evaluate(async () => {
      const { scope, settings, controls } = window.__ui;
      const target = controls[0];                         // a value control
      const before = [...scope.querySelectorAll('*')];
      const records = [];
      const observer = new MutationObserver((list) => records.push(...list));
      observer.observe(scope, { subtree: true, childList: true, attributes: true, characterData: true });
      settings.set('panel.setting0', 2.5);
      await target.updateComplete;
      await new Promise((resolve) => { requestAnimationFrame(() => resolve()); });
      observer.disconnect();
      const after = [...scope.querySelectorAll('*')];
      return {
        value: target.value,
        updated: [...window.updates.entries()].map(([control, times]) => [control.key || control.localName, times]),
        outside: records.filter((record) => !target.contains(record.target)).length,
        added: records.filter((record) => record.type === 'childList').length,
        sameNodes: before.length === after.length && before.every((node, index) => node === after[index]),
      };
    });
    expect(result.value).toBe(2.5);
    // The value control and the two parts it shows the value in: nothing else in the panel ran.
    expect(result.updated.filter(([key]) => key.startsWith('panel.'))).toEqual([['panel.setting0', 1]]);
    expect(result.updated.length).toBeLessThanOrEqual(3);
    expect(result.outside, 'no node outside the control changed').toBe(0);
    expect(result.added, 'no node was added or removed').toBe(0);
    expect(result.sameNodes, 'every node of the panel is the node it was').toBe(true);
  });

  test('many changes in one task are one update; a hundred changes keep every node', async ({ page }) => {
    await mountMany(page);
    const result = await page.evaluate(async () => {
      const { scope, settings, controls } = window.__ui;
      const before = [...scope.querySelectorAll('*')];
      // Twenty writes to one key in one task.
      for (let step = 1; step <= 20; step += 1) settings.set('panel.setting0', step / 10);
      await controls[0].updateComplete;
      const once = window.updates.get(controls[0]);
      // A hundred rounds over every kind of control.
      const started = performance.now();
      for (let round = 0; round < 100; round += 1) {
        settings.set('panel.setting0', (round % 40) / 10);
        settings.set('panel.setting1', round % 2 === 0);
        settings.set('panel.setting2', ['a', 'b', 'c'][round % 3]);
        settings.set('panel.setting3', [round / 100, 0.4, 0.6, 1]);
        settings.set('panel.setting4', ['a', 'b', 'c'][round % 3]);
        settings.set('panel.setting5', [round % 50, 50 + (round % 50)]);
        await controls[5].updateComplete;
      }
      const spent = performance.now() - started;
      const after = [...scope.querySelectorAll('*')];
      return {
        once,
        perChange: spent / 600,
        sameNodes: before.length === after.length && before.every((node, index) => node === after[index]),
        touched: [...window.updates.keys()].filter((control) => control.key).map((control) => control.key).sort(),
      };
    });
    expect(result.once, 'twenty writes in one task are one update pass').toBe(1);
    expect(result.sameNodes).toBe(true);
    expect(result.touched).toEqual(['panel.setting0', 'panel.setting1', 'panel.setting2', 'panel.setting3', 'panel.setting4', 'panel.setting5']);
    // A loose bound: a change costs well under a millisecond; a slow runner must still pass.
    expect(result.perChange).toBeLessThan(2);
    test.info().annotations.push({ type: 'measure', description: `${result.perChange.toFixed(4)} ms per store change` });
    if (process.env.UI_MEASURE) console.log(`[measure] ${test.info().project.name}: ${result.perChange.toFixed(4)} ms per store change`);
  });

  test('core-settings-03: a drag writes the store at most once per frame, and assigning an unchanged value does nothing', async ({ page }) => {
    await mountMany(page);
    const result = await page.evaluate(async () => {
      const { settings, controls } = window.__ui;
      const control = controls[0];
      let writes = 0;
      const set = settings.set.bind(settings);
      settings.set = (key, value, options) => {
        writes += 1;
        return set(key, value, options);
      };
      // Sixty positions of a drag inside two frames.
      await new Promise((resolve) => { requestAnimationFrame(() => resolve()); });
      for (let step = 0; step < 30; step += 1) control.commit(1 + step / 100, { final: false });
      await new Promise((resolve) => { requestAnimationFrame(() => resolve()); });
      for (let step = 30; step < 60; step += 1) control.commit(1 + step / 100, { final: false });
      await new Promise((resolve) => { requestAnimationFrame(() => requestAnimationFrame(() => resolve())); });
      const during = writes;
      control.commit(1.59);
      const final = writes - during;
      await control.updateComplete;
      // Assigning the value a control already has schedules nothing.
      window.updates.clear();
      for (const other of controls) other.value = other.value;
      for (const other of controls) other.label = other.label;
      await new Promise((resolve) => { requestAnimationFrame(() => resolve()); });
      return { during, final, stored: settings.get('panel.setting0'), idle: window.updates.size };
    });
    expect(result.during, 'sixty positions in two frames').toBeLessThanOrEqual(3);
    expect(result.during).toBeGreaterThanOrEqual(1);
    expect(result.final, 'the release writes at once').toBeLessThanOrEqual(1);
    expect(result.stored).toBe(1.59);
    expect(result.idle, 'unchanged values cause no update').toBe(0);
  });

  test('core-settings-04: a store change during a drag does not move the thumb; the release leaves control and store equal', async ({ page }) => {
    await openGallery(page);
    await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      lib.defineHeliosUI();
      const settings = new lib.MemorySettings({ 'demo.size': { type: 'number', default: 1, ui: { label: 'Size', min: 0, max: 4, step: 0.01 } } });
      const scope = new lib.HeliosScope();
      scope.settings = settings;
      const slider = lib.createElement(document, lib.HeliosSlider, { key: 'demo.size' });
      // A slider is as wide as its place: the stage gives it none.
      slider.style.width = '260px';
      scope.append(slider);
      stage.append(scope);
      await slider.updateComplete;
      Object.assign(window.__ui, { settings, slider });
    });
    // From the thumb (the value 1 of 0 to 4) towards the middle of the track, a frame per move.
    const { thumb, track } = await page.evaluate(() => {
      const box = (element) => { const { left, top, width, height } = element.getBoundingClientRect(); return { left, top, width, height }; };
      return { thumb: box(document.querySelector('.helios-slider__thumb')), track: box(window.__ui.slider) };
    });
    const y = thumb.top + thumb.height / 2;
    const from = thumb.left + thumb.width / 2;
    const to = track.left + track.width * 0.5;
    await page.mouse.move(from, y);
    await page.mouse.down();
    for (let step = 1; step <= 6; step += 1) {
      await page.mouse.move(from + ((to - from) * step) / 6, y);
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
    }
    const during = await page.evaluate(async () => {
      const { settings, slider } = window.__ui;
      const frames = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      await frames();
      const held = slider.value;
      const native = slider.querySelector('input').value;
      // Something else writes the key while the pointer is down.
      settings.set('demo.size', 3.5, { source: 'api' });
      await frames();
      return {
        held, interacting: slider.interacting, value: slider.value, stored: settings.get('demo.size'),
        nativeMoved: slider.querySelector('input').value !== native,
      };
    });
    expect(during.interacting).toBe(true);
    expect(during.held).toBeGreaterThan(1);
    expect(during.held).toBeLessThan(3);
    expect(during.stored).toBe(3.5);
    expect(during.value, 'the control keeps the value under the hand').toBe(during.held);
    expect(during.nativeMoved, 'the thumb did not move').toBe(false);
    await page.mouse.up();
    const after = await page.evaluate(async () => {
      const { settings, slider } = window.__ui;
      await slider.updateComplete;
      return { interacting: slider.interacting, value: slider.value, stored: settings.get('demo.size') };
    });
    // The release commits what the hand held: the control shows what the store holds.
    expect(after.interacting).toBe(false);
    expect(after.value).toBe(during.held);
    expect(after.stored).toBe(during.held);
  });

  test('core-settings-05: a control with an unknown key is disabled, shows the key as its name, and warns once', async ({ page }) => {
    await openGallery(page);
    const result = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      lib.defineHeliosUI();
      const scope = new lib.HeliosScope();
      scope.settings = new lib.MemorySettings({ 'demo.known': { type: 'boolean', default: false, ui: { label: 'Known' } } });
      const first = lib.createElement(document, lib.HeliosSwitch, { key: 'demo.unknown' });
      const second = lib.createElement(document, lib.HeliosSwitch, { key: 'demo.unknown' });
      scope.append(first, second);
      stage.append(scope);
      await Promise.all([first.updateComplete, second.updateComplete]);
      const before = first.value;
      first.click();
      first.commit(true);
      await first.updateComplete;
      return {
        blocked: first.blocked,
        missing: first.hasAttribute('data-missing'),
        name: first.getAttribute('aria-label'),
        disabled: first.getAttribute('aria-disabled'),
        tabStop: first.tabIndex >= 0,
        unchanged: first.value === before,
      };
    });
    expect(result).toEqual({ blocked: true, missing: true, name: 'demo.unknown', disabled: 'true', tabStop: false, unchanged: true });
    // One warning for the key, though two controls have it.
    expect(watch.warnings.filter((text) => text.includes('"demo.unknown"'))).toHaveLength(1);
  });

  test('three hundred bound controls mount within a loose budget', async ({ page }) => {
    const mounted = await mountMany(page);
    expect(mounted.nodes).toBeGreaterThan(COUNT * 3);
    // A loose bound for slow runners; the figure on a laptop is a small fraction of it.
    expect(mounted.built).toBeLessThan(3000);
    test.info().annotations.push({ type: 'measure', description: `${mounted.built.toFixed(1)} ms to mount ${COUNT} controls (${mounted.nodes} nodes)` });
    if (process.env.UI_MEASURE) console.log(`[measure] ${test.info().project.name}: ${mounted.built.toFixed(1)} ms to mount ${COUNT} bound controls, ${mounted.nodes} nodes, ${(mounted.built / COUNT).toFixed(3)} ms each`);
  });
});
