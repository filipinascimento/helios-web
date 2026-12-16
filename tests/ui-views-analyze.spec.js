// The Analyze view: docs/ui/spec/11_views_project_and_data.md, section 5 (checks views-analyze-01 to -11).
import { test, expect } from '@playwright/test';
import { watchPage } from './ui-helpers.js';

const frames = (page, count = 3) => page.evaluate(async (count) => {
  for (let index = 0; index < count; index += 1) await new Promise((resolve) => requestAnimationFrame(() => resolve()));
}, count);

// A Helios instance over the fixture's ring of 12 nodes (or a seeded random network of `nodes` nodes), with an edge
// weight, the interface over it as `window.__shell`, and the Analyze panel open. The commands that run are logged.
async function openAnalyze(page, { nodes = 0, edges = 0, tab } = {}) {
  await page.goto('/tests/fixtures/ui-engine.html?renderer=webgl&mode=2d');
  await page.waitForFunction(() => window.__ui?.ready === true);
  await page.evaluate(() => window.__ui.create({}, { width: 1100, height: 820 }));
  await page.evaluate(async ([nodes, edges, tab]) => {
    const { lib, helios, AttributeType } = window.__ui;
    const network = helios.network;
    if (nodes) {
      let state = 11;
      const next = () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 2 ** 32;
      };
      const ids = Array.from(network.addNodes(nodes));
      const all = network.withBufferAccess(() => Array.from(network.nodeIndices), { nodeIndices: true });
      const pairs = ids.map((id, index) => [id, all[Math.floor(next() * (all.length - nodes + index))]]);
      while (pairs.length < edges) {
        const a = all[Math.floor(next() * all.length)];
        const b = all[Math.floor(next() * all.length)];
        if (a !== b) pairs.push([a, b]);
      }
      network.addEdges(pairs);
    }
    network.defineEdgeAttribute('weight', AttributeType.Float, 1);
    network.withBufferAccess(() => {
      const view = network.getEdgeAttributeBuffer('weight').view;
      Array.from(network.edgeIndices).forEach((id, index) => { view[id] = (index % 5) + 1; });
    }, { edgeIndices: true });
    window.__shell = new lib.HeliosUI({ helios, preset: 'panels', layout: 'desktop', shortcuts: false });
    await window.__shell.ready;
    window.__commands = [];
    const commands = window.__shell.commands;
    const run = commands.run.bind(commands);
    commands.run = (id, argument) => {
      window.__commands.push([id, argument?.id ?? null, argument?.tab ?? null, argument?.params?.channel ?? null]);
      return run(id, argument);
    };
    window.__shell.open('analyze', tab ? { tab } : undefined);
    await window.__shell.panel('analyze').updateComplete;
  }, [nodes, edges, tab ?? null]);
  await frames(page);
  return page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Analyze', exact: true }) });
}

// The parts of the panel.
const parts = (panel) => ({
  method: panel.locator('.helios-analyze-view__list'),
  result: panel.locator('.helios-analyze-view__result'),
  feedback: panel.locator('.helios-analyze-view__feedback'),
  recent: panel.locator('.helios-analyze-view__recent'),
});

// The disclosure buttons name the methods.
const LABELS = Object.freeze({
  degree: 'Degree', strength: 'Strength', clustering: 'Local clustering', eigenvector: 'Eigenvector centrality',
  betweenness: 'Betweenness centrality', dimension: 'Dimensionality', community: 'Leiden', nodes: 'Node count',
});
const choose = async (list, id) => {
  const trigger = list.getByRole('button', { name: LABELS[id], exact: true });
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click();
};
const metric = (page) => page.evaluate(() => window.__ui.helios.states.get('analysis.metric'));
const running = (page) => page.evaluate(() => window.__shell.analysis.book(window.__ui.helios.network).running);

