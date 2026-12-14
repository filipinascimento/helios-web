import { test, expect } from '@playwright/test';
import fs from 'node:fs/promises';

test.describe.configure({ timeout: 90000 });

async function waitForHelios(page) {
  await page.waitForFunction(() => {
    const diag = window.__HELIOS_DIAGNOSTICS__;
    return diag && (diag.ready || diag.error);
  }, null, { timeout: 60000 });
  const diagnostics = await page.evaluate(() => window.__HELIOS_DIAGNOSTICS__);
  if (diagnostics?.error) throw new Error(`fixture failed: ${diagnostics.error}`);
  await page.waitForFunction(async () => {
    const helios = window.__helios;
    if (!helios?.ready) return false;
    await helios.ready;
    return Boolean(window.__heliosUI ?? helios.ui);
  }, null, { timeout: 60000 });
}

async function waitForStoredSessionNetwork(page, sessionId) {
  await expect.poll(() => page.evaluate(async (id) => {
    const stored = await window.__helios.storage.getSession(id);
    return stored?.payload?.networkData?.data?.byteLength
      ?? stored?.payload?.networkData?.data?.length
      ?? 0;
  }, sessionId), { timeout: 10000 }).toBeGreaterThan(100);
}

// The app page builds the workspace interface with `interface=studio`. With a session the studio keeps the sessions
// as its documents; `documents=0` keeps that model out of a test that is about the engine's own session.
const STUDIO = 'interface=studio';
const STUDIO_ENGINE_SESSION = 'interface=studio&documents=0';

function panel(page, id) {
  return page.locator(`helios-panel[panel-id="${id}"]`).first();
}

// Opens a panel through its button in the navigation rail, unless it is open already.
async function openPanel(page, id, railName) {
  const panelLocator = panel(page, id);
  if (!(await panelLocator.isVisible())) {
    await page.locator('helios-navigation-rail').getByRole('button', { name: railName, exact: true }).click();
  }
  await expect(panelLocator).toBeVisible();
  return panelLocator;
}

// The notice that offers the work of an earlier visit (the 0.12 resume prompt).
function resumeNotice(page) {
  return page.locator('helios-notice').filter({ hasText: /Resume (the|a) previous session|Resume previous session from/ }).first();
}

// The status of the group "Session" of the Workspace panel: without the document model it is the sync text of the
// 0.12 Data panel; "Synced" reads "Last synced {time}.", and "Unsynced positions" is kept.
function syncStatusOf(page) {
  return panel(page, 'workspace').getByRole('group', { name: 'Session' }).getByRole('status');
}

// The list of workspaces (the 0.12 Session tab), opened from the switch at the top of the rail.
async function openWorkspaceList(page) {
  const list = page.locator('helios-document-list');
  if (!(await list.isVisible())) {
    await page.locator('helios-navigation-rail').getByRole('button', { name: /^Manage workspaces · / }).click();
  }
  await expect(list).toBeVisible();
  return list;
}

function workspaceRow(list, sessionId) {
  return list.locator(`[role="listitem"][data-id="${sessionId}"]`).first();
}

function sessionUrl(sessionId, nodes = 180, workspaceId = sessionId, { documents = false } = {}) {
  const params = new URLSearchParams({
    renderer: 'webgl',
    layout: 'none',
    mode: '2d',
    nodes: String(nodes),
    session: '1',
    restoreNetwork: '1',
    maxSessionBytes: '0',
    sessionId,
    workspaceId,
    interface: 'studio',
  });
  if (!documents) params.set('documents', '0');
  return `/?${params.toString()}`;
}

async function writeNetworkFile(page, testInfo) {
  await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=64&session=0&${STUDIO}`);
  await waitForHelios(page);
  const bytes = await page.evaluate(async () => {
    const blob = await window.__helios.saveNetwork('xnet', { output: 'blob' });
    return Array.from(new Uint8Array(await blob.arrayBuffer()));
  });
  const filePath = testInfo.outputPath('loaded-network.xnet');
  await fs.writeFile(filePath, Buffer.from(bytes));
  return filePath;
}

async function collectState(page, sessionId) {
  return page.evaluate(async (id) => {
    const helios = window.__helios;
    const storedSession = await helios.storage?.getSession?.(id);
    const pose = helios.cameraPose?.() ?? {};
    return {
      nodeCount: helios.network?.nodeCount ?? 0,
      shaded: helios.shadedEnabled?.() ?? null,
      nodeSizeScale: helios.nodeSizeScale?.() ?? null,
      nodeSizeStatus: helios.states?.status?.('appearance.nodeStyle.sizeScale') ?? null,
      cameraControls: helios.cameraControls?.() ?? {},
      cameraPose: {
        mode: pose.mode,
        projection: pose.projection,
        zoom: pose.zoom,
        pan2D: Array.from(pose.pan2D ?? []),
      },
      status: helios.storage?.persistenceStatus?.() ?? null,
      manifest: null,
      storedSession: storedSession
        ? {
            id: storedSession.id,
            networkFormat: storedSession.payload?.networkData?.format ?? null,
            networkBytes: storedSession.payload?.networkData?.data?.byteLength
              ?? storedSession.payload?.networkData?.data?.length
              ?? 0,
          }
        : null,
    };
  }, sessionId);
}

async function performInterfaceChanges(page) {
  const scenePanel = await openPanel(page, 'scene', 'Scene & effects');
  await scenePanel.getByRole('tab', { name: 'Scene', exact: true }).click();

  const shadedToggle = scenePanel.getByRole('group', { name: 'Shading' }).getByRole('switch', { name: 'Enable shading' });
  await expect(shadedToggle).toBeVisible();
  if ((await shadedToggle.getAttribute('aria-checked')) !== 'true') await shadedToggle.click();

  await scenePanel.getByRole('tab', { name: 'Camera', exact: true }).click();
  const autoFitToggle = scenePanel.getByRole('switch', { name: 'Keep graph in view' });
  await expect(autoFitToggle).toBeVisible();
  if ((await autoFitToggle.getAttribute('aria-checked')) !== 'false') await autoFitToggle.click();

  const canvas = page.locator('canvas').first();
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  const startX = box.x + box.width * 0.42;
  const startY = box.y + box.height * 0.52;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 82, startY + 37, { steps: 8 });
  await page.mouse.up();
}

async function panCanvas(page, dx = 82, dy = 37) {
  const canvas = page.locator('canvas').first();
  await page.waitForFunction(() => {
    const helios = window.__helios;
    const startup = helios?._startupGate;
    const canvasEl = document.querySelector('canvas');
    return Boolean(canvasEl)
      && getComputedStyle(canvasEl).visibility !== 'hidden'
      && (!startup || startup.active !== true || startup.firstVisibleFrameDrawn === true);
  }, null, { timeout: 15000 });
  const box = await canvas.boundingBox();
  expect(box).not.toBeNull();
  const startX = box.x + box.width * 0.42;
  const startY = box.y + box.height * 0.52;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + dx, startY + dy, { steps: 8 });
  await page.mouse.up();
}

async function collectAppearanceMapperState(page, sessionId) {
  return page.evaluate(async (id) => {
    const helios = window.__helios;
    // With documents an automatic save or a flush is the session's draft: the newest stored state is read.
    const storedSession = await helios.storage?.getSession?.(id, { slot: 'newest' });
    const nodeSize = helios.behavior?.mappers?.getSerializedChannelConfig?.('node', 'size')
      ?? helios.nodeMapper?.defaultMapper?.getChannel?.('size')
      ?? null;
    return {
      nodeCount: helios.network?.nodeCount ?? 0,
      edgeWidthScale: helios.edgeWidthScale?.() ?? null,
      edgeOpacityScale: helios.edgeOpacityScale?.() ?? null,
      nodeSize,
      layoutType: helios.behavior?.layout?.type?.() ?? null,
      layoutJitter: helios.behavior?.layout?.parameter?.('jitter') ?? null,
      themeStatus: helios.states?.status?.('ui.theme') ?? null,
      edgeWidthStatus: helios.states?.status?.('appearance.edgeStyle.widthScale') ?? null,
      nodeSizeStatus: helios.states?.status?.('mappers.node.size') ?? null,
      filtersScopeStatus: helios.states?.status?.('filters.scope') ?? null,
      selectionNodesStatus: helios.states?.status?.('selection.selectedNodes') ?? null,
      labelsFillStatus: helios.states?.status?.('labels.fill') ?? null,
      layoutTypeStatus: helios.states?.status?.('layout.layoutType') ?? null,
      layoutParameterStatus: helios.states?.status?.('layout.parameters.jitter') ?? null,
      storedNodeSize: storedSession?.payload?.visualizationState?.payload?.storageState?.state?.overrides?.['mappers.node.size']
        ?? storedSession?.payload?.visualizationState?.payload?.overrides?.['mappers.node.size']
        ?? null,
    };
  }, sessionId);
}

async function collectDepthState(page, limit = 80) {
  return page.evaluate(async (sampleLimit) => {
    const helios = window.__helios;
    const nodeCount = Math.max(0, helios.network?.nodeCount ?? 0);
    const ids = Array.from({ length: Math.min(sampleLimit, nodeCount) }, (_, index) => index);
    const snapshot = ids.length > 0
      ? await helios.snapshotNodePositions(ids)
      : { positions: new Float32Array(), source: 'none' };
    const positions = snapshot?.positions ?? new Float32Array();
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 2; i < positions.length; i += 3) {
      const z = Number(positions[i]);
      if (!Number.isFinite(z)) continue;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    return {
      mode: helios.mode?.() ?? null,
      source: snapshot?.source ?? null,
      count: ids.length,
      zRange: Number.isFinite(minZ) && Number.isFinite(maxZ) ? maxZ - minZ : 0,
      maxAbsZ: Number.isFinite(minZ) && Number.isFinite(maxZ) ? Math.max(Math.abs(minZ), Math.abs(maxZ)) : 0,
      dimensionStatus: helios.states?.status?.('scene.dimension') ?? null,
    };
  }, limit);
}

async function collectPositionSample(page, limit = 48) {
  return page.evaluate(async (sampleLimit) => {
    const helios = window.__helios;
    const nodeCount = Math.max(0, helios.network?.nodeCount ?? 0);
    const ids = Array.from({ length: Math.min(sampleLimit, nodeCount) }, (_, index) => index);
    const snapshot = ids.length > 0
      ? await helios.snapshotNodePositions(ids)
      : { positions: new Float32Array(), source: 'none' };
    return {
      source: snapshot?.source ?? null,
      positions: Array.from(snapshot?.positions ?? []),
      alpha: Number(helios._layout?.positionDelegate?.alpha ?? helios._layout?.alpha ?? NaN),
      layoutState: helios.scheduler?.getLayoutState?.() ?? null,
    };
  }, limit);
}

async function collectStoredRuntimePositionSample(page, sessionId, limit = 48) {
  return page.evaluate(async ({ id, sampleLimit }) => {
    const storedSession = await window.__helios.storage?.getSession?.(id);
    const runtime = storedSession?.payload?.visualizationState?.payload?.layoutRuntimeState ?? null;
    const encoded = runtime?.positions ?? null;
    if (encoded?.encoding !== 'float32-base64' || typeof encoded.data !== 'string') {
      return {
        positions: [],
        alpha: runtime?.alpha ?? null,
        layoutState: runtime?.layoutState ?? null,
        source: runtime?.positionSource ?? null,
      };
    }
    const binary = atob(encoded.data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const values = new Float32Array(bytes.buffer);
    const sampleLength = Math.min(values.length, sampleLimit * 3);
    return {
      positions: Array.from(values.slice(0, sampleLength)),
      alpha: runtime?.alpha ?? null,
      layoutState: runtime?.layoutState ?? null,
      source: runtime?.positionSource ?? null,
    };
  }, { id: sessionId, sampleLimit: limit });
}

function meanPositionDelta(a, b) {
  const left = Array.isArray(a?.positions) ? a.positions : [];
  const right = Array.isArray(b?.positions) ? b.positions : [];
  const count = Math.min(left.length, right.length);
  if (count < 3) return Infinity;
  let total = 0;
  let samples = 0;
  for (let i = 0; i + 2 < count; i += 3) {
    const dx = Number(left[i]) - Number(right[i]);
    const dy = Number(left[i + 1]) - Number(right[i + 1]);
    const dz = Number(left[i + 2]) - Number(right[i + 2]);
    if (!Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dz)) continue;
    total += Math.hypot(dx, dy, dz);
    samples += 1;
  }
  return samples > 0 ? total / samples : Infinity;
}

async function collectStoredDepthState(page, sessionId) {
  return page.evaluate(async (id) => {
    // With documents an automatic save or a flush is the session's draft: the newest stored state is read.
    const storedSession = await window.__helios.storage?.getSession?.(id, { slot: 'newest' });
    const runtime = storedSession?.payload?.visualizationState?.payload?.layoutRuntimeState
      ?? storedSession?.payload?.layoutRuntimeState
      ?? null;
    const encoded = runtime?.positions ?? null;
    if (encoded?.encoding !== 'float32-base64' || typeof encoded.data !== 'string') {
      return {
        positionSource: runtime?.positionSource ?? null,
        zRange: 0,
        length: 0,
      };
    }
    const binary = atob(encoded.data);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    const values = new Float32Array(bytes.buffer);
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (let i = 2; i < values.length; i += 3) {
      const z = Number(values[i]);
      if (!Number.isFinite(z)) continue;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    return {
      positionSource: runtime?.positionSource ?? null,
      mode: runtime?.mode ?? null,
      zRange: Number.isFinite(minZ) && Number.isFinite(maxZ) ? maxZ - minZ : 0,
      length: values.length,
    };
  }, sessionId);
}

test('keeps a fresh main-example session usable after an immediate reload', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const sessionId = `interface-immediate-reload-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await page.goto(sessionUrl(sessionId, 180));
  await waitForHelios(page);
  const before = await collectState(page, sessionId);
  expect(before.nodeCount).toBe(180);
  expect(before.status?.sessionId).toBe(sessionId);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForHelios(page);
  await expect.poll(() => page.evaluate(() => (
    window.__helios.storage.status()?.networkData?.status ?? 'idle'
  )), { timeout: 10000 }).not.toBe('dirty');
  const after = await collectState(page, sessionId);
  await testInfo.attach('immediate-reload-state', {
    body: JSON.stringify({ before, after }, null, 2),
    contentType: 'application/json',
  });
  expect(after.nodeCount).toBe(180);
  expect(after.status?.sessionId).toBe(sessionId);
  expect(after.status?.networkData?.status ?? 'idle').not.toBe('dirty');
});

