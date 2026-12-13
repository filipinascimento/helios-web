/**
 * The engine's `quickControls` option: the canvas toolbar of a Helios
 * instance that has no interface over its canvas. The engine mounts it in a
 * layer of its own, in a scope that gives it the instance, a theme and a
 * registry in which the parts of the option turned its tools on and off.
 *
 * Specification: docs/ui/spec/08_bars_and_tools.md, section 9.
 */
import { registerBuiltinTools } from './components/bars/builtinTools.js';
import { deletionQuestion, selectionCount } from './components/bars/canvasActions.js';
import { HeliosCanvasToolbar } from './components/bars/HeliosCanvasToolbar.js';
import { contextOf } from './core/context.js';
import { createElement } from './core/HeliosElement.js';
import { HeliosScope } from './core/HeliosScope.js';
import { defaultRegistry, UIRegistry } from './core/registry.js';
import { deprecate } from './compat/deprecate.js';

/** The name of the engine layer the toolbar is mounted in. */
export const QUICK_CONTROLS_LAYER = 'quick-controls';

/** The tools each part of the option shows: a part that is not `true` unregisters them for this instance. */
const TOOLS_OF = Object.freeze({
  autoFit: Object.freeze(['view.fit']),
  layout: Object.freeze(['view.layout']),
  zoom: Object.freeze(['view.zoom-in', 'view.zoom-out']),
  areaSelection: Object.freeze(['select.lasso', 'select.rectangle']),
});

// The row keeps this far from the left edge of the place, as in a workspace.
const ROW_START = 20;

/**
 * The parts of the `quickControls` option the toolbar reads.
 * @typedef {object} QuickControlsConfig
 * @property {boolean} autoFit - The fit tool.
 * @property {boolean} layout - The layout tool.
 * @property {boolean} zoom - The two zoom tools.
 * @property {boolean} areaSelection - The lasso and the rectangle.
 * @property {boolean} reserveLegendSpace - Whether legends and labels are kept out from under the column.
 * @property {number | null} buttonSize - The size of a tool in pixels, or `null` for that of the theme.
 * @property {number | null} margin - The distance from the edge of the canvas in pixels, or `null` for the toolbar's own.
 * @property {number | null} gap - Not used any more: the tools are joined in one frame. A value is reported once.
 * @property {number} zoomFactor - By how much one press of a zoom tool zooms.
 */

/**
 * Where the toolbar stands, in the layout pixels of the engine's root.
 * @typedef {object} QuickControlsBoxes
 * @property {{ left: number, top: number, width: number, height: number }} column - The corner and the column under it.
 * @property {Array<{ left: number, top: number, width: number, height: number }>} rows - The row, and the selection chip while it is shown.
 */

/**
 * The toolbar the engine mounted, and what it does with it.
 * @typedef {object} QuickControls
 * @property {HTMLElement} root - The toolbar: a `helios-canvas-toolbar`. It carries the class `helios-quick-controls` and the theme as `data-theme`.
 * @property {HTMLElement} scope - The layer: the scope the toolbar stands in.
 * @property {import('../core/registry.js').UIRegistry} registry - The registry of this instance's toolbar.
 * @property {(theme: string) => void} setTheme - Shows the toolbar in another theme.
 * @property {(insets: { top?: number, right?: number, left?: number }) => boolean} place - Keeps the toolbar clear of what covers the edges of the root. `true` when the toolbar moved.
 * @property {() => number} reservedWidth - The width of the column, or 0 when the toolbar keeps no room.
 * @property {() => number} inset - The distance of the toolbar from the edge of its place.
 * @property {() => QuickControlsBoxes | null} measure - Where the toolbar stands, or `null` while it is not shown.
 * @property {() => void} refresh - Reads again what the instance can do: after a behavior was attached or removed.
 * @property {() => void} destroy - Removes the toolbar and its layer.
 */

