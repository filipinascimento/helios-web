import { test, expect } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

// Mounts an element built in the page inside a new scope. `build` gets `{ lib, el, scope, settings }`.
async function mountCustom(page, build, { size = 'pointer', settings = {}, width = 0 } = {}) {
  await openGallery(page);
  await page.evaluate(async ({ build, size, settings, width }) => {
    const ui = window.__ui;
    const { lib } = ui;
    const store = new lib.MemorySettings(settings);
    const scope = new lib.HeliosScope();
    scope.settings = store;
    scope.theme = 'dark';
    if (size === 'touch') scope.setAttribute('data-touch', '');
    const el = (tag, props, ...children) => lib.createElement(document, tag, props, children);
    // eslint-disable-next-line no-new-func
    const element = await new Function('context', `return (${build})(context);`)({ lib, el, scope, settings: store });
    const frame = document.createElement('div');
    if (width) frame.style.inlineSize = `${width}px`;
    frame.append(element);
    scope.append(frame);
    ui.stage.append(scope);
    Object.assign(ui, { scope, element, settings: store });
    await element.updateComplete;
  }, { build: build.toString(), size, settings, width });
}

const rect = (page, selector = null, index = 0) => page.evaluate(({ selector, index }) => {
  const element = selector ? window.__ui.element.querySelectorAll(selector)[index] : window.__ui.element;
  const box = element.getBoundingClientRect();
  return { width: box.width, height: box.height, left: box.left, right: box.right, top: box.top, x: box.left + box.width / 2, y: box.top + box.height / 2 };
}, { selector, index });

// Records the input and change events that reach the control's parent.
const record = (page) => page.evaluate(() => {
  window.events = [];
  const parent = window.__ui.element.parentNode;
  for (const type of ['input', 'change']) {
    parent.addEventListener(type, (event) => window.events.push({ type, value: event.detail?.value, host: event.target === window.__ui.element }));
  }
});
const events = (page, type) => page.evaluate((type) => window.events.filter((event) => !type || event.type === type), type);
const value = (page) => page.evaluate(() => window.__ui.element.value);
const settled = (page) => page.evaluate(() => window.__ui.element.updateComplete);

// `paced` waits a frame after each move: input events are sent once per
// frame, so a drag that must report several of them cannot move faster.
async function drag(page, from, to, { steps = 8, release = true, paced = false } = {}) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let step = 1; step <= steps; step += 1) {
    await page.mouse.move(from.x + ((to.x - from.x) * step) / steps, from.y + ((to.y - from.y) * step) / steps);
    if (paced) await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve())));
  }
  if (release) await page.mouse.up();
}

test.describe('controls: slider', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('controls-slider-01: host 30 high, track 3, thumb 15; thumb 22 in touch mode', async ({ page }) => {
    await openGallery(page, { component: 'slider', state: 'default' });
    expect((await rect(page)).height).toBe(30);
    expect((await rect(page, '.helios-slider__track')).height).toBe(3);
    expect(await rect(page, '.helios-slider__thumb')).toMatchObject({ width: 15, height: 15 });
    await openGallery(page, { component: 'slider', state: 'default', size: 'touch' });
    expect((await rect(page)).height).toBeGreaterThanOrEqual(36);
    expect((await rect(page, '.helios-slider__track')).height).toBe(3);
    expect(await rect(page, '.helios-slider__thumb')).toMatchObject({ width: 22, height: 22 });
  });

  test('controls-slider-02: a drag dispatches input while moving and one change on release', async ({ page }) => {
    await openGallery(page, { component: 'slider', state: 'default' });
    await record(page);
    const host = await rect(page);
    const thumb = await rect(page, '.helios-slider__thumb');
    await drag(page, thumb, { x: host.left + host.width * 0.8, y: thumb.y }, { paced: true });
    await settled(page);
    const seen = await events(page);
    expect(seen.filter((event) => event.type === 'input').length).toBeGreaterThan(1);
    expect(seen.filter((event) => event.type === 'change')).toHaveLength(1);
    expect(seen.every((event) => event.host)).toBe(true);
    expect(seen.at(-1).type).toBe('change');
    const final = await value(page);
    expect(final).toBeGreaterThan(0.7);
    expect(final).toBeLessThan(0.9);
    expect(seen.at(-1).value).toBe(final);
    // The drawn thumb follows the pointer.
    expect(Math.abs((await rect(page, '.helios-slider__thumb')).x - (host.left + host.width * 0.8))).toBeLessThanOrEqual(2);
  });

  test('controls-slider-03: aria-valuetext is the formatted value after every change', async ({ page }) => {
    await openGallery(page, { component: 'slider', state: 'default' });
    const slider = page.getByRole('slider', { name: 'Opacity' });
    await slider.focus();
    const seen = [];
    for (const key of ['ArrowRight', 'ArrowRight', 'PageUp', 'ArrowLeft', 'Shift+ArrowRight', 'End', 'Home']) {
      await page.keyboard.press(key);
      await settled(page);
      seen.push(await page.evaluate(() => {
        const { element } = window.__ui;
        const input = element.querySelector('input');
        return { text: input.getAttribute('aria-valuetext'), formatted: element.formatValue(element.value), now: Number(input.getAttribute('aria-valuenow')), value: element.value };
      }));
    }
    for (const step of seen) {
      expect(step.text).toBe(step.formatted);
      expect(step.now).toBe(step.value);
    }
    expect(seen.map((step) => step.value)).toEqual([0.505, 0.51, 0.56, 0.555, 0.5555, 1, 0]);
    expect(await page.evaluate(() => window.__ui.element.querySelector('input').getAttribute('aria-valuemax'))).toBe('1');
  });

  test('controls-slider-04: the fill ends at the centre of the thumb at 0, 50 and 100 percent', async ({ page }) => {
    for (const [state, fraction] of [['start', 0], ['default', 0.5], ['end', 1]]) {
      for (const size of ['pointer', 'touch']) {
        await openGallery(page, { component: 'slider', state, size });
        const host = await rect(page);
        const fill = await rect(page, '.helios-slider__fill');
        const thumb = await rect(page, '.helios-slider__thumb');
        expect(Math.abs(fill.right - thumb.x), `${state} ${size}`).toBeLessThanOrEqual(1);
        expect(Math.abs(thumb.x - (host.left + thumb.width / 2 + (host.width - thumb.width) * fraction)), `${state} ${size}`).toBeLessThanOrEqual(1);
        // The thumb never leaves the host.
        expect(thumb.left).toBeGreaterThanOrEqual(host.left - 0.5);
        expect(thumb.right).toBeLessThanOrEqual(host.right + 0.5);
      }
    }
  });

  test('a slider of whole numbers and a logarithmic slider keep to their values', async ({ page }) => {
    await openGallery(page, { component: 'slider', state: 'integer' });
    await record(page);
    const host = await rect(page);
    const thumb = await rect(page, '.helios-slider__thumb');
    await drag(page, thumb, { x: host.left + host.width * 0.63, y: thumb.y }, { paced: true });
    const seen = await events(page);
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.every((event) => Number.isInteger(event.value))).toBe(true);
    await page.keyboard.press('Shift+ArrowRight');
    expect(Number.isInteger(await value(page))).toBe(true);

    await openGallery(page, { component: 'slider', state: 'log' });
    const log = await rect(page);
    const middle = await rect(page, '.helios-slider__thumb');
    expect(Math.abs(middle.x - (log.left + log.width / 2)), 'the value 1 is in the middle of 0.01 to 100').toBeLessThanOrEqual(1);
    await page.getByRole('slider', { name: 'Repulsion' }).focus();
    await page.keyboard.press('End');
    expect(await value(page)).toBe(100);
    await page.keyboard.press('Home');
    expect(await value(page)).toBe(0.01);
  });

  test('a vertical slider has its fill below the thumb and takes the up arrow', async ({ page }) => {
    await openGallery(page, { component: 'slider', state: 'vertical' });
    const host = await rect(page);
    const fill = await rect(page, '.helios-slider__fill');
    const thumb = await rect(page, '.helios-slider__thumb');
    expect(host.height).toBeGreaterThan(host.width);
    expect(Math.abs(fill.top - thumb.y)).toBeLessThanOrEqual(1);
    expect(Math.abs((fill.top + fill.height) - (host.top + host.height))).toBeLessThanOrEqual(1);
    await page.getByRole('slider', { name: 'Zoom' }).focus();
    await page.keyboard.press('ArrowUp');
    expect(await value(page)).toBeGreaterThan(3);
    expect(await page.evaluate(() => window.__ui.element.querySelector('input').getAttribute('aria-orientation'))).toBe('vertical');
  });
});

