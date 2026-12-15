import { test, expect } from '@playwright/test';

async function ensureToggleOn(locator) {
  await expect(locator).toBeVisible();
  const role = await locator.getAttribute('role');
  if (role === 'radiogroup') {
    const onOption = locator.locator('[role="radio"][data-value="true"]').first();
    await expect(onOption).toBeVisible();
    if ((await onOption.getAttribute('aria-checked')) !== 'true') await onOption.click();
    await expect(onOption).toHaveAttribute('aria-checked', 'true');
    return;
  }
  const tag = await locator.evaluate((el) => el.tagName.toLowerCase());
  if (tag === 'input') {
    if (!(await locator.isChecked())) await locator.check();
    return;
  }
  if ((await locator.getAttribute('aria-checked')) !== 'true') await locator.click();
  await expect(locator).toHaveAttribute('aria-checked', 'true');
}

// The 0.12 Metrics panel is the Analyze panel; each 0.12 section is a method of its Method select.
async function openAnalyze(page) {
  await page.evaluate(async () => { await window.__heliosUI.ready; window.__heliosUI.open('analyze'); });
  return page.locator('[panel-id="analyze"]').first();
}

async function expandPanel(panel) {
  await expect(panel).toBeVisible();
  await expect(panel.getByRole('combobox', { name: 'Method', exact: true })).toBeVisible();
}

async function showMethod(panel, label) {
  await panel.getByRole('combobox', { name: 'Method', exact: true }).selectOption({ label });
}

// The fold "Calculation settings" of the method shown (the 0.12 "Advanced").
async function openAdvanced(panel) {
  // The disclosure whose line says so; its content stands in a <details>.
  const disclosure = panel.locator('.helios-disclosure').filter({ has: panel.page().locator('.helios-disclosure__summary', { hasText: 'Calculation settings' }) }).first();
  const fold = disclosure.locator(':scope > details');
  if (!(await fold.evaluate((details) => details.open))) await disclosure.locator(':scope > .helios-disclosure__line > .helios-disclosure__summary').click();
  await expect(fold).toHaveAttribute('open', '');
}

async function fillNumber(panel, name, value) {
  const field = panel.getByRole('spinbutton', { name, exact: true });
  await field.fill(String(value));
  await field.press('Enter');
}

const runButton = (panel) => panel.getByRole('button', { name: /^(Calculate|Replace |Cancel)/ });
// The run's feedback, a polite live output.
const runStatus = (panel) => panel.getByRole('status').first();
const resultRegion = (panel) => panel.getByRole('region', { name: 'Analysis result', exact: true });

