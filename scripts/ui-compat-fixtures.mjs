#!/usr/bin/env node
/**
 * Regenerates the fixtures of `tests/fixtures/compat-0.12.1/` with the real 0.12.1 build.
 *
 * Usage: node scripts/ui-compat-fixtures.mjs <path of a helios-web 0.12.1 checkout with `npm ci` done> [--probe]
 *
 * The script starts that checkout's Vite server on 127.0.0.1:4378 (the one server it starts, stopped at the end),
 * opens the 0.12.1 app page in Chromium and, with the 0.12.1 code only:
 *
 * 1. writes two sessions into the 0.12.1 session store: a plain 5×5 grid, then a 6×6 grid with a node colour
 *    mapping (colormap by `weight`), a node size mapping, a camera pose that is not the default, labels and an
 *    arrangement of the 0.12 panels that is not the default (applied with `ui.restoreState`, a panel closed with
 *    `ui.panelManager.removePanel`);
 * 2. dumps every IndexedDB database of the origin (stores, key paths, indexes, records; binary values as
 *    `{ $type, base64 }`) and every `localStorage` key into `sessions.json`;
 * 3. saves the arranged network as a portable `.zxnet` with attached visualization state, with the call the 0.12.1
 *    Data panel's "Save" button makes (`helios.storage.saveNetworkSnapshot('zxnet', …)`), into `state.zxnet`;
 * 4. writes what the 0.12.1 page reported into `expected.json`.
 *
 * `Math.random` is replaced in the page by a seeded generator, so the attribute values of the networks are the
 * same on every run.
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(HERE, '../tests/fixtures/compat-0.12.1');
const PORT = 4378;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const WORKSPACE_ID = 'compat-0121';

/** The two sessions: the plain one is written first, the arranged one last. */
const PLAIN = Object.freeze({ id: 'compat-0121-plain', nickname: 'Plain grid 0.12.1', nodes: 25 });
const ARRANGED = Object.freeze({ id: 'compat-0121-arranged', nickname: 'Arranged grid 0.12.1', nodes: 36 });

/**
 * The arrangement written with the 0.12 API: `restoreState({ panels, dockOrder })` of the 0.12 `HeliosUI`.
 * Left: Scene, Data, Mappers (moved from the right). Right, in this order: Camera, Layout, Legends (collapsed),
 * Selection. Closed: Metrics and Filter.
 */
const DOCKS = Object.freeze({
  left: ['helios-ui-demo', 'helios-ui-data', 'helios-ui-mappers'],
  right: ['helios-ui-camera', 'helios-ui-layout', 'helios-ui-legends', 'helios-ui-selection'],
});
const COLLAPSED = Object.freeze(['helios-ui-legends']);
const CLOSED = Object.freeze(['helios-ui-metrics', 'helios-ui-filter']);

function appUrl(session) {
  const params = new URLSearchParams({
    renderer: 'webgl',
    layout: 'none',
    mode: '2d',
    dataset: 'grid',
    nodes: String(session.nodes),
    session: '1',
    restoreNetwork: '1',
    maxSessionBytes: '0',
    sessionId: session.id,
    workspaceId: WORKSPACE_ID,
    // No automatic save: the records are the explicit saves below, and nothing overwrites them before the dump.
    autosave: '0',
  });
  return `${ORIGIN}/?${params.toString()}`;
}

// A seeded `Math.random` (mulberry32), installed before any script of the page runs.
const SEEDED_RANDOM = `(() => {
  let state = 0x12c0de;
  Math.random = function seededRandom() {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
})();`;

async function waitForServer(url, child, timeoutMs = 120_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (child.exitCode != null) throw new Error(`the 0.12.1 server exited with code ${child.exitCode}`);
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`the 0.12.1 server did not answer at ${url}`);
}