test.describe('controls: number field', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('controls-number-01: 29 pixels high, 34 in touch mode, right aligned', async ({ page }) => {
    await openGallery(page, { component: 'number-field', state: 'default' });
    expect(await rect(page, 'input')).toMatchObject({ height: 29, width: 53 });
    const style = await page.evaluate(() => {
      const computed = getComputedStyle(window.__ui.element.querySelector('input'));
      return { align: computed.textAlign, numeric: computed.fontVariantNumeric };
    });
    expect(['right', 'end']).toContain(style.align);
    expect(style.numeric).toContain('tabular-nums');
    await openGallery(page, { component: 'number-field', state: 'default', size: 'touch' });
    expect((await rect(page, 'input')).height).toBe(34);
  });

  test('controls-number-02: text that is not a number restores the value and dispatches nothing', async ({ page }) => {
    await openGallery(page, { component: 'number-field', state: 'default' });
    await record(page);
    const field = page.getByRole('spinbutton', { name: 'Semantic zoom exponent' });
    await field.fill('abc');
    // While the text is not a number the field is invalid (its border and aria-invalid); an empty field is not.
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await page.keyboard.press('Enter');
    await expect(field).toHaveValue('0.5');
    await expect(field).not.toHaveAttribute('aria-invalid');
    expect(await events(page)).toEqual([]);
    expect(await value(page)).toBe(0.5);
    await field.fill('');
    await expect(field).not.toHaveAttribute('aria-invalid');
    await page.keyboard.type('0.7x');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await page.keyboard.press('Escape');
    await expect(field).not.toHaveAttribute('aria-invalid');
    await expect(field).toHaveValue('0.5');
  });

  test('controls-number-03: typing 0.6 and Enter commits 0.6 and marks the key changed', async ({ page }) => {
    await openGallery(page, { component: 'number-field', state: 'bound' });
    await record(page);
    const field = page.getByRole('spinbutton', { name: 'Semantic zoom exponent' });
    await expect(page.locator('helios-number-field')).toHaveAttribute('data-state', 'default');
    await field.fill('0.6');
    expect(await events(page), 'typing does not commit').toEqual([]);
    expect(await page.evaluate(() => window.__ui.settings.get('demo.exponent'))).toBe(0.5);
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.__ui.settings.get('demo.exponent'))).toBe(0.6);
    await expect(page.locator('helios-number-field')).toHaveAttribute('data-state', 'changed');
    expect((await events(page, 'change')).map((event) => event.value)).toEqual([0.6]);
    // Leaving the field commits too.
    await field.fill('0.7');
    await field.blur();
    expect(await page.evaluate(() => window.__ui.settings.get('demo.exponent'))).toBe(0.7);
    expect(await events(page, 'change')).toHaveLength(2);
  });

  test('controls-number-04: Escape during an edit restores the value and goes no further', async ({ page }) => {
    await openGallery(page, { component: 'number-field', state: 'default' });
    await record(page);
    await page.evaluate(() => {
      window.escapes = 0;
      document.addEventListener('keydown', (event) => { if (event.key === 'Escape') window.escapes += 1; });
    });
    const field = page.getByRole('spinbutton', { name: 'Semantic zoom exponent' });
    await field.fill('3');
    await page.keyboard.press('Escape');
    await expect(field).toHaveValue('0.5');
    expect(await value(page)).toBe(0.5);
    expect(await events(page)).toEqual([]);
    expect(await page.evaluate(() => window.escapes), 'the first Escape cancels the edit only').toBe(0);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.escapes), 'with no edit, Escape is left for the surface').toBe(1);
  });

  test('controls-number-06: the wheel over a focused field does not change the value', async ({ page }) => {
    await openGallery(page, { component: 'number-field', state: 'limits' });
    await record(page);
    const field = page.getByRole('spinbutton', { name: 'Opacity' });
    await field.focus();
    const box = await rect(page, 'input');
    await page.mouse.move(box.x, box.y);
    await page.mouse.wheel(0, 120);
    await page.mouse.wheel(0, -240);
    expect(await value(page)).toBe(0.8);
    expect(await events(page)).toEqual([]);
  });

  test('controls-number-07: a typed value outside the limits is clamped', async ({ page }) => {
    await openGallery(page, { component: 'number-field', state: 'limits' });
    const field = page.getByRole('spinbutton', { name: 'Opacity' });
    await field.fill('7');
    await page.keyboard.press('Enter');
    expect(await value(page)).toBe(1);
    await expect(field).toHaveValue('1');
    await field.fill('-3');
    await page.keyboard.press('Enter');
    expect(await value(page)).toBe(0);
  });

  test('a number field steps with the arrows, shows its unit and rounds whole numbers', async ({ page }) => {
    await openGallery(page, { component: 'number-field', state: 'limits' });
    const field = page.getByRole('spinbutton', { name: 'Opacity' });
    await field.focus();
    await page.keyboard.press('ArrowUp');
    expect(await value(page)).toBe(0.85);
    await page.keyboard.press('Shift+ArrowDown');
    expect(await value(page)).toBe(0.845);
    await page.keyboard.press('PageDown');
    expect(await value(page)).toBe(0.345);
    await page.keyboard.press('PageUp');
    await page.keyboard.press('PageUp');
    expect(await value(page), 'the steps stop at the limit').toBe(1);
    await expect(field).toHaveAttribute('aria-valuenow', '1');
    await expect(field).toHaveAttribute('aria-valuemax', '1');
    await expect(field).toHaveAttribute('inputmode', 'decimal');

    await openGallery(page, { component: 'number-field', state: 'unit' });
    const width = page.getByRole('spinbutton', { name: 'Width' });
    await expect(width).toHaveValue('12 px');
    await width.focus();
    await expect(width, 'the full value, without the unit, while editing').toHaveValue('12');
    await width.fill('14.5px');
    await page.keyboard.press('Enter');
    expect(await value(page)).toBe(14.5);

    await openGallery(page, { component: 'number-field', state: 'integer' });
    const whole = page.getByRole('spinbutton', { name: 'Iterations' });
    await whole.fill('12.7');
    await page.keyboard.press('Enter');
    expect(await value(page)).toBe(13);

    await openGallery(page, { component: 'number-field', state: 'long' });
    const long = page.getByRole('spinbutton', { name: 'Scale' });
    await expect(long).toHaveValue('0.1235');
    await long.focus();
    await expect(long).toHaveValue('0.123456789');
  });

  test('a field that shows a rounded number is replaced, not extended, by typing into its selected text', async ({ page }) => {
    await openGallery(page, { component: 'number-field', state: 'long' });
    const field = page.getByRole('spinbutton', { name: 'Scale' });
    await expect(field).toHaveValue('0.1235');
    // The text is selected and the field focused, as the Tab key and a script do.
    await field.evaluate((input) => {
      input.select();
      input.focus();
    });
    await expect(field).toHaveValue('0.123456789');
    expect(await field.evaluate((input) => [input.selectionStart, input.selectionEnd])).toEqual([0, 11]);
    await page.keyboard.type('0.5');
    await expect(field).toHaveValue('0.5');
    await page.keyboard.press('Enter');
    expect(await value(page)).toBe(0.5);

    // A value that changes from outside while the field has the focus keeps the text selected too.
    await field.evaluate((input) => input.select());
    await page.evaluate(async () => {
      window.__ui.element.value = 0.987654321;
      await window.__ui.element.updateComplete;
    });
    await expect(field).toHaveValue('0.987654321');
    expect(await field.evaluate((input) => [input.selectionStart, input.selectionEnd])).toEqual([0, 11]);
    // A caret stays a caret: the field is not selected behind the user's back.
    await field.evaluate((input) => input.setSelectionRange(3, 3));
    await page.evaluate(async () => {
      window.__ui.element.value = 0.25;
      await window.__ui.element.updateComplete;
    });
    await expect(field).toHaveValue('0.25');
    expect(await field.evaluate((input) => input.selectionEnd - input.selectionStart)).toBe(0);
  });

  test('decimals rounds the shown number to a number of decimals; the slider says its unit', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el('div', {},
      el(lib.HeliosNumberField, { label: 'Azimuth', value: -113.2434567, decimals: 3 }),
      el(lib.HeliosNumberField, { label: 'Component', value: 0.5773502691896258, decimals: 3 }),
      el(lib.HeliosNumberField, { label: 'Whole', value: 2, decimals: 3 }),
      el(lib.HeliosNumberField, { label: 'Nearly zero', value: -0.0001, decimals: 3 }),
      el(lib.HeliosNumberField, { label: 'Width', value: 12.3456, decimals: 1, unit: 'px' }),
      el(lib.HeliosSlider, { label: 'Angle', min: -180, max: 180, value: 135, unit: '°' }),
      el(lib.HeliosSlider, { label: 'Gap', min: 0, max: 40, value: 12, unit: 'px' })), { width: 240 });
    await page.evaluate(() => Promise.all([...window.__ui.element.children].map((child) => child.updateComplete)));
    await expect(page.getByRole('spinbutton', { name: 'Azimuth' })).toHaveValue('-113.243');
    await expect(page.getByRole('spinbutton', { name: 'Component' })).toHaveValue('0.577');
    await expect(page.getByRole('spinbutton', { name: 'Whole' })).toHaveValue('2');
    await expect(page.getByRole('spinbutton', { name: 'Nearly zero' })).toHaveValue('0');
    await expect(page.getByRole('spinbutton', { name: 'Width' })).toHaveValue('12.3 px');
    await expect(page.getByRole('spinbutton', { name: 'Azimuth' })).toHaveAttribute('aria-valuetext', '-113.243');
    // The value itself is not rounded.
    expect(await page.evaluate(() => window.__ui.element.children[0].value)).toBe(-113.2434567);
    await expect(page.getByRole('slider', { name: 'Angle' })).toHaveAttribute('aria-valuetext', '135°');
    await expect(page.getByRole('slider', { name: 'Gap' })).toHaveAttribute('aria-valuetext', '12 px');
  });

  // What the field says as its value: the two attributes, and the text it shows.
  const said = (field) => field.evaluate((input) => ({ shown: input.value, text: input.getAttribute('aria-valuetext'), now: input.getAttribute('aria-valuenow'), invalid: input.getAttribute('aria-invalid') }));

  test('controls-number-08: aria-valuetext is the text the field shows: formatted at rest, in full with the focus, and after a step', async ({ page }) => {
    await openGallery(page, { component: 'number-field', state: 'long' });
    const field = page.getByRole('spinbutton', { name: 'Scale' });
    expect(await said(field)).toEqual({ shown: '0.1235', text: '0.1235', now: '0.123456789', invalid: null });
    await field.focus();
    await expect(field).toHaveValue('0.123456789');
    expect(await said(field)).toEqual({ shown: '0.123456789', text: '0.123456789', now: '0.123456789', invalid: null });
    // A step changes the last shown digit: the text said is the text shown, not a rounding of it.
    await page.keyboard.press('ArrowUp');
    expect(await said(field)).toEqual({ shown: '0.123556789', text: '0.123556789', now: '0.123556789', invalid: null });
    await field.blur();
    expect(await said(field)).toEqual({ shown: '0.1236', text: '0.1236', now: '0.123556789', invalid: null });
    // A value set from code, with the focus and without it.
    await page.evaluate(async () => {
      window.__ui.element.value = 905.1524672474568;
      await window.__ui.element.updateComplete;
    });
    expect(await said(field)).toEqual({ shown: '905.2', text: '905.2', now: '905.1524672474568', invalid: null });
    await field.focus();
    await expect(field).toHaveValue('905.1524672');
    expect(await said(field)).toMatchObject({ shown: '905.1524672', text: '905.1524672' });

    // The unit is said where the field shows it.
    await openGallery(page, { component: 'number-field', state: 'unit' });
    const width = page.getByRole('spinbutton', { name: 'Width' });
    expect(await said(width)).toEqual({ shown: '12 px', text: '12 px', now: '12', invalid: null });
    await width.focus();
    await expect(width).toHaveValue('12');
    expect(await said(width)).toEqual({ shown: '12', text: '12', now: '12', invalid: null });
  });

  test('controls-number-09: while a draft is typed the field says the draft, and its value again after Enter, Escape and leaving', async ({ page }) => {
    await openGallery(page, { component: 'number-field', state: 'limits' });
    const field = page.getByRole('spinbutton', { name: 'Opacity' });
    await field.focus();
    expect(await said(field)).toEqual({ shown: '0.8', text: '0.8', now: '0.8', invalid: null });
    // A draft that is a number: its text and its number, before any commit.
    await field.fill('0.45');
    expect(await value(page)).toBe(0.8);
    expect(await said(field)).toEqual({ shown: '0.45', text: '0.45', now: '0.45', invalid: null });
    // A draft beyond the limit is said as typed; the commit clamps it.
    await field.fill('45');
    expect(await said(field)).toEqual({ shown: '45', text: '45', now: '45', invalid: null });
    // A draft that is not a number: its text, no number, and the mark of an invalid field.
    await field.fill('45x');
    expect(await said(field)).toEqual({ shown: '45x', text: '45x', now: null, invalid: 'true' });
    // An empty draft says no value.
    await field.fill('');
    expect(await said(field)).toEqual({ shown: '', text: null, now: null, invalid: null });
    // A value that arrives from outside does not replace what the draft says.
    await field.fill('0.4');
    await page.evaluate(async () => {
      window.__ui.element.value = 0.3;
      await window.__ui.element.updateComplete;
    });
    expect(await said(field)).toEqual({ shown: '0.4', text: '0.4', now: '0.4', invalid: null });
    // Escape: the value the field holds.
    await page.keyboard.press('Escape');
    expect(await said(field)).toEqual({ shown: '0.3', text: '0.3', now: '0.3', invalid: null });
    // Enter commits: the committed value, here clamped to the limit.
    await field.fill('45');
    await page.keyboard.press('Enter');
    expect(await value(page)).toBe(1);
    expect(await said(field)).toEqual({ shown: '1', text: '1', now: '1', invalid: null });
    // Text that is not a number, then Enter: the value from before.
    await field.fill('x');
    expect(await said(field)).toEqual({ shown: 'x', text: 'x', now: null, invalid: 'true' });
    await page.keyboard.press('Enter');
    expect(await said(field)).toEqual({ shown: '1', text: '1', now: '1', invalid: null });
    // Leaving the field commits too.
    await field.fill('0.625');
    expect(await said(field)).toMatchObject({ text: '0.625', now: '0.625' });
    await field.blur();
    expect(await value(page)).toBe(0.625);
    expect(await said(field)).toEqual({ shown: '0.625', text: '0.625', now: '0.625', invalid: null });
  });

  test('an optional number field may be empty: it holds null, and a key whose default is null makes its field optional', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el('div', {},
      el(lib.HeliosNumberField, { label: 'Free', optional: true, value: null, min: 1, step: 1, placeholder: 'Auto' }),
      el(lib.HeliosNumberField, { label: 'Bound', key: 'demo.width' }),
      el(lib.HeliosNumberField, { label: 'Plain', value: 4 })), {
      width: 240,
      settings: { 'demo.width': { type: 'number', default: null, ui: { label: 'Width', min: 1, step: 1 } } },
    });
    await page.evaluate(() => Promise.all([...window.__ui.element.children].map((child) => child.updateComplete)));
    const state = () => page.evaluate(() => [...window.__ui.element.children].map((child) => [child.value, child.optional, child.querySelector('input').value, child.querySelector('input').getAttribute('aria-valuenow')]));
    // Empty: no number, nothing announced as a value, the placeholder in its place.
    expect(await state()).toEqual([[null, true, '', null], [null, true, '', null], [4, false, '4', '4']]);
    const free = page.getByRole('spinbutton', { name: 'Free' });
    await expect(free).toHaveAttribute('placeholder', 'Auto');
    await page.evaluate(() => {
      window.changes = [];
      window.__ui.element.addEventListener('change', (event) => window.changes.push([event.target.label, event.detail.value]));
    });
    // The up arrow starts an empty field from its least value.
    await free.focus();
    await page.keyboard.press('ArrowUp');
    expect(await page.evaluate(() => window.__ui.element.children[0].value)).toBe(2);
    await free.fill('640.4');
    await page.keyboard.press('Enter');
    await expect(free).toHaveAttribute('aria-valuenow', '640');
    // Cleared, it holds nothing again.
    await free.fill('');
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.changes)).toEqual([['Free', 2], ['Free', 640], ['Free', null]]);
    // The bound field writes its key and shows the mark of a change; cleared, the key holds nothing (the choice of the user, as any value set is).
    const bound = page.getByRole('spinbutton', { name: 'Bound' });
    await bound.fill('800');
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => [window.__ui.settings.get('demo.width'), window.__ui.settings.status('demo.width').state])).toEqual([800, 'changed']);
    await bound.fill('');
    await bound.blur();
    expect(await page.evaluate(() => [window.__ui.settings.get('demo.width'), window.__ui.settings.status('demo.width').state])).toEqual([null, 'changed']);
    // A field that is not optional restores its number.
    const plain = page.getByRole('spinbutton', { name: 'Plain' });
    await plain.fill('');
    await page.keyboard.press('Enter');
    await expect(plain).toHaveValue('4');
    expect(await page.evaluate(() => window.__ui.element.children[2].value)).toBe(4);
  });
});