// As in 0.12, the toolbar of the engine asks before every removal, with the dialog of the browser.
function askingDelete(spec) {
  const { command, ...rest } = spec;
  return {
    ...rest,
    run: (helios, event, context) => {
      const counts = selectionCount(helios);
      if (!counts.total) return;
      const { message } = deletionQuestion(context.toolbar, counts);
      if (context.toolbar.ownerDocument.defaultView.confirm(message)) helios.deleteSelection();
    },
  };
}

/**
 * Mounts the canvas toolbar of a Helios instance in a layer of its own.
 *
 * @param {object} helios - The Helios instance.
 * @param {object} options
 * @param {{ root: HTMLElement, addLayer(name: string, element: HTMLElement): void, removeLayer(name: string): void }} options.layers - The layer manager of the instance.
 * @param {QuickControlsConfig} options.config - The option, with its defaults.
 * @param {string} options.theme - A theme name.
 * @param {() => void} [options.changed] - Called when a part of the toolbar has another size: the row wrapped, a tool or the chip came or went.
 * @returns {QuickControls | null} `null` where there is no page to mount custom elements in.
 */
export function mountQuickControls(helios, { layers, config, theme, changed = null }) {
  const doc = layers?.root?.ownerDocument ?? null;
  const view = doc?.defaultView ?? null;
  if (!view?.customElements || typeof layers.addLayer !== 'function') return null;

  registerBuiltinTools();
  const registry = new UIRegistry({ parent: defaultRegistry });
  for (const [part, ids] of Object.entries(TOOLS_OF)) {
    if (config[part] === true) continue;
    for (const id of ids) registry.tools.unregister(id);
  }
  const remove = registry.tools.get('edit.delete');
  if (remove) registry.tools.set(askingDelete(remove));
  if (config.gap != null) deprecate('The option quickControls.gap', '', { ignored: true });

  const scope = createElement(doc, HeliosScope, { class: 'helios-quick-controls-layer', helios, registry, theme });
  // The selection chip opens the Inspector of a workspace. Without one a host turns it on and hears `helios-inspect`.
  const root = createElement(doc, HeliosCanvasToolbar, { chip: false, zoomFactor: config.zoomFactor, reserveLegendSpace: config.reserveLegendSpace });
  root.dataset.theme = theme;
  if (config.buttonSize != null) root.style.setProperty('--helios-ui-tool-size', `${config.buttonSize}px`);
  if (config.margin != null) root.style.setProperty('--helios-canvas-toolbar-inset', `${config.margin}px`);
  scope.append(root);
  layers.addLayer(QUICK_CONTROLS_LAYER, scope);

  const placed = { top: null, right: null, left: null };
  const write = (name, property, value) => {
    if (placed[name] === value) return false;
    placed[name] = value;
    root.style.setProperty(property, `${value}px`);
    return true;
  };
  const place = ({ top = 0, right = 0, left = 0 } = {}) => {
    const moved = [
      write('top', '--helios-canvas-toolbar-top', Math.max(0, top)),
      write('right', '--helios-canvas-toolbar-dock', Math.max(0, right)),
      write('left', '--helios-canvas-toolbar-start', Math.max(0, left) + Math.max(ROW_START, config.margin ?? 0)),
    ];
    return moved.includes(true);
  };
  place();

  let sizes = null;
  if (typeof changed === 'function' && typeof view.ResizeObserver === 'function') {
    sizes = new view.ResizeObserver(() => changed());
    for (const part of [root, root.rowElement, root.columnElement, root.chipElement]) sizes.observe(part);
  }

  return {
    root,
    scope,
    registry,
    setTheme(name) {
      scope.theme = name;
      // What reads the 0.12 attribute reads it at once; the toolbar writes the theme in effect when it follows.
      root.dataset.theme = name;
    },
    place,
    reservedWidth: () => root.reservedWidth,
    inset: () => Number.parseFloat(view.getComputedStyle(root).getPropertyValue('--helios-canvas-toolbar-inset')) || 0,
    measure: () => root.occupied(),
    refresh() {
      contextOf(root, 'capabilities')?.refresh?.();
    },
    destroy() {
      sizes?.disconnect();
      sizes = null;
      layers.removeLayer?.(QUICK_CONTROLS_LAYER);
      scope.remove();
    },
  };
}
