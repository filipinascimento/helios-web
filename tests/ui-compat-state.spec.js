// Saved state written by the real 0.12.1 build: docs/ui/spec/14_compatibility.md, section 11 ("Saved state, sessions
// and responsive modes") and the checks compat-state-01 and compat-state-02; docs/ui/spec/13_shell_and_documents.md,
// section 6 (the `SessionCatalog`). The fixtures in tests/fixtures/compat-0.12.1/ were written by 0.12.1 itself
// (scripts/ui-compat-fixtures.mjs); every expectation below comes from its expected.json.
import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { watchPage } from './ui-helpers.js';

const FIXTURES = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'compat-0.12.1');
const STORAGE = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'sessions.json'), 'utf8'));
const EXPECTED = JSON.parse(fs.readFileSync(path.join(FIXTURES, 'expected.json'), 'utf8'));
const ZXNET = path.join(FIXTURES, 'state.zxnet');

test.describe.configure({ timeout: 90000 });

// Section 6.2: the panel of 0.12, by the id its saved state holds, and the panel (or section shown as a panel) it
// opens now. A section shown as a panel has the section's id as its key.
const PANEL_OF_0_12 = Object.freeze({
  'helios-ui-demo': 'scene',
  'helios-ui-data': 'data',
  'helios-ui-mappers': 'mapping',
  'helios-ui-legends': 'legends',
  'helios-ui-layout': 'layout',
  'helios-ui-camera': 'camera',
  'helios-ui-filter': 'filters',
  'helios-ui-selection': 'inspect',
  'helios-ui-inspector': 'inspect',
  'helios-ui-metrics': 'analyze',
  'helios-ui-debug': 'workspace',
});

// What the 0.12 state says, in the panels of now: each side's keys in order, the collapsed ones, the closed ones.
function expectedArrangement(uiState) {
  const docks = { left: [], right: [] };
  const seen = new Set();
  for (const side of ['left', 'right']) {
    for (const id of uiState.dockOrder[side]) {
      const key = PANEL_OF_0_12[id];
      if (!key || seen.has(key)) continue;
      seen.add(key);
      docks[side].push(key);
    }
  }
  const collapsed = Object.entries(uiState.panels)
    .filter(([, saved]) => saved.collapsed === true)
    .map(([id]) => PANEL_OF_0_12[id]);
  const closed = EXPECTED.arrangement.closed.map((id) => PANEL_OF_0_12[id]);
  return { docks, collapsed, closed };
}

// Writes the dumped IndexedDB databases and localStorage keys of 0.12.1 into this origin. Runs on a blank page of
// the origin, before any page of the app.
async function restoreStorage(page) {
  await page.goto('/tests/fixtures/blank.html');
  await page.evaluate(async (dump) => {
    const request = (req) => new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      req.onblocked = () => reject(new Error('blocked'));
    });
    const decode = (value) => {
      if (value == null || typeof value !== 'object') return value;
      if (Array.isArray(value)) return value.map(decode);
      if (typeof value.$type === 'string') {
        if (value.$type === 'Date') return new Date(value.value);
        const text = atob(value.base64);
        const bytes = new Uint8Array(text.length);
        for (let i = 0; i < text.length; i += 1) bytes[i] = text.charCodeAt(i);
        if (value.$type === 'ArrayBuffer') return bytes.buffer;
        if (value.$type === 'Blob') return new Blob([bytes], { type: value.mime ?? '' });
        const View = globalThis[value.$type];
        if (value.$type === 'DataView') return new DataView(bytes.buffer);
        return new View(bytes.buffer, 0, bytes.byteLength / View.BYTES_PER_ELEMENT);
      }
      const out = {};
      for (const [key, item] of Object.entries(value)) out[key] = decode(item);
      return out;
    };
    for (const database of dump.databases) {
      await request(indexedDB.deleteDatabase(database.name));
      const open = indexedDB.open(database.name, database.version);
      open.onupgradeneeded = () => {
        const db = open.result;
        for (const store of database.stores) {
          const created = db.createObjectStore(store.name, {
            ...(store.keyPath != null ? { keyPath: store.keyPath } : {}),
            autoIncrement: store.autoIncrement,
          });
          for (const index of store.indexes) {
            created.createIndex(index.name, index.keyPath, { unique: index.unique, multiEntry: index.multiEntry });
          }
        }
      };
      const db = await request(open);
      for (const store of database.stores) {
        const tx = db.transaction(store.name, 'readwrite');
        const objectStore = tx.objectStore(store.name);
        for (const record of store.records) {
          if (store.keyPath != null) objectStore.put(decode(record.value));
          else objectStore.put(decode(record.value), record.key);
        }
        await new Promise((resolve, reject) => {
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
        });
      }
      db.close();
    }
    localStorage.clear();
    for (const [key, value] of Object.entries(dump.localStorage)) localStorage.setItem(key, value);
  }, { databases: STORAGE.databases, localStorage: STORAGE.localStorage });
}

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
    const ui = window.__heliosUI ?? helios.ui;
    if (!ui) return false;
    await ui.ready;
    return true;
  }, null, { timeout: 60000 });
}