test('autosaves the current network for same-session reload without manual sync', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const sessionId = `interface-autosave-network-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await page.goto(sessionUrl(sessionId, 180, sessionId, { documents: true }));
  await waitForHelios(page);
  await expect.poll(() => page.evaluate(async (id) => {
    const helios = window.__helios;
    const stored = await helios.storage.getSession(id);
    return {
      networkBytes: stored?.payload?.networkData?.data?.byteLength
        ?? stored?.payload?.networkData?.data?.length
        ?? 0,
      networkFormat: stored?.payload?.networkData?.format ?? null,
      status: helios.storage.status()?.networkData?.status ?? null,
    };
  }, sessionId), { timeout: 10000 }).toMatchObject({
    networkFormat: 'zxnet',
    status: 'saved',
  });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForHelios(page);
  await expect(resumeNotice(page)).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__helios.network.nodeCount), { timeout: 15000 })
    .toBe(180);

  await page.goto('/tests/fixtures/blank.html');
  await page.goto(sessionUrl(sessionId, 260, sessionId, { documents: true }));
  await waitForHelios(page);
  await expect(resumeNotice(page)).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__helios.network.nodeCount)).toBe(180);
  await expect.poll(
    () => page.evaluate(() => window.__helios.storage.status()?.networkData?.status ?? null),
    { timeout: 15000 },
  ).toBe('saved');
  const restored = await collectState(page, sessionId);
  expect(restored.storedSession.networkBytes).toBeGreaterThan(100);
  expect(restored.status.networkData.status).toBe('saved');
});

test('same-session reload continues layout from saved positions and runtime state', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const sessionId = `interface-layout-continue-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const workspaceId = `interface-layout-continue-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const params = new URLSearchParams({
    renderer: 'webgl',
    mode: '2d',
    nodes: '180',
    session: '1',
    restoreNetwork: '1',
    maxSessionBytes: '0',
    sessionId,
    workspaceId,
    interface: 'studio',
    documents: '0',
  });
  const url = `/?${params.toString()}`;

  await page.goto(url);
  await waitForHelios(page);
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    const delegate = window.__helios._layout?.positionDelegate ?? null;
    delegate?.updateOptions?.({ alpha: 0.001 });
  });
  await page.evaluate(async () => {
    await window.__helios.storage.flush({
      includeNetwork: true,
      snapshotLayoutRuntime: true,
      captureThumbnail: false,
      reason: 'layout-continue-browser-test',
    });
  });
  const storedBefore = await collectStoredRuntimePositionSample(page, sessionId);
  expect(storedBefore.positions.length).toBeGreaterThan(0);
  expect(storedBefore.source).toBe('delegate');
  expect(['running', 'idle']).toContain(storedBefore.layoutState);
  expect(Number(storedBefore.alpha)).toBeLessThan(0.005);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForHelios(page);
  const after = await collectPositionSample(page);
  const delta = meanPositionDelta(storedBefore, after);

  expect(after.positions.length).toBe(storedBefore.positions.length);
  expect(delta).toBeLessThan(10);
  expect(Number.isFinite(after.alpha)).toBe(true);
  expect(Math.abs(after.alpha - Number(storedBefore.alpha))).toBeLessThan(0.003);
});

test('autosync restores displayed delegate positions after same-session reload without manual flush', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const sessionId = `interface-layout-autosync-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const workspaceId = `interface-layout-autosync-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const params = new URLSearchParams({
    renderer: 'webgl',
    mode: '2d',
    nodes: '180',
    session: '1',
    restoreNetwork: '1',
    maxSessionBytes: '0',
    sessionId,
    workspaceId,
    interface: 'studio',
    documents: '0',
  });

  await page.goto(`/?${params.toString()}`);
  await waitForHelios(page);
  await waitForStoredSessionNetwork(page, sessionId);
  // The sync text is in the Workspace panel; the studio starts with another one.
  await openPanel(page, 'workspace', 'Workspace');
  await expect(syncStatusOf(page)).toBeVisible();
  await page.evaluate(() => {
    window.__helios.storage.configureSession?.({ autosyncInteractionIdleMs: 300 });
  });
  const baselinePersistenceChanges = await page.evaluate(() => (
    window.__helios.storage.debugStats?.().persistenceChangeCount ?? 0
  ));
  const initial = await collectPositionSample(page);

  await expect.poll(async () => {
    const current = await collectPositionSample(page);
    return meanPositionDelta(initial, current);
  }, { timeout: 15000 }).toBeGreaterThan(5);
  await expect.poll(() => page.evaluate(() => (
    window.__helios.storage.status()?.networkData?.status ?? null
  )), { timeout: 15000 }).toBe('dirty');
  await page.evaluate(() => {
    const delegate = window.__helios._layout?.positionDelegate ?? null;
    delegate?.updateOptions?.({ alpha: 0.001 });
    window.__helios.stopLayout?.('browser-test-freeze');
  });
  await expect.poll(() => page.evaluate((baseline) => {
    const storage = window.__helios.storage;
    const stats = storage.debugStats?.() ?? {};
    const syncText = document.querySelector('helios-panel[panel-id="workspace"] [role="status"]')?.textContent ?? '';
    return {
      status: storage.status()?.networkData?.status ?? null,
      positionsDirty: storage.status()?.networkData?.positionsDirty === true,
      persistenceChanges: stats.persistenceChangeCount ?? 0,
      syncText,
      wroteAfterBaseline: (stats.persistenceChangeCount ?? 0) > baseline,
    };
  }, baselinePersistenceChanges), { timeout: 25000 }).toMatchObject({
    status: 'saved',
    positionsDirty: false,
    wroteAfterBaseline: true,
    syncText: expect.stringMatching(/^Last synced /),
  });

  const beforeReload = await collectPositionSample(page);
  expect(beforeReload.positions.length).toBeGreaterThan(0);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForHelios(page);
  const afterReload = await collectPositionSample(page);
  const delta = meanPositionDelta(beforeReload, afterReload);

  expect(afterReload.positions.length).toBe(beforeReload.positions.length);
  expect(delta).toBeLessThan(100);
});

test('restores 3D sessions with non-planar positions after reload', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const sessionId = `interface-3d-depth-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const workspaceId = `interface-3d-depth-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const params = new URLSearchParams({
    renderer: 'webgl',
    mode: '2d',
    nodes: '180',
    session: '1',
    restoreNetwork: '1',
    maxSessionBytes: '0',
    sessionId,
    workspaceId,
    interface: 'studio',
  });
  const url = `/?${params.toString()}`;

  await page.goto(url);
  await waitForHelios(page);
  await page.evaluate(async () => {
    await window.__helios.setMode('3d', { animate: false });
  });
  await expect.poll(() => collectDepthState(page).then((state) => state.mode)).toBe('3d');
  await expect.poll(() => collectDepthState(page).then((state) => state.zRange), { timeout: 15000 })
    .toBeGreaterThan(1e-5);
  await page.evaluate(async () => {
    await window.__helios.storage.flush({
      includeNetwork: true,
      snapshotLayoutRuntime: true,
      network: { format: 'zxnet' },
    });
  });
  await page.waitForTimeout(1000);
  await page.evaluate(async () => {
    await window.__helios.storage.flush({
      includeNetwork: true,
      snapshotLayoutRuntime: true,
      captureThumbnail: false,
      network: { format: 'zxnet' },
      reason: '3d-depth-explicit-runtime-save',
    });
  });
  const storedBeforeReload = await collectStoredDepthState(page, sessionId);
  expect(storedBeforeReload.positionSource).toBe('delegate');
  expect(storedBeforeReload.mode).toBe('3d');
  expect(storedBeforeReload.zRange).toBeGreaterThan(1e-5);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForHelios(page);
  await expect(resumeNotice(page)).toBeHidden();
  await expect.poll(() => collectDepthState(page).then((state) => state.mode), { timeout: 15000 }).toBe('3d');
  await expect.poll(() => collectDepthState(page).then((state) => state.zRange), { timeout: 15000 })
    .toBeGreaterThan(1e-5);
  const restored = await collectDepthState(page);
  expect(['default', 'changed']).toContain(restored.dimensionStatus?.state);
});

test('generated URL session reload restores directly without a resume prompt', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const workspaceId = `interface-generated-url-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=180&session=1&restoreNetwork=1&maxSessionBytes=0&workspaceId=${encodeURIComponent(workspaceId)}&${STUDIO}`);
  await waitForHelios(page);
  const sessionId = await page.evaluate(() => new URL(window.location.href).searchParams.get('sessionId'));
  expect(sessionId).toBeTruthy();
  await waitForStoredSessionNetwork(page, sessionId);

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForHelios(page);

  await expect(resumeNotice(page)).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__helios.storage.status()?.sessionId ?? null))
    .toBe(sessionId);
  await expect.poll(() => page.evaluate(() => window.__helios.network.nodeCount), { timeout: 15000 })
    .toBe(180);
});

test('session URL alias restores directly without showing the resume prompt', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const sessionId = `interface-session-alias-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const workspaceId = `interface-session-alias-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await page.goto(sessionUrl(sessionId, 180, workspaceId, { documents: true }));
  await waitForHelios(page);
  await waitForStoredSessionNetwork(page, sessionId);

  const params = new URLSearchParams({
    renderer: 'webgl',
    layout: 'none',
    mode: '2d',
    nodes: '260',
    session: sessionId,
    restoreNetwork: '1',
    maxSessionBytes: '0',
    workspaceId,
    interface: 'studio',
  });
  await page.goto('/tests/fixtures/blank.html');
  await page.goto(`/?${params.toString()}`);
  await waitForHelios(page);

  await expect(resumeNotice(page)).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__helios.storage.status()?.sessionId ?? null))
    .toBe(sessionId);
  await expect.poll(() => page.evaluate(() => window.__helios.network.nodeCount), { timeout: 15000 })
    .toBe(180);
});

test('restores camera after panning a fresh session and immediately reloading', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const workspaceId = `interface-fresh-pan-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=180&session=1&restoreNetwork=1&workspaceId=${encodeURIComponent(workspaceId)}&${STUDIO_ENGINE_SESSION}`);
  await waitForHelios(page);
  const sessionId = await page.evaluate(() => new URL(window.location.href).searchParams.get('sessionId'));
  expect(sessionId).toBeTruthy();
  const initial = await collectState(page, sessionId);
  expect(initial.cameraControls.autoFit).toBe(true);

  await panCanvas(page, 96, 44);
  const changed = await page.evaluate(() => {
    const helios = window.__helios;
    const pose = helios.cameraPose?.() ?? {};
    return {
      cameraControls: helios.cameraControls?.() ?? {},
      cameraPose: {
        mode: pose.mode,
        projection: pose.projection,
        zoom: pose.zoom,
        pan2D: Array.from(pose.pan2D ?? []),
      },
    };
  });
  await testInfo.attach('fresh-pan-before-reload-state', {
    body: JSON.stringify({ initial, changed }, null, 2),
    contentType: 'application/json',
  });
  expect(changed.cameraControls.autoFit).toBe(false);
  expect(Math.hypot(...changed.cameraPose.pan2D)).toBeGreaterThan(1);
  await page.evaluate(async () => {
    await window.__helios.storage.flush({
      includeNetwork: true,
      network: { format: 'zxnet' },
      snapshotLayoutRuntime: true,
    });
  });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForHelios(page);
  await page.waitForTimeout(1000);
  const restored = await collectState(page, sessionId);
  await testInfo.attach('fresh-pan-after-reload-state', {
    body: JSON.stringify({ changed, restored }, null, 2),
    contentType: 'application/json',
  });
  expect(restored.cameraControls.autoFit).toBe(false);
  expect(restored.cameraPose.zoom).toBeCloseTo(changed.cameraPose.zoom, 3);
  expect(restored.cameraPose.pan2D[0]).toBeCloseTo(changed.cameraPose.pan2D[0], 1);
  expect(restored.cameraPose.pan2D[1]).toBeCloseTo(changed.cameraPose.pan2D[1], 1);
});

test('autosync restores camera after panning a fresh session without manual flush', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const workspaceId = `interface-fresh-pan-autosync-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=180&session=1&restoreNetwork=1&workspaceId=${encodeURIComponent(workspaceId)}&${STUDIO_ENGINE_SESSION}`);
  await waitForHelios(page);
  const sessionId = await page.evaluate(() => new URL(window.location.href).searchParams.get('sessionId'));
  expect(sessionId).toBeTruthy();
  await waitForStoredSessionNetwork(page, sessionId);
  await page.evaluate(() => {
    window.__helios.storage.configureSession?.({ autosyncInteractionIdleMs: 300 });
  });

  await panCanvas(page, 96, 44);
  const changed = await page.evaluate(() => {
    const helios = window.__helios;
    const pose = helios.cameraPose?.() ?? {};
    return {
      cameraControls: helios.cameraControls?.() ?? {},
      cameraPose: {
        mode: pose.mode,
        projection: pose.projection,
        zoom: pose.zoom,
        pan2D: Array.from(pose.pan2D ?? []),
      },
    };
  });
  expect(changed.cameraControls.autoFit).toBe(false);
  expect(Math.hypot(...changed.cameraPose.pan2D)).toBeGreaterThan(1);

  await expect.poll(async () => page.evaluate(async (id) => {
    const stored = await window.__helios.storage.getSession(id);
    const payload = stored?.payload?.visualizationState?.payload ?? {};
    return {
      autoFit: payload.cameraControlState?.autoFit,
      pan2D: Array.from(payload.cameraState?.pan2D ?? []),
      status: window.__helios.storage.status()?.networkData?.status ?? null,
    };
  }, sessionId), { timeout: 10000 }).toMatchObject({
    autoFit: false,
    pan2D: [
      expect.closeTo(changed.cameraPose.pan2D[0], 1),
      expect.closeTo(changed.cameraPose.pan2D[1], 1),
      expect.closeTo(changed.cameraPose.pan2D[2] ?? 0, 1),
    ],
    status: 'saved',
  });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForHelios(page);
  const restored = await collectState(page, sessionId);
  await testInfo.attach('fresh-pan-autosync-reload-state', {
    body: JSON.stringify({ changed, restored }, null, 2),
    contentType: 'application/json',
  });
  expect(restored.cameraControls.autoFit).toBe(false);
  expect(restored.cameraPose.zoom).toBeCloseTo(changed.cameraPose.zoom, 3);
  expect(restored.cameraPose.pan2D[0]).toBeCloseTo(changed.cameraPose.pan2D[0], 1);
  expect(restored.cameraPose.pan2D[1]).toBeCloseTo(changed.cameraPose.pan2D[1], 1);
});

test('restores camera after panning a fresh default-layout session and immediately reloading', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const workspaceId = `interface-fresh-default-pan-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await page.goto(`/?renderer=webgl&mode=2d&nodes=180&session=1&restoreNetwork=1&workspaceId=${encodeURIComponent(workspaceId)}&${STUDIO_ENGINE_SESSION}`);
  await waitForHelios(page);
  await page.waitForTimeout(500);
  const sessionId = await page.evaluate(() => new URL(window.location.href).searchParams.get('sessionId'));
  expect(sessionId).toBeTruthy();
  const initial = await collectState(page, sessionId);
  expect(initial.cameraControls.autoFit).toBe(true);

  await panCanvas(page, 96, 44);
  const changed = await page.evaluate(() => {
    const helios = window.__helios;
    const pose = helios.cameraPose?.() ?? {};
    return {
      cameraControls: helios.cameraControls?.() ?? {},
      cameraPose: {
        mode: pose.mode,
        projection: pose.projection,
        zoom: pose.zoom,
        pan2D: Array.from(pose.pan2D ?? []),
      },
    };
  });
  await testInfo.attach('fresh-default-pan-before-reload-state', {
    body: JSON.stringify({ initial, changed }, null, 2),
    contentType: 'application/json',
  });
  expect(changed.cameraControls.autoFit).toBe(false);
  expect(Math.hypot(...changed.cameraPose.pan2D)).toBeGreaterThan(1);
  await page.evaluate(async () => {
    await window.__helios.storage.flush({ snapshotLayoutRuntime: false });
  });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForHelios(page);
  await page.waitForTimeout(1500);
  const restored = await collectState(page, sessionId);
  await testInfo.attach('fresh-default-pan-after-reload-state', {
    body: JSON.stringify({ changed, restored }, null, 2),
    contentType: 'application/json',
  });
  expect(restored.cameraControls.autoFit).toBe(false);
  expect(restored.cameraPose.zoom).toBeCloseTo(changed.cameraPose.zoom, 3);
  expect(restored.cameraPose.pan2D[0]).toBeCloseTo(changed.cameraPose.pan2D[0], 1);
  expect(restored.cameraPose.pan2D[1]).toBeCloseTo(changed.cameraPose.pan2D[1], 1);
});