test.describe('controls: value control', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('controls-value-01: in a 170 pixel column the field is at least 42 wide and the slider at least 30', async ({ page }) => {
    for (const size of ['pointer', 'touch']) {
      await openGallery(page, { component: 'value-control', state: 'narrow', size });
      const host = await rect(page);
      const slider = await rect(page, '.helios-value-control__slider');
      const field = await rect(page, '.helios-value-control__field');
      expect(host.width).toBe(170);
      expect(field.width).toBeGreaterThanOrEqual(42);
      expect(slider.width).toBeGreaterThanOrEqual(30);
      expect(slider.right).toBeLessThanOrEqual(field.left);
      expect(field.right).toBeLessThanOrEqual(host.right + 0.5);
    }
  });

  test('controls-value-02: a typed value beyond the soft range is kept and the thumb rests at the end', async ({ page }) => {
    await openGallery(page, { component: 'value-control', state: 'default' });
    await record(page);
    const field = page.getByRole('spinbutton', { name: 'Node size', exact: true });
    await field.fill('50');
    await page.keyboard.press('Enter');
    await settled(page);
    expect(await value(page)).toBe(50);
    const slider = page.getByRole('slider', { name: 'Node size slider' });
    await expect(slider).toHaveAttribute('aria-valuetext', '50');
    await expect(slider).toHaveAttribute('aria-valuenow', '3');
    const track = await rect(page, '.helios-value-control__slider');
    const thumb = await rect(page, '.helios-slider__thumb');
    expect(Math.abs(thumb.right - track.right)).toBeLessThanOrEqual(1);
    expect((await events(page, 'change')).map((event) => event.value)).toEqual([50]);
    // The hard range still holds.
    await field.fill('500');
    await page.keyboard.press('Enter');
    expect(await value(page)).toBe(100);
    // Moving the thumb brings the value back into the soft range.
    await slider.focus();
    await page.keyboard.press('ArrowLeft');
    expect(await value(page)).toBe(2.99);
  });

  test('controls-value-03: one drag is one change on the host; the children\'s events do not leave it', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosValueControl, { label: 'Node size', min: 0, max: 100, softMin: 0, softMax: 4, step: 0.01, value: 1 }), { width: 260 });
    await record(page);
    const track = await rect(page, '.helios-value-control__slider');
    const thumb = await rect(page, '.helios-slider__thumb');
    // The value 2 of 0 to 4 is the middle of the track.
    await drag(page, thumb, { x: track.left + track.width / 2, y: thumb.y }, { paced: true });
    await settled(page);
    const seen = await events(page);
    expect(seen.filter((event) => event.type === 'change')).toHaveLength(1);
    expect(seen.filter((event) => event.type === 'input').length).toBeGreaterThan(1);
    expect(seen.every((event) => event.host), 'every event comes from the value control').toBe(true);
    // Some engines round the pointer to whole pixels: one pixel is 0.02 here.
    const final = await value(page);
    expect(Math.abs(final - 2)).toBeLessThanOrEqual(0.04);
    expect(seen.at(-1)).toMatchObject({ type: 'change', value: final });
    // The field followed the drag.
    await expect(page.getByRole('spinbutton', { name: 'Node size', exact: true })).toHaveValue(String(final));
  });

  test('controls-value-04: with step 1 every value of a drag is a whole number', async ({ page }) => {
    await openGallery(page, { component: 'value-control', state: 'integer' });
    await record(page);
    const track = await rect(page, '.helios-value-control__slider');
    const thumb = await rect(page, '.helios-slider__thumb');
    await drag(page, thumb, { x: track.left + track.width * 0.83, y: thumb.y }, { steps: 14 });
    const seen = await events(page);
    expect(seen.length).toBeGreaterThan(3);
    expect(seen.every((event) => Number.isInteger(event.value))).toBe(true);
    expect(new Set(seen.map((event) => event.value)).size).toBeGreaterThan(2);
  });

  test('controls-value-05: with no finite soft range the slider is absent and the field fills the control', async ({ page }) => {
    await openGallery(page, { component: 'value-control', state: 'field' });
    expect(await page.evaluate(() => ({
      sliders: window.__ui.element.querySelectorAll('helios-slider, [role="slider"], input[type="range"]').length,
      marked: window.__ui.element.hasAttribute('data-no-slider'),
    }))).toEqual({ sliders: 0, marked: true });
    const host = await rect(page);
    const field = await rect(page, 'input');
    expect(Math.abs(field.width - host.width)).toBeLessThanOrEqual(1);
    await page.getByRole('spinbutton', { name: 'Seed' }).fill('1234');
    await page.keyboard.press('Enter');
    expect(await value(page)).toBe(1234);
    // The slider appears when a range is given, and goes when it is hidden.
    const counts = await page.evaluate(async () => {
      const { element } = window.__ui;
      element.max = 5000;
      await element.updateComplete;
      const shown = element.querySelectorAll('helios-slider').length;
      element.slider = false;
      await element.updateComplete;
      return { shown, hidden: element.querySelectorAll('helios-slider').length };
    });
    expect(counts).toEqual({ shown: 1, hidden: 0 });
  });

  test('controls-value-06: Shift with an arrow is a tenth of a step, or 1 on a control of whole numbers', async ({ page }) => {
    await openGallery(page, { component: 'value-control', state: 'default' });
    await page.getByRole('slider', { name: 'Node size slider' }).focus();
    await page.keyboard.press('Shift+ArrowRight');
    expect(await value(page)).toBe(1.001);
    await page.keyboard.press('ArrowRight');
    expect(await value(page)).toBe(1.011);
    // The same fine step from the field.
    await page.getByRole('spinbutton', { name: 'Node size', exact: true }).focus();
    await page.keyboard.press('Shift+ArrowUp');
    expect(await value(page)).toBe(1.012);

    await openGallery(page, { component: 'value-control', state: 'integer' });
    await page.getByRole('slider', { name: 'Iterations slider' }).focus();
    await page.keyboard.press('Shift+ArrowRight');
    expect(await value(page)).toBe(11);
  });

  test('controls-value-07: the slider is named "label slider" and the field "label"', async ({ page }) => {
    await openGallery(page, { component: 'value-control', state: 'bound' });
    await expect(page.getByRole('slider', { name: 'Node size slider', exact: true })).toBeVisible();
    await expect(page.getByRole('spinbutton', { name: 'Node size', exact: true })).toBeVisible();
    // Two tab stops, and neither child is bound to the key itself.
    expect(await page.evaluate(() => {
      const { element } = window.__ui;
      return {
        stops: [...element.querySelectorAll('*')].filter((node) => node.tabIndex >= 0 && !node.disabled).length,
        keys: [...element.querySelectorAll('helios-slider, helios-number-field')].map((child) => child.key),
        soft: [element.softMin, element.softMax, element.min, element.max],
      };
    })).toEqual({ stops: 2, keys: ['', ''], soft: [0.25, 3, 0, 100] });
  });

  test('controls-value-08: the hint describes the part that takes the focus first, the slider, or the field when there is no slider, and no other part', async ({ page, browserName }) => {
    await openGallery(page, { component: 'value-control', state: 'bound' });
    const HINT = 'How large the nodes are drawn.';
    const said = (hint) => page.evaluate(async (hint) => {
      const { element } = window.__ui;
      if (hint !== undefined) element.hint = hint;
      await element.updateComplete;
      await Promise.all([...element.querySelectorAll('helios-slider, helios-number-field')].map((part) => part.updateComplete));
      const of = (selector) => (element.querySelector(selector) ? element.querySelector(selector).getAttribute('aria-description') : undefined);
      return { host: element.getAttribute('aria-description'), slider: of('input[type="range"]'), field: of('[role="spinbutton"]') };
    }, hint);
    expect(await said(HINT)).toEqual({ host: null, slider: HINT, field: null });
    const slider = page.getByRole('slider', { name: 'Node size slider', exact: true });
    const field = page.getByRole('spinbutton', { name: 'Node size', exact: true });
    await expect(slider).toHaveAccessibleDescription(HINT);
    await expect(field).toHaveAccessibleDescription('');
    // The tooltip of the row is one: it stays while the focus goes from the slider to the field.
    const tooltip = page.getByRole('tooltip');
    // (Safari gives Tab to fields only, and Option+Tab to everything.)
    const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
    await field.focus();
    await page.keyboard.press(`Shift+${tab}`);
    await expect(slider).toBeFocused();
    await expect(tooltip).toHaveText(HINT);
    await page.keyboard.press(tab);
    await expect(field).toBeFocused();
    await expect(tooltip).toHaveText(HINT);
    // A hint that changes is followed by the description and by the tooltip that is shown.
    expect(await said('How large each node is.')).toEqual({ host: null, slider: 'How large each node is.', field: null });
    await expect(tooltip).toHaveText('How large each node is.');
    // Without a slider the field is the first part.
    await page.evaluate(() => { window.__ui.element.slider = false; });
    expect(await said()).toEqual({ host: null, slider: undefined, field: 'How large each node is.' });
    await expect(field).toHaveAccessibleDescription('How large each node is.');
    await page.evaluate(() => { window.__ui.element.slider = true; });
    expect(await said()).toEqual({ host: null, slider: 'How large each node is.', field: null });
    // No hint: no description, and no tooltip.
    expect(await said('')).toEqual({ host: null, slider: null, field: null });
    await expect(tooltip).toHaveCount(0);
  });

  test('a disabled composite dims once: its parts keep their own opacity', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosValueControl, { label: 'Opacity', min: 0, max: 1, value: 0.4, disabled: true }), { width: 240 });
    const opacity = await page.evaluate(() => {
      const element = window.__ui.element;
      return {
        host: Number(getComputedStyle(element).opacity),
        slider: Number(getComputedStyle(element.sliderElement).opacity),
        field: Number(getComputedStyle(element.fieldElement).opacity),
        alone: (() => {
          const single = new window.__ui.lib.HeliosSlider();
          single.disabled = true;
          element.parentNode.append(single);
          return single;
        })(),
      };
    });
    expect(opacity.host).toBeLessThan(1);
    expect(opacity.slider).toBe(1);
    expect(opacity.field).toBe(1);
    // A disabled control on its own still dims.
    expect(await page.evaluate(async () => {
      const single = window.__ui.element.parentNode.lastElementChild;
      await single.updateComplete;
      return Number(getComputedStyle(single).opacity);
    })).toBe(opacity.host);
  });

  test('typing in the field moves the thumb before the commit', async ({ page }) => {
    await openGallery(page, { component: 'value-control', state: 'default' });
    await record(page);
    const before = await rect(page, '.helios-slider__thumb');
    await page.getByRole('spinbutton', { name: 'Node size', exact: true }).fill('2.5');
    await settled(page);
    const after = await rect(page, '.helios-slider__thumb');
    expect(after.x).toBeGreaterThan(before.x + 10);
    expect(await events(page, 'change'), 'nothing is committed while typing').toEqual([]);
    expect(await value(page)).toBe(1);
    await page.keyboard.press('Escape');
    await settled(page);
    expect(Math.abs((await rect(page, '.helios-slider__thumb')).x - before.x), 'cancelling the edit returns the thumb').toBeLessThanOrEqual(1);
  });

  test('the field of a value control says its draft while it is typed, and the slider follows a draft that is a number', async ({ page }) => {
    await openGallery(page, { component: 'value-control', state: 'default' });
    const field = page.getByRole('spinbutton', { name: 'Node size', exact: true });
    const slider = page.getByRole('slider', { name: 'Node size slider' });
    const said = (part) => part.evaluate((input) => [input.getAttribute('aria-valuetext'), input.getAttribute('aria-valuenow'), input.getAttribute('aria-invalid')]);
    await field.focus();
    await field.fill('2.5');
    expect(await value(page)).toBe(1);
    expect(await said(field)).toEqual(['2.5', '2.5', null]);
    expect(await said(slider)).toEqual(['2.5', '2.5', null]);
    // Text that is not a number: the field says the text; the slider returns to the value the control holds.
    await field.fill('2.5q');
    await settled(page);
    expect(await said(field)).toEqual(['2.5q', null, 'true']);
    expect(await said(slider)).toEqual(['1', '1', null]);
    await page.keyboard.press('Escape');
    await settled(page);
    expect(await said(field)).toEqual(['1', '1', null]);
    expect(await said(slider)).toEqual(['1', '1', null]);
  });
});

