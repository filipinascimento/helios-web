// The small charts of the analysis results: docs/ui/spec/09_data_and_charts.md, section 10
// (checks data-chart-03, -04, -05 for the chart elements, -06 for the names, -09 and -10).
import { test, expect } from '@playwright/test';
import { mountCustom, watchPage } from './ui-helpers.js';

// Mounts the elements a render function returns, in a frame of the given width.
const mountRendered = (page, render, options = {}) => mountCustom(page, `({ lib, el }) => {
  const box = el('div', { class: 'chart-test-box' });
  box.append(...(${render})(lib));
  return box;
}`, { width: 280, ...options });

test.describe('charts', () => {
  test('data-chart-03: a distribution draws a figure with bars and the stats Nodes, Mean and Maximum', async ({ page }) => {
    const watch = watchPage(page);
    await mountRendered(page, `(lib) => lib.renderDistribution(lib.distribution(Array.from({ length: 100 }, (_, index) => index % 37)))`);
    const result = await page.evaluate(() => {
      const box = window.__ui.element;
      const figure = box.querySelector('figure');
      const svg = figure.querySelector('svg');
      const rect = svg.getBoundingClientRect();
      const bars = [...svg.querySelectorAll('.helios-histogram__bar')];
      return {
        children: [...box.children].map((child) => child.localName),
        caption: figure.querySelector('figcaption').textContent,
        role: svg.getAttribute('role'),
        label: svg.getAttribute('aria-label'),
        viewBox: svg.getAttribute('viewBox'),
        width: rect.width,
        height: rect.height,
        frame: box.getBoundingClientRect().width,
        bars: bars.length,
        heights: bars.map((bar) => Number(bar.getAttribute('height'))),
        tip: bars[0].getAttribute('data-helios-tooltip'),
        texts: [...svg.querySelectorAll('text')].filter((text) => getComputedStyle(text).display !== 'none').map((text) => text.textContent),
        stats: [...box.querySelectorAll('.helios-stat-list__item')].map((item) => [item.querySelector('dt').textContent, item.querySelector('dd').textContent]),
        dl: box.querySelector('helios-stat-list dl') !== null,
      };
    });
    expect(result.children).toEqual(['helios-histogram', 'helios-stat-list']);
    expect(result.caption).toBe('Node distribution');
    expect(result.role).toBe('img');
    expect(result.label).toBe('Node distribution');
    expect(result.viewBox).toBe('0 0 280 106');
    expect(Math.abs(result.width - result.frame)).toBeLessThan(1);
    expect(result.height).toBeLessThanOrEqual(138.5);
    expect(result.bars).toBe(10);
    expect(Math.max(...result.heights)).toBeCloseTo(70, 5);
    expect(result.tip).toMatch(/^0 to 3\.6 · \d+ nodes$/);
    expect(result.texts).toEqual(['0', '36']);
    expect(result.dl).toBe(true);
    expect(result.stats.map(([name]) => name)).toEqual(['Nodes', 'Mean', 'Maximum']);
    expect(result.stats[0][1]).toBe('100');
    expect(result.stats[2][1]).toBe('36');
    watch.assertClean();
  });

  test('a histogram patches its bars: a change of one bin keeps every bar element', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, `({ lib, el }) => el(lib.HeliosHistogram, { summary: { count: 10, min: 0, max: 4, mean: 2, bins: [1, 2, 3, 4] }, caption: 'Degree', unit: 'papers' })`, { width: 300 });
    const result = await page.evaluate(async () => {
      const histogram = window.__ui.element;
      const svg = histogram.querySelector('svg');
      const before = histogram.bars;
      before.forEach((bar, index) => { bar.dataset.mark = String(index); });
      histogram.summary = { count: 14, min: 0, max: 4, mean: 2, bins: [1, 2, 3, 8] };
      await histogram.updateComplete;
      const after = histogram.bars;
      const same = after.length === before.length && after.every((bar, index) => bar === before[index]);
      const heights = after.map((bar) => Number(bar.getAttribute('height')));
      histogram.summary = { count: 6, min: 0, max: 4, mean: 2, bins: [1, 5] };
      await histogram.updateComplete;
      return {
        same,
        heights,
        sameSvg: histogram.querySelector('svg') === svg,
        fewer: histogram.bars.map((bar) => bar.dataset.mark),
        caption: histogram.querySelector('figcaption').textContent,
        tip: histogram.bars[1].getAttribute('data-helios-tooltip'),
      };
    });
    expect(result.same).toBe(true);
    expect(result.sameSvg).toBe(true);
    expect(result.heights).toEqual([8.75, 17.5, 26.25, 70]);
    expect(result.fewer).toEqual(['0', '1']);
    expect(result.caption).toBe('Degree');
    expect(result.tip).toBe('2 to 4 · 5 papers');
    watch.assertClean();
  });

  test('a profile chart: the y range includes 0, a tiny end is 0, and the labels are measured again once it is laid out', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, `({ lib, el }) => el('div', { style: { display: 'none' } },
      el(lib.HeliosProfileChart, { series: [{ id: 'a', label: 'A', values: [-1e-9, 25000, 12000] }], xLabel: 'Step' }))`, { width: 300 });
    const result = await page.evaluate(async () => {
      const holder = window.__ui.element;
      const chart = holder.firstElementChild;
      const hiddenLeft = chart.plotLeft;
      holder.style.display = '';
      for (let index = 0; index < 4; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      const svg = chart.querySelector('svg');
      const labels = [...svg.querySelectorAll('text')].filter((text) => getComputedStyle(text).display !== 'none').map((text) => text.textContent);
      const shownLeft = chart.plotLeft;
      const before = chart.querySelector('path');
      chart.series = [{ id: 'a', label: 'A', values: [3, 4, 5] }];
      await chart.updateComplete;
      return {
        hiddenLeft,
        shownLeft,
        newLeft: chart.plotLeft,
        labels,
        xEnd: labels.at(-1),
        samePath: chart.querySelector('path') === before,
        newLabels: [...svg.querySelectorAll('text')].filter((text) => getComputedStyle(text).display !== 'none').map((text) => text.textContent),
        lines: svg.querySelectorAll('.helios-profile-chart__axis').length,
      };
    });
    expect(result.hiddenLeft).toBe(8);
    expect(result.shownLeft).toBeGreaterThan(20);
    expect(result.newLeft).toBeLessThan(result.shownLeft);
    expect(result.labels).toEqual(expect.arrayContaining(['0', '2.5e+4', 'Step']));
    expect(result.xEnd).toBe('2');
    expect(result.samePath).toBe(true);
    expect(result.newLabels).toEqual(expect.arrayContaining(['0', '5']));
    expect(result.lines).toBe(2);
    watch.assertClean();
  });
});