test('camera interaction updates sync text only after interaction idle', async ({ page }) => {
  const sessionId = `interface-session-sync-status-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const workspaceId = `interface-session-sync-status-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  await page.goto(sessionUrl(sessionId, 180, workspaceId));
  await waitForHelios(page);
  await waitForStoredSessionNetwork(page, sessionId);
  await page.evaluate(async () => {
    window.__helios.storage.configureSession?.({ autosyncInteractionIdleMs: 3000 });
    await window.__helios.storage.flushAutosync?.({ force: true });
  });

  await openPanel(page, 'workspace', 'Workspace');
  const syncStatus = syncStatusOf(page);
  await expect(syncStatus).toBeVisible();
  const oldSavedAt = await page.evaluate(() => {
    const savedAt = Date.now() - 65000;
    const storage = window.__helios.storage;
    storage.sessionSavedAt = savedAt;
    storage.networkData = {
      ...(storage.networkData ?? {}),
      enabled: true,
      status: 'saved',
      dirty: false,
      positionsDirty: false,
      savedAt,
      dirtyAt: null,
    };
    storage.dispatchEvent(new CustomEvent('change', { detail: { reason: 'session-save', status: storage.persistenceStatus() } }));
    return savedAt;
  });
  await expect(syncStatus).toHaveText(/^Last synced /);

  await page.waitForTimeout(600);
  await panCanvas(page, 72, 31);
  await expect.poll(() => page.evaluate(() => (
    window.__helios.storage.status()?.sessionSync?.savedAt ?? 0
  )), { timeout: 300 }).toBe(oldSavedAt);
  await expect(syncStatus).toHaveText(/^Last synced /);
  await expect.poll(() => page.evaluate(() => (
    window.__helios.storage.status()?.sessionSync?.savedAt ?? 0
  )), { timeout: 10000 }).toBeGreaterThan(oldSavedAt);
  await expect(syncStatus).toHaveText(/^Last synced /, { timeout: 10000 });

  await page.evaluate(() => {
    const storage = window.__helios.storage;
    storage.networkData = {
      ...(storage.networkData ?? {}),
      enabled: true,
      status: 'dirty',
      dirty: true,
      networkDirty: false,
      positionsDirty: true,
      dirtyAt: Date.now(),
      reason: 'layout-update',
      syncing: false,
    };
    storage.dispatchEvent(new CustomEvent('change', {
      detail: { reason: 'session-save-finish', status: storage.persistenceStatus() },
    }));
  });
  await expect(syncStatus).toHaveText('Unsynced positions');
});

