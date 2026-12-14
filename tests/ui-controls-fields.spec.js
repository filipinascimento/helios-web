import { test, expect } from '@playwright/test';
import { openGallery, watchPage } from './ui-helpers.js';

// Mounts an element built in the page inside a new scope. `build` gets `{ lib, el, scope, settings }`.
async function mountCustom(page, build, { settings = {}, width = 0 } = {}) {
  await openGallery(page);
  await page.evaluate(async ({ build, settings, width }) => {
    const ui = window.__ui;
    const { lib } = ui;
    const store = new lib.MemorySettings(settings);
    const scope = new lib.HeliosScope();
    scope.settings = store;
    scope.theme = 'dark';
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
  }, { build: build.toString(), settings, width });
}

const rect = (page, selector = null, index = 0) => page.evaluate(({ selector, index }) => {
  const element = selector ? window.__ui.element.querySelectorAll(selector)[index] : window.__ui.element;
  const box = element.getBoundingClientRect();
  return { width: box.width, height: box.height, left: box.left, right: box.right, top: box.top };
}, { selector, index });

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

test.describe('controls: text and search fields', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  test('controls-text-01: typing dispatches no change until Enter or blur', async ({ page }) => {
    await openGallery(page, { component: 'text-field', state: 'default' });
    await record(page);
    const field = page.getByRole('textbox', { name: 'Name' });
    await field.fill('Figure 2');
    expect(await events(page)).toEqual([]);
    expect(await value(page)).toBe('Untitled');
    await page.keyboard.press('Enter');
    expect(await events(page)).toEqual([
      { type: 'input', value: 'Figure 2', host: true },
      { type: 'change', value: 'Figure 2', host: true },
    ]);
    await field.fill('Figure 3');
    await field.blur();
    expect((await events(page, 'change')).map((event) => event.value)).toEqual(['Figure 2', 'Figure 3']);
    // Escape during an edit restores the text.
    await field.fill('Discarded');
    await page.keyboard.press('Escape');
    await expect(field).toHaveValue('Figure 3');
    expect(await events(page, 'change')).toHaveLength(2);
    // With commit-on="input" every keystroke commits.
    await openGallery(page, { component: 'text-field', state: 'live' });
    await record(page);
    await page.getByRole('textbox', { name: 'Filter' }).pressSequentially('ab');
    expect((await events(page, 'change')).map((event) => event.value)).toEqual(['a', 'ab']);
  });

  test('controls-text-01: a text field is 26 pixels high, 34 in touch mode, and fills its container', async ({ page }) => {
    await openGallery(page, { component: 'text-field', state: 'default' });
    expect(await rect(page, 'input')).toMatchObject({ height: 26, width: 220 });
    await openGallery(page, { component: 'text-field', state: 'default', size: 'touch' });
    expect((await rect(page, 'input')).height).toBe(34);
  });

  test('a text field of several lines grows to four lines and commits with Ctrl+Enter', async ({ page }) => {
    await openGallery(page, { component: 'text-field', state: 'multiline' });
    await record(page);
    const field = page.getByRole('textbox', { name: 'Notes' });
    expect(await page.evaluate(() => window.__ui.element.querySelector('textarea') !== null)).toBe(true);
    const two = (await rect(page, 'textarea')).height;
    await field.focus();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Third line');
    const three = (await rect(page, 'textarea')).height;
    expect(three).toBeGreaterThan(two);
    expect(await events(page, 'change'), 'Enter adds a line and does not commit').toEqual([]);
    for (let line = 0; line < 6; line += 1) {
      await page.keyboard.press('Enter');
      await page.keyboard.type(`More ${line}`);
    }
    const many = (await rect(page, 'textarea')).height;
    const lineHeight = (three - two);
    expect(many).toBeLessThanOrEqual(two + lineHeight * 2 + 2);
    expect(many).toBeGreaterThan(three);
    await page.keyboard.press('Control+Enter');
    const changes = await events(page, 'change');
    expect(changes).toHaveLength(1);
    expect(changes[0].value.split('\n')).toHaveLength(9);
  });

  test('controls-text-02: a search field commits once, after the pause', async ({ page }) => {
    await openGallery(page, { component: 'search-field', state: 'empty' });
    await record(page);
    const field = page.getByRole('searchbox', { name: 'Search attributes' });
    await field.pressSequentially('abc');
    expect(await events(page), 'nothing before the pause').toEqual([]);
    await expect.poll(() => events(page, 'change')).toHaveLength(1);
    await page.waitForTimeout(250);
    expect(await events(page)).toEqual([
      { type: 'input', value: 'abc', host: true },
      { type: 'change', value: 'abc', host: true },
    ]);
    // Enter commits at once, ahead of the pause.
    await field.pressSequentially('d');
    await page.keyboard.press('Enter');
    expect((await events(page, 'change')).map((event) => event.value)).toEqual(['abc', 'abcd']);
    await page.waitForTimeout(250);
    expect(await events(page, 'change'), 'the pause does not commit a second time').toHaveLength(2);
  });

  test('controls-text-03: Escape clears a search field first, and only then reaches the surface', async ({ page }) => {
    await openGallery(page, { component: 'search-field', state: 'text' });
    await record(page);
    await page.evaluate(() => {
      window.surfaceEscapes = 0;
      // A popover closes on an Escape that reaches it.
      window.__ui.scope.addEventListener('keydown', (event) => { if (event.key === 'Escape') window.surfaceEscapes += 1; });
    });
    const field = page.getByRole('searchbox', { name: 'Search attributes' });
    await expect(field).toHaveValue('deg');
    await field.focus();
    await page.keyboard.press('Escape');
    await expect(field).toHaveValue('');
    expect(await value(page)).toBe('');
    expect(await page.evaluate(() => window.surfaceEscapes), 'the first Escape clears the text').toBe(0);
    expect((await events(page, 'change')).map((event) => event.value)).toEqual(['']);
    await expect(field).toBeFocused();
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.surfaceEscapes), 'the second Escape is left for the surface').toBe(1);
  });

  test('a search field has an icon, a count and a clear button', async ({ page }) => {
    await openGallery(page, { component: 'search-field', state: 'count' });
    await record(page);
    expect(await page.evaluate(() => ({
      icon: window.__ui.element.querySelector('svg.helios-icon')?.dataset.icon,
      count: window.__ui.element.querySelector('.helios-search-field__count').textContent,
    }))).toEqual({ icon: 'search', count: '12 of 340' });
    const clear = page.getByRole('button', { name: 'Clear search' });
    await expect(clear).toBeVisible();
    await clear.click();
    await expect(page.getByRole('searchbox', { name: 'Search attributes' })).toHaveValue('');
    await expect(page.getByRole('searchbox', { name: 'Search attributes' })).toBeFocused();
    await expect(clear).toBeHidden();
    expect((await events(page, 'change')).map((event) => event.value)).toEqual(['']);
    await page.keyboard.type('x');
    await expect(clear).toBeVisible();
    // The box is one field: 26 high, the input has no border of its own.
    await openGallery(page, { component: 'search-field', state: 'empty' });
    expect(await rect(page)).toMatchObject({ height: 26, width: 220 });
    await expect(page.getByRole('button', { name: 'Clear search' })).toBeHidden();
  });

  test('controls-text-04: a value that fails the pattern is marked invalid and is not written', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosTextField, { key: 'demo.id', pattern: '[a-z_][a-z0-9_]*' }), {
      settings: { 'demo.id': { type: 'string', default: 'degree', ui: { label: 'Identifier' } } },
    });
    await record(page);
    const field = page.getByRole('textbox', { name: 'Identifier' });
    await field.fill('9 lives');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.__ui.settings.get('demo.id'))).toBe('degree');
    expect(await events(page)).toEqual([]);
    await expect(field, 'the text stays, for the user to correct').toHaveValue('9 lives');
    await field.fill('weighted_degree');
    await expect(field).not.toHaveAttribute('aria-invalid', 'true');
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => window.__ui.settings.get('demo.id'))).toBe('weighted_degree');
    // Leaving the field with text that does not match restores the stored value.
    await field.fill('Not Valid');
    await field.blur();
    await expect(field).toHaveValue('weighted_degree');
    await expect(field).not.toHaveAttribute('aria-invalid', 'true');
    expect(await page.evaluate(() => window.__ui.settings.get('demo.id'))).toBe('weighted_degree');
  });
});

