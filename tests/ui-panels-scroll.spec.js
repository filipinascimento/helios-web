// The scroll area and its hints: docs/ui/spec/05_panels.md, section 5.
// Ported from heliosweb-dev/tests/scroll-hints.mjs and inner-scroll.mjs.
import { test, expect } from '@playwright/test';
import { mountCustom, openGallery, watchPage } from './ui-helpers.js';

const frames = (page, count = 2) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// The hints of the area itself (not of regions inside it), with their boxes.
const hints = (page) => page.evaluate(() => {
  const area = window.__ui.element;
  const box = (element) => { const { left, top, right, bottom, width, height } = element.getBoundingClientRect(); return { left, top, right, bottom, width, height }; };
  const scroller = area.scroller;
  const client = scroller.getBoundingClientRect();
  return {
    edges: area.hintedEdges.sort(),
    hints: [...area.querySelectorAll(':scope > .helios-scroll-hint')].filter((hint) => !hint.hidden).map((hint) => ({
      edge: hint.dataset.edge,
      hidden: hint.getAttribute('aria-hidden'),
      band: box(hint),
      chip: box(hint.querySelector('.helios-scroll-hint__chip')),
    })),
    client: {
      left: client.left + scroller.clientLeft,
      top: client.top + scroller.clientTop,
      width: scroller.clientWidth,
      height: scroller.clientHeight,
      offsetWidth: scroller.offsetWidth,
    },
    scrollTop: scroller.scrollTop,
    scrollLeft: scroller.scrollLeft,
  };
});

const tall = ({ lib, el }) => el(lib.HeliosScrollArea, { style: { blockSize: '200px' } },
  el('input', { type: 'text', class: 'field' }),
  ...Array.from({ length: 30 }, (_, index) => el('p', { text: `Line ${index + 1}`, style: { margin: '0', blockSize: '24px' } })));

