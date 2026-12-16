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

  test('single and interval sliders share track thickness and thumb sizes across input modes', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el('div', {},
      el(lib.HeliosSlider, { label: 'Size', value: 0.5 }),
      el(lib.HeliosSlider, { label: 'Opacity', orientation: 'vertical', value: 0.5 }),
      el(lib.HeliosInterval, { label: 'Range', value: [0.25, 0.75] })), { width: 280 });
    for (const [touch, size] of [[false, 16], [true, 22]]) {
      await page.evaluate((touch) => window.__ui.scope.toggleAttribute('data-touch', touch), touch);
      expect((await rect(page, '.helios-slider__track')).height).toBe(6);
      expect((await rect(page, '.helios-slider__track', 1)).width).toBe(6);
      expect((await rect(page, '.helios-interval__line')).height).toBe(6);
      for (const selector of ['.helios-slider__thumb', '.helios-interval__thumb']) {
        for (const index of [0, 1]) {
          expect(await rect(page, selector, index)).toMatchObject({ width: size, height: size });
        }
      }
    }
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
});

test.describe('controls: number field', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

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
});

test.describe('controls: value control', () => {
  test('the slider and field stay aligned across notation changes', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosValueControl, { label: 'Gravity', min: 0, max: 10, value: 1 }), { width: 165 });
    const boxes = () => Promise.all([rect(page, '.helios-slider'), rect(page, '.helios-number-field')]);
    const initial = await boxes();
    const input = page.locator('.helios-number-field__input');
    for (const [value, text] of [[0.0003336, '3.336e-4'], [1, '1']]) {
      await page.evaluate(value => { window.__ui.element.value = value; }, value);
      await expect(input).toHaveValue(text);
      expect(await boxes()).toEqual(initial);
      expect(await input.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
  });

  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => watch.assertClean());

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
});