test.describe('controls: interval', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  // A point on the line of the track, by fraction.
  const at = async (page, fraction) => {
    const line = await rect(page, '.helios-interval__line');
    return { x: line.left + line.width * fraction, y: line.y };
  };

  test('controls-interval-01: the minimum stops at the maximum, which does not move', async ({ page }) => {
    await openGallery(page, { component: 'interval', state: 'default' });
    await record(page);
    const thumb = await rect(page, '.helios-interval__thumb', 0);
    await drag(page, thumb, await at(page, 0.95));
    await settled(page);
    expect(await value(page)).toEqual([70, 70]);
    const seen = await events(page);
    expect(seen.every((event) => event.value[1] === 70 && event.value[0] <= 70)).toBe(true);
    // And the maximum stops at the minimum.
    await openGallery(page, { component: 'interval', state: 'default' });
    await drag(page, await rect(page, '.helios-interval__thumb', 1), await at(page, 0.05));
    expect(await value(page)).toEqual([30, 30]);
  });

  test('controls-interval-02: with allow-reverse the minimum passes the maximum', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosInterval, { label: 'Size range', min: 0, max: 50, step: 1, allowReverse: true, value: [1, 2] }), { width: 320 });
    await record(page);
    await drag(page, await rect(page, '.helios-interval__thumb', 0), await at(page, 12 / 50));
    await settled(page);
    expect(await value(page)).toEqual([12, 2]);
    expect((await events(page, 'change')).map((event) => event.value)).toEqual([[12, 2]]);
    // The fill is drawn between the two, whichever is larger.
    const fill = await rect(page, '.helios-interval__fill');
    const low = await at(page, 2 / 50);
    const high = await at(page, 12 / 50);
    expect(Math.abs(fill.left - low.x)).toBeLessThanOrEqual(1.5);
    expect(Math.abs(fill.right - high.x)).toBeLessThanOrEqual(1.5);
    await expect(page.getByRole('spinbutton', { name: 'Minimum' })).toHaveValue('12');
  });

  test('controls-interval-03: a press on the track takes the nearer thumb', async ({ page }) => {
    await openGallery(page, { component: 'interval', state: 'default' });
    // Some engines round the pointer to whole pixels, which is less than one unit here.
    const near = (actual, wanted) => Math.abs(actual - wanted) <= 1;
    let point = await at(page, 0.1);
    await page.mouse.click(point.x, point.y);
    let pair = await value(page);
    expect(near(pair[0], 10) && pair[1] === 70, `${pair}`).toBe(true);
    point = await at(page, 0.9);
    await page.mouse.click(point.x, point.y);
    const first = pair[0];
    pair = await value(page);
    expect(pair[0] === first && near(pair[1], 90), `${pair}`).toBe(true);

    await openGallery(page, { component: 'interval', state: 'same' });
    point = await at(page, 0.6);
    await page.mouse.click(point.x, point.y);
    pair = await value(page);
    expect(pair[0] === 50 && near(pair[1], 60), `after both thumbs, the second: ${pair}`).toBe(true);
    await openGallery(page, { component: 'interval', state: 'same' });
    point = await at(page, 0.4);
    await page.mouse.click(point.x, point.y);
    pair = await value(page);
    expect(near(pair[0], 40) && pair[1] === 50, `before both thumbs, the first: ${pair}`).toBe(true);
  });

  test('controls-interval-04: the track lets a vertical swipe scroll the panel', async ({ page, browserName }) => {
    await openGallery(page, { component: 'interval', state: 'default' });
    expect(await page.evaluate(() => getComputedStyle(window.__ui.element.querySelector('.helios-interval__track')).touchAction)).toBe('pan-y');
    // A touch that is cancelled because the page scrolls changes nothing.
    await record(page);
    await page.evaluate(() => {
      const track = window.__ui.element.querySelector('.helios-interval__track');
      const box = track.getBoundingClientRect();
      const init = { pointerId: 7, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true, composed: true, clientX: box.left + box.width * 0.5, clientY: box.top + box.height / 2, button: 0, buttons: 1 };
      track.dispatchEvent(new PointerEvent('pointerdown', init));
      track.dispatchEvent(new PointerEvent('pointermove', { ...init, clientY: init.clientY + 3 }));
      track.dispatchEvent(new PointerEvent('pointercancel', { ...init, clientY: init.clientY + 3, buttons: 0 }));
    });
    await settled(page);
    expect(await value(page)).toEqual([30, 70]);
    expect(await events(page)).toEqual([]);

    test.skip(browserName !== 'chromium', 'real touch gestures are driven through the Chromium debugging protocol');
    await page.evaluate(() => {
      const { scope } = window.__ui;
      const body = document.createElement('div');
      body.id = 'panel-body';
      body.style.cssText = 'block-size: 120px; inline-size: 300px; overflow: auto;';
      const filler = document.createElement('div');
      filler.style.blockSize = '600px';
      scope.parentNode.append(body);
      body.append(scope, filler);
    });
    const client = await page.context().newCDPSession(page);
    await client.send('Emulation.setTouchEmulationEnabled', { enabled: true });
    const start = await at(page, 0.5);
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: start.x, y: start.y }] });
    for (let step = 1; step <= 8; step += 1) {
      await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: start.x, y: start.y - step * 8 }] });
    }
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(() => page.evaluate(() => document.getElementById('panel-body').scrollTop)).toBeGreaterThan(20);
    expect(await value(page)).toEqual([30, 70]);
  });

  test('controls-interval-05: one drag is one change with both values; two keys change in one transaction', async ({ page }) => {
    await openGallery(page, { component: 'interval', state: 'default' });
    await record(page);
    await drag(page, await rect(page, '.helios-interval__thumb', 1), await at(page, 0.9), { paced: true });
    await settled(page);
    const changes = await events(page, 'change');
    expect(changes).toHaveLength(1);
    expect(changes[0].value).toEqual([30, 90]);
    expect((await events(page, 'input')).length).toBeGreaterThan(1);
    expect((await events(page)).every((event) => event.host && event.value.length === 2)).toBe(true);

    await openGallery(page, { component: 'interval', state: 'keys' });
    await page.evaluate(() => {
      const { settings } = window.__ui;
      window.transactions = [];
      window.notices = [];
      let open = null;
      const transaction = settings.transaction.bind(settings);
      const set = settings.set.bind(settings);
      settings.transaction = (run) => {
        const outer = open === null;
        if (outer) open = [];
        try {
          return transaction(run);
        } finally {
          if (outer) {
            window.transactions.push(open);
            open = null;
          }
        }
      };
      settings.set = (key, value, options) => {
        if (open) open.push(key);
        else window.transactions.push([key]);
        return set(key, value, options);
      };
      settings.subscribe('demo', (change) => window.notices.push(change.key));
    });
    // The fill moves both ends: from 2 and 12 of 0 to 50, by a fifth of the track.
    const from = await at(page, 7 / 50);
    await drag(page, from, { x: (await at(page, 17 / 50)).x, y: from.y });
    await settled(page);
    const result = await page.evaluate(() => ({
      low: window.__ui.settings.get('demo.sizeMin'),
      high: window.__ui.settings.get('demo.sizeMax'),
      transactions: window.transactions,
      notices: window.notices,
      state: window.__ui.element.getAttribute('data-state'),
    }));
    expect(result.high - result.low, 'both ends moved by the same amount').toBe(10);
    expect(Math.abs(result.low - 12)).toBeLessThanOrEqual(1);
    expect(result.transactions.length).toBeGreaterThan(0);
    for (const keys of result.transactions) expect(keys, 'both keys are written inside one transaction').toEqual(['demo.sizeMin', 'demo.sizeMax']);
    expect(new Set(result.notices)).toEqual(new Set(['demo.sizeMin', 'demo.sizeMax']));
    expect(result.state).toBe('changed');
    // Changed when either key is; default again after a reset of both.
    const states = await page.evaluate(async () => {
      const { element, settings } = window.__ui;
      settings.reset('demo.sizeMin');
      await element.updateComplete;
      const one = element.getAttribute('data-state');
      element.reset();
      await element.updateComplete;
      return { one, both: element.getAttribute('data-state'), value: element.value };
    });
    expect(states).toEqual({ one: 'changed', both: 'default', value: [2, 12] });
  });

  test('controls-interval-06: dragging the fill moves both ends and keeps the span at the range ends', async ({ page }) => {
    await openGallery(page, { component: 'interval', state: 'default' });
    await record(page);
    const middle = await at(page, 0.5);
    await drag(page, middle, { x: (await at(page, 0.6)).x, y: middle.y });
    await settled(page);
    const moved = await value(page);
    expect(moved[1] - moved[0], 'the span is kept').toBe(40);
    expect(Math.abs(moved[0] - 40)).toBeLessThanOrEqual(1);
    expect(await events(page, 'change')).toHaveLength(1);
    await drag(page, await at(page, 0.6), { x: (await at(page, 1)).x + 60, y: middle.y });
    expect(await value(page), 'the span of 40 is kept at the end of the range').toEqual([60, 100]);
    await drag(page, await at(page, 0.8), { x: (await at(page, 0)).x - 80, y: middle.y });
    expect(await value(page)).toEqual([0, 40]);
    // With range-drag off, a press on the fill takes the nearer thumb instead.
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosInterval, { label: 'Degree', min: 0, max: 100, step: 1, rangeDrag: false, value: [30, 70] }), { width: 320 });
    const point = await at(page, 0.45);
    await page.mouse.click(point.x, point.y);
    const taken = await value(page);
    expect(Math.abs(taken[0] - 45) <= 1 && taken[1] === 70, `${taken}`).toBe(true);
  });

  test('controls-interval-07: the group and its four parts have their names', async ({ page }) => {
    await openGallery(page, { component: 'interval', state: 'default' });
    const group = page.getByRole('group', { name: 'Degree' });
    await expect(group).toBeVisible();
    await expect(group.getByRole('spinbutton', { name: 'Minimum', exact: true })).toHaveValue('30');
    await expect(group.getByRole('slider', { name: 'Minimum slider', exact: true })).toHaveAttribute('aria-valuenow', '30');
    await expect(group.getByRole('slider', { name: 'Maximum slider', exact: true })).toHaveAttribute('aria-valuenow', '70');
    await expect(group.getByRole('spinbutton', { name: 'Maximum', exact: true })).toHaveValue('70');
    // The order of the tab stops is the order on screen.
    const order = [];
    for (let stop = 0; stop < 4; stop += 1) {
      await page.keyboard.press('Tab');
      order.push(await page.evaluate(() => document.activeElement.getAttribute('aria-label')));
    }
    expect(order).toEqual(['Minimum', 'Minimum slider', 'Maximum slider', 'Maximum']);
  });

  test('controls-interval-08: narrower than 8em and 54 pixels the track takes a row of its own, with the fields under its two ends; the order and the names stay', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosInterval, { label: 'Degree', min: 0, max: 12, step: 1, value: [0, 12] }), { width: 280, size: 'touch' });
    const layout = () => page.evaluate(() => {
      const host = window.__ui.element;
      const box = (element) => { const r = element.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; };
      return {
        host: box(host),
        em: parseFloat(getComputedStyle(host).fontSize),
        order: [...host.querySelectorAll('.helios-interval__field, .helios-interval__track')].map((part) => (part.classList.contains('helios-interval__track') ? 'track' : 'field')),
        track: box(host.querySelector('.helios-interval__track')),
        fields: [...host.querySelectorAll('.helios-interval__field')].map(box),
        thumbs: [...host.querySelectorAll('.helios-interval__thumb')].map(box),
        names: [...host.querySelectorAll('input, [role="slider"]')].map((element) => element.getAttribute('aria-label')),
      };
    });
    const resize = async (width, font = '') => {
      await page.evaluate(([width, font]) => {
        window.__ui.element.parentElement.style.inlineSize = `${width}px`;
        window.__ui.element.style.fontSize = font;
      }, [width, font]);
      return layout();
    };
    // The stops of the Tab key, from the first field.
    const stops = async () => {
      await page.getByRole('spinbutton', { name: 'Minimum', exact: true }).focus();
      const order = [await page.evaluate(() => document.activeElement.getAttribute('aria-label'))];
      for (let stop = 0; stop < 3; stop += 1) {
        await page.keyboard.press('Tab');
        order.push(await page.evaluate(() => document.activeElement.getAttribute('aria-label')));
      }
      return order;
    };
    const names = ['Minimum', 'Minimum slider', 'Maximum slider', 'Maximum'];

    // Wide: one row, the track between the fields.
    const wide = await layout();
    expect(wide.em).toBe(13);
    expect(wide.host.height).toBe(36);
    expect(wide.fields[0].right).toBeLessThanOrEqual(wide.track.left);
    expect(wide.track.right).toBeLessThanOrEqual(wide.fields[1].left);
    expect(wide.order).toEqual(['field', 'track', 'field']);
    expect(wide.names).toEqual(names);
    expect(await stops()).toEqual(names);

    // 125 pixels: the interval of the Mapping panel in a page of 1280 pixels zoomed to 200%. The track has the
    // first row and the whole width; the fields stand under its two ends, on one row.
    const narrow = await resize(125);
    expect(narrow.host.width).toBe(125);
    expect([narrow.track.left, narrow.track.right, narrow.track.top]).toEqual([narrow.host.left, narrow.host.right, narrow.host.top]);
    expect(narrow.track.height).toBe(36);
    expect(narrow.fields[0].top).toBe(narrow.track.bottom + 5);
    expect(narrow.fields[1].top).toBe(narrow.fields[0].top);
    expect(narrow.fields[0].left).toBe(narrow.host.left);
    expect(narrow.fields[1].right).toBe(narrow.host.right);
    expect(narrow.fields[0].right).toBeLessThan(narrow.fields[1].left);
    expect(narrow.host.height).toBe(36 + 5 + narrow.fields[0].height);
    // The two thumbs of the touch size, at the two ends of the range, are apart by more than their width.
    expect(narrow.thumbs.map((thumb) => thumb.width)).toEqual([22, 22]);
    expect(narrow.thumbs[1].left - narrow.thumbs[0].right).toBeGreaterThan(22);
    // The parts are in the same order in the document, have the same names, and the Tab key meets them in that order.
    expect(narrow.order).toEqual(wide.order);
    expect(narrow.names).toEqual(names);
    expect(await stops()).toEqual(names);
    // The thumbs work there: the keys of a slider, and a press on the track beside the fill.
    await page.getByRole('slider', { name: 'Minimum slider' }).focus();
    await page.keyboard.press('ArrowRight');
    expect(await value(page)).toEqual([1, 12]);
    await page.evaluate(async () => {
      window.__ui.element.value = [4, 8];
      await window.__ui.element.updateComplete;
    });
    const line = await rect(page, '.helios-interval__line');
    await page.mouse.click(line.left + line.width * 0.92, line.y);
    expect(await value(page)).toEqual([4, 11]);
    await page.evaluate(async () => {
      window.__ui.element.value = [0, 12];
      await window.__ui.element.updateComplete;
    });

    // The width where it changes: the fields at 4em each, the two gaps, and two thumbs of the touch size (44 pixels).
    const under = await resize(8 * 13 + 53);
    expect(under.track.width).toBe(157);
    expect(under.fields[0].top).toBeGreaterThan(under.track.bottom);
    const at = await resize(8 * 13 + 54);
    expect(at.host.height).toBe(36);
    expect(at.track.width).toBe(44);
    expect(at.fields.map((field) => field.width)).toEqual([52, 52]);
    // It follows the size of the text, as the fields do: at 16 pixels the same 170 pixels are too narrow.
    expect((await resize(170)).host.height).toBe(36);
    const larger = await resize(170, '16px');
    expect(larger.em).toBe(16);
    expect(larger.track.width).toBe(170);
    expect(larger.fields[0].top).toBeGreaterThan(larger.track.bottom);
    // A container takes no width from its content: in a place sized by its content the control brings the width
    // it names, the one it had there (two fields of 4em, the two gaps and the least track of 20 pixels). That is
    // too narrow for a track between the fields, so the track has its own row.
    await page.evaluate(() => {
      window.__ui.element.style.fontSize = '';
      window.__ui.element.parentElement.style.inlineSize = 'max-content';
    });
    const own = await layout();
    expect(own.host.width).toBe(8 * 13 + 30);
    expect(own.track.width).toBe(8 * 13 + 30);
    expect(own.fields[0].top).toBeGreaterThan(own.track.bottom);
  });

  test('each thumb takes the keys of a slider, and each field commits the pair', async ({ page }) => {
    await openGallery(page, { component: 'interval', state: 'default' });
    await record(page);
    await page.getByRole('slider', { name: 'Minimum slider' }).focus();
    await page.keyboard.press('ArrowRight');
    expect(await value(page)).toEqual([31, 70]);
    await page.keyboard.press('End');
    expect(await value(page), 'the minimum stops at the maximum').toEqual([70, 70]);
    await page.keyboard.press('Home');
    expect(await value(page)).toEqual([0, 70]);
    // Two thumbs at the same place: the first movement decides which one is taken.
    await page.evaluate(async () => {
      window.__ui.element.value = [0, 0];
      await window.__ui.element.updateComplete;
    });
    const both = await rect(page, '.helios-interval__thumb', 0);
    await drag(page, both, { x: (await at(page, 0.7)).x, y: both.y });
    expect(await value(page), 'at the start of the range the second thumb can still be taken').toEqual([0, 70]);
    await page.getByRole('slider', { name: 'Maximum slider' }).focus();
    await page.keyboard.press('PageDown');
    expect((await value(page))[1]).toBeLessThan(70);
    const field = page.getByRole('spinbutton', { name: 'Maximum', exact: true });
    await field.fill('55');
    await page.keyboard.press('Enter');
    expect(await value(page)).toEqual([0, 55]);
    await page.getByRole('spinbutton', { name: 'Minimum', exact: true }).fill('80');
    await page.keyboard.press('Enter');
    expect(await value(page), 'a typed minimum stops at the maximum').toEqual([55, 55]);
    expect((await events(page)).every((event) => event.host && Array.isArray(event.value))).toBe(true);
  });

  test('each field of an interval says its draft while it is typed, and its end again after Escape', async ({ page }) => {
    await openGallery(page, { component: 'interval', state: 'default' });
    const said = (part) => part.evaluate((input) => [input.value, input.getAttribute('aria-valuetext'), input.getAttribute('aria-valuenow'), input.getAttribute('aria-invalid')]);
    for (const [name, end] of [['Minimum', '30'], ['Maximum', '70']]) {
      const field = page.getByRole('spinbutton', { name, exact: true });
      await field.focus();
      await field.fill('44');
      await settled(page);
      expect(await value(page), name).toEqual([30, 70]);
      expect(await said(field), name).toEqual(['44', '44', '44', null]);
      await field.fill('44z');
      await settled(page);
      expect(await said(field), name).toEqual(['44z', '44z', null, 'true']);
      await page.keyboard.press('Escape');
      await settled(page);
      expect(await said(field), name).toEqual([end, end, end, null]);
    }
  });

  test('an interval bound to one key writes the pair as one value', async ({ page }) => {
    await openGallery(page, { component: 'interval', state: 'bound' });
    await expect(page.getByRole('group', { name: 'Degree' })).toBeVisible();
    await drag(page, await rect(page, '.helios-interval__thumb', 1), await at(page, 100 / 120));
    await settled(page);
    expect(await page.evaluate(() => window.__ui.settings.get('demo.degree'))).toEqual([5, 100]);
    expect(await page.evaluate(() => window.__ui.settings.get('demo.degree') !== window.__ui.element.value)).toBe(true);
    await expect(page.locator('helios-interval')).toHaveAttribute('data-state', 'changed');
  });
});
