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

  test('core-element-01: abstract classes throw in a page too', async ({ page }) => {
    const result = await page.evaluate(() => {
      const { HeliosElement, HeliosControl, HeliosSurface } = window.__ui.lib;
      const names = [];
      for (const Class of [HeliosElement, HeliosControl, HeliosSurface]) {
        try { new Class(); } catch (error) { names.push(error.constructor.name); }
      }
      return names;
    });
    expect(result).toEqual(['TypeError', 'TypeError', 'TypeError']);
  });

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

  test('core-element-04: a listener added with listen() does not fire after removal', async ({ page }) => {
    const result = await page.evaluate(async () => {
      window.LabProbe.define();
      const probe = new window.LabProbe();
      document.body.append(probe);
      window.dispatchEvent(new Event('lab-ping'));
      probe.remove();
      window.dispatchEvent(new Event('lab-ping'));
      const afterRemove = probe.clicks;
      document.body.append(probe);
      window.dispatchEvent(new Event('lab-ping'));
      return { afterRemove, afterReconnect: probe.clicks, aborted: probe.signal.aborted };
    });
    expect(result).toEqual({ afterRemove: 1, afterReconnect: 2, aborted: false });
  });

  test('core-props-01, core-props-02, core-props-04, core-props-05: attributes and properties convert both ways', async ({ page }) => {
    const result = await page.evaluate(async () => {
      window.LabProbe.define();
      const probe = new window.LabProbe();
      document.body.append(probe);
      await probe.updateComplete;
      const out = {};
      probe.setAttribute('default-value', '3');
      out.defaultValue = probe.defaultValue;
      probe.disabled = true;
      await probe.updateComplete;
      out.disabledOn = probe.hasAttribute('disabled');
      probe.disabled = false;
      await probe.updateComplete;
      out.disabledOff = probe.hasAttribute('disabled');
      probe.scale = 'cubic';
      out.scale = probe.scale;
      probe.scale = 'log';
      await probe.updateComplete;
      out.scaleAttribute = probe.getAttribute('scale');
      out.noDefaultAttribute = probe.hasAttribute('min');
      const before = probe.updates.length;
      probe.value = probe.value;
      probe.scale = 'log';
      await probe.updateComplete;
      await Promise.resolve();
      out.extraUpdates = probe.updates.length - before;
      probe.setAttribute('value', 'abc');
      out.nonNumeric = probe.value;
      probe.setAttribute('value', '4.5');
      out.numeric = probe.value;
      probe.removeAttribute('value');
      out.removed = probe.value;
      // Reflection never causes a second update.
      const count = probe.updates.length;
      probe.value = 9;
      await probe.updateComplete;
      await Promise.resolve();
      out.updatesForOneChange = probe.updates.length - count;
      out.reflected = probe.getAttribute('value');
      return out;
    });
    expect(result).toEqual({
      defaultValue: 3, disabledOn: true, disabledOff: false, scale: 'linear', scaleAttribute: 'log', noDefaultAttribute: false,
      extraUpdates: 0, nonNumeric: 0, numeric: 4.5, removed: 0, updatesForOneChange: 1, reflected: '9',
    });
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

  test('core-styles-01, core-styles-02, core-styles-05: sheets are adopted, also in a shadow root, and a host rule wins', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'dark' });   // read colours, not transitions
    const result = await page.evaluate(async () => {
      const { HeliosSwitch } = window.__ui.lib;
      const styleElements = document.querySelectorAll('style').length;
      const host = document.createElement('div');
      const shadow = host.attachShadow({ mode: 'open' });
      document.body.append(host);
      const inShadow = new HeliosSwitch();
      shadow.append(inShadow);
      const inPage = new HeliosSwitch();
      inPage.value = true;
      document.body.append(inPage);
      await inShadow.updateComplete;
      await inPage.updateComplete;
      const width = (element) => element.querySelector('.helios-switch__track').getBoundingClientRect().width;
      const out = {
        shadowWidth: width(inShadow),
        pageWidth: width(inPage),
        addedStyleElements: document.querySelectorAll('style').length - styleElements,
        shadowSheets: shadow.adoptedStyleSheets.length,
      };
      // A host rule with one class, declared after the library, overrides every state.
      const hostSheet = new CSSStyleSheet();
      hostSheet.replaceSync('.helios-switch__track { background: rgb(255, 0, 0); }');
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, hostSheet];
      const track = inPage.querySelector('.helios-switch__track');
      out.onOverride = getComputedStyle(track).backgroundColor;
      inPage.value = false;
      await inPage.updateComplete;
      out.offOverride = getComputedStyle(track).backgroundColor;
      return out;
    });
    expect(result.shadowWidth).toBe(35);
    expect(result.pageWidth).toBe(35);
    expect(result.addedStyleElements).toBe(0);
    expect(result.shadowSheets).toBeGreaterThanOrEqual(3);
    expect(result.onOverride).toBe('rgb(255, 0, 0)');
    expect(result.offOverride).toBe('rgb(255, 0, 0)');
  });

  test('core-element: el() creates Helios components from their class and plain elements from a tag', async ({ page }) => {
    const result = await page.evaluate(async () => {
      const { HeliosSwitch } = window.__ui.lib;
      window.LabProbe.define();
      const probe = new window.LabProbe();
      document.body.append(probe);
      const made = probe.el(HeliosSwitch, { label: 'Made', value: true });
      const plain = probe.el('button', { class: 'lab-x', text: 'Go', 'aria-pressed': 'true', dataset: { kind: 'a' }, attrs: { type: 'button', hidden: false } }, probe.el('span', { text: '!' }));
      probe.append(made, plain);
      await made.updateComplete;
      return {
        isSwitch: made instanceof HeliosSwitch, checked: made.getAttribute('aria-checked'), name: made.getAttribute('aria-label'),
        html: plain.outerHTML, uid: /^helios-[a-z0-9]+-label$/.test(probe.uid('label')), sameUid: probe.uid() === probe.uid(),
      };
    });
    expect(result.isSwitch).toBe(true);
    expect(result.checked).toBe('true');
    expect(result.name).toBe('Made');
    expect(result.html).toBe('<button class="lab-x" aria-pressed="true" data-kind="a" type="button">Go<span>!</span></button>');
    expect(result.uid).toBe(true);
    expect(result.sameUid).toBe(true);
  });
});
