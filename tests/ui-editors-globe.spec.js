// The direction globe: docs/ui/spec/10_editors.md, section 2.
import { test, expect } from '@playwright/test';
import { mountCustom, openGallery, resetByMark, watchPage } from './ui-helpers.js';

const DIAGONAL = [1, 1, 1].map((part) => part / Math.sqrt(3));
const normalized = (vector) => {
  const length = Math.hypot(...vector);
  return vector.map((part) => part / length);
};
function near(actual, expected, tolerance = 1e-6) {
  expect(actual).toHaveLength(expected.length);
  const off = actual.some((value, index) => Math.abs(value - expected[index]) > tolerance);
  expect(off, `${JSON.stringify(actual)} is not ${JSON.stringify(expected)}`).toBe(false);
}

// The globe element: the mounted element, or the one inside it.
const FIND = `(() => {
  const mounted = window.__ui.element;
  return mounted.matches('.helios-direction-globe') ? mounted : mounted.querySelector('.helios-direction-globe');
})()`;
const globeButton = (page, name = 'Set light source direction') => page.getByRole('button', { name, exact: true });
const shown = (page) => page.evaluate(`${FIND}.viewDirection`);
const stored = (page) => page.evaluate(`${FIND}.value`);
const settle = (page) => page.evaluate(`${FIND}.updateComplete`);

// Records the control's own events.
const record = (page) => page.evaluate(`(() => {
  const element = ${FIND};
  window.globe = element;
  window.seen = [];
  for (const type of ['input', 'change', 'helios-representation']) {
    element.addEventListener(type, (event) => {
      if (event.target === element) window.seen.push([type, event.detail.value, performance.now()]);
    });
  }
})()`);
const seen = (page, type) => page.evaluate((wanted) => window.seen.filter((event) => !wanted || event[0] === wanted).map(([name, value]) => [name, value]), type);

// The centre and the radius of the globe on the page.
async function disc(page, name) {
  const box = await globeButton(page, name).boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2, r: box.width / 2, width: box.width, height: box.height };
}

