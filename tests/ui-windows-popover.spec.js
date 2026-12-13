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

// The boxes of a popover and its anchor in the coordinates of the desk.
const read = (page, name) => page.evaluate((name) => {
  const popover = window.__popovers[name];
  const space = window.__desk.getBoundingClientRect();
  const rect = (element) => {
    const box = element.getBoundingClientRect();
    return { left: box.left - space.left, top: box.top - space.top, right: box.right - space.left, bottom: box.bottom - space.top, width: box.width, height: box.height };
  };
  return {
    popover: rect(popover),
    anchor: rect(popover.anchorElement),
    placed: popover.placed,
    opened: popover.opened,
    connected: popover.isConnected,
    inLayer: popover.parentNode?.classList.contains('helios-overlay-layer') ?? false,
  };
}, name);

const events = (page) => page.evaluate(() => window.__events.splice(0));

test.describe('popover', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 900, height: 700 });
  });
  test.afterEach(() => watch.assertClean());

  test('windows-popover-01: the preferred side, the opposite side when there is no room, and never outside the scope', async ({ page }) => {
    await mountCustom(page, desk());
    await page.evaluate(() => {
      window.__anchor('top', { insetBlockStart: '20px', insetInlineStart: '20px' });
      window.__anchor('low', { insetBlockEnd: '10px', insetInlineStart: '20px' });
      window.__anchor('corner', { insetBlockEnd: '10px', insetInlineEnd: '4px' });
      window.__anchor('middle', { insetBlockStart: '180px', insetInlineStart: '260px' });
    });

    // Below, from the start edge, 4 away.
    await open(page, 'top');
    let box = await read(page, 'top');
    expect(box.placed).toBe('bottom-start');
    expect(box.popover.top).toBe(box.anchor.bottom + 4);
    expect(box.popover.left).toBe(box.anchor.left);
    expect(box.inLayer).toBe(true);

    // No room below: above.
    await open(page, 'low', { dismissal: 'manual' });
    box = await read(page, 'low');
    expect(box.placed).toBe('top-start');
    expect(box.popover.bottom).toBe(box.anchor.top - 4);

    // Near the corner: above, and 8 inside the scope.
    await open(page, 'corner', { dismissal: 'manual', placement: 'bottom-start' });
    box = await read(page, 'corner');
    expect(box.placed).toBe('top-start');
    expect(box.popover.right).toBe(WIDTH - 8);
    expect(box.popover.bottom).toBe(box.anchor.top - 4);

    // Every side and alignment around an anchor in the middle.
    const sides = {};
    for (const placement of ['bottom-start', 'bottom', 'bottom-end', 'top-start', 'top', 'top-end', 'start', 'end']) {
      await page.evaluate(() => window.__popovers.middle?.close());
      await open(page, 'middle', { dismissal: 'manual', placement, offset: 10 });
      const { popover, anchor, placed } = await read(page, 'middle');
      sides[placement] = [placed, Math.round(popover.left - anchor.left), Math.round(popover.top - anchor.top), Math.round(popover.right - anchor.right), Math.round(popover.bottom - anchor.bottom)];
    }
    const { popover: size, anchor } = await read(page, 'middle');
    const [w, h] = [Math.round(size.width), Math.round(size.height)];
    const centre = Math.round((anchor.width - size.width) / 2);
    expect(sides).toEqual({
      'bottom-start': ['bottom-start', 0, 24 + 10, w - 80, h + 10],
      bottom: ['bottom-center', centre, 24 + 10, -centre, h + 10],
      'bottom-end': ['bottom-end', 80 - w, 24 + 10, 0, h + 10],
      'top-start': ['top-start', 0, -h - 10, w - 80, -24 - 10],
      top: ['top-center', centre, -h - 10, -centre, -24 - 10],
      'top-end': ['top-end', 80 - w, -h - 10, 0, -24 - 10],
      start: ['left-start', -w - 10, 0, -80 - 10, h - 24],
      end: ['right-start', 80 + 10, 0, w + 10, h - 24],
    });
  });

  test('match-width, a change of placement while open, and start and end in a right-to-left scope', async ({ page }) => {
    await mountCustom(page, desk(`{ dir: 'rtl' }`));
    await page.evaluate(() => {
      window.__anchor('wide', { insetBlockStart: '20px', insetInlineStart: '100px', inlineSize: '240px' });
      window.__anchor('other', { insetBlockStart: '200px', insetInlineStart: '200px' });
    });
    await open(page, 'wide', { matchWidth: true });
    let box = await read(page, 'wide');
    expect(box.popover.width).toBe(240);
    // The start edge is the right edge.
    expect(box.popover.right).toBe(box.anchor.right);

    // The placement, the gap and the anchor change while it is open: it stays open and moves.
    await page.evaluate(() => {
      const popover = window.__popovers.wide;
      popover.matchWidth = false;
      popover.placement = 'end';
      popover.offset = 12;
    });
    await frames(page, 2);
    box = await read(page, 'wide');
    expect(box.opened).toBe(true);
    // The end is the left side.
    expect(box.placed).toBe('left-start');
    expect(box.popover.right).toBe(box.anchor.left - 12);
    expect(box.popover.width).toBeLessThan(240);
    expect(await events(page)).toEqual([['wide', 'open', null]]);

    await page.evaluate(() => {
      const popover = window.__popovers.wide;
      popover.anchor = document.getElementById('other');
      popover.placement = 'start';
    });
    await frames(page, 2);
    box = await read(page, 'wide');
    expect(box.placed).toBe('right-start');
    expect(box.popover.left).toBe(box.anchor.right + 12);
    expect(await page.evaluate(() => ['wide', 'other'].map((id) => [
      document.getElementById(id).getAttribute('aria-expanded'),
      document.getElementById(id).getAttribute('aria-controls') === window.__popovers.wide.id,
      document.getElementById(id).getAttribute('aria-haspopup'),
    ]))).toEqual([[null, false, null], ['true', true, 'dialog']]);
  });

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

  test('a popover without a heading is named by its anchor; a heading or a name of the host takes its place', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, desk());
    await page.evaluate(() => {
      window.__anchor('form', { insetBlockStart: '20px', insetInlineStart: '20px' });
    });
    const anchor = page.locator('#form');
    await open(page, 'form', {}, 'form');
    const popover = page.locator('#desk .helios-popover');
    await expect(popover).toHaveAttribute('role', 'dialog');
    await expect(popover).toHaveAttribute('aria-labelledby', 'form');
    await expect(popover).toHaveAccessibleName(await anchor.innerText());

    // A heading names it from then on, and without one the anchor does again.
    await popover.evaluate((element) => { element.heading = 'Rename'; });
    await expect(popover).toHaveAttribute('aria-label', 'Rename');
    await expect(popover).not.toHaveAttribute('aria-labelledby');
    await expect(popover).toHaveAccessibleName('Rename');
    await popover.evaluate((element) => { element.heading = ''; });
    await expect(popover).toHaveAttribute('aria-labelledby', 'form');

    // An anchor without an id gets one; a name the host wrote is left alone.
    const second = await page.evaluate(async () => {
      const el = window.__el;
      const HeliosPopover = window.__popovers.form.constructor;
      const desk = document.querySelector('#desk');
      const button = el('button', { type: 'button', text: 'Colour', style: { position: 'absolute', insetBlockStart: '60px', insetInlineStart: '20px' } });
      desk.append(button);
      const named = HeliosPopover.open(button, el('p', { text: 'Pick one.' }), { dismissal: 'manual' });
      await named.updateComplete;
      const first = { id: button.id, labelledby: named.getAttribute('aria-labelledby') };
      named.close();
      // The heading owns aria-label, so a host names a popover with aria-labelledby.
      const title = el('span', { id: 'fill-title', text: 'Fill colour' });
      const hosted = el(HeliosPopover, { anchor: button, dismissal: 'manual', 'aria-labelledby': 'fill-title' }, title, el('p', { text: 'Pick one.' }));
      desk.append(hosted);
      hosted.open();
      await hosted.updateComplete;
      const result = { ...first, hostLabelledby: hosted.getAttribute('aria-labelledby') };
      hosted.close();
      return result;
    });
    expect(second.id).not.toBe('');
    expect(second.labelledby).toBe(second.id);
    expect(second.hostLabelledby).toBe('fill-title');
    watch.assertClean();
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

  test('windows-popover-02: it follows its anchor when the panel scrolls, closes when the anchor leaves the view, and is placed again when sizes change', async ({ page }) => {
    await mountCustom(page, desk());
    await page.evaluate(() => {
      const el = window.__el;
      const scroller = el('div', { id: 'scroller', style: { position: 'absolute', insetBlockStart: '20px', insetInlineStart: '20px', inlineSize: '200px', blockSize: '160px', overflow: 'auto' } },
        el('div', { style: { position: 'relative', blockSize: '900px' } }));
      window.__desk.append(scroller);
      window.__anchor('inside', { insetBlockStart: '60px', insetInlineStart: '10px' }, scroller.firstChild);
      window.__anchor('low', { insetBlockEnd: '70px', insetInlineStart: '300px' });
    });
    await open(page, 'inside', { focusOnOpen: false });
    let box = await read(page, 'inside');
    expect(box.popover.top).toBe(box.anchor.bottom + 4);
    // Scrolled by 40: the popover moved with its anchor.
    await page.evaluate(() => { document.getElementById('scroller').scrollTop = 40; });
    await frames(page, 2);
    const moved = await read(page, 'inside');
    expect(moved.anchor.top).toBe(box.anchor.top - 40);
    expect(moved.popover.top).toBe(moved.anchor.bottom + 4);
    expect(moved.opened).toBe(true);
    // Scrolled out of the panel: closed.
    await events(page);
    await page.evaluate(() => { document.getElementById('scroller').scrollTop = 400; });
    await expect(page.locator('#desk .helios-popover')).toHaveCount(0);
    expect(await events(page)).toEqual([['inside', 'before-close', 'anchor'], ['inside', 'close', 'anchor']]);
    // A manual popover stays when its anchor scrolls out of view.
    await page.evaluate(() => { document.getElementById('scroller').scrollTop = 0; });
    await open(page, 'inside', { dismissal: 'manual', focusOnOpen: false });
    await frames(page, 2);
    await page.evaluate(() => { document.getElementById('scroller').scrollTop = 400; });
    await frames(page, 4);
    await expect(page.locator('#desk .helios-popover')).toHaveCount(1);
    await page.evaluate(() => window.__popovers.inside.close());
    await events(page);

    // The content grows: no room below any more, so it goes above.
    await open(page, 'low', { dismissal: 'manual', focusOnOpen: false });
    box = await read(page, 'low');
    expect(box.placed).toBe('bottom-start');
    await page.evaluate(() => { window.__popovers.low.querySelector('div').style.blockSize = '150px'; });
    await frames(page, 3);
    box = await read(page, 'low');
    expect(box.placed).toBe('top-start');
    expect(box.popover.bottom).toBe(box.anchor.top - 4);
    // The scope becomes narrower: the popover stays inside it.
    await page.evaluate(() => {
      document.getElementById('low').style.insetInlineStart = '';
      document.getElementById('low').style.insetInlineEnd = '4px';
      window.__desk.style.inlineSize = '300px';
    });
    await frames(page, 3);
    box = await read(page, 'low');
    expect(box.popover.right).toBe(300 - 8);
    // The anchor leaves the page: closed.
    await events(page);
    await page.evaluate(() => document.getElementById('low').remove());
    await expect(page.locator('#desk .helios-popover')).toHaveCount(0);
    expect((await events(page)).at(-1)).toEqual(['low', 'close', 'anchor']);
  });

  test('windows-popover-04: nothing is appended to the body; a popover written in the page waits there and returns there', async ({ page }) => {
    await mountCustom(page, desk());
    const bodyChildren = await page.evaluate(() => document.body.children.length);
    await page.evaluate(() => {
      const el = window.__el;
      const { lib } = window.__ui;
      const host = el('div', { id: 'host', style: { position: 'absolute', insetBlockStart: '20px', insetInlineStart: '20px' } });
      window.__desk.append(host);
      const button = el('button', { id: 'declared', type: 'button', text: 'Open' });
      // Written beside its anchor, which it names by id.
      const popover = el(lib.HeliosPopover, { id: 'tip', anchor: 'declared', heading: 'Declared' }, el('p', { text: 'Written in the page.' }));
      host.append(button, popover, el('span', { id: 'after', text: 'after' }));
      window.__popovers = { tip: window.__record(popover, 'tip') };
      button.addEventListener('click', () => popover.toggle());
    });
    await frames(page, 2);
    const tip = page.locator('#tip');
    // Closed: in the page where it was written, not shown, and the anchor says it opens something.
    await expect(tip).toBeHidden();
    expect(await page.evaluate(() => [document.getElementById('tip').parentNode.id, document.getElementById('tip').nextSibling.id])).toEqual(['host', 'after']);
    await expect(page.locator('#declared')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#declared')).toHaveAttribute('aria-haspopup', 'dialog');

    // The anchor opens it: it is shown in the overlay layer of its scope.
    await page.locator('#declared').click();
    await expect(tip).toBeVisible();
    expect(await page.evaluate(() => [document.getElementById('tip').parentNode.className, window.__desk.contains(document.getElementById('tip'))])).toEqual(['helios-overlay-layer', true]);
    expect(await page.evaluate(() => document.body.children.length)).toBe(bodyChildren);
    await expect(page.locator('#declared')).toHaveAttribute('aria-expanded', 'true');
    // The anchor closes it: it is back where it was written.
    await page.locator('#declared').click();
    await expect(tip).toBeHidden();
    expect(await page.evaluate(() => [document.getElementById('tip').parentNode.id, document.getElementById('tip').nextSibling.id])).toEqual(['host', 'after']);
    expect(await events(page)).toEqual([['tip', 'open', null], ['tip', 'before-close', 'trigger'], ['tip', 'close', 'trigger']]);

    // The property opens and closes it too.
    await page.evaluate(() => { document.getElementById('tip').opened = true; });
    await expect(tip).toBeVisible();
    await page.evaluate(() => { document.getElementById('tip').opened = false; });
    await expect(tip).toBeHidden();
    expect(await page.evaluate(() => document.getElementById('tip').parentNode.id)).toBe('host');

    // Removed while open: it is gone, and closed.
    await page.locator('#declared').click();
    await expect(tip).toBeVisible();
    await events(page);
    await page.evaluate(() => document.getElementById('tip').remove());
    await frames(page, 2);
    expect(await page.evaluate(() => [window.__popovers.tip.isConnected, window.__popovers.tip.opened, document.getElementById('declared').getAttribute('aria-expanded')])).toEqual([false, false, 'false']);
    expect(await events(page)).toEqual([['tip', 'close', 'removed']]);
    expect(await page.evaluate(() => window.__ui.lib.contextOf(window.__desk, 'overlay').popovers.count)).toBe(0);
  });

  test('a popover needs an anchor, the stack closes all, and a subclass places itself and chooses where focus goes', async ({ page }) => {
    await mountCustom(page, desk());
    await page.evaluate(() => {
      window.__anchor('a', { insetBlockStart: '20px', insetInlineStart: '20px' });
      window.__anchor('b', { insetBlockStart: '20px', insetInlineStart: '300px' });
    });
    const result = await page.evaluate(async () => {
      const { lib } = window.__ui;
      const el = window.__el;
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const out = {};
      const lonely = el(lib.HeliosPopover, {}, el('p', { text: 'No anchor' }));
      try {
        lonely.open();
        out.noAnchor = 'opened';
      } catch (error) {
        out.noAnchor = error.message;
      }
      out.lonely = [lonely.opened, lonely.opening];
      out.placements = lib.POPOVER_PLACEMENTS;

      class LabPopover extends lib.HeliosPopover {
        static tag = 'lab-popover';

        static role = 'group';

        static popupKind = 'true';

        mountOptions() {
          // At a corner of the scope, whatever the anchor.
          return { place: ({ bounds, size }) => ({ x: bounds.right - size.width - 20, y: bounds.top + 30, placement: 'corner' }) };
        }

        focusTargetOnOpen() {
          return this.querySelector('#second');
        }
      }
      lib.defineElement(LabPopover);
      const mine = LabPopover.open(document.getElementById('a'), [el('button', { id: 'first', type: 'button', text: 'First' }), el('button', { id: 'second', type: 'button', text: 'Second' })], { dismissal: 'manual' });
      await frame();
      const space = window.__desk.getBoundingClientRect();
      const box = mine.getBoundingClientRect();
      out.subclass = [mine instanceof LabPopover, mine.getAttribute('role'), document.getElementById('a').getAttribute('aria-haspopup'), mine.placed, Math.round(space.right - box.right), Math.round(box.top - space.top), document.activeElement.id, mine.classList.contains('helios-popover')];

      const other = lib.HeliosPopover.open(document.getElementById('b'), el('p', { text: 'Other' }), { focusOnOpen: false });
      await frame();
      const stack = lib.contextOf(window.__desk, 'overlay').popovers;
      out.before = stack.count;
      stack.closeAll();
      await frame();
      out.after = [stack.count, mine.opened, other.opened, mine.isConnected, stack.top];
      return out;
    });
    expect(result).toEqual({
      noAnchor: 'Helios UI: <helios-popover> needs an anchor that is in the page to open.',
      lonely: [false, false],
      placements: ['bottom-start', 'bottom', 'bottom-end', 'top-start', 'top', 'top-end', 'start', 'end'],
      subclass: [true, 'group', 'true', 'corner', 20, 30, 'second', true],
      before: 2,
      after: [0, false, false, false, null],
    });
  });
});
