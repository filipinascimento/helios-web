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
});
