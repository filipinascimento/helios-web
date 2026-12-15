// Columns: docs/ui/spec/05_panels.md, section 6. Ported from heliosweb-dev/tests/horizontal-panels.mjs.
// The checks that need a docked panel (a row dock, two panels in one row, a table) are in ui-panels-panel.spec.js.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// Three sections; the second is tall. `props` are the element's.
const build = ({ lib, el }) => {
  const section = (name, lines) => el('section', { class: `part part-${name}`, dataset: { part: name } },
    el('h3', { text: name, style: { margin: '0', blockSize: '20px' } }),
    ...Array.from({ length: lines }, (_, index) => el('p', { text: `${name} ${index + 1}`, style: { margin: '0', blockSize: '22px' } })));
  return el(lib.HeliosColumns, { columnMin: '285px', style: { blockSize: '160px' } },
    section('a', 3),
    el('section', { class: 'part part-b', dataset: { part: 'b' } },
      el('label', { id: 'name-label', text: 'Network name' }),
      el('input', { type: 'text', class: 'field', value: 'Les Miserables' }),
      ...Array.from({ length: 20 }, (_, index) => el('p', { text: `b ${index + 1}`, style: { margin: '0', blockSize: '22px' } }))),
    section('c', 2));
};

const resize = async (page, width) => {
  await page.evaluate((width) => { window.__ui.frame.style.inlineSize = `${width}px`; }, width);
  await frames(page, 4);
};

