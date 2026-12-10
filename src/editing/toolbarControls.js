import { ToolbarEditor } from './toolbarEditor.js';

const icons = {
  'delete-selection': '<path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>',
  lasso: '<path d="M8 16c-3-1-5-3-5-6 0-4 4-6 9-6s9 3 9 7-4 7-10 7c-3 0-5-1-5-3 0-1 1-2 2-2 3 0 3 4 2 6l-2 3"/>',
  rectangle: '<rect x="3.5" y="5" width="17" height="14" rx="1" stroke-dasharray="3 3"/>',
  'move-nodes': '<circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>' +
    '<path d="M12 6.5V2m-2.5 2.5L12 2l2.5 2.5M12 17.5V22m-2.5-2.5L12 22l2.5-2.5M6.5 12H2m2.5-2.5L2 12l2.5 2.5M17.5 12H22m-2.5-2.5L22 12l-2.5 2.5"/>',
  pointer: '<path d="m5 3 14 10-7 1-3 7Z"/>',
};

function svg(paths) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true">' + paths + '</svg>';
}

function editIcon(kind, deleting = false, sourceChosen = false) {
  const element = kind === 'node'
    ? '<circle cx="9" cy="9.5" r="5.75"/>'
    : '<path d="M7 13.5l5.5-6.2"/><circle cx="14" cy="5.5" r="2.5"/>' +
      '<circle cx="5.5" cy="15.3" r="2.5" fill="' + (sourceChosen ? 'currentColor' : 'none') + '"/>';
  // Both tools share a lower-right badge anchor, including during Shift-delete.
  const badge = deleting ? '<path d="M14.5 18h7"/>' : '<path d="M14.5 18h7M18 14.5v7"/>';
  return element + badge;
}

function confirmRemoval(helios, win) {
  const state = helios.behaviors.get('selection')?.state;
  const items = [['node', state?.selectedNodes.size], ['edge', state?.selectedEdges.size]];
  const counts = items.filter(([, count]) => count).map(([kind, count]) => count + ' ' + kind + (count === 1 ? '' : 's'));
  if (!counts.length) return;
  const incident = state.selectedNodes.size ? ' Deleting a node also removes all of its connected edges.' : '';
  if (win.confirm('Delete the selected ' + counts.join(' and ') + '?' + incident)) helios.deleteSelection();
}

/** Mount the horizontal tool group. Picking is retained only while an editing tool is armed. */
export function setupToolbarTools(helios, row, buttons, areaSelection, listen, cleanup) {
  const doc = row.ownerDocument;
  row.setAttribute('role', 'group');
  row.setAttribute('aria-label', 'Graph tools');
  let area = helios.behaviors?.get('selection')?.areaTool?.() ?? 'off';
  let editor;
  function add(name, label, paths) {
    const button = helios._quickControlButton(doc, { name, label, html: svg(paths) });
    buttons[name] = button;
    row.appendChild(button);
    return button;
  }
  const remove = add('delete-selection', 'Delete selection', icons['delete-selection']);
  listen(remove, 'click', () => confirmRemoval(helios, doc.defaultView));
  function arm(name, event) {
    if (!helios.editing()) return;
    if (area !== 'off') helios.behavior.selection.areaTool('off');
    editor ??= new ToolbarEditor(helios, sync);
    helios._toolbarEditor = editor;
    editor.setTool(name);
    editor.setShift(event?.shiftKey === true);
  }
  const move = add('move-nodes', 'Move nodes', icons['move-nodes']);
  move.title = 'Move nodes (hold Alt or Option when releasing to pin)';
  listen(move, 'click', event => arm('move-nodes', event));
  for (const kind of ['node', 'edge']) {
    const name = 'add-' + kind;
    const button = add(name, 'Add ' + kind, editIcon(kind));
    listen(button, 'click', event => arm(name, event));
  }
  if (areaSelection) {
    for (const name of ['lasso', 'rectangle']) {
      const button = add(name, (name === 'lasso' ? 'Lasso' : 'Rectangle') + ' selection', icons[name]);
      listen(button, 'click', () => {
        editor?.setTool('pointer');
        helios.behavior.selection.areaTool(area === name ? 'off' : name);
      });
    }
  }
  const pointer = add('pointer', 'Pointer', icons.pointer);
  listen(pointer, 'click', () => {
    editor?.setTool('pointer');
    if (area !== 'off') helios.behavior.selection.areaTool('off');
  });

  let previousVisibleCount = 0;
  function sync() {
    const editing = helios.editing();
    const state = helios.behaviors?.get('selection')?.state;
    const active = area === 'off' ? (editor?.tool ?? 'pointer') : area;
    remove.hidden = !(editing && (state?.selectedNodes.size || state?.selectedEdges.size));
    move.hidden = !editing;
    pointer.hidden = !(areaSelection || editing);
    row.hidden = pointer.hidden;
    for (const kind of ['node', 'edge']) {
      const name = 'add-' + kind;
      const button = buttons[name];
      const deleting = active === name && editor?.shift === true;
      const placingEdge = active === 'add-edge' && kind === 'edge' && !deleting;
      const sourceChosen = placingEdge && editor.source != null;
      const label = sourceChosen
        ? 'Add edge from node ' + editor.source + ' (choose target)'
        : (deleting ? 'Remove ' : 'Add ') + kind;
      button.hidden = !editing;
      if (button.getAttribute('aria-label') !== label) {
        button.setAttribute('aria-label', label);
        button.innerHTML = svg(editIcon(kind, deleting, sourceChosen));
      }
      button.title = placingEdge
        ? (sourceChosen ? label : 'Add edge (choose source node)')
        : (deleting ? label : label + ' (hold Shift to remove)');
    }
    for (const name of ['pointer', 'lasso', 'rectangle', 'add-node', 'add-edge', 'move-nodes']) {
      const button = buttons[name];
      if (!button) continue;
      button.setAttribute('aria-pressed', String(name === active));
      button.classList.toggle('is-active', name === active);
    }
    const visibleCount = row.hidden ? 0 : Array.from(row.children).filter(button => !button.hidden).length;
    if (visibleCount !== previousVisibleCount) {
      previousVisibleCount = visibleCount;
      helios._updateQuickControlsPlacement();
      helios.scheduler?.requestRender?.();
    }
  }
  cleanup(helios.on('selection:area-tool', event => {
    area = event.detail.tool;
    if (area !== 'off') editor?.setTool('pointer');
    sync();
  }));
  cleanup(helios.on('selection:changed', ({ detail }) => {
    if (!helios.editing()) return;
    const { selectedNodes, selectedEdges } = detail.state;
    const empty = !selectedNodes.size && !selectedEdges.size;
    if (empty !== remove.hidden) sync();
  }));
  cleanup(helios.on('editing:changed', sync));
  cleanup(() => {
    editor?.destroy();
    helios._toolbarEditor = null;
  });
  sync();
}
