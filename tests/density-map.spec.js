import { test, expect } from '@playwright/test';

async function waitForDiagnostics(page) {
  await page.waitForFunction(() => {
    const diag = window.__HELIOS_DIAGNOSTICS__;
    return diag && (diag.ready || diag.error);
  });
  return page.evaluate(() => window.__HELIOS_DIAGNOSTICS__);
}

function captureBrowserErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error));
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = String(msg.text() ?? '');
    if (text.includes('Failed to load resource') && text.includes('404')) return;
    errors.push(new Error(`console.error: ${text}`));
  });
  return errors;
}

async function ensurePanelVisible(page, panelId) {
  const panel = page.locator(`helios-panel[panel-id="${panelId}"]`).first();
  if (await panel.isVisible()) return panel;

  await page.waitForFunction(() => Boolean(window.__heliosUI));
  await page.evaluate((id) => {
    window.__heliosUI.open(id);
  }, panelId);

  await expect(panel).toBeVisible();
  return panel;
}

// A switch (`role="switch"`) or a choice of a two-way segmented control (`role="radio"`): the "on" side.
async function ensureToggleEnabled(toggle) {
  await expect(toggle).toBeVisible();
  if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
}

// A switch is turned off; for a segmented control the "off" choice is given and checked.
async function ensureToggleDisabled(toggle) {
  await expect(toggle).toBeVisible();
  const role = await toggle.getAttribute('role');
  if (role === 'radio') {
    if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click();
    await expect(toggle).toHaveAttribute('aria-checked', 'true');
    return;
  }
  if ((await toggle.getAttribute('aria-checked')) !== 'false') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
}

// The fold "Sampling & relief" of the Density tab, opened.
async function openSamplingFold(densityTab) {
  const summary = densityTab.getByText('Sampling & relief', { exact: true });
  await expect(summary).toBeVisible();
  if (!(await densityTab.getByRole('combobox', { name: 'Focus' }).isVisible())) await summary.click();
  await expect(densityTab.getByRole('combobox', { name: 'Focus' })).toBeVisible();
}

// The palette picker of the Density tab that is shown now: three palette rows take turns.
function densityPalette(densityTab) {
  return densityTab.getByRole('button', { name: /^Choose palette/ }).filter({ visible: true }).first();
}

async function enableDensityFromPanel(page) {
  const panel = await ensurePanelVisible(page, 'mapping');

  const densityTabButton = panel.getByRole('tab', { name: 'Density', exact: true });
  await densityTabButton.click();

  const enabledRow = panel.getByRole('switch', { name: 'Show density' });
  await expect(enabledRow).toBeVisible();
  await ensureToggleEnabled(enabledRow);

  await expect.poll(
    () => page.evaluate(() => window.__helios?.density?.().enabled === true),
    { timeout: 5000 },
  ).toBe(true);

  return panel;
}

test('constructor forwards density options to the rendering layer', async ({ page }) => {
  await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&nodes=8');
  await waitForDiagnostics(page);
  const config = await page.evaluate(async () => {
    const { Helios } = await import('/src/index.js');
    const network = await window.__helios.network.constructor.create();
    const container = document.body.appendChild(document.createElement('div'));
    container.style.cssText = 'width:200px;height:200px';
    network.addNodes(2);
    const view = new Helios(network, {
      container, renderer: 'webgl', ui: false, layout: { type: 'static' },
      density: { enabled: true, property: 'Uniform', bandwidth: 10, weight: 25, qualityScale: 0.45 },
    });
    try {
      await view.ready;
      return view._densityLayer.config;
    } finally {
      view.destroy();
      container.remove();
    }
  });
  expect(config).toMatchObject({ enabled: true, bandwidth: 10, weightScale: 25, qualityScale: 0.45 });
});

