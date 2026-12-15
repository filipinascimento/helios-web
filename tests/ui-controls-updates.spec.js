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
});
