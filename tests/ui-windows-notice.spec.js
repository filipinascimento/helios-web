// The notice and its service: docs/ui/spec/06_windows_and_overlays.md, section 9.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

// A scope with a box and an overlay layer of its own, as a workspace has.
const desk = ({ layout = null } = {}) => `({ lib, el }) => {
  const box = el('div', { id: 'desk', style: { position: 'relative', inlineSize: '600px', blockSize: '400px', overflow: 'hidden' } });
  const layer = new lib.OverlayLayer({ host: box });
  lib.provide(box, 'overlay', layer);
  ${layout ? `lib.provide(box, 'layout', { mode: '${layout}' });` : ''}
  box.append(el('button', { id: 'graph', type: 'button', text: 'graph', tabIndex: 0, style: { position: 'absolute', inset: '0', inlineSize: '100%', blockSize: '100%', border: '0', padding: '0' } }));
  window.__desk = box;
  window.__layer = layer;
  window.__log = [];
  window.__show = (message, options) => {
    const notice = lib.HeliosNotice.show(box, message, options);
    notice.addEventListener('helios-close', (event) => window.__log.push('close:' + event.detail.reason + ':' + notice.text));
    return notice;
  };
  return box;
}`;

const log = (page) => page.evaluate(() => window.__log.splice(0));
const shown = (page) => page.evaluate(() => [...document.querySelectorAll('#desk .helios-notice')].map((notice) => notice.text));

test.describe('notice', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.setViewportSize({ width: 900, height: 700 });
    await page.clock.install();
  });
  test.afterEach(() => watch.assertClean());

  test('windows-notice-01 and -02: a notice shows its text for 3.2 seconds; a second one replaces the first', async ({ page }) => {
    await mountCustom(page, desk());
    await page.evaluate(() => { window.__show('Imported 3 attributes'); });
    const notice = page.getByRole('status');
    await expect(notice).toHaveText('Imported 3 attributes');
    // One line, centred over its scope, 12 pixels from the bottom, in the overlay layer; it ignores the pointer.
    const place = await page.evaluate(() => {
      const notice = document.querySelector('.helios-notice');
      const box = notice.getBoundingClientRect();
      const desk = window.__desk.getBoundingClientRect();
      const style = getComputedStyle(notice);
      const at = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return {
        layer: [notice.parentNode.className, notice.dataset.layer, notice.dataset.place],
        centred: Math.abs((box.left + box.right) / 2 - (desk.left + desk.right) / 2) <= 1,
        bottom: Math.round(desk.bottom - box.bottom),
        style: [style.paddingTop, style.paddingLeft, style.borderTopLeftRadius, style.whiteSpace, style.pointerEvents],
        under: at.id,
        zIndex: style.zIndex,
      };
    });
    expect(place).toEqual({ layer: ['helios-overlay-layer', 'notice', 'bottom'], centred: true, bottom: 12, style: ['6px', '11px', '8px', 'nowrap', 'none'], under: 'graph', zIndex: '9' });
    // 01: there before 3.2 seconds have passed, gone after.
    await page.clock.fastForward(2900);
    expect(await shown(page)).toEqual(['Imported 3 attributes']);
    await page.clock.fastForward(600);
    await expect(notice).toHaveCount(0);
    expect(await log(page)).toEqual(['close:timeout:Imported 3 attributes']);

    // 02: a second notice replaces the first.
    await page.evaluate(() => { window.__show('First'); window.__show('Second'); });
    await expect(notice).toHaveText('Second');
    expect(await shown(page)).toEqual(['Second']);
    expect(await log(page)).toEqual(['close:replaced:First']);
    // The time of the second one is its own.
    await page.clock.fastForward(2900);
    expect(await shown(page)).toEqual(['Second']);
    await page.evaluate(() => { window.__show('Third'); });
    await page.clock.fastForward(2900);
    expect(await shown(page)).toEqual(['Third']);
    await page.clock.fastForward(600);
    expect(await shown(page)).toEqual([]);
    expect(await log(page)).toEqual(['close:replaced:Second', 'close:timeout:Third']);
  });

  test('windows-notice-04: a notice with an action stays 8 seconds, waits while the pointer is over it or focus is on its action, and runs the action once', async ({ page }) => {
    await mountCustom(page, desk());
    await page.evaluate(() => {
      window.__runs = 0;
      window.__show('Removed 12 nodes', { action: { label: 'Undo', run: () => { window.__runs += 1; } } });
    });
    const notice = page.getByRole('status');
    const undo = notice.getByRole('button', { name: 'Undo' });
    await expect(undo).toBeVisible();
    // With an action it takes the pointer.
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.helios-notice')).pointerEvents)).toBe('auto');
    // Still there after 7 seconds.
    await page.clock.fastForward(7000);
    expect(await shown(page)).toEqual(['Removed 12 nodes']);
    // The pointer over it: it waits, however long.
    await notice.hover();
    await page.clock.fastForward(30000);
    expect(await shown(page)).toEqual(['Removed 12 nodes']);
    // The pointer leaves: the second that was left runs out.
    await page.mouse.move(5, 5);
    await page.clock.fastForward(500);
    expect(await shown(page)).toEqual(['Removed 12 nodes']);
    await page.clock.fastForward(800);
    expect(await shown(page)).toEqual([]);
    expect(await log(page)).toEqual(['close:timeout:Removed 12 nodes']);
    expect(await page.evaluate(() => window.__runs)).toBe(0);

    // Focus on the action: it waits too.
    await page.evaluate(() => { window.__show('Removed 3 edges', { action: { label: 'Undo', run: () => { window.__runs += 1; } } }); });
    await undo.focus();
    await page.clock.fastForward(30000);
    expect(await shown(page)).toEqual(['Removed 3 edges']);
    // The action runs once and closes the notice, also when it is pressed twice.
    await page.evaluate(() => {
      const button = document.querySelector('.helios-notice').actionElement;
      button.click();
      button.click();
    });
    await expect(notice).toHaveCount(0);
    expect(await page.evaluate(() => window.__runs)).toBe(1);
    expect(await log(page)).toEqual(['close:action:Removed 3 edges']);
  });
});
