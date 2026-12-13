// The drawer: docs/ui/spec/06_windows_and_overlays.md, section 5.
// Ported from heliosweb-dev/tests/workspace-navigation.mjs (the workspace drawer).
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A scope with an overlay layer of its own, a trigger, and a drawer written beside it.
// The list is drawn when the drawer opens, as the workspace drawer does.
const desk = ({ width = 700, height = 500, top = 120, left = 20, rows = 3, layout = null, attributes = '{}' } = {}) => `({ lib, el }) => {
  const box = el('div', { id: 'desk', style: { position: 'relative', inlineSize: '${width}px', blockSize: '${height}px', overflow: 'hidden' }, ...(${attributes}) });
  lib.provide(box, 'overlay', new lib.OverlayLayer({ host: box }));
  ${layout ? `lib.provide(box, 'layout', { mode: '${layout}' });` : ''}
  const trigger = el('button', { id: 'document', type: 'button', text: 'Research topics', tabIndex: 0, style: { position: 'absolute', insetBlockStart: '${top}px', insetInlineStart: '${left}px', inlineSize: '120px', blockSize: '30px', padding: '0' } });
  const other = el('button', { id: 'other', type: 'button', text: 'Other', tabIndex: 0, style: { position: 'absolute', insetBlockEnd: '4px', insetInlineEnd: '4px' } });
  const drawer = el(lib.HeliosDrawer, { id: 'workspaces', trigger: 'document', heading: 'Workspaces' });
  window.__log = [];
  window.__draws = 0;
  window.__rows = ${rows};
  drawer.addEventListener('helios-before-open', () => {
    window.__draws += 1;
    drawer.contentRoot.replaceChildren(...Array.from({ length: window.__rows }, (_, index) => {
      const item = el('button', { type: 'button', text: 'Open network ' + (index + 1), style: { display: 'block', inlineSize: '100%', minBlockSize: '44px' } });
      item.addEventListener('click', () => { window.__log.push('chose:' + (index + 1)); drawer.close(); });
      return item;
    }));
  });
  for (const type of ['helios-open', 'helios-close']) {
    drawer.addEventListener(type, (event) => { if (event.target === drawer) window.__log.push(type.slice(7) + (event.detail?.reason ? ':' + event.detail.reason : '')); });
  }
  box.append(trigger, other, drawer);
  window.__desk = box;
  window.__drawer = drawer;
  return box;
}`;

const log = (page) => page.evaluate(() => window.__log.splice(0));
const boxes = (page) => page.evaluate(() => {
  const rect = (element) => { const box = element.getBoundingClientRect(); return { left: Math.round(box.left), top: Math.round(box.top), right: Math.round(box.right), bottom: Math.round(box.bottom), width: Math.round(box.width), height: Math.round(box.height) }; };
  return { desk: rect(window.__desk), trigger: rect(document.getElementById('document')), drawer: rect(window.__drawer), placed: window.__drawer.placed };
});

