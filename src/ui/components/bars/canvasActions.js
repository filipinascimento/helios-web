/**
 * What the canvas tools do with a Helios instance. The built-in tools and
 * the commands of the same names call these, so one action has one
 * implementation.
 *
 * Specification: docs/ui/spec/08_bars_and_tools.md, sections 4 and 8.
 */

import { contextOf } from '../../core/context.js';
import { resolveString } from '../../core/strings.js';

/** The dimensions of a view. */
export const DIMENSIONS = Object.freeze(['2d', '3d']);

/** The tools of the pointer set, as `pointerTool` names them. */
export const POINTER_TOOLS = Object.freeze(['pointer', 'add-node', 'add-edge', 'move-nodes', 'lasso', 'rectangle']);

/** The settings key of the dimension. */
export const DIMENSION_KEY = 'scene.dimension';

const AREA_TOOLS = Object.freeze(['lasso', 'rectangle']);

const selectionOf = (helios) => helios?.behaviors?.get?.('selection') ?? null;

/**
 * How much is selected.
 * @param {object | null | undefined} helios
 * @returns {{ nodes: number, edges: number, total: number }}
 */
export function selectionCount(helios) {
  const state = selectionOf(helios)?.state ?? null;
  const nodes = state?.selectedNodes?.size ?? 0;
  const edges = state?.selectedEdges?.size ?? 0;
  return { nodes, edges, total: nodes + edges };
}

/**
 * The tool that owns a drag on the canvas: an area tool of the selection, or
 * the graph tool of the instance.
 * @param {object} helios
 * @returns {'pointer' | 'add-node' | 'add-edge' | 'move-nodes' | 'lasso' | 'rectangle'}
 */
export function pointerTool(helios) {
  const area = selectionOf(helios)?.areaTool?.() ?? 'off';
  return area !== 'off' ? area : helios.editingTool();
}

/**
 * Chooses the tool of the pointer set. An area tool sets the graph tool to
 * `pointer`, and a graph tool turns the area tool off, so a drag on the
 * canvas has one meaning.
 * @param {object} helios
 * @param {'pointer' | 'add-node' | 'add-edge' | 'move-nodes' | 'lasso' | 'rectangle'} tool
 * @throws {RangeError} For a name that is not a tool.
 * @throws {Error} For an add tool while editing is disabled.
 */
export function choosePointerTool(helios, tool) {
  if (!POINTER_TOOLS.includes(tool)) throw new RangeError(`Helios UI: "${tool}" is not a tool of the pointer: ${POINTER_TOOLS.join(', ')}.`);
  const selection = selectionOf(helios);
  if (AREA_TOOLS.includes(tool)) {
    helios.editingTool('pointer');
    selection.areaTool(tool);
    return;
  }
  if (selection && selection.areaTool() !== 'off') selection.areaTool('off');
  helios.editingTool(tool);
}

/**
 * Whether the view follows the network: automatic fit.
 * @param {object} helios
 * @returns {boolean}
 */
export function fitActive(helios) {
  return helios.cameraControls()?.autoFit === true;
}

/**
 * Turns automatic fit on and frames the network at once, or turns it off.
 * @param {object} helios
 * @returns {boolean} Whether automatic fit is on now.
 */
export function toggleFit(helios) {
  const next = !fitActive(helios);
  helios.cameraControls({ autoFit: next, followTarget: false, targetNodeIndices: null });
  if (next) helios.requestFrameNetwork({ animate: helios.cameraControls()?.animation === true, resetOrientation: helios.mode() === '3d' });
  return next;
}

/**
 * Whether the layout runs.
 * @param {object} helios
 * @returns {boolean}
 */
export function layoutRunning(helios) {
  return helios.scheduler.getLayoutState() !== 'stopped';
}

/**
 * Pauses a running layout, or runs a stopped one.
 * @param {object} helios
 * @returns {boolean} Whether the layout runs now.
 */
export function toggleLayout(helios) {
  if (layoutRunning(helios)) helios.stopLayout();
  else helios.startLayout();
  return layoutRunning(helios);
}

/**
 * Zooms the view about its centre, and turns automatic fit off.
 * @param {object} helios
 * @param {number} factor - Above 1 zooms in.
 * @returns {boolean} `false` when the view is at a limit.
 */
export function zoomView(helios, factor) {
  if (fitActive(helios)) helios.cameraControls({ autoFit: false });
  return helios.zoomBy(factor);
}

