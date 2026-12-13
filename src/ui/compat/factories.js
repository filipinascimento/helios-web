/**
 * The panel factories of 0.12: `createDemoPanel` … `createDebugPanel` and
 * `createTabbedPanel`. Each opens the view, the section or the tab that took
 * the place of its panel, and returns a `PanelFacade` over the panel element.
 *
 * Specification: docs/ui/spec/14_compatibility.md, section 6.1.
 */
import { PanelFacade, legacyDockPlace, panelFacadeHost } from './PanelFacade.js';
import { TabbedPanel } from './TabbedPanel.js';

/**
 * What the interface gives the factories: how they report themselves and
 * where they keep the panels they made. `HeliosUI` makes it; every member is
 * about the panels of the deprecated layer.
 * @typedef {object} LegacyPanelHost
 * @property {(name: string, instead: string, options?: { ignored?: boolean }) => void} note - Reports the use of a deprecated name.
 * @property {(method: string) => void} begin - Called first by every factory: ends the choice of the preset of an interface that named none (14, section 2).
 * @property {(name: string) => PanelFacade | null} made - The object a factory returned before, while its panel lives.
 * @property {(name: string, facade: PanelFacade) => void} remember - Keeps the object a factory returned.
 * @property {(record: { id: string, key: string, facade: PanelFacade, onDockChange: Function | null }) => void} add - Keeps a panel under its 0.12 id.
 * @property {(id: string, facade: PanelFacade) => void} remove - Forgets a panel.
 */

/**
 * The factories of section 6.1: the 0.12 id, title and dock of each, and what
 * it opens: `key` (a panel id or a section id) and `tab`.
 * @public
 */
export const LEGACY_FACTORIES = Object.freeze({
  demo: Object.freeze({ method: 'createDemoPanel', legacyId: 'helios-ui-demo', title: 'Scene', dock: 'top-left', position: Object.freeze({ x: 16, y: 220 }), key: 'scene', instead: "ui.open('scene'), and ui.open('data') for the Data panel" }),
  mappers: Object.freeze({ method: 'createMappersPanel', legacyId: 'helios-ui-mappers', title: 'Mappers', dock: 'top-left', position: Object.freeze({ x: 16, y: 120 }), key: 'mapping', instead: "ui.open('mapping')" }),
  layout: Object.freeze({ method: 'createLayoutPanel', legacyId: 'helios-ui-layout', title: 'Layout', dock: 'top-right', position: Object.freeze({ x: 16, y: 16 }), key: 'layout', instead: "ui.open('layout')" }),
  legends: Object.freeze({ method: 'createLegendsPanel', legacyId: 'helios-ui-legends', title: 'Legends', dock: 'top-right', position: Object.freeze({ x: 16, y: 16 }), key: 'legends', instead: "ui.open('legends')" }),
  camera: Object.freeze({ method: 'createCameraPanel', legacyId: 'helios-ui-camera', title: 'Camera', dock: 'top-right', position: Object.freeze({ x: 16, y: 16 }), key: 'camera', instead: "ui.open('camera')" }),
  selection: Object.freeze({ method: 'createSelectionPanel', legacyId: 'helios-ui-selection', title: 'Selection', dock: 'top-right', position: Object.freeze({ x: 16, y: 16 }), key: 'inspect', tab: 'select', instead: "ui.open('inspect', { tab: 'select' })" }),
  inspector: Object.freeze({ method: 'createInspectorPanel', legacyId: 'helios-ui-inspector', title: 'Inspector', dock: 'right', position: Object.freeze({ x: 16, y: 16 }), key: 'inspect', tab: 'inspect', instead: "ui.open('inspect', { tab: 'inspect' })" }),
  filter: Object.freeze({ method: 'createFilterPanel', legacyId: 'helios-ui-filter', title: 'Filter', dock: 'top-left', position: Object.freeze({ x: 16, y: 250 }), key: 'filters', instead: "ui.open('filters')" }),
  metrics: Object.freeze({ method: 'createMetricsPanel', legacyId: 'helios-ui-metrics', title: 'Metrics', dock: 'top-left', position: Object.freeze({ x: 16, y: 340 }), key: 'analyze', collapsed: true, instead: "ui.open('analyze')" }),
  debug: Object.freeze({ method: 'createDebugPanel', legacyId: 'helios-ui-debug', title: 'Debug', dock: 'right', position: Object.freeze({ x: 16, y: 420 }), key: 'workspace', tab: 'debug', collapsed: true, instead: "ui.open('workspace', { tab: 'debug' })" }),
});