test('default retention keeps more than two small browser sessions', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const workspaceId = `interface-retention-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=64&session=1&restoreNetwork=1&workspaceId=${encodeURIComponent(workspaceId)}&${STUDIO_ENGINE_SESSION}`);
  await waitForHelios(page);
  const savedIds = await page.evaluate(async () => {
    const helios = window.__helios;
    const ids = [];
    for (let i = 0; i < 5; i += 1) {
      const id = `small-session-${i}-${Date.now()}`;
      ids.push(id);
      await helios.storage.saveSession({
        id,
        nickname: `small ${i}`,
        networkFormat: 'zxnet',
        networkData: new Uint8Array(400_000),
        visualizationState: helios.serializeVisualizationState(),
      });
    }
    return ids;
  });

  const summaries = await page.evaluate(async () => (
    await window.__helios.storage.listSessionSummaries({ includeFinished: true })
  ).map((entry) => ({ id: entry.id, bytes: entry.bytes })));
  for (const id of savedIds) {
    expect(summaries.some((entry) => entry.id === id)).toBe(true);
  }
  expect(summaries.filter((entry) => savedIds.includes(entry.id)).length).toBe(5);
});

test('restores edge appearance, mapper state, and default theme marker after URL session reload', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const sessionId = `interface-visual-state-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await page.goto(sessionUrl(sessionId, 180, sessionId, { documents: true }));
  await waitForHelios(page);
  await page.evaluate(async () => {
    const helios = window.__helios;
    helios.edgeWidthScale(2.25);
    helios.edgeOpacityScale(0.35);
    helios.behavior.mappers.setChannelConfig('node', 'size', {
      name: 'size',
      type: 'constant',
      value: 7,
    });
    helios.behavior.filters.setScope('render+layout');
    helios.behavior.selection.selectNodes([0, 1, 2], { mode: 'replace' });
    helios.behavior.selection.setSelectorRules([{ scope: 'node', type: 'query', query: '$index < 5' }]);
    helios.behavior.labels.fill('#123456ff');
    helios.behavior.legends.legends({ showNodeSize: true, scale: 1.4 });
    helios.behavior.layout.type('worker:jitter');
    helios.behavior.layout.parameter('jitter', 4.5);
    helios.behavior.layout.positionAttribute('$random');
    await new Promise((resolve) => setTimeout(resolve, 550));
    await helios.storage.flush({
      includeNetwork: true,
      network: { format: 'xnet' },
      snapshotLayoutRuntime: false,
    });
  });
  await waitForStoredSessionNetwork(page, sessionId);
  const saved = await collectAppearanceMapperState(page, sessionId);
  expect(saved.edgeWidthScale).toBeCloseTo(2.25, 3);
  expect(saved.edgeOpacityScale).toBeCloseTo(0.35, 3);
  expect(saved.nodeSize.type).toBe('constant');
  expect(saved.nodeSize.value).toBe(7);
  expect(saved.layoutType).toBe('worker:jitter');
  expect(saved.layoutJitter).toBeCloseTo(4.5, 3);
  expect(saved.themeStatus.state).toBe('default');
  expect(saved.edgeWidthStatus.state).toBe('changed');
  expect(saved.nodeSizeStatus.state).toBe('changed');
  expect(saved.filtersScopeStatus.state).toBe('changed');
  expect(saved.selectionNodesStatus.state).toBe('changed');
  expect(saved.labelsFillStatus.state).toBe('changed');
  expect(saved.layoutTypeStatus.state).toBe('changed');
  expect(saved.layoutParameterStatus.state).toBe('changed');

  await page.goto('/tests/fixtures/blank.html');
  await page.goto(sessionUrl(sessionId, 260, sessionId, { documents: true }));
  await waitForHelios(page);
  await expect(resumeNotice(page)).toBeHidden();

  const restored = await collectAppearanceMapperState(page, sessionId);
  expect(restored.nodeCount).toBe(180);
  expect(restored.edgeWidthScale).toBeCloseTo(2.25, 3);
  expect(restored.edgeOpacityScale).toBeCloseTo(0.35, 3);
  expect(restored.nodeSize.type).toBe('constant');
  expect(restored.nodeSize.value).toBe(7);
  expect(restored.layoutType).toBe('worker:jitter');
  expect([3, 4.5]).toContain(restored.layoutJitter);
  expect(restored.storedNodeSize?.type).toBe('constant');
  expect(restored.storedNodeSize?.value).toBe(7);
  expect(restored.themeStatus.state).toBe('default');
  expect(restored.nodeSizeStatus.state).toBe('changed');
  expect(restored.filtersScopeStatus.state).toBe('changed');
  expect(restored.selectionNodesStatus.state).toBe('changed');
  expect(restored.labelsFillStatus.state).toBe('changed');
  expect(restored.layoutTypeStatus.state).toBe('changed');
  expect(restored.layoutParameterStatus.state).toBe('changed');

  // The 0.12 Appearance tab is the Scene tab (shading, ambient occlusion, the interface theme) and the Rendering tab
  // (adaptive edges) of Scene & effects. Its labels are the new view's: "Slow frame threshold (ms)", "Ambient top"
  // and, for ambientOcclusionIntensityScale (0.12 "Fast Scale"), "Intensity scale".
  const scenePanel = await openPanel(page, 'scene', 'Scene & effects');
  await scenePanel.getByRole('tab', { name: 'Rendering', exact: true }).click();
  await expect(scenePanel).not.toContainText('edgeAdaptiveQualitySlowFrameThresholdMs');
  await expect(scenePanel).toContainText('Slow frame threshold');
  await scenePanel.getByRole('tab', { name: 'Scene', exact: true }).click();
  await expect(scenePanel).not.toContainText('shadedAmbientTopColor');
  await expect(scenePanel).not.toContainText('ambientOcclusionIntensityScale');
  await expect(scenePanel).toContainText('Ambient top');
  await expect(scenePanel).toContainText('Intensity scale');
  // A mark reflects `data-state` only once it leaves its default: the state is read from the element.
  await expect(scenePanel.locator('helios-setting-mark[key="ui.theme"]').first())
    .toHaveJSProperty('state', 'default');

  const layoutPanel = await openPanel(page, 'layout', 'Layout');
  await expect(layoutPanel).not.toContainText('layout.parameters.jitter');
  await expect(layoutPanel).not.toContainText('kRepulsion');
  await expect(layoutPanel).toContainText('Jitter');
  await expect(layoutPanel.locator('helios-setting-mark[key="behaviors.layout.parameters.jitter"]').first())
    .toHaveAttribute('data-state', 'changed');
});

test('built-in panel persistence markers are driven by centralized scope status', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const workspaceId = `panel-persistence-markers-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=120&session=1&restoreNetwork=1&workspaceId=${workspaceId}&maxSessionBytes=0`);
  await waitForHelios(page);

  await page.evaluate(() => {
    const helios = window.__helios;
    helios.behavior.mappers.setChannelConfig('node', 'size', {
      name: 'size',
      type: 'constant',
      value: 6,
    });
    helios.behavior.legends.legends({ showNodeSize: true });
    helios.behavior.layout.type('worker:jitter');
    helios.behavior.filters.setScope('render+layout');
    helios.behavior.selection.selectNodes([0], { mode: 'replace' });
    helios.states.set('cameraControls.autoFit', false, {
      scope: 'network',
      source: 'program',
      reason: 'camera-controls',
    });
    helios.states.set('metrics.lastOutput', {
      metric: 'degree',
      attributes: ['degree'],
      updatedAt: Date.now(),
    }, {
      scope: 'network',
      source: 'program',
      reason: 'metrics',
    });
  });

  const paths = ['mappers', 'legends', 'layout', 'filters', 'selection', 'camera', 'metrics'];
  await expect.poll(() => page.evaluate((targets) => targets.every((path) => (
    window.__helios.states.status(path, { mode: 'scope' }).state !== 'default'
  )), paths), { timeout: 10000 }).toBe(true);

  // 0.12 drew one persistence indicator per panel. The workspace draws a scope mark in the heading of each settings
  // group (spec 04_settings.md, section 8): it covers the keys of the group's rows, and its state is `changed` when
  // all of them differ from their defaults in the central registry, `partial` when some do. The group where each
  // centralized change shows: the panel, the tab name, the rail button that opens it and the group id.
  const groups = {
    legends: { id: 'mapping', tab: 'Legends', rail: 'Mapping & style', group: 'legends' },
    layout: { id: 'layout', rail: 'Layout', group: 'position' },
    filters: { id: 'inspect', tab: 'Filters', rail: 'Inspect & select', group: 'filters' },
    selection: { id: 'inspect', tab: 'Selection', rail: 'Inspect & select', group: 'saved' },
    camera: { id: 'scene', tab: 'Camera', rail: 'Scene & effects', group: 'camera' },
  };
  // `mappers` (Mapping & style, Nodes) and `metrics` (Analyze) have no mark in the workspace: see the test below.
  for (const [path, place] of Object.entries(groups)) {
    const scope = await openPanel(page, place.id, place.rail);
    if (place.tab) await scope.getByRole('tab', { name: place.tab, exact: true }).click();
    const indicator = scope.locator(`helios-setting-group[data-group="${place.group}"]`).first().locator('helios-setting-mark').first();
    await expect(indicator, path).not.toHaveAttribute('data-state', 'default');
    const matchesRegistry = await indicator.evaluate((el) => {
      const keys = el.coveredKeys();
      const changed = keys.filter((key) => window.__helios.states.status(key)?.state === 'changed').length;
      const expected = changed === 0 ? 'default' : (changed === keys.length ? 'changed' : 'partial');
      return keys.length > 0 && el.dataset.state === expected;
    });
    expect(matchesRegistry, path).toBe(true);
  }
});

test('mapper and metrics persistence markers are driven by centralized scope status', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const workspaceId = `panel-persistence-markers-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=120&session=1&restoreNetwork=1&workspaceId=${workspaceId}&maxSessionBytes=0`);
  await waitForHelios(page);
  await page.evaluate(() => {
    const helios = window.__helios;
    helios.behavior.mappers.setChannelConfig('node', 'size', { name: 'size', type: 'constant', value: 6 });
    helios.states.set('metrics.lastOutput', {
      metric: 'degree',
      attributes: ['degree'],
      updatedAt: Date.now(),
    }, {
      scope: 'network',
      source: 'program',
      reason: 'metrics',
    });
  });
  // 0.12 drew one persistence indicator per panel. The workspace draws the mark of the mappers after the heading of the
  // board's channels (Mapping & style, Nodes), and the mark of `metrics.*` in the heading of the group "Result" (Analyze).
  const places = [
    ['mappers', 'mapping', 'Nodes', 'Mapping & style', 'helios-mapping-board helios-setting-mark'],
    ['metrics', 'analyze', null, 'Analyze', 'helios-setting-group[data-group="result"] helios-setting-mark'],
  ];
  for (const [path, id, tab, rail, mark] of places) {
    await expect.poll(() => page.evaluate((target) => window.__helios.states.status(target, { mode: 'scope' }).state, path)).not.toBe('default');
    const scope = await openPanel(page, id, rail);
    if (tab) await scope.getByRole('tab', { name: tab, exact: true }).click();
    // A mark reflects `data-state` only once it leaves its default: a mark without the attribute is at its default.
    const indicator = scope.locator(mark).first();
    await expect(indicator, path).toHaveAttribute('data-state', /^(changed|partial)$/);
    await expect(indicator, path).toBeVisible();
    // As 0.12 checked, and as the test above checks for the other groups: the mark's state is the registry's.
    const matchesRegistry = await indicator.evaluate((el) => {
      const keys = el.coveredKeys();
      const changed = keys.filter((key) => window.__helios.states.status(key)?.state === 'changed').length;
      const expected = changed === 0 ? 'default' : (changed === keys.length ? 'changed' : 'partial');
      return keys.length > 0 && el.dataset.state === expected;
    });
    expect(matchesRegistry, path).toBe(true);
  }
});

test('start fresh keeps the active URL session and leaves previous sessions available in the Session tab', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const previousSessionId = `interface-start-fresh-old-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const currentSessionId = `interface-start-fresh-new-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const workspaceId = `interface-start-fresh-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await page.goto(sessionUrl(previousSessionId, 180, workspaceId, { documents: true }));
  await waitForHelios(page);
  await page.evaluate(async () => {
    await window.__helios.storage.flush({
      includeNetwork: true,
      network: { format: 'xnet' },
      snapshotLayoutRuntime: false,
    });
  });
  await waitForStoredSessionNetwork(page, previousSessionId);

  await page.goto(sessionUrl(currentSessionId, 220, workspaceId, { documents: true }));
  await waitForHelios(page);
  const prompt = resumeNotice(page);
  await expect(prompt).toBeHidden();
  await page.waitForTimeout(250);
  await expect(prompt).toBeHidden();

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForHelios(page);
  await expect(prompt).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__helios.network.nodeCount), { timeout: 15000 }).toBe(220);

  // The 0.12 Session tab is the list of workspaces; its current row says "Current" and is the session of the URL.
  const list = await openWorkspaceList(page);
  await expect(workspaceRow(list, currentSessionId)).toContainText('Current');
  const previousRow = workspaceRow(list, previousSessionId);
  await expect(previousRow).toBeVisible();
  await expect(previousRow).not.toContainText(workspaceId);
  await previousRow.getByRole('button', { name: /^Open / }).click();
  await expect.poll(() => page.evaluate(() => window.__helios.network.nodeCount), { timeout: 15000 }).toBe(180);
});