test.describe('density map panel', () => {
  test('exposes density focus interaction filter control', async ({ page }) => {
    const errors = captureBrowserErrors(page);
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&nodes=120&interface=studio&size=1300x800');
    const diagnostics = await waitForDiagnostics(page);
    expect(diagnostics.error ?? null).toBeNull();

    const panel = await enableDensityFromPanel(page);
    const densityTab = panel.getByRole('tabpanel', { name: 'Density' });
    await openSamplingFold(densityTab);
    const focusSelect = densityTab.getByRole('combobox', { name: 'Focus' });
    await expect(focusSelect).toBeVisible();
    // The select's options are named; `auto` is "Auto", `off` is "All active" (file 12, section 2.5).
    await expect(focusSelect).toHaveValue('Auto');

    await focusSelect.selectOption({ label: 'All active' });
    await expect.poll(
      () => page.evaluate(() => window.__helios?.density?.().interactionFilter ?? null),
      { timeout: 5000 },
    ).toBe('off');

    expect(errors).toEqual([]);
  });

  test('applies Map BG only while density is enabled', async ({ page }) => {
    const errors = captureBrowserErrors(page);
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&nodes=120&interface=studio&size=1300x800');
    const diagnostics = await waitForDiagnostics(page);
    expect(diagnostics.error ?? null).toBeNull();
    expect(String(diagnostics.renderer).toLowerCase()).toContain('webgl');

    const panel = await ensurePanelVisible(page, 'mapping');
    await panel.getByRole('tab', { name: 'Density', exact: true }).click();
    const densityTab = panel.getByRole('tabpanel', { name: 'Density' });
    await expect(densityTab).toBeVisible();

    const enabledRow = densityTab.getByRole('switch', { name: 'Show density' });
    const mapBgRow = densityTab.getByRole('radiogroup', { name: 'Background' }).getByRole('radio', { name: 'Match' });
    await expect(enabledRow).toBeVisible();
    // The settings of the layer, "Background" with them, are shown while the density is on (file 12, section 2.5).
    await expect(mapBgRow).toBeHidden();

    const manualBackground = await page.evaluate(() => window.__helios?.clearColor?.() ?? null);
    const isManual = () => page.evaluate((expected) => {
      const current = window.__helios?.clearColor?.() ?? null;
      if (!Array.isArray(current) || !Array.isArray(expected)) return false;
      return (
        Math.abs(Number(current[0] ?? 0) - Number(expected[0] ?? 0)) <= 0.02
        && Math.abs(Number(current[1] ?? 0) - Number(expected[1] ?? 0)) <= 0.02
        && Math.abs(Number(current[2] ?? 0) - Number(expected[2] ?? 0)) <= 0.02
        && Math.abs(Number(current[3] ?? 0) - Number(expected[3] ?? 0)) <= 0.02
      );
    }, manualBackground);
    const isViridis = () => page.evaluate(async () => {
      const { resolveColormap } = await import('/src/colors/colormaps.js');
      const expected = resolveColormap('interpolateViridis')?.interpolate?.(0) ?? [0, 0, 0, 1];
      const actual = window.__helios?.clearColor?.() ?? [0, 0, 0, 1];
      if (!Array.isArray(expected) || !Array.isArray(actual)) return false;
      return (
        Math.abs(Number(expected[0] ?? 0) - Number(actual[0] ?? 0)) <= 0.02
        && Math.abs(Number(expected[1] ?? 0) - Number(actual[1] ?? 0)) <= 0.02
        && Math.abs(Number(expected[2] ?? 0) - Number(actual[2] ?? 0)) <= 0.02
      );
    });

    await ensureToggleEnabled(enabledRow);
    await openSamplingFold(densityTab);
    await expect(mapBgRow).toBeVisible();
    await ensureToggleEnabled(mapBgRow);

    const colormapDisplay = densityPalette(densityTab);
    await expect(colormapDisplay).toBeVisible();
    await colormapDisplay.click();

    const popover = page.getByRole('dialog', { name: 'Choose palette' }).filter({ visible: true }).first();
    await expect(popover).toBeVisible();
    const colormapSearch = popover.getByRole('combobox', { name: 'Find a palette' });
    await expect(colormapSearch).toBeVisible();
    await colormapSearch.fill('viridis');
    await popover.getByRole('option', { name: 'Viridis' }).first().click();

    // Matched while the density is on.
    await expect.poll(isViridis, { timeout: 5000 }).toBe(true);

    // Off: the background from before Match is back, with Match still chosen.
    await ensureToggleDisabled(enabledRow);
    await expect.poll(isManual, { timeout: 5000 }).toBe(true);
    await expect.poll(() => page.evaluate(() => window.__heliosUI.settings.get('mapping.density.matchBackground'))).toBe('match');

    // On again: matched again; off: back again.
    await ensureToggleEnabled(enabledRow);
    await expect.poll(isViridis, { timeout: 5000 }).toBe(true);
    await ensureToggleDisabled(enabledRow);
    await expect.poll(isManual, { timeout: 5000 }).toBe(true);

    expect(errors).toHaveLength(0);
  });

  test('enables density in WebGL renderer', async ({ page }) => {
    const errors = captureBrowserErrors(page);
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&nodes=120&interface=studio&size=1300x800');
    const diagnostics = await waitForDiagnostics(page);
    expect(diagnostics.error ?? null).toBeNull();
    expect(String(diagnostics.renderer).toLowerCase()).toContain('webgl');

    const panel = await enableDensityFromPanel(page);

    const densityTab = panel.getByRole('tabpanel', { name: 'Density' });
    await expect(densityTab).toBeVisible();

    await openSamplingFold(densityTab);
    const resolutionRow = densityTab.getByRole('combobox', { name: 'Resolution' });
    await expect(resolutionRow).toBeVisible();
    // The fifth resolution preset (index 4 of the 0.12 slider) is 1/3.
    await resolutionRow.selectOption({ label: '1/3' });

    await expect.poll(
      () => page.evaluate(() => Number(window.__helios?.density?.().qualityScale ?? 0)),
      { timeout: 5000 },
    ).toBeCloseTo(1 / 3, 3);

    const zoomRow = densityTab.getByRole('radiogroup', { name: 'Bandwidth on zoom' });
    await expect(zoomRow).toBeVisible();
    await ensureToggleEnabled(zoomRow.getByRole('radio', { name: 'Scale' }));
    await expect.poll(
      () => page.evaluate(() => window.__helios?.density?.().scaleWithZoom === true),
      { timeout: 5000 },
    ).toBe(true);

    const scaledBandwidth = await page.evaluate(() => {
      const helios = window.__helios;
      const camera = helios?.renderer?.camera;
      const layer = helios?._densityLayer;
      if (!helios || !camera || !layer) return null;
      camera.setMode?.('2d');
      camera.zoom = 2;
      camera.updateMatrices?.();
      const uniforms = camera.getUniforms?.();
      return layer.resolveSplatBandwidthPx?.(camera, uniforms) ?? null;
    });

    await ensureToggleDisabled(zoomRow.getByRole('radio', { name: 'Fixed' }));
    await expect.poll(
      () => page.evaluate(() => window.__helios?.density?.().scaleWithZoom === false),
      { timeout: 5000 },
    ).toBe(true);
    const fixedBandwidth = await page.evaluate(() => {
      const helios = window.__helios;
      const camera = helios?.renderer?.camera;
      const layer = helios?._densityLayer;
      if (!helios || !camera || !layer) return null;
      camera.setMode?.('2d');
      camera.zoom = 2;
      camera.updateMatrices?.();
      const uniforms = camera.getUniforms?.();
      return layer.resolveSplatBandwidthPx?.(camera, uniforms) ?? null;
    });
    expect(Number.isFinite(scaledBandwidth)).toBe(true);
    expect(Number.isFinite(fixedBandwidth)).toBe(true);
    expect(Number(scaledBandwidth)).toBeGreaterThan(Number(fixedBandwidth) * 1.5);

    const manualBackground = await page.evaluate(() => window.__helios?.clearColor?.() ?? null);

    const autoBgRow = densityTab.getByRole('radiogroup', { name: 'Background' });
    await expect(autoBgRow).toBeVisible();
    await ensureToggleEnabled(autoBgRow.getByRole('radio', { name: 'Match' }));

    const colormapDisplay = densityPalette(densityTab);
    await expect(colormapDisplay).toBeVisible();
    await colormapDisplay.click();

    const popover = page.getByRole('dialog', { name: 'Choose palette' }).filter({ visible: true }).first();
    await expect(popover).toBeVisible();
    const colormapSearch = popover.getByRole('combobox', { name: 'Find a palette' });
    await expect(colormapSearch).toBeVisible();
    await colormapSearch.fill('viridis');
    await popover.getByRole('option', { name: 'Viridis' }).first().click();

    await expect.poll(async () => page.evaluate(async () => {
      const { resolveColormap } = await import('/src/colors/colormaps.js');
      const cfg = window.__helios?.density?.() ?? {};
      if (cfg.colormap !== 'interpolateViridis') return false;
      const expected = resolveColormap('interpolateViridis')?.interpolate?.(0) ?? [0, 0, 0, 1];
      const actual = window.__helios?.clearColor?.() ?? [0, 0, 0, 1];
      if (!Array.isArray(expected) || !Array.isArray(actual)) return false;
      const er = Number(expected[0] ?? 0);
      const eg = Number(expected[1] ?? 0);
      const eb = Number(expected[2] ?? 0);
      const ar = Number(actual[0] ?? 0);
      const ag = Number(actual[1] ?? 0);
      const ab = Number(actual[2] ?? 0);
      return (
        Math.abs(er - ar) <= 0.02
        && Math.abs(eg - ag) <= 0.02
        && Math.abs(eb - ab) <= 0.02
      );
    }), { timeout: 5000 }).toBe(true);

    await ensureToggleDisabled(autoBgRow.getByRole('radio', { name: 'Manual' }));

    await expect.poll(() => page.evaluate((expected) => {
      const current = window.__helios?.clearColor?.() ?? null;
      if (!Array.isArray(current) || !Array.isArray(expected)) return false;
      return (
        Math.abs(Number(current[0] ?? 0) - Number(expected[0] ?? 0)) <= 0.02
        && Math.abs(Number(current[1] ?? 0) - Number(expected[1] ?? 0)) <= 0.02
        && Math.abs(Number(current[2] ?? 0) - Number(expected[2] ?? 0)) <= 0.02
        && Math.abs(Number(current[3] ?? 0) - Number(expected[3] ?? 0)) <= 0.02
      );
    }, manualBackground), { timeout: 5000 }).toBe(true);

    expect(errors).toHaveLength(0);
  });

  test('switches the density panel into log-ratio mode without breaking WebGL rendering', async ({ page }) => {
    const errors = captureBrowserErrors(page);
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&nodes=120&interface=studio&size=1300x800');
    const diagnostics = await waitForDiagnostics(page);
    expect(diagnostics.error ?? null).toBeNull();
    expect(String(diagnostics.renderer).toLowerCase()).toContain('webgl');

    const panel = await enableDensityFromPanel(page);
    const densityTab = panel.getByRole('tabpanel', { name: 'Density' });
    await expect(densityTab).toBeVisible();

    const propertyRow = densityTab.getByRole('combobox', { name: 'Property' });
    await expect(propertyRow).toBeVisible();
    await propertyRow.selectOption({ label: 'Degree' });

    const compareRow = densityTab.getByRole('combobox', { name: 'Compare with' });
    await expect(compareRow).toBeVisible();
    await expect(compareRow.getByRole('option', { name: 'Degree', exact: true })).toHaveCount(0);
    await compareRow.selectOption({ label: 'Uniform' });

    const modeRow = densityTab.getByRole('radiogroup', { name: 'Comparison' });
    await expect(modeRow).toBeVisible();
    await modeRow.getByRole('radio', { name: 'Log ratio' }).click();

    await expect.poll(
      () => page.evaluate(() => {
        const state = window.__helios?.density?.() ?? null;
        return state
          ? {
              comparisonMode: state.comparisonMode,
              diverging: state.diverging,
              valueDomain: state.valueDomain,
            }
          : null;
      }),
      { timeout: 5000 },
    ).toEqual({
      comparisonMode: 'logRatio',
      diverging: true,
      valueDomain: [-3, 3],
    });

    const weightRow = densityTab.getByRole('spinbutton', { name: 'Weight', exact: true });
    const epsilonRow = densityTab.getByRole('spinbutton', { name: 'Epsilon', exact: true });
    const zScoreRow = densityTab.getByRole('switch', { name: 'Z-score' });
    const supportRow = densityTab.getByRole('switch', { name: 'Support correction' });
    // 0.12 dimmed the Weight row (opacity 0.55) in log-ratio mode; the Density tab hides it (file 12, section 2.5).
    await expect(weightRow).toBeHidden();
    await densityTab.getByText('Log ratio settings', { exact: true }).click();
    await expect(epsilonRow).toBeVisible();
    await expect(zScoreRow).toBeVisible();
    await expect(supportRow).toBeVisible();

    await ensureToggleEnabled(zScoreRow);
    await expect.poll(
      () => page.evaluate(() => window.__helios?.density?.().logRatioZScore === true),
      { timeout: 5000 },
    ).toBe(true);
    await ensureToggleDisabled(zScoreRow);
    await expect.poll(
      () => page.evaluate(() => window.__helios?.density?.().logRatioZScore === false),
      { timeout: 5000 },
    ).toBe(true);

    await ensureToggleDisabled(supportRow);
    await expect.poll(
      () => page.evaluate(() => window.__helios?.density?.().logRatioSupportCorrection === false),
      { timeout: 5000 },
    ).toBe(true);
    await ensureToggleEnabled(supportRow);
    await expect.poll(
      () => page.evaluate(() => window.__helios?.density?.().logRatioSupportCorrection === true),
      { timeout: 5000 },
    ).toBe(true);

    await compareRow.selectOption({ label: 'None' });

    await expect.poll(
      () => page.evaluate(() => {
        const state = window.__helios?.density?.() ?? null;
        return state
          ? {
              comparisonMode: state.comparisonMode,
              diverging: state.diverging,
              valueDomain: state.valueDomain,
            }
          : null;
      }),
      { timeout: 5000 },
    ).toEqual({
      comparisonMode: 'difference',
      diverging: false,
      valueDomain: null,
    });

    await expect(modeRow).toBeHidden();
    await expect(weightRow).toBeVisible();
    await expect(epsilonRow).toBeHidden();
    await expect(zScoreRow).toBeHidden();
    await expect(supportRow).toBeHidden();

    expect(errors).toHaveLength(0);
  });

  test('restores the previous difference colormap when leaving log-ratio mode', async ({ page }) => {
    const errors = captureBrowserErrors(page);
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&nodes=120&interface=studio&size=1300x800');
    const diagnostics = await waitForDiagnostics(page);
    expect(diagnostics.error ?? null).toBeNull();

    const panel = await enableDensityFromPanel(page);
    const densityTab = panel.getByRole('tabpanel', { name: 'Density' });
    await expect(densityTab).toBeVisible();

    const propertyRow = densityTab.getByRole('combobox', { name: 'Property' });
    await propertyRow.selectOption({ label: 'Degree' });

    const compareRow = densityTab.getByRole('combobox', { name: 'Compare with' });
    await compareRow.selectOption({ label: 'Uniform' });

    const colormapDisplay = densityPalette(densityTab);
    await colormapDisplay.click();
    let popover = page.getByRole('dialog', { name: 'Choose palette' }).filter({ visible: true }).first();
    await popover.getByRole('combobox', { name: 'Find a palette' }).fill('rdbu');
    await popover.getByRole('option', { name: 'RdBu' }).first().click();

    await expect.poll(() => page.evaluate(() => window.__helios?.density?.().activeColormap ?? null)).toBe('interpolateRdBu');

    const modeRow = densityTab.getByRole('radiogroup', { name: 'Comparison' });
    await modeRow.getByRole('radio', { name: 'Log ratio' }).click();
    await expect.poll(() => page.evaluate(() => window.__helios?.density?.().activeColormap ?? null)).toBe('cmasher:prinsenvlag');

    await colormapDisplay.click();
    popover = page.getByRole('dialog', { name: 'Choose palette' }).filter({ visible: true }).first();
    await popover.getByRole('combobox', { name: 'Find a palette' }).fill('spectral');
    await popover.getByRole('option', { name: 'Spectral' }).first().click();

    await expect.poll(() => page.evaluate(() => window.__helios?.density?.().activeColormap ?? null)).toBe('interpolateSpectral');

    await modeRow.getByRole('radio', { name: 'Difference' }).click();
    await expect.poll(
      () => page.evaluate(() => ({
        activeColormap: window.__helios?.density?.().activeColormap ?? null,
        comparisonMode: window.__helios?._densityLayer?.config?.comparisonMode ?? null,
        valueDomain: window.__helios?.density?.().valueDomain ?? null,
      })),
      { timeout: 5000 },
    ).toEqual({
      activeColormap: 'interpolateRdBu',
      comparisonMode: 'difference',
      valueDomain: null,
    });

    expect(errors).toHaveLength(0);
  });

  test('filters density comparison colormaps to divergent maps inside the picker', async ({ page }) => {
    const errors = captureBrowserErrors(page);
    await page.goto('/tests/fixtures/demo.html?renderer=webgl&layout=none&nodes=120&interface=studio&size=1300x800');
    const diagnostics = await waitForDiagnostics(page);
    expect(diagnostics.error ?? null).toBeNull();

    const panel = await enableDensityFromPanel(page);
    const densityTab = panel.getByRole('tabpanel', { name: 'Density' });
    await expect(densityTab).toBeVisible();

    const propertyRow = densityTab.getByRole('combobox', { name: 'Property' });
    await propertyRow.selectOption({ label: 'Degree' });

    const compareRow = densityTab.getByRole('combobox', { name: 'Compare with' });
    await compareRow.selectOption({ label: 'Uniform' });

    // The switch "Diverging palettes" (fold "Sampling & relief", file 12 section 2.5) decides which palettes the
    // picker lists: a comparison turns it on, and the picker then lists only diverging palettes.
    await openSamplingFold(densityTab);
    const divergentFilter = densityTab.getByRole('switch', { name: 'Diverging palettes' });
    await expect(divergentFilter).toBeVisible();
    await expect(divergentFilter).toHaveAttribute('aria-checked', 'true');

    let colormapDisplay = densityPalette(densityTab);
    await colormapDisplay.click();
    let popover = page.getByRole('dialog', { name: 'Choose palette' }).filter({ visible: true }).first();
    await expect(popover).toBeVisible();
    await popover.getByRole('combobox', { name: 'Find a palette' }).fill('viridis');
    await expect(popover.getByRole('status').filter({ hasText: 'No matching palettes' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(popover).toBeHidden();

    // Off: the picker lists the other palettes.
    await divergentFilter.click();
    await expect(divergentFilter).toHaveAttribute('aria-checked', 'false');
    colormapDisplay = densityPalette(densityTab);
    await colormapDisplay.click();
    popover = page.getByRole('dialog', { name: 'Choose palette' }).filter({ visible: true }).first();
    await expect(popover).toBeVisible();
    await popover.getByRole('combobox', { name: 'Find a palette' }).fill('viridis');
    await expect(popover.getByRole('option', { name: 'Viridis' }).first()).toBeVisible();

    expect(errors).toHaveLength(0);
  });

  test('enables density in WebGPU renderer @webgpu', async ({ page }) => {
    const errors = captureBrowserErrors(page);
    await page.goto('/tests/fixtures/demo.html?renderer=webgpu&layout=none&nodes=120&interface=studio&size=1300x800');
    const diagnostics = await waitForDiagnostics(page);
    expect(diagnostics.error ?? null).toBeNull();
    const renderer = String(diagnostics.renderer).toLowerCase();
    expect(renderer).toContain('webgpu');

    const panel = await enableDensityFromPanel(page);
    const densityTab = panel.getByRole('tabpanel', { name: 'Density' });
    await expect(densityTab).toBeVisible();

    const propertyRow = densityTab.getByRole('combobox', { name: 'Property' });
    await expect(propertyRow).toBeVisible();
    await propertyRow.selectOption({ label: 'Degree' });

    const compareRow = densityTab.getByRole('combobox', { name: 'Compare with' });
    await expect(compareRow).toBeVisible();
    await expect(compareRow.getByRole('option', { name: 'Degree', exact: true })).toHaveCount(0);
    await compareRow.selectOption({ label: 'Uniform' });

    const modeRow = densityTab.getByRole('radiogroup', { name: 'Comparison' });
    await expect(modeRow).toBeVisible();
    await modeRow.getByRole('radio', { name: 'Log ratio' }).click();

    await expect.poll(
      () => page.evaluate(() => {
        const state = window.__helios?.density?.() ?? null;
        return state
          ? {
              comparisonMode: state.comparisonMode,
              diverging: state.diverging,
              valueDomain: state.valueDomain,
            }
          : null;
      }),
      { timeout: 5000 },
    ).toEqual({
      comparisonMode: 'logRatio',
      diverging: true,
      valueDomain: [-3, 3],
    });

    expect(errors).toHaveLength(0);
  });
});
