// Captures the reference images and measurements that the Helios UI plan cites.
//
// The Studio workspace prototype is the mockup for the Helios UI component library. This
// script opens each state the plan refers to, saves a picture of it, and records what the
// browser measured there. Run it again after the mockup changes to refresh the folder.
//
// Usage:
//   node capture_reference.mjs <site origin> <Helios Web checkout> [output directory]
//
//   <site origin>          A server that serves the heliosweb-dev site, for example
//                          https://dev.heliosweb.io or http://127.0.0.1:8719
//   <Helios Web checkout>  A helios-web folder with node_modules, used to load Playwright
//   [output directory]     Defaults to the folder that holds this script
//
// Set ONLY=name-prefix to capture a subset, for example ONLY=panel-scene.
// Set INDEX_ONLY=1 to rewrite README.md from the files already in the folder.
import { createRequire } from 'node:module';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const [origin, checkout, outputArg] = process.argv.slice(2);
if (!origin || !checkout) throw new Error('Pass the site origin and the Helios Web checkout.');
const out = resolve(outputArg ?? dirname(fileURLToPath(import.meta.url)));
const only = process.env.ONLY ?? '';
const studioPath = '/concepts/workspace/studio/';
const publicBase = 'https://dev.heliosweb.io' + studioPath;
const { chromium } = createRequire(resolve(checkout, 'package.json'))('playwright');

// The index lists every image with what it shows and how to reach the same state by hand.
async function writeIndex() {
  const entries = JSON.parse(await readFile(resolve(out, 'manifest.json'), 'utf8'));
  const metrics = JSON.parse(await readFile(resolve(out, 'metrics.json'), 'utf8'));
  const groups = [
    ['Whole workspace', (name) => name.startsWith('shell-')],
    ['Panels, as they open in the right dock', (name) => name.startsWith('panel-') && !name.endsWith('-full')],
    ['Panels, full length', (name) => name.startsWith('panel-') && name.endsWith('-full')],
    ['Panels in the bottom dock', (name) => name.startsWith('row-')],
    ['Components', (name) => name.startsWith('component-')],
  ];
  const lines = [
    '# Reference images and measurements from the mockup',
    '',
    'Everything in this folder was produced by `capture_reference.mjs` from the Studio workspace mockup at',
    '`heliosweb-dev` commit `f7f29cd`. The specifications cite these files. Do not edit them by hand.',
    '',
    'To refresh the folder after the mockup changes:',
    '',
    '```bash',
    'node capture_reference.mjs https://dev.heliosweb.io /path/to/helios-web',
    '```',
    '',
    '| File | Contents |',
    '| --- | --- |',
    '| `images/` | ' + entries.length + ' pictures of the mockup, 2 device pixels per CSS pixel |',
    '| `manifest.json` | For each picture: title, what it shows, the steps to reach it, the mockup link, the source files, the specification that uses it |',
    '| `metrics.json` | Sizes and computed styles of the parts the specifications give numbers for |',
    '| `tokens.json` | Every CSS custom property of the mockup, where it is declared and its value |',
    '| `controls.json` | Every setting of every tab: group, label, control kind, mockup key, default, options or range |',
    '| `state-keys.json` | Every entry `helios.states` registers in the library build behind the mockup |',
    '',
    'How to compare an implementation with a picture: open the mockup link, follow the steps, and put the',
    'gallery page of the component beside it. The checks in each specification say what must match. Pictures',
    'are a guide for the eye; the tests assert sizes, roles and states and never compare pixels.',
    '',
  ];
  for (const [title, test] of groups) {
    const members = entries.filter((entry) => test(entry.name));
    if (!members.length) continue;
    lines.push('## ' + title, '', '| Picture | Shows | Steps | Mockup | Used in |', '| --- | --- | --- | --- | --- |');
    for (const entry of members) {
      lines.push('| [`' + entry.name + '`](' + entry.image + ') ' + entry.viewport + ' | ' + entry.title + '. ' + entry.shows
        + ' | ' + entry.steps.join(' ') + ' | [open](' + entry.mockup + ') | [' + entry.spec + '](../' + entry.spec + ') |');
    }
    lines.push('');
  }
  lines.push('## Measurements', '', 'Sizes are CSS pixels. Fonts are size, line height and weight. From `metrics.json`.', '');
  for (const [group, parts] of Object.entries(metrics)) {
    lines.push('### ' + group[0].toUpperCase() + group.slice(1), '',
      '| Part | Selector in the mockup | Width | Height | Font | Colour | Background | Border | Radius | Padding |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |');
    for (const [label, m] of Object.entries(parts)) {
      if (!m) continue;
      lines.push('| ' + [label, '`' + m.selector + '`', m.width, m.height, m.font, m.color, m.background, m.border, m.radius, m.padding].join(' | ') + ' |');
    }
    lines.push('');
  }
  await writeFile(resolve(out, 'README.md'), lines.join('\n'));
}
if (process.env.INDEX_ONLY) { await writeIndex(); process.exit(0); }

const browser = await chromium.launch({ args: ['--enable-unsafe-swiftshader'] });
await mkdir(resolve(out, 'images'), { recursive: true });

const manifest = [];
const failures = [];
const desktop = { width: 1366, height: 900 };
const wide = { width: 1680, height: 1000 };
const narrow = { width: 1040, height: 720 };
const phone = { width: 390, height: 664 };

