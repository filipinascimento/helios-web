// The notice and its service: docs/ui/spec/06_windows_and_overlays.md, section 9.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

const frames = (page, count = 2) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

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

  test('kinds, durations, and a notice that is changed in place', async ({ page }) => {
    await mountCustom(page, desk());
    const result = await page.evaluate(async () => {
      const { lib } = window.__ui;
      const service = lib.HeliosNotice.serviceFor(window.__desk);
      const out = {};
      const border = (notice) => getComputedStyle(notice).borderTopColor;
      const kinds = {};
      for (const kind of ['info', 'success', 'warning', 'error']) {
        const notice = service.show(kind, { kind });
        await notice.updateComplete;
        kinds[kind] = [notice.getAttribute('role'), notice.dataset.kind, notice.timeout, border(notice)];
      }
      out.roles = Object.values(kinds).map((entry) => entry.slice(0, 3));
      out.colours = new Set(Object.values(kinds).map((entry) => entry[3])).size;
      // Durations: a given one, one with an action, one that stays.
      out.timeouts = [
        service.show('a', { duration: 500 }).timeout,
        service.show('a', { action: { label: 'Undo', run() {} } }).timeout,
        service.show('a', { kind: 'error', action: { label: 'Retry', run() {} } }).timeout,
        service.show('a', { duration: 0 }).timeout,
      ];
      // The same id: the notice that is shown is changed in place.
      const first = service.show('Saving…', { id: 'save', duration: 0 });
      const second = service.show('Saved', { id: 'save', kind: 'success' });
      await second.updateComplete;
      out.inPlace = [first === second, service.current === first, second.textContent, second.dataset.kind, document.querySelectorAll('#desk .helios-notice').length];
      // Another id, or none: a new notice.
      const third = service.show('Other', { id: 'other' });
      out.other = [third === first, first.isConnected, service.current === third];
      // The service is the one a component reaches through its context.
      out.context = lib.contextOf(window.__desk.querySelector('#graph'), 'notices') === service;
      service.clear();
      out.cleared = [service.current, document.querySelectorAll('#desk .helios-notice').length];
      return out;
    });
    expect(result.roles).toEqual([['status', 'info', 3200], ['status', 'success', 3200], ['status', 'warning', 3200], ['alert', 'error', 6000]]);
    expect(result.colours).toBe(4);
    expect(result.timeouts).toEqual([500, 8000, 8000, 0]);
    expect(result.inPlace).toEqual([true, true, 'Saved', 'success', 1]);
    expect(result.other).toEqual([false, false, true]);
    expect(result.context).toBe(true);
    expect(result.cleared).toEqual([null, 0]);
    // A notice that stays is there after a minute; one changed in place starts its time again.
    await page.evaluate(() => { window.__show('Stays', { duration: 0 }); });
    await page.clock.fastForward(60000);
    expect(await shown(page)).toEqual(['Stays']);
    // Nothing else takes it away, so it has a button "Dismiss", after its text. A notice with a time has none.
    const staying = page.locator('#desk .helios-notice');
    const dismiss = staying.getByRole('button', { name: 'Dismiss' });
    await expect(dismiss).toBeVisible();
    expect(await staying.evaluate((notice) => [
      notice.dismissElement === notice.lastElementChild,
      notice.hasAttribute('data-stays'),
      getComputedStyle(notice).pointerEvents,
    ])).toEqual([true, true, 'auto']);
    await page.evaluate(() => {
      window.__reasons = [];
      document.querySelector('#desk .helios-notice').addEventListener('helios-close', (event) => window.__reasons.push(event.detail.reason));
    });
    await dismiss.click();
    expect(await shown(page)).toEqual([]);
    expect(await page.evaluate(() => window.__reasons)).toEqual(['dismiss']);
    await page.evaluate(() => { window.__show('Goes', { duration: 500 }); });
    expect(await page.locator('#desk .helios-notice').evaluate((notice) => [notice.dismissElement, notice.hasAttribute('data-stays'), notice.querySelectorAll('button').length])).toEqual([null, false, 0]);
    await page.clock.fastForward(600);
    await page.evaluate(() => { window.__show('Saving…', { id: 'save' }); });
    await page.clock.fastForward(2500);
    await page.evaluate(() => { window.__ui.lib.HeliosNotice.serviceFor(window.__desk).show('Saved', { id: 'save' }); });
    await page.clock.fastForward(2500);
    expect(await shown(page)).toEqual(['Saved']);
    await page.clock.fastForward(1000);
    expect(await shown(page)).toEqual([]);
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

  test('windows-notice-05: in the phone layout the notice is near the top and does not take taps meant for the graph; a long text is cut', async ({ page }) => {
    await mountCustom(page, desk({ layout: 'phone' }));
    await page.evaluate(() => { window.__show('Imported 3 attributes'); });
    await frames(page);
    let place = await page.evaluate(() => {
      const notice = document.querySelector('.helios-notice');
      const box = notice.getBoundingClientRect();
      const desk = window.__desk.getBoundingClientRect();
      return { place: notice.dataset.place, top: Math.round(box.top - desk.top), under: document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2).id };
    });
    expect(place).toEqual({ place: 'top', top: 12, under: 'graph' });
    // A tap where the notice is reaches the graph.
    await page.evaluate(() => { document.getElementById('graph').addEventListener('click', () => window.__log.push('graph')); });
    const box = await page.locator('.helios-notice').boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    expect(await log(page)).toEqual(['graph']);
    // The layout changes: the notice that is shown moves.
    await page.evaluate(() => { window.__ui.lib.provide(window.__desk, 'layout', { mode: 'desktop' }); });
    await frames(page);
    expect(await page.evaluate(() => document.querySelector('.helios-notice').dataset.place)).toBe('bottom');
    // A text that is too long: one line, at most 95% of the width, cut with an ellipsis.
    await page.evaluate(() => { window.__show('Close other Helios Studio tabs to update the workspace library, then choose the file again and wait for the import to finish.'); });
    await frames(page);
    place = await page.evaluate(() => {
      const notice = document.querySelector('.helios-notice');
      const text = notice.querySelector('.helios-notice__text');
      const box = notice.getBoundingClientRect();
      const desk = window.__desk.getBoundingClientRect();
      return { width: Math.round(box.width), cut: text.scrollWidth > text.clientWidth, overflow: getComputedStyle(text).textOverflow, lines: Math.round(box.height), inside: box.left >= desk.left && box.right <= desk.right };
    });
    expect(place.width).toBe(570);
    expect(place.cut).toBe(true);
    expect(place.overflow).toBe('ellipsis');
    expect(place.lines).toBeLessThan(40);
    expect(place.inside).toBe(true);
  });

  test('an error that is reported, an action that fails, a subclass, a notice written in the page, and the end of the scope', async ({ page }) => {
    await mountCustom(page, desk());
    const result = await page.evaluate(async () => {
      const { lib } = window.__ui;
      const el = (tag, props, ...children) => lib.createElement(document, tag, props, children);
      const service = lib.HeliosNotice.serviceFor(window.__desk);
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
      const out = {};
      // report: the message of the error, as an error notice.
      const reported = service.report(new Error('Could not read the file'));
      await reported.updateComplete;
      out.reported = [reported.text, reported.kind, reported.getAttribute('role')];
      // An action that throws says so in a notice.
      const failing = service.show('Removed', { action: { label: 'Undo', run: () => { throw new Error('Nothing to undo'); } } });
      await failing.updateComplete;
      failing.actionElement.click();
      await frame();
      out.failed = [service.current?.text, service.current?.kind];
      // An action whose promise rejects, too.
      const later = service.show('Removed', { action: { label: 'Undo', run: () => Promise.reject(new Error('Undo failed')) } });
      await later.updateComplete;
      later.actionElement.click();
      await frame();
      out.rejected = [service.current?.text, service.current?.kind];
      // A subclass shows notices of its own class in the same service.
      class LabNotice extends lib.HeliosNotice {
        static tag = 'lab-notice';
      }
      lib.defineElement(LabNotice);
      const lab = LabNotice.show(window.__desk, 'From the lab');
      out.subclass = [lab instanceof LabNotice, lab.classList.contains('helios-notice'), service.current === lab, LabNotice.serviceFor(window.__desk) === service];
      service.clear();
      // Written in the page: it stays where it was written, and closing hides it.
      const written = el(lib.HeliosNotice, { text: 'In the page', duration: 0 });
      window.__desk.append(written);
      await written.updateComplete;
      out.written = [written.hasAttribute('data-layer'), written.hasAttribute('data-place'), getComputedStyle(written).position, written.parentNode.id];
      const reasons = [];
      written.addEventListener('helios-close', (event) => reasons.push(event.detail.reason));
      written.close();
      written.close();
      out.closed = [written.hidden, written.isConnected, reasons];
      written.restart();
      out.again = written.hidden;
      written.remove();
      // The overlay layer goes away: so does the notice that is shown.
      const last = service.show('Last', { duration: 0 });
      const ended = [];
      last.addEventListener('helios-close', (event) => ended.push(event.detail.reason));
      window.__layer.destroy();
      out.ended = [ended, last.isConnected, document.querySelectorAll('.helios-notice').length];
      return out;
    });
    expect(result).toEqual({
      reported: ['Could not read the file', 'error', 'alert'],
      failed: ['Nothing to undo', 'error'],
      rejected: ['Undo failed', 'error'],
      subclass: [true, true, true, true],
      written: [false, false, 'static', 'desk'],
      closed: [true, true, ['api']],
      again: false,
      ended: [['removed'], false, 0],
    });
    // Each error was logged, and nothing else was. (How an engine prints an error object differs.)
    expect(watch.errors).toHaveLength(3);
    expect(watch.errors.every((entry) => entry.startsWith('console.error:'))).toBe(true);
    watch.errors.length = 0;
  });
});