test.describe('docs main app metrics panel', () => {
  test('can start and cancel worker metrics run', async ({ page }, testInfo) => {
    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=6000&interface=studio&documents=0');

    await page.waitForFunction(() => Boolean(window.__helios && window.__helios.ready));
    await page.waitForFunction(() => Boolean(window.__heliosUI));

    const panel = await openAnalyze(page);
    await expandPanel(panel);

    await showMethod(panel, 'Leiden');
    await openAdvanced(panel);
    await fillNumber(panel, 'Yield (ms)', '25');
    await fillNumber(panel, 'Step timeout (ms)', '1');
    await fillNumber(panel, 'Work per step', '200');

    const runButtonLocator = runButton(panel);
    await runButtonLocator.click();

    const status = runStatus(panel);
    await expect(status).toBeVisible();

    // Ensure the run starts (or finishes extremely quickly). 0.12: "Running…", "Done"; now the progress, "Wrote …".
    await expect(status).toHaveText(/Calculating…|\d+ \/ \d+|Wrote|Canceled/i, { timeout: 20_000 });

    const canceled = await runButtonLocator.evaluate((button) => {
      if (!button.textContent?.toLowerCase().includes('cancel')) return false;
      button.click();
      return true;
    });
    if (canceled) {
      await expect(status).toHaveText(/Canceled/i, { timeout: 20_000 });
    } else {
      // If the run finished before we could cancel, it must have produced results.
      await expect(resultRegion(panel)).toContainText('Modularity');
    }

    const snapshot = await page.evaluate(() => {
      const helios = window.__helios;
      const net = helios?.network;
      return {
        nodes: net?.nodeCount ?? 0,
        edges: net?.edgeCount ?? 0,
        hasCommunityAttr: Boolean(net?.hasNodeAttribute?.('community') || net?._nodeAttributes?.has?.('community')),
      };
    });

    await testInfo.attach('metrics-panel-state', {
      body: JSON.stringify(snapshot, null, 2),
      contentType: 'application/json',
    });

    expect(snapshot.nodes).toBeGreaterThan(0);
    expect(snapshot.edges).toBeGreaterThan(0);
  });

  test('can run dimensionality and write optional node outputs', async ({ page }, testInfo) => {
    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=1800&interface=studio&documents=0');

    await page.waitForFunction(() => Boolean(window.__helios && window.__helios.ready));
    await page.waitForFunction(() => Boolean(window.__heliosUI));

    const panel = await openAnalyze(page);
    await expandPanel(panel);

    await showMethod(panel, 'Dimensionality');

    await panel.getByRole('combobox', { name: 'Estimator', exact: true }).selectOption({ label: 'Least squares' });
    await fillNumber(panel, 'Maximum distance', '6');

    await openAdvanced(panel);
    await fillNumber(panel, 'Order', '2');

    await fillNumber(panel, 'Yield (ms)', '5');
    await fillNumber(panel, 'Step timeout (ms)', '1');
    await fillNumber(panel, 'Work per step', '100');
    await panel.getByRole('textbox', { name: 'Output attribute', exact: true }).fill('dim_max_test');
    const saveLevels = panel.getByRole('switch', { name: 'Save per-node profiles', exact: true });
    await expect(saveLevels).toHaveAttribute('role', 'switch');
    await ensureToggleOn(saveLevels);
    await panel.getByRole('textbox', { name: 'Profile attribute', exact: true }).fill('dim_levels_test');
    await panel.getByRole('combobox', { name: 'Profile encoding', exact: true }).selectOption({ label: 'JSON string' });
    await fillNumber(panel, 'String precision', '4');

    await runButton(panel).click();

    const status = runStatus(panel);
    await expect(status).toBeVisible();
    await expect(status).toHaveText(/Calculating…|\d+ \/ \d+|Wrote|Canceled/i, { timeout: 20_000 });
    await expect(status).toHaveText(/Wrote/i, { timeout: 60_000 });

    await expect(resultRegion(panel)).toContainText('Global maximum');

    const snapshot = await page.evaluate(() => {
      const helios = window.__helios;
      const net = helios?.network;
      let node = 0;
      let maxValue = null;
      net?.withBufferAccess?.(() => {
        node = net?.nodeIndices?.[0] ?? 0;
        const buffer = net?.getNodeAttributeBuffer?.('dim_max_test');
        if (buffer?.view) {
          maxValue = Number(buffer.view[node]);
        }
      }, { nodeIndices: true });
      return {
        node,
        hasDimMaxAttr: Boolean(net?.hasNodeAttribute?.('dim_max_test') || net?._nodeAttributes?.has?.('dim_max_test')),
        hasDimLevelsAttr: Boolean(net?.hasNodeAttribute?.('dim_levels_test') || net?._nodeAttributes?.has?.('dim_levels_test')),
        dimLevelsSample: net?.getNodeStringAttribute?.('dim_levels_test', node) ?? null,
        maxValue,
      };
    });

    await testInfo.attach('dimension-panel-state', {
      body: JSON.stringify(snapshot, null, 2),
      contentType: 'application/json',
    });

    expect(snapshot.hasDimMaxAttr).toBeTruthy();
    expect(snapshot.hasDimLevelsAttr).toBeTruthy();
    expect(snapshot.dimLevelsSample).toMatch(/^\[/);
    expect(Number.isFinite(snapshot.maxValue)).toBeTruthy();
  });

  test('renders new metric interfaces and runs available measurements', async ({ page }, testInfo) => {
    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=180&session=1&interface=studio&documents=0');

    await page.waitForFunction(() => Boolean(window.__helios && window.__helios.ready));
    await page.waitForFunction(() => Boolean(window.__heliosUI));

    const panel = await openAnalyze(page);
    await expandPanel(panel);

    const support = await page.evaluate(() => {
      const net = window.__helios?.network;
      return {
        degree: typeof net?.measureDegree === 'function',
        strength: typeof net?.measureStrength === 'function',
        clustering: typeof net?.measureLocalClusteringCoefficient === 'function',
        eigenvector: typeof net?.measureEigenvectorCentrality === 'function',
        betweenness: typeof net?.measureBetweennessCentrality === 'function',
      };
    });

    await page.evaluate(() => {
      const net = window.__helios?.network;
      if (!net || typeof net.defineEdgeAttribute !== 'function' || typeof net.getEdgeAttributeBuffer !== 'function') return;
      if (!net.hasEdgeAttribute?.('metrics_weight_test', true)) {
        net.defineEdgeAttribute('metrics_weight_test', 2, 1);
      }
      net.withBufferAccess(() => {
        const edgeBuffer = net.getEdgeAttributeBuffer('metrics_weight_test');
        const edgeIndices = net.edgeIndices ?? [];
        for (let i = 0; i < edgeIndices.length; i += 1) {
          const edge = edgeIndices[i];
          edgeBuffer.view[edge] = 1 + ((i % 11) / 10);
        }
        if (typeof edgeBuffer.bumpVersion === 'function') edgeBuffer.bumpVersion();
      }, { edgeIndices: true });
    });

    const output = () => panel.getByRole('textbox', { name: 'Output attribute', exact: true });

    await showMethod(panel, 'Degree');
    await output().fill('degree_test');
    await runButton(panel).click();

    await showMethod(panel, 'Strength');
    await panel.getByRole('combobox', { name: 'Edge weight', exact: true }).selectOption({ label: 'Unweighted' });
    await output().fill('strength_test');
    await runButton(panel).click();

    await showMethod(panel, 'Local clustering');
    await panel.getByRole('combobox', { name: 'Variant', exact: true }).selectOption({ label: 'Unweighted' });
    await output().fill('clustering_test');
    await runButton(panel).click();

    await showMethod(panel, 'Eigenvector centrality');
    await openAdvanced(panel);
    await fillNumber(panel, 'Maximum iterations', '48');
    await fillNumber(panel, 'Tolerance', '1e-6');
    await output().fill('eigen_test');
    await runButton(panel).click();

    await showMethod(panel, 'Betweenness centrality');
    await panel.getByRole('combobox', { name: 'Edge weight', exact: true }).selectOption({ label: 'Unweighted' });
    const normalizeBetweenness = panel.getByRole('switch', { name: 'Normalize', exact: true });
    await expect(normalizeBetweenness).toHaveAttribute('role', 'switch');
    await output().fill('betweenness_test');
    await runButton(panel).click();

    // One method is shown at a time: each status is read with its method shown. 0.12: "Done"; now "Wrote …".
    for (const label of ['Degree', 'Strength', 'Local clustering', 'Eigenvector centrality', 'Betweenness centrality']) {
      await showMethod(panel, label);
      await expect(runStatus(panel), label).toHaveText(/Wrote|not available/i);
    }
    await expect.poll(() => page.evaluate(() => (
      window.__helios.states?.status?.('metrics', { mode: 'scope' })?.state ?? 'default'
    )), { timeout: 10000 }).not.toBe('default');
    // 0.12: the panel's persistence indicator of `metrics`; now the mark of the group "Result", which covers `metrics.*`.
    await expect(panel.locator('helios-setting-group[data-group="result"] helios-setting-mark').first())
      .not.toHaveAttribute('data-state', 'default');

    const snapshot = await page.evaluate(() => {
      const net = window.__helios?.network;
      let node = 0;
      const values = {
        degree: null,
        strength: null,
        clustering: null,
        eigenvector: null,
        betweenness: null,
      };
      net?.withBufferAccess?.(() => {
        node = net?.nodeIndices?.[0] ?? 0;
        const getValue = (name) => {
          const view = net?.getNodeAttributeBuffer?.(name)?.view;
          if (!view) return null;
          return Number(view[node]);
        };
        values.degree = getValue('degree_test');
        values.strength = getValue('strength_test');
        values.clustering = getValue('clustering_test');
        values.eigenvector = getValue('eigen_test');
        values.betweenness = getValue('betweenness_test');
      }, { nodeIndices: true });
      const hasAttr = (name) => {
        try {
          return Boolean(net?.hasNodeAttribute?.(name) || net?._nodeAttributes?.has?.(name));
        } catch (_) {
          return false;
        }
      };
      return {
        support: {
          degree: typeof net?.measureDegree === 'function',
          strength: typeof net?.measureStrength === 'function',
          clustering: typeof net?.measureLocalClusteringCoefficient === 'function',
          eigenvector: typeof net?.measureEigenvectorCentrality === 'function',
          betweenness: typeof net?.measureBetweennessCentrality === 'function',
        },
        attrs: {
          degree: hasAttr('degree_test'),
          strength: hasAttr('strength_test'),
          clustering: hasAttr('clustering_test'),
          eigenvector: hasAttr('eigen_test'),
          betweenness: hasAttr('betweenness_test'),
        },
        values: {
          degree: values.degree,
          strength: values.strength,
          clustering: values.clustering,
          eigenvector: values.eigenvector,
          betweenness: values.betweenness,
        },
        storage: {
          metricsStatus: window.__helios?.states?.status?.('metrics', { mode: 'scope' }) ?? null,
          lastMetricOutput: window.__helios?.states?.get?.('metrics.lastOutput') ?? null,
        },
      };
    });

    await testInfo.attach('new-metrics-panel-state', {
      body: JSON.stringify({ support, snapshot }, null, 2),
      contentType: 'application/json',
    });

    if (snapshot.support.degree) {
      expect(snapshot.attrs.degree).toBeTruthy();
      expect(Number.isFinite(snapshot.values.degree)).toBeTruthy();
    }
    if (snapshot.support.strength) {
      expect(snapshot.attrs.strength).toBeTruthy();
      expect(Number.isFinite(snapshot.values.strength)).toBeTruthy();
    }
    if (snapshot.support.clustering) {
      expect(snapshot.attrs.clustering).toBeTruthy();
      expect(Number.isFinite(snapshot.values.clustering)).toBeTruthy();
    }
    if (snapshot.support.eigenvector) {
      expect(snapshot.attrs.eigenvector).toBeTruthy();
      expect(Number.isFinite(snapshot.values.eigenvector)).toBeTruthy();
    }
    if (snapshot.support.betweenness) {
      expect(snapshot.attrs.betweenness).toBeTruthy();
      expect(Number.isFinite(snapshot.values.betweenness)).toBeTruthy();
    }
    expect(snapshot.storage.metricsStatus?.state).not.toBe('default');
    expect(snapshot.storage.lastMetricOutput?.attributes?.length ?? 0).toBeGreaterThan(0);
  });
});