// Stamp each tracked control with its setting key and expose the graph, so the inventories
// below can read them. The page under test is otherwise the published mockup.
async function instrument(context) {
  await context.route('**/studio/controls.js', async (route) => {
    const response = await route.fetch();
    const source = (await response.text()).replace(
      'function tracked(control, key, initial, restore) {',
      'function tracked(control, key, initial, restore) { control.dataset.refKey = key;'
        + ' control.dataset.refDefault = String(baselines.has(key) ? baselines.get(key) : initial);',
    );
    await route.fulfill({ response, body: source });
  });
  await context.route('**/studio/graph.js', async (route) => {
    const response = await route.fetch();
    const source = (await response.text()).replace('await h.ready;', 'await h.ready; window.__refHelios = h;');
    await route.fulfill({ response, body: source });
  });
}

async function open({ viewport = desktop, query = '', touch = false, instrumented = false } = {}) {
  const context = await browser.newContext({
    viewport, deviceScaleFactor: 2, hasTouch: touch, isMobile: touch, reducedMotion: 'reduce',
  });
  if (instrumented) await instrument(context);
  const page = await context.newPage();
  page.on('pageerror', (error) => console.log('  page error:', error.message));
  page.setDefaultTimeout(10000);
  const search = 'renderer=webgl' + (query ? '&' + query : '');
  await page.goto(new URL(studioPath + '?' + search, origin).href);
  await page.locator('body[data-ready]').waitFor({ timeout: 30000 });
  await page.waitForTimeout(700);
  return { context, page, query };
}

const panel = (page, key) => page.locator('.module[data-key=' + key + ']');
async function show(page, label) {
  await page.locator('#nav').getByRole('button', { name: label, exact: true }).click();
  await page.waitForTimeout(250);
}
async function place(page, key, target) {
  await panel(page, key).locator('.place').click();
  await page.getByRole('button', { name: target, exact: true }).click();
  await page.waitForTimeout(450);
}
async function tab(page, key, name) {
  await panel(page, key).getByRole('tab', { name, exact: true }).click();
  await page.waitForTimeout(350);
}

async function save(page, name, target, entry) {
  const path = resolve(out, 'images', name + '.png');
  if (target) await target.screenshot({ path, animations: 'disabled' });
  else await page.screenshot({ path, animations: 'disabled' });
  manifest.push({ name, image: 'images/' + name + '.png', ...entry });
  console.log('  saved', name);
}

// Each capture names the state, says how to reach it by hand, and links the mockup.
async function capture(name, entry, run) {
  if (only && !name.startsWith(only)) return;
  console.log(name);
  let session;
  try {
    session = await open(entry.open);
    const target = await run(session.page);
    const viewport = entry.open?.viewport ?? desktop;
    await save(session.page, name, target ?? null, {
      title: entry.title,
      shows: entry.shows,
      steps: entry.steps,
      viewport: viewport.width + ' × ' + viewport.height + (entry.open?.touch ? ', touch' : ''),
      mockup: publicBase + (entry.open?.query ? '?' + entry.open.query : ''),
      source: entry.source,
      spec: entry.spec,
    });
  } catch (error) {
    failures.push({ name, message: String(error.message).split('\n')[0] });
    console.log('  FAILED', String(error.message).split('\n')[0]);
  } finally {
    await session?.context.close();
  }
}

// ---------------------------------------------------------------------------------------
// Whole workspace
// ---------------------------------------------------------------------------------------
await capture('shell-default', {
  title: 'Workspace as it first opens',
  shows: 'Navigation rail, canvas, canvas toolbar and the Workspace panel in the right dock.',
  steps: ['Open the mockup in a window at least 1001 pixels wide.'],
  source: ['studio.js', 'index.html', 'studio.css'], spec: '13_shell_and_documents.md',
}, async () => null);

await capture('shell-rail-expanded', {
  title: 'Navigation rail, expanded',
  shows: 'The rail with panel names, groups, the workspace switch, counts and Save.',
  steps: ['Press the fold button at the top of the rail.'],
  source: ['studio.js', 'studio.css', 'workspace.css'], spec: '08_bars_and_tools.md',
}, async (page) => { await page.locator('#fold').click(); await page.waitForTimeout(400); return null; });

await capture('shell-four-docks', {
  title: 'Panels in all four docks',
  shows: 'Mapping on the left, Scene on the right, Layout above the graph and Network data below it.',
  steps: [
    'Open Mapping & style, then its placement button, then Attach left.',
    'Open Scene & effects and choose Attach right.',
    'Open Layout and choose Attach above graph.',
    'Open Network data, switch to Nodes and choose Attach below graph.',
  ],
  open: { viewport: wide },
  source: ['studio.js', 'dock-slots.js', 'dock-surfaces.css', 'horizontal-panels.css'], spec: '07_docks_and_arrangement.md',
}, async (page) => {
  await show(page, 'Mapping & style'); await place(page, 'style', 'Attach left');
  await show(page, 'Scene & effects'); await place(page, 'scene', 'Attach right');
  await show(page, 'Layout'); await place(page, 'motion', 'Attach above graph');
  await show(page, 'Network data'); await tab(page, 'data', 'Nodes'); await place(page, 'data', 'Attach below graph');
  await page.waitForTimeout(600);
  return null;
});

await capture('shell-float', {
  title: 'A floating window over the canvas',
  shows: 'The Layout panel floating, with its resize grip, beside a docked panel.',
  steps: ['Open Layout, then its placement button, then Float on canvas.'],
  source: ['studio.js', 'float-resize.js', 'panel-drag.js'], spec: '06_windows_and_overlays.md',
}, async (page) => { await show(page, 'Layout'); await place(page, 'motion', 'Float on canvas'); return null; });

await capture('shell-arrangement-inspect-data', {
  title: 'Arrangement: Inspect data',
  shows: 'The table below the graph and the inspector on the right.',
  steps: ['Press Arrange workspace at the foot of the rail, then Inspect data.'],
  source: ['studio.js'], spec: '07_docks_and_arrangement.md',
}, async (page) => {
  await page.locator('#arrangements').click();
  await page.getByRole('button', { name: /^Inspect data/ }).click();
  await page.waitForTimeout(700);
  return null;
});

