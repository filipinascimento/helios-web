// Open checks of docs/ui/spec/09_data_and_charts.md, section 10: what every chart gives besides its drawing.
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

const frames = (page, count = 2) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

const numbers = (text) => (String(text).match(/-?\d+(?:[.,]\d+)?/g) ?? []).map((value) => Number(value.replace(',', '.')));

test.describe('ui-checks 09: charts', () => {
  test('data-chart-09: every chart has a text equivalent of its numbers beside it, and its two series differ by dash as well as colour', async ({ page }) => {
    const watch = watchPage(page);
    // The three result charts of the mockup's functions, and a trace, side by side.
    await mountCustom(page, ({ lib, el }) => {
      const box = el('div', { class: 'chart-test-box' });
      const part = (name, elements) => {
        const holder = el('section', { class: `chart-test-${name}` });
        holder.append(...elements);
        return holder;
      };
      box.append(
        part('distribution', lib.renderDistribution(lib.distribution(Array.from({ length: 100 }, (_, index) => index % 37)))),
        part('dimension', lib.renderDimension(lib.summarizeDimension({
          globalDimension: [0, 1.2, 1.9, 2.4, 2.1], averageNodeDimension: [0, 0.9, 1.6, 2.1, 2.2], selectedCount: 40, maxLevel: 4,
        }))),
        part('communities', lib.renderCommunities({ groups: 3, modularity: 0.42, top: [{ id: 2, size: 20 }, { id: 0, size: 10 }, { id: 1, size: 5 }] })),
      );
      const trace = el(lib.HeliosTrace, { read: () => 0.375, sampleMs: 0 });
      box.append(part('trace', [trace]));
      window.__trace = trace;
      return box;
    }, { width: 300 });
    await page.evaluate(() => { window.__trace.sample(); window.__trace.sample(); });
    await frames(page, 3);
    const result = await page.evaluate(() => {
      const visible = (element) => element.checkVisibility() && !element.closest('[aria-hidden="true"]');
      const part = (name) => document.querySelector(`.chart-test-${name}`);
      // The text a part gives outside its drawings: what a reader that does not see the chart has.
      const besides = (holder) => {
        const texts = [];
        const walker = document.createTreeWalker(holder, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (!node.parentElement.closest('svg') && visible(node.parentElement)) texts.push(node.textContent);
        }
        return texts.join(' ');
      };
      const drawn = (holder) => [...holder.querySelectorAll('svg text')].filter(visible).map((text) => text.textContent);
      const charts = {};
      for (const name of ['distribution', 'dimension', 'communities', 'trace']) {
        const holder = part(name);
        charts[name] = { drawn: drawn(holder), besides: besides(holder), svgs: holder.querySelectorAll('svg').length };
      }
      const lines = [...part('dimension').querySelectorAll('path.helios-profile-chart__line')].map((path) => {
        const style = getComputedStyle(path);
        return { stroke: style.stroke, dash: style.strokeDasharray };
      });
      const reading = part('trace').querySelector('output');
      return { charts, lines, reading: reading ? { text: reading.textContent, visible: visible(reading) } : null };
    });
    // Each chart's numbers are written as text beside it, outside the drawing: the count, the mean and the maximum
    // of the distribution; the greatest dimension and the node count; the size of each community and the
    // modularity (a list, with no drawing at all); the reading of the trace.
    const told = (name) => numbers(result.charts[name].besides);
    expect(told('distribution')).toEqual(expect.arrayContaining([100, 16.57, 36]));
    expect(told('dimension')).toEqual(expect.arrayContaining([2.4, 40]));
    expect(told('communities')).toEqual(expect.arrayContaining([20, 10, 5, 0.42]));
    expect(result.charts.communities.svgs).toBe(0);
    // The greatest value drawn on each axis of a chart is among them.
    expect(told('distribution')).toContain(Math.max(...result.charts.distribution.drawn.flatMap(numbers)));
    expect(told('dimension')).toContain(2.4);
    expect(result.charts.dimension.drawn).toContain('2.4');
    expect(result.reading).toEqual({ text: '0.375', visible: true });
    // The two series: another colour, and a dash that the first has not.
    expect(result.lines).toHaveLength(2);
    expect(result.lines[0].stroke).not.toBe(result.lines[1].stroke);
    expect(result.lines[0].dash).not.toBe(result.lines[1].dash);
    expect(numbers(result.lines[1].dash).length).toBeGreaterThan(0);
    watch.assertClean();
  });
});
