// The popover: docs/ui/spec/06_windows_and_overlays.md, sections 6 and 10.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

const WIDTH = 600;
const HEIGHT = 400;

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A box that is the space of its popovers, with buttons to open them from:
// __anchor(id, style) adds a button, __open(anchorId, options, content) opens a popover and records its events.
const desk = (attributes = '{}') => `({ lib, el }) => {
  const box = el('div', { id: 'desk', style: { position: 'relative', inlineSize: '${WIDTH}px', blockSize: '${HEIGHT}px', overflow: 'hidden' }, ...(${attributes}) });
  lib.provide(box, 'overlay', new lib.OverlayLayer({ host: box }));
  window.__desk = box;
  window.__el = el;
  window.__events = [];
  window.__anchor = (id, style = {}, parent = box) => {
    const button = el('button', { id, type: 'button', text: id, style: { position: 'absolute', inlineSize: '80px', blockSize: '24px', padding: '0', ...style } });
    parent.append(button);
    return button;
  };
  window.__record = (popover, name) => {
    for (const type of ['helios-open', 'helios-before-close', 'helios-close']) {
      popover.addEventListener(type, (event) => { if (event.target === popover) window.__events.push([name, type.slice(7), event.detail.reason ?? null]); });
    }
    return popover;
  };
  window.__content = (kind = 'text') => {
    if (kind === 'form') return [el('label', { text: 'Name ' }, el('input', { id: 'field', type: 'text' })), el('button', { id: 'apply', type: 'button', text: 'Apply' })];
    if (kind === 'tall') return [el('div', { text: 'Tall', style: { inlineSize: '120px', blockSize: '150px' } })];
    return [el('div', { text: 'Text', style: { inlineSize: '120px', blockSize: '40px' } })];
  };
  window.__open = (anchorId, options = {}, kind = 'text', name = anchorId) => {
    const popover = lib.HeliosPopover.open(document.getElementById(anchorId), window.__content(kind), options);
    window.__popovers ??= {};
    window.__popovers[name] = popover;
    return window.__record(popover, name);
  };
  return box;
}`;

const open = async (page, anchorId, options = {}, kind = 'text', name = anchorId) => {
  await page.evaluate(({ anchorId, options, kind, name }) => { window.__open(anchorId, options, kind, name); }, { anchorId, options, kind, name });
  await frames(page, 2);
};

const events = (page) => page.evaluate(() => window.__events.splice(0));