const read = (page) => page.evaluate(() => {
  const columns = window.__ui.element;
  const box = (element) => { const { left, top, right, bottom, width, height } = element.getBoundingClientRect(); return { left, top, right, bottom, width, height }; };
  const parts = [...columns.children];
  const lanes = columns.columnElements;
  return {
    columns: columns.columns,
    attribute: columns.getAttribute('data-columns'),
    host: box(columns),
    parts: parts.map((part) => ({ name: part.dataset.part, column: columns.columnOf(part), ...box(part) })),
    lanes: lanes.map((lane) => {
      const style = getComputedStyle(lane);
      return {
        ...box(lane),
        scrollTop: lane.scrollTop,
        overflow: lane.scrollHeight - lane.clientHeight,
        border: parseFloat(style.borderInlineStartWidth),
        paddingStart: parseFloat(style.paddingInlineStart),
        paddingEnd: parseFloat(style.paddingInlineEnd),
      };
    }),
    hints: [...columns.shadowRoot.querySelectorAll('.helios-scroll-hint')].filter((hint) => !hint.hidden).map((hint) => ({ edge: hint.dataset.edge, ...box(hint) })),
    shadowText: columns.shadowRoot.textContent.trim(),
    shadowTags: [...new Set([...columns.shadowRoot.querySelectorAll('*')].map((element) => element.localName))].sort(),
    pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
});

test.describe('columns', () => {
  let watch;
  test.beforeEach(async ({ page }) => {
    watch = watchPage(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
  });
  test.afterEach(() => watch.assertClean());

  test('panels-columns-01: three children in a wide row are three equal columns, side by side, separated by a line', async ({ page }) => {
    await mountCustom(page, build, { width: 900 });
    await frames(page);
    const state = await read(page);
    expect(state.columns).toBe(3);
    expect(state.attribute).toBe('3');
    expect(state.parts.map((part) => part.column)).toEqual([0, 1, 2]);
    const widths = state.lanes.map((lane) => lane.width);
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1);
    expect(Math.abs(widths[0] - 300)).toBeLessThan(1);
    // Side by side, at the same height, filling the element.
    state.parts.forEach((part, index) => {
      expect(Math.abs(part.top - state.parts[0].top)).toBeLessThanOrEqual(1);
      if (index) expect(part.left).toBeGreaterThanOrEqual(state.parts[index - 1].right - 1);
    });
    expect(Math.abs(state.lanes[2].right - state.host.right)).toBeLessThanOrEqual(1);
    expect(state.lanes.map((lane) => lane.height)).toEqual([160, 160, 160]);
    // One pixel between columns; 7 pixels of padding, 2 at the outer edges.
    expect(state.lanes.map((lane) => lane.border)).toEqual([0, 1, 1]);
    expect(state.lanes.map((lane) => lane.paddingStart)).toEqual([2, 7, 7]);
    expect(state.lanes.map((lane) => lane.paddingEnd)).toEqual([7, 7, 2]);
    // The shadow root holds layout only.
    expect(state.shadowText).toBe('');
    expect(state.shadowTags.filter((tag) => !['div', 'i', 'slot', 'span', 'svg', 'path'].includes(tag))).toEqual([]);
  });

  test('each column scrolls on its own and has its own hints', async ({ page }) => {
    await mountCustom(page, build, { width: 900 });
    await frames(page, 4);
    let state = await read(page);
    expect(state.lanes.map((lane) => lane.overflow > 0)).toEqual([false, true, false]);
    // One hint, down, on the lower edge of the second column.
    expect(state.hints.map((hint) => hint.edge)).toEqual(['down']);
    const [hint] = state.hints;
    expect(hint.left).toBeGreaterThanOrEqual(state.lanes[1].left - 1);
    expect(hint.right).toBeLessThanOrEqual(state.lanes[1].right + 1);
    expect(Math.abs(hint.bottom - state.lanes[1].bottom)).toBeLessThanOrEqual(1);
    // A wheel over the second column scrolls it, and leaves the others where they are.
    const still = [state.parts[0], state.parts[2]];
    await page.mouse.move(state.lanes[1].left + 12, state.lanes[1].top + 80);
    // The browser scrolls the column itself, and how far is its matter: 140 without a window, and 70 in Firefox in a
    // window on a display of two device pixels to one (the event of Chromium says 280 there and it scrolls 140).
    await page.mouse.wheel(0, 140);
    await expect.poll(async () => (await read(page)).lanes[1].scrollTop).toBeGreaterThan(50);
    await frames(page, 4);
    state = await read(page);
    expect(state.lanes[1].scrollTop).toBeGreaterThan(50);
    expect([state.parts[0], state.parts[2]]).toEqual(still);
    expect(state.hints.map((hint) => hint.edge).sort()).toEqual(['down', 'up']);
    // The chip pages the column.
    const before = state.lanes[1].scrollTop;
    await page.locator('helios-columns .helios-scroll-hint[data-edge="up"] .helios-scroll-hint__chip').click();
    await frames(page, 4);
    expect((await read(page)).lanes[1].scrollTop).toBeLessThan(before);
  });

  test('panels-columns-02: a column gained or lost reconnects no child; a focused field keeps focus and its caret', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => {
      class Probe extends lib.HeliosElement {
        static tag = 'lab-probe';
        connected() { window.lifecycle.push(`connected ${this.id}`); }
        disconnected() { window.lifecycle.push(`disconnected ${this.id}`); }
      }
      window.lifecycle = [];
      if (!customElements.get('lab-probe')) lib.defineElement(Probe);
      return el(lib.HeliosColumns, { columnMin: '285px', style: { blockSize: '160px' } },
        el('section', { dataset: { part: 'a' } }, el(Probe, { id: 'p1' })),
        el('section', { dataset: { part: 'b' } }, el('input', { type: 'text', class: 'field', value: 'Les Miserables' }), el(Probe, { id: 'p2' })),
        el('section', { dataset: { part: 'c' } }, el(Probe, { id: 'p3' })));
    }, { width: 900 });
    await frames(page);
    await page.evaluate(() => {
      window.lifecycle.length = 0;
      const field = document.querySelector('.field');
      field.focus();
      field.setSelectionRange(4, 9);
    });
    const counts = [];
    for (const width of [620, 400, 900, 300, 640, 900]) {
      await resize(page, width);
      counts.push((await read(page)).columns);
    }
    expect(counts).toEqual([2, 0, 3, 0, 2, 3]);
    const result = await page.evaluate(() => {
      const field = document.querySelector('.field');
      return { lifecycle: window.lifecycle, focused: document.activeElement === field, start: field.selectionStart, end: field.selectionEnd, parent: field.parentNode.dataset.part };
    });
    expect(result.lifecycle, 'no child was disconnected or connected').toEqual([]);
    expect(result.focused).toBe(true);
    expect([result.start, result.end]).toEqual([4, 9]);
    expect(result.parent).toBe('b');
  });

  test('panels-columns-03: three sections wrap into two columns when the row contracts, and stack below that', async ({ page }) => {
    await mountCustom(page, build, { width: 900 });
    await frames(page);
    const events = () => page.evaluate(() => window.changes);
    await page.evaluate(() => {
      window.changes = [];
      window.__ui.element.addEventListener('helios-columns-change', (event) => window.changes.push(event.detail));
    });
    await resize(page, 620);
    let state = await read(page);
    expect(state.columns).toBe(2);
    expect(state.parts.map((part) => part.column)).toEqual([0, 1, 0]);
    // The third section is below the first, in the first column.
    expect(Math.abs(state.parts[2].left - state.parts[0].left)).toBeLessThanOrEqual(1);
    expect(state.parts[2].top).toBeGreaterThanOrEqual(state.parts[0].bottom - 1);
    expect(state.parts[1].left).toBeGreaterThanOrEqual(state.parts[0].right - 1);
    await resize(page, 500);
    state = await read(page);
    expect(state.columns).toBe(0);
    expect(state.attribute).toBe(null);
    expect(state.parts.map((part) => part.column)).toEqual([-1, -1, -1]);
    // Stacked: one below the other, as wide as the element.
    expect(state.parts[1].top).toBeGreaterThanOrEqual(state.parts[0].bottom - 1);
    expect(state.parts[2].top).toBeGreaterThanOrEqual(state.parts[1].bottom - 1);
    expect(Math.abs(state.parts[0].width - state.host.width)).toBeLessThanOrEqual(1);
    expect(state.hints).toEqual([]);
    expect(await events()).toEqual([{ columns: 2, previous: 3 }, { columns: 0, previous: 2 }]);
  });

  test('panels-columns-04: two elements in one row cross the threshold of their size containers independently', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => {
      const body = (name) => el('div', { class: `body body-${name}`, style: { containerType: 'inline-size', containerName: 'helios-columns', display: 'flex', flexDirection: 'column', flex: 'none', blockSize: '120px' } },
        el(lib.HeliosColumns, { class: `columns-${name}` },
          ...['a', 'b', 'c'].map((part) => el('section', { text: `${name} ${part}` }))));
      return el('div', { style: { display: 'flex', gap: '8px' } }, body('left'), body('right'));
    }, { width: 1100 });
    const set = async (left, right) => {
      await page.evaluate(({ left, right }) => {
        document.querySelector('.body-left').style.inlineSize = `${left}px`;
        document.querySelector('.body-right').style.inlineSize = `${right}px`;
      }, { left, right });
      await frames(page, 4);
      return page.evaluate(() => [document.querySelector('.columns-left').columns, document.querySelector('.columns-right').columns]);
    };
    expect(await set(600, 400)).toEqual([2, 0]);
    expect(await set(480, 590)).toEqual([0, 2]);
    expect(await set(579, 579)).toEqual([0, 0]);
    expect(await set(580, 900)).toEqual([2, 3]);
    // Outside such a container the element is stacked at any width.
    const free = await page.evaluate(async () => {
      const { lib, scope } = window.__ui;
      const element = new lib.HeliosColumns();
      for (const text of ['one', 'two', 'three']) { const part = document.createElement('section'); part.textContent = text; element.append(part); }
      const wide = document.createElement('div');
      wide.style.inlineSize = '1000px';
      wide.append(element);
      scope.append(wide);
      await element.updateComplete;
      for (let index = 0; index < 4; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      return element.columns;
    });
    expect(free).toBe(0);
  });

  test('panels-columns-06: in a narrow place the same body is stacked and the page does not scroll sideways', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await mountCustom(page, build);
    await frames(page, 4);
    const state = await read(page);
    expect(state.columns).toBe(0);
    expect(state.pageOverflow).toBeLessThanOrEqual(0);
    expect(state.parts[1].top).toBeGreaterThanOrEqual(state.parts[0].bottom - 1);
  });

  test('panels-columns-08: a control in one column is named by a label in another', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosColumns, { columnMin: '285px', style: { blockSize: '120px' } },
      el('section', {}, el('span', { id: 'far-label', text: 'Network name' })),
      el('section', {}, el('input', { type: 'text', class: 'field', 'aria-labelledby': 'far-label' })),
      el('section', {}, el('button', { type: 'button', class: 'finder', text: 'Find' }))), { width: 900 });
    await frames(page);
    expect((await read(page)).columns).toBe(3);
    await expect(page.getByRole('textbox', { name: 'Network name' })).toHaveCount(1);
    // Document queries see the children where they are.
    const result = await page.evaluate(() => ({
      byId: document.getElementById('far-label')?.textContent,
      byQuery: document.querySelectorAll('helios-columns > section').length,
      closest: document.querySelector('.finder').closest('helios-columns') === window.__ui.element,
    }));
    expect(result).toEqual({ byId: 'Network name', byQuery: 3, closest: true });
  });

  test('focus order follows what is seen: down a column, then the next column', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosColumns, { columnMin: '285px', style: { blockSize: '160px' } },
      ...[1, 2, 3, 4, 5].map((index) => el('section', {}, el('input', { type: 'text', class: `f${index}` })))), { width: 620 });
    await frames(page);
    expect((await read(page)).columns).toBe(2);
    await page.locator('.f1').focus();
    const order = [];
    for (let index = 0; index < 5; index += 1) {
      order.push(await page.evaluate(() => {
        const field = document.activeElement;
        const box = field.getBoundingClientRect();
        return { name: field.className, left: Math.round(box.left), top: Math.round(box.top) };
      }));
      await page.keyboard.press('Tab');
    }
    // Children 1, 3 and 5 are the first column; 2 and 4 the second.
    expect(order.map((field) => field.name)).toEqual(['f1', 'f3', 'f5', 'f2', 'f4']);
    // Each step goes down, or to the top of a column further along: never back up within a column.
    for (let index = 1; index < order.length; index += 1) {
      const [previous, current] = [order[index - 1], order[index]];
      if (current.left === previous.left) expect(current.top).toBeGreaterThan(previous.top);
      else expect(current.left).toBeGreaterThan(previous.left);
    }
    // Stacked, the order is the document's.
    await resize(page, 400);
    await page.locator('.f1').focus();
    const stacked = ['f1'];
    for (let index = 0; index < 4; index += 1) {
      await page.keyboard.press('Tab');
      stacked.push(await page.evaluate(() => document.activeElement.className));
    }
    expect(stacked).toEqual(['f1', 'f2', 'f3', 'f4', 'f5']);
  });

  test('children added, removed and reordered are assigned at once; maxColumns limits the count', async ({ page }) => {
    await mountCustom(page, build, { width: 900 });
    await frames(page);
    const result = await page.evaluate(async () => {
      const columns = window.__ui.element;
      const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
      const names = () => [...columns.children].map((part) => `${part.dataset.part}${columns.columnOf(part)}`).join(' ');
      const out = {};
      const added = document.createElement('section');
      added.dataset.part = 'd';
      columns.append(added);
      await tick();
      out.added = names();
      columns.querySelector('[data-part="a"]').remove();
      await tick();
      out.removed = names();
      columns.prepend(added);
      await tick();
      out.moved = names();
      columns.maxColumns = 2;
      await columns.updateComplete;
      out.limited = `${columns.columns}: ${names()}`;
      columns.maxColumns = 0;
      columns.querySelector('[data-part="b"]').remove();
      columns.querySelector('[data-part="c"]').remove();
      await columns.updateComplete;
      await tick();
      out.single = `${columns.columns}: ${names()}`;
      // Text between the children is not a column, and is not lost when stacked.
      columns.append(document.createTextNode('loose text'));
      await tick();
      out.text = columns.shadowRoot.querySelector('slot').assignedNodes().some((node) => node.nodeType === 3 && node.data === 'loose text');
      return out;
    });
    expect(result.added).toBe('a0 b1 c2 d0');
    expect(result.removed).toBe('b0 c1 d2');
    expect(result.moved).toBe('d0 b1 c2');
    expect(result.limited).toBe('2: d0 b1 c0');
    expect(result.single, 'one child: stacked').toBe('0: d-1');
    expect(result.text).toBe(true);
  });

  test('the fit runs at most once per frame while the width changes, and not while nothing changes', async ({ page }) => {
    await mountCustom(page, build, { width: 900 });
    await frames(page, 4);
    const result = await page.evaluate(async () => {
      const { element: columns, frame } = window.__ui;
      let fits = 0;
      const original = columns.fit;
      columns.fit = function fit(...args) { fits += 1; return original.apply(this, args); };
      let rendered = 0;
      const frameOnce = () => new Promise((resolve) => requestAnimationFrame(() => { rendered += 1; resolve(); }));
      for (let step = 0; step < 20; step += 1) {
        for (let part = 0; part < 4; part += 1) {
          frame.style.inlineSize = `${900 - step * 25 - part * 5}px`;
          frame.getBoundingClientRect();
        }
        await frameOnce();
      }
      await frameOnce();
      await frameOnce();
      const moving = fits;
      const frames = rendered;
      for (let step = 0; step < 10; step += 1) await frameOnce();
      return { moving, frames, still: fits - moving, columns: columns.columns };
    });
    expect(result.moving).toBeGreaterThan(5);
    expect(result.moving).toBeLessThanOrEqual(result.frames);
    expect(result.still).toBe(0);
    expect(result.columns).toBe(0);
  });

  test('a nested element has columns of its own; moved to another parent the element keeps working', async ({ page }) => {
    await mountCustom(page, ({ lib, el }) => el(lib.HeliosColumns, { columnMin: '285px', style: { blockSize: '200px' } },
      el('section', { dataset: { part: 'a' }, text: 'a' }),
      el('section', { dataset: { part: 'b' }, style: { display: 'flex', flexDirection: 'column', blockSize: '100%' } },
        el('h3', { text: 'Shading', style: { margin: '0' } }),
        el(lib.HeliosColumns, { class: 'inner', columnMin: '120px' },
          el('div', { text: 'one' }), el('div', { text: 'two' }), el('div', { text: 'three' })))), { width: 900 });
    await frames(page, 4);
    const result = await page.evaluate(async () => {
      const { element: outer, frame } = window.__ui;
      const inner = outer.querySelector('.inner');
      const wait = async () => { for (let index = 0; index < 4; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve())); };
      const out = { outer: outer.columns, inner: inner.columns };
      // The heading stays above the inner columns.
      const heading = outer.querySelector('h3').getBoundingClientRect();
      out.headingAbove = heading.bottom <= inner.getBoundingClientRect().top + 1;
      const other = document.createElement('div');
      other.style.cssText = 'inline-size:620px;flex:none';
      frame.after(other);
      other.append(outer);
      await wait();
      out.moved = outer.columns;
      outer.hidden = true;
      await wait();
      out.hiddenDisplay = getComputedStyle(outer).display;
      outer.hidden = false;
      await wait();
      out.shown = outer.columns;
      return out;
    });
    expect(result).toEqual({ outer: 2, inner: 3, headingAbove: true, moved: 2, hiddenDisplay: 'none', shown: 2 });
  });
});
