/**
 * The built-in tools of the canvas: the edit tools, the pointer set and the
 * tools of the view.
 *
 * Specification: docs/ui/spec/08_bars_and_tools.md, section 4.
 */
import { defaultRegistry } from '../../core/registry.js';
import {
  choosePointerTool, deleteSelection, DIMENSIONS, fitActive, layoutRunning, pointerTool, selectionCount,
  shownDimension, switchDimension, toggleFit, toggleLayout, zoomView,
} from './canvasActions.js';

/** The factor of the zoom tools where a toolbar's `options.zoomFactor` gives none. */
export const DEFAULT_ZOOM_FACTOR = 1.25;

// What changes the pressed tool of the pointer set.
const POINTER_WATCH = Object.freeze(['editing:tool', 'selection:area-tool', 'editing:changed']);

const zoomFactor = (context) => {
  const factor = Number(context?.options?.zoomFactor);
  return Number.isFinite(factor) && factor > 1 ? factor : DEFAULT_ZOOM_FACTOR;
};

// One tool of the pointer set: pressed while the instance says it is the chosen one. It builds the tool and does
// nothing else, and says so: a bundle that never reads the table of tools drops it.
/* @__NO_SIDE_EFFECTS__ */
const pointer = (tool, spec) => Object.freeze({
  exclusive: 'pointer',
  pressed: (helios) => pointerTool(helios) === tool,
  run: (helios) => choosePointerTool(helios, tool),
  watch: POINTER_WATCH,
  ...spec,
});

// The dimension tool switches. In a workspace the command does it, so that one switch runs at a time whoever
// asked: the tool, a shortcut or the host. The tool shows the choice and is busy meanwhile.
async function chooseDimension(helios, mode, context) {
  const { state, commands } = context;
  if (commands?.has?.('view.dimension') !== true) {
    await switchDimension(helios, mode, { state, changed: context.refresh, settings: context.settings });
    return;
  }
  state.wanted = mode;
  state.pending = (state.pending ?? 0) + 1;
  state.switching = true;
  context.refresh();
  try {
    await commands.run('view.dimension', mode);
  } catch {
    // Reported where the commands are.
  } finally {
    state.pending -= 1;
    if (state.pending === 0) {
      state.switching = false;
      state.wanted = null;
    }
    context.refresh();
  }
}

// An add tool removes while Shift is held: its badge and its name say so.
const removes = (helios, tool) => helios.editingTool() === tool && helios.editingToolRemoves();

/**
 * The tools every registry starts with, in the order of their groups. A host
 * replaces one with `ui.tools.set(spec)`, removes one with
 * `ui.tools.unregister(id)`, and adds its own with `ui.tools.register(spec)`.
 * The name of a tool can also be given by the string key `tool.<id>.label`.
 * @public
 */
