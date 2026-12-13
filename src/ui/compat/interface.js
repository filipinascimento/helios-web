/**
 * The interface behavior of the engine and the layout mode of the workspace.
 *
 * `InterfaceBehavior` publishes one of three modes, decided from the width
 * `getViewportWidth()` gives: `desktop`, `compact` and `fullscreen`. The new
 * layout has two, decided from the size of the workspace (01, section 12):
 * `desktop`, which narrows its docks itself where 0.12 had `compact`, and
 * `phone`, where 0.12 had `fullscreen`.
 *
 * Specification: docs/ui/spec/14_compatibility.md, sections 4, 5 and 11.
 */

/** The layout mode of each mode of the interface behavior. */
export const INTERFACE_LAYOUT = Object.freeze({ desktop: 'desktop', compact: 'desktop', fullscreen: 'phone' });

/** The options of the interface behavior that decide its mode, and so the layout mode. */
export const INTERFACE_LAYOUT_OPTIONS = Object.freeze(['compactBreakpoint', 'fullscreenBreakpoint']);

/**
 * The options of `InterfaceBehavior` a host gave `HeliosUI`: `interface`, or
 * the 0.12 form `behaviors.options.interface`.
 * @public
 * @param {object} given - The options of the constructor.
 * @returns {object | null}
 */
export function interfaceOptions(given) {
  const options = given?.interface ?? given?.behaviors?.options?.interface ?? null;
  return options && typeof options === 'object' && !Array.isArray(options) ? options : null;
}

/**
 * The width the interface behavior decides its mode from: the width of the
 * element the workspace is mounted in, else of the workspace, else of the
 * canvas of the instance, else of the window.
 * @public
 * @param {object} ui - The `HeliosUI`.
 * @returns {number} Width in CSS pixels, or 0 when nothing has one.
 */
export function getViewportWidth(ui) {
  const container = ui.container;
  const candidates = [
    container?.clientWidth,
    container?.getBoundingClientRect?.()?.width,
    ui.element?.getBoundingClientRect?.()?.width,
    ui.helios?.layers?.size?.width,
    ui.helios?.size?.width,
    ui.element?.ownerDocument?.defaultView?.innerWidth,
  ];
  for (const value of candidates) {
    const width = Number(value);
    if (Number.isFinite(width) && width > 0) return width;
  }
  return 0;
}

/**
 * Applies the state the interface behavior publishes. When the host gave the
 * behavior the breakpoints of its modes (the option `interface`) and did not
 * force a layout mode, the mode of the behavior sets the layout mode:
 * `fullscreen` is `phone`, `desktop` and `compact` are `desktop`. Otherwise
 * the layout follows the size of the workspace, which gives the same modes by
 * the library's own rule. The state is kept on the workspace element as
 * `data-interface-mode`.
 * @public
 * @param {object} ui - The `HeliosUI`.
 * @param {object} state - What `InterfaceBehavior` passes: `{ mode, dockSide, controlsOpen, activePanelId, focused, interfaceVisible, resumePrompt }`.
 * @param {boolean} drives - Whether the behavior's mode sets the layout mode.
 * @returns {'desktop' | 'phone' | null} The layout mode that was set, or `null` when none was.
 */
export function applyInterfaceBehaviorState(ui, state, drives) {
  const snapshot = state && typeof state === 'object' ? state : {};
  const mode = Object.hasOwn(INTERFACE_LAYOUT, snapshot.mode) ? snapshot.mode : 'desktop';
  const workspace = ui.element;
  if (workspace.getAttribute('data-interface-mode') !== mode) workspace.setAttribute('data-interface-mode', mode);
  if (!drives) return null;
  const layout = INTERFACE_LAYOUT[mode];
  if (workspace.layoutMode !== layout) workspace.layoutMode = layout;
  return layout;
}
