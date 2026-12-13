/**
 * The panel icons of 0.12, drawn from the icon registry.
 *
 * Specification: docs/ui/spec/14_compatibility.md, section 9;
 * docs/ui/spec/01_architecture.md, section 14.
 */
import { icon } from '../core/icons.js';

// The 0.12 icon kinds and the registry icon each one is drawn with now.
const ICON_OF_KIND = Object.freeze({
  data: 'data',
  debug: 'history',
  scene: 'scene',
  metrics: 'analyze',
  mappers: 'mapping',
  layout: 'layout',
  legends: 'legends',
  filter: 'filters',
  camera: 'camera',
  inspector: 'inspector',
  selection: 'selection',
  nodes: 'nodes',
  edges: 'edges',
  labels: 'labels',
  density: 'density',
  panel: 'panel',
});

function normalizePanelToken(value) {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^helios-ui-/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/**
 * The icon kind of a 0.12 panel, from its id or title: `'data'`, `'debug'`,
 * `'scene'`, `'metrics'`, `'mappers'`, `'layout'`, `'legends'`, `'filter'`,
 * `'camera'`, `'inspector'`, `'selection'`, or `'panel'` for any other.
 *
 * @public
 * @param {{ id?: string, panelId?: string, title?: string, heading?: string }} [source] - The panel's id (with or without the prefix `helios-ui-`) or title.
 * @returns {string}
 * @example
 * resolvePanelIconKind({ id: 'helios-ui-mappers' });   // 'mappers'
 */
export function resolvePanelIconKind(source = {}) {
  const id = normalizePanelToken(source?.id ?? source?.panelId);
  const title = normalizePanelToken(source?.title ?? source?.heading);
  const token = id || title;

  if (token.includes('data')) return 'data';
  if (token.includes('debug')) return 'debug';
  if (token.includes('scene') || token.includes('demo')) return 'scene';
  if (token.includes('metrics')) return 'metrics';
  if (token.includes('mapper')) return 'mappers';
  if (token.includes('layout')) return 'layout';
  if (token.includes('legend')) return 'legends';
  if (token.includes('filter')) return 'filter';
  if (token.includes('camera')) return 'camera';
  if (token.includes('inspector')) return 'inspector';
  if (token.includes('selection')) return 'selection';
  return 'panel';
}

/**
 * The name in the icon registry of a 0.12 icon kind. An unknown kind gives
 * `'panel'`.
 *
 * @public
 * @param {string} kind - A kind of `resolvePanelIconKind`, or `'nodes'`, `'edges'`, `'labels'`, `'density'`.
 * @returns {string}
 */
export function panelIconName(kind) {
  return ICON_OF_KIND[kind] ?? 'panel';
}

/**
 * Creates the icon of a 0.12 panel or kind: an icon of the registry
 * (`<svg class="helios-icon">`), with `options.className` added.
 *
 * Kept at its 0.12 path until 1.0; new code calls `icon(name)` of the icon registry.
 *
 * @public
 * @param {Document} doc - The document the element is made in.
 * @param {string | { id?: string, title?: string }} [source] - A kind, or a panel's id or title.
 * @param {{ className?: string }} [options] - A class added to the icon. Default: `helios-ui-panel-icon`.
 * @returns {SVGSVGElement}
 * @example
 * button.append(createPanelIcon(document, { id: 'helios-ui-camera' }));
 */
export function createPanelIcon(doc, source = {}, options = {}) {
  const kind = typeof source === 'string' ? source : resolvePanelIconKind(source);
  const svg = icon(panelIconName(kind), { document: doc });
  svg.classList.add(options.className ?? 'helios-ui-panel-icon');
  return svg;
}
