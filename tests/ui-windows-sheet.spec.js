// The phone sheet: docs/ui/spec/06_windows_and_overlays.md, section 3.
// Ported from heliosweb-dev/tests/phone-sheet.mjs.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

const BOX_HEIGHT = 664;

const frames = (page, count = 2) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

const number = (label, value) => ({ type: 'number', default: value, ui: { label, controller: 'number', min: 0, max: 100, step: 1 } });
const SETTINGS = { 'lab.n0': number('Radius', 4), 'lab.n1': number('Depth', 2), 'lab.n2': number('Limit', 9) };

// A box the size of a phone: the graph above, the sheet at the end. `container` makes it the space of the sheet.
const phone = ({ props = '{}', height = BOX_HEIGHT, container = true, style = '{}', tokens = '{}' } = {}) => `({ lib, el }) => {
  window.__events = [];
  const spec = (id, name) => ({
    id,
    name,
    icon: 'analyze',
    tabs: { inspect: 'Inspect', select: 'Select' },
    render({ body, ui, tab }) {
      if (tab === 'inspect') body.append(ui.group('Pointer', ui.setting('lab.n0'), ui.setting('lab.n1')));
      else body.append(el('p', { text: 'Nothing selected.' }));
    },
  });
  window.__spec = spec;
  window.__el = el;
  const sheet = window.__sheet = el(lib.HeliosSheet, ${props}, el(lib.HeliosPanel, { id: 'first', view: spec('lab.inspect', 'Inspect & select') }));
  sheet.addEventListener('helios-sheet-resize', (event) => window.__events.push(event.detail));
  const box = window.__box = el('div', {
    id: 'phone',
    style: { ${container ? "containerType: 'size'," : ''} display: 'flex', flexDirection: 'column', inlineSize: '390px', blockSize: '${height}px', overflow: 'hidden', ...(${style}) },
  }, el('div', { id: 'graph', style: { flex: '1 1 auto', minBlockSize: '0' } }), sheet);
  for (const [name, value] of Object.entries(${tokens})) box.style.setProperty(name, value);
  return box;
}`;

const state = (page) => page.evaluate(() => {
  const sheet = window.__sheet;
  const box = sheet.getBoundingClientRect();
  const panel = sheet.panel;
  return {
    size: sheet.size,
    attribute: sheet.getAttribute('data-size'),
    top: box.top,
    height: box.height,
    center: box.left + box.width / 2,
    content: panel ? panel.contentElement.getClientRects().length > 0 : false,
    tabs: panel ? panel.querySelectorAll('[role="tab"]').length : 0,
    contentHeight: panel ? panel.contentElement.getBoundingClientRect().height : 0,
  };
});

const near = (actual, expected, tolerance) => Math.abs(actual - expected) <= tolerance;