test.describe('controls: colour field', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  // The platform's picker cannot be driven; its two events are what the control listens to.
  const pick = (page, hex, { close = true } = {}) => page.evaluate(({ hex, close }) => {
    const native = window.__ui.element.querySelector('input[type="color"]');
    native.value = hex;
    native.dispatchEvent(new Event('input', { bubbles: true }));
    if (close) native.dispatchEvent(new Event('change', { bubbles: true }));
  }, { hex, close });

  test('controls-color-01: the swatch is 42 by 21 pixels', async ({ page }) => {
    await openGallery(page, { component: 'color-field', state: 'hex' });
    expect(await rect(page, '.helios-color-field__swatch')).toMatchObject({ width: 42, height: 21 });
    await expect(page.getByRole('button', { name: 'Background, #27506a' })).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(window.__ui.element.querySelector('.helios-color-field__color')).backgroundColor)).toBe('rgb(39, 80, 106)');
    await expect(page.getByRole('spinbutton'), 'no opacity field for a colour without alpha').toHaveCount(0);
  });

  test('controls-color-02: bound to an array entry, the stored value stays four numbers from 0 to 1', async ({ page }) => {
    await openGallery(page, { component: 'color-field', state: 'bound' });
    await record(page);
    expect(await page.evaluate(() => window.__ui.element.effectiveFormat)).toBe('rgb01');
    await expect(page.getByRole('spinbutton', { name: 'Opacity of Background' })).toHaveValue('1');
    await pick(page, '#ff8000', { close: false });
    await settled(page);
    expect(await events(page, 'change'), 'while the picker is open the value is not final').toEqual([]);
    expect((await events(page, 'input')).length).toBe(1);
    await pick(page, '#ff8000');
    await settled(page);
    const stored = await page.evaluate(() => window.__ui.settings.get('demo.background'));
    expect(stored).toHaveLength(4);
    expect(stored.every((channel) => typeof channel === 'number' && channel >= 0 && channel <= 1)).toBe(true);
    expect(stored[0]).toBe(1);
    expect(stored[1]).toBeCloseTo(128 / 255, 6);
    expect(stored[2]).toBe(0);
    expect(stored[3]).toBe(1);
    expect(await events(page, 'change')).toHaveLength(1);
    expect(await page.evaluate(() => window.__ui.settings.get('demo.background') !== window.__ui.element.value)).toBe(true);
    // The opacity is part of the same value.
    const alpha = page.getByRole('spinbutton', { name: 'Opacity of Background' });
    await alpha.fill('0.5');
    await page.keyboard.press('Enter');
    expect((await page.evaluate(() => window.__ui.settings.get('demo.background')))[3]).toBe(0.5);
    expect((await page.evaluate(() => window.__ui.settings.get('demo.background'))).slice(0, 3)).toEqual(stored.slice(0, 3));
    await expect(page.locator('helios-color-field')).toHaveAttribute('data-state', 'changed');
  });

  test('controls-color-03: a store value that only differs by rounding does not mark the key changed', async ({ page }) => {
    await openGallery(page, { component: 'color-field', state: 'bound' });
    await record(page);
    // The picker reports the colour the control already shows.
    const hex = await page.evaluate(() => window.__ui.element.toHex(window.__ui.element.value));
    await pick(page, hex);
    await settled(page);
    expect(await events(page)).toEqual([]);
    expect(await page.evaluate(() => window.__ui.settings.status('demo.background').state)).toBe('default');
    await expect(page.locator('helios-color-field')).toHaveAttribute('data-state', 'default');
    expect(await page.evaluate(() => window.__ui.settings.get('demo.background'))).toEqual([0.05, 0.07, 0.09, 1]);
  });

  test('controls-color-04: with an opacity below 1 the swatch shows a checkerboard under the colour', async ({ page }) => {
    await openGallery(page, { component: 'color-field', state: 'alpha' });
    const shown = await page.evaluate(() => {
      const swatch = window.__ui.element.querySelector('.helios-color-field__swatch');
      return {
        board: getComputedStyle(swatch).backgroundImage,
        color: getComputedStyle(swatch.querySelector('.helios-color-field__color')).backgroundColor,
        marked: swatch.hasAttribute('data-translucent'),
      };
    });
    expect(shown.board).toContain('conic-gradient');
    expect(shown.color.replace(/\s/g, '')).toMatch(/^rgba\(245,223,176,0\.50?2?\d*\)$/);
    expect(shown.marked).toBe(true);
    await expect(page.getByRole('spinbutton', { name: 'Opacity of Outline' })).toHaveValue('0.502');
    // An opaque colour has no checkerboard.
    await openGallery(page, { component: 'color-field', state: 'hex' });
    expect(await page.evaluate(() => getComputedStyle(window.__ui.element.querySelector('.helios-color-field__swatch')).backgroundImage)).toBe('none');
  });

  test('a colour keeps its form: hexadecimal text, or an array', async ({ page }) => {
    await openGallery(page, { component: 'color-field', state: 'hex' });
    await pick(page, '#102030');
    expect(await value(page)).toBe('#102030');
    await openGallery(page, { component: 'color-field', state: 'alpha' });
    await pick(page, '#102030');
    expect(await value(page)).toBe('#10203080');
    await openGallery(page, { component: 'color-field', state: 'array' });
    await pick(page, '#ff0000');
    expect(await value(page)).toEqual([1, 0, 0]);
    // A suggestion is taken with one press.
    await openGallery(page, { component: 'color-field', state: 'swatches' });
    await record(page);
    await page.getByRole('button', { name: '#eba67d' }).click();
    expect(await value(page)).toBe('#eba67d');
    expect(await events(page, 'change')).toHaveLength(1);
  });

  test('the swatch is named "{label}, {hex}": by its own label, or by the label of its row and its colour', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el('div', {},
      el(lib.HeliosColorField, { label: 'Edge', value: '#27506a' }),
      el(lib.HeliosSettingRow, { label: 'Background' }, el(lib.HeliosColorField, { label: 'Background', value: '#102030' }))));
    await expect(page.getByRole('button', { name: 'Edge, #27506a', exact: true })).toBeVisible();
    // In a row the label is the row's (the control is labelled by it), and the colour follows it.
    const swatch = page.getByRole('button', { name: 'Background #102030', exact: true });
    await expect(swatch).toBeVisible();
    await page.evaluate(async () => {
      const field = document.querySelectorAll('helios-color-field')[1];
      field.value = '#ff8800';
      await field.updateComplete;
    });
    await expect(swatch).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Background #ff8800', exact: true })).toBeVisible();
  });

  test('pressing the swatch opens the picker, and a subclass may open its own', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => {
      class OwnPicker extends lib.HeliosColorField {
        static tag = 'test-own-picker';

        openPicker() {
          window.opened = (window.opened ?? 0) + 1;
        }
      }
      return el(OwnPicker, { label: 'Ink', value: '#a7baff' });
    });
    const swatch = page.getByRole('button', { name: 'Ink, #a7baff' });
    await swatch.click();
    await swatch.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    expect(await page.evaluate(() => window.opened)).toBe(3);
    await page.evaluate(async () => {
      window.__ui.element.disabled = true;
      await window.__ui.element.updateComplete;
      window.__ui.element.querySelector('.helios-color-field__swatch').click();
    });
    expect(await page.evaluate(() => window.opened)).toBe(3);
  });
});