await capture('shell-arrangement-design-figure', {
  title: 'Arrangement: Design a figure',
  shows: 'Mapping on the left and the figure export on the right.',
  steps: ['Press Arrange workspace, then Design a figure.'],
  source: ['studio.js'], spec: '07_docks_and_arrangement.md',
}, async (page) => {
  await page.locator('#arrangements').click();
  await page.getByRole('button', { name: /^Design a figure/ }).click();
  await page.waitForTimeout(700);
  return null;
});

await capture('shell-solid-surface', {
  title: 'Solid panel surface',
  shows: 'The same workspace with opaque panels in place of glass.',
  steps: ['Add panelSurface=solid to the address, or choose Solid under Arrange workspace.'],
  open: { query: 'panelSurface=solid&tool=scene&tab=canvas' },
  source: ['panel-surface.js', 'dock-surfaces.css'], spec: '02_themes_and_tokens.md',
}, async () => null);

await capture('shell-narrow', {
  title: 'Narrow desktop window',
  shows: 'The workspace between 801 and 1180 pixels wide.',
  steps: ['Resize the window to about 1040 by 720 pixels and open Scene & effects.'],
  open: { viewport: narrow, query: 'tool=scene&tab=canvas' },
  source: ['studio.css', 'workspace-layout.js'], spec: '07_docks_and_arrangement.md',
}, async () => null);

await capture('shell-phone-closed', {
  title: 'Phone, no panel open',
  shows: 'The rail as a strip at the bottom and the canvas toolbar scaled for touch.',
  steps: ['Open the mockup on a phone, or at 390 by 664 pixels with touch emulation.'],
  open: { viewport: phone, touch: true },
  source: ['studio.css', 'phone-sheet.css'], spec: '08_bars_and_tools.md',
}, async () => null);

for (const [size, drag] of [['half', 0], ['full', -260], ['peek', 220]]) {
  await capture('shell-phone-sheet-' + size, {
    title: 'Phone sheet, ' + size,
    shows: 'A panel as a bottom sheet at its ' + size + ' size.',
    steps: [
      'On a phone, press Inspect & select in the strip.',
      size === 'half' ? 'The sheet opens at half height.' : 'Drag the grip ' + (drag < 0 ? 'up' : 'down') + '.',
    ],
    open: { viewport: phone, touch: true },
    source: ['phone-sheet.js', 'phone-sheet.css'], spec: '06_windows_and_overlays.md',
  }, async (page) => {
    await page.getByRole('navigation', { name: 'Workspace tools' })
      .getByRole('button', { name: 'Inspect & select', exact: true }).click();
    await page.locator('.module.focus .module-head[data-tab-layout]').waitFor();
    if (drag) {
      const grip = await page.locator('.sheet-grip').boundingBox();
      const x = grip.x + grip.width / 2;
      const y = grip.y + grip.height / 2;
      const session = await page.context().newCDPSession(page);
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let step = 1; step <= 10; step++) {
        await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (drag * step) / 10 }] });
        await page.waitForTimeout(16);
      }
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await page.waitForTimeout(500);
    return null;
  });
}

// ---------------------------------------------------------------------------------------
// Every panel and tab, as a docked panel
// ---------------------------------------------------------------------------------------
const panels = [
  ['workspace', 'Workspace', [['contents', 'Overview'], ['import', 'Import'], ['history', 'History']], 'workspace'],
  ['data', 'Network data', [['network', 'Network'], ['nodes', 'Nodes'], ['edges', 'Edges'], ['fields', 'Attributes']], 'data'],
  ['explore', 'Inspect & select', [['inspect', 'Inspector'], ['select', 'Selection'], ['filter', 'Filters'], ['states', 'Interaction styles']], 'inspect'],
  ['analyze', 'Analyze', [['metrics', 'Analysis']], 'analyze'],
  ['style', 'Mapping & style', [['nodes', 'Nodes'], ['edges', 'Edges'], ['labels', 'Labels'], ['density', 'Density'], ['legends', 'Legends']], 'mapping'],
  ['motion', 'Layout', [['layout', 'Layout']], 'layout'],
  ['scene', 'Scene & effects', [['canvas', 'Scene'], ['camera', 'Camera'], ['advanced', 'Rendering']], 'scene'],
  ['output', 'Export', [['figure', 'Figure'], ['network', 'Network'], ['workspace', 'Workspace']], 'export'],
];
const viewSpec = (id) => (['workspace', 'data', 'inspect', 'analyze'].includes(id)
  ? '11_views_project_and_data.md' : '12_views_appearance_and_output.md');
const viewSources = {
  workspace: ['workspace-overview.js', 'import.js', 'workspaces.js', 'studio.js'],
  data: ['network-views.js', 'data-table.js', 'fields.js', 'attribute-types.js'],
  explore: ['network-views.js', 'fields.js'],
  analyze: ['analysis-view.js', 'analysis-methods.js', 'analysis-results.js'],
  style: ['style-views.js', 'mapping-board.js', 'mapping-cords.js', 'palette-picker.js'],
  motion: ['view-views.js'],
  scene: ['style-views.js', 'view-views.js', 'light-direction.js', 'orbit-globe.js'],
  output: ['view-views.js', 'workspaces.js'],
};
for (const [key, name, tabs, libraryId] of panels) {
  for (const [tabId, tabName] of tabs) {
    await capture('panel-' + libraryId + '-' + tabId, {
      title: name + ' · ' + tabName,
      shows: 'The ' + tabName + ' tab of the ' + name + ' panel in the right dock, scrolled to the top.',
      steps: ['Open ' + name + ' from the rail' + (tabs.length > 1 ? ' and choose the ' + tabName + ' tab.' : '.')],
      open: { query: 'tool=' + key + '&tab=' + tabId },
      source: viewSources[key], spec: viewSpec(libraryId),
    }, async (page) => {
      if (key === 'explore' && tabId === 'inspect') {
        // Give the inspector something to show.
        const box = await page.locator('#graph').boundingBox();
        await page.mouse.click(box.x + box.width * 0.42, box.y + box.height * 0.5);
        await page.waitForTimeout(400);
      }
      return panel(page, key);
    });
  }
}