function startServer(checkout) {
  const vite = path.join(checkout, 'node_modules', 'vite', 'bin', 'vite.js');
  const child = spawn(process.execPath, [vite, '--mode', 'test', '--host', '127.0.0.1', '--port', String(PORT), '--strictPort'], {
    cwd: checkout,
    env: { ...process.env, VITE_HOST: '127.0.0.1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (chunk) => { log += chunk; });
  child.stderr.on('data', (chunk) => { log += chunk; });
  return { child, log: () => log };
}

async function waitForHelios(page) {
  await page.waitForFunction(() => {
    const diag = window.__HELIOS_DIAGNOSTICS__;
    return diag && (diag.ready || diag.error);
  }, null, { timeout: 60_000 });
  const diagnostics = await page.evaluate(() => window.__HELIOS_DIAGNOSTICS__);
  if (diagnostics?.error) throw new Error(`the 0.12.1 page failed: ${diagnostics.error}`);
  await page.waitForFunction(async () => {
    const helios = window.__helios;
    if (!helios?.ready) return false;
    await helios.ready;
    return Boolean(window.__heliosUI);
  }, null, { timeout: 60_000 });
}

// What the page shows, read with the 0.12.1 API. Runs in the page.
async function readShown() {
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
  return {
    nodeCount: helios.network.nodeCount,
    edgeCount: helios.network.edgeCount,
    mapping: {
      nodeColor: channel(helios.nodeMapper, 'color'),
      nodeSize: channel(helios.nodeMapper, 'size'),
    },
    camera: {
      mode: pose.mode ?? null,
      zoom: pose.zoom ?? null,
      pan2D: Array.from(pose.pan2D ?? []),
    },
    labels: { mode: labels.mode ?? null, source: typeof labels.source === 'string' ? labels.source : null },
    uiState: JSON.parse(JSON.stringify(ui.serializeState())),
  };
}

// Every IndexedDB database of the origin and every localStorage key. Runs in the page.
async function dumpStorage() {
  const toBase64 = (bytes) => {
    let text = '';
    for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(text);
  };
  const encode = async (value) => {
    if (value == null || typeof value !== 'object') return value;
    if (value instanceof ArrayBuffer) return { $type: 'ArrayBuffer', base64: toBase64(new Uint8Array(value)) };
    if (ArrayBuffer.isView(value)) {
      return {
        $type: value.constructor.name,
        base64: toBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)),
      };
    }
    if (value instanceof Blob) {
      return { $type: 'Blob', mime: value.type, base64: toBase64(new Uint8Array(await value.arrayBuffer())) };
    }
    if (value instanceof Date) return { $type: 'Date', value: value.toISOString() };
    if (value instanceof Map || value instanceof Set) throw new Error('a Map or Set in a stored record is not handled');
    if (Array.isArray(value)) return Promise.all(value.map(encode));
    const out = {};
    for (const [key, item] of Object.entries(value)) out[key] = await encode(item);
    return out;
  };
  const request = (req) => new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const databases = [];
  for (const info of await indexedDB.databases()) {
    const db = await request(indexedDB.open(info.name));
    const stores = [];
    for (const storeName of Array.from(db.objectStoreNames)) {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const keys = await request(store.getAllKeys());
      const values = await request(store.getAll());
      const indexes = Array.from(store.indexNames).map((name) => {
        const index = store.index(name);
        return { name, keyPath: index.keyPath, unique: index.unique, multiEntry: index.multiEntry };
      });
      const records = [];
      for (let i = 0; i < values.length; i += 1) records.push({ key: keys[i], value: await encode(values[i]) });
      stores.push({ name: storeName, keyPath: store.keyPath, autoIncrement: store.autoIncrement, indexes, records });
    }
    databases.push({ name: db.name, version: db.version, stores });
    db.close();
  }
  const localStorageDump = {};
  for (let i = 0; i < localStorage.length; i += 1) {
    const key = localStorage.key(i);
    localStorageDump[key] = localStorage.getItem(key);
  }
  return { databases, localStorage: localStorageDump };
}

async function writeSession(page, session, arrange) {
  await page.goto(appUrl(session));
  await waitForHelios(page);
  if (arrange) {
    await page.evaluate(async ({ docks, collapsed, closed }) => {
      const helios = window.__helios;
      const ui = window.__heliosUI;
      // A node colour mapping by `weight` with a named colormap, and a node size mapping.
      helios.nodeMapper.channel('color').from('weight').colormap('viridis', { domain: [0, 1] }).done();
      helios.nodeMapper.channel('size').from('weight').linear([0, 1], [2, 9]).done();
      // Labels from the `label` attribute.
      helios.labels({ mode: 'auto', source: 'label' });
      // A 2D camera pose that is not the default: zoomed in and panned.
      helios.setCameraPose({ zoom: 2.5, pan2D: [40, -25] }, { source: 'ui' });
      // The panels: the 0.12 state shape, applied by the 0.12 `restoreState`.
      const current = ui.serializeState();
      const panels = {};
      for (const id of [...docks.left, ...docks.right]) {
        const saved = current.panels[id];
        if (!saved) throw new Error(`the 0.12.1 page has no panel ${id}`);
        panels[id] = {
          ...saved,
          dock: docks.left.includes(id) ? 'top-left' : 'top-right',
          collapsed: collapsed.includes(id),
        };
      }
      ui.restoreState({ panels, dockOrder: { left: docks.left, right: docks.right } });
      for (const id of closed) ui.panelManager.removePanel(id);
    }, { docks: DOCKS, collapsed: COLLAPSED, closed: CLOSED });
    await page.waitForTimeout(300);
  }
  const shown = await page.evaluate(readShown);
  await page.evaluate(async ({ nickname, full }) => {
    const storage = window.__helios.storage;
    if (full) {
      // A save with the whole visualization state, the interface's `serializeState()` included. 0.12.1 writes the
      // panels into a session only with `fullVisualizationState: true`: its autosave, its Sync button and its
      // "Save Session" button write the sparse state, whose `uiState` is `{}`.
      await storage.saveSession({
        id: storage.sessionId,
        nickname,
        networkFormat: 'xnet',
        includeNetwork: true,
        includePositions: true,
        fullVisualizationState: true,
        captureThumbnail: false,
        retention: { enabled: false },
      });
    } else {
      // What the Sync button of the 0.12.1 Data panel writes (sparse state), with a nickname.
      await storage.sync({
        includeNetwork: true,
        includePositions: true,
        network: { format: 'xnet' },
        captureThumbnail: false,
        retention: { enabled: false },
        nickname,
      });
    }
  }, { nickname: session.nickname, full: arrange });
  const stored = await page.evaluate(async (id) => {
    const record = await window.__helios.storage.getSession(id);
    return {
      nickname: record?.payload?.session?.nickname ?? null,
      networkBytes: record?.payload?.networkData?.data?.byteLength ?? 0,
      uiState: JSON.parse(JSON.stringify(record?.payload?.uiState ?? null)),
    };
  }, session.id);
  if (stored.nickname !== session.nickname) throw new Error(`session ${session.id} was stored without its nickname`);
  if (!(stored.networkBytes > 0)) throw new Error(`session ${session.id} was stored without its network`);
  return { shown, stored };
}

async function main() {
  const args = process.argv.slice(2);
  const checkout = args.find((arg) => !arg.startsWith('--'));
  const probe = args.includes('--probe');
  if (!checkout) {
    console.error('usage: node scripts/ui-compat-fixtures.mjs <0.12.1 checkout> [--probe]');
    process.exit(2);
  }
  const root = path.resolve(checkout);
  const pkg = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'));
  if (pkg.version !== '0.12.1') throw new Error(`${root} is version ${pkg.version}, not 0.12.1`);
  let commit = null;
  try {
    commit = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    commit = null;
  }

  const server = startServer(root);
  let browser = null;
  try {
    await waitForServer(`${ORIGIN}/`, server.child);
    browser = await chromium.launch();
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addInitScript(SEEDED_RANDOM);
    const page = await context.newPage();
    const problems = [];
    page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') problems.push(`console.error: ${message.text()}`);
    });

    const plain = await writeSession(page, PLAIN, false);
    const arranged = await writeSession(page, ARRANGED, true);

    // The portable file, with the options of the 0.12.1 Data panel's "Save" button (`src/ui/HeliosUI.js` 3341).
    const zxnet = await page.evaluate(async () => {
      const helios = window.__helios;
      const blob = await helios.storage.saveNetworkSnapshot('zxnet', {
        output: 'blob',
        includeVisualization: true,
        includeCurrentPositions: true,
        fullVisualizationState: true,
        layoutRuntime: { preferDelegate: true },
        storage: { includeJournal: false },
      });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    });
    const afterSave = await page.evaluate(readShown);

    if (probe) {
      console.log(JSON.stringify({ plain, arranged, afterSave, zxnetBytes: zxnet.length, problems }, null, 2));
      return;
    }

    const dump = await page.evaluate(dumpStorage);
    if (problems.length) throw new Error(`the 0.12.1 page reported problems:\n${problems.join('\n')}`);
    if (!Object.keys(arranged.stored.uiState?.panels ?? {}).length) throw new Error('the arranged session holds no panels');

    const sessions = {
      schema: 'helios-web.compat-fixture.storage',
      version: 1,
      origin: ORIGIN,
      writtenBy: { package: 'helios-web', version: pkg.version, commit },
      ...dump,
    };
    const expected = {
      schema: 'helios-web.compat-fixture.expected',
      version: 1,
      writtenBy: { package: 'helios-web', version: pkg.version, commit },
      workspaceId: WORKSPACE_ID,
      arrangedSessionId: ARRANGED.id,
      sessions: [PLAIN, ARRANGED].map((session, i) => {
        const result = i === 0 ? plain : arranged;
        return {
          id: session.id,
          nickname: session.nickname,
          nodeCount: result.shown.nodeCount,
          edgeCount: result.shown.edgeCount,
        };
      }),
      arrangement: { docks: DOCKS, collapsed: COLLAPSED, closed: CLOSED },
      session: {
        mapping: arranged.shown.mapping,
        camera: arranged.shown.camera,
        labels: arranged.shown.labels,
        uiState: arranged.stored.uiState,
      },
      zxnet: {
        nodeCount: afterSave.nodeCount,
        edgeCount: afterSave.edgeCount,
        mapping: afterSave.mapping,
        camera: afterSave.camera,
        labels: afterSave.labels,
        uiState: afterSave.uiState,
      },
    };
    await fs.mkdir(OUT_DIR, { recursive: true });
    await fs.writeFile(path.join(OUT_DIR, 'sessions.json'), `${JSON.stringify(sessions, null, 1)}\n`);
    await fs.writeFile(path.join(OUT_DIR, 'expected.json'), `${JSON.stringify(expected, null, 2)}\n`);
    await fs.writeFile(path.join(OUT_DIR, 'state.zxnet'), Buffer.from(zxnet));
    for (const name of ['sessions.json', 'expected.json', 'state.zxnet']) {
      const { size } = await fs.stat(path.join(OUT_DIR, name));
      console.log(`${name}: ${size} bytes`);
    }
  } finally {
    await browser?.close();
    server.child.kill('SIGTERM');
    if (server.child.exitCode == null) await new Promise((resolve) => server.child.once('exit', resolve));
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