/** The Data panel that `createDemoPanel` opens beside the Scene panel, and the panels that took its tabs. */
const DATA_PANEL = Object.freeze({ legacyId: 'helios-ui-data', title: 'Data', dock: 'top-left', position: Object.freeze({ x: 16, y: 16 }), key: 'data' });
const DATA_COMPANIONS = Object.freeze(['export', 'workspace']);

// The options of a factory that are options of the view it opens, handed to it as `params` (15, section 6).
const VIEW_OPTIONS = Object.freeze({
  mappers: Object.freeze(['showDistributions', 'defaultNodeChannel', 'defaultEdgeChannel']),
  inspector: Object.freeze(['editable']),
});

// The capabilities that the options of createDemoPanel turn off.
const DEMO_CAPABILITIES = Object.freeze({ showNetworkFileActions: 'files', showPersistenceSync: 'sync', showSessionTab: 'sessions' });

const given = (value) => (typeof value === 'string' && value.trim() ? value.trim() : null);

// Opens the panel of one factory and makes its object.
function openLegacy(ui, host, spec, options) {
  if (!ui.element.isConnected) {
    throw new Error('Helios UI: the interface is not in the page. Give HeliosUI a Helios instance or a container, or place ui.element, before a panel is created.');
  }
  const { key } = spec;
  const id = given(options.id) ?? spec.legacyId;
  const place = legacyDockPlace(given(options.dock) ?? spec.dock);
  const point = options.position && typeof options.position === 'object' ? options.position : spec.position;
  const at = place === 'float' ? { x: Number.isFinite(point?.x) ? Number(point.x) : 16, y: Number.isFinite(point?.y) ? Number(point.y) : 16 } : {};
  const params = {};
  for (const name of VIEW_OPTIONS[spec.name] ?? []) if (options[name] !== undefined) params[name] = options[name];
  const panel = ui.open(key, { ...(spec.tab ? { tab: spec.tab } : {}), pin: true, place, ...at, ...(Object.keys(params).length ? { params } : {}) });
  // A panel that was open already stays where it is, unless the host named a dock: then it goes there, as in 0.12.
  if (panel && given(options.dock) && ui.arrangement.dockOf(key) !== place) ui.arrangement.move(key, place, { ...at, pin: true });
  if (!panel) {
    throw new Error(`Helios UI: the panel "${key}" that ui.${spec.method ?? 'createDemoPanel'}() opens could not be shown: it is not among the panels of this interface, or it requires what the instance does not have.`);
  }
  // `[data-panel-id="helios-ui-layout"]` keeps matching the panel; `panel-id` holds the id it has now.
  if (panel.getAttribute('data-panel-id') !== id) panel.setAttribute('data-panel-id', id);
  const title = given(options.title);
  if (title) panel.heading = title;
  if (options.collapsed ?? spec.collapsed) ui.arrangement.setCollapsed(key, true);
  const minWidth = Number.isFinite(options.minWidth) ? Math.max(240, Number(options.minWidth)) : 240;
  let facade = null;
  const facadeHost = panelFacadeHost(ui, {
    key,
    panel: () => panel,
    minWidth,
    destroy: () => {
      host.remove(id, facade);
      ui.close(key);
    },
  });
  facade = new PanelFacade({ id, panel, body: panel.bodyElement, host: facadeHost, onDestroy: options.onDestroy ?? null });
  if (Number.isFinite(options.width)) facadeHost.resizeTo(Number(options.width));
  host.add({ id, key, facade, onDockChange: typeof options.onDockChange === 'function' ? options.onDockChange : null });
  return facade;
}