test.describe('editors: direction globe', () => {
  let watch;
  test.beforeEach(({ page }) => { watch = watchPage(page); });
  test.afterEach(() => {
    watch.assertClean();
    expect(watch.warnings).toEqual([]);
  });

  test('edit-globe-01: Home, the arrow keys, a click and a drag aim the direction', async ({ page }) => {
    await openGallery(page, { component: 'direction-globe', state: 'default' });
    await record(page);
    const globe = globeButton(page);
    await expect(globe).toBeVisible();
    await globe.press('ArrowLeft');
    await globe.press('Home');
    near(await shown(page), DIAGONAL);
    await expect(page.locator('.helios-direction-globe__angles')).toBeHidden();
    await globe.press('ArrowRight');
    const plusX = normalized([DIAGONAL[0] + 0.05, DIAGONAL[1], DIAGONAL[2]]);
    near(await shown(page), plusX);
    await globe.press('Shift+PageDown');
    near(await shown(page), normalized([plusX[0], plusX[1], plusX[2] - 0.01]));
    await globe.press('ArrowUp');
    await globe.press('Shift+ArrowDown');
    await globe.press('PageUp');
    for (const vector of [await shown(page), await stored(page)]) expect(Math.abs(Math.hypot(...vector) - 1)).toBeLessThan(1e-12);
    // Every key is one change, and the value is the direction shown.
    expect((await seen(page, 'change')).length).toBe(7);
    near(await stored(page), await shown(page), 0);

    await globe.press('Home');
    await globe.press('Space');
    await expect(globe).toHaveAttribute('data-back', 'true');
    const { x, y, width, height } = await disc(page);
    await page.mouse.click(x + width / 4, y + height / 4);
    near(await shown(page), [0.5, -0.5, Math.SQRT1_2], 0.045);
    await expect(globe).toHaveAttribute('data-back', 'false');
    await expect(globe).toBeFocused();

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + width, y - height, { steps: 10 });
    await page.mouse.up();
    near(await shown(page), [Math.SQRT1_2, Math.SQRT1_2, 0], 0.02);
    expect((await shown(page))[2]).toBe(0);
  });

  test('edit-globe-11: bound to a key, the globe and a vector field on the same key show the same value', async ({ page }) => {
    await openGallery(page, { component: 'direction-globe', state: 'bound' });
    await record(page);
    const read = () => page.evaluate(() => ({
      globe: window.globe.value,
      field: window.__ui.element.querySelector('.helios-vector-field').value,
      store: window.__ui.settings.get('demo.light'),
      mark: window.globe.querySelector('.helios-direction-globe__mark').state,
      status: window.globe.status,
    }));
    let now = await read();
    near(now.globe, DIAGONAL);
    // The vector field keeps ten digits; the two agree to that precision.
    near(now.field, now.globe, 1e-9);
    expect(now.mark).toBe('default');

    await globeButton(page).press('ArrowRight');
    await settle(page);
    now = await read();
    near(now.store, normalized([DIAGONAL[0] + 0.05, DIAGONAL[1], DIAGONAL[2]]));
    expect(now.globe).toEqual(now.store);
    near(now.field, now.store, 1e-9);
    expect(now.mark).toBe('changed');
    expect(now.status).toBe('changed');

    // The other way: a component typed into the vector field moves the globe, with no event from the globe.
    const events = (await seen(page)).length;
    const x = page.locator('.helios-vector-field input').first();
    await x.fill('-1');
    await x.press('Enter');
    await settle(page);
    now = await read();
    near(now.field, now.store, 1e-9);
    expect(now.globe).toEqual(now.store);
    // The vector shown is the stored one at exactly unit length.
    near(await shown(page), now.store, 1e-9);
    expect(now.store[0]).toBeLessThan(0);
    expect((await seen(page)).length).toBe(events);

    // The item of the menu of the globe's own mark restores the default.
    await resetByMark(page.locator('.helios-direction-globe__mark'));
    await settle(page);
    now = await read();
    near(now.store, DIAGONAL);
    expect(now.globe).toEqual(now.store);
    expect(now.mark).toBe('default');
  });

  test('edit-globe-13: a drag publishes at most thirty times a second, and one change on release', async ({ page }) => {
    await openGallery(page, { component: 'direction-globe', state: 'default' });
    await record(page);
    const { x, y, r } = await disc(page);
    await page.evaluate(() => {
      window.moves = 0;
      window.globe.globeElement.addEventListener('pointermove', () => { window.moves += 1; });
    });
    await page.mouse.move(x, y);
    await page.mouse.down();
    const start = Date.now();
    for (let step = 1; step <= 40; step += 1) {
      await page.mouse.move(x + (r * 0.9 * step) / 40, y - (r * 0.5 * step) / 40);
      await page.waitForTimeout(10);
    }
    const before = await page.evaluate(() => ({ seen: window.seen.map(([type]) => type), moves: window.moves, shown: window.globe.viewDirection }));
    await page.mouse.up();
    const elapsed = Date.now() - start;
    const events = await page.evaluate(() => window.seen.map(([type, , at]) => ({ type, at })));
    const inputs = events.filter((event) => event.type === 'input');
    const changes = events.filter((event) => event.type === 'change');

    // The globe followed every movement; the listeners heard far fewer.
    expect(before.moves).toBeGreaterThanOrEqual(30);
    near(before.shown, [0.9, 0.5, 0], 1);
    expect(before.shown[0]).toBeGreaterThan(0.8);
    expect(before.seen.includes('change')).toBe(false);
    expect(changes).toHaveLength(1);
    expect(inputs.length).toBeGreaterThan(2);
    expect(inputs.length).toBeLessThanOrEqual(Math.floor(elapsed / (1000 / 30)) + 2);
    expect(inputs.length).toBeLessThan(before.moves);
    // No two publications while dragging are closer than a thirtieth of a second.
    const whileDragging = inputs.slice(0, -1);
    for (let index = 1; index < whileDragging.length; index += 1) {
      expect(whileDragging[index].at - whileDragging[index - 1].at).toBeGreaterThanOrEqual(1000 / 30 - 2);
    }
    // The last input is the released direction, and the change follows it.
    expect(events.at(-1).type).toBe('change');
    near(await stored(page), await shown(page), 0);
  });

  test('a cancelled pointer restores the direction from before the press', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosDirectionGlobe, { key: 'demo.light' }), {
      settings: { 'demo.light': { type: 'array', default: [0, 0, 1], ui: { label: 'Light from', controller: 'direction' } } },
      width: 322,
    });
    await record(page);
    await page.evaluate(() => window.globe.globeElement.addEventListener('pointerdown', (event) => { window.pressed = event.pointerId; }));
    const { x, y, r } = await disc(page);
    await page.mouse.move(x + r / 2, y);
    await page.mouse.down();
    await page.mouse.move(x + r / 2, y - r / 2, { steps: 4 });
    await page.waitForTimeout(80);
    // The drag was published to the store while it lasted.
    expect((await seen(page, 'input')).length).toBeGreaterThan(0);
    const during = await page.evaluate(() => window.__ui.settings.get('demo.light'));
    expect(during[0]).toBeGreaterThan(0.3);
    // The browser takes the pointer away.
    await page.evaluate(() => {
      const globe = window.globe.globeElement;
      globe.dispatchEvent(new PointerEvent('pointercancel', { pointerId: window.pressed, bubbles: true }));
    });
    await settle(page);
    near(await shown(page), [0, 0, 1]);
    expect(await page.evaluate(() => window.__ui.settings.get('demo.light'))).toEqual([0, 0, 1]);
    expect(await page.evaluate(() => window.globe.status)).toBe('default');
    expect(await seen(page, 'change')).toEqual([]);
    // The release that follows does nothing, and the globe can be aimed again.
    await page.mouse.up();
    near(await shown(page), [0, 0, 1]);
    await page.mouse.click(x, y - r / 2);
    near(await shown(page), [0, 0.5, Math.sqrt(0.75)], 0.03);
    expect((await seen(page, 'change')).length).toBe(1);
  });

  test('a setting with the controller "direction" draws a globe that spans the row, with its own mark', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosSettingGroup, { heading: 'Shading' },
      el(lib.HeliosSetting, { key: 'demo.light' }),
      el(lib.HeliosSettingRow, { label: 'Axis', layout: 'stacked' }, el(lib.HeliosDirectionGlobe, { mode: 'axis' }))), {
      settings: { 'demo.light': { type: 'array', default: [0.577350269, 0.577350269, 0.577350269], ui: { label: 'Key light', controller: 'direction', description: 'Where the key light stands' } } },
      width: 322,
    });
    const layout = await page.evaluate(() => {
      const [setting, row] = window.__ui.element.querySelectorAll('.helios-setting-row');
      const globe = setting.querySelector('.helios-direction-globe');
      return {
        layout: setting.layout,
        rowLabel: getComputedStyle(setting.querySelector('.helios-setting-row__label')).display,
        kind: setting.kind,
        label: globe.querySelector('.helios-direction-globe__label').textContent,
        span: Math.round(globe.getBoundingClientRect().width - setting.getBoundingClientRect().width),
        value: globe.value,
        explicit: row.layout,
      };
    });
    // The row takes the layout the globe asks for; a row that was given one keeps it.
    expect(layout).toMatchObject({ layout: 'bare', rowLabel: 'none', kind: 'direction', label: 'Key light', span: 0, explicit: 'stacked' });
    // A default written with nine digits is shown as it is stored.
    expect(layout.value).toEqual([0.577350269, 0.577350269, 0.577350269]);
    await expect(globeButton(page).first()).toHaveAccessibleDescription('X 0.577, Y 0.577, Z 0.577 Where the key light stands');

    const mark = page.locator('.helios-direction-globe__mark').first();
    await expect(mark).toHaveJSProperty('state', 'default');
    await expect(mark).toBeHidden();
    await globeButton(page).first().press('PageDown');
    await expect(mark).toHaveJSProperty('state', 'changed');
    await expect(mark).toBeVisible();
    // Enter opens the menu of the mark, and Enter chooses "Reset to default".
    await mark.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Reset to default' })).toBeFocused();
    await expect(mark).toHaveJSProperty('state', 'changed');
    await page.keyboard.press('Enter');
    await expect(mark).toHaveJSProperty('state', 'default');
    expect(await page.evaluate(() => window.__ui.settings.get('demo.light'))).toEqual([0.577350269, 0.577350269, 0.577350269]);
    // After a reset made with the keyboard the focus goes to the globe.
    await expect(globeButton(page).first()).toBeFocused();
  });
});