/**
 * The dimension to show: the one a switch is going to, or the current one.
 * @param {object} helios
 * @param {{ wanted?: string | null }} [state] - The record `switchDimension` keeps.
 * @returns {'2d' | '3d'}
 */
export function shownDimension(helios, state) {
  return state?.wanted ?? helios.mode();
}

/**
 * Switches the dimension of the view. The switch moves the camera for a
 * moment; a choice made meanwhile through the same record is applied after
 * it, so one switch runs at a time and the last choice wins. A dimension that
 * something else chose meanwhile is left as it is. A call made while a switch
 * runs settles with that switch, when the view has the last choice: code that
 * waits for the call can read `helios.mode()` after it.
 * @param {object} helios
 * @param {'2d' | '3d'} mode
 * @param {object} [options]
 * @param {{ wanted?: string | null, switching?: boolean }} [options.state] - A record that is kept between calls: `wanted` and `switching` say what is going on.
 * @param {() => void} [options.changed] - Called when the record changed.
 * @param {object | null} [options.settings] - A settings store: the choice is written to `scene.dimension`, so that it counts as a change of the user.
 * @returns {Promise<void>} Settles when the switch that applies this choice is over: the one this call started, or the one that was running.
 */
export async function switchDimension(helios, mode, { state = {}, changed = null, settings = null } = {}) {
  if (!DIMENSIONS.includes(mode)) throw new RangeError('Helios UI: a dimension is "2d" or "3d".');
  state.wanted = mode;
  changed?.();
  // One switch at a time: the one that runs applies this choice, and this call settles with it.
  if (state.switching) return runningSwitches.get(state);
  state.switching = true;
  const run = (async () => {
    try {
      // Again only for a later choice of this record: two records that switched in turn would never end.
      let applied;
      do {
        applied = state.wanted;
        if (helios.mode() !== applied) await helios.setMode(applied);
      } while (state.wanted !== applied);
      if (settings?.entry?.(DIMENSION_KEY)) settings.set(DIMENSION_KEY, helios.mode());
    } finally {
      state.switching = false;
      state.wanted = null;
      runningSwitches.delete(state);
      changed?.();
    }
  })();
  runningSwitches.set(state, run);
  return run;
}

// The switch each record runs, for the calls that are made meanwhile.
const runningSwitches = /* @__PURE__ */ new WeakMap();

/** Above this many elements, deleting the selection asks first. */
export const DELETE_CONFIRM_ABOVE = 50;

/**
 * Deletes what is selected. Above 50 elements it asks first.
 * @param {object} helios
 * @param {Element} owner - An element of the scope, or the scope or the workspace itself: it says where the dialog opens, and with which text.
 * @returns {Promise<boolean>} Whether something was deleted.
 */
export async function deleteSelection(helios, owner) {
  const { nodes, edges, total } = selectionCount(helios);
  if (!total) return false;
  if (total > DELETE_CONFIRM_ABOVE) {
    const question = deletionQuestion(owner, { nodes, edges });
    const confirmed = await contextOf(owner, 'registry').components.get('dialog').confirm(owner, { ...question, danger: true });
    if (!confirmed) return false;
  }
  helios.deleteSelection();
  return true;
}

/**
 * What a removal of the selection is asked with, in the language of an element's scope.
 * @param {Element} owner - An element of the scope.
 * @param {{ nodes: number, edges: number }} counts - How much is selected.
 * @returns {{ heading: string, message: string, confirmLabel: string }}
 */
export function deletionQuestion(owner, { nodes, edges }) {
  const strings = contextOf(owner, 'strings');
  const t = (key, params) => resolveString(strings, key, params);
  const parts = [];
  if (nodes) parts.push(t('selection.nodes', { count: nodes }));
  if (edges) parts.push(t('selection.edges', { count: edges }));
  const items = parts.length === 2 ? t('selection.both', { nodes: parts[0], edges: parts[1] }) : parts[0];
  const message = [t('selection.delete.message', { items })];
  if (nodes) message.push(t('selection.delete.incident'));
  return { heading: t('selection.delete.heading'), message: message.join(' '), confirmLabel: t('selection.delete.confirm') };
}

/**
 * Clears the selection.
 * @param {object} helios
 * @returns {boolean} Whether something was selected.
 */
export function clearSelection(helios) {
  if (!selectionCount(helios).total) return false;
  selectionOf(helios).clearSelection();
  return true;
}