test.describe('drawer', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 900, height: 700 });
  });
  test.afterEach(() => watch.assertClean());

  test('windows-drawer-01: pressing the trigger opens the drawer beside it with a pointer and above it in the phone layout; aria-expanded follows', async ({ page }) => {
    await mountCustom(page, desk());
    const trigger = page.locator('#document');
    const drawer = page.getByRole('dialog', { name: 'Workspaces' });
    // Closed: it takes no room, and the trigger says what it opens.
    await expect(drawer).toHaveCount(0);
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    expect(await page.evaluate(() => [window.__drawer.getClientRects().length, window.__draws])).toEqual([0, 0]);

    await trigger.click();
    await expect(drawer).toBeVisible();
    await frames(page);
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(await trigger.getAttribute('aria-controls')).toBe('workspaces');
    let now = await boxes(page);
    // Beside the trigger: 7 pixels after its end edge, level with its top.
    expect(now.drawer.left - now.trigger.right).toBe(7);
    expect(now.drawer.top).toBe(now.trigger.top);
    expect(now.placed).toBe('end');
    expect(now.drawer.width).toBe(300);
    // A dialog that is not modal, named by its title.
    expect(await page.evaluate(() => {
      const drawer = window.__drawer;
      const heading = drawer.querySelector('.helios-drawer__heading');
      return [drawer.getAttribute('role'), drawer.getAttribute('aria-modal'), drawer.getAttribute('aria-labelledby') === heading.id, heading.localName, heading.textContent, drawer.parentNode.className];
    })).toEqual(['dialog', null, true, 'h2', 'Workspaces', 'helios-overlay-layer']);
    // The trigger again closes it.
    await trigger.click();
    await expect(drawer).toHaveCount(0);
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(await page.evaluate(() => window.__drawer.parentNode.id)).toBe('desk');
    expect(await log(page)).toEqual(['open', 'close:trigger']);

    // A trigger near the top: the drawer keeps 5 pixels from the top of the scope.
    await page.evaluate(() => { document.getElementById('document').style.insetBlockStart = '1px'; });
    await trigger.click();
    await frames(page);
    now = await boxes(page);
    expect(now.drawer.top - now.desk.top).toBe(5);
    expect(now.drawer.left - now.trigger.right).toBe(7);
    await trigger.click();

    // The phone layout: above the trigger, 6 pixels from the start edge, its bottom 5 pixels above the trigger.
    await page.evaluate(() => {
      document.getElementById('document').style.insetBlockStart = '440px';
      window.__ui.lib.provide(window.__desk, 'layout', { mode: 'phone' });
    });
    await trigger.click();
    await frames(page);
    now = await boxes(page);
    expect(now.drawer.left - now.desk.left).toBe(6);
    expect(now.trigger.top - now.drawer.bottom).toBe(5);
    expect(now.placed).toBe('above');
    // The layout changes under an open drawer: it takes its other place.
    await page.evaluate(() => { window.__ui.lib.provide(window.__desk, 'layout', { mode: 'desktop' }); });
    await frames(page);
    now = await boxes(page);
    expect(now.placed).toBe('end');
    expect(now.drawer.left - now.trigger.right).toBe(7);
    // The placement can be fixed, whatever the layout.
    await page.evaluate(async () => { window.__drawer.placement = 'above'; await window.__drawer.updateComplete; });
    await frames(page);
    now = await boxes(page);
    expect(now.placed).toBe('above');
    expect(now.trigger.top - now.drawer.bottom).toBe(5);
  });

  test('windows-drawer-02 and -04: choosing an item closes the drawer; Escape closes it and returns focus to the trigger; the list is drawn when it opens', async ({ page }) => {
    await mountCustom(page, desk());
    const trigger = page.locator('#document');
    const drawer = page.getByRole('dialog', { name: 'Workspaces' });
    // The keyboard opens it from the trigger, and focus goes to the first item of the list.
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(drawer).toBeVisible();
    await frames(page);
    expect(await page.evaluate(() => document.activeElement.textContent)).toBe('Open network 1');
    // 02: choosing an item closes the drawer.
    await drawer.getByRole('button', { name: 'Open network 2' }).click();
    await expect(drawer).toHaveCount(0);
    expect(await log(page)).toEqual(['open', 'chose:2', 'close:api']);
    await expect(trigger).toBeFocused();
    // Drawn once for each opening, and not while it is closed.
    expect(await page.evaluate(() => window.__draws)).toBe(1);
    await page.evaluate(() => { window.__rows = 5; });
    await page.keyboard.press('Enter');
    await expect(drawer.getByRole('button', { name: /Open network/ })).toHaveCount(5);
    expect(await page.evaluate(() => window.__draws)).toBe(2);
    // 04: Escape closes it, and focus is back on the trigger.
    await frames(page);
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(await log(page)).toEqual(['open', 'close:escape']);
    // The close button, named after the title, closes it too.
    await trigger.click();
    await drawer.getByRole('button', { name: 'Close workspaces' }).click();
    await expect(drawer).toHaveCount(0);
    expect(await log(page)).toEqual(['open', 'close:user']);
    // A press outside closes it.
    await trigger.click();
    await expect(drawer).toBeVisible();
    await page.locator('#other').click();
    await expect(drawer).toHaveCount(0);
    expect(await log(page)).toEqual(['open', 'close:outside']);
    // An empty list: focus is on the drawer itself.
    await page.evaluate(() => { window.__rows = 0; });
    await trigger.click();
    await expect(drawer).toBeVisible();
    await frames(page);
    expect(await page.evaluate(() => document.activeElement === window.__drawer)).toBe(true);
  });

  test('windows-drawer-03: with many items the title keeps its place and the list scrolls; the drawer is at most 75% of the height of its scope', async ({ page }) => {
    await mountCustom(page, desk({ rows: 40, top: 20 }));
    await page.locator('#document').click();
    const drawer = page.getByRole('dialog', { name: 'Workspaces' });
    await expect(drawer).toBeVisible();
    await frames(page);
    const read = () => page.evaluate(() => {
      const drawer = window.__drawer;
      const list = drawer.contentRoot;
      const header = drawer.querySelector('.helios-drawer__header');
      const box = drawer.getBoundingClientRect();
      const style = getComputedStyle(drawer);
      const heading = getComputedStyle(drawer.querySelector('.helios-drawer__heading'));
      const close = drawer.querySelector('.helios-drawer__close').getBoundingClientRect();
      return {
        height: Math.round(box.height),
        scope: window.__desk.clientHeight,
        headerTop: Math.round(header.getBoundingClientRect().top - box.top),
        scrolls: list.scrollHeight > list.clientHeight,
        scrollTop: Math.round(list.scrollTop),
        listInside: list.getBoundingClientRect().bottom <= box.bottom,
        hints: [...drawer.querySelectorAll(':scope > .helios-scroll-hint')].filter((hint) => !hint.hidden).map((hint) => hint.dataset.edge),
        padding: style.padding,
        radius: style.borderTopLeftRadius,
        heading: `${heading.fontWeight} ${heading.fontSize}`,
        close: [Math.round(close.width), Math.round(close.height)],
      };
    });
    let now = await read();
    expect(now.height).toBe(Math.round(now.scope * 0.75));
    expect(now.scrolls).toBe(true);
    expect(now.listInside).toBe(true);
    expect(now.hints).toEqual(['down']);
    // The measures of the specification.
    expect(now.padding).toBe('0px 10px 8px');
    expect(now.radius).toBe('7px');
    expect(now.heading).toBe('600 15px');
    expect(now.close).toEqual([36, 36]);
    const headerAt = now.headerTop;
    // Scrolled: the title has not moved, and the hints follow.
    await page.evaluate(() => { window.__drawer.contentRoot.scrollTop = 600; });
    await frames(page, 4);
    now = await read();
    expect(now.scrollTop).toBe(600);
    expect(now.headerTop).toBe(headerAt);
    expect([...now.hints].sort()).toEqual(['down', 'up']);
    await expect(drawer.getByRole('heading', { level: 2, name: 'Workspaces' })).toBeVisible();
    // Closed: the hints are gone.
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => window.__drawer.querySelectorAll('.helios-scroll-hint').length)).toBe(0);
  });

  test('a narrow scope, right to left, a scope that is resized, and a trigger that changes', async ({ page }) => {
    await mountCustom(page, desk({ width: 280, height: 400, top: 300, left: 10, layout: 'phone' }));
    const trigger = page.locator('#document');
    await trigger.click();
    await frames(page);
    let now = await boxes(page);
    // Never wider than the scope less 12 pixels.
    expect(now.drawer.width).toBe(268);
    expect(now.drawer.left - now.desk.left).toBe(6);
    expect(now.trigger.top - now.drawer.bottom).toBe(5);
    // The scope grows: the drawer is placed again, and takes its full width.
    await page.evaluate(() => { window.__desk.style.inlineSize = '500px'; });
    await frames(page, 4);
    now = await boxes(page);
    expect(now.drawer.width).toBe(300);
    expect(now.drawer.left - now.desk.left).toBe(6);
    // From right to left it starts at the right edge.
    await page.evaluate(() => { window.__desk.dir = 'rtl'; window.__drawer.reposition(); });
    await frames(page, 3);
    now = await boxes(page);
    expect(now.desk.right - now.drawer.right).toBe(6);
    await page.evaluate(async () => { window.__drawer.placement = 'end'; await window.__drawer.updateComplete; });
    await frames(page, 3);
    now = await boxes(page);
    // Beside the trigger is before it, from right to left; kept inside the scope.
    expect(now.drawer.right).toBeLessThanOrEqual(now.trigger.left - 7);
    expect(now.drawer.left - now.desk.left).toBeGreaterThanOrEqual(6);
    await page.keyboard.press('Escape');
    await log(page);

    // Another trigger: the first one opens nothing any more.
    const result = await page.evaluate(async () => {
      const drawer = window.__drawer;
      const first = document.getElementById('document');
      const other = document.getElementById('other');
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      drawer.trigger = other;
      await drawer.updateComplete;
      const out = { same: drawer.anchor === other && drawer.trigger === other && drawer.anchorElement === other };
      out.first = [first.getAttribute('aria-expanded'), first.getAttribute('aria-haspopup')];
      out.other = [other.getAttribute('aria-expanded'), other.getAttribute('aria-haspopup')];
      first.click();
      await frame();
      out.afterFirst = drawer.opened;
      other.click();
      await frame();
      out.afterOther = [drawer.opened, other.getAttribute('aria-expanded')];
      other.click();
      await frame();
      out.closed = drawer.opened;
      // Named by its id in the markup.
      drawer.setAttribute('trigger', 'document');
      await drawer.updateComplete;
      first.click();
      await frame();
      out.byId = [drawer.opened, drawer.anchorElement === first];
      // Without a title the close button is "Close", and the drawer has no name of its own.
      drawer.heading = '';
      await drawer.updateComplete;
      out.untitled = [drawer.hasAttribute('aria-labelledby'), drawer.querySelector('.helios-drawer__close').getAttribute('aria-label'), drawer.querySelector('.helios-drawer__heading').hidden];
      // Taken out of the page while open: closed, and its trigger opens nothing.
      drawer.remove();
      await frame();
      out.removed = [drawer.opened, first.getAttribute('aria-expanded')];
      first.click();
      await frame();
      out.afterRemoval = drawer.opened;
      return out;
    });
    expect(result).toEqual({
      same: true,
      first: [null, null],
      other: ['false', 'dialog'],
      afterFirst: false,
      afterOther: [true, 'true'],
      closed: false,
      byId: [true, true],
      untitled: [false, 'Close', true],
      removed: [false, 'false'],
      afterRemoval: false,
    });
  });

  test('a subclass of the drawer keeps its parts and chooses its place', async ({ page }) => {
    await mountCustom(page, desk());
    const result = await page.evaluate(async () => {
      const { lib } = window.__ui;
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      class LabDrawer extends lib.HeliosDrawer {
        static tag = 'lab-drawer';
        focusTargetOnOpen() { return this.querySelector('.helios-drawer__close'); }
      }
      lib.defineElement(LabDrawer);
      const drawer = LabDrawer.open(document.getElementById('other'), 'Content', { heading: 'Lab', placement: 'above' });
      await frame();
      const out = [drawer instanceof lib.HeliosPopover, drawer.classList.contains('helios-drawer'), drawer.classList.contains('helios-popover'), drawer.placed, document.activeElement === drawer.querySelector('.helios-drawer__close'), drawer.contentRoot.textContent];
      drawer.close();
      await frame();
      return [...out, drawer.isConnected];
    });
    expect(result).toEqual([true, true, true, 'above', true, 'Content', false]);
  });
});