// The same panels at their full height, so that settings below the fold are on record.
for (const [key, name, tabs, libraryId] of panels) {
  for (const [tabId, tabName] of tabs) {
    await capture('panel-' + libraryId + '-' + tabId + '-full', {
      title: name + ' · ' + tabName + ', full length',
      shows: 'Every setting of the tab, in a window tall enough to need no scrolling.',
      steps: ['Open ' + name + (tabs.length > 1 ? ', choose ' + tabName + ',' : '') + ' and scroll through the panel.'],
      open: { query: 'tool=' + key + '&tab=' + tabId, viewport: { width: 1366, height: 2600 } },
      source: viewSources[key], spec: viewSpec(libraryId),
    }, async (page) => {
      for (const more of await page.locator('.module[data-key=' + key + '] details:not([open]) > summary').all()) {
        await more.click().catch(() => {});
      }
      await page.waitForTimeout(300);
      return panel(page, key);
    });
  }
}

// ---------------------------------------------------------------------------------------
// Panels in a row dock, where content flows into columns
// ---------------------------------------------------------------------------------------
for (const [key, name, tabName, libraryId, tabId] of [
  ['scene', 'Scene & effects', 'Scene', 'scene', 'canvas'],
  ['style', 'Mapping & style', 'Nodes', 'mapping', 'nodes'],
  ['data', 'Network data', 'Nodes', 'data', 'nodes'],
  ['motion', 'Layout', 'Layout', 'layout', 'layout'],
  ['analyze', 'Analyze', 'Analysis', 'analyze', 'metrics'],
]) {
  await capture('row-' + libraryId + '-' + tabId, {
    title: name + ' · ' + tabName + ' below the graph',
    shows: 'The panel in the bottom dock, where groups become columns.',
    steps: ['Open ' + name + ', then its placement button, then Attach below graph.'],
    open: { viewport: wide, query: 'tool=' + key + '&tab=' + tabId },
    source: ['column-layout.js', 'horizontal-panels.css', ...viewSources[key]], spec: '05_panels.md',
  }, async (page) => { await place(page, key, 'Attach below graph'); await page.waitForTimeout(500); return page.locator('#bottom'); });
}

// ---------------------------------------------------------------------------------------
// Components
// ---------------------------------------------------------------------------------------
await capture('component-canvas-toolbar', {
  title: 'Canvas toolbar',
  shows: 'The L-shaped toolbar: tools along the top, view actions down the side, the Helios mark in the corner.',
  steps: ['Look at the top right of the canvas.'],
  source: ['canvas-tools.js', 'instruments.css'], spec: '08_bars_and_tools.md',
}, async (page) => {
  const corner = await page.locator('.canvas-tool-corner').boundingBox();
  const path = resolve(out, 'images', 'component-canvas-toolbar.png');
  await page.screenshot({ path, clip: { x: corner.x - 330, y: Math.max(0, corner.y - 12), width: 330 + corner.width + 14, height: 330 } });
  return { screenshot: async () => {} };
});

await capture('component-canvas-toolbar-dimension', {
  title: 'Canvas toolbar, dimension menu',
  shows: 'The 2D and 3D menu opened from the toolbar.',
  steps: ['Press the 2D button in the canvas toolbar.'],
  source: ['canvas-tools.js', 'instruments.css'], spec: '08_bars_and_tools.md',
}, async (page) => {
  await page.locator('.dimension-tool').click();
  await page.waitForTimeout(250);
  const corner = await page.locator('.canvas-tool-corner').boundingBox();
  const path = resolve(out, 'images', 'component-canvas-toolbar-dimension.png');
  await page.screenshot({ path, clip: { x: corner.x - 330, y: Math.max(0, corner.y - 12), width: 330 + corner.width + 14, height: 330 } });
  return { screenshot: async () => {} };
});

await capture('component-canvas-toolbar-links', {
  title: 'Canvas toolbar, links menu',
  shows: 'The menu behind the Helios mark.',
  steps: ['Press the Helios mark in the corner of the canvas toolbar.'],
  source: ['canvas-tools.js', 'instruments.css'], spec: '08_bars_and_tools.md',
}, async (page) => {
  await page.getByRole('button', { name: 'Helios Web menu' }).click();
  await page.waitForTimeout(250);
  const corner = await page.locator('.canvas-tool-corner').boundingBox();
  const path = resolve(out, 'images', 'component-canvas-toolbar-links.png');
  await page.screenshot({ path, clip: { x: corner.x - 330, y: Math.max(0, corner.y - 12), width: 330 + corner.width + 14, height: 330 } });
  return { screenshot: async () => {} };
});

await capture('component-placement-menu', {
  title: 'Placement menu of a panel',
  shows: 'Dock choices with diagrams, pin, width, and the sections that can open as panels.',
  steps: ['Open Scene & effects and press the placement button in its header.'],
  open: { query: 'tool=scene&tab=canvas' },
  source: ['studio.js', 'studio.css'], spec: '07_docks_and_arrangement.md',
}, async (page) => { await panel(page, 'scene').locator('.place').click(); await page.waitForTimeout(300); return page.locator('#dialog'); });