// The studio with documents, in the workspace of the fixture, on a session of its own.
function studioUrl({ nodes = 49, sessionId = null } = {}) {
  const params = new URLSearchParams({
    renderer: 'webgl',
    layout: 'none',
    mode: '2d',
    dataset: 'grid',
    nodes: String(nodes),
    session: '1',
    restoreNetwork: '1',
    maxSessionBytes: '0',
    workspaceId: EXPECTED.workspaceId,
    interface: 'studio',
  });
  if (sessionId) params.set('sessionId', sessionId);
  return `/?${params.toString()}`;
}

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

// What the page shows, read through public API (the engine's accessors, `ui.arrangement`, `ui.serializeState()`).
// Runs in the page.
function readShown() {
  return window.__heliosUI.ready.then(() => {
    const helios = window.__helios;
    const ui = window.__heliosUI;
    const channel = (mapper, name) => {
      const config = mapper?.defaultMapper?.getChannel?.(name) ?? null;
      if (!config) return null;
      return JSON.parse(JSON.stringify({
        type: config.type ?? null,
        attributes: config.attributes ?? null,
        colormap: typeof config.colormap === 'string' ? config.colormap : null,
        domain: config.domain ?? null,
        range: config.range ?? null,
      }));
    };
    const pose = helios.cameraPose?.() ?? {};
    const labels = helios.labels?.() ?? {};
    const arrangement = ui.arrangement;
    const open = arrangement.openKeys();
    const serialized = ui.serializeState();
    return {
      sessionId: helios.storage?.sessionId ?? null,
      nodeCount: helios.network.nodeCount,
      edgeCount: helios.network.edgeCount,
      mapping: { nodeColor: channel(helios.nodeMapper, 'color'), nodeSize: channel(helios.nodeMapper, 'size') },
      camera: { mode: pose.mode ?? null, zoom: pose.zoom ?? null, pan2D: Array.from(pose.pan2D ?? []) },
      labels: { mode: labels.mode ?? null, source: typeof labels.source === 'string' ? labels.source : null },
      docks: { left: arrangement.keys('left'), right: arrangement.keys('right') },
      open,
      collapsed: open.filter((key) => arrangement.panel(key)?.collapsed === true),
      serializedDocks: {
        left: serialized.arrangement?.docks?.left ?? null,
        right: serialized.arrangement?.docks?.right ?? null,
      },
    };
  });
}

// The panels shown in a dock, in order, as its DOM has them.
function dockPanels(page, side) {
  return page.locator(`helios-dock[data-side="${side}"] helios-panel[panel-id]`)
    .evaluateAll((elements) => elements.map((element) => element.getAttribute('panel-id')));
}

// One warning is the engine's (LabelTransitionManager.rebaseTime, on a network that is replaced, as in
// ui-documents-sessions.spec.js), and the GPU driver's notes are the browser's. Any other warning is a finding.
function expectOnlyKnownWarnings(watch) {
  const engineIssue = (text) => text.startsWith('Scheduler lifecycle listener failed ');
  const browserNote = (text) => text.startsWith('[.WebGL-');
  expect(watch.warnings.filter((text) => !engineIssue(text) && !browserNote(text))).toEqual([]);
}

// The network, the mapping, the camera and the labels that 0.12.1 reported.
function expectSameView(shown, expected) {
  expect(shown.nodeCount).toBe(expected.nodeCount);
  expect(shown.edgeCount).toBe(expected.edgeCount);
  expect(shown.mapping).toEqual(expected.mapping);
  expect(shown.camera.mode).toBe(expected.camera.mode);
  expect(shown.camera.zoom).toBeCloseTo(expected.camera.zoom, 6);
  expect(shown.camera.pan2D.length).toBe(expected.camera.pan2D.length);
  expected.camera.pan2D.forEach((value, i) => expect(shown.camera.pan2D[i]).toBeCloseTo(value, 6));
  expect(shown.labels).toEqual(expected.labels);
}

