// The small charts of the analysis results: docs/ui/spec/09_data_and_charts.md, section 10
// (checks data-chart-03, -04, -05 for the chart elements, -06 for the names, -09 and -10).
import { test, expect } from '@playwright/test';
import { expectForcedBoundaries, mountCustom, openGallery, watchPage } from './ui-helpers.js';

const frames = (page, count = 2) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// Mounts the elements a render function returns, in a frame of the given width.
const mountRendered = (page, render, options = {}) => mountCustom(page, `({ lib, el }) => {
  const box = el('div', { class: 'chart-test-box' });
  box.append(...(${render})(lib));
  return box;
}`, { width: 280, ...options });

const numbers = (text) => (String(text).match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);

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

  test('data-chart-03: equal values draw one centred label, no finite value draws the text and no chart', async ({ page }) => {
    const watch = watchPage(page);
    await mountRendered(page, `(lib) => [
      ...lib.renderDistribution(lib.distribution([5, 5, 5])),
      ...lib.renderDistribution(lib.distribution([Number.NaN])),
    ]`);
    const result = await page.evaluate(() => {
      const [one, , empty] = window.__ui.element.children;
      const shown = (node) => node.getClientRects().length > 0;
      return {
        bars: one.querySelectorAll('.helios-histogram__bar').length,
        labels: [...one.querySelectorAll('text')].filter((text) => getComputedStyle(text).display !== 'none').map((text) => [text.textContent, text.getAttribute('text-anchor'), text.getAttribute('x')]),
        tip: one.querySelector('.helios-histogram__bar').getAttribute('data-helios-tooltip'),
        count: window.__ui.element.children.length,
        emptyText: empty.querySelector('p').textContent,
        emptyFigure: shown(empty.querySelector('figure')),
      };
    });
    expect(result.bars).toBe(1);
    expect(result.labels).toEqual([['5', 'middle', '140']]);
    expect(result.tip).toBe('5 · 3 nodes');
    // The empty distribution has no stat list.
    expect(result.count).toBe(3);
    expect(result.emptyText).toBe('No finite values');
    expect(result.emptyFigure).toBe(false);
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

  test('a compact histogram has no caption and no axis text and fills its container', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, `({ lib, el }) => el('div', { style: { blockSize: '30px', inlineSize: '200px' } },
      el(lib.HeliosHistogram, { summary: lib.distribution([1, 2, 2, 3, 3, 3, 4]), compact: true, 'aria-hidden': 'true' }))`);
    const result = await page.evaluate(() => {
      const histogram = window.__ui.element.firstElementChild;
      const svg = histogram.querySelector('svg');
      const rect = svg.getBoundingClientRect();
      return {
        caption: histogram.querySelector('figcaption').getClientRects().length,
        texts: [...svg.querySelectorAll('text')].filter((text) => getComputedStyle(text).display !== 'none').length,
        width: rect.width,
        height: rect.height,
        bars: histogram.bars.length,
        hidden: histogram.getAttribute('aria-hidden'),
      };
    });
    expect(result.caption).toBe(0);
    expect(result.texts).toBe(0);
    expect(result.width).toBeCloseTo(200, 0);
    expect(result.height).toBeCloseTo(30, 0);
    expect(result.bars).toBe(3);
    expect(result.hidden).toBe('true');
    watch.assertClean();
  });

  test('data-chart-04: the dimension draws two line paths, the second dashed and of another colour, and a key with two entries', async ({ page }) => {
    const watch = watchPage(page);
    await mountRendered(page, `(lib) => lib.renderDimension(lib.summarizeDimension({
      globalDimension: [0, 1.2, 1.9, 2.4, Number.NaN, 2.1],
      averageNodeDimension: [0, 0.9, 1.6, 2.1, 2.2, 2.3],
      selectedCount: 77,
      maxLevel: 5,
    }))`);
    await frames(page);
    const result = await page.evaluate(() => {
      const box = window.__ui.element;
      const chart = box.querySelector('helios-profile-chart');
      const svg = chart.querySelector('svg');
      const paths = [...svg.querySelectorAll('path.helios-profile-chart__line')];
      const style = (node) => getComputedStyle(node);
      const entries = [...chart.querySelectorAll('.helios-profile-chart__entry')];
      const yLabels = [...svg.querySelectorAll('text')].filter((text) => text.getAttribute('text-anchor') === 'end' && Number(text.getAttribute('y')) < 90);
      return {
        children: [...box.children].map((child) => child.localName),
        caption: chart.querySelector('figcaption').textContent,
        label: svg.getAttribute('aria-label'),
        role: svg.getAttribute('role'),
        viewBox: svg.getAttribute('viewBox'),
        paths: paths.map((path) => path.getAttribute('d')),
        strokes: paths.map((path) => style(path).stroke),
        widths: paths.map((path) => style(path).strokeWidth),
        dashes: paths.map((path) => style(path).strokeDasharray),
        effects: paths.map((path) => path.getAttribute('vector-effect')),
        entries: entries.map((entry) => entry.textContent),
        sampleDashes: entries.map((entry) => style(entry.querySelector('line')).strokeDasharray),
        sampleStrokes: entries.map((entry) => style(entry.querySelector('line')).stroke),
        texts: [...svg.querySelectorAll('text')].map((text) => text.textContent),
        left: chart.plotLeft,
        widest: Math.max(...yLabels.map((text) => text.getComputedTextLength())),
        stats: [...box.querySelectorAll('.helios-stat-list__item')].map((item) => item.textContent),
        height: svg.getBoundingClientRect().height,
      };
    });
    expect(result.children).toEqual(['helios-profile-chart', 'helios-stat-list']);
    expect(result.caption).toBe('Dimension by graph distance');
    expect(result.label).toBe('Dimension by graph distance');
    expect(result.role).toBe('img');
    expect(result.viewBox).toBe('0 0 280 106');
    expect(result.paths).toHaveLength(2);
    // The value that is not finite breaks the first line: two moves.
    expect(result.paths[0].match(/M/g)).toHaveLength(2);
    expect(result.paths[1].match(/M/g)).toHaveLength(1);
    expect(result.strokes[0]).not.toBe(result.strokes[1]);
    expect(result.widths).toEqual(['2px', '2px']);
    expect(numbers(result.dashes[0])).toEqual([]);
    expect(numbers(result.dashes[1])).toEqual([4, 3]);
    expect(result.effects).toEqual(['non-scaling-stroke', 'non-scaling-stroke']);
    expect(result.entries).toEqual(['Global', 'Mean per node']);
    expect(numbers(result.sampleDashes[1])).toEqual([4, 3]);
    expect(result.sampleStrokes).toEqual(result.strokes);
    expect(result.texts).toEqual(expect.arrayContaining(['0', '2.4', 'Distance (hops)', '5']));
    expect(result.left).toBe(8 + Math.ceil(result.widest));
    expect(result.widest).toBeGreaterThan(5);
    expect(result.stats).toEqual(['Global maximum2.4', 'Nodes77']);
    expect(result.height).toBeLessThanOrEqual(138.5);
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

  test('data-chart-05: the communities show the stat Modularity and one bar row per group, the largest full width', async ({ page }) => {
    const watch = watchPage(page);
    await mountRendered(page, `(lib) => [
      ...lib.renderCommunities({ groups: 9, modularity: 0.4213, top: [{ id: 2, size: 20 }, { id: 0, size: 10 }, { id: 1, size: 5 }] }),
      ...lib.renderCommunities({ groups: 2, modularity: 0.3, top: [{ id: 0, size: 4 }, { id: 1, size: 4 }] }),
    ]`);
    const result = await page.evaluate(() => {
      const [stats, chart, , all] = window.__ui.element.children;
      const rows = [...chart.querySelectorAll('.helios-community-chart__row')];
      return {
        stats: [...stats.querySelectorAll('.helios-stat-list__item')].map((item) => item.textContent),
        caption: chart.querySelector('figcaption').textContent,
        rows: rows.map((row) => [row.querySelector('.helios-community-chart__name').textContent, row.querySelector('.helios-community-chart__size').textContent]),
        widths: rows.map((row) => row.querySelector('.helios-community-chart__bar').getBoundingClientRect().width / row.querySelector('.helios-community-chart__track').getBoundingClientRect().width),
        barHeight: rows[0].querySelector('.helios-community-chart__bar').getBoundingClientRect().height,
        list: chart.querySelector('ol') !== null,
        allCaption: all.querySelector('figcaption').textContent,
      };
    });
    expect(result.stats).toEqual(['Communities9', 'Modularity0.4213']);
    expect(result.caption).toBe('Largest communities');
    expect(result.rows).toEqual([['Group 2', '20'], ['Group 0', '10'], ['Group 1', '5']]);
    expect(result.widths[0]).toBeCloseTo(1, 2);
    expect(result.widths[1]).toBeCloseTo(0.5, 2);
    expect(result.widths[2]).toBeCloseTo(0.25, 2);
    expect(result.barHeight).toBeGreaterThanOrEqual(5);
    expect(result.list).toBe(true);
    expect(result.allCaption).toBe('Community sizes');
    watch.assertClean();
  });

  test('a stat list: pairs and objects, numbers with four digits, a missing value, and an action that is a button', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, `({ lib, el }) => {
      window.__pressed = [];
      return el(lib.HeliosStatList, { items: [['Mean', 4.55841], ['Gap', Number.NaN], { name: 'Nodes', value: 77, action: () => window.__pressed.push('nodes'), label: 'Browse 77 nodes' }] });
    }`, { width: 300 });
    await page.getByRole('button', { name: 'Browse 77 nodes' }).click();
    const result = await page.evaluate(async () => {
      const list = window.__ui.element;
      const before = list.querySelector('.helios-stat-list__item');
      const read = () => [...list.querySelectorAll('.helios-stat-list__item')].map((item) => [item.querySelector('dt').textContent, item.querySelector('dd').textContent]);
      const first = read();
      list.items = [['Mean', 5], { name: 'Edges', value: 254, action: () => window.__pressed.push('edges') }];
      await list.updateComplete;
      return {
        first,
        second: read(),
        kept: list.querySelector('.helios-stat-list__item') === before,
        pressed: window.__pressed,
        dl: list.querySelector('dl.helios-stat-list__list') !== null,
        buttonLabel: list.querySelector('button').getAttribute('aria-label'),
        gap: getComputedStyle(list.querySelector('dl')).rowGap + ' ' + getComputedStyle(list.querySelector('dl')).columnGap,
        weight: getComputedStyle(list.querySelector('dd')).fontWeight,
      };
    });
    expect(result.first).toEqual([['Mean', '4.558'], ['Gap', '—'], ['Nodes', '77']]);
    expect(result.pressed).toEqual(['nodes']);
    expect(result.second).toEqual([['Mean', '5'], ['Edges', '254']]);
    expect(result.kept).toBe(true);
    expect(result.dl).toBe(true);
    expect(result.buttonLabel).toBe('Edges: 254');
    expect(result.gap).toBe('5px 16px');
    expect(result.weight).toBe('650');
    await page.getByRole('button', { name: 'Edges: 254' }).click();
    expect(await page.evaluate(() => window.__pressed)).toEqual(['nodes', 'edges']);
    watch.assertClean();
  });

  test('simpleTable: a plain table with classed cells and the cell look of the data table', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, `({ lib }) => lib.simpleTable(document, ['Name', 'Type'], [['degree', 'Float'], ['community', null]])`, { width: 300 });
    const result = await page.evaluate(() => {
      const table = window.__ui.element;
      const heading = table.querySelector('th');
      const cell = table.querySelector('td');
      const style = (node) => getComputedStyle(node);
      return {
        tag: table.localName,
        className: table.className,
        unclassed: [...table.querySelectorAll('tr, th, td')].filter((node) => !node.className.startsWith('helios-table__')).length,
        headings: [...table.querySelectorAll('th')].map((node) => node.textContent),
        cells: [...table.querySelectorAll('td')].map((node) => node.textContent),
        padding: style(cell).padding,
        line: `${style(cell).borderBottomWidth} ${style(cell).borderBottomStyle}`,
        headWeight: style(heading).fontWeight,
        headColor: style(heading).color,
        cellColor: style(cell).color,
      };
    });
    expect(result.tag).toBe('table');
    expect(result.className).toBe('helios-table');
    expect(result.unclassed).toBe(0);
    expect(result.headings).toEqual(['Name', 'Type']);
    expect(result.cells).toEqual(['degree', 'Float', 'community', '']);
    expect(result.padding).toBe('5px 6px');
    expect(result.line).toBe('1px solid');
    expect(result.headWeight).toBe('500');
    expect(result.headColor).not.toBe(result.cellColor);
    watch.assertClean();
  });

  test('data-chart-06: the six names of the mockup are exported', async ({ page }) => {
    const watch = watchPage(page);
    await mountCustom(page, `({ el }) => el('div')`);
    const names = await page.evaluate(() => ['distribution', 'renderDistribution', 'summarizeDimension', 'renderDimension', 'summarizeCommunities', 'renderCommunities']
      .filter((name) => typeof window.__ui.lib[name] !== 'function'));
    expect(names).toEqual([]);
    // The render functions take the strings of the host.
    const stats = await page.evaluate(() => {
      const t = (key) => `<${key}>`;
      const [, list] = window.__ui.lib.renderDistribution(window.__ui.lib.distribution([1, 2]), { t });
      return list.items.map(([name]) => name);
    });
    expect(stats).toEqual(['<chart.stat.nodes>', '<chart.stat.mean>', '<chart.stat.maximum>']);
    watch.assertClean();
  });

  for (const theme of ['light', 'high-contrast']) {
    test(`data-chart-10: bars and lines have a contrast of 3 to 1 against the panel fill in the ${theme} theme`, async ({ page }) => {
      const watch = watchPage(page);
      await mountRendered(page, `(lib) => [
        ...lib.renderDistribution(lib.distribution([1, 2, 2, 3, 3, 3])),
        ...lib.renderDimension(lib.summarizeDimension({ globalDimension: [0, 1, 2], averageNodeDimension: [0, 1.5, 1.8], selectedCount: 3, maxLevel: 2 })),
        ...lib.renderCommunities({ groups: 2, modularity: 0.3, top: [{ id: 0, size: 4 }, { id: 1, size: 3 }] }),
        Object.assign(document.createElement('div'), { className: 'chart-test-fill' }),
      ]`, { theme });
      await frames(page);
      const result = await page.evaluate(() => {
        const box = window.__ui.element;
        const probe = box.querySelector('.chart-test-fill');
        probe.style.background = 'var(--helios-ui-bg-solid)';
        const fill = getComputedStyle(probe).backgroundColor;
        const { contrastRatio } = window.__ui.lib;
        const marks = {
          bar: getComputedStyle(box.querySelector('.helios-histogram__bar')).fill,
          first: getComputedStyle(box.querySelector('.helios-profile-chart__line')).stroke,
          second: getComputedStyle(box.querySelectorAll('.helios-profile-chart__line')[1]).stroke,
          community: getComputedStyle(box.querySelector('.helios-community-chart__bar')).backgroundColor,
        };
        return { fill, marks, ratios: Object.fromEntries(Object.entries(marks).map(([name, color]) => [name, contrastRatio(color, fill)])) };
      });
      for (const [name, ratio] of Object.entries(result.ratios)) {
        expect(ratio, `${name} ${result.marks[name]} on ${result.fill}`).toBeGreaterThanOrEqual(3);
      }
      watch.assertClean();
    });
  }
});

test.describe('stat list under forced colours', () => {
  test('theme-14: a value that opens has a boundary in ButtonBorder with the number where it was, and the focus ring takes its place', async ({ page }) => {
    await openGallery(page, { component: 'stat-list', state: 'actions' });
    const { before, forced } = await expectForcedBoundaries(page, '.helios-stat-list__action', { offset: -1, sameBox: false, least: 2 });
    forced.items.forEach((item, index) => {
      const [left, top, width, height] = before.items[index].box;
      expect(item.box).toEqual([left - 5, top, width + 10, height].map((value) => Math.round(value * 100) / 100));
      expect(item.text).toEqual(before.items[index].text);
    });
    // Two values that follow each other keep room between their boxes.
    const sorted = [...forced.items].sort((a, b) => a.box[0] - b.box[0]);
    expect(sorted[1].box[0] - (sorted[0].box[0] + sorted[0].box[2])).toBeGreaterThanOrEqual(4);
  });
});