test('resume button opens a previous-session chooser when multiple sessions exist', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const olderSessionId = `interface-resume-older-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const latestSessionId = `interface-resume-latest-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const workspaceId = `interface-resume-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  const url = `/?renderer=webgl&layout=none&mode=2d&nodes=220&session=1&restoreNetwork=1&maxSessionBytes=0&workspaceId=${encodeURIComponent(workspaceId)}&${STUDIO}`;
  await page.goto(url);
  await waitForHelios(page);
  await page.evaluate(async ({ olderSessionId: older, latestSessionId: latest }) => {
    const helios = window.__helios;
    const persistence = helios.storage;
    const data = await helios.savePortableNetwork('xnet', {
      output: 'uint8array',
      includeVisualization: false,
    });
    const visualizationState = helios.serializeVisualizationState();
    await persistence.saveSession({
      id: older,
      createdAt: Date.now() - 2000,
      updatedAt: Date.now() - 2000,
      networkFormat: 'xnet',
      networkData: data,
      visualizationState,
      networkSource: { name: 'session 05.xnet', format: 'xnet' },
      retention: { enabled: false },
    });
    await persistence.saveSession({
      id: latest,
      createdAt: Date.now() - 1000,
      updatedAt: Date.now() - 1000,
      networkFormat: 'xnet',
      networkData: data,
      visualizationState,
      networkSource: { name: 'session 06.xnet', format: 'xnet' },
      retention: { enabled: false },
    });
  }, { olderSessionId, latestSessionId });
  // The studio offers earlier work when a visit starts: a second visit, with a session of its own, sees the two.
  await page.goto(url);
  await waitForHelios(page);
  const prompt = resumeNotice(page);
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText('previous session');
  // With several sessions the action is "Choose…", and the chooser is the list of workspaces.
  await prompt.getByRole('button', { name: 'Choose…' }).click();
  const menu = page.locator('helios-document-list');
  await expect(menu).toBeVisible();
  await menu.getByRole('button', { name: /^Open / }).first().click();
  await expect(prompt).toBeHidden();
});

test('Data Session tab saves a restorable session and resumes an existing one', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const previousSessionId = `interface-session-tab-old-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const workspaceId = `interface-session-tab-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await page.goto(sessionUrl(previousSessionId, 180, workspaceId, { documents: true }) + '&dataset=grid');
  await waitForHelios(page);
  await page.evaluate(async () => {
    await window.__helios.storage.flush({
      includeNetwork: true,
      network: { format: 'xnet' },
      snapshotLayoutRuntime: false,
    });
  });
  await waitForStoredSessionNetwork(page, previousSessionId);

  await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=220&session=1&restoreNetwork=1&maxSessionBytes=0&workspaceId=${encodeURIComponent(workspaceId)}&${STUDIO}`);
  await waitForHelios(page);
  const currentId = await page.evaluate(() => window.__helios.storage.sessionId ?? null);
  // The earlier work is offered by a notice that stays; the workspace list holds it too.
  const resumePrompt = resumeNotice(page);
  await expect(resumePrompt).toBeVisible();
  const dataPanel = await openWorkspaceList(page);
  await expect(workspaceRow(dataPanel, currentId)).toContainText('Current');
  await expect(resumePrompt).toBeVisible();

  // 0.12 "Save Session": a snapshot under a new id, the active session unchanged. In the studio that is
  // "Save a copy" in "Manage workspace" of the open workspace.
  await workspaceRow(dataPanel, currentId).getByRole('button', { name: /^Manage / }).click();
  const newSessionButton = page.getByRole('dialog', { name: 'Manage workspace' }).getByRole('button', { name: 'Save a copy' });
  const beforeSessionIds = await page.evaluate(async () => (
    await window.__helios.storage.listSessionSummaries({ includeFinished: true, includeAllWorkspaces: true })
  ).map((entry) => entry.id));
  const currentBeforeSave = await page.evaluate(() => window.__helios.storage.sessionId ?? null);
  await newSessionButton.click();
  await expect.poll(
    () => page.evaluate((knownIds) => (
      window.__helios.storage.listSessionSummaries({ includeFinished: true, includeAllWorkspaces: true })
        .then((sessions) => sessions.find((entry) => entry?.id && !knownIds.includes(entry.id))?.id ?? null)
    ), beforeSessionIds),
    { timeout: 15000 },
  ).not.toBeNull();
  const activeSessionId = await page.evaluate(() => window.__helios.storage.sessionId ?? null);
  expect(activeSessionId).toBe(currentBeforeSave);
  // One notice at a time: "Saved a copy of the workspace" took the place of the offer (0.12 kept its prompt
  // until it was answered). The row of the earlier session stays in the list.
  await expect(page.locator('helios-notice').filter({ hasText: 'Saved a copy of the workspace' })).toBeVisible();
  await expect(resumePrompt).toBeHidden();

  const list = await openWorkspaceList(page);
  const previousRow = workspaceRow(list, previousSessionId);
  await expect(previousRow).toBeVisible();
  await expect(previousRow).not.toContainText(workspaceId);
  await expect(previousRow.getByRole('button', { name: /^Open / })).toContainText('Grid 180');
  // The 0.12 row was "name - date". A row of the workspace list is the name and the counts of the network.
  await expect(previousRow.getByRole('button', { name: /^Open / })).toContainText('180 nodes');
  const deletePreviousButton = page.getByRole('dialog', { name: 'Manage workspace' }).getByRole('button', { name: 'Delete' });
  await previousRow.getByRole('button', { name: /^Manage / }).click();
  await expect(deletePreviousButton).toBeVisible();
  await deletePreviousButton.click();
  const confirmDelete = page.getByRole('alertdialog', { name: 'Delete workspace' });
  await expect(confirmDelete).toContainText('Delete');
  await confirmDelete.getByRole('button', { name: 'Cancel' }).click();
  await page.keyboard.press('Escape');
  await openWorkspaceList(page);
  await expect(previousRow).toBeVisible();
  await previousRow.getByRole('button', { name: /^Open / }).click();
  await expect.poll(() => page.evaluate(() => window.__helios.network.nodeCount), { timeout: 15000 }).toBe(180);
  await expect.poll(
    () => page.evaluate(() => window.__helios.storage.status()?.networkData?.status ?? null),
    { timeout: 15000 },
  ).toBe('saved');

  // 0.12 deleted the resumed session while it was shown. The workspace that is open has no "Delete": another
  // one is opened first, and the resumed one is deleted from its row.
  const resumedList = await openWorkspaceList(page);
  const resumedRow = workspaceRow(resumedList, previousSessionId);
  await expect(resumedRow).toContainText('Current');
  await resumedRow.getByRole('button', { name: /^Manage / }).click();
  const manageResumed = page.getByRole('dialog', { name: 'Manage workspace' });
  await expect(manageResumed.getByRole('button', { name: 'Save a copy' })).toBeVisible();
  await expect(manageResumed.getByRole('button', { name: 'Delete' })).toHaveCount(0);
  await manageResumed.getByRole('button', { name: 'Close dialog' }).click();
  await expect(manageResumed).toHaveCount(0);
  await workspaceRow(await openWorkspaceList(page), currentId).getByRole('button', { name: /^Open / }).click();
  await expect.poll(() => page.evaluate(() => window.__helios.storage.sessionId ?? null), { timeout: 15000 }).toBe(currentId);
  await openWorkspaceList(page);
  await expect(resumedRow).toBeVisible();
  await resumedRow.getByRole('button', { name: /^Manage / }).click();
  await page.getByRole('dialog', { name: 'Manage workspace' }).getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog', { name: 'Delete workspace' }).getByRole('button', { name: 'Delete' }).click();
  await expect(resumedRow).toBeHidden();
  await expect.poll(() => page.evaluate((id) => (
    window.__helios.storage.getSession(id).then((session) => session == null)
  ), previousSessionId), { timeout: 10000 }).toBe(true);
});

