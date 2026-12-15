import { test, expect } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

test.describe('core: element, properties, styles', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await openGallery(page);
    await page.evaluate(() => {
      const { HeliosElement, css } = window.__ui.lib;
      class LabProbe extends HeliosElement {
        static tag = 'lab-probe';
        static styles = [css`.lab-probe { display: block; inline-size: 120px; }`];
        static properties = {
          value: { type: Number, default: 0 },
          min: { type: Number, default: 0 },
          disabled: { type: Boolean, default: false },
          defaultValue: { type: Number, attribute: 'default-value' },
          options: { type: Array, attribute: false },
          scale: { type: String, default: 'linear', values: ['linear', 'log'] },
        };
        renders = 0;
        updates = [];
        clicks = 0;
        render() { this.renders += 1; this.append(this.el('span', { class: 'lab-probe__text', text: 'probe' })); }
        connected() { this.listen(window, 'lab-ping', () => { this.clicks += 1; }); }
        update(changed) { this.updates.push(new Map(changed)); }
      }
      window.LabProbe = LabProbe;
    });
  });
  test.afterEach(() => watch.assertClean());

  test('core-element-02, core-element-06: render runs once across reconnection and the host has its tag as a class', async ({ page }) => {
    const result = await page.evaluate(async () => {
      window.LabProbe.define();
      const probe = new window.LabProbe();
      document.body.append(probe);
      await probe.updateComplete;
      probe.remove();
      document.body.append(probe);
      await probe.updateComplete;
      return { renders: probe.renders, hasClass: probe.classList.contains('lab-probe'), children: probe.children.length, width: probe.getBoundingClientRect().width };
    });
    expect(result).toEqual({ renders: 1, hasClass: true, children: 1, width: 120 });
  });

  test('core-element-03: three properties set in one task cause one update with the previous values', async ({ page }) => {
    const result = await page.evaluate(async () => {
      window.LabProbe.define();
      const probe = new window.LabProbe();
      document.body.append(probe);
      await probe.updateComplete;
      const first = [...probe.updates[0].keys()].sort();
      probe.value = 5;
      probe.min = 2;
      probe.disabled = true;
      probe.value = 7;
      await probe.updateComplete;
      return { first, count: probe.updates.length, changed: [...probe.updates[1].entries()] };
    });
    expect(result.first).toEqual(['defaultValue', 'disabled', 'min', 'options', 'scale', 'value']);
    expect(result.count).toBe(2);
    expect(result.changed).toEqual([['value', 0], ['min', 0], ['disabled', false]]);
  });

  test('core-props-03: a property set before the element is defined survives the upgrade', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const early = document.createElement('lab-probe');
      early.value = 42;
      early.options = ['a', 'b'];
      document.body.append(early);
      window.LabProbe.define();
      await early.updateComplete;
      return { value: early.value, options: early.options, upgraded: early instanceof window.LabProbe, attribute: early.getAttribute('value') };
    });
    expect(result).toEqual({ value: 42, options: ['a', 'b'], upgraded: true, attribute: '42' });
  });
});