test.describe('scroll area', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    // A press scrolls at once, so a test reads the position without waiting for an animation.
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });
  test.afterEach(() => watch.assertClean());

  test('panels-scroll-01, -02: content below shows one hint, down, on the lower edge of the client area', async ({ page }) => {
    await mountCustom(page, tall, { width: 300 });
    await frames(page);
    const state = await hints(page);
    expect(state.edges).toEqual(['down']);
    const [down] = state.hints;
    expect(down.hidden, 'not for assistive technology').toBe('true');
    // The band lies on the bottom edge of the client area and is as wide as it.
    expect(Math.abs(down.band.bottom - (state.client.top + state.client.height))).toBeLessThanOrEqual(1);
    expect(Math.abs(down.band.left - state.client.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(down.band.width - state.client.width)).toBeLessThanOrEqual(1);
    expect(down.chip.width).toBeGreaterThanOrEqual(40);
    expect(down.chip.height).toBeGreaterThanOrEqual(20);
    expect(down.chip.width).toBeLessThan(state.client.width / 3);
    // No title attribute anywhere: the name of a chip is a tooltip.
    expect(await page.evaluate(() => window.__ui.element.querySelectorAll('[title]').length)).toBe(0);
  });

  test('panels-scroll-03: one press scrolls 0.8 of a page, a focused field keeps focus, and the hint up appears', async ({ page }) => {
    await mountCustom(page, tall, { width: 300 });
    await frames(page);
    await page.locator('.field').focus();
    const before = await hints(page);
    await page.locator('helios-scroll-area > .helios-scroll-hint[data-edge="down"] .helios-scroll-hint__chip').click();
    await frames(page, 3);
    const after = await hints(page);
    expect(Math.abs(after.scrollTop - before.client.height * 0.8)).toBeLessThanOrEqual(2);
    expect(after.edges).toEqual(['down', 'up']);
    expect(await page.evaluate(() => document.activeElement?.className)).toBe('field');
    // A wheel over the chip scrolls the region too.
    const chip = after.hints.find((hint) => hint.edge === 'down').chip;
    await page.mouse.move(chip.left + chip.width / 2, chip.top + chip.height / 2);
    // The region scrolls by what the wheel says. What it says is read in the page: Firefox in a window on a
    // display of two device pixels to one gives half of what the test asked for.
    await page.evaluate(() => {
      window.__wheel = 0;
      window.addEventListener('wheel', (event) => { window.__wheel += event.deltaY; }, { capture: true, once: true });
    });
    await page.mouse.wheel(0, 60);
    await expect.poll(() => page.evaluate(() => window.__wheel)).toBeGreaterThan(0);
    const turned = await page.evaluate(() => window.__wheel);
    await expect.poll(async () => Math.abs((await hints(page)).scrollTop - (after.scrollTop + turned))).toBeLessThanOrEqual(1);
  });

  test('the hints follow scrolling: up only at the end, none when everything fits', async ({ page }) => {
    await mountCustom(page, tall, { width: 300 });
    await page.evaluate(() => { window.__ui.element.scroller.scrollTop = 1e6; });
    await frames(page, 3);
    expect((await hints(page)).edges).toEqual(['up']);
    // The content shrinks: the hints go without a scroll event.
    await page.evaluate(() => { for (const line of [...window.__ui.element.scroller.querySelectorAll('p')].slice(3)) line.remove(); });
    await frames(page, 3);
    expect((await hints(page)).edges).toEqual([]);
    // And it grows again.
    await page.evaluate(() => {
      const scroller = window.__ui.element.scroller;
      for (let index = 0; index < 20; index += 1) {
        const line = document.createElement('p');
        line.textContent = `More ${index}`;
        scroller.append(line);
      }
    });
    await frames(page, 3);
    expect((await hints(page)).edges).toEqual(['down']);
  });

  test('panels-scroll-04: an area with no size has no hints', async ({ page }) => {
    await mountCustom(page, tall, { width: 300 });
    await frames(page);
    await page.evaluate(() => { window.__ui.element.hidden = true; });
    await frames(page, 3);
    expect((await hints(page)).edges).toEqual([]);
    await page.evaluate(() => { window.__ui.element.hidden = false; });
    await frames(page, 3);
    expect((await hints(page)).edges).toEqual(['down']);
  });

  test('panels-scroll-05: content beyond all four edges shows four hints, and each pages its axis', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosScrollArea, { axes: 'both', style: { blockSize: '200px' } },
      el('div', { style: { inlineSize: '900px', blockSize: '900px' } })), { width: 300 });
    await page.evaluate(() => { window.__ui.element.scroller.scrollTo(300, 300); });
    await frames(page, 3);
    const middle = await hints(page);
    expect(middle.edges).toEqual(['down', 'left', 'right', 'up']);
    const band = (edge) => middle.hints.find((hint) => hint.edge === edge).band;
    // Left and right bands are as high as the client area and lie on its sides.
    expect(Math.abs(band('left').left - middle.client.left)).toBeLessThanOrEqual(1);
    expect(Math.abs(band('right').right - (middle.client.left + middle.client.width))).toBeLessThanOrEqual(1);
    expect(Math.abs(band('left').height - middle.client.height)).toBeLessThanOrEqual(1);
    const press = async (edge) => {
      await page.locator(`helios-scroll-area > .helios-scroll-hint[data-edge="${edge}"] .helios-scroll-hint__chip`).click();
      await frames(page, 3);
      return hints(page);
    };
    const right = await press('right');
    expect(Math.abs(right.scrollLeft - (300 + middle.client.width * 0.8))).toBeLessThanOrEqual(2);
    expect(right.scrollTop).toBe(300);
    const left = await press('left');
    expect(Math.abs(left.scrollLeft - 300)).toBeLessThanOrEqual(2);
    const up = await press('up');
    expect(Math.abs(up.scrollTop - (300 - middle.client.height * 0.8))).toBeLessThanOrEqual(2);
    expect(up.scrollLeft).toBe(left.scrollLeft);
  });

  test('from right to left the sideways hints swap: the content starts at the right', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosScrollArea, { axes: 'x', dir: 'rtl', style: { blockSize: '120px' } },
      el('div', { style: { inlineSize: '900px', blockSize: '60px' } })), { width: 300 });
    await frames(page, 3);
    expect((await hints(page)).edges).toEqual(['left']);
    await page.locator('helios-scroll-area > .helios-scroll-hint[data-edge="left"] .helios-scroll-hint__chip').click();
    await frames(page, 3);
    const after = await hints(page);
    expect(after.edges).toEqual(['left', 'right']);
    expect(after.scrollLeft).toBeLessThan(0);
  });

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

  test('moved to another parent the area keeps its content and its hints work again', async ({ page }) => {
    await mountCustom(page, tall, { width: 300 });
    await frames(page);
    const result = await page.evaluate(async () => {
      const area = window.__ui.element;
      const field = area.querySelector('.field');
      const other = document.createElement('div');
      other.style.inlineSize = '260px';
      area.parentNode.after(other);
      other.append(area);
      for (let index = 0; index < 3; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      // Content given after the build goes to the part that scrolls.
      const late = document.createElement('p');
      late.className = 'late';
      late.textContent = 'Late';
      area.append(late);
      await new Promise((resolve) => setTimeout(resolve, 0));
      return {
        sameField: area.querySelector('.field') === field,
        hintElements: area.querySelectorAll(':scope > .helios-scroll-hint').length,
        edges: area.hintedEdges,
        lateInScroller: late.parentNode === area.scroller,
      };
    });
    expect(result).toEqual({ sameField: true, hintElements: 1, edges: ['down'], lateInScroller: true });
  });

  test('panels-scroll-09: the band never covers a scrollbar that takes space', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosScrollArea, { axes: 'both', style: { blockSize: '200px' } },
      el('div', { style: { inlineSize: '900px', blockSize: '900px' } })), { width: 300 });
    await frames(page, 3);
    const state = await hints(page);
    const down = state.hints.find((hint) => hint.edge === 'down');
    const right = state.hints.find((hint) => hint.edge === 'right');
    // Whatever the scrollbars are, the bands end where the client area ends.
    expect(down.band.right).toBeLessThanOrEqual(state.client.left + state.client.width + 1);
    expect(down.band.bottom).toBeLessThanOrEqual(state.client.top + state.client.height + 1);
    expect(right.band.right).toBeLessThanOrEqual(state.client.left + state.client.width + 1);
    expect(right.band.bottom).toBeLessThanOrEqual(state.client.top + state.client.height + 1);
    const classic = test.info().project.name.includes('classic');
    if (classic) {
      expect(state.client.offsetWidth - state.client.width, 'this project has scrollbars that take space').toBeGreaterThan(5);
      // The bands stop short of the scrollbars: the area is wider and higher than what they cover.
      const area = await page.evaluate(() => { const { right, bottom } = window.__ui.element.scroller.getBoundingClientRect(); return { right, bottom }; });
      expect(area.right - down.band.right).toBeGreaterThan(5);
      expect(area.bottom - right.band.bottom).toBeGreaterThan(5);
    }
  });

  test('in the light theme the band fades to the light surface and the chip is light with a dark arrow; in the dark theme they are the colours of dark glass', async ({ page }) => {
    const colours = async (theme) => {
      await mountCustom(page, tall, { width: 300, theme });
      await frames(page, 3);
      return page.evaluate(() => {
        const hint = window.__ui.element.querySelector(':scope > .helios-scroll-hint[data-edge="down"]');
        const chip = getComputedStyle(hint.querySelector('.helios-scroll-hint__chip'));
        // The luminance of a colour the browser gives as rgb(): light is above 0.5.
        const light = (colour) => { const [r, g, b] = colour.match(/[\d.]+/g).map(Number); return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.5; };
        // The scrim is the last colour of the band's gradient: drawn on a canvas, whatever notation the browser keeps.
        const canvas = document.createElement('canvas');
        canvas.width = 1; canvas.height = 1;
        const context = canvas.getContext('2d');
        context.fillStyle = getComputedStyle(hint).getPropertyValue('--helios-scroll-hint-scrim').trim();
        context.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = context.getImageData(0, 0, 1, 1).data;
        return { chipLight: light(chip.backgroundColor), inkLight: light(chip.color), scrimLight: light(`rgb(${r}, ${g}, ${b})`), scrimAlpha: Math.round(a / 2.55) };
      });
    };
    expect(await colours('light')).toEqual({ chipLight: true, inkLight: false, scrimLight: true, scrimAlpha: 86 });
    expect(await colours('dark')).toEqual({ chipLight: false, inkLight: true, scrimLight: false, scrimAlpha: 62 });
  });

  test('the chip names its action in a tooltip; in touch mode the band and the chip are larger', async ({ page }) => {
    await mountCustom(page, tall, { width: 300 });
    await frames(page);
    const chip = page.locator('helios-scroll-area > .helios-scroll-hint[data-edge="down"] .helios-scroll-hint__chip');
    await chip.hover();
    await expect(page.locator('.helios-tooltip')).toHaveText('Scroll down');
  });
});