test('Data Session Save Session restores saved camera pose and controls', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const sessionId = `interface-session-camera-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const workspaceId = `interface-session-camera-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await page.goto(sessionUrl(sessionId, 180, workspaceId, { documents: true }));
  await waitForHelios(page);
  await performInterfaceChanges(page);
  const savedCamera = await collectState(page, sessionId);
  expect(savedCamera.cameraControls.autoFit).toBe(false);
  expect(Math.hypot(...savedCamera.cameraPose.pan2D)).toBeGreaterThan(1);

  // 0.12 "Save Session" in the Session tab: "Save a copy" in "Manage workspace" of the open workspace.
  const dataPanel = await openWorkspaceList(page);
  await workspaceRow(dataPanel, sessionId).getByRole('button', { name: /^Manage / }).click();
  const saveSessionButton = page.getByRole('dialog', { name: 'Manage workspace' }).getByRole('button', { name: 'Save a copy' });
  const beforeSessionIds = await page.evaluate(async () => (
    await window.__helios.storage.listSessionSummaries({ includeFinished: true, includeAllWorkspaces: true })
  ).map((entry) => entry.id));
  await saveSessionButton.click();
  await expect.poll(
    () => page.evaluate((knownIds) => (
      window.__helios.storage.listSessionSummaries({ includeFinished: true, includeAllWorkspaces: true })
        .then((sessions) => sessions.find((entry) => entry?.id && !knownIds.includes(entry.id))?.id ?? null)
    ), beforeSessionIds),
    { timeout: 15000 },
  ).not.toBeNull();

  const snapshotSessionId = await page.evaluate((knownIds) => (
    window.__helios.storage.listSessionSummaries({ includeFinished: true, includeAllWorkspaces: true })
      .then((sessions) => sessions.find((entry) => entry?.id && !knownIds.includes(entry.id))?.id ?? null)
  ), beforeSessionIds);
  expect(snapshotSessionId).toBeTruthy();

  await page.evaluate(() => {
    const helios = window.__helios;
    helios.setCameraPose?.({ zoom: 0.5, pan2D: [0, 0, 0] }, { source: 'test', manual: true });
    helios.cameraControls?.({ autoFit: true });
  });
  const changedCamera = await collectState(page, sessionId);
  expect(changedCamera.cameraControls.autoFit).toBe(true);
  expect(Math.hypot(...changedCamera.cameraPose.pan2D)).toBeLessThan(1);

  const list = await openWorkspaceList(page);
  const snapshotRow = workspaceRow(list, snapshotSessionId);
  await expect(snapshotRow).toBeVisible();
  await snapshotRow.getByRole('button', { name: /^Open / }).click();
  await expect.poll(
    () => page.evaluate(() => window.__helios.storage.sessionId ?? null),
    { timeout: 15000 },
  ).toBe(snapshotSessionId);
  const restoredCamera = await collectState(page, snapshotSessionId);
  expect(restoredCamera.cameraControls.autoFit).toBe(false);
  expect(restoredCamera.cameraPose.zoom).toBeCloseTo(savedCamera.cameraPose.zoom, 3);
  expect(restoredCamera.cameraPose.pan2D[0]).toBeCloseTo(savedCamera.cameraPose.pan2D[0], 1);
  expect(restoredCamera.cameraPose.pan2D[1]).toBeCloseTo(savedCamera.cameraPose.pan2D[1], 1);
});

