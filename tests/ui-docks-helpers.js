// What the dock tests share: a workspace in a box of a chosen size, with panels whose content has a known height.
import { openGallery } from './ui-helpers.js';

/**
 * Opens the gallery fixture and puts a workspace in a box. In the page:
 * `window.__box` (the box), `window.__ws` (the workspace), `window.__model`
 * (its arrangement), `window.__settings` (its settings store), and
 * `window.__renders` (how often each panel drew a tab, by `id:tab`).
 * @param {import('@playwright/test').Page} page
 * @param {{ width?: number, height?: number, props?: object, extra?: object[] }} [options]
 */
export async function mountWorkspace(page, { width = 1300, height = 815, props = {} } = {}) {
  await openGallery(page);
  await page.evaluate(({ width, height, props }) => {
    const { lib, stage } = window.__ui;
    const renders = {};
    const panel = (id, name, heights, more = {}) => ({
      id,
      name,
      ...more,
      render({ body, tab }) {
        renders[`${id}:${tab}`] = (renders[`${id}:${tab}`] ?? 0) + 1;
        const block = document.createElement('div');
        block.className = 'block';
        block.dataset.block = `${id}:${tab}`;
        block.style.blockSize = `${heights[tab] ?? heights.main}px`;
        block.textContent = `${id}:${tab}`;
        const last = document.createElement('button');
        last.type = 'button';
        last.className = 'last-control';
        last.textContent = `Last of ${name}`;
        body.append(block, last);
      },
    });
    const registry = new lib.UIRegistry({ parent: lib.defaultRegistry });
    for (const spec of [
      panel('workspace', 'Workspace', { main: 200 }),
      panel('data', 'Network data', { network: 110, nodes: 300, fields: 520 }, { width: 390, tabs: { network: 'Network', nodes: 'Nodes', fields: 'Attributes' } }),
      panel('inspect', 'Inspect & select', { inspect: 430, states: 640 }, { tabs: { inspect: 'Inspector', states: 'Interaction styles' } }),
      panel('analyze', 'Analyze', { main: 240 }),
      panel('mapping', 'Mapping & style', { main: 320 }, { width: 390 }),
      panel('layout', 'Layout', { main: 260 }),
      panel('scene', 'Scene & effects', { canvas: 380, camera: 200, advanced: 300 }, { tabs: { canvas: 'Scene', camera: 'Camera', advanced: 'Rendering' } }),
      panel('export', 'Export', { main: 180 }),
    ]) registry.panels.register(spec);

    const box = document.createElement('div');
    box.id = 'box';
    Object.assign(box.style, { position: 'relative', flex: 'none', inlineSize: `${width}px`, blockSize: `${height}px`, overflow: 'hidden' });
    const settings = new lib.MemorySettings();
    const workspace = lib.createElement(document, lib.HeliosWorkspace, { registry, settings, theme: 'dark', ...props });
    box.append(workspace);
    stage.append(box);
    Object.assign(window, { __box: box, __ws: workspace, __model: workspace.arrangement, __settings: settings, __registry: registry, __renders: renders });
  }, { width, height, props });
  await frames(page, 3);
}

/** Waits for animation frames: the docks measure once per frame. */
export const frames = (page, count = 3) => page.evaluate((count) => new Promise((resolve) => {
  const step = (left) => (left ? requestAnimationFrame(() => step(left - 1)) : resolve());
  step(count);
}), count);

/** Changes the size of the box the workspace is in, as a window that is resized. */
export async function resizeBox(page, width, height) {
  await page.evaluate(({ width, height }) => {
    Object.assign(window.__box.style, { inlineSize: `${width}px`, blockSize: `${height}px` });
  }, { width, height });
  await frames(page, 4);
}

/**
 * The boxes of the parts of the frame and of the open panels, relative to
 * the box of the workspace: `{ left, top, right, bottom, width, height }`
 * each, or `null` for a part that is not displayed.
 */
export const boxes = (page) => page.evaluate(() => {
  const origin = window.__box.getBoundingClientRect();
  const round = (value) => Math.round(value * 100) / 100;
  const box = (element) => {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    if (!rect.width && !rect.height) return null;
    return {
      left: round(rect.left - origin.left),
      top: round(rect.top - origin.top),
      right: round(rect.right - origin.left),
      bottom: round(rect.bottom - origin.top),
      width: round(rect.width),
      height: round(rect.height),
    };
  };
  const { frame } = window.__ws;
  const out = { workspace: box(window.__ws), panels: {} };
  if (frame) {
    out.area = box(frame.area);
    for (const side of ['left', 'right', 'top', 'bottom']) out[side] = box(frame.docks[side]);
    out.sheet = box(frame.sheet);
  }
  for (const panel of window.__box.querySelectorAll('helios-panel')) {
    if (!panel.hidden && !panel.hasAttribute('data-away')) out.panels[panel.panelId] = box(panel);
  }
  return out;
});

/** The panel element of an id, as a locator. */
export const panelOf = (page, id) => page.locator(`#box helios-panel[panel-id="${id}"]`);