test.describe('analyze view', () => {

  test('Calculation settings groups only multiple visible advanced parameters', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openAnalyze(page);
    await page.evaluate(() => {
      window.__shell.analysis.register({
        id: 'conditional', label: 'Conditional', group: 'Metrics',
        parameters: [
          { key: 'extra', label: 'Extra', type: 'toggle', initial: false },
          { key: 'first', label: 'First', type: 'text', initial: '', advanced: true },
          { key: 'second', label: 'Second', type: 'text', initial: '', advanced: true, when: (p) => p.extra },
        ],
        run: () => 1, renderResult: () => [],
      });
    });
    await panel.getByRole('button', { name: 'Conditional', exact: true }).click();
    const extra = panel.getByRole('switch', { name: 'Extra' });
    const first = panel.getByRole('textbox', { name: 'First' });
    const fold = panel.getByRole('button', { name: 'Calculation settings', exact: true });
    await expect(fold).toBeHidden();
    await first.fill('one');
    await extra.click();
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await fold.click();
    await expect(first).toHaveValue('one');
    await expect(panel.getByRole('textbox', { name: 'Second' })).toBeVisible();
    await extra.click();
    await expect(fold).toBeHidden();
    await expect(first).toHaveValue('one');
    await extra.click();
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    watch.assertClean();
  });

  test('quick actions track settings and network changes even on closed metrics', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openAnalyze(page);
    const button = (name) => panel.getByRole('button', { name, exact: true });
    const field = await panel.getByRole('textbox', { name: 'Output attribute' }).boundingBox();
    const action = await button('Calculate').boundingBox();
    expect(Math.abs(field.x - action.x)).toBeLessThan(3);
    expect(Math.abs(field.width - action.width)).toBeLessThan(5);
    await button('Degree').click();
    await expect(button('Calculate')).toBeHidden();
    await button('Run Degree').click();
    const current = button('Recalculate Degree · Up to date');
    const stale = button('Update Degree · Out of sync');
    await expect(current).toBeVisible();
    await expect(button('Degree')).toHaveAttribute('aria-expanded', 'false');
    const stats = panel.locator('helios-stat-list');
    await expect(stats).toBeHidden();
    await button('Statistics for Degree').click();
    await expect(stats).toBeVisible();
    await button('Degree').click();
    const direction = panel.getByRole('combobox', { name: 'Direction' });
    await direction.selectOption({ label: 'Incoming' });
    await expect(stale).toBeVisible();
    await direction.selectOption({ label: 'Both' });
    await expect(current).toBeVisible();
    await button('Run Strength').click();
    await expect(button('Recalculate Strength · Up to date')).toBeVisible();
    await expect(button('Degree')).toHaveAttribute('aria-expanded', 'true');
    await expect(button('Strength')).toHaveAttribute('aria-expanded', 'false');
    expect(await metric(page)).toBe('degree');
    await page.evaluate(() => { window.__ui.helios.network.addNodes(1); });
    await expect(stale).toBeVisible();
    await stale.click();
    await expect(current).toBeVisible();
    const updateStrength = button('Update Strength · Out of sync');
    await expect(updateStrength).toBeVisible();
    await button('Strength').click();
    await panel.getByRole('combobox', { name: 'Edge weight' }).selectOption({ label: 'weight' });
    await updateStrength.click();
    await expect(button('Recalculate Strength · Up to date')).toBeVisible();
    await button('Strength').click();
    await page.evaluate(() => window.__ui.helios.network.bumpEdgeAttributeVersion('weight'));
    await expect(updateStrength).toBeVisible();
    await expect(current).toBeVisible();
    await page.evaluate(() => window.__ui.helios.network.bumpNodeAttributeVersion('degree'));
    await expect(stale).toBeVisible();
    watch.assertClean();
  });

  test('views-analyze-01, -02, -04, -05, -06: the method groups; each method runs and shows its chart; mapping; Replace; recent results', async ({ page }) => {
    test.setTimeout(90000);
    const watch = watchPage(page);
    const panel = await openAnalyze(page);
    const { method, result } = parts(panel);
    // views-analyze-01.
    expect(await method.locator(':scope > [role=group]').evaluateAll((groups) => groups.map((group) => [group.getAttribute('aria-label'), group.childElementCount])))
      .toEqual([['Metrics', 6], ['Communities', 1]]);
    // views-analyze-02.
    for (const id of ['degree', 'strength', 'clustering', 'eigenvector', 'betweenness', 'dimension', 'community']) {
      await choose(method, id);
      if (id === 'strength') {
        // The previous result stays while another method is chosen.
        await expect(result).toHaveAttribute('data-method', 'degree');
        await expect(result.locator('figure')).toBeVisible();
        await expect(result.getByRole('button', { name: 'Map to node size' })).toBeVisible();
        expect(await panel.getByRole('combobox', { name: 'Edge weight' }).locator('option').allTextContents()).toEqual(['Unweighted', 'weight']);
        await panel.getByRole('combobox', { name: 'Edge weight' }).selectOption({ label: 'weight' });
      }
      if (id === 'clustering') {
        // The weight row of the clustering is there for a weighted variant only.
        await expect(panel.getByRole('combobox', { name: 'Edge weight' })).toBeHidden();
        await panel.getByRole('combobox', { name: 'Variant' }).selectOption({ label: 'Onnela' });
        await expect(panel.getByRole('combobox', { name: 'Edge weight' })).toBeVisible();
        await panel.getByRole('combobox', { name: 'Variant' }).selectOption({ label: 'Unweighted' });
        await expect(panel.getByRole('combobox', { name: 'Edge weight' })).toBeHidden();
      }
      if (id === 'betweenness') {
        await panel.getByText('Calculation settings', { exact: true }).click();
        await expect(panel.getByRole('spinbutton', { name: 'Sources per step' })).toBeVisible();
      }
      await panel.getByRole('button', { name: 'Calculate', exact: true }).click();
      await expect(panel.locator(`.helios-analyze-view__result[data-method="${id}"] figure`)).toBeVisible();
      if (id === 'dimension') await expect(result.locator('path.helios-profile-chart__line')).toHaveCount(2);
      else if (id === 'community') expect(await result.locator('.helios-community-chart__row').count()).toBeGreaterThan(0);
      else expect(await result.locator('rect').count()).toBeGreaterThan(0);
      await expect(result).toContainText(id === 'community' ? 'Modularity' : id === 'dimension' ? 'Global maximum' : 'Maximum');
      await expect(result.locator('.helios-analyze-view__note')).toHaveText(/^Wrote \w+ · \d+ ms$/);
      await expect(parts(panel).feedback).toHaveText(/^Wrote \w+ · \d+ ms$/);
    }
    // Leiden offers the colour only.
    await expect(result.getByRole('button', { name: 'Map to node size' })).toHaveCount(0);
    // views-analyze-04.
    await result.getByRole('button', { name: 'Map to node color' }).click();
    await expect.poll(() => page.evaluate(() => {
      const config = window.__ui.helios.behavior.mappers.getChannelConfig('node', 'color');
      return JSON.stringify(config ?? null).includes('community');
    })).toBe(true);
    expect(await page.evaluate(() => window.__commands.filter(([id]) => id === 'panel.open'))).toEqual([['panel.open', 'mapping', 'nodes', 'color']]);
    // views-analyze-05.
    await page.evaluate(() => window.__shell.open('analyze'));
    const replace = panel.getByRole('button', { name: 'Replace community', exact: true });
    await expect(replace).toBeVisible();
    await replace.click();
    await expect(replace).toBeVisible();
    await expect(result).toHaveAttribute('data-method', 'community');
    await page.evaluate(() => window.__shell.panel('analyze').viewInstance.redraw());
    await frames(page);
    await expect(result).toContainText('Modularity');
    expect(await metric(page)).toBe('community');
    // views-analyze-06.
    await choose(method, 'degree');
    await panel.getByRole('textbox', { name: 'Output attribute' }).fill('degree_in');
    await panel.getByRole('combobox', { name: 'Direction' }).selectOption({ label: 'Incoming' });
    await panel.getByRole('button', { name: 'Calculate', exact: true }).click();
    await expect(result.locator('.helios-analyze-view__note')).toHaveText(/Wrote degree_in/);
    await panel.getByRole('button', { name: 'Show Degree · Result', exact: true }).click();
    await expect(panel.getByRole('textbox', { name: 'Output attribute' })).toHaveValue('degree');
    await expect(panel.getByRole('combobox', { name: 'Direction' })).toHaveValue('Both');
    await panel.getByRole('button', { name: 'Show Degree · degree_in · Result', exact: true }).click();
    await expect(panel.getByRole('combobox', { name: 'Direction' })).toHaveValue('Incoming');
    await expect(panel.getByRole('textbox', { name: 'Output attribute' })).toHaveValue('degree_in');
    // The buttons are kept by key: the one of the other degree result is the same element as before.
    const marked = await page.evaluate(() => {
      const button = [...window.__shell.panel('analyze').querySelectorAll('.helios-analyze-view__recent-item')]
        .find((item) => item.getAttribute('aria-label') === 'Show Community · Result' || item.getAttribute('aria-label') === 'Show Leiden · Result');
      button.dataset.marked = '1';
      return Boolean(button);
    });
    expect(marked).toBe(true);
    await panel.getByRole('button', { name: 'Show Degree · Result', exact: true }).click();
    await expect(panel.locator('.helios-analyze-view__recent-item[data-marked="1"]')).toHaveCount(1);
    await panel.getByRole('button', { name: 'Show Degree · degree_in · Result', exact: true }).click();
    await result.getByRole('button', { name: 'Map to node size' }).click();
    await expect.poll(() => page.evaluate(() => JSON.stringify(window.__ui.helios.behavior.mappers.getChannelConfig('node', 'size') ?? null).includes('degree_in'))).toBe(true);
    expect(await page.evaluate(() => window.__ui.helios.states.get('analysis.lastRun')?.attribute)).toBe('degree_in');
    watch.assertClean();
  });

  test('views-analyze-03, -07, -11: a stepped betweenness run keeps the previous result, lists itself, equals the direct result, and no task passes 50 ms', async ({ page }) => {
    test.setTimeout(120000);
    const watch = watchPage(page);
    const panel = await openAnalyze(page, { nodes: 3000, edges: 9000 });
    const { method, result, recent } = parts(panel);
    await panel.getByRole('button', { name: 'Calculate', exact: true }).click();
    await expect(result).toHaveAttribute('data-method', 'degree');
    await choose(method, 'betweenness');
    // The canvas draws the attribute it was given: let it settle before the run.
    await frames(page, 6);
    // Long tasks while the run is under way, from its start to the task that records its result, by the observer of
    // long tasks. A browser without one (Firefox, WebKit) times each step of the measure instead.
    await page.evaluate(() => {
      const network = window.__ui.helios.network;
      const book = window.__shell.analysis.book(network);
      const probe = { start: null, end: null, entries: [], steps: [], observer: null, observed: false };
      window.__probe = probe;
      book.subscribe(() => {
        if (book.running && probe.start === null) probe.start = performance.now();
        if (!book.running && probe.start !== null && probe.end === null) probe.end = performance.now();
      });
      if (globalThis.PerformanceObserver?.supportedEntryTypes?.includes('longtask')) {
        probe.observed = true;
        probe.observer = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) probe.entries.push([entry.startTime, entry.duration]);
        });
        probe.observer.observe({ type: 'longtask' });
      }
      const measure = network.measureBetweennessCentrality.bind(network);
      network.measureBetweennessCentrality = (options) => {
        const started = performance.now();
        const result = measure(options);
        probe.steps.push(performance.now() - started);
        return result;
      };
    });
    await panel.getByRole('button', { name: 'Calculate', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
    await expect(panel.getByRole('progressbar', { name: 'Analysis progress' })).toBeVisible();
    await expect(parts(panel).feedback).toHaveText(/^\d+ \/ 3012 sources$/);
    // views-analyze-03.
    await choose(method, 'degree');
    await expect(recent.getByRole('button', { name: /^Show Betweenness centrality · (Running…|\d+%)$/ })).toBeVisible();
    await expect(result).toHaveAttribute('data-method', 'degree');
    await expect.poll(() => running(page), { timeout: 60000 }).toBe(false);
    const probe = await page.evaluate(() => {
      const probe = window.__probe;
      probe.observer?.disconnect();
      const inside = probe.entries.filter(([start]) => start >= probe.start && start <= probe.end);
      return {
        measured: probe.start !== null && probe.end !== null,
        observed: probe.observed,
        longest: Math.max(0, ...inside.map(([, duration]) => duration)),
        steps: probe.steps.length,
        // Steps over 50 ms, and the median step: a browser under the load of other tests can pause one step for a
        // collection or another process, which a step size does not cause.
        slowSteps: probe.steps.filter((duration) => duration > 50).length,
        medianStep: [...probe.steps].sort((a, b) => a - b)[Math.floor(probe.steps.length / 2)] ?? 0,
      };
    });
    expect(probe.measured).toBe(true);
    // views-analyze-11: many steps, none of them a long task.
    expect(probe.steps).toBeGreaterThan(20);
    if (probe.observed) expect(probe.longest).toBeLessThanOrEqual(50);
    else {
      expect(probe.medianStep).toBeLessThanOrEqual(25);
      expect(probe.slowSteps).toBeLessThanOrEqual(Math.max(1, Math.floor(probe.steps * 0.02)));
    }
    await expect(result).toHaveAttribute('data-method', 'betweenness');
    await expect(recent.getByRole('button', { name: 'Show Degree · Result', exact: true })).toBeVisible();
    // views-analyze-07.
    const delta = await page.evaluate(() => {
      const network = window.__ui.helios.network;
      const expected = network.measureBetweennessCentrality({ normalize: true });
      return network.withBufferAccess(() => {
        const saved = network.getNodeAttributeBuffer('betweenness_centrality').view;
        let diff = 0;
        for (const id of expected.nodeIndices) diff = Math.max(diff, Math.abs(expected.valuesByNode[id] - saved[id]));
        return diff;
      });
    });
    expect(delta).toBeLessThanOrEqual(1e-6);
    watch.assertClean();
  });
});
