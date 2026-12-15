// Shared helpers of the interface's browser tests (tests/ui-*.spec.js).
import { expect, test } from '@playwright/test';

// Google Chrome asks every page for /favicon.ico by itself and reports the answer in the console; the test pages have
// no icon. That request is the browser's, not the page's (the Chromium that Playwright ships does not make it).
const ownIconRequest = (message) => /\/favicon\.ico$/.test(message.location()?.url ?? '');

/**
 * Makes a test fail on any page error and on any console error, and collects
 * console warnings for tests that assert them. The browser's own request for
 * an icon of the page is not an error of the page.
 * @param {import('@playwright/test').Page} page
 * @returns {{ errors: string[], warnings: string[], assertClean(): void }}
 */
export function watchPage(page) {
  const errors = [];
  const warnings = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error' && !ownIconRequest(message)) errors.push(`console.error: ${message.text()}`);
    if (message.type() === 'warning') warnings.push(message.text());
  });
  return {
    errors,
    warnings,
    assertClean() {
      expect(errors, errors.join('\n')).toEqual([]);
    },
  };
}

/**
 * In the project `chromium-classic-scrollbars`, gives every scrolling element
 * a scrollbar that takes space, as on Windows and on macOS with a mouse. The
 * browser's own switch does not do it on macOS, where the system setting
 * decides; a styled scrollbar always takes space.
 * @param {import('@playwright/test').Page} page
 */
export async function classicScrollbars(page) {
  if (!test.info().project.name.includes('classic')) return;
  await page.addStyleTag({
    content: `
      html *, html { scrollbar-width: auto !important; }
      html *::-webkit-scrollbar, html::-webkit-scrollbar { width: 15px !important; height: 15px !important; }
      html *::-webkit-scrollbar-thumb { background: #8a8a8a; }
      html *::-webkit-scrollbar-track { background: #8a8a8a33; }
    `,
  });
}

/**
 * Opens the gallery fixture on one component state and waits until it is ready.
 * @param {import('@playwright/test').Page} page
 * @param {{ component?: string, state?: string, theme?: string, size?: string, dir?: string, density?: string, colorScheme?: 'dark' | 'light' }} [params]
 */
export async function openGallery(page, params = {}) {
  const { colorScheme = 'dark', ...rest } = params;
  // The system scheme decides the tokens of a page with no explicit theme: fix it.
  await page.emulateMedia({ colorScheme });
  const query = new URLSearchParams(Object.entries(rest).filter(([, value]) => value != null && value !== ''));
  await page.goto(`/tests/fixtures/ui-gallery.html?${query}`);
  await classicScrollbars(page);
  await page.waitForFunction(() => window.__ui?.ready);
  await page.evaluate(() => window.__ui.ready);
}

/**
 * What bounds every element that matches `selector` and is shown: its outline, its box, and where its text starts
 * and ends, with the system colours of the page to compare a colour with. For the tests of theme-14 (forced
 * colours), which read it before and after `page.emulateMedia({ forcedColors: 'active' })`.
 * @param {import('@playwright/test').Page} page
 * @param {string} selector
 * @returns {Promise<{ forced: boolean, system: Record<'ButtonBorder' | 'Highlight' | 'Canvas' | 'CanvasText', string>, items: Array<{ style: string, width: number, color: string, offset: number, box: number[], text: number[] | null }> }>}
 *   `box`: left, top, width, height; `text`: left and width of the text, or `null` for an element without text.
 */
export function readBoundaries(page, selector) {
  return page.evaluate((selector) => {
    const found = [...document.querySelectorAll(selector)].filter((element) => element.checkVisibility());
    // A system colour depends on the colour scheme of the element that uses it: the probe stands beside the first match.
    const probe = document.createElement('span');
    probe.style.position = 'absolute';
    (found[0]?.parentElement ?? document.body).append(probe);
    const system = {};
    for (const name of ['ButtonBorder', 'Highlight', 'Canvas', 'CanvasText']) {
      probe.style.color = name;
      system[name] = getComputedStyle(probe).color;
    }
    probe.remove();
    const round = (value) => Math.round(value * 100) / 100;
    const items = found.map((element) => {
      const style = getComputedStyle(element);
      const box = element.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(element);
      const text = element.textContent.trim() ? range.getBoundingClientRect() : null;
      return {
        style: style.outlineStyle,
        width: parseFloat(style.outlineWidth),
        color: style.outlineColor,
        offset: parseFloat(style.outlineOffset),
        box: [box.left, box.top, box.width, box.height].map(round),
        text: text ? [text.left, text.width].map(round) : null,
      };
    });
    return { forced: matchMedia('(forced-colors: active)').matches, system, items };
  }, selector);
}

