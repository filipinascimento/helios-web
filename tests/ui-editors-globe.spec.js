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

// Moves a slider the way a drag does: the native input changes and reports it.
async function setSlider(page, name, value) {
  await page.getByRole('slider', { name, exact: true }).evaluate((input, next) => {
    const host = input.closest('.helios-slider');
    input.value = String((next - host.min) / (host.max - host.min));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  await settle(page);
}

// Types into a field and commits: with Enter, or by leaving the field.
async function setField(page, name, text, how = 'Enter') {
  const field = page.getByRole('spinbutton', { name, exact: true });
  await field.fill(text);
  if (how === 'leave') await field.blur();
  else await field.press(how);
  await settle(page);
}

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

  test('edit-globe-02: the lit side of the globe follows the direction', async ({ page }) => {
    await openGallery(page, { component: 'direction-globe', state: 'default' });
    await setSlider(page, 'Light X slider', 1);
    near(await shown(page), [1, 0, 0]);
    const image = await globeButton(page).screenshot();
    // At grazing incidence the light crosses zero at the centre: two samples
    // beside it are alike, and one toward the light is brighter.
    const [shadow, adjacent, lit] = await page.evaluate(async (base64) => {
      const picture = new Image();
      picture.src = `data:image/png;base64,${base64}`;
      await picture.decode();
      const canvas = document.createElement('canvas');
      canvas.width = picture.width;
      canvas.height = picture.height;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      context.drawImage(picture, 0, 0);
      return [0.47, 0.53, 0.77].map((at) => context.getImageData(Math.floor(at * picture.width), Math.floor(0.7 * picture.height), 1, 1).data[0]);
    }, image.toString('base64'));
    expect(adjacent - shadow, JSON.stringify({ shadow, adjacent, lit })).toBeLessThan(18);
    expect(lit - shadow, JSON.stringify({ shadow, adjacent, lit })).toBeGreaterThan(30);
  });

  test('edit-globe-03: the back hemisphere, the poles and the component fields', async ({ page }) => {
    await openGallery(page, { component: 'direction-globe', state: 'default' });
    const globe = globeButton(page);
    await globe.press('Space');
    await expect(globe).toHaveAttribute('data-back', 'true');
    near(await shown(page), [DIAGONAL[0], DIAGONAL[1], -DIAGONAL[2]]);
    await globe.press('Enter');
    await expect(globe).toHaveAttribute('data-back', 'false');

    await setSlider(page, 'Light Z slider', -1);
    near(await shown(page), [0, 0, -1]);
    // A vector with no direction keeps the one from before.
    await setField(page, 'Light Z', '0', 'leave');
    near(await shown(page), [0, 0, -1]);
    await expect(page.getByRole('spinbutton', { name: 'Light Z', exact: true })).toHaveValue('-1');
    // The bearing of x and y from before the pole comes back.
    await setSlider(page, 'Light Z slider', 0);
    near(await shown(page), [Math.SQRT1_2, Math.SQRT1_2, 0]);
    await setSlider(page, 'Light Z slider', 1);
    near(await shown(page), [0, 0, 1]);

    await globe.press('Home');
    await setField(page, 'Light Y', '-0.5');
    near(await shown(page), normalized([DIAGONAL[0], -0.5, DIAGONAL[2]]));
    // Text that is not a number restores the shown value.
    await setField(page, 'Light X', 'east', 'leave');
    near(await shown(page), normalized([DIAGONAL[0], -0.5, DIAGONAL[2]]));
    // A value beyond the range is limited to it, as in every number field; the other two are scaled.
    const before = await shown(page);
    await setField(page, 'Light X', '7', 'leave');
    near(await shown(page), normalized([1, before[1], before[2]]));
    // The fields show three decimals.
    await globe.press('Home');
    for (const axis of ['X', 'Y', 'Z']) await expect(page.getByRole('spinbutton', { name: `Light ${axis}`, exact: true })).toHaveValue('0.577');
  });

  test('edit-globe-04: angles, the azimuth at a pole, and the representation', async ({ page }) => {
    await openGallery(page, { component: 'direction-globe', state: 'default' });
    await record(page);
    const xyz = page.getByRole('radio', { name: 'XYZ', exact: true });
    const polar = page.getByRole('radio', { name: 'Az·El', exact: true });
    await expect(page.getByRole('radiogroup', { name: 'Light coordinates', exact: true })).toBeVisible();
    await xyz.press('ArrowRight');
    await expect(polar).toBeChecked();
    await expect(page.locator('.helios-direction-globe__components')).toBeHidden();
    await expect(page.getByRole('spinbutton', { name: 'Light Z', exact: true })).toBeHidden();
    expect(await seen(page, 'helios-representation')).toEqual([['helios-representation', 'angles']]);
    expect(await page.evaluate(() => window.globe.representation)).toBe('angles');

    const azimuth = page.getByRole('spinbutton', { name: 'Light azimuth in degrees', exact: true });
    const elevation = page.getByRole('spinbutton', { name: 'Light elevation in degrees', exact: true });
    await setField(page, 'Light elevation in degrees', '90');
    await setField(page, 'Light azimuth in degrees', '-113.243');
    await polar.press('ArrowLeft');
    await expect(xyz).toBeChecked();
    near(await shown(page), [0, 1, 0]);
    // The azimuth is undefined at the pole: the one that was typed is kept.
    await xyz.press('End');
    await expect(azimuth).toHaveValue('-113.243');
    await expect(elevation).toHaveValue('90');
    await setField(page, 'Light elevation in degrees', '4.893');
    await polar.press('Home');
    const a = (-113.243 * Math.PI) / 180;
    const e = (4.893 * Math.PI) / 180;
    near(await shown(page), [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)]);

    await xyz.press('End');
    // A typed angle stays as typed while it is focused: no digits from the arithmetic appear.
    await elevation.focus();
    await expect(elevation).toHaveValue('4.893');
    await setSlider(page, 'Light azimuth', 135);
    await setSlider(page, 'Light elevation', 30);
    const expected = [Math.sin((3 * Math.PI) / 4) * Math.cos(Math.PI / 6), 0.5, Math.cos((3 * Math.PI) / 4) * Math.cos(Math.PI / 6)];
    near(await shown(page), expected);
    await expect(globeButton(page)).toHaveAttribute('data-back', 'true');
    await expect(page.getByRole('slider', { name: 'Light azimuth', exact: true })).toHaveAttribute('aria-valuetext', '135°');
    expect(await page.evaluate(() => window.globe.angles)).toEqual({ azimuth: 135, elevation: 30 });

    // Taken out of the page and put back, the globe keeps the representation and the direction.
    await page.evaluate(async () => {
      const parent = window.globe.parentNode;
      window.globe.remove();
      parent.append(window.globe);
      await window.globe.updateComplete;
    });
    await expect(polar).toBeChecked();
    await polar.press('Home');
    near(await shown(page), expected);
    await expect(page.locator('.helios-direction-globe__angles')).toBeHidden();
  });

  test('edit-globe-05: the control fits a 322 pixel panel and a phone', async ({ page }) => {
    for (const [width, size] of [[322, 'pointer'], [296, 'pointer'], [358, 'touch']]) {
      await mountCustom(page, ({ lib, el }) => el(lib.HeliosDirectionGlobe, {}), { width, size });
      const boxes = await page.evaluate(`(() => {
        const element = ${FIND};
        const frame = window.__ui.frame.getBoundingClientRect();
        const inside = [element, ...element.querySelectorAll('button, input, .helios-slider, .helios-number-field, .helios-segmented')]
          .filter((node) => node.getClientRects().length)
          .map((node) => node.getBoundingClientRect())
          .every((rect) => rect.left >= frame.left - 0.5 && rect.right <= frame.right + 0.5);
        return {
          inside,
          overflow: window.__ui.frame.scrollWidth - window.__ui.frame.clientWidth,
          sliders: element.componentSliders.map((slider) => slider.getBoundingClientRect().height),
          tracks: element.componentSliders.map((slider) => slider.getBoundingClientRect().width),
          globe: element.globeElement.getBoundingClientRect().width,
        };
      })()`);
      expect(boxes.inside, `${width} ${size}`).toBe(true);
      expect(boxes.overflow).toBeLessThanOrEqual(0);
      expect(boxes.globe).toBe(92);
      for (const track of boxes.tracks) expect(track).toBeGreaterThanOrEqual(24);
      if (size === 'touch') for (const height of boxes.sliders) expect(height).toBeGreaterThanOrEqual(36);
      // The same holds for the angles.
      await page.getByRole('radio', { name: 'Az·El', exact: true }).click();
      const fits = await page.evaluate(`(() => {
        const frame = window.__ui.frame;
        const field = ${FIND}.angleFields[0].getBoundingClientRect();
        return { overflow: frame.scrollWidth - frame.clientWidth, field: field.width };
      })()`);
      expect(fits.overflow).toBeLessThanOrEqual(0);
      expect(fits.field).toBeGreaterThanOrEqual(62);
    }
  });

  test('edit-globe-06: in axis mode a press takes the nearer end and keeps it for the drag', async ({ page }) => {
    await openGallery(page, { component: 'direction-globe', state: 'axis' });
    await record(page);
    const globe = globeButton(page, 'Set orbit axis');
    near(await shown(page), [0.6, 0, 0.8]);
    const { x, y, r } = await disc(page, 'Set orbit axis');
    const ends = () => page.evaluate(() => Object.fromEntries([...window.globe.querySelectorAll('.helios-direction-globe__end')].map((end) => [end.dataset.sign, end.dataset.back])));
    expect(await ends()).toEqual({ 1: 'false', '-1': 'true' });

    // Half the radius to the left: the negative end is the nearer one.
    await page.mouse.click(x - r / 2, y);
    near(await shown(page), [0.5, 0, -Math.sqrt(0.75)], 0.03);
    expect(await ends()).toEqual({ 1: 'true', '-1': 'false' });
    await expect(globe).toHaveAttribute('data-back', 'true');

    // A drag from there to the right keeps hold of the same end.
    await page.mouse.move(x - r / 2, y);
    await page.mouse.down();
    await page.mouse.move(x + r / 2, y, { steps: 8 });
    await page.mouse.up();
    near(await shown(page), [-0.5, 0, -Math.sqrt(0.75)], 0.03);
    expect(await ends()).toEqual({ 1: 'true', '-1': 'false' });

    // A press on the positive end, which is on the far side, takes that end: it comes to the near side.
    await page.mouse.click(x - r / 2, y - r / 4);
    near(await shown(page), [-0.5, 0.25, Math.sqrt(1 - 0.25 - 0.0625)], 0.03);
    expect(await ends()).toEqual({ 1: 'false', '-1': 'true' });
    expect((await seen(page, 'change')).length).toBe(3);
    // Home is the default of the mode.
    await globe.press('Home');
    near(await shown(page), [0, 1, 0]);
  });

  test('edit-globe-07: the near end of the axis is drawn last, and the drawing is built once', async ({ page }) => {
    await openGallery(page, { component: 'direction-globe', state: 'axis' });
    await record(page);
    const directions = [[0, 0, 1], [0, 0, -1], [0.6, 0, 0.8], [0.5, 0.5, -0.707], [-0.3, 0.9, 0.2]];
    const drawn = await page.evaluate(async (vectors) => {
      const element = window.globe;
      const svg = element.querySelector('.helios-direction-globe__svg');
      const before = [...svg.querySelectorAll('*')];
      const results = [];
      for (const vector of vectors) {
        element.value = vector;
        await element.updateComplete;
        const last = svg.lastElementChild;
        const visible = (node) => node.style.display !== 'none';
        results.push({
          last: last.dataset.sign,
          back: last.dataset.back,
          count: svg.querySelectorAll('*').length,
          facets: [...svg.querySelectorAll('[data-sign="1"] .helios-direction-globe__tip-facet')].filter(visible).length,
          cap: visible(svg.querySelector('[data-sign="-1"] .helios-direction-globe__cap')),
        });
      }
      const after = [...svg.querySelectorAll('*')];
      return { results, same: before.length === after.length && before.every((node) => after.includes(node)) };
    }, directions);
    expect(drawn.results.map((result) => result.last)).toEqual(['1', '-1', '1', '-1', '1']);
    expect(drawn.results.every((result) => result.back === 'false')).toBe(true);
    expect(new Set(drawn.results.map((result) => result.count)).size).toBe(1);
    // Head-on, the positive end shows its six facets; from behind, the negative end shows its cap.
    expect(drawn.results[0].facets).toBe(6);
    expect(drawn.results[1].cap).toBe(true);
    expect(drawn.results[0].cap).toBe(false);
    // No element was made or removed by showing five directions.
    expect(drawn.same).toBe(true);
    expect(await seen(page)).toEqual([]);
  });

  test('edit-globe-08: setDirection shows a vector and publishes nothing', async ({ page }) => {
    await openGallery(page, { component: 'direction-globe', state: 'axis' });
    await record(page);
    const vectors = [[1, 0, 0], [0, 0, 2], [0.3, 0.3, -0.9], [0, -1, 0], [5, 5, 5], [0, 1, 0]];
    for (const vector of vectors) {
      await page.evaluate(async (next) => {
        window.globe.setDirection(next);
        await window.globe.updateComplete;
      }, vector);
      near(await shown(page), normalized(vector));
      near(await stored(page), normalized(vector));
    }
    expect(await seen(page)).toEqual([]);
    await expect(globeButton(page, 'Set orbit axis')).toHaveAttribute('data-back', 'false');
    // A vector with no direction changes nothing.
    await page.evaluate(async () => {
      window.globe.setDirection([0, 0, 0]);
      window.globe.setDirection(null);
      await window.globe.updateComplete;
    });
    near(await shown(page), [0, 1, 0]);

    // While the user holds the globe, a direction from elsewhere is ignored.
    const { x, y, r } = await disc(page, 'Set orbit axis');
    await page.mouse.move(x + r / 2, y);
    await page.mouse.down();
    await page.evaluate(() => window.globe.setDirection([0, 0, 1]));
    await settle(page);
    near(await shown(page), [0.5, 0, Math.sqrt(0.75)], 0.03);
    await page.mouse.up();
    near(await shown(page), [0.5, 0, Math.sqrt(0.75)], 0.03);
    expect((await seen(page, 'change')).length).toBe(1);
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

  test('edit-globe-12: changing the theme changes the fill of the sphere and of a facet', async ({ page }) => {
    await openGallery(page, { component: 'direction-globe', state: 'default' });
    const colors = () => page.evaluate(`(() => {
      const element = ${FIND};
      const fill = (selector) => getComputedStyle(element.querySelector(selector)).fill;
      const facet = [...element.querySelectorAll('.helios-direction-globe__arrow polygon')].find((node) => node.style.display !== 'none');
      return { shell: fill('.helios-direction-globe__shell'), rim: getComputedStyle(element.querySelector('.helios-direction-globe__rim')).stroke, facet: getComputedStyle(facet).fill, inline: facet.style.fill };
    })()`);
    const dark = await colors();
    // A facet is a mix of two tokens: no colour is written into the drawing.
    expect(dark.inline).toMatch(/^color-mix\(in srgb, var\(--helios-ui-globe-solid-dark\), var\(--helios-ui-globe-solid-light\) \d+%\)$/);
    await page.evaluate(async () => {
      window.__ui.scope.theme = 'light';
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    const light = await colors();
    expect(light.shell).not.toBe(dark.shell);
    expect(light.rim).not.toBe(dark.rim);
    expect(light.facet).not.toBe(dark.facet);
    expect(light.inline).toBe(dark.inline);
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

  test('the globe, the sliders and the fields are named, and the hint is a description', async ({ page }) => {
    await openGallery(page, { component: 'direction-globe', state: 'default' });
    const globe = globeButton(page);
    await expect(globe).toHaveAccessibleDescription('X 0.577, Y 0.577, Z 0.577 Light source direction relative to the camera');
    expect(await globe.getAttribute('title')).toBeNull();
    for (const axis of ['X', 'Y', 'Z']) {
      await expect(page.getByRole('slider', { name: `Light ${axis} slider`, exact: true })).toBeVisible();
      await expect(page.getByRole('spinbutton', { name: `Light ${axis}`, exact: true })).toBeVisible();
    }
    await globe.press('Space');
    await expect(globe).toHaveAccessibleDescription(/^X 0\.577, Y 0\.577, Z -0\.577 /);
    await page.getByRole('radio', { name: 'Az·El', exact: true }).click();
    await expect(page.getByRole('slider', { name: 'Light azimuth', exact: true })).toBeVisible();
    await expect(page.getByRole('slider', { name: 'Light elevation', exact: true })).toBeVisible();
    await expect(page.getByRole('spinbutton', { name: 'Light azimuth in degrees', exact: true })).toBeVisible();
    await expect(page.getByRole('spinbutton', { name: 'Light elevation in degrees', exact: true })).toBeVisible();
    const parts = await page.evaluate(`(() => {
      const element = ${FIND};
      const captions = [...element.querySelectorAll('.helios-direction-globe__caption')];
      return {
        label: element.querySelector('.helios-direction-globe__label').textContent,
        captions: captions.map((caption) => caption.textContent),
        hints: captions.map((caption) => caption.getAttribute('data-helios-tooltip')),
        segments: [...element.querySelectorAll('.helios-segmented__option')].map((segment) => segment.getAttribute('data-helios-tooltip')),
        titles: element.querySelectorAll('[title]').length,
        svgHidden: element.querySelector('svg').getAttribute('aria-hidden'),
      };
    })()`);
    expect(parts.label).toBe('Light from');
    expect(parts.captions).toEqual(['X', 'Y', 'Z', 'Az°', 'El°']);
    expect(parts.hints).toEqual(['+X is to the right', '+Y is up', '+Z is toward the viewer', 'Azimuth in degrees, measured from +Z toward +X', 'Elevation in degrees, measured toward +Y']);
    expect(parts.segments).toEqual(['Cartesian components (X, Y, Z)', 'Azimuth and elevation in degrees']);
    expect(parts.titles).toBe(0);
    expect(parts.svgHidden).toBe('true');

    // The label's tooltip is the hint, and a press on the label goes to the globe.
    await page.locator('.helios-direction-globe__label').hover();
    await expect(page.getByRole('tooltip')).toHaveText('Light source direction relative to the camera');
    await page.locator('.helios-direction-globe__label').click();
    await expect(globe).toBeFocused();
  });

  test('axis mode has its own names, label and default', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosDirectionGlobe, { mode: 'axis', label: 'Spin axis', hint: 'The axis the scene spins about' }), { width: 322 });
    const globe = globeButton(page, 'Set orbit axis');
    await expect(globe).toHaveAccessibleDescription('X 0, Y 1, Z 0 The axis the scene spins about');
    await expect(page.locator('.helios-direction-globe__label')).toHaveText('Spin axis');
    await expect(page.getByRole('slider', { name: 'Orbit axis X slider', exact: true })).toBeVisible();
    await expect(page.getByRole('spinbutton', { name: 'Orbit axis Y', exact: true })).toHaveValue('1');
    await expect(page.getByRole('radiogroup', { name: 'Orbit axis coordinates', exact: true })).toBeVisible();
    expect(await stored(page)).toBeNull();
    near(await page.evaluate(`${FIND}.direction`), [0, 1, 0]);

    // Changing the mode draws the other globe once and renames the parts.
    const drawn = await page.evaluate(`(async () => {
      const element = ${FIND};
      const svg = element.querySelector('svg');
      const axis = svg.querySelectorAll('*').length;
      element.mode = 'light';
      element.label = '';
      element.hint = '';
      await element.updateComplete;
      return { axis, light: svg.querySelectorAll('*').length, ends: svg.querySelectorAll('.helios-direction-globe__end').length, arrow: svg.querySelectorAll('.helios-direction-globe__arrow').length, mode: element.getAttribute('mode') };
    })()`);
    expect(drawn.ends).toBe(0);
    expect(drawn.arrow).toBe(1);
    expect(drawn.light).not.toBe(drawn.axis);
    expect(drawn.mode).toBe('light');
    await expect(globeButton(page)).toHaveAccessibleDescription('X 0.577, Y 0.577, Z 0.577 Light source direction relative to the camera');
    await expect(page.locator('.helios-direction-globe__label')).toHaveText('Light from');
    await expect(page.getByRole('spinbutton', { name: 'Light Y', exact: true })).toHaveValue('0.577');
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

  test('a basis shows a stored world vector in view space and writes edits back', async ({ page }) => {
    await openGallery(page, { component: 'direction-globe', state: 'basis' });
    await record(page);
    const globe = globeButton(page, 'Set orbit axis');
    // The camera faces the world's X axis: the stored axis points at the viewer.
    near(await stored(page), [1, 0, 0]);
    near(await shown(page), [0, 0, 1]);
    await expect(page.getByRole('spinbutton', { name: 'Orbit axis Z', exact: true })).toHaveValue('1');
    // Space writes its negative.
    await globe.press('Space');
    near(await stored(page), [-1, 0, 0]);
    near(await shown(page), [0, 0, -1]);
    await globe.press('Space');
    // Aiming past the right edge of the globe writes the world axis that is seen there.
    const { x, y, r } = await disc(page, 'Set orbit axis');
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 2 * r, y, { steps: 4 });
    await page.mouse.up();
    near(await shown(page), [1, 0, 0]);
    near(await stored(page), [0, 0, -1]);
    expect((await seen(page, 'change')).at(-1)[1]).toEqual(await stored(page));

    // The camera turns: the same stored axis is shown from the new angle, and nothing is published.
    const events = (await seen(page)).length;
    const before = await stored(page);
    await page.evaluate(async () => {
      window.globe.basis.toView = (vector) => vector;
      window.globe.basis.fromView = (vector) => vector;
      window.globe.setDirection();
      await window.globe.updateComplete;
    });
    expect(await stored(page)).toEqual(before);
    near(await shown(page), before, 0);
    expect((await seen(page)).length).toBe(events);
    // A new basis object is followed without a call.
    await page.evaluate(async () => {
      window.globe.basis = { toView: ([vx, vy, vz]) => [vx, -vy, vz], fromView: ([vx, vy, vz]) => [vx, -vy, vz] };
      window.globe.value = [0, 1, 0];
      await window.globe.updateComplete;
    });
    near(await shown(page), [0, -1, 0]);
    expect((await seen(page)).length).toBe(events);
  });

  test('the representation is kept under <key>.representation when that setting exists', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el('div', {},
      el(lib.HeliosDirectionGlobe, { key: 'demo.light' }),
      el(lib.HeliosDirectionGlobe, { key: 'demo.other', representation: 'angles' })), {
      settings: {
        'demo.light': { type: 'array', default: [0, 0, 1] },
        'demo.light.representation': { type: 'string', default: 'angles' },
        'demo.other': { type: 'array', default: [0, 1, 0] },
      },
      width: 322,
    });
    const state = () => page.evaluate(() => {
      const [first, second] = window.__ui.element.querySelectorAll('.helios-direction-globe');
      return { first: first.representation, second: second.representation, stored: window.__ui.settings.get('demo.light.representation'), other: window.__ui.settings.get('demo.other.representation') ?? null };
    });
    // The first follows its setting; the second has none and keeps its property.
    expect(await state()).toEqual({ first: 'angles', second: 'angles', stored: 'angles', other: null });
    await page.getByRole('radio', { name: 'XYZ', exact: true }).first().click();
    expect(await state()).toEqual({ first: 'xyz', second: 'angles', stored: 'xyz', other: null });
    await page.getByRole('radio', { name: 'XYZ', exact: true }).nth(1).click();
    expect(await state()).toEqual({ first: 'xyz', second: 'xyz', stored: 'xyz', other: null });
    // A change of the setting from elsewhere is followed.
    await page.evaluate(async () => {
      window.__ui.settings.set('demo.light.representation', 'angles');
      await window.__ui.element.querySelector('.helios-direction-globe').updateComplete;
    });
    expect((await state()).first).toBe('angles');
    await expect(page.locator('.helios-direction-globe__components').first()).toBeHidden();
    await expect(page.locator('.helios-direction-globe__angles').first()).toBeVisible();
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

  test('without a key the mark follows defaultValue and reset() restores it', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosDirectionGlobe, { value: [0, 0, 1], defaultValue: [0, 0, 1] }), { width: 322 });
    await record(page);
    const mark = page.locator('.helios-direction-globe__mark');
    await expect(mark).toHaveJSProperty('state', 'default');
    await globeButton(page).press('ArrowUp');
    await expect(mark).toHaveJSProperty('state', 'changed');
    // Home is the default that was given.
    await globeButton(page).press('ArrowRight');
    await globeButton(page).press('Home');
    near(await shown(page), [0, 0, 1]);
    await expect(mark).toHaveJSProperty('state', 'default');
    await globeButton(page).press('ArrowUp');
    await resetByMark(mark);
    near(await shown(page), [0, 0, 1]);
    await expect(mark).toHaveJSProperty('state', 'default');
    // Restoring the default from code publishes nothing.
    expect((await seen(page, 'change')).length).toBe(4);
  });

  test('read-only and busy block every way of changing the direction', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosDirectionGlobe, { value: [0, 0, 1], readOnly: true }), { width: 322 });
    await record(page);
    const { x, y, r } = await disc(page);
    const attempt = async () => {
      await globeButton(page).press('ArrowRight');
      await page.mouse.click(x + r / 2, y);
      await page.evaluate(() => {
        for (const part of [...window.globe.componentSliders, ...window.globe.componentFields]) part.dispatchEvent(new CustomEvent('helios-commit', { detail: { value: 0.5, final: true } }));
      });
      await settle(page);
    };
    await attempt();
    near(await shown(page), [0, 0, 1]);
    await page.evaluate(async () => {
      window.globe.readOnly = false;
      window.globe.busy = true;
      await window.globe.updateComplete;
    });
    await attempt();
    near(await shown(page), [0, 0, 1]);
    expect(await seen(page)).toEqual([]);
    // The representation is a way of looking, not a change: it stays available.
    await page.getByRole('radio', { name: 'Az·El', exact: true }).click();
    await expect(page.locator('.helios-direction-globe__angles')).toBeVisible();
    await page.evaluate(async () => {
      window.globe.busy = false;
      await window.globe.updateComplete;
    });
    await globeButton(page).press('ArrowRight');
    expect((await seen(page, 'change')).length).toBe(1);
  });

  test('right to left mirrors the layout and leaves the direction alone', async ({ page }) => {
    await openGallery(page, { component: 'direction-globe', state: 'default', dir: 'rtl' });
    const { x, y, r } = await disc(page);
    await page.mouse.click(x + r / 2, y);
    // +X is to the right of the screen in either direction of writing.
    near(await shown(page), [0.5, 0, Math.sqrt(0.75)], 0.03);
    await globeButton(page).press('ArrowRight');
    expect((await shown(page))[0]).toBeGreaterThan(0.5);
    const sides = await page.evaluate(`(() => {
      const element = ${FIND};
      const globe = element.globeElement.getBoundingClientRect();
      const field = element.componentFields[0].getBoundingClientRect();
      return { globe: globe.left, field: field.left };
    })()`);
    expect(sides.field).toBeLessThan(sides.globe);
  });

  test('a subclass draws another globe, and the builder makes a globe with its representation setting', async ({ page }) => {
    await mountCustom(page, ({ lib, el, settings }) => {
      class Compass extends lib.HeliosDirectionGlobe {
        static tag = 'demo-compass';

        renderGlobe(svg) {
          const needle = svg.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'line');
          needle.setAttribute('class', 'demo-needle');
          svg.append(needle);
          return {
            update([x, y]) {
              needle.setAttribute('x2', String(50 + 40 * x));
              needle.setAttribute('y2', String(50 - 40 * y));
            },
          };
        }
      }
      lib.defineElement(Compass);
      const implicit = new lib.ImplicitSettings();
      const ui = new lib.SettingsBuilder({ settings, owner: 'demo', implicit });
      window.changes = [];
      const built = ui.direction('demo.sun', [0, 0, 1], { mode: 'light' }, (value) => window.changes.push(value));
      return el('div', {}, el(Compass, { value: [1, 0, 0] }), built);
    }, { width: 322 });
    const compass = await page.evaluate(() => {
      const element = window.__ui.element.querySelector('demo-compass');
      const needle = element.querySelector('.demo-needle');
      return { classes: [...element.classList], x2: needle.getAttribute('x2'), y2: needle.getAttribute('y2'), width: element.globeElement.getBoundingClientRect().width };
    });
    // The subclass is styled as its parent.
    expect(compass.classes).toEqual(expect.arrayContaining(['demo-compass', 'helios-direction-globe', 'helios-control']));
    expect(compass).toMatchObject({ x2: '90', y2: '50', width: 92 });
    await globeButton(page).first().press('ArrowUp');
    expect(Number(await page.evaluate(() => window.__ui.element.querySelector('.demo-needle').getAttribute('y2')))).toBeLessThan(50);

    // The builder registered the key and its representation, and calls back with the committed value.
    const entries = await page.evaluate(() => ({
      sun: window.__ui.settings.entry('demo.sun')?.default,
      representation: window.__ui.settings.entry('demo.sun.representation')?.default,
    }));
    expect(entries).toEqual({ sun: [0, 0, 1], representation: 'xyz' });
    await globeButton(page).nth(1).press('Space');
    expect(await page.evaluate(() => window.changes)).toEqual([[0, 0, -1]]);
    await page.getByRole('radio', { name: 'Az·El', exact: true }).nth(1).click();
    expect(await page.evaluate(() => window.__ui.settings.get('demo.sun.representation'))).toBe('angles');
  });

  test('touch: the globe is aimed with a finger and does not scroll the page', async ({ page, browserName }) => {
    test.skip(browserName === 'firefox', 'Firefox has no touch events in a desktop context');
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosDirectionGlobe, { value: [0, 0, 1] }), { width: 358, size: 'touch' });
    await record(page);
    expect(await page.evaluate(() => getComputedStyle(window.globe.globeElement).touchAction)).toBe('none');
    await page.evaluate(() => {
      const globe = window.globe.globeElement;
      const rect = globe.getBoundingClientRect();
      const at = (type, dx, dy) => globe.dispatchEvent(new PointerEvent(type, {
        pointerId: 7, pointerType: 'touch', isPrimary: true, button: 0, bubbles: true, cancelable: true,
        clientX: rect.left + rect.width / 2 + dx, clientY: rect.top + rect.height / 2 + dy,
      }));
      // A scripted pointer cannot be captured: the globe follows it while it stays over the globe.
      globe.setPointerCapture = () => {};
      globe.hasPointerCapture = () => false;
      at('pointerdown', 0, 0);
      at('pointermove', 10, -10);
      at('pointermove', 23, -23);
      at('pointerup', 23, -23);
    });
    await settle(page);
    near(await shown(page), [0.5, 0.5, Math.SQRT1_2], 0.01);
    expect((await seen(page, 'change')).length).toBe(1);
  });
});

