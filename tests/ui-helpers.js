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