/**
 * theme-14 for controls that are drawn without a box. Without forced colours none of the elements that match
 * has an outline. Under forced colours each has one of 1 pixel in `ButtonBorder` at `offset`; with `sameBox` no
 * box changed. Then the element `focus` names is focused: it has the focus ring (2 pixels, `Highlight`) and the
 * others keep their boundary.
 * @param {import('@playwright/test').Page} page
 * @param {string} selector
 * @param {{ offset: number, sameBox?: boolean, focus?: string | null, least?: number }} options
 *   `least`: the least number of elements that must match.
 * @returns {Promise<{ before: Awaited<ReturnType<typeof readBoundaries>>, forced: Awaited<ReturnType<typeof readBoundaries>> }>}
 */
export async function expectForcedBoundaries(page, selector, { offset, sameBox = true, focus = selector, least = 1 }) {
  const before = await readBoundaries(page, selector);
  expect(before.forced).toBe(false);
  expect(before.items.length).toBeGreaterThanOrEqual(least);
  expect(before.items.map((item) => item.style), 'no outline without forced colours').toEqual(before.items.map(() => 'none'));
  await page.emulateMedia({ forcedColors: 'active' });
  const forced = await readBoundaries(page, selector);
  expect(forced.forced).toBe(true);
  expect(forced.items.length).toBe(before.items.length);
  expect(forced.system.ButtonBorder).not.toBe(forced.system.Canvas);
  expect(forced.items.map((item) => [item.style, item.width, item.color, item.offset]))
    .toEqual(forced.items.map(() => ['solid', 1, forced.system.ButtonBorder, offset]));
  if (sameBox) expect(forced.items.map((item) => item.box)).toEqual(before.items.map((item) => item.box));
  if (focus) {
    await page.locator(focus).first().focus();
    const ring = await readBoundaries(page, `:is(${focus}):focus-visible`);
    expect(ring.items.map((item) => [item.style, item.width, item.color])).toEqual([['solid', 2, ring.system.Highlight]]);
    expect(ring.system.Highlight).not.toBe(ring.system.Canvas);
    const rest = await readBoundaries(page, `:is(${selector}):not(:focus-visible)`);
    expect(rest.items.length).toBe(forced.items.length - 1);
    expect(rest.items.every((item) => item.style === 'solid' && item.width === 1 && item.color === rest.system.ButtonBorder)).toBe(true);
    await page.evaluate(() => document.activeElement?.blur());
  }
  return { before, forced };
}

/**
 * Opens the gallery fixture and mounts an element that is built in the page,
 * inside a new scope with its own settings store. `build` runs in the page
 * and gets `{ lib, el, scope, settings }`; it returns the element, which is
 * then `window.__ui.element`.
 * @param {import('@playwright/test').Page} page
 * @param {(context: { lib: any, el: Function, scope: HTMLElement, settings: any }) => any} build
 * @param {{ settings?: Record<string, object>, width?: number, size?: 'pointer' | 'touch', theme?: string }} [options] - `settings`: entries of the store; `width`: the width of the frame around the element, in pixels.
 */
export async function mountCustom(page, build, { settings = {}, width = 0, size = 'pointer', theme = 'dark' } = {}) {
  await openGallery(page, { theme });
  await page.evaluate(async ({ build, settings, width, size, theme }) => {
    const ui = window.__ui;
    const { lib } = ui;
    const store = new lib.MemorySettings(settings);
    const scope = new lib.HeliosScope();
    scope.settings = store;
    scope.theme = theme;
    if (size === 'touch') scope.setAttribute('data-touch', '');
    const el = (tag, props, ...children) => lib.createElement(document, tag, props, children);
    // eslint-disable-next-line no-new-func
    const element = await new Function('context', `return (${build})(context);`)({ lib, el, scope, settings: store });
    const frame = document.createElement('div');
    if (width) frame.style.inlineSize = `${width}px`;
    frame.append(element);
    scope.append(frame);
    ui.stage.append(scope);
    Object.assign(ui, { scope, element, settings: store, frame });
    await element.updateComplete;
    // Children that were built with the element finish their first update too.
    await new Promise((resolve) => requestAnimationFrame(() => resolve()));
  }, { build: build.toString(), settings, width, size, theme });
}

/** The three standard viewport sizes. */
export const SIZES = Object.freeze({
  desktop: { width: 1440, height: 900 },
  narrow: { width: 1100, height: 800 },
  phone: { width: 390, height: 844 },
});

/**
 * Resets what a setting mark covers the way a user does: a press on the mark
 * opens its menu, and the item that resets is chosen. The menu is gone after.
 * @param {import('@playwright/test').Locator} mark
 * @returns {Promise<void>}
 */
export async function resetByMark(mark) {
  await mark.click();
  const menu = mark.page().getByRole('menu');
  await menu.getByRole('menuitem', { name: /^Reset / }).click();
  await expect(menu).toHaveCount(0);
}