test.describe('controls: check list and vector field', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

  // Pastes text into the focused field. Returns whether the paste was taken (its default prevented).
  const paste = (page, text) => page.evaluate((text) => {
    const data = new DataTransfer();
    data.setData('text/plain', text);
    // Firefox takes the text from its own two members of the event's dictionary.
    const event = new ClipboardEvent('paste', { clipboardData: data, dataType: 'text/plain', data: text, bubbles: true, cancelable: true });
    return !document.activeElement.dispatchEvent(event);
  }, text);

  test('controls-checklist-01: the value is in option order, whatever order was pressed', async ({ page }) => {
    await openGallery(page, { component: 'check-list', state: 'default' });
    await record(page);
    const group = page.getByRole('group', { name: 'Columns' });
    await group.getByRole('checkbox', { name: 'Weight' }).check();
    await group.getByRole('checkbox', { name: 'Degree' }).check();
    expect(await value(page)).toEqual(['Name', 'Degree', 'Weight']);
    await group.getByRole('checkbox', { name: 'Name' }).uncheck();
    expect(await value(page)).toEqual(['Degree', 'Weight']);
    expect((await events(page, 'change')).map((event) => event.value)).toEqual([['Name', 'Weight'], ['Name', 'Degree', 'Weight'], ['Degree', 'Weight']]);
    expect((await events(page)).every((event) => event.host)).toBe(true);
    // Space toggles the focused box.
    await group.getByRole('checkbox', { name: 'Community' }).focus();
    await page.keyboard.press('Space');
    expect(await value(page)).toEqual(['Degree', 'Community', 'Weight']);
  });

  test('controls-checklist-02: at the least or the most, the boxes that would break the limit are disabled', async ({ page }) => {
    await openGallery(page, { component: 'check-list', state: 'least' });
    const group = page.getByRole('group', { name: 'Columns' });
    await expect(group.getByRole('checkbox', { name: 'Degree' })).toBeChecked();
    await expect(group.getByRole('checkbox', { name: 'Degree' }), 'the last checked box cannot be cleared').toBeDisabled();
    await expect(group.getByRole('checkbox', { name: 'Name' })).toBeEnabled();
    await group.getByRole('checkbox', { name: 'Name' }).check();
    await expect(group.getByRole('checkbox', { name: 'Degree' })).toBeEnabled();
    await group.getByRole('checkbox', { name: 'Degree' }).uncheck();
    await expect(group.getByRole('checkbox', { name: 'Name' })).toBeDisabled();
    expect(await value(page)).toEqual(['Name']);

    await openGallery(page, { component: 'check-list', state: 'most' });
    const limited = page.getByRole('group', { name: 'Columns' });
    await expect(limited.getByRole('checkbox', { name: 'Community' })).toBeDisabled();
    await expect(limited.getByRole('checkbox', { name: 'Weight' })).toBeDisabled();
    await limited.getByRole('checkbox', { name: 'Name' }).uncheck();
    await expect(limited.getByRole('checkbox', { name: 'Community' })).toBeEnabled();
  });

  test('controls-checklist-03: the "all" box is mixed with some checked, and pressing it checks all', async ({ page }) => {
    await openGallery(page, { component: 'check-list', state: 'all' });
    await record(page);
    const group = page.getByRole('group', { name: 'Columns' });
    const all = group.getByRole('checkbox', { name: 'All columns' });
    await expect(all).toHaveAttribute('aria-checked', 'mixed');
    expect(await page.evaluate(() => window.__ui.element.querySelector('input').indeterminate)).toBe(true);
    await all.click();
    expect(await value(page)).toEqual(['Name', 'Degree', 'Community', 'Weight']);
    await expect(all).toBeChecked();
    await expect(all).not.toHaveAttribute('aria-checked', 'mixed');
    await all.click();
    expect(await value(page)).toEqual([]);
    await expect(all).not.toBeChecked();
    expect(await events(page, 'change')).toHaveLength(2);
    await group.getByRole('checkbox', { name: 'Degree' }).check();
    await expect(all).toHaveAttribute('aria-checked', 'mixed');
  });

  test('a check list bound to a key writes an array of its own', async ({ page }) => {
    await openGallery(page, { component: 'check-list', state: 'bound' });
    const group = page.getByRole('group', { name: 'Columns' });
    await expect(group.getByRole('checkbox')).toHaveCount(4);
    await group.getByRole('checkbox', { name: 'Weight' }).check();
    expect(await page.evaluate(() => window.__ui.settings.get('demo.columns'))).toEqual(['Name', 'Degree', 'Weight']);
    await page.evaluate(() => window.__ui.settings.set('demo.columns', ['Community']));
    await expect(group.getByRole('checkbox', { name: 'Community' })).toBeChecked();
    await expect(group.getByRole('checkbox', { name: 'Name' })).not.toBeChecked();
  });

  test('controls-vector-01: changing one component dispatches one change with the whole array', async ({ page }) => {
    await openGallery(page, { component: 'vector-field', state: 'default' });
    await record(page);
    const group = page.getByRole('group', { name: 'Light' });
    await expect(group.getByRole('spinbutton')).toHaveCount(3);
    const y = group.getByRole('spinbutton', { name: 'Light y' });
    await y.fill('0.25');
    await page.keyboard.press('Enter');
    expect(await events(page)).toEqual([
      { type: 'input', value: [0.3, 0.25, -0.7], host: true },
      { type: 'change', value: [0.3, 0.25, -0.7], host: true },
    ]);
    expect(await value(page)).toEqual([0.3, 0.25, -0.7]);
    // The captions are drawn and the fields share the width.
    expect(await page.evaluate(() => [...window.__ui.element.querySelectorAll('.helios-vector-field__caption')].map((caption) => caption.textContent))).toEqual(['x', 'y', 'z']);
    const widths = await page.evaluate(() => [...window.__ui.element.querySelectorAll('.helios-vector-field__component')].map((part) => part.getBoundingClientRect().width));
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
  });

  test('controls-vector-02: a pasted list fills every component', async ({ page }) => {
    await openGallery(page, { component: 'vector-field', state: 'default' });
    await record(page);
    const first = page.getByRole('spinbutton', { name: 'Light x' });
    await first.focus();
    await paste(page, '1, 2, 3');
    await settled(page);
    expect(await value(page)).toEqual([1, 2, 3]);
    expect((await events(page, 'change')).map((event) => event.value)).toEqual([[1, 2, 3]]);
    await expect(page.getByRole('spinbutton', { name: 'Light z' })).toHaveValue('3');
    // One number is an ordinary paste: it is left to the field.
    expect(await paste(page, '7'), 'the paste is not taken').toBe(false);
    expect(await value(page)).toEqual([1, 2, 3]);
  });

  test('controls-vector-03: with normalized, a committed vector has unit length', async ({ page }) => {
    await openGallery(page, { component: 'vector-field', state: 'normalized' });
    const group = page.getByRole('group', { name: 'Direction' });
    await group.getByRole('spinbutton', { name: 'Direction x' }).fill('3');
    await page.keyboard.press('Enter');
    // 3, 0, 0.8 rescaled to unit length.
    const committed = await value(page);
    expect(Math.hypot(...committed)).toBeCloseTo(1, 9);
    expect(committed[1]).toBe(0);
    await paste(page, '3 0 4');
    expect(await value(page)).toEqual([0.6, 0, 0.8]);
  });

  test('a vector field of two components with its own captions, bound to a key', async ({ page }) => {
    await openGallery(page, { component: 'vector-field', state: 'two' });
    await expect(page.getByRole('spinbutton', { name: 'Offset dx' })).toHaveValue('4');
    await expect(page.getByRole('spinbutton', { name: 'Offset dy' })).toHaveValue('-2');
    await expect(page.getByRole('spinbutton')).toHaveCount(2);
    await openGallery(page, { component: 'vector-field', state: 'bound' });
    const z = page.getByRole('spinbutton', { name: 'Light z' });
    await z.focus();
    await page.keyboard.press('ArrowUp');
    expect(await page.evaluate(() => window.__ui.settings.get('demo.light'))).toEqual([0.3, 0.65, -0.65]);
    await z.fill('5');
    await page.keyboard.press('Enter');
    expect((await page.evaluate(() => window.__ui.settings.get('demo.light')))[2], 'the limits of the entry hold').toBe(1);
    expect(await page.evaluate(() => window.__ui.settings.get('demo.light') !== window.__ui.element.value)).toBe(true);
  });
});
