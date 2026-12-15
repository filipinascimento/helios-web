// The deprecated standalone controls and classes of 0.12, as adapters over the new components:
// docs/ui/spec/14_compatibility.md, sections 3 and 9 (checks compat-api-06, compat-layer-02).
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

// Mounts an empty frame in a scope with a settings store, loads the deprecated modules as window.__compat, and
// keeps the notices quiet (the notices have a test of their own).
async function open(page, settings = {}) {
  await mountCustom(page, ({ el }) => el('div', { class: 'compat-host' }), { settings, width: 360 });
  await page.evaluate(async () => {
    const [controls, schema, setup, attributes, icons] = await Promise.all([
      import('/src/ui/compat/controls.js'),
      import('/src/ui/compat/schema.js'),
      import('/src/ui/compat/setup.js'),
      import('/src/ui/compat/UIAttribute.js'),
      import('/src/ui/compat/panelIcons.js'),
    ]);
    window.__compat = { ...controls, ...schema, ...setup, ...attributes, ...icons };
    window.__ui.lib.HeliosUI.deprecations = 'silent';
    // A number attribute with a domain, a recommended range and a step.
    window.__number = (value = 2) => {
      let current = value;
      return window.__compat.UIAttribute.number({
        id: 'size', label: 'Size', get: () => current, set: (next) => { current = next; },
        domain: [0, 10], recommendedRange: [0, 5], step: 0.5,
      });
    };
  });
}

test.describe('compat controls', () => {
  test('compat-api-06: createToggleControl keeps the On and Off text, checked, disabled, setLabels and the change event', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    const result = await page.evaluate(async () => {
      const { createToggleControl } = window.__compat;
      const toggle = createToggleControl({ checked: false, ariaLabel: 'Labels' });
      window.__ui.element.append(toggle);
      await toggle.updateComplete;
      let changes = 0;
      toggle.addEventListener('change', () => { changes += 1; });
      const text = () => toggle.textContent.trim();
      const before = { tag: toggle.localName, role: toggle.getAttribute('role'), checked: toggle.checked, aria: toggle.getAttribute('aria-checked'), text: text() };
      toggle.click();
      await toggle.updateComplete;
      const clicked = { checked: toggle.checked, aria: toggle.getAttribute('aria-checked'), text: text(), changes };
      toggle.checked = false;
      await toggle.updateComplete;
      const set = { checked: toggle.checked, text: text(), changes };
      toggle.setLabels({ on: 'Shown', off: 'Hidden' });
      await toggle.updateComplete;
      const relabelled = text();
      toggle.disabled = true;
      await toggle.updateComplete;
      toggle.click();
      await toggle.updateComplete;
      return { before, clicked, set, relabelled, disabled: { checked: toggle.checked, changes }, label: toggle.label };
    });
    expect(result.before).toEqual({ tag: 'helios-switch', role: 'switch', checked: false, aria: 'false', text: 'Off' });
    expect(result.clicked).toEqual({ checked: true, aria: 'true', text: 'On', changes: 1 });
    expect(result.set).toEqual({ checked: false, text: 'Off', changes: 1 });
    expect(result.relabelled).toBe('Hidden');
    expect(result.disabled).toEqual({ checked: false, changes: 1 });
    expect(result.label).toBe('Labels');
    watch.assertClean();
  });

  test('compat-api-06: createSliderRow reads domain, recommendedRange and step, writes and follows its UIAttribute, and destroy stops it', async ({ page }) => {
    const watch = watchPage(page);
    await open(page);
    const built = await page.evaluate(async () => {
      const attribute = window.__number(2);
      window.__attribute = attribute;
      const row = window.__compat.createSliderRow(attribute, { title: 'Node size', hint: 'How large nodes are' });
      window.__row = row;
      window.__ui.element.append(row.element);
      await row.element.updateComplete;
      await row.control.updateComplete;
      const { control } = row;
      return {
        keys: Object.keys(row).sort(), row: row.element.localName, control: control.localName, label: row.element.labelText,
        min: control.min, max: control.max, softMin: control.softMin, softMax: control.softMax, step: control.step, value: control.value,
      };
    });
    expect(built).toEqual({
      keys: ['control', 'destroy', 'element'], row: 'helios-setting-row', control: 'helios-value-control', label: 'Node size',
      min: 0, max: 10, softMin: 0, softMax: 5, step: 0.5, value: 2,
    });
    const field = page.locator('.compat-host .helios-value-control__field input');
    await field.fill('7');
    await field.press('Enter');
    await expect.poll(() => page.evaluate(() => window.__attribute.value())).toBe(7);
    const followed = await page.evaluate(async () => {
      window.__attribute.write(3);
      await window.__row.control.updateComplete;
      return window.__row.control.value;
    });
    expect(followed).toBe(3);
    const destroyed = await page.evaluate(async () => {
      window.__row.destroy();
      window.__attribute.write(4);
      return { listeners: window.__attribute._listeners.size, connected: window.__row.element.isConnected, value: window.__row.control.value };
    });
    expect(destroyed).toEqual({ listeners: 0, connected: false, value: 3 });
    watch.assertClean();
  });
});