export const BUILTIN_TOOLS = Object.freeze([
  Object.freeze({
    id: 'edit.delete',
    group: 'edit',
    order: 10,
    label: 'Delete selection',
    icon: 'delete-selection',
    requires: Object.freeze(['editing', 'selection']),
    visible: (helios) => selectionCount(helios).total > 0,
    command: 'selection.delete',
    run: (helios, event, context) => deleteSelection(helios, context.toolbar),
    watch: Object.freeze(['selection:changed']),
  }),
  pointer('add-node', {
    id: 'edit.add-node',
    group: 'edit',
    order: 20,
    label: (helios, { t }) => t(removes(helios, 'add-node') ? 'tool.remove-node' : 'tool.add-node'),
    hint: (helios, { t }) => t(removes(helios, 'add-node') ? 'tool.remove-node' : 'tool.add-node.hint'),
    icon: (helios) => (removes(helios, 'add-node') ? 'remove-node' : 'add-node'),
    requires: Object.freeze(['editing']),
  }),
  pointer('add-edge', {
    id: 'edit.add-edge',
    group: 'edit',
    order: 30,
    label: (helios, { t }) => t(removes(helios, 'add-edge') ? 'tool.remove-edge' : 'tool.add-edge'),
    hint: (helios, { t }) => {
      if (removes(helios, 'add-edge')) return t('tool.remove-edge');
      return t(helios.editingTool() === 'add-edge' ? 'tool.add-edge.drag' : 'tool.add-edge.hint');
    },
    icon: (helios) => (removes(helios, 'add-edge') ? 'remove-edge' : 'add-edge'),
    requires: Object.freeze(['editing']),
  }),
  pointer('lasso', {
    id: 'select.lasso',
    group: 'select',
    order: 10,
    label: 'Lasso',
    icon: 'lasso',
    requires: Object.freeze(['selection']),
  }),
  pointer('rectangle', {
    id: 'select.rectangle',
    group: 'select',
    order: 20,
    label: 'Rectangle',
    icon: 'rectangle',
    requires: Object.freeze(['selection']),
  }),
  pointer('move-nodes', {
    id: 'select.move',
    group: 'select',
    order: 30,
    label: 'Move nodes',
    hint: (helios, { t }) => t('tool.move.hint'),
    icon: 'move-nodes',
  }),
  pointer('pointer', {
    id: 'select.pointer',
    group: 'select',
    order: 40,
    label: 'Pointer',
    icon: 'pointer',
  }),
  Object.freeze({
    id: 'view.dimension',
    group: 'view',
    order: 10,
    label: (helios, { t, state }) => t('tool.dimension', { value: shownDimension(helios, state).toUpperCase() }),
    text: (helios, { state }) => shownDimension(helios, state).toUpperCase(),
    busy: (helios, { state }) => state.switching === true,
    menuOrientation: 'horizontal',
    menu: (helios, context) => DIMENSIONS.map((mode) => ({
      id: mode,
      type: 'radio',
      label: mode.toUpperCase(),
      checked: shownDimension(helios, context.state) === mode,
      run: () => chooseDimension(helios, mode, context),
    })),
    watch: Object.freeze(['mode:changed']),
  }),
  Object.freeze({
    id: 'view.fit',
    group: 'view',
    order: 20,
    label: 'Fit network',
    icon: 'fit',
    pressed: (helios) => fitActive(helios),
    command: 'view.fit',
    run: (helios) => { toggleFit(helios); },
    watch: Object.freeze(['camera:control-change']),
  }),
  Object.freeze({
    id: 'view.layout',
    group: 'view',
    order: 30,
    label: (helios, { t }) => t(layoutRunning(helios) ? 'tool.layout.pause' : 'tool.layout.run'),
    icon: (helios) => (layoutRunning(helios) ? 'pause' : 'play'),
    command: 'view.layout-toggle',
    run: (helios) => { toggleLayout(helios); },
    watch: Object.freeze(['layout:start', 'layout:stop', 'layout:changed']),
  }),
  Object.freeze({
    id: 'view.zoom-in',
    group: 'view',
    order: 40,
    label: 'Zoom in',
    icon: 'plus',
    command: 'view.zoom-in',
    run: (helios, event, context) => { zoomView(helios, zoomFactor(context)); },
  }),
  Object.freeze({
    id: 'view.zoom-out',
    group: 'view',
    order: 50,
    label: 'Zoom out',
    icon: 'minus',
    command: 'view.zoom-out',
    run: (helios, event, context) => { zoomView(helios, 1 / zoomFactor(context)); },
  }),
]);

/**
 * Registers the built-in tools in a registry. Entries that are already there
 * are kept. `defineHeliosUI()` does this for the default registry.
 * @public
 * @param {import('../../core/registry.js').UIRegistry} [registry] - Default: the default registry.
 * @returns {import('../../core/registry.js').UIRegistry}
 */
export function registerBuiltinTools(registry = defaultRegistry) {
  for (const spec of BUILTIN_TOOLS) {
    if (!registry.tools.has(spec.id)) registry.tools.register(spec);
  }
  return registry;
}