test.describe('sheet', () => {
  // A phone: Chromium is driven with real touches, the other engines drive the same handlers with a mouse.
  test.use({ hasTouch: true });

  let watch;
  let pointer;
  test.beforeEach(async ({ page }, info) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 800, height: 900 });
    const cdp = info.project.name.startsWith('chromium') ? await page.context().newCDPSession(page) : null;
    const settle = () => frames(page, 2);
    pointer = {
      touch: Boolean(cdp),
      async press(x, y) {
        if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
        else {
          await page.mouse.move(x, y);
          await page.mouse.down();
        }
      },
      async moveTo(x, from, to) {
        for (let step = 1; step <= 10; step += 1) {
          const y = from + ((to - from) * step) / 10;
          if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
          else await page.mouse.move(x, y);
        }
        // Input is dispatched asynchronously: let the page handle the last move.
        await settle();
      },
      async release() {
        if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        else await page.mouse.up();
        await settle();
      },
      async drag(x, from, to) {
        await this.press(x, from);
        await this.moveTo(x, from, to);
        await this.release();
      },
    };
  });
  test.afterEach(() => watch.assertClean());

  test('windows-sheet-01 to -07 and -10: the size button, the grip, dragging, settling, the tall size, the title row and the keys', async ({ page }) => {
    await mountCustom(page, phone(), { settings: SETTINGS });
    await frames(page, 3);
    const sheet = page.locator('#phone .helios-sheet');
    const grip = page.locator('#phone .helios-sheet__grip');
    const box = await page.locator('#phone').boundingBox();

    // 01: the button draws its own icon. A text arrow becomes a colour emoji on iOS.
    const button = sheet.getByRole('button', { name: /^Change sheet height/ });
    expect(await button.textContent()).toBe('');
    await expect(button.locator('svg path')).toHaveCount(1);
    await expect(button).toHaveAttribute('aria-label', 'Change sheet height · half');

    // 02: the grip is reached from just above the edge of the sheet and from the pill inside it.
    const fitted = await state(page);
    expect(fitted.size).toBe('half');
    const hit = (x, y) => page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.className, [x, y]);
    expect(await hit(fitted.center, fitted.top - 12)).toContain('helios-sheet__grip');
    expect(await hit(fitted.center, fitted.top + 3)).toContain('helios-sheet__grip');
    await expect(grip).toHaveAttribute('role', 'separator');
    await expect(grip).toHaveAttribute('aria-orientation', 'horizontal');
    await expect(grip).toHaveAttribute('aria-label', 'Resize panel');
    expect(await grip.getAttribute('title')).toBeNull();
    // The sheet ends at the bottom of its space.
    expect(near(fitted.top + fitted.height, box.y + BOX_HEIGHT, 0.5)).toBe(true);

    // 03: the sheet follows the pointer before the release, and keeps the released height.
    await pointer.press(fitted.center, fitted.top - 12);
    await pointer.moveTo(fitted.center, fitted.top - 12, fitted.top - 132);
    const during = await state(page);
    expect(during.size).toBe('custom');
    expect(near(during.height, fitted.height + 120, 2)).toBe(true);
    expect(await page.evaluate(() => window.__events)).toEqual([]);
    await expect(grip).toHaveAttribute('data-dragging', '');
    await pointer.release();
    const custom = await state(page);
    expect(custom.size).toBe('custom');
    expect(near(custom.height, fitted.height + 120, 2)).toBe(true);
    await expect(button).toHaveAttribute('aria-label', 'Change sheet height · custom');
    expect(await page.evaluate(() => window.__events)).toEqual([{ size: 'custom', height: await page.evaluate(() => window.__sheet.height) }]);
    expect(await grip.getAttribute('data-dragging')).toBeNull();
    // The added room went to the content.
    expect(custom.contentHeight).toBeGreaterThan(fitted.contentHeight + 100);

    // 04: dragging to the bottom leaves the title row. A short pull opens the fitted sheet again.
    await pointer.drag(custom.center, custom.top - 6, box.y + BOX_HEIGHT - 4);
    const peek = await state(page);
    expect(peek.size).toBe('peek');
    expect(peek.content).toBe(false);
    expect(peek.tabs).toBe(0);
    expect(peek.height).toBeLessThan(60);
    await expect(button).toHaveAttribute('aria-label', 'Change sheet height · peek');
    await pointer.drag(peek.center, peek.top - 6, peek.top - 46);
    const reopened = await state(page);
    expect(reopened.size).toBe('half');
    expect(near(reopened.height, fitted.height, 1)).toBe(true);
    expect(reopened.tabs).toBe(2);

    // 05: tall is a height, so a panel that is shorter than the fitted limit grows too.
    const tallest = Math.round(BOX_HEIGHT * 0.76);
    expect(fitted.height).toBeLessThan(BOX_HEIGHT * 0.46 - 20);
    await pointer.drag(reopened.center, reopened.top - 6, box.y + 20);
    const tall = await state(page);
    expect(tall.size).toBe('tall');
    expect(near(tall.height, tallest, 2)).toBe(true);

    // 06: the title row resizes the sheet too, and the buttons of the header still activate.
    const title = await sheet.getByRole('heading', { name: 'Inspect & select' }).boundingBox();
    const titleY = title.y + title.height / 2;
    await pointer.drag(title.x + title.width / 2, titleY, titleY + 100);
    expect(near((await state(page)).height, tall.height - 100, 2)).toBe(true);
    for (const [expected, height] of [['peek'], ['half', fitted.height], ['tall', tallest], ['peek']]) {
      await button.click();
      await frames(page, 2);
      const next = await state(page);
      expect(next.size).toBe(expected);
      if (height) expect(near(next.height, height, 2)).toBe(true);
    }
    // A press on a tab is a press on the tab, not a resize.
    await button.click();
    await sheet.getByRole('tab', { name: 'Select' }).click();
    await expect(sheet.getByText('Nothing selected.')).toBeVisible();
    await sheet.getByRole('tab', { name: 'Inspect' }).click();
    await button.click();
    await button.click();
    expect((await state(page)).size).toBe('peek');

    // 07: arrow keys resize in steps, for a keyboard on a narrow window.
    await grip.focus();
    await page.keyboard.press('ArrowDown');
    expect((await state(page)).size).toBe('peek');
    await page.keyboard.press('ArrowUp');
    expect((await state(page)).size).toBe('half');
    await page.keyboard.press('ArrowUp');
    await frames(page, 3);
    const stepped = await state(page);
    expect(near(stepped.height, fitted.height + 16, 1)).toBe(true);
    expect(Number(await grip.getAttribute('aria-valuenow'))).toBe(Math.round(stepped.height));
    expect(Number(await grip.getAttribute('aria-valuemax'))).toBe(tallest);
    expect(Number(await grip.getAttribute('aria-valuemin'))).toBeLessThan(60);
    await page.keyboard.press('Shift+ArrowDown');
    await frames(page, 2);
    expect(near((await state(page)).height, fitted.height + 15, 1)).toBe(true);
    await page.keyboard.press('End');
    expect((await state(page)).size).toBe('tall');
    await page.keyboard.press('Home');
    expect((await state(page)).size).toBe('peek');
    // Every change the user made was announced once, with the size it ended at.
    const sizes = await page.evaluate(() => window.__events.map((event) => event.size));
    expect(sizes.slice(0, 5)).toEqual(['custom', 'peek', 'half', 'tall', 'custom']);
    expect(sizes.at(-1)).toBe('peek');
    expect(sizes.at(-2)).toBe('tall');
  });

  test('Escape during a drag restores the size, and a press that barely moves is not a resize', async ({ page }) => {
    // A key and a finger at once is a keyboard beside a touch screen: the mouse drives the same handlers in every engine.
    await mountCustom(page, phone(), { settings: SETTINGS });
    await frames(page, 3);
    const fitted = await state(page);
    const moveTo = async (from, to) => {
      for (let step = 1; step <= 10; step += 1) await page.mouse.move(fitted.center, from + ((to - from) * step) / 10);
      await frames(page, 2);
    };
    await page.mouse.move(fitted.center, fitted.top - 12);
    await page.mouse.down();
    await moveTo(fitted.top - 12, fitted.top - 100);
    expect((await state(page)).size).toBe('custom');
    await page.keyboard.press('Escape');
    await frames(page, 2);
    const restored = await state(page);
    expect([restored.size, near(restored.height, fitted.height, 0.5)]).toEqual(['half', true]);
    await page.mouse.up();
    await frames(page, 2);
    expect(await page.evaluate(() => window.__events)).toEqual([]);
    expect(await page.evaluate(() => window.__sheet.gripElement.hasAttribute('data-dragging'))).toBe(false);

    await page.mouse.move(fitted.center, fitted.top - 12);
    await page.mouse.down();
    await moveTo(fitted.top - 12, fitted.top - 14);
    await page.mouse.up();
    await frames(page, 2);
    expect((await state(page)).size).toBe('half');
    expect(await page.evaluate(() => window.__events)).toEqual([]);
  });
});