test('main example without a session id creates a new URL session and offers previous sessions', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const previousSessionId = `interface-no-url-old-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const workspaceId = `interface-no-url-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await page.goto(sessionUrl(previousSessionId, 180, workspaceId, { documents: true }));
  await waitForHelios(page);
  await page.evaluate(async () => {
    await window.__helios.storage.flush({
      includeNetwork: true,
      network: { format: 'xnet' },
      snapshotLayoutRuntime: false,
    });
  });
  await waitForStoredSessionNetwork(page, previousSessionId);

  await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=220&restoreNetwork=1&maxSessionBytes=0&workspaceId=${encodeURIComponent(workspaceId)}&${STUDIO}`);
  await waitForHelios(page);
  const currentSessionId = await page.evaluate(() => new URL(window.location.href).searchParams.get('sessionId'));
  expect(currentSessionId).toBeTruthy();
  expect(currentSessionId).not.toBe(previousSessionId);

  const prompt = resumeNotice(page);
  await expect(prompt).toBeVisible();
  // 0.12 "Start Fresh": the notice has no such button; an edit after a press is the answer (file 13, section 4,
  // "Resuming", rule 3). Panning the graph is one.
  await panCanvas(page, 72, 31);
  await expect(prompt).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__helios.network.nodeCount), { timeout: 15000 }).toBe(220);
  await expect.poll(
    () => page.evaluate(() => new URL(window.location.href).searchParams.get('sessionId')),
    { timeout: 15000 },
  ).toBe(currentSessionId);
});

test('generated URL session autosync restores first-run camera and appearance changes', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const workspaceId = `interface-generated-autosync-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await page.goto(`/?renderer=webgl&mode=2d&nodes=800&restoreNetwork=1&maxSessionBytes=0&workspaceId=${encodeURIComponent(workspaceId)}&${STUDIO_ENGINE_SESSION}`);
  await waitForHelios(page);
  const sessionId = await page.evaluate(() => new URL(window.location.href).searchParams.get('sessionId'));
  expect(sessionId).toBeTruthy();
  await page.evaluate(() => {
    window.__helios.storage.configureSession?.({ autosyncInteractionIdleMs: 300 });
  });

  await panCanvas(page, 88, 39);
  await page.evaluate(() => {
    window.__helios.nodeSizeScale?.(1.42);
  });
  const changed = await collectState(page, sessionId);
  expect(changed.cameraControls.autoFit).toBe(false);
  expect(Math.hypot(...changed.cameraPose.pan2D)).toBeGreaterThan(1);
  expect(changed.nodeSizeStatus?.state).toBe('changed');

  await expect.poll(async () => page.evaluate(async (id) => {
    const helios = window.__helios;
    const session = await helios.storage.getSession(id);
    const payload = session?.payload?.visualizationState?.payload ?? {};
    const overrides = payload.storageState?.state?.overrides ?? {};
    return {
      nodeSizeScale: overrides['appearance.nodeStyle.sizeScale']
        ?? overrides['behaviors.appearance.nodeSizeScale']
        ?? null,
      autoFit: payload.cameraControlState?.autoFit,
      pan2D: Array.from(payload.cameraState?.pan2D ?? []),
    };
  }, sessionId), { timeout: 30000 }).toMatchObject({
    nodeSizeScale: 1.42,
    autoFit: false,
    pan2D: [
      expect.closeTo(changed.cameraPose.pan2D[0], 1),
      expect.closeTo(changed.cameraPose.pan2D[1], 1),
      expect.closeTo(changed.cameraPose.pan2D[2] ?? 0, 1),
    ],
  });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForHelios(page);
  const restored = await collectState(page, sessionId);

  expect(restored.status?.sessionId).toBe(sessionId);
  expect(restored.cameraControls.autoFit).toBe(false);
  expect(restored.cameraPose.pan2D[0]).toBeCloseTo(changed.cameraPose.pan2D[0], 1);
  expect(restored.cameraPose.pan2D[1]).toBeCloseTo(changed.cameraPose.pan2D[1], 1);
  expect(restored.nodeSizeScale).toBeCloseTo(1.42, 2);
  expect(restored.nodeSizeStatus?.state).toBe('changed');
});