await capture('component-placement-menu-row', {
  title: 'Placement menu of a panel in a row dock',
  shows: 'The extra choices for a panel above or below the graph: height and which dock takes the corners.',
  steps: ['Attach Scene & effects below the graph, then press its placement button again.'],
  open: { query: 'tool=scene&tab=canvas' },
  source: ['studio.js', 'row-ends.js'], spec: '07_docks_and_arrangement.md',
}, async (page) => {
  await place(page, 'scene', 'Attach below graph');
  await panel(page, 'scene').locator('.place').click();
  await page.waitForTimeout(300);
  return page.locator('#dialog');
});

await capture('component-arrangements-menu', {
  title: 'Arrange workspace menu',
  shows: 'Panel surface choice and the named arrangements.',
  steps: ['Press Arrange workspace at the foot of the rail.'],
  source: ['studio.js', 'panel-surface.js'], spec: '07_docks_and_arrangement.md',
}, async (page) => { await page.locator('#arrangements').click(); await page.waitForTimeout(300); return page.locator('#dialog'); });

await capture('component-workspace-drawer', {
  title: 'Workspace drawer',
  shows: 'The list of saved workspaces opened from the rail.',
  steps: ['Press the workspace name at the top of the rail.'],
  source: ['studio.js', 'workspaces.js', 'workspace.css'], spec: '13_shell_and_documents.md',
}, async (page) => { await page.locator('#document').click(); await page.waitForTimeout(400); return null; });

await capture('component-panel-header', {
  title: 'Panel header',
  shows: 'Identity, tabs, and the pin, placement and close buttons.',
  steps: ['Open Scene & effects and look at the top of the panel.'],
  open: { query: 'tool=scene&tab=canvas' },
  source: ['studio.js', 'adaptive-tabs.js', 'adaptive-tabs.css', 'studio.css'], spec: '05_panels.md',
}, async (page) => panel(page, 'scene').locator('.module-head'));

for (const [width, label] of [[520, 'inline'], [322, 'stacked'], [250, 'icons']]) {
  await capture('component-tabs-' + label, {
    title: 'Adaptive tabs, ' + label,
    shows: 'The header of Mapping & style at ' + width + ' pixels wide.',
    steps: ['Open Mapping & style, float it, and drag its resize grip until the panel is about ' + width + ' pixels wide.'],
    open: { query: 'tool=style&tab=nodes' },
    source: ['adaptive-tabs.js', 'adaptive-tabs.css'], spec: '05_panels.md',
  }, async (page) => {
    await place(page, 'style', 'Float on canvas');
    await panel(page, 'style').locator('.place').click();
    const size = page.locator('#dialog input[type=range]');
    await size.evaluate((input, value) => {
      input.value = String(Math.max(Number(input.min), Math.min(Number(input.max), value)));
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }, width);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    return panel(page, 'style').locator('.module-head');
  });
}

await capture('component-setting-marks', {
  title: 'Setting marks',
  shows: 'Marks beside settings that differ from their defaults.',
  steps: ['Open Scene & effects, turn shading on and change Blending.'],
  open: { query: 'tool=scene&tab=canvas' },
  source: ['controls.js', 'controls.css'], spec: '04_settings.md',
}, async (page) => {
  const scene = panel(page, 'scene');
  await scene.getByRole('switch', { name: 'Enable shading' }).check().catch(() => {});
  const blending = scene.locator('select').first();
  const second = await blending.locator('option').nth(1).getAttribute('value');
  await blending.selectOption(second);
  await page.waitForTimeout(500);
  return scene;
});

await capture('component-scroll-hints', {
  title: 'Scroll arrows',
  shows: 'Arrows at the edges of a panel body that has more content above or below.',
  steps: ['Open Scene & effects in a short window and scroll part of the way down.'],
  open: { query: 'tool=scene&tab=canvas', viewport: { width: 1366, height: 560 } },
  source: ['scroll-hints.js', 'studio.css'], spec: '05_panels.md',
}, async (page) => {
  await panel(page, 'scene').locator('.module-content').evaluate((node) => { node.scrollTop = 90; });
  await page.waitForTimeout(400);
  return panel(page, 'scene');
});

await capture('component-direction-globe', {
  title: 'Light direction',
  shows: 'The globe that sets the light direction, with its numeric fields.',
  steps: ['Open Scene & effects and turn shading on.'],
  open: { query: 'tool=scene&tab=canvas', viewport: { width: 1366, height: 1500 } },
  source: ['light-direction.js'], spec: '10_editors.md',
}, async (page) => {
  const scene = panel(page, 'scene');
  await scene.getByRole('switch', { name: 'Enable shading' }).check().catch(() => {});
  await page.waitForTimeout(500);
  return scene.locator('[data-section=shading]');
});

await capture('component-orbit-globe', {
  title: 'Orbit axis',
  shows: 'The globe that sets the axis the camera orbits around.',
  steps: ['Switch the view to 3D, open Scene & effects, choose Camera.'],
  open: { query: 'tool=scene&tab=camera', viewport: { width: 1366, height: 1500 } },
  source: ['orbit-globe.js', 'view-views.js'], spec: '10_editors.md',
}, async (page) => {
  await page.locator('.dimension-tool').click();
  await page.getByRole('menuitemradio', { name: '3D' }).click();
  await page.waitForTimeout(1200);
  await tab(page, 'scene', 'Camera');
  return panel(page, 'scene');
});