// "The same panels in the same docks": for every 0.12 panel of the saved state, the panel it maps to by section
// 6.2 is in the dock of the same side, in the same order (among those panels), collapsed where it was collapsed;
// the closed ones are not open. Checked in the arrangement, in `serializeState()` and in the DOM of the docks.
async function expectSamePanels(page, shown, uiState) {
  const want = expectedArrangement(uiState);
  const listed = new Set([...want.docks.left, ...want.docks.right]);
  const among = (keys) => keys.filter((key) => listed.has(key));
  for (const side of ['left', 'right']) {
    expect(among(shown.docks[side]), `arrangement, ${side} dock`).toEqual(want.docks[side]);
    expect(among(shown.serializedDocks[side]), `serializeState(), ${side} dock`).toEqual(want.docks[side]);
    await expect.poll(async () => among(await dockPanels(page, side)), { message: `DOM, ${side} dock` }).toEqual(want.docks[side]);
  }
  expect(shown.collapsed.filter((key) => listed.has(key)).sort()).toEqual([...want.collapsed].sort());
  for (const key of want.collapsed) {
    await expect(page.locator(`helios-panel[panel-id="${key}"]`)).toHaveAttribute('data-collapsed', '');
  }
  for (const key of [...listed].filter((key) => !want.collapsed.includes(key))) {
    await expect(page.locator(`helios-panel[panel-id="${key}"]`)).not.toHaveAttribute('data-collapsed', /.*/);
  }
  for (const key of want.closed) {
    expect(shown.open, `${key} is closed`).not.toContain(key);
    await expect(page.locator(`helios-panel[panel-id="${key}"][data-open]`)).toHaveCount(0);
  }
}

test.describe('saved state written by 0.12.1', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
  });

  test('compat-state-01: a session database written by 0.12.1 lists its sessions and opens one with the same panels in the same docks', async ({ page }) => {
    const watch = watchPage(page);
    await restoreStorage(page);
    await page.goto(studioUrl());
    await waitForHelios(page);

    // The list of workspaces holds both sessions, with their names and the counts of their networks.
    const list = await openWorkspaceList(page);
    for (const session of EXPECTED.sessions) {
      const row = workspaceRow(list, session.id);
      await expect(row).toBeVisible();
      await expect(row).toContainText(session.nickname);
      await expect(row).toContainText(`${session.nodeCount} nodes · ${session.edgeCount} edges`);
    }

    // Opening the arranged one shows its network, its mapping and camera, and its panels where 0.12.1 had them.
    await workspaceRow(list, EXPECTED.arrangedSessionId).getByRole('button', { name: /^Open / }).click();
    await expect.poll(() => page.evaluate(() => window.__helios.storage.sessionId), { timeout: 15000 })
      .toBe(EXPECTED.arrangedSessionId);
    const arranged = EXPECTED.sessions.find((session) => session.id === EXPECTED.arrangedSessionId);
    await expect.poll(() => page.evaluate(() => window.__helios.network.nodeCount), { timeout: 15000 }).toBe(arranged.nodeCount);
    const shown = await page.evaluate(readShown);
    expectSameView(shown, { ...EXPECTED.session, nodeCount: arranged.nodeCount, edgeCount: arranged.edgeCount });
    await expectSamePanels(page, shown, EXPECTED.session.uiState);

    watch.assertClean();
    expectOnlyKnownWarnings(watch);
  });

  test('compat-state-02: a .zxnet file saved by 0.12.1 with attached state opens with its mapping, camera and panels', async ({ page }) => {
    const watch = watchPage(page);
    // Each test has a browser context of its own, so this origin's storage is empty here.
    await page.goto(studioUrl());
    await waitForHelios(page);

    // A person opens the file from the Import tab of the Workspace panel: "Open a network…" and the file chooser.
    await page.evaluate(() => window.__heliosUI.open('workspace', { tab: 'import' }));
    const workspacePanel = page.locator('helios-panel[panel-id="workspace"]');
    await expect(workspacePanel).toBeVisible();
    const chooser = page.waitForEvent('filechooser');
    await workspacePanel.getByRole('button', { name: 'Open a network…' }).click();
    await (await chooser).setFiles(ZXNET);
    await expect.poll(() => page.evaluate(() => window.__helios.network.nodeCount), { timeout: 15000 })
      .toBe(EXPECTED.zxnet.nodeCount);
    await page.waitForFunction(() => window.__heliosUI.documents?.busy === false);

    const shown = await page.evaluate(readShown);
    expectSameView(shown, EXPECTED.zxnet);
    await expectSamePanels(page, shown, EXPECTED.zxnet.uiState);

    watch.assertClean();
    expectOnlyKnownWarnings(watch);
  });

  // The same session named by the address of the page: the engine opens it at start, before the interface has its
  // documents (the engine's pending `uiState`).
  test('a session of 0.12.1 named by the address opens at start with the same panels in the same docks', async ({ page }) => {
    const watch = watchPage(page);
    await restoreStorage(page);
    await page.goto(studioUrl({ sessionId: EXPECTED.arrangedSessionId }));
    await waitForHelios(page);
    const arranged = EXPECTED.sessions.find((session) => session.id === EXPECTED.arrangedSessionId);
    await expect.poll(() => page.evaluate(() => window.__helios.network.nodeCount), { timeout: 15000 }).toBe(arranged.nodeCount);
    const shown = await page.evaluate(readShown);
    expect(shown.sessionId).toBe(EXPECTED.arrangedSessionId);
    expectSameView(shown, { ...EXPECTED.session, nodeCount: arranged.nodeCount, edgeCount: arranged.edgeCount });
    await expectSamePanels(page, shown, EXPECTED.session.uiState);
    watch.assertClean();
    expectOnlyKnownWarnings(watch);
  });
});