/**
 * What a 0.12 factory does: opens the panel that took the place of its panel,
 * in the dock it used, pinned, and returns the panel object. Called twice, it
 * returns the same object while the panel lives.
 * @public
 * @param {object} ui - The `HeliosUI`.
 * @param {LegacyPanelHost} host
 * @param {keyof typeof LEGACY_FACTORIES} name - The factory: `'camera'` for `createCameraPanel`.
 * @param {object} [options] - The options of the 0.12 factory: `id`, `title`, `position`, `dock`, `width`, `minWidth`, `collapsed`, `onDestroy`, `onDockChange`, and those of the factory (section 6.1).
 * @returns {PanelFacade}
 * @throws {Error} When the interface is not in the page, or the panel cannot be shown.
 */
export function createLegacyPanel(ui, host, name, options = {}) {
  const spec = LEGACY_FACTORIES[name];
  host.note(`ui.${spec.method}()`, spec.instead);
  host.begin(spec.method);
  const known = host.made(name);
  if (known && !known.destroyed) return known;
  const settings = options && typeof options === 'object' ? options : {};
  if (name === 'demo') {
    for (const [option, capability] of Object.entries(DEMO_CAPABILITIES)) {
      if (settings[option] === false) ui.capabilities.set(capability, false);
    }
  }
  if (name === 'debug') ui.capabilities.set('debug', true);
  let data = null;
  if (name === 'demo' && settings.includeDataPanel !== false) {
    data = openLegacy(ui, host, DATA_PANEL, {
      id: settings.dataPanelId,
      title: settings.dataPanelTitle,
      position: settings.dataPanelPosition,
      dock: settings.dataPanelDock ?? settings.dock,
    });
    // The Network, Figure and Session tabs of the Data panel are the Export and Workspace panels now.
    const place = legacyDockPlace(given(settings.dataPanelDock) ?? given(settings.dock) ?? DATA_PANEL.dock);
    for (const key of DATA_COMPANIONS) {
      if (!ui.panels.has(key) || ui.isOpen(key)) continue;
      if (ui.open(key, { pin: true, place })) ui.arrangement.setCollapsed(key, true);
    }
  }
  const facade = openLegacy(ui, host, { ...spec, name }, settings);
  if (data) facade.dataPanel = data;
  host.remember(name, facade);
  return facade;
}

/**
 * What `createTabbedPanel` of 0.12 does: a panel of the host's whose content
 * is a `TabbedPanel` (a tab bar over the tabs it is given).
 * @public
 * @param {object} ui - The `HeliosUI`.
 * @param {(name: string, instead: string) => void} note - Reports the use of the deprecated name.
 * @param {object} [options] - `id`, `title`, `position`, `dock`, `width`, `minWidth`, `collapsed`, `icon`, `onDestroy`, and for the tabs `tabs`, `activeId`, `barRight`, `variant`, `onActiveChanged`.
 * @returns {PanelFacade} The panel object; its `tabs` is the `TabbedPanel`.
 * @throws {TypeError} Without an id.
 */
export function createTabbedPanel(ui, note, options = {}) {
  note('ui.createTabbedPanel()', 'a view with tabs, registered with ui.panels.register({ id, tabs, render })');
  const settings = options && typeof options === 'object' ? options : {};
  const tabs = new TabbedPanel({
    tabs: settings.tabs ?? [],
    activeId: settings.activeId,
    barRight: settings.barRight,
    variant: settings.variant,
    onActiveChanged: settings.onActiveChanged,
    document: ui.element.ownerDocument,
  });
  const onDestroy = settings.onDestroy;
  const facade = ui.createPanel({
    id: settings.id,
    title: settings.title,
    position: settings.position,
    dock: settings.dock,
    width: settings.width,
    minWidth: settings.minWidth,
    collapsed: settings.collapsed,
    icon: settings.icon,
    content: tabs.element,
    onDestroy: () => {
      tabs.destroy?.();
      if (typeof onDestroy === 'function') onDestroy();
    },
  });
  facade.tabs = tabs;
  return facade;
}
