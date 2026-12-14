import { test, expect } from '@playwright/test';
import { PNG } from 'pngjs';

async function waitForHelios(page) {
  await page.waitForFunction(() => Boolean(window.__helios && window.__helios.ready));
  await page.waitForFunction(() => Boolean(window.__heliosUI));
}

// A panel of the workspace by its heading: "Scene & effects", "Mapping & style", "Layout", "Legends", "Camera"…
function panelByTitle(page, title) {
  return page.locator('helios-panel').filter({
    has: page.getByRole('heading', { name: title, exact: true }),
  }).first();
}

// Opens a panel (or a section as a panel) of the workspace, with `options` as `ui.open` takes them, and returns it.
// A name of the design preview (`debug`) opens a panel of another id (`workspace`): the panel opened is returned.
async function openPanel(page, id, options = {}) {
  await page.evaluate(([id, options]) => { window.__heliosUI.open(id, options); }, [id, options]);
  // An earlier name opens the panel that took its place (`debug` is the Workspace panel), which is drawn in the next
  // frame when it was not open: its id is read once it is there.
  const found = await page.waitForFunction((id) => window.__heliosUI.panel(id)?.getAttribute('panel-id') ?? null, id);
  const panel = page.locator(`helios-panel[panel-id="${await found.jsonValue()}"]`).first();
  await expect(panel).toBeVisible();
  return panel;
}

// The settings row whose label is `title`.
function rowByTitle(scope, title) {
  return scope.locator(`:is(helios-setting, helios-setting-row)[label="${title}"]`).first();
}

// The setting mark of a state key.
function indicatorByPath(scope, path) {
  return scope.locator(`helios-setting-mark[key="${path}"]`).first();
}

async function visibleDirtyMarkers(scope) {
  return scope.locator('helios-setting-mark').evaluateAll((els) => (
    els
      .filter((el) => {
        const rect = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        return rect.width > 0
          && rect.height > 0
          && style.display !== 'none'
          && style.visibility !== 'hidden'
          && Number(style.opacity) !== 0
          && el.state !== 'default';
      })
      .map((el) => ({
        path: el.key || null,
        state: el.state ?? null,
        row: el.closest('helios-setting-row,helios-setting-group,helios-panel')?.textContent?.trim() ?? '',
      }))
  ));
}

// The Dimension switch of the Scene & effects panel ("Dimension, 3D"): on is 3D. 0.12 had two radios, 2D and 3D.
async function chooseDimension(dimensionControl, mode) {
  const on = mode === '3d';
  if (((await dimensionControl.getAttribute('aria-checked')) === 'true') !== on) await dimensionControl.click();
}

async function enableToggle(locator) {
  const toggle = locator.first();
  await expect(toggle).toBeVisible();
  const tag = await toggle.evaluate((el) => el.tagName.toLowerCase());
  if (tag === 'input') {
    if (!(await toggle.isChecked())) await toggle.check();
    return;
  }
  if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
}

async function disableToggle(locator) {
  const toggle = locator.first();
  await expect(toggle).toBeVisible();
  const tag = await toggle.evaluate((el) => el.tagName.toLowerCase());
  if (tag === 'input') {
    if (await toggle.isChecked()) await toggle.uncheck();
    return;
  }
  if ((await toggle.getAttribute('aria-checked')) !== 'false') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
}

function parseScreenshot(buffer) {
  return new Promise((resolve, reject) => {
    const png = new PNG();
    png.parse(buffer, (error, data) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(data);
    });
  });
}

async function countNonBackgroundPixels(page) {
  const screenshot = await page.screenshot({ fullPage: false });
  const png = await parseScreenshot(screenshot);
  let nonBackground = 0;
  for (let i = 0; i < png.data.length; i += 4) {
    if (png.data[i] > 10 || png.data[i + 1] > 10 || png.data[i + 2] > 10) nonBackground += 1;
  }
  return nonBackground;
}

async function countCanvasBrightPixels(page, threshold = 20) {
  const screenshot = await page.locator('canvas.helios-layer-canvas3d').first().screenshot();
  const png = await parseScreenshot(screenshot);
  let bright = 0;
  for (let i = 0; i < png.data.length; i += 4) {
    if (png.data[i + 3] > 0 && (png.data[i] > threshold || png.data[i + 1] > threshold || png.data[i + 2] > threshold)) {
      bright += 1;
    }
  }
  return bright;
}

async function hideOverlayChrome(page) {
  await page.evaluate(() => {
    document
      .querySelectorAll('helios-navigation-rail, helios-dock, helios-panel, helios-canvas-toolbar, helios-status-bar, helios-notice, .helios-quick-controls')
      .forEach((el) => {
        el.style.display = 'none';
      });
  });
}

