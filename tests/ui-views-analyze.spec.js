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
  method: panel.getByRole('combobox', { name: 'Method', exact: true }),
  result: panel.locator('.helios-analyze-view__result'),
  feedback: panel.locator('.helios-analyze-view__feedback'),
  recent: panel.locator('.helios-analyze-view__recent'),
});

// The native select names its options by their labels.
const LABELS = Object.freeze({
  degree: 'Degree', strength: 'Strength', clustering: 'Local clustering', eigenvector: 'Eigenvector centrality',
  betweenness: 'Betweenness centrality', dimension: 'Dimensionality', community: 'Leiden', nodes: 'Node count',
});
const choose = (select, id) => select.selectOption({ label: LABELS[id] });
const metric = (page) => page.evaluate(() => window.__ui.helios.states.get('analysis.metric'));

const version = (page, name) => page.evaluate((name) => window.__ui.helios.network.getNodeAttributeVersion(name), name);
const running = (page) => page.evaluate(() => window.__shell.analysis.book(window.__ui.helios.network).running);

test.describe('analyze view', () => {
  test('the panel has the title, the tab, the groups and the width of the specification; the tab community chooses Leiden', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openAnalyze(page, { tab: 'community' });
    await expect(panel).toBeVisible();
    expect(await page.evaluate(() => {
      const { lib } = window.__ui;
      const spec = window.__shell.panels.get('analyze');
      const view = window.__shell.panel('analyze').viewInstance;
      return {
        spec: [spec.name, spec.shortName, spec.group, spec.icon, spec.width, Object.keys(spec.tabs ?? {}), spec.requires, spec.view === lib.HeliosAnalyzeView],
        view: [view.localName, view instanceof lib.HeliosView, view.tab],
        groups: [...window.__shell.panel('analyze').querySelectorAll('.helios-setting-group')].map((group) => group.resolvedGroupId),
        metric: window.__ui.helios.states.get('analysis.metric'),
        builtin: lib.BUILTIN_VIEWS.map((View) => View.id).includes('analyze'),
      };
    })).toEqual({
      spec: ['Analyze', 'Analyze', 'Data', 'analyze', 322, ['metrics'], ['network'], true],
      view: ['helios-analyze-view', true, 'metrics'],
      groups: ['method', 'parameters', 'run', 'result', 'recent'],
      metric: 'community',
      builtin: true,
    });
    const { method } = parts(panel);
    await expect(method.locator('option:checked')).toHaveText('Leiden');
    await expect(panel.getByRole('button', { name: 'Calculate', exact: true })).toBeVisible();
    await expect(panel.getByRole('progressbar', { name: 'Analysis progress' })).toBeHidden();
    await expect(panel.getByRole('region', { name: 'Analysis result' })).toHaveCount(0);
    watch.assertClean();
  });

  test('views-analyze-01, -02, -04, -05, -06: the method groups; each method runs and shows its chart; mapping; Replace; recent results', async ({ page }) => {
    test.setTimeout(90000);
    const watch = watchPage(page);
    const panel = await openAnalyze(page);
    const { method, result } = parts(panel);
    // views-analyze-01.
    expect(await method.locator('optgroup').evaluateAll((groups) => groups.map((group) => [group.label, group.childElementCount])))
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

  test('views-analyze-08: an added node disables the map action; Cancel; parking leaves the attribute; another network removes the result', async ({ page }) => {
    test.setTimeout(120000);
    const watch = watchPage(page);
    const panel = await openAnalyze(page, { nodes: 3000, edges: 9000 });
    const { method, result, feedback } = parts(panel);
    await choose(method, 'betweenness');
    await panel.getByRole('button', { name: 'Calculate', exact: true }).click();
    await expect.poll(() => running(page), { timeout: 60000 }).toBe(false);
    const map = result.getByRole('button', { name: 'Map to node color' });
    await expect(map).toHaveAttribute('aria-disabled', 'false');
    await page.evaluate(() => window.__ui.helios.network.addNodes(1));
    await expect(map).toHaveAttribute('aria-disabled', 'true');
    await expect(result.locator('.helios-analyze-view__note')).toHaveText('Network changed · recalculate');
    // Cancel.
    const replace = panel.getByRole('button', { name: 'Replace betweenness_centrality', exact: true });
    await replace.click();
    await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(feedback).toHaveText('Canceled');
    await expect(replace).toBeVisible();
    // Parking: the capability `network` goes while the run is under way.
    const before = await version(page, 'betweenness_centrality');
    await replace.click();
    await expect(panel.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
    await page.evaluate(() => window.__shell.capabilities.set('network', false));
    await expect.poll(() => running(page)).toBe(false);
    expect(await page.evaluate(() => window.__shell.analysis.book(window.__ui.helios.network).run('betweenness').message)).toBe('Canceled');
    expect(await version(page, 'betweenness_centrality')).toBe(before);
    await page.evaluate(() => window.__shell.capabilities.set('network', null));
    await expect(feedback).toHaveText('Canceled');
    // Another network: the result goes, with no error.
    await replace.click();
    await page.evaluate(async () => {
      const Network = window.__ui.helios.network.constructor;
      const next = await Network.create({ directed: false, initialNodes: 16 });
      next.addEdges(Array.from({ length: 15 }, (_, index) => [index, index + 1]));
      await window.__ui.helios.replaceNetwork(next);
    });
    await frames(page, 4);
    await expect(result.locator('figure')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Calculate', exact: true })).toBeVisible();
    await expect(feedback).toHaveText('');
    watch.assertClean();
  });

  test('views-analyze-09: a method registered at run time appears, runs, takes a changed parameter, and its removal returns the select to Degree', async ({ page }) => {
    const watch = watchPage(page);
    const panel = await openAnalyze(page);
    const { method, result } = parts(panel);
    await page.evaluate(() => {
      window.__remove = window.__shell.analysis.register({
        id: 'nodes',
        label: 'Node count',
        group: 'Metrics',
        parameters: [{ key: 'factor', label: 'Factor', type: 'number', initial: 1, min: 1 }],
        run: (net, p) => net.nodeCount * p.factor,
        renderResult: (n) => [document.createTextNode(`${n} nodes`)],
      });
    });
    await expect(method.locator('option', { hasText: 'Node count' })).toHaveCount(1);
    await choose(method, 'nodes');
    await panel.getByRole('button', { name: 'Calculate', exact: true }).click();
    await expect(result).toContainText('12 nodes');
    await panel.getByRole('spinbutton', { name: 'Factor' }).fill('3');
    await panel.getByRole('spinbutton', { name: 'Factor' }).press('Enter');
    await panel.getByRole('button', { name: 'Calculate', exact: true }).click();
    await expect(result).toContainText('36 nodes');
    // A result without an output offers no mapping.
    await expect(result.getByRole('button')).toHaveCount(0);
    await page.evaluate(() => window.__remove());
    await expect(method.locator('option:checked')).toHaveText('Degree');
    await expect(method.locator('option', { hasText: 'Node count' })).toHaveCount(0);
    expect(await page.evaluate(() => window.__ui.helios.states.get('analysis.metric'))).toBe('degree');
    // The method of another workspace's registry is not offered here, and the built-ins stay in the default registry.
    expect(await page.evaluate(() => window.__ui.lib.defaultRegistry.analysis.has('nodes'))).toBe(false);
    watch.assertClean();
  });

  test('views-analyze-10: a run started before the panel is closed has finished when it is reopened, and its result is shown', async ({ page }) => {
    test.setTimeout(120000);
    const watch = watchPage(page);
    const panel = await openAnalyze(page, { nodes: 3000, edges: 9000 });
    await choose(parts(panel).method, 'betweenness');
    await panel.getByRole('button', { name: 'Calculate', exact: true }).click();
    await expect(panel.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
    await page.evaluate(() => window.__shell.close('analyze'));
    expect(await running(page)).toBe(true);
    await expect.poll(() => running(page), { timeout: 60000 }).toBe(false);
    expect(await page.evaluate(() => window.__ui.helios.network.hasNodeAttribute('betweenness_centrality'))).toBe(true);
    await page.evaluate(async () => {
      window.__shell.open('analyze');
      await window.__shell.panel('analyze').updateComplete;
    });
    await frames(page);
    const reopened = page.locator('.helios-panel').filter({ has: page.getByRole('heading', { name: 'Analyze', exact: true }) });
    const { result, feedback } = parts(reopened);
    await expect(result).toHaveAttribute('data-method', 'betweenness');
    await expect(result.locator('figure')).toBeVisible();
    await expect(feedback).toHaveText(/^Wrote betweenness_centrality · \d+ ms$/);
    await expect(reopened.getByRole('button', { name: 'Replace betweenness_centrality', exact: true })).toBeVisible();
    watch.assertClean();
  });
});