test('resume prompt stays inside the visible graph area with a right dock at narrow width', async ({ page }) => {
  await page.setViewportSize({ width: 980, height: 900 });
  const previousSessionId = `interface-prompt-narrow-old-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const currentSessionId = `interface-prompt-narrow-new-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const workspaceId = `interface-prompt-narrow-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await page.goto(sessionUrl(previousSessionId, 180, workspaceId, { documents: true }));
  await waitForHelios(page);
  await page.evaluate(async () => {
    window.__heliosUI.open('mapping', { place: 'right' });
    await window.__helios.storage.flush({
      includeNetwork: true,
      network: { format: 'xnet' },
      snapshotLayoutRuntime: false,
    });
  });

  await page.goto(sessionUrl(currentSessionId, 220, workspaceId, { documents: true }));
  await waitForHelios(page);
  await page.evaluate(() => window.__heliosUI.open('mapping', { place: 'right' }));
  const prompt = resumeNotice(page);
  await expect(prompt).toBeHidden();

  await page.goto(`/?renderer=webgl&layout=none&mode=2d&nodes=220&session=1&restoreNetwork=1&maxSessionBytes=0&workspaceId=${encodeURIComponent(workspaceId)}&${STUDIO}`);
  await waitForHelios(page);
  await page.evaluate(() => window.__heliosUI.open('mapping', { place: 'right' }));
  await expect(page.getByRole('group', { name: 'Right dock' })).toBeVisible();
  await expect(prompt).toBeVisible();

  const metrics = await prompt.evaluate((el) => {
    const promptRect = el.getBoundingClientRect();
    const dockLeft = document.querySelector('[role="group"][aria-label="Right dock"]').getBoundingClientRect().left;
    const buttonRects = Array.from(el.querySelectorAll('button')).flatMap((button) => {
      const rect = button.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return [];
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
      };
    });
    return {
      prompt: {
        left: promptRect.left,
        right: promptRect.right,
        top: promptRect.top,
        bottom: promptRect.bottom,
      },
      dockLeft,
      buttonRects,
    };
  });

  expect(metrics.prompt.right).toBeLessThanOrEqual(metrics.dockLeft + 1);
  for (const button of metrics.buttonRects) {
    expect(button.left).toBeGreaterThanOrEqual(metrics.prompt.left - 1);
    expect(button.right).toBeLessThanOrEqual(metrics.prompt.right + 1);
    expect(button.top).toBeGreaterThanOrEqual(metrics.prompt.top - 1);
    expect(button.bottom).toBeLessThanOrEqual(metrics.prompt.bottom + 1);
  }
});

test('quick controls stay inside the visible graph area with a right dock at narrow width', async ({ page }) => {
  await page.setViewportSize({ width: 980, height: 900 });
  const sessionId = `interface-quick-controls-right-dock-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const workspaceId = `interface-quick-controls-right-dock-workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await page.goto(sessionUrl(sessionId, 220, workspaceId));
  await waitForHelios(page);
  await page.evaluate(() => window.__heliosUI.open('mapping', { place: 'right' }));
  await expect(page.getByRole('group', { name: 'Right dock' })).toBeVisible();

  // The 0.12 quick controls are the canvas toolbar.
  const controls = page.getByRole('toolbar', { name: 'Canvas tools' }).first();
  await expect(controls).toBeVisible();

  const metrics = await controls.evaluate((el) => {
    const controlsRect = el.getBoundingClientRect();
    const dockLeft = document.querySelector('[role="group"][aria-label="Right dock"]').getBoundingClientRect().left;
    const buttonRects = Array.from(el.querySelectorAll('button')).flatMap((button) => {
      const rect = button.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return [];
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
      };
    });
    return {
      controls: {
        left: controlsRect.left,
        right: controlsRect.right,
        top: controlsRect.top,
        bottom: controlsRect.bottom,
      },
      dockLeft,
      buttonRects,
    };
  });

  expect(metrics.controls.right).toBeLessThanOrEqual(metrics.dockLeft + 1);
  for (const button of metrics.buttonRects) {
    expect(button.left).toBeGreaterThanOrEqual(metrics.controls.left - 1);
    expect(button.right).toBeLessThanOrEqual(metrics.controls.right + 1);
    expect(button.top).toBeGreaterThanOrEqual(metrics.controls.top - 1);
    expect(button.bottom).toBeLessThanOrEqual(metrics.controls.bottom + 1);
  }
});

// 0.12 had "compact dock resize keeps graph viewport aligned with the resized panel" here: in compact mode a dock
// pushed the render viewport, and the panel could be widened past 430 pixels at 980. A dock of the workspace lies
// over the graph and the engine is told the room it takes (`overlayInsets`); up to 1180 pixels a dock is at most
// 29% of the workspace. The checks of that are docks-insets-01 to -03 (tests/ui-workspace-panels.spec.js,
// tests/ui-checks-07.spec.js, tests/ui-insets.test.js) and the width limit in tests/ui-docks.spec.js.

test('restores interface and camera changes after changing controls then immediately reloading', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const sessionId = `interface-change-reload-${Date.now()}-${Math.random().toString(36).slice(2)}`;

  await page.goto(sessionUrl(sessionId, 180));
  await waitForHelios(page);
  await expect.poll(() => page.evaluate(() => window.__helios.network.nodeCount)).toBe(180);

  await performInterfaceChanges(page);
  const changed = await collectState(page, sessionId);
  expect(changed.shaded).toBe(true);
  expect(changed.cameraControls.autoFit).toBe(false);
  expect(Math.hypot(...changed.cameraPose.pan2D)).toBeGreaterThan(1);
  await page.evaluate(async () => {
    await window.__helios.storage.flush({
      includeNetwork: true,
      network: { format: 'zxnet' },
      snapshotLayoutRuntime: true,
    });
  });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitForHelios(page);

  const restored = await collectState(page, sessionId);
  await testInfo.attach('change-then-immediate-reload-state', {
    body: JSON.stringify({ changed, restored }, null, 2),
    contentType: 'application/json',
  });
  expect(restored.nodeCount).toBe(180);
  expect(restored.shaded).toBe(true);
  expect(restored.cameraControls.autoFit).toBe(false);
  expect(restored.status.overrideCount).toBeGreaterThan(0);
  expect(restored.cameraPose.zoom).toBeCloseTo(changed.cameraPose.zoom, 3);
  expect(restored.cameraPose.pan2D[0]).toBeCloseTo(changed.cameraPose.pan2D[0], 1);
  expect(restored.cameraPose.pan2D[1]).toBeCloseTo(changed.cameraPose.pan2D[1], 1);
});

test('restores an opened network, interface controls, and panned camera after reload', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const sessionId = `interface-persistence-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const networkFile = await writeNetworkFile(page, testInfo);

  await page.goto(sessionUrl(sessionId, 180));
  await waitForHelios(page);
  await expect.poll(() => page.evaluate(() => window.__helios.network.nodeCount)).toBe(180);

  // The 0.12 Data panel's file field: "Open network" in the rail opens the file chooser.
  const chooser = page.waitForEvent('filechooser');
  await page.locator('helios-navigation-rail').getByRole('button', { name: 'Open network' }).click();
  await (await chooser).setFiles(networkFile);
  await expect.poll(() => page.evaluate(() => window.__helios.network.nodeCount)).toBe(64);
  const loadedSessionId = await page.evaluate(() => window.__helios.storage.status().sessionId);
  expect(loadedSessionId).not.toBe(sessionId);
  await expect.poll(() => page.evaluate(async (oldId) => {
    const oldSession = await window.__helios.storage.getSession(oldId);
    return oldSession?.payload?.session?.id === oldId;
  }, sessionId)).toBe(true);
  await expect.poll(() => page.evaluate(() => new URL(window.location.href).searchParams.get('sessionId'))).toBe(loadedSessionId);

  await performInterfaceChanges(page);
  await page.waitForTimeout(400);

  const beforeReload = await page.evaluate(async () => {
    const helios = window.__helios;
    await helios.storage.flush({
      includeNetwork: true,
      network: { format: 'zxnet' },
      snapshotLayoutRuntime: false,
    });
    return true;
  });
  expect(beforeReload).toBe(true);

  const saved = await collectState(page, loadedSessionId);
  await testInfo.attach('saved-interface-persistence-state', {
    body: JSON.stringify(saved, null, 2),
    contentType: 'application/json',
  });
  expect(saved.nodeCount).toBe(64);
  expect(saved.shaded).toBe(true);
  expect(saved.cameraControls.autoFit).toBe(false);
  expect(Math.hypot(...saved.cameraPose.pan2D)).toBeGreaterThan(1);
  expect(saved.status.networkData.status).toBe('saved');
  expect(saved.storedSession.networkFormat).toBe('zxnet');
  expect(saved.storedSession.networkBytes).toBeGreaterThan(100);

  await page.goto('/tests/fixtures/blank.html');
  await page.goto(sessionUrl(loadedSessionId, 220));
  await waitForHelios(page);
  await expect.poll(() => page.evaluate(() => window.__helios.network.nodeCount)).toBe(64);
  await expect.poll(
    () => page.evaluate(() => window.__helios.storage.status()?.networkData?.status ?? null),
    { timeout: 15000 },
  ).toBe('saved');

  const restored = await collectState(page, loadedSessionId);
  await testInfo.attach('restored-interface-persistence-state', {
    body: JSON.stringify(restored, null, 2),
    contentType: 'application/json',
  });
  expect(restored.nodeCount).toBe(64);
  expect(restored.shaded).toBe(true);
  expect(restored.cameraControls.autoFit).toBe(false);
  expect(restored.status.overrideCount).toBeGreaterThan(0);
  expect(restored.status.networkData.status).toBe('saved');
  expect(restored.storedSession.networkFormat).toBe('zxnet');
  expect(restored.storedSession.networkBytes).toBeGreaterThan(100);
  expect(restored.cameraPose.mode).toBe(saved.cameraPose.mode);
  expect(restored.cameraPose.projection).toBe(saved.cameraPose.projection);
  expect(restored.cameraPose.zoom).toBeCloseTo(saved.cameraPose.zoom, 3);
  expect(restored.cameraPose.pan2D[0]).toBeCloseTo(saved.cameraPose.pan2D[0], 1);
  expect(restored.cameraPose.pan2D[1]).toBeCloseTo(saved.cameraPose.pan2D[1], 1);
});