await capture('component-palette-picker', {
  title: 'Palette picker',
  shows: 'The searchable list of palettes and colour maps.',
  steps: ['Open Mapping & style, choose Nodes, and press the palette field of the Color channel.'],
  open: { query: 'tool=style&tab=nodes', viewport: { width: 1366, height: 1100 } },
  source: ['palette-picker.js', 'controls.css'], spec: '10_editors.md',
}, async (page) => {
  const style = panel(page, 'style');
  const trigger = style.locator('.palette-picker button, button.palette-trigger, .palette-field button').first();
  await trigger.click();
  await page.waitForTimeout(400);
  return null;
});

await capture('component-mapping-board', {
  title: 'Mapping board',
  shows: 'Attributes on one side, channels on the other, joined by cables.',
  steps: ['Open Mapping & style, choose Nodes, and attach the panel below the graph.'],
  open: { viewport: wide, query: 'tool=style&tab=nodes' },
  source: ['mapping-board.js', 'mapping-cords.js', 'mapping-board.css'], spec: '10_editors.md',
}, async (page) => {
  await place(page, 'style', 'Attach below graph');
  await page.waitForTimeout(800);
  return page.locator('studio-map-board').first();
});

await capture('component-data-table', {
  title: 'Data table',
  shows: 'The node table in the bottom dock with search and a selected row.',
  steps: ['Press Arrange workspace, then Inspect data, then click a row.'],
  open: { viewport: wide },
  source: ['data-table.js', 'data-table.css'], spec: '09_data_and_charts.md',
}, async (page) => {
  await page.locator('#arrangements').click();
  await page.getByRole('button', { name: /^Inspect data/ }).click();
  await page.waitForTimeout(800);
  const rows = panel(page, 'data').locator('[role=row]');
  if (await rows.count() > 3) await rows.nth(3).click().catch(() => {});
  await page.waitForTimeout(400);
  return page.locator('#bottom');
});

await capture('component-rule-builder', {
  title: 'Rule builder',
  shows: 'Attribute rules that select nodes.',
  steps: ['Open Inspect & select, choose Selection, and add a rule.'],
  open: { query: 'tool=explore&tab=select', viewport: { width: 1366, height: 1200 } },
  source: ['network-views.js', 'controls.css'], spec: '09_data_and_charts.md',
}, async (page) => {
  const explore = panel(page, 'explore');
  const add = explore.getByRole('button', { name: /add (a )?rule/i }).first();
  if (await add.count()) { await add.click(); await page.waitForTimeout(300); }
  return explore;
});

await capture('component-layout-monitor', {
  title: 'Layout monitor',
  shows: 'Run state, temperature trace and the pause and reheat buttons while a layout runs.',
  steps: ['Open Layout and start a force layout.'],
  open: { query: 'tool=motion&tab=layout' },
  source: ['view-views.js', 'instruments.css'], spec: '10_editors.md',
}, async (page) => {
  const motion = panel(page, 'motion');
  const start = motion.locator('.start-force, .simulation-controls button').first();
  if (await start.count()) await start.click().catch(() => {});
  await page.waitForTimeout(1500);
  return motion;
});

await capture('component-analysis-result', {
  title: 'Analysis result',
  shows: 'A method after it has run, with its chart and the attribute it wrote.',
  steps: ['Open Analyze, choose a method and press Run.'],
  open: { query: 'tool=analyze&tab=metrics', viewport: { width: 1366, height: 1300 } },
  source: ['analysis-view.js', 'analysis-results.js', 'analysis.css'], spec: '09_data_and_charts.md',
}, async (page) => {
  const analyze = panel(page, 'analyze');
  const run = analyze.getByRole('button', { name: /^Run/ }).first();
  if (await run.count()) await run.click();
  await page.waitForTimeout(2500);
  return analyze;
});

await capture('component-detached-section', {
  title: 'A section opened as its own panel',
  shows: 'Legends detached from Mapping & style and docked on its own.',
  steps: ['Open Mapping & style, choose Legends, and press the detach button beside the section title.'],
  open: { query: 'tool=style&tab=legends' },
  source: ['controls.js', 'studio.js'], spec: '05_panels.md',
}, async (page) => {
  await panel(page, 'style').locator('.detach').first().click();
  await page.waitForTimeout(600);
  return null;
});

await capture('component-dock-drag-guide', {
  title: 'Dragging a panel toward a dock',
  shows: 'The guide that appears while a panel is dragged by its header.',
  steps: ['Float the Layout panel, then drag its header toward the left edge and hold.'],
  source: ['panel-drag.js', 'dock-surfaces.css'], spec: '07_docks_and_arrangement.md',
}, async (page) => {
  await show(page, 'Layout');
  await place(page, 'motion', 'Float on canvas');
  const head = await panel(page, 'motion').locator('.module-head').boundingBox();
  const canvas = await page.locator('#canvas-area').boundingBox();
  await page.mouse.move(head.x + 60, head.y + 12);
  await page.mouse.down();
  for (let step = 1; step <= 12; step++) {
    await page.mouse.move(head.x + 60 + ((canvas.x + 20 - head.x - 60) * step) / 12, head.y + 12 + step * 4);
    await page.waitForTimeout(30);
  }
  await page.waitForTimeout(300);
  const path = resolve(out, 'images', 'component-dock-drag-guide.png');
  await page.screenshot({ path });
  await page.mouse.up();
  return { screenshot: async () => {} };
});