test.describe('popover', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 900, height: 700 });
  });
  test.afterEach(() => watch.assertClean());

  test('the anchor shows the state, focus moves in and returns, and the events give the reason', async ({ page }) => {
    await mountCustom(page, desk());
    await page.evaluate(() => {
      window.__anchor('form', { insetBlockStart: '20px', insetInlineStart: '20px' });
      window.__anchor('plain', { insetBlockStart: '20px', insetInlineStart: '300px' });
    });
    const anchor = page.locator('#form');
    await anchor.focus();
    await open(page, 'form', { heading: 'Rename' }, 'form');
    const popover = page.locator('#desk .helios-popover');
    await expect(popover).toHaveAttribute('role', 'dialog');
    await expect(popover).toHaveAttribute('aria-label', 'Rename');
    await expect(anchor).toHaveAttribute('aria-haspopup', 'dialog');
    await expect(anchor).toHaveAttribute('aria-expanded', 'true');
    expect(await anchor.getAttribute('aria-controls')).toBe(await popover.getAttribute('id'));
    // Focus is on the first element that takes it.
    await expect(page.locator('#field')).toBeFocused();

    // A listener keeps it open.
    await page.evaluate(() => {
      window.__keep = (event) => event.preventDefault();
      window.__popovers.form.addEventListener('helios-before-close', window.__keep);
    });
    await page.keyboard.press('Escape');
    await expect(popover).toBeVisible();
    await page.evaluate(() => window.__popovers.form.removeEventListener('helios-before-close', window.__keep));
    expect(await events(page)).toEqual([['form', 'open', null], ['form', 'before-close', 'escape']]);

    // Escape closes it, focus is back on the anchor, and a popover made by open() leaves the page.
    await page.keyboard.press('Escape');
    await expect(popover).toHaveCount(0);
    await expect(anchor).toBeFocused();
    await expect(anchor).toHaveAttribute('aria-expanded', 'false');
    expect(await anchor.getAttribute('aria-controls')).toBeNull();
    expect(await events(page)).toEqual([['form', 'before-close', 'escape'], ['form', 'close', 'escape']]);

    // Without anything that takes focus, the popover itself has it, so that the keyboard reaches it.
    await open(page, 'plain');
    expect(await page.evaluate(() => document.activeElement === window.__popovers.plain)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.locator('#plain')).toBeFocused();

    // focusOnOpen: false leaves focus where it is.
    await anchor.focus();
    await open(page, 'plain', { focusOnOpen: false }, 'form');
    await expect(anchor).toBeFocused();
    // toggle() closes an open popover with the reason "trigger" and opens a closed one.
    await events(page);
    await page.evaluate(() => window.__popovers.plain.toggle());
    expect(await events(page)).toEqual([['plain', 'before-close', 'trigger'], ['plain', 'close', 'trigger']]);
  });

  test('a press outside and focus that moves elsewhere close it; a press inside or on the anchor does not; manual stays', async ({ page, browserName }) => {
    await mountCustom(page, desk());
    await page.evaluate(() => {
      window.__anchor('a', { insetBlockStart: '20px', insetInlineStart: '20px' });
      window.__anchor('b', { insetBlockStart: '20px', insetInlineStart: '300px' });
      window.__anchor('elsewhere', { insetBlockStart: '300px', insetInlineStart: '300px' });
      window.__presses = 0;
      document.getElementById('elsewhere').addEventListener('click', () => { window.__presses += 1; });
    });
    await open(page, 'a', {}, 'form');
    const popovers = page.locator('#desk .helios-popover');
    // Inside: stays.
    await page.locator('#apply').click();
    await expect(popovers).toHaveCount(1);
    // On the anchor: the popover leaves that to who owns the anchor.
    await page.locator('#a').click();
    await expect(popovers).toHaveCount(1);
    // Outside: closed, and the press reached what was pressed.
    await events(page);
    await page.locator('#elsewhere').click();
    await expect(popovers).toHaveCount(0);
    expect(await page.evaluate(() => window.__presses)).toBe(1);
    expect(await events(page)).toEqual([['a', 'before-close', 'outside'], ['a', 'close', 'outside']]);
    // Focus is on what was pressed. Safari gives no focus to a button that is pressed: there nothing has it.
    await expect(page.locator(browserName === 'webkit' ? 'body' : '#elsewhere')).toBeFocused();

    // Focus that moves elsewhere closes it too.
    await open(page, 'a', {}, 'form');
    await events(page);
    await page.evaluate(() => document.getElementById('b').focus());
    await expect(popovers).toHaveCount(0);
    expect(await events(page)).toEqual([['a', 'before-close', 'focus'], ['a', 'close', 'focus']]);
    await expect(page.locator('#b')).toBeFocused();

    // A manual popover stays through a press outside, a focus elsewhere and Escape.
    await open(page, 'a', { dismissal: 'manual' }, 'form');
    await page.locator('#elsewhere').click();
    await page.keyboard.press('Escape');
    await expect(popovers).toHaveCount(1);
    await page.evaluate(() => window.__popovers.a.close('user'));
    await expect(popovers).toHaveCount(0);
  });

  test('windows-popover-03: a popover opened from inside another stays open with it, and Escape closes the innermost only', async ({ page }) => {
    await mountCustom(page, desk());
    await page.evaluate(() => {
      window.__anchor('outer', { insetBlockStart: '20px', insetInlineStart: '20px' });
      window.__anchor('elsewhere', { insetBlockStart: '300px', insetInlineStart: '400px' });
    });
    await open(page, 'outer', {}, 'form');
    // The inner one opens from the button inside the outer one.
    await open(page, 'apply', { placement: 'end' }, 'text', 'inner');
    const popovers = page.locator('#desk .helios-popover');
    await expect(popovers).toHaveCount(2);
    expect(await page.evaluate(() => {
      const stack = window.__ui.lib.contextOf(window.__desk, 'overlay').popovers;
      return [stack.count, stack.top === window.__popovers.inner, stack.owns(window.__popovers.outer, window.__popovers.inner), stack.owns(window.__popovers.inner, window.__popovers.outer)];
    })).toEqual([2, true, true, false]);

    // A press in the inner one is a press in the outer one: both stay.
    await page.evaluate(() => window.__popovers.inner.querySelector('div').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true })));
    await expect(popovers).toHaveCount(2);

    // Escape: the inner one only, and focus returns to its anchor inside the outer one.
    await events(page);
    await page.keyboard.press('Escape');
    await expect(popovers).toHaveCount(1);
    expect(await events(page)).toEqual([['inner', 'before-close', 'escape'], ['inner', 'close', 'escape']]);
    await expect(page.locator('#apply')).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(popovers).toHaveCount(0);
    await expect(page.locator('#outer')).toBeFocused();

    // A press in the outer one, outside the inner one, closes the inner one only.
    await open(page, 'outer', {}, 'form');
    await open(page, 'apply', { placement: 'end' }, 'text', 'inner');
    await events(page);
    await page.locator('#field').click();
    await expect(popovers).toHaveCount(1);
    expect((await events(page)).at(-1)).toEqual(['inner', 'close', 'outside']);

    // Closing the outer one closes the inner one with it, without asking it.
    await open(page, 'apply', { placement: 'end' }, 'text', 'inner');
    await events(page);
    await page.locator('#elsewhere').click();
    await expect(popovers).toHaveCount(0);
    expect(await events(page)).toEqual([['inner', 'before-close', 'outside'], ['inner', 'close', 'outside'], ['outer', 'before-close', 'outside'], ['outer', 'close', 'outside']]);
    await open(page, 'outer', {}, 'form');
    await open(page, 'apply', { placement: 'end', dismissal: 'manual' }, 'text', 'inner');
    await events(page);
    await page.evaluate(() => window.__popovers.outer.close('user'));
    await expect(popovers).toHaveCount(0);
    expect(await events(page)).toEqual([['outer', 'before-close', 'user'], ['inner', 'close', 'parent'], ['outer', 'close', 'user']]);
  });
});