test.describe('scene panel: tabs and appearance controls', () => {
  test('persistence markers track exact setting defaults and reset without marking sibling rows', async ({ page }) => {
    const workspaceId = `marker-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=120&session=1&workspaceId=${workspaceId}&interface=studio&documents=0`);
    await waitForHelios(page);

    const scenePanel = await openPanel(page, 'scene');
    await expect(scenePanel).toBeVisible();
    await expect(scenePanel.getByRole('tab').locator('helios-setting-mark')).toHaveCount(0);
    const dimensionRow = rowByTitle(scenePanel, 'Dimension');
    const dimensionIndicator = indicatorByPath(scenePanel, 'scene.dimension');
    const themeIndicator = indicatorByPath(scenePanel, 'ui.theme');
    const backgroundIndicator = indicatorByPath(scenePanel, 'behaviors.appearance.background');

    await expect(themeIndicator).toHaveJSProperty('state', 'default');
    await expect(themeIndicator).toBeHidden();
    await expect(dimensionIndicator).toHaveJSProperty('state', 'default');
    await expect(dimensionIndicator).toBeHidden();
    await expect(backgroundIndicator).toHaveJSProperty('state', 'default');
    await expect(backgroundIndicator).toBeHidden();
    // Node and edge scale are in Mapping & style: Nodes and Edges.
    const mappingPanel = await openPanel(page, 'mapping', { tab: 'edges' });
    await expect(indicatorByPath(mappingPanel, 'behaviors.appearance.edgeWidthScale')).toHaveJSProperty('state', 'default');
    await expect(indicatorByPath(mappingPanel, 'behaviors.appearance.edgeOpacityScale')).toHaveJSProperty('state', 'default');

    for (const [tab, title] of [['Nodes', 'Size'], ['Nodes', 'Opacity'], ['Nodes', 'Outline scale'], ['Edges', 'Width scale'], ['Edges', 'Opacity scale']]) {
      await mappingPanel.getByRole('tab', { name: tab, exact: true }).click();
      // The outline scale and the edge scales are in folds that start closed.
      if (title === 'Outline scale') await mappingPanel.getByText('Outline & base values', { exact: true }).click();
      if (title === 'Width scale') await mappingPanel.getByText('Arrowheads & stroke', { exact: true }).click();
      await expect(rowByTitle(mappingPanel, title).getByRole('spinbutton').first()).not.toHaveValue('');
    }
    await openPanel(page, 'scene');

    const mismatchedMarkers = await scenePanel.locator('helios-setting-mark[key]').evaluateAll((els) => (
      els
        .filter((el) => {
          const rect = el.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0;
        })
        .map((el) => ({
          path: el.key,
          state: el.state,
          expected: window.__helios?.states?.status?.(el.key, {
            scope: el.dataset.scope,
            mode: el.dataset.mode,
          })?.state ?? 'default',
        }))
        .filter((entry) => entry.state !== entry.expected)
    ));
    expect(mismatchedMarkers).toEqual([]);

    const dimensionControl = dimensionRow.getByRole('switch', { name: /^Dimension/ });
    await chooseDimension(dimensionControl, '3d');
    await expect.poll(() => page.evaluate(() => window.__helios.mode())).toBe('3d');
    await expect(dimensionIndicator).toHaveJSProperty('state', 'changed');
    await expect(dimensionIndicator).toBeVisible();
    await expect(backgroundIndicator).toHaveJSProperty('state', 'default');

    await chooseDimension(dimensionControl, '2d');
    await expect.poll(() => page.evaluate(() => window.__helios.mode())).toBe('2d');
    await expect(dimensionIndicator).toHaveJSProperty('state', 'changed');
    await expect(dimensionIndicator).toBeVisible();
    await expect(backgroundIndicator).toHaveJSProperty('state', 'default');

    await chooseDimension(dimensionControl, '3d');
    await expect.poll(() => page.evaluate(() => window.__helios.mode())).toBe('3d');
    await expect(dimensionIndicator).toHaveJSProperty('state', 'changed');
    await expect(backgroundIndicator).toHaveJSProperty('state', 'default');

    const colors = await dimensionIndicator.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        backgroundColor: style.backgroundColor,
        borderColor: style.borderColor,
      };
    });
    expect(colors.backgroundColor).not.toContain('22, 163, 74');
    expect(colors.borderColor).not.toContain('245, 158, 11');

    // A press on the mark opens a menu whose item "Reset to default" restores the default, as in 0.12.
    await dimensionIndicator.click();
    await page.getByRole('menu').getByRole('menuitem', { name: 'Reset to default' }).click();
    await expect.poll(() => page.evaluate(() => window.__helios.mode())).toBe('2d');
    await expect(dimensionIndicator).toHaveJSProperty('state', 'default');
    await expect(backgroundIndicator).toHaveJSProperty('state', 'default');

    // 0.12 checked the markup of its Data panel's sync row here (the order and classes of its children). Without a
    // document model the switch is in the group Session of the Workspace view.
    await page.getByRole('button', { name: 'Workspace', exact: true }).click();
    const syncRow = page.locator('helios-workspace');
    const autoSyncToggle = syncRow.getByRole('switch', { name: 'Auto sync network persistence' });
    await expect(autoSyncToggle).toHaveAttribute('aria-checked', 'true');
    await autoSyncToggle.click();
    await expect(autoSyncToggle).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => page.evaluate(() => window.__helios.states.get('network.persistence.autosave'))).toBe(false);
    await autoSyncToggle.click();
    await expect(autoSyncToggle).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => page.evaluate(() => window.__helios.states.get('network.persistence.autosave'))).toBe(true);
  });

  test('network autosync URL flag initializes the Data sync row toggle', async ({ page }) => {
    const workspaceId = `autosync-off-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=120&session=1&workspaceId=${workspaceId}&networkAutosave=0&interface=studio&documents=0`);
    await waitForHelios(page);
    await page.getByRole('button', { name: 'Workspace', exact: true }).click();
    const dataPanel = page.locator('helios-workspace');
    const autoSyncToggle = dataPanel.getByRole('switch', {
      name: 'Auto sync network persistence',
    });
    await expect(autoSyncToggle).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => page.evaluate(() => window.__helios.states.get('network.persistence.autosave'))).toBe(false);
  });

  test('oversized position autosync disables the Data auto sync toggle and reports unsynced positions', async ({ page }) => {
    const workspaceId = `autosync-size-limit-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=120&session=1&workspaceId=${workspaceId}&restoreNetwork=0&interface=studio&documents=0`);
    await waitForHelios(page);
    await page.getByRole('button', { name: 'Workspace', exact: true }).click();
    const dataPanel = page.locator('helios-workspace');
    const syncRow = dataPanel;
    const status = syncRow.getByRole('status').filter({ hasText: 'Unsynced positions' });
    const autoSyncToggle = syncRow.getByRole('switch', {
      name: 'Auto sync network persistence',
    });

    await page.evaluate(async () => {
      const helios = window.__helios;
      await helios.storage.sync({
        includeNetwork: true,
        captureThumbnail: false,
        retention: { enabled: false },
      });
      helios.storage.configureSession?.({
        autosyncPayloadLimits: {
          positionMaxBytes: 1,
          networkMaxNodes: 1000,
        },
      });
      helios.storage.markPositionsDirty('test-oversized-positions');
    });

    await expect(autoSyncToggle).toBeDisabled();
    await expect(autoSyncToggle).toHaveAttribute('aria-checked', 'false');
    await expect(autoSyncToggle).toHaveAttribute('title', /Position autosync is disabled/);
    await expect(status).toHaveText('Unsynced positions');
    await expect.poll(() => page.evaluate(() => ({
      dirty: window.__helios.storage.status().networkData.dirty,
      positionsDirty: window.__helios.storage.status().networkData.positionsDirty,
      autosyncDisabled: window.__helios.storage.status().networkData.autosyncDisabled,
      autosave: window.__helios.states.get('network.persistence.autosave'),
    }))).toMatchObject({
      dirty: true,
      positionsDirty: true,
      autosyncDisabled: true,
      autosave: false,
    });
  });

  test('node size scale zero renders nodes with zero radius instead of a hidden size floor', async ({ page }) => {
    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=120&session=0&restoreNetwork=0&interface=studio');
    await waitForHelios(page);
    await hideOverlayChrome(page);

    await page.evaluate(async () => {
      const helios = window.__helios;
      helios.background?.([0, 0, 0, 1]);
      helios.edgeOpacityScale?.(0);
      helios.edgeWidthScale?.(0);
      helios.nodeSizeBase?.(0);
      helios.nodeOutlineWidthBase?.(0);
      helios.nodeOutlineWidthScale?.(0);
      helios.nodeOpacityScale?.(1);
      helios.nodeSizeScale?.(4);
      helios.requestRender?.('test-node-size-visible');
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await expect.poll(() => page.evaluate(() => window.__helios.renderer?.graphLayer?.edgeWidthScale ?? null)).toBe(0);
    await expect.poll(() => page.evaluate(() => window.__helios.renderer?.graphLayer?.edgeOpacityScale ?? null)).toBe(0);
    const visiblePixels = await countCanvasBrightPixels(page);
    expect(visiblePixels).toBeGreaterThan(100);

    await page.evaluate(async () => {
      const helios = window.__helios;
      helios.states.set('appearance.nodeStyle.sizeScale', 0, {
        source: 'ui',
        reason: 'test-zero-node-size',
        journal: false,
      });
      helios.requestRender?.('test-node-size-zero');
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    await expect.poll(() => page.evaluate(() => window.__helios.nodeSizeScale())).toBe(0);
    await expect.poll(() => page.evaluate(() => window.__helios.renderer?.graphLayer?.nodeSizeScale ?? null)).toBe(0);
    const zeroPixels = await countCanvasBrightPixels(page);
    expect(zeroPixels).toBeLessThan(5000);
    expect(zeroPixels).toBeLessThan(visiblePixels * 0.01);
  });

  test('restored persisted dimension remains marked as changed from defaults', async ({ page }) => {
    const sessionId = `dimension-restore-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const workspaceId = `dimension-restore-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const url = `/?renderer=webgl&layout=none&mode=2d&nodes=120&session=1&sessionId=${sessionId}&restoreNetwork=1&workspaceId=${workspaceId}&maxSessionBytes=0&interface=studio`;
    await page.goto(url);
    await waitForHelios(page);

    const scenePanel = await openPanel(page, 'scene');
    const dimensionRow = rowByTitle(scenePanel, 'Dimension');
    const dimensionIndicator = indicatorByPath(scenePanel, 'scene.dimension');
    const dimensionControl = dimensionRow.getByRole('switch', { name: /^Dimension/ });
    await chooseDimension(dimensionControl, '3d');
    await expect.poll(() => page.evaluate(() => window.__helios.mode())).toBe('3d');
    await expect(dimensionIndicator).toHaveJSProperty('state', 'changed');
    await page.evaluate(async () => {
      await window.__helios.storage.flush({
        includeNetwork: true,
        network: { format: 'zxnet' },
        snapshotLayoutRuntime: true,
      });
    });

    await page.goto('/tests/fixtures/blank.html');
    await page.goto(url);
    await waitForHelios(page);

    const restoredScenePanel = await openPanel(page, 'scene');
    const restoredIndicator = indicatorByPath(restoredScenePanel, 'scene.dimension');
    await expect.poll(() => page.evaluate(() => window.__helios.mode()), { timeout: 15000 }).toBe('3d');
    await expect(restoredIndicator).toHaveJSProperty('state', 'changed');
    await expect.poll(() => page.evaluate(() => window.__helios.states.status('scene.dimension').state))
      .toBe('changed');
  });

  test('restoring node size does not create unrelated layout position markers', async ({ page }) => {
    const sessionId = `node-size-layout-clean-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const workspaceId = `node-size-layout-clean-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const url = `/?renderer=webgl&layout=none&mode=2d&nodes=120&session=1&sessionId=${sessionId}&restoreNetwork=1&workspaceId=${workspaceId}&maxSessionBytes=0&interface=studio`;
    await page.goto(url);
    await waitForHelios(page);

    await page.evaluate(() => {
      window.__helios.nodeSizeScale(1.5);
    });
    await page.evaluate(async () => {
      await window.__helios.storage.flush({
        includeNetwork: true,
        network: { format: 'zxnet' },
        snapshotLayoutRuntime: true,
      });
    });

    await page.goto('/tests/fixtures/blank.html');
    await page.goto(url);
    await waitForHelios(page);

    // Node size is in Mapping & style: Nodes.
    const scenePanel = await openPanel(page, 'mapping', { tab: 'nodes' });
    await expect(indicatorByPath(scenePanel, 'behaviors.appearance.nodeSizeScale')).toHaveJSProperty('state', 'changed');
    const layoutPanel = await openPanel(page, 'layout');
    await expect(layoutPanel.locator('helios-setting-mark[key="layout.positionAttribute"]')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => window.__helios.states.entry('layout.positionAttribute') == null))
      .toBe(true);
  });

  // 0.12 recorded an override when the value the field already showed was typed again. A control of the new
  // interface writes a value only when it differs from the one it shows, so the default is pinned by setting the
  // value and putting it back: the key then has an override, and the mark stays until it is pressed (18, "What a
  // mark shows").
  test('node size put back at its default by hand stays marked until explicit reset', async ({ page }) => {
    const workspaceId = `node-size-default-reset-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=120&session=1&workspaceId=${workspaceId}&restoreNetwork=1&maxSessionBytes=0&interface=studio`);
    await waitForHelios(page);

    // Node size is in Mapping & style: Nodes.
    const scenePanel = await openPanel(page, 'mapping', { tab: 'nodes' });
    const nodeSizeRow = rowByTitle(scenePanel, 'Size');
    const nodeSizeInput = nodeSizeRow.getByRole('spinbutton', { name: 'Size', exact: true });
    const nodeSizeIndicator = indicatorByPath(scenePanel, 'behaviors.appearance.nodeSizeScale');
    await expect(nodeSizeIndicator).toHaveJSProperty('state', 'default');

    // Typing the value the field shows writes nothing: no override, no mark.
    await nodeSizeInput.fill('1');
    await nodeSizeInput.press('Enter');
    await expect(nodeSizeInput).toHaveValue('1');
    await expect(nodeSizeIndicator).toHaveJSProperty('state', 'default');

    await nodeSizeInput.fill('2');
    await nodeSizeInput.press('Enter');
    await expect(nodeSizeIndicator).toHaveJSProperty('state', 'changed');
    await nodeSizeInput.fill('1');
    await nodeSizeInput.press('Enter');

    // The field shows the value as typed, without the 0.12 field's three decimals ('1.000').
    await expect(nodeSizeInput).toHaveValue('1');
    await expect(nodeSizeIndicator).toHaveJSProperty('state', 'changed');
    await expect.poll(() => page.evaluate(() => (
      window.__helios.states.status('appearance.nodeStyle.sizeScale').state
    ))).toBe('changed');

    // A press on the mark opens a menu whose item "Reset to default" restores the default, as in 0.12.
    await nodeSizeIndicator.click();
    await page.getByRole('menu').getByRole('menuitem', { name: 'Reset to default' }).click();

    await expect(nodeSizeInput).toHaveValue('1');
    await expect(nodeSizeIndicator).toHaveJSProperty('state', 'default');
    await expect(nodeSizeIndicator).toBeHidden();
    await expect.poll(() => page.evaluate(() => (
      window.__helios.states.status('appearance.nodeStyle.sizeScale').state
    ))).toBe('default');
  });

  test('fresh URL session starts without appearance markers', async ({ page }) => {
    const workspaceId = `fresh-url-marker-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const sessionId = `fresh-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    await page.goto(`/?renderer=webgl&nodes=10000&workspaceId=${workspaceId}&sessionId=${encodeURIComponent(sessionId)}&interface=studio`);
    await waitForHelios(page);
    await page.waitForTimeout(1000);

    const scenePanel = await openPanel(page, 'scene');
    await expect(scenePanel).toBeVisible();
    const visibleAppearanceMarkers = await visibleDirtyMarkers(scenePanel);
    expect(visibleAppearanceMarkers).toEqual([]);
    expect(await page.evaluate(() => window.__helios?.behavior?.interface?.resumePrompt?.() ?? null)).toBeNull();
  });

  test('debug panel is available on request and layout stop/start does not mark appearance', async ({ page }) => {
    const workspaceId = `debug-layout-marker-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const sessionId = `debug-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    await page.goto(`/app/?renderer=webgl&nodes=1000&debugPanel=1&workspaceId=${workspaceId}&sessionId=${encodeURIComponent(sessionId)}&interface=studio`);
    await waitForHelios(page);

    // The 0.12 Debug panel is the History tab of Workspace, with Diagnostics open: `ui.open('debug')`.
    const debugPanel = await openPanel(page, 'debug');
    await expect(debugPanel).toBeVisible();

    const scenePanel = await openPanel(page, 'scene');
    await expect(scenePanel).toBeVisible();
    await expect.poll(() => visibleDirtyMarkers(scenePanel)).toEqual([]);

    await page.evaluate(() => {
      window.__helios.stopLayout?.('test-layout-toggle');
      window.__helios.startLayout?.('test-layout-toggle');
    });

    await expect.poll(() => visibleDirtyMarkers(scenePanel)).toEqual([]);
    const appearanceOverrides = await page.evaluate(() => (
      window.__helios.states
        .overrideKeys()
        .filter((key) => key === 'appearance' || key.startsWith('appearance.') || key.startsWith('behaviors.appearance.'))
    ));
    expect(appearanceOverrides).toEqual([]);
  });

  test('layout parameter persistence markers are registry-driven', async ({ page }) => {
    const workspaceId = `layout-marker-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await page.goto(`/?renderer=webgl&layout=gpuforce&mode=2d&nodes=120&session=1&workspaceId=${workspaceId}&interface=studio`);
    await waitForHelios(page);

    const layoutPanel = await openPanel(page, 'layout');
    await expect(layoutPanel).toBeVisible();
    const gravityIndicator = rowByTitle(layoutPanel, 'Gravity').locator('helios-setting-mark');
    await expect(gravityIndicator).toHaveJSProperty('state', 'default');
    await expect.poll(() => page.evaluate(() => (
      window.__helios.states.status('layout.parameters.kGravity')?.defaultValue
    ))).toBeGreaterThan(0);

    const gravityRow = rowByTitle(layoutPanel, 'Gravity');
    const gravityInput = gravityRow.getByRole('spinbutton', { name: 'Gravity', exact: true });
    await expect(gravityInput).toBeVisible();
    await gravityInput.fill('0.002');
    await gravityInput.press('Enter');

    await expect.poll(() => page.evaluate(() => (
      window.__helios.states.get('layout.parameters.kGravity')
    ))).toBeCloseTo(0.002, 6);
    await expect(gravityIndicator).toHaveJSProperty('state', 'changed');
    const markerMatchesRegistry = await gravityIndicator.evaluate((el) => (
      el.state === window.__helios.states.status(el.key, {
        scope: el.dataset.scope,
        mode: el.dataset.mode,
      })?.state
    ));
    expect(markerMatchesRegistry).toBe(true);
  });

  test('layout panel exposes pause-on-input setting', async ({ page }) => {
    const workspaceId = `layout-pause-input-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    await page.goto(`/?renderer=webgl&layout=gpuforce&mode=2d&nodes=120&session=1&workspaceId=${workspaceId}&interface=studio`);
    await waitForHelios(page);

    const layoutPanel = await openPanel(page, 'layout');
    await expect(layoutPanel).toBeVisible();
    // The row is in the fold "While interacting".
    await layoutPanel.getByText('While interacting', { exact: true }).click();
    const pauseRow = rowByTitle(layoutPanel, 'Pause on input');
    await expect(pauseRow).toBeVisible();
    const pauseToggle = pauseRow.getByRole('switch', { name: 'Pause on input' });
    await expect(pauseToggle).toBeVisible();
    await expect(pauseToggle).toHaveAttribute('aria-checked', 'false');
    await expect.poll(() => page.evaluate(() => (
      window.__helios.states.entry('layout.pauseOnInteraction')?.default
    ))).toBe(false);

    await pauseToggle.click();
    await expect(pauseToggle).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => page.evaluate(() => (
      window.__helios.states.get('layout.pauseOnInteraction')
    ))).toBe(true);
  });

  test('groups controls into Scene tabs and keeps renderer bindings working', async ({ page }) => {
    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=500&interface=studio&documents=0');
    await waitForHelios(page);

    // The 0.12 Data panel is Network data (`data`); opening and saving a network are actions of the rail.
    const dataPanel = await openPanel(page, 'data');
    await expect(dataPanel).toBeVisible();
    await expect(dataPanel.getByText('Nodes', { exact: true }).first()).toBeVisible();
    const rail = page.locator('helios-navigation-rail');
    await expect(rail.getByRole('button', { name: /Open network/ })).toBeVisible();
    await expect(rail.getByRole('button', { name: 'Save network' })).toBeVisible();

    // The 0.12 Metrics panel is Analyze.
    const metricsPanel = await openPanel(page, 'analyze');
    await expect(metricsPanel).toBeVisible();

    const scenePanel = await openPanel(page, 'scene');
    await expect(scenePanel).toBeVisible();

    // 0.12 checked here that its Data, Scene and Metrics panels were stacked without gaps in one dock and that
    // dragging the width handle of one resized all three: the 0.12 dock layout, which the workspace does not have.

    // Scene: Appearance is Scene & effects: Scene; Scene: Labels is Mapping & style: Labels; Scene: Advanced is
    // Scene & effects: Rendering.
    await expect(scenePanel.getByRole('tab', { name: 'Scene', exact: true })).toBeVisible();
    await expect(scenePanel.getByRole('tab', { name: 'Rendering', exact: true })).toBeVisible();

    const appearanceTab = scenePanel.getByRole('tab', { name: 'Scene', exact: true });
    await appearanceTab.click();

    // 0.12 compared the appearance behavior its panel had bound with the engine's; the workspace is bound to the engine.
    const appearanceBindingState = await page.evaluate(() => ({
      sameInstance: window.__heliosUI?.helios === window.__helios,
      blendMode: window.__helios?.behavior?.appearance?.edgeTransparencyMode?.(),
      shadedEnabled: window.__helios?.behavior?.appearance?.shadedEnabled?.(),
    }));
    expect(appearanceBindingState).toEqual({
      sameInstance: true,
      blendMode: 'weighted',
      shadedEnabled: false,
    });

    // 0.12 checked here that its Appearance tab had the groups Nodes, Edges and Shaded in that order. Node and edge
    // scale are in Mapping & style now; the groups of the Scene tab are Canvas, Shading and Ambient occlusion.

    // The theme row is in the Canvas group's fold "Background & theme".
    await scenePanel.getByText('Background & theme', { exact: true }).click();
    await expect(scenePanel.getByText('Interface theme', { exact: true }).first()).toBeVisible();

    const shadedHeader = scenePanel.getByRole('heading', { name: /^Shading/ });
    await expect(shadedHeader).toBeVisible();

    const shadedToggle = scenePanel.getByRole('switch', { name: 'Enable shading' });
    await expect(shadedToggle).toBeVisible();
    await expect(shadedToggle).toHaveAttribute('aria-checked', 'false');

    await shadedToggle.click();
    await expect(shadedToggle).toHaveAttribute('aria-checked', 'true');

    // The rows of the effect are shown while it is on; Shade nodes and Shade edges are in the fold "Material & targets".
    const shadedSubpanel = scenePanel.getByRole('group', { name: 'Shading' });
    await shadedSubpanel.getByText('Material & targets', { exact: true }).click();
    const shadedNodesToggle = shadedSubpanel.getByRole('switch', { name: 'Shade nodes' });
    const shadedEdgesToggle = shadedSubpanel.getByRole('switch', { name: 'Shade edges' });
    await expect(shadedNodesToggle).toBeVisible();
    await expect(shadedEdgesToggle).toBeVisible();
    await expect(shadedNodesToggle).toHaveAttribute('aria-checked', 'true');
    await expect(shadedEdgesToggle).toHaveAttribute('aria-checked', 'false');

    const shadedState = await page.evaluate(() => ({
      enabled: window.__helios.shadedEnabled(),
      nodes: window.__helios.shadedNodes(),
      edges: window.__helios.shadedEdges(),
      behaviorEnabled: window.__helios.behavior.appearance.shadedEnabled(),
    }));
    expect(shadedState).toEqual({
      enabled: true,
      nodes: true,
      edges: false,
      behaviorEnabled: true,
    });

    const shadedLightDirectionBefore = await page.evaluate(() => window.__helios.shadedLightDirection());

    const shadedLightDirectionPad = shadedSubpanel.getByRole('button', { name: 'Set light source direction' });
    const shadedLightX = shadedSubpanel.getByRole('spinbutton', { name: 'Light X' });
    const shadedLightY = shadedSubpanel.getByRole('spinbutton', { name: 'Light Y' });
    const shadedLightZ = shadedSubpanel.getByRole('spinbutton', { name: 'Light Z' });
    await expect(shadedLightDirectionPad).toBeVisible();
    await expect(shadedLightX).toBeVisible();
    await expect(shadedLightY).toBeVisible();
    await expect(shadedLightZ).toBeVisible();
    await shadedLightX.fill('0.25');
    await shadedLightX.press('Enter');

    const shadedLightDirection = await page.evaluate(() => window.__helios.shadedLightDirection());
    expect(shadedLightDirection[0]).not.toBeCloseTo(shadedLightDirectionBefore[0], 3);
    const shadedLightDirectionLength = Math.hypot(
      shadedLightDirection[0],
      shadedLightDirection[1],
      shadedLightDirection[2],
    );
    expect(shadedLightDirectionLength).toBeCloseTo(1, 3);

    await shadedLightDirectionPad.scrollIntoViewIfNeeded();
    const directionBox = await shadedLightDirectionPad.boundingBox();
    expect(directionBox).not.toBeNull();
    await page.mouse.move(directionBox.x + directionBox.width / 2, directionBox.y + directionBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(directionBox.x + directionBox.width * 0.2, directionBox.y + directionBox.height * 0.2, { steps: 4 });
    await page.mouse.up();
    const draggedLightDirection = await page.evaluate(() => window.__helios.shadedLightDirection());
    expect(draggedLightDirection[0]).toBeLessThan(-0.2);
    expect(draggedLightDirection[1]).toBeGreaterThan(0.2);
    expect(Math.hypot(...draggedLightDirection)).toBeCloseTo(1, 3);
    await expect.poll(async () => Number(await shadedLightX.inputValue())).toBeCloseTo(draggedLightDirection[0], 2);
    await expect.poll(async () => Number(await shadedLightY.inputValue())).toBeCloseTo(draggedLightDirection[1], 2);
    await expect.poll(async () => Number(await shadedLightZ.inputValue())).toBeCloseTo(draggedLightDirection[2], 2);

    const shadedDiffuse = shadedSubpanel.getByRole('spinbutton', { name: 'Diffuse intensity' });
    await shadedDiffuse.fill('0.4');
    await shadedDiffuse.press('Enter');
    await expect.poll(async () => page.evaluate(() => window.__helios.shadedDiffuseStrength())).toBeCloseTo(0.4, 3);

    const shadedAmbient = shadedSubpanel.getByRole('spinbutton', { name: 'Ambient intensity' });
    await shadedAmbient.fill('1.6');
    await shadedAmbient.press('Enter');
    await expect.poll(async () => page.evaluate(() => window.__helios.shadedAmbientStrength())).toBeCloseTo(1.6, 3);

    await expect(scenePanel.getByRole('heading', { name: /^Ambient occlusion/ })).toBeVisible();
    await expect(scenePanel.getByRole('switch', { name: 'Enable ambient occlusion' })).toBeVisible();

    // One switch, "Dimension, 3D", in place of the 0.12 radios 2D and 3D: unchecked is 2D.
    const dimensionControl = scenePanel.getByRole('switch', { name: /^Dimension/ });
    const to3DOption = dimensionControl;
    await expect(dimensionControl).toBeVisible();
    await expect(dimensionControl).toHaveAttribute('aria-checked', 'false');
    await chooseDimension(dimensionControl, '3d');
    await expect(to3DOption).toHaveAttribute('aria-checked', 'true');
    const sceneMode3D = await page.evaluate(() => window.__helios.mode());
    expect(sceneMode3D).toBe('3d');

    await page.evaluate(() => window.__helios.setMode('2d'));
    await expect(dimensionControl).toHaveAttribute('aria-checked', 'false');

    // 0.12 checked here that its Nodes group no longer held the Theme row; the Scene tab has no Nodes group.

    // Background color + alpha should update helios renderer clearColor. The colour field's swatch holds a native
    // colour input; the alpha is the row "Background alpha" of the fold "Background & theme".
    // The swatch is named with the colour; the row's mark is "Background: changed from the default".
    const bgSwatch = scenePanel.getByRole('button', { name: /^Background #/ }).first();
    const bgColor = bgSwatch.locator('input[type="color"]');
    const bgAlpha = scenePanel.getByRole('spinbutton', { name: 'Background alpha' });

    await expect(bgSwatch).toBeVisible();
    await expect(bgAlpha).toBeVisible();

    await bgAlpha.fill('0.5');
    await bgAlpha.press('Enter');

    await bgColor.evaluate((el, value) => {
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      // The colour field writes the setting when the native picker closes ('change'); 'input' is a preview.
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, '#ff0000');

    const clearColor = await page.evaluate(() => window.__helios.clearColor());
    expect(clearColor[0]).toBeCloseTo(1, 2);
    expect(clearColor[1]).toBeCloseTo(0, 2);
    expect(clearColor[2]).toBeCloseTo(0, 2);
    expect(clearColor[3]).toBeCloseTo(0.5, 2);

    // Edge transparency mode selector should update graph layer.
    // The row "Blending"; its options are named (`weighted` is "Smooth").
    const edgeMode = scenePanel.getByRole('combobox', { name: 'Blending' });
    await expect(edgeMode).toBeVisible();
    const initialEdgeMode = await page.evaluate(() => window.__helios.renderer?.graphLayer?.edgeTransparencyMode ?? null);
    expect(['weighted', 'alpha']).toContain(initialEdgeMode);
    await expect(edgeMode).toHaveValue({ weighted: 'Smooth', alpha: 'Alpha' }[initialEdgeMode]);
    await edgeMode.selectOption({ label: 'Additive' });

    const mode = await page.evaluate(() => window.__helios.renderer?.graphLayer?.edgeTransparencyMode ?? null);
    expect(mode).toBe('additive');

    // Regression: 'screen' should not throw on selection.
    await edgeMode.selectOption({ label: 'Screen' });
    const screenMode = await page.evaluate(() => window.__helios.renderer?.graphLayer?.edgeTransparencyMode ?? null);
    expect(screenMode).toBe('screen');

    // Adaptive edges are in Scene & effects: Rendering, group "Edge performance".
    await scenePanel.getByRole('tab', { name: 'Rendering', exact: true }).click();
    const adaptiveHeader = scenePanel.getByRole('heading', { name: 'Edge performance' });
    await expect(adaptiveHeader).toBeVisible();

    const adaptiveEnabled = scenePanel.getByRole('switch', { name: 'Adaptive edges' });
    await expect(adaptiveEnabled).toBeVisible();
    await expect(adaptiveEnabled).toHaveAttribute('aria-checked', 'false');

    // The fold "Timing & interaction" is shown while adaptive edges are on: turned on to reach it, off again below.
    await adaptiveEnabled.click();
    await scenePanel.getByText('Timing & interaction', { exact: true }).click();

    const adaptiveThresholdRow = scenePanel.getByRole('spinbutton', { name: 'Slow frame threshold (ms)' });
    await adaptiveThresholdRow.fill('28');
    await adaptiveThresholdRow.press('Enter');

    const adaptiveFramesRow = scenePanel.getByRole('spinbutton', { name: 'Consecutive slow frames' });
    await adaptiveFramesRow.fill('4');
    await adaptiveFramesRow.press('Enter');

    const adaptiveRetryRow = scenePanel.getByRole('spinbutton', { name: 'Probe interval (ms)' });
    await adaptiveRetryRow.fill('1400');
    await adaptiveRetryRow.press('Enter');

    const adaptiveIdleRow = scenePanel.getByRole('spinbutton', { name: 'Interaction hold (ms)' });
    await adaptiveIdleRow.fill('180');
    await adaptiveIdleRow.press('Enter');

    await adaptiveEnabled.click();
    await expect(adaptiveEnabled).toHaveAttribute('aria-checked', 'false');

    const adaptiveConfig = await page.evaluate(() => window.__helios.edgeAdaptiveQuality());
    expect(adaptiveConfig.enabled).toBe(false);
    expect(adaptiveConfig.slowFrameThresholdMs).toBe(28);
    expect(adaptiveConfig.slowFrameConsecutiveFrames).toBe(4);
    expect(adaptiveConfig.probeIntervalMs).toBe(1400);
    expect(adaptiveConfig.interactionHoldMs).toBe(180);

    // Scene: Labels is Mapping & style: Labels.
    const labelsPanel = await openPanel(page, 'mapping');
    const labelsTab = labelsPanel.getByRole('tab', { name: 'Labels', exact: true });
    await labelsTab.click();

    // The 0.12 select "Label Mode" is the segmented control "Visibility".
    const labelModeSelect = labelsPanel.getByRole('radiogroup', { name: 'Visibility' });
    await labelModeSelect.getByRole('radio', { name: 'Auto labels' }).click();
    const labelsAuto = await page.evaluate(() => {
      const labels = window.__helios.behavior.labels;
      return {
        mode: labels.mode(),
      };
    });
    expect(labelsAuto).toEqual({
      mode: 'auto',
    });

    await labelModeSelect.getByRole('radio', { name: 'Selected only' }).click();
    expect(await page.evaluate(() => window.__helios.behavior.labels.mode())).toBe('selected-only');
    await expect(labelsPanel.getByText('Use Available Space', { exact: true })).toHaveCount(0);

    // The budget rows are in the fold "Visibility budget".
    await labelsPanel.getByText('Visibility budget', { exact: true }).click();
    const maxLabelsRow = rowByTitle(labelsPanel, 'Maximum labels');
    const maxLabelsInput = maxLabelsRow.getByRole('spinbutton', { name: 'Maximum labels' });
    await maxLabelsInput.fill('18');
    await maxLabelsInput.press('Enter');
    const maxLabels = await page.evaluate(() => window.__helios.behavior.labels.maxVisible());
    expect(maxLabels).toBe(18);

    const minScreenRadiusRow = rowByTitle(labelsPanel, 'Minimum screen radius');
    await expect(minScreenRadiusRow).toBeVisible();
    const minScreenRadiusInput = minScreenRadiusRow.getByRole('spinbutton', { name: 'Minimum screen radius' });
    await minScreenRadiusInput.fill('3.5');
    await minScreenRadiusInput.press('Enter');
    expect(await page.evaluate(() => window.__helios.behavior.labels.minScreenRadius())).toBe(3.5);

    const labelStability = labelsPanel.getByRole('combobox', { name: 'Stability' });
    const labelResponsiveness = labelsPanel.getByRole('combobox', { name: 'Responsiveness' });
    await labelStability.selectOption({ label: 'Stable' });
    await labelResponsiveness.selectOption({ label: 'Responsive' });
    const labelPolicy = await page.evaluate(() => ({
      stability: window.__helios.behavior.labels.stability(),
      responsiveness: window.__helios.behavior.labels.responsiveness(),
    }));
    expect(labelPolicy).toEqual({ stability: 'stable', responsiveness: 'responsive' });

    // The text rows are in the fold "Typography & placement".
    await labelsPanel.getByText('Typography & placement', { exact: true }).click();
    const labelPixelOffsetRow = rowByTitle(labelsPanel, 'Offset');
    await expect(labelPixelOffsetRow).toBeVisible();
    const labelPixelOffsetInput = labelPixelOffsetRow.getByRole('spinbutton', { name: 'Offset' });
    await labelPixelOffsetInput.fill('9');
    await labelPixelOffsetInput.press('Enter');
    const labelPixelOffset = await page.evaluate(() => window.__helios.behavior.labels.offsetPx());
    expect(labelPixelOffset).toBe(9);

    const labelMaxCharsRow = rowByTitle(labelsPanel, 'Maximum characters');
    await expect(labelMaxCharsRow).toBeVisible();
    const labelMaxCharsInput = labelMaxCharsRow.getByRole('spinbutton', { name: 'Maximum characters' });
    await labelMaxCharsInput.fill('12');
    await labelMaxCharsInput.press('Enter');
    const labelMaxChars = await page.evaluate(() => window.__helios.behavior.labels.maxChars());
    expect(labelMaxChars).toBe(12);

    const labelMaxRowsRow = rowByTitle(labelsPanel, 'Maximum lines');
    await expect(labelMaxRowsRow).toBeVisible();
    const labelMaxRowsInput = labelMaxRowsRow.getByRole('spinbutton', { name: 'Maximum lines' });
    await labelMaxRowsInput.fill('3');
    await labelMaxRowsInput.press('Enter');
    const labelMaxRows = await page.evaluate(() => window.__helios.behavior.labels.maxRows());
    expect(labelMaxRows).toBe(3);

    // The select "Text source": "Auto" (no source) and "Node ID" (0.12: the values '' and '$index').
    const labelSource = labelsPanel.getByRole('combobox', { name: 'Text source' });
    await expect(labelSource).toBeVisible();
    const sourceValues = await labelSource.locator('option').evaluateAll((opts) => opts.map((opt) => opt.textContent));
    expect(sourceValues).toContain('Auto');
    expect(sourceValues).toContain('Node ID');
    await labelSource.selectOption({ label: 'Node ID' });
    const labelSourceValue = await page.evaluate(() => window.__helios.behavior.labels.source());
    expect(labelSourceValue).toBe('$id');

    const labelFontFamily = labelsPanel.getByRole('textbox', { name: 'Font family' });
    await expect(labelFontFamily).toBeVisible();
    await labelFontFamily.fill('Menlo, monospace');
    await labelFontFamily.press('Enter');
    const fontFamily = await page.evaluate(() => window.__helios.behavior.labels.fontFamily());
    expect(fontFamily).toContain('Menlo');

    // The colour field's swatch holds a native colour input; the alpha is the row "Text alpha".
    const labelFillSwatch = labelsPanel.getByRole('button', { name: /^Text color #/ }).first();
    const labelFill = labelFillSwatch.locator('input[type="color"]');
    const labelFillAlpha = labelsPanel.getByRole('spinbutton', { name: 'Text alpha' });
    await expect(labelFillSwatch).toBeVisible();
    await expect(labelFillAlpha).toBeVisible();
    await labelFillAlpha.fill('0.75');
    await labelFillAlpha.press('Enter');
    await labelFill.evaluate((el, value) => {
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, '#00ff00');
    const labelFillValue = await page.evaluate(() => String(window.__helios.behavior.labels.fill()));
    expect(labelFillValue.toLowerCase()).toContain('#00ff00');

    // Scene: Advanced is Scene & effects: Rendering.
    await openPanel(page, 'scene');
    const advancedTab = scenePanel.getByRole('tab', { name: 'Rendering', exact: true });
    await advancedTab.click();

    const nodeBlendToggle = scenePanel.getByRole('switch', { name: 'Blend nodes' });
    await enableToggle(nodeBlendToggle);
    const nodeBlendValue = await page.evaluate(() => window.__helios.renderer?.graphLayer?.nodeBlendWithEdges ?? null);
    expect(nodeBlendValue).toBe(true);

    const edgeDepthToggle = scenePanel.getByRole('switch', { name: 'Edge depth write' });
    await enableToggle(edgeDepthToggle);
    const edgeDepthValue = await page.evaluate(() => window.__helios.renderer?.graphLayer?.edgeDepthWrite ?? null);
    expect(edgeDepthValue).toBe(true);

    const edgeWidthClampToggle = scenePanel.getByRole('switch', { name: 'Clamp edge widths' });
    await expect(edgeWidthClampToggle).toHaveAttribute('aria-checked', 'true');
    await disableToggle(edgeWidthClampToggle);
    const edgeWidthClampValue = await page.evaluate(() => window.__helios.renderer?.graphLayer?.edgeWidthClampToNodeDiameter ?? null);
    expect(edgeWidthClampValue).toBe(false);

    const semanticZoomRow = rowByTitle(scenePanel, 'Semantic zoom exponent');
    await expect(semanticZoomRow).toBeVisible();
    const semanticZoomInput = semanticZoomRow.getByRole('spinbutton', { name: 'Semantic zoom exponent' });
    await semanticZoomInput.fill('0.65');
    await semanticZoomInput.press('Enter');
    const semanticZoomExponent = await page.evaluate(() => window.__helios.renderer?.graphLayer?.semanticZoomExponent ?? null);
    expect(semanticZoomExponent).toBeCloseTo(0.65, 3);

    const supersamplingSelect = scenePanel.getByRole('combobox', { name: 'Supersampling' });
    await expect(supersamplingSelect).toBeVisible();

    const initialSampling = await page.evaluate(() => {
      const canvas = document.querySelector('canvas.helios-layer-canvas3d');
      const rect = canvas?.getBoundingClientRect?.();
      return {
        windowDpr: window.devicePixelRatio || 1,
        sizeDpr: window.__helios?.size?.devicePixelRatio ?? null,
        canvasWidth: canvas?.width ?? null,
        cssWidth: rect?.width ?? null,
      };
    });
    expect(initialSampling.sizeDpr).toBeCloseTo(
      initialSampling.windowDpr < 2 ? initialSampling.windowDpr * 2 : initialSampling.windowDpr,
      3,
    );

    await supersamplingSelect.selectOption({ label: 'Off' });
    await page.waitForFunction(() => {
      const base = window.devicePixelRatio || 1;
      return Math.abs((window.__helios?.size?.devicePixelRatio ?? 0) - base) < 1e-6;
    });
    const supersamplingOff = await page.evaluate(() => ({
      sizeDpr: window.__helios?.size?.devicePixelRatio ?? null,
      value: window.__helios?.supersampling?.() ?? null,
    }));
    expect(supersamplingOff.value).toBe('off');
    expect(supersamplingOff.sizeDpr).toBeCloseTo(initialSampling.windowDpr, 3);

    // `2x` is named "2×".
    await supersamplingSelect.selectOption({ label: '2×' });
    await page.waitForFunction(() => {
      const base = window.devicePixelRatio || 1;
      return Math.abs((window.__helios?.size?.devicePixelRatio ?? 0) - (base * 2)) < 1e-6;
    });
    const supersampling2x = await page.evaluate(() => ({
      sizeDpr: window.__helios?.size?.devicePixelRatio ?? null,
      value: window.__helios?.supersampling?.() ?? null,
    }));
    expect(supersampling2x.value).toBe('2x');
    expect(supersampling2x.sizeDpr).toBeCloseTo(initialSampling.windowDpr * 2, 3);
  });

  // 0.12 forwarded a typed 5 and let the legends behavior clamp it. The field of the new interface has the range of
  // its key (0.25 to 3) and writes a value inside it, so the behavior is handed the maximum.
  test('legends panel writes a typed value over the maximum as the maximum', async ({ page }) => {
    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=400&interface=studio&documents=0');
    await waitForHelios(page);

    const legendsPanel = await openPanel(page, 'legends');
    await expect(legendsPanel).toBeVisible();

    await page.evaluate(() => {
      window.__legendPatches = [];
      const behavior = window.__helios?.behavior?.legends;
      const original = behavior.update.bind(behavior);
      behavior.update = function legendsUpdateSpy(options) {
        window.__legendPatches.push(JSON.parse(JSON.stringify(options)));
        return original(options);
      };
    });

    // The row is in the fold "Placement & text".
    await legendsPanel.getByText('Placement & text', { exact: true }).click();
    const scaleRow = rowByTitle(legendsPanel, 'Scale');
    const scaleInput = scaleRow.getByRole('spinbutton', { name: 'Scale', exact: true });
    // The field is a text input with the role spinbutton: its maximum is aria-valuemax (0.12: the max of a number input).
    await expect(scaleInput).toHaveAttribute('aria-valuemax', '3');
    await scaleInput.fill('5');
    await scaleInput.press('Enter');

    await expect(scaleInput).toHaveValue('3');
    await expect.poll(async () => page.evaluate(() => window.__legendPatches.at(-1)?.scale ?? null)).toBe(3);
    await expect.poll(async () => page.evaluate(() => window.__helios.behavior?.legends?.state?.scale ?? null)).toBe(3);
  });

  test('dimension toggle animates into 3D and keeps layout=none scenes visible', async ({ page }) => {
    await page.goto('/?renderer=webgl&layout=none&mode=2d&nodes=400&interface=studio&documents=0');
    await waitForHelios(page);

    const scenePanel = await openPanel(page, 'scene');
    await expect(scenePanel).toBeVisible();
    await scenePanel.getByRole('tab', { name: 'Scene', exact: true }).click();

    // One switch, "Dimension, 3D", in place of the 0.12 radios 2D and 3D: unchecked is 2D.
    const dimensionControl = scenePanel.getByRole('switch', { name: /^Dimension/ });
    const to3DOption = dimensionControl;
    await expect(dimensionControl).toHaveAttribute('aria-checked', 'false');

    const beforePixels = await countNonBackgroundPixels(page);
    expect(beforePixels).toBeGreaterThan(500);

    await chooseDimension(dimensionControl, '3d');
    await expect(to3DOption).toHaveAttribute('aria-checked', 'true');
    await page.waitForTimeout(80);

    const midTransition = await page.evaluate(() => {
      const camera = window.__helios?.renderer?.camera;
      return camera ? {
        mode: camera.mode,
        projection: camera.projection,
        rotation: Array.from(camera.rotation ?? []),
      } : null;
    });
    expect(midTransition?.mode).toBe('3d');
    expect(midTransition?.projection).toBe('perspective');
    expect(midTransition?.rotation?.some((value) => Math.abs(value) > 1e-3)).toBe(true);

    await page.waitForTimeout(450);
    const afterPixels = await countNonBackgroundPixels(page);
    expect(afterPixels).toBeGreaterThan(500);
  });

  test('camera orbit uses axis selector control', async ({ page }) => {
    await page.goto('/?renderer=webgl&layout=none&mode=3d&nodes=400&interface=studio&documents=0');
    await waitForHelios(page);

    // The Camera section of Scene & effects, as a panel, with its fold "3D orbit" open.
    const cameraPanel = await openPanel(page, 'camera', { params: { focus: 'orbit-axis' } });
    await expect(cameraPanel).toBeVisible();

    const orbitHeader = cameraPanel.getByText('3D orbit', { exact: true });
    await expect(orbitHeader).toBeVisible();
    if (!(await cameraPanel.getByRole('switch', { name: 'Orbit', exact: true }).isVisible())) {
      await orbitHeader.click();
    }

    await expect(cameraPanel.getByText('Orbit Tilt')).toHaveCount(0);
    const orbitAxisPad = cameraPanel.getByRole('button', { name: 'Set orbit axis' });
    const orbitAxisX = cameraPanel.getByRole('spinbutton', { name: 'Orbit axis X' });
    const orbitAxisY = cameraPanel.getByRole('spinbutton', { name: 'Orbit axis Y' });
    const orbitAxisZ = cameraPanel.getByRole('spinbutton', { name: 'Orbit axis Z' });
    await expect(orbitAxisPad).toBeVisible();
    await expect(orbitAxisX).toBeVisible();
    await expect(orbitAxisY).toBeVisible();
    await expect(orbitAxisZ).toBeVisible();

    await orbitAxisX.fill('0');
    await orbitAxisX.press('Enter');
    await orbitAxisY.fill('1');
    await orbitAxisY.press('Enter');
    await orbitAxisZ.fill('0');
    await orbitAxisZ.press('Enter');

    const verticalAxisAlignment = await page.evaluate(() => {
      const camera = window.__helios.renderer.camera;
      camera.updateBasis();
      const axis = window.__helios.cameraControls().orbitAxis;
      const up = Array.from(camera.up);
      return axis[0] * up[0] + axis[1] * up[1] + axis[2] * up[2];
    });
    expect(verticalAxisAlignment).toBeGreaterThan(0.98);

    const orbitToggle = cameraPanel.getByRole('switch', { name: 'Orbit', exact: true });
    await page.evaluate(() => {
      window.__helios.cameraControls({ orbitSpeed: 1 });
    });
    const startRight = await page.evaluate(() => {
      const camera = window.__helios.renderer.camera;
      camera.updateBasis();
      return Array.from(camera.right);
    });
    await orbitToggle.click();
    await expect(orbitToggle).toHaveAttribute('aria-checked', 'true');
    await page.waitForFunction((initialRight) => {
      const camera = window.__helios.renderer.camera;
      camera.updateBasis();
      const right = Array.from(camera.right);
      const dot = right[0] * initialRight[0] + right[1] * initialRight[1] + right[2] * initialRight[2];
      return Math.abs(dot) < 0.35;
    }, startRight);
    await page.evaluate(() => {
      window.__helios.cameraControls({ orbitSpeed: 0 });
    });
    await page.waitForTimeout(80);
    await expect.poll(async () => Number(await orbitAxisY.inputValue())).toBeCloseTo(1, 2);

    await orbitAxisX.fill('1');
    await orbitAxisX.press('Enter');
    await orbitAxisY.fill('0');
    await orbitAxisY.press('Enter');
    await orbitAxisZ.fill('0');
    await orbitAxisZ.press('Enter');

    const activeOrbitAxisAlignment = await page.evaluate(() => {
      const camera = window.__helios.renderer.camera;
      camera.updateBasis();
      const axis = window.__helios.cameraControls().orbitAxis;
      const right = Array.from(camera.right);
      return axis[0] * right[0] + axis[1] * right[1] + axis[2] * right[2];
    });
    expect(activeOrbitAxisAlignment).toBeGreaterThan(0.98);

    await orbitAxisX.fill('0');
    await orbitAxisX.press('Enter');
    await orbitAxisY.fill('1');
    await orbitAxisY.press('Enter');
    await orbitAxisZ.fill('0');
    await orbitAxisZ.press('Enter');

    await orbitToggle.click();
    await expect(orbitToggle).toHaveAttribute('aria-checked', 'false');
    await orbitAxisPad.scrollIntoViewIfNeeded();
    const axisBox = await orbitAxisPad.boundingBox();
    expect(axisBox).not.toBeNull();
    await page.mouse.move(axisBox.x + axisBox.width * 0.5, axisBox.y + axisBox.height * 0.9);
    await page.mouse.down();
    await page.mouse.move(axisBox.x + axisBox.width * 0.9, axisBox.y + axisBox.height * 0.5, { steps: 4 });
    await page.mouse.up();

    const draggedViewAxis = await page.evaluate(() => {
      const camera = window.__helios.renderer.camera;
      camera.updateBasis();
      const axis = window.__helios.cameraControls().orbitAxis;
      const right = Array.from(camera.right);
      const up = Array.from(camera.up);
      const forward = Array.from(camera.forward);
      return [
        axis[0] * right[0] + axis[1] * right[1] + axis[2] * right[2],
        axis[0] * up[0] + axis[1] * up[1] + axis[2] * up[2],
        -(axis[0] * forward[0] + axis[1] * forward[1] + axis[2] * forward[2]),
      ];
    });
    expect(draggedViewAxis[0]).toBeLessThan(-0.5);
    expect(draggedViewAxis[2]).toBeLessThan(-0.1);
  });

  test('dimension toggle keeps layout=none scenes visible when going from 3D to 2D', async ({ page }) => {
    await page.goto('/?renderer=webgl&layout=none&mode=3d&nodes=400&interface=studio&documents=0');
    await waitForHelios(page);

    const scenePanel = await openPanel(page, 'scene');
    await expect(scenePanel).toBeVisible();
    await scenePanel.getByRole('tab', { name: 'Scene', exact: true }).click();

    // One switch, "Dimension, 3D", in place of the 0.12 radios 2D and 3D: unchecked is 2D.
    const dimensionControl = scenePanel.getByRole('switch', { name: /^Dimension/ });
    const to3DOption = dimensionControl;
    await expect(to3DOption).toHaveAttribute('aria-checked', 'true');

    await chooseDimension(dimensionControl, '2d');
    await expect(dimensionControl).toHaveAttribute('aria-checked', 'false');
    await page.waitForFunction(() => window.__helios?.renderer?.camera?.mode === '2d');

    const cameraState = await page.evaluate(() => {
      const camera = window.__helios?.renderer?.camera;
      return camera ? { mode: camera.mode, projection: camera.projection } : null;
    });
    expect(cameraState?.mode).toBe('2d');
    expect(cameraState?.projection).toBe('orthographic');

    const pixels = await countNonBackgroundPixels(page);
    expect(pixels).toBeGreaterThan(500);
  });
});
