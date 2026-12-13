/**
 * `ui.panelManager`: the 0.12 `PanelManager`, over the arrangement and the
 * panels of the interface.
 *
 * Specification: docs/ui/spec/14_compatibility.md, section 5, and
 * docs/ui/spec/07_docks_and_arrangement.md, section 13.
 */

/**
 * What the facade asks of the interface.
 * @typedef {object} PanelManagerHost
 * @property {(id: string) => import('./PanelFacade.js').PanelFacade | null} find - The panel object of a panel `createPanel` or a factory made, by the id it was made with.
 * @property {() => import('./PanelFacade.js').PanelFacade[]} list - Every such panel object, in the order they were made.
 * @property {(name: string, instead: string, options?: { ignored?: boolean }) => void} note - Reports the use of a deprecated name.
 */

/**
 * The 0.12 panel manager: `createPanel`, `getPanel`, `getPanels`,
 * `removePanel`, `getDockInsets`, `onDockMetricsChange`,
 * `setResponsivePresentation`, `serializeState` and `restoreState`. Each
 * method says once that it is deprecated and names what replaces it.
 *
 * @public
 * @example
 * const panel = ui.panelManager.getPanel('helios-ui-layout');   // the object createLayoutPanel() returned
 * ui.panelManager.getDockInsets();                              // the same as ui.insets
 */
export class PanelManagerFacade {
  #ui;
  #host;

  /**
   * @param {object} ui - The `HeliosUI`.
   * @param {PanelManagerHost} host
   */
  constructor(ui, host) {
    this.#ui = ui;
    this.#host = host;
  }

  /**
   * Shows content of the host's in a panel: `ui.createPanel(options)`.
   * @deprecated Use `ui.createPanel(options)`.
   * @param {object} options - As for `ui.createPanel`.
   * @returns {import('./PanelFacade.js').PanelFacade}
   */
  createPanel(options) {
    this.#host.note('ui.panelManager.createPanel()', 'ui.createPanel(options)');
    return this.#ui.createPanel(options);
  }

  /**
   * The panel object of a panel that `createPanel` or a factory made, by the
   * id it was made with (`'helios-ui-selection'`), or by the id it has now.
   * @deprecated Use `ui.panel(id)`, which gives the panel element.
   * @param {string} id
   * @returns {import('./PanelFacade.js').PanelFacade | null}
   */
  getPanel(id) {
    this.#host.note('ui.panelManager.getPanel()', 'ui.panel(id)');
    return this.#host.find(id);
  }

  /**
   * The panel objects of the panels that `createPanel` and the factories made.
   * @deprecated Use `ui.arrangement.openKeys()` and `ui.panel(id)`.
   * @returns {import('./PanelFacade.js').PanelFacade[]}
   */
  getPanels() {
    this.#host.note('ui.panelManager.getPanels()', 'ui.arrangement.openKeys() and ui.panel(id)');
    return this.#host.list();
  }

  /**
   * Destroys the panel of a panel object: `panel.destroy()`.
   * @deprecated Use `destroy()` of the panel object, or `ui.close(id)`.
   * @param {string} id
   */
  removePanel(id) {
    this.#host.note('ui.panelManager.removePanel()', 'panel.destroy(), or ui.close(id)');
    this.#host.find(id)?.destroy();
  }

  /**
   * The room the docks cover at each edge of the canvas, in pixels.
   * @deprecated Use `ui.insets`.
   * @returns {{ top: number, right: number, bottom: number, left: number }}
   */
  getDockInsets() {
    this.#host.note('ui.panelManager.getDockInsets()', 'ui.insets');
    return { ...this.#ui.insets };
  }

  /**
   * Calls `callback` with the insets now and whenever they change.
   * @deprecated Listen to `helios-insets-change` on `ui.element`.
   * @param {(insets: { top: number, right: number, bottom: number, left: number }) => void} callback
   * @returns {() => void} Stops the calls.
   */
  onDockMetricsChange(callback) {
    this.#host.note('ui.panelManager.onDockMetricsChange()', "ui.element.addEventListener('helios-insets-change', ...)");
    if (typeof callback !== 'function') return () => {};
    const element = this.#ui.element;
    const listener = (event) => callback({ ...event.detail.insets });
    element.addEventListener('helios-insets-change', listener);
    callback({ ...this.#ui.insets });
    return () => element.removeEventListener('helios-insets-change', listener);
  }

  /**
   * Does nothing: the layout mode belongs to the workspace, which decides it
   * from its size, or from the interface behavior.
   * @deprecated Use the option `layout` of `HeliosUI`.
   * @returns {this}
   */
  setResponsivePresentation() {
    this.#host.note('ui.panelManager.setResponsivePresentation()', 'the option layout of HeliosUI', { ignored: true });
    return this;
  }

  /**
   * The panels and the order of the side docks in the shape 0.12 saved.
   * @deprecated Use `ui.arrangement.snapshot()`.
   * @returns {{ panels: Record<string, object>, dockOrder: { left: string[], right: string[] } }}
   */
  serializeState() {
    this.#host.note('ui.panelManager.serializeState()', 'ui.arrangement.snapshot()');
    const { panels, dockOrder } = this.#ui.serializeState();
    return { panels, dockOrder };
  }

  /**
   * Applies panels and an order of the side docks in the shape 0.12 saved.
   * @deprecated Use `ui.arrangement.restore(snapshot)`.
   * @param {{ panels?: Record<string, object>, dockOrder?: { left?: string[], right?: string[] } }} [state]
   * @returns {this}
   */
  restoreState(state = {}) {
    this.#host.note('ui.panelManager.restoreState()', 'ui.arrangement.restore(snapshot)');
    if (state && typeof state === 'object') this.#ui.restoreState({ panels: state.panels ?? {}, dockOrder: state.dockOrder ?? {} });
    return this;
  }
}