// ---------------------------------------------------------------------------------------
// Measurements, tokens and inventories
// ---------------------------------------------------------------------------------------
async function inventories() {
  console.log('inventories');
  const session = await open({ viewport: { width: 1366, height: 2600 }, query: 'tool=scene&tab=canvas', instrumented: true });
  const { page } = session;

  // Custom properties: where each is declared and what it resolves to on the page.
  const tokens = await page.evaluate(() => {
    const found = new Map();
    const visit = (rules, sheet) => {
      for (const rule of rules) {
        if (rule.cssRules && !rule.style) { visit(rule.cssRules, sheet); continue; }
        if (rule.cssRules) visit(rule.cssRules, sheet);
        if (!rule.style) continue;
        for (const name of rule.style) {
          if (!name.startsWith('--')) continue;
          const list = found.get(name) ?? [];
          list.push({ selector: rule.selectorText, value: rule.style.getPropertyValue(name).trim(), sheet });
          found.set(name, list);
        }
      }
    };
    for (const sheet of document.styleSheets) {
      try { visit(sheet.cssRules, sheet.href ? sheet.href.split('/').pop() : 'inline'); } catch { /* cross-origin */ }
    }
    const root = getComputedStyle(document.documentElement);
    const body = getComputedStyle(document.body);
    return [...found].sort(([a], [b]) => a.localeCompare(b)).map(([name, declared]) => ({
      name, declared, computed: (root.getPropertyValue(name) || body.getPropertyValue(name)).trim(),
    }));
  });
  await writeFile(resolve(out, 'tokens.json'), JSON.stringify(tokens, null, 2) + '\n');

  // Library state entries, as the library build behind the mockup registers them.
  const states = await page.evaluate(() => {
    const h = window.__refHelios;
    if (!h?.states) return null;
    const plain = (value) => {
      try { return JSON.parse(JSON.stringify(value ?? null)); } catch { return String(value); }
    };
    return h.states.entriesFor('').map(([key, entry]) => ({
      key,
      type: entry.type ?? null,
      scope: entry.scope ?? null,
      persist: entry.persist ?? null,
      default: plain(entry.default),
      ui: plain(entry.ui),
      aliases: [...(entry.aliases ?? [])],
      bound: Boolean(entry.setter || entry.getter),
    })).sort((a, b) => a.key.localeCompare(b.key));
  });
  await writeFile(resolve(out, 'state-keys.json'), JSON.stringify(states, null, 2) + '\n');

  // Settings of every tab: group, label, control kind, key and default.
  const inventory = [];
  for (const [key, name, tabs, libraryId] of panels) {
    for (const [tabId, tabName] of tabs) {
      await page.goto(new URL(studioPath + '?renderer=webgl&tool=' + key + '&tab=' + tabId, origin).href);
      await page.locator('body[data-ready]').waitFor({ timeout: 30000 });
      await page.waitForTimeout(500);
      for (const more of await page.locator('.module[data-key=' + key + '] details:not([open]) > summary').all()) {
        await more.click().catch(() => {});
      }
      const items = await page.locator('.module[data-key=' + key + '] .module-content').evaluate((content) => {
        const text = (node) => (node?.textContent ?? '').replace(/\s+/g, ' ').trim();
        const kindOf = (control) => {
          if (!control) return '';
          if (control.matches('select')) return 'select';
          if (control.matches('.switch-input')) return 'switch';
          if (control.matches('.mode-switch')) return 'mode switch';
          if (control.matches('.choice-strip')) return 'segmented';
          if (control.matches('.interval-control')) return 'interval';
          if (control.matches('input[type=number]')) return control.closest('.value-control') ? 'slider with number' : 'number';
          if (control.matches('input[type=color]')) return 'colour';
          if (control.matches('input[type=text],input:not([type])')) return 'text';
          if (control.matches('input[type=range]')) return 'slider';
          if (control.matches('button')) return 'button';
          return control.localName.includes('-') ? control.localName : control.localName + (control.className ? '.' + String(control.className).split(' ')[0] : '');
        };
        const detail = (control) => {
          if (!control) return '';
          if (control.matches('select')) return [...control.options].map((option) => text(option)).join(' | ');
          if (control.matches('.choice-strip')) return [...control.children].map((choice) => text(choice)).filter(Boolean).join(' | ');
          if (control.matches('.mode-switch')) return [...control.querySelectorAll('span')].map((span) => text(span)).join(' | ');
          if (control.matches('input[type=number],input[type=range]')) {
            return ['min ' + control.min, 'max ' + control.max, 'step ' + control.step].filter((part) => !part.endsWith(' ')).join(', ');
          }
          return '';
        };
        const rows = [];
        const groupOf = (node) => text(node.closest('section.control-group')?.querySelector(':scope > .group-label')?.firstChild
          ?? node.closest('section.control-group')?.querySelector(':scope > .group-label'));
        const seen = new Set();
        for (const node of content.querySelectorAll('.control-row, [data-ref-key], studio-map-board, studio-layout-monitor, studio-camera-options, table, .toolbody > section > button, .control-group > button, .actions button')) {
          const row = node.closest('.control-row') ?? node;
          if (seen.has(row)) continue;
          seen.add(row);
          const control = row.matches('[data-ref-key]') ? row : row.querySelector('[data-ref-key]')
            ?? row.querySelector('select,input,button,.choice-strip,.mode-switch,.interval-control');
          const caption = row.matches('.control-row') ? row.querySelector(':scope > span') : null;
          rows.push({
            group: groupOf(row),
            section: row.closest('[data-section]')?.dataset.section ?? '',
            folded: Boolean(row.closest('details')),
            label: caption ? text(caption) : (control?.getAttribute?.('aria-label') ?? text(row).slice(0, 60)),
            kind: row.matches('.control-row') || row.matches('[data-ref-key]') ? kindOf(control) : row.localName,
            key: control?.dataset?.refKey ?? '',
            default: control?.dataset?.refDefault ?? '',
            detail: detail(control),
            visible: row.getClientRects().length > 0,
          });
        }
        return rows;
      });
      inventory.push({ panel: key, library: libraryId, name, tab: tabId, tabName, items });
      console.log('  inventory', key, tabId, items.length);
    }
  }
  await writeFile(resolve(out, 'controls.json'), JSON.stringify(inventory, null, 2) + '\n');
  await session.context.close();

  // Sizes and computed styles of the parts the specifications give numbers for.
  const measured = {};
  const measure = async (page, group, selectors) => {
    measured[group] = await page.evaluate((entries) => {
      const result = {};
      for (const [label, selector] of entries) {
        const node = document.querySelector(selector);
        if (!node) { result[label] = null; continue; }
        const box = node.getBoundingClientRect();
        const style = getComputedStyle(node);
        result[label] = {
          selector,
          width: Math.round(box.width * 10) / 10,
          height: Math.round(box.height * 10) / 10,
          font: style.fontSize + ' / ' + style.lineHeight + ' / ' + style.fontWeight,
          color: style.color,
          background: style.backgroundColor,
          border: style.borderTopWidth + ' ' + style.borderTopStyle + ' ' + style.borderTopColor,
          radius: style.borderRadius,
          padding: style.padding,
          gap: style.gap,
        };
      }
      return result;
    }, Object.entries(selectors));
  };
  {
    const { context, page } = await open({ query: 'tool=scene&tab=canvas' });
    await measure(page, 'desktop', {
      'rail (collapsed)': '#library',
      'rail panel button': '#panel-links button',
      'rail save button': '#save',
      'canvas area': '#canvas-area',
      'right dock': '#right',
      'panel': '.module[data-key=scene]',
      'panel header': '.module[data-key=scene] .module-head',
      'panel tab': '.module[data-key=scene] [role=tab]',
      'panel tab (selected)': '.module[data-key=scene] [role=tab][aria-selected=true]',
      'panel header button': '.module[data-key=scene] .place',
      'panel body': '.module[data-key=scene] .module-content',
      'group': '.module[data-key=scene] .control-group',
      'group label': '.module[data-key=scene] .group-label',
      'setting row': '.module[data-key=scene] .control-row',
      'setting label': '.module[data-key=scene] .control-row > span',
      'setting mark': '.module[data-key=scene] .setting-mark',
      'slider track': '.module[data-key=scene] .value-track',
      'number field': '.module[data-key=scene] .value-control input[type=number]',
      'select': '.module[data-key=scene] select',
      'switch': '.module[data-key=scene] .switch-input',
      'mode switch': '.module[data-key=scene] .mode-switch',
      'segmented': '.module[data-key=scene] .choice-strip',
      'colour field': '.module[data-key=scene] input[type=color]',
      'canvas toolbar corner': '.canvas-tool-corner',
      'canvas tool button': '.canvas-tool-column button',
      'dimension tool': '.dimension-tool',
    });
    await page.locator('#fold').click();
    await page.waitForTimeout(400);
    await measure(page, 'desktop, rail expanded', {
      'rail (expanded)': '#library',
      'rail panel button': '#panel-links button',
      'workspace switch': '#document',
      'counts': '#counts',
    });
    await context.close();
  }
  {
    const { context, page } = await open({ viewport: wide, query: 'tool=scene&tab=canvas' });
    await place(page, 'scene', 'Attach below graph');
    await measure(page, 'desktop, row dock', {
      'bottom dock': '#bottom',
      'panel': '.module[data-key=scene]',
      'panel header': '.module[data-key=scene] .module-head',
      'panel body': '.module[data-key=scene] .module-content',
      'column': '.module[data-key=scene] .control-group',
    });
    await context.close();
  }
  {
    const { context, page } = await open({ viewport: phone, touch: true });
    await page.getByRole('navigation', { name: 'Workspace tools' })
      .getByRole('button', { name: 'Scene & effects', exact: true }).click();
    await page.locator('.module.focus .module-head[data-tab-layout]').waitFor();
    await page.waitForTimeout(400);
    await measure(page, 'phone', {
      'navigation strip': '#library',
      'strip button': '#panel-links button',
      'sheet': '.module.focus',
      'sheet grip': '.sheet-grip',
      'panel header': '.module.focus .module-head',
      'panel tab': '.module.focus [role=tab]',
      'setting row': '.module.focus .control-row',
      'slider track': '.module.focus .value-track',
      'number field': '.module.focus .value-control input[type=number]',
      'select': '.module.focus select',
      'switch': '.module.focus .switch-input',
      'canvas tool button': '.canvas-tool-column button',
    });
    await context.close();
  }
  await writeFile(resolve(out, 'metrics.json'), JSON.stringify(measured, null, 2) + '\n');
}
if (!only || 'inventories'.startsWith(only)) {
  try { await inventories(); } catch (error) { failures.push({ name: 'inventories', message: String(error.message).split('\n')[0] }); console.log('  FAILED', error.message); }
}

await browser.close();
// A partial run replaces only the entries it captured.
let previous = [];
try { previous = JSON.parse(await readFile(resolve(out, 'manifest.json'), 'utf8')); } catch { /* first run */ }
const merged = only
  ? [...previous.filter((entry) => !manifest.some((fresh) => fresh.name === entry.name)), ...manifest]
  : manifest;
await writeFile(resolve(out, 'manifest.json'), JSON.stringify(merged, null, 2) + '\n');
await writeIndex();
console.log('\n' + manifest.length + ' images saved to ' + resolve(out, 'images'));
if (failures.length) {
  console.log(failures.length + ' capture(s) failed:');
  for (const failure of failures) console.log('  ' + failure.name + ': ' + failure.message);
  process.exitCode = 1;
}