// The globe is a button drawn by a picture, and a picture keeps its own colours under forced colours: no border
// and no outline bounds it, so its boundary is the outline of the sphere (02, section 6.3).
test.describe('direction globe under forced colours', () => {
  // The outline of the sphere of the globe that is shown.
  const rim = (page) => page.evaluate(() => {
    const button = document.querySelector('.helios-direction-globe__globe');
    const circle = button.querySelector('.helios-direction-globe__rim, .helios-direction-globe__edge');
    const style = getComputedStyle(circle);
    // A system colour depends on the colour scheme of the element that uses it: the probe stands beside the globe.
    const probe = document.createElement('span');
    probe.style.position = 'absolute';
    button.parentElement.append(probe);
    const system = {};
    for (const name of ['ButtonBorder', 'Highlight', 'Canvas']) {
      probe.style.color = name;
      system[name] = getComputedStyle(probe).color;
    }
    probe.remove();
    const matrix = circle.getScreenCTM();
    const [box, around] = [circle.getBoundingClientRect(), button.getBoundingClientRect()];
    const outline = getComputedStyle(button);
    return {
      forced: matchMedia('(forced-colors: active)').matches,
      system,
      stroke: style.stroke,
      fill: style.fill,
      // The width of the line in CSS pixels.
      width: Math.round(parseFloat(style.strokeWidth) * Math.hypot(matrix.a, matrix.b) * 100) / 100,
      // Drawn after the body of the sphere, so over it.
      over: Boolean(circle.ownerSVGElement.querySelector('.helios-direction-globe__shell, .helios-direction-globe__glass').compareDocumentPosition(circle) & Node.DOCUMENT_POSITION_FOLLOWING),
      // How much of the button the circle spans (its diameter; an engine may count the line into the box of a
      // shape), and how far its centre is from the button's.
      span: Math.round((2 * circle.r.baseVal.value * Math.hypot(matrix.a, matrix.b)) / around.width * 100) / 100,
      centre: [Math.abs(box.left + box.width / 2 - around.left - around.width / 2), Math.abs(box.top + box.height / 2 - around.top - around.height / 2)].map((value) => Math.round(value * 10) / 10),
      button: [outline.outlineStyle, parseFloat(outline.outlineWidth), outline.outlineColor, around.width, around.height],
    };
  });

  for (const [state, name, span] of [['default', 'the lit sphere', 0.84], ['axis', 'the sphere of an axis', 0.66], ['back', 'a light behind the sphere', 0.84], ['axisBack', 'an axis that points away', 0.66]]) {
    test(`edit-globe-14: under forced colours the outline of ${name} is its boundary, in ButtonBorder and a pixel wide or more`, async ({ page }) => {
      const watch = watchPage(page);
      await openGallery(page, { component: 'direction-globe', state });
      const plain = await rim(page);
      expect(plain.forced).toBe(false);
      await page.emulateMedia({ forcedColors: 'active' });
      const forced = await rim(page);
      expect(forced.forced).toBe(true);
      // The line: a system colour that stands out from the page, 1.38 pixels wide (1.5 units of a picture 92 pixels
      // wide), a circle around the middle of the button that spans most of it, drawn over the sphere.
      expect(forced.stroke).toBe(forced.system.ButtonBorder);
      expect(forced.system.ButtonBorder).not.toBe(forced.system.Canvas);
      expect(forced.width).toBe(1.38);
      expect(forced.fill).toBe('none');
      expect(forced.over).toBe(true);
      expect(forced.span).toBe(span);
      expect(forced.centre).toEqual([0, 0]);
      // Without forced colours the line is the theme's, and thinner: the rule changes nothing there. The circle
      // and the button have the same size in both.
      expect(plain.stroke).not.toBe(forced.stroke);
      expect(plain.width).toBeLessThan(forced.width);
      expect([plain.span, plain.button.slice(3)]).toEqual([forced.span, [92, 92]]);
      expect(forced.button.slice(3)).toEqual([92, 92]);
      // The focus ring is still drawn around the button, in Highlight.
      expect(forced.button.slice(0, 1)).toEqual(['none']);
      await page.locator('.helios-direction-globe__globe').focus();
      const focused = await rim(page);
      expect(focused.button.slice(0, 3)).toEqual(['solid', 2, focused.system.Highlight]);
      expect(focused.stroke).toBe(focused.system.ButtonBorder);
      watch.assertClean();
    });
  }
});
