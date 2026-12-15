// The scroll area and its hints: docs/ui/spec/05_panels.md, section 5.
// Ported from heliosweb-dev/tests/scroll-hints.mjs and inner-scroll.mjs.
import { test, expect } from '@playwright/test';
import { mountCustom, openGallery, watchPage } from './ui-helpers.js';

const frames = (page, count = 2) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

test.describe('scroll area', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    // A press scrolls at once, so a test reads the position without waiting for an animation.
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });
  test.afterEach(() => watch.assertClean());

  test('panels-scroll-07, -08: with scan a list inside gets its own hints, below what its sticky header covers', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosScrollArea, { scan: true, style: { blockSize: '260px' } },
      el('p', { text: 'Above', style: { margin: '0', blockSize: '30px' } }),
      el('div', { class: 'inner', style: { blockSize: '100px', overflow: 'auto', scrollPaddingTop: '22px', position: 'relative' } },
        el('div', { class: 'head', text: 'Name', style: { position: 'sticky', top: '0', blockSize: '22px' } }),
        ...Array.from({ length: 12 }, (_, index) => el('p', { text: `Row ${index + 1}`, style: { margin: '0', blockSize: '20px' } }))),
      el('textarea', { class: 'native', rows: 2, value: 'one\ntwo\nthree\nfour\nfive' }),
      ...Array.from({ length: 12 }, (_, index) => el('p', { text: `Below ${index + 1}`, style: { margin: '0', blockSize: '24px' } }))), { width: 300 });
    await frames(page, 4);
    const read = () => page.evaluate(() => {
      const area = window.__ui.element;
      const inner = area.querySelector('.inner');
      const layer = area.scroller.querySelector('.helios-scroll-hints-layer');
      const box = (element) => { const { left, top, right, bottom, width } = element.getBoundingClientRect(); return { left, top, right, bottom, width }; };
      const shown = [...layer.querySelectorAll('.helios-scroll-hint')].filter((hint) => !hint.hidden);
      return {
        outer: area.hintedEdges.sort(),
        inner: shown.map((hint) => ({ edge: hint.dataset.edge, band: box(hint) })),
        innerBox: box(inner),
        clientWidth: inner.clientWidth,
        hintCount: layer.querySelectorAll('.helios-scroll-hint').length,
      };
    });
    const first = await read();
    expect(first.outer).toEqual(['down']);
    // At the first row: down only, on the list's own lower edge.
    expect(first.inner.map((hint) => hint.edge)).toEqual(['down']);
    expect(Math.abs(first.inner[0].band.bottom - first.innerBox.bottom)).toBeLessThanOrEqual(1);
    expect(Math.abs(first.inner[0].band.width - first.clientWidth)).toBeLessThanOrEqual(1);
    // In the middle: up and down; the hint up starts below the sticky header.
    await page.evaluate(() => { window.__ui.element.querySelector('.inner').scrollTop = 60; });
    await frames(page, 3);
    const middle = await read();
    expect(middle.inner.map((hint) => hint.edge).sort()).toEqual(['down', 'up']);
    const up = middle.inner.find((hint) => hint.edge === 'up');
    expect(Math.abs(up.band.top - (middle.innerBox.top + 22))).toBeLessThanOrEqual(1);
    // At the last row: up only.
    await page.evaluate(() => { window.__ui.element.querySelector('.inner').scrollTop = 1e6; });
    await frames(page, 3);
    expect((await read()).inner.map((hint) => hint.edge)).toEqual(['up']);
    // A native field keeps its own scrolling: the textarea got no hints.
    expect((await read()).hintCount).toBeLessThanOrEqual(2);
    // The hints of the list scroll with the area: they stay on the list.
    await page.evaluate(() => { window.__ui.element.querySelector('.inner').scrollTop = 0; window.__ui.element.scroller.scrollTop = 20; });
    await frames(page, 3);
    const moved = await read();
    expect(Math.abs(moved.inner[0].band.bottom - moved.innerBox.bottom)).toBeLessThanOrEqual(1);
  });

  test('panels-scroll-11: the hints of a list inside stay on the list when something around it grows, shrinks, appears or goes, in the frame of the change', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => {
      const list = (name) => el('div', { class: name, style: { blockSize: '100px', overflow: 'auto' } }, ...Array.from({ length: 12 }, (_, index) => el('p', { text: `${name} ${index + 1}`, style: { margin: '0', blockSize: '20px' } })));
      return el(lib.HeliosScrollArea, { scan: true, style: { blockSize: '420px' } },
        el('p', { class: 'above', text: 'Above', style: { margin: '0', blockSize: '30px' } }),
        list('first'),
        el('p', { class: 'between', text: 'Between', style: { margin: '0', blockSize: '24px' } }),
        // A box of a fixed size: what grows inside it moves the list without changing the size of the box.
        el('div', { class: 'box', style: { blockSize: '160px', overflow: 'hidden' } },
          el('p', { class: 'lead', text: 'Lead', style: { margin: '0', blockSize: '20px' } }),
          list('second')),
        ...Array.from({ length: 6 }, (_, index) => el('p', { text: `Below ${index + 1}`, style: { margin: '0', blockSize: '24px' } })));
    }, { width: 300 });
    await frames(page, 4);
    // How far each list's hint is from the lower edge of its list, after `change` and one frame: the frame in which
    // the page lays the change out is the frame the hints are placed in.
    const after = (change) => page.evaluate(async (change) => {
      const area = window.__ui.element;
      const layer = area.scroller.querySelector('.helios-scroll-hints-layer');
      const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
      // eslint-disable-next-line no-new-func
      new Function('area', change)(area);
      await frame();
      await frame();
      const shown = [...layer.querySelectorAll('.helios-scroll-hint')].filter((hint) => !hint.hidden).map((hint) => hint.getBoundingClientRect());
      return ['.first', '.second'].map((name) => {
        const list = area.querySelector(name).getBoundingClientRect();
        // The hint of a list is the one over it.
        const own = shown.filter((band) => Math.abs(band.left - list.left) <= 1).map((band) => Math.round(band.bottom - list.bottom));
        return own.sort((a, b) => Math.abs(a) - Math.abs(b))[0] ?? null;
      });
    }, change);
    expect(await after('')).toEqual([0, 0]);
    // Below the first list: the content after it grows (a list that opens under a field).
    expect(await after(`area.querySelector('.between').style.blockSize = '200px';`)).toEqual([0, 0]);
    expect(await after(`area.querySelector('.between').style.blockSize = '24px';`)).toEqual([0, 0]);
    // Above both.
    expect(await after(`area.querySelector('.above').style.blockSize = '90px';`)).toEqual([0, 0]);
    // An element appears between them, and goes.
    expect(await after(`const p = document.createElement('p'); p.className = 'new'; p.style.cssText = 'margin:0;block-size:50px'; area.querySelector('.between').after(p);`)).toEqual([0, 0]);
    expect(await after(`area.querySelector('.new').remove();`)).toEqual([0, 0]);
    // Inside the box: the second list moves, and no ancestor of it changes size.
    expect(await after(`area.querySelector('.lead').style.blockSize = '50px';`)).toEqual([0, 0]);
    // A section that is hidden, and shown again.
    expect(await after(`area.querySelector('.above').hidden = true;`)).toEqual([0, 0]);
    expect(await after(`area.querySelector('.above').hidden = false;`)).toEqual([0, 0]);
    // The list itself resized (a splitter): its hint is on its new edge in that frame too.
    expect(await after(`area.querySelector('.first').style.blockSize = '140px';`)).toEqual([0, 0]);
  });

  test('panels-scroll-10: rows drawn inside a known region do not run the scan; a new region is found', async ({ page }) => {
    await openGallery(page);
    const result = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      const frames = async (count = 3) => { for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve())); };
      const root = document.createElement('div');
      root.style.cssText = 'position:relative;block-size:300px;overflow:auto';
      const list = document.createElement('div');
      list.style.cssText = 'block-size:100px;overflow:auto';
      const row = (text) => { const element = document.createElement('p'); element.textContent = text; element.style.margin = '0'; return element; };
      for (let index = 0; index < 40; index += 1) list.append(row(`Row ${index}`));
      root.append(list);
      stage.append(root);
      const inner = lib.attachInnerScrollHints(root);
      await frames();
      const first = inner.scans;
      // A table draws its rows again while it scrolls.
      for (let pass = 0; pass < 5; pass += 1) {
        list.replaceChildren(...Array.from({ length: 40 }, (_, index) => row(`Row ${pass}-${index}`)));
        list.scrollTop += 40;
        await frames(2);
      }
      const afterRows = inner.scans;
      const hintsBefore = root.querySelectorAll('.helios-scroll-hint').length;
      // A second region appears.
      const second = document.createElement('div');
      second.className = 'second';
      second.style.cssText = 'block-size:60px;overflow:auto';
      for (let index = 0; index < 20; index += 1) second.append(row(`Item ${index}`));
      root.append(second);
      await frames();
      const afterRegion = inner.scans;
      const marked = [list, second].map((element) => element.hasAttribute('data-helios-scroll-hints'));
      const count = () => root.querySelectorAll('.helios-scroll-hint').length;
      const withRegion = count();
      // It is removed again: its hints go.
      second.remove();
      await frames();
      const hintsLeft = count();
      inner.release();
      return { first, afterRows, afterRegion, marked, hintsBefore, withRegion, hintsLeft, layerLeft: root.querySelectorAll('.helios-scroll-hints-layer').length, listMarked: list.hasAttribute('data-helios-scroll-hints') };
    });
    expect(result.first).toBe(1);
    expect(result.afterRows, 'rows inside the list are not looked at').toBe(1);
    expect(result.afterRegion).toBe(2);
    expect(result.marked).toEqual([true, true]);
    expect(result.withRegion).toBeGreaterThan(result.hintsBefore);
    expect(result.hintsLeft, 'the hints of the removed region are gone').toBe(result.hintsBefore);
    expect(result.layerLeft).toBe(0);
    expect(result.listMarked).toBe(false);
  });

  test('a region that has hints of its own is not given a second set by the scan', async ({ page }) => {
    await openGallery(page);
    const count = await page.evaluate(async () => {
      const { lib, stage } = window.__ui;
      const frames = async () => { for (let index = 0; index < 3; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve())); };
      const root = document.createElement('div');
      root.style.cssText = 'position:relative;block-size:300px;overflow:auto';
      const card = document.createElement('div');
      card.style.cssText = 'position:relative';
      const list = document.createElement('div');
      list.style.cssText = 'block-size:80px;overflow:auto';
      for (let index = 0; index < 30; index += 1) { const row = document.createElement('p'); row.textContent = `Row ${index}`; list.append(row); }
      card.append(list);
      root.append(card);
      stage.append(root);
      lib.attachScrollHints(list, { host: card });
      lib.attachInnerScrollHints(root);
      await frames();
      return root.querySelectorAll('.helios-scroll-hint').length;
    });
    expect(count).toBe(1);
  });
});
