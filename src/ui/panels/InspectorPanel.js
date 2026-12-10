import { createToggleControl } from '../controls/createToggleControl.js';

// Unproject at the camera's focus depth. This also handles a rotated 3D camera,
// orthographic projection and viewports inset by a docked panel.
export function positionOnFocusPlane(camera, rect, x, y) {
  if (!camera || !rect.width || !rect.height) throw new Error('The graph camera is not ready.');
  camera.updateMatrices();
  const clipX = 2 * x / rect.width - 1;
  const clipY = 1 - 2 * y / rect.height;
  if (camera.mode === '2d') {
    return [
      (clipX * camera.viewport.width / 2 - camera.pan2D[0]) / camera.zoom,
      (clipY * camera.viewport.height / 2 - camera.pan2D[1]) / camera.zoom,
      0,
    ];
  }
  const w = camera.projection === 'perspective' ? camera.distance : 1;
  const right = clipX * w / camera.projectionMatrix[0];
  const up = clipY * w / camera.projectionMatrix[5];
  return [0, 1, 2].map(i => camera.target[i] + camera.pan3D[i] + right * camera.right[i] + up * camera.up[i]);
}

function countLabel(count, noun) {
  return count ? count + ' ' + noun + (count === 1 ? '' : 's') : '';
}

function printable(value) {
  if (value == null) return '';
  if (Array.isArray(value)) return value.map(printable).join(', ');
  if (value && typeof value === 'object' && 'id' in value && 'weight' in value) return value.id + ' (' + value.weight + ')';
  return String(value);
}

function makeButton(doc, text) {
  const button = doc.createElement('button');
  button.type = 'button';
  button.className = 'helios-ui-button';
  button.textContent = text;
  return button;
}

function fieldEditor(doc, attribute, write) {
  const form = doc.createElement('form');
  form.className = 'helios-ui-inspector__field';
  const label = doc.createElement('span');
  label.textContent = attribute.name;
  label.title = attribute.type;
  form.append(label);
  const inputs = doc.createElement('div');
  inputs.className = 'helios-ui-inspector__values';
  const components = [];
  const makeInput = (v, i) => {
    const type = attribute.type;
    const choice = type === 'category' || type === 'boolean';
    const el = doc.createElement(choice ? 'select' : 'input');
    if (choice) {
      const choices = type === 'boolean'
        ? [{ id: true, label: 'True' }, { id: false, label: 'False' }]
        : attribute.choices ?? [];
      for (const item of choices) el.add(new Option(item.label, String(item.id)));
    } else if (['float', 'double', 'integer', 'unsignedInteger'].includes(type)) {
      el.type = 'number';
      el.step = type === 'float' || type === 'double' ? 'any' : '1';
      if (type === 'unsignedInteger') el.min = '0';
      el.required = true;
    } else {
      el.type = 'text';
    }
    el.value = printable(v);
    el.setAttribute('aria-label', attribute.dimension > 1 ? attribute.name + ' ' + (i + 1) : attribute.name);
    inputs.append(el);
    components.push(el);
  };
  if (write && attribute.editable) {
    const values = attribute.dimension > 1 ? attribute.value : [attribute.value];
    Array.from(values ?? []).forEach(makeInput);
    const save = makeButton(doc, 'Apply');
    save.setAttribute('aria-label', 'Apply ' + attribute.name);
    save.type = 'submit';
    save.hidden = true;
    form.append(inputs, save);
    const markDirty = () => { save.hidden = false; form.dataset.dirty = 'true'; };
    form.addEventListener('input', markDirty);
    form.addEventListener('change', markDirty);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const values = components.map(el => {
        if (attribute.type === 'boolean') return el.value === 'true';
        if (el.type === 'number' || attribute.type === 'category') return Number(el.value);
        return el.value;
      });
      if (write(attribute.name, attribute.dimension > 1 ? values : values[0])) {
        delete form.dataset.dirty;
        save.hidden = true;
      }
    });
  } else {
    const value = doc.createElement('span');
    value.className = 'helios-ui-inspector__readonly';
    value.textContent = attribute.type === 'category'
      ? attribute.choices?.find(item => item.id === attribute.value)?.label ?? printable(attribute.value)
      : printable(attribute.value);
    form.append(value);
  }
  return form;
}

export function createInspectorPanel(ui, options) {
  const helios = ui.helios;
  const doc = ui.container.ownerDocument;
  const root = doc.createElement('div');
  root.className = 'helios-ui-inspector';
  const tools = doc.createElement('div');
  tools.className = 'helios-ui-inspector__tools';
  const switchLabel = doc.createElement('label');
  const editing = createToggleControl({ checked: helios.editing(), ariaLabel: 'Edit network' });
  switchLabel.append('Edit network', editing);
  switchLabel.hidden = options.editable !== true;
  const addNode = makeButton(doc, 'Add node');
  const addEdge = makeButton(doc, 'Add edge');
  const remove = makeButton(doc, 'Delete selection');
  remove.classList.add('helios-ui-button--danger');
  tools.append(addNode, addEdge, remove);
  const find = doc.createElement('form');
  find.className = 'helios-ui-inspector__lookup';
  const scope = doc.createElement('select');
  scope.setAttribute('aria-label', 'Element type');
  scope.add(new Option('Node', 'node'));
  scope.add(new Option('Edge', 'edge'));
  const id = doc.createElement('input');
  id.type = 'number';
  id.min = '0';
  id.step = '1';
  id.required = true;
  id.placeholder = 'ID';
  id.setAttribute('aria-label', 'Element ID');
  const inspect = makeButton(doc, 'Inspect');
  inspect.type = 'submit';
  find.append(scope, id, inspect);
  const pickOnGraph = makeButton(doc, 'Pick on graph');
  pickOnGraph.classList.add('helios-ui-inspector__pick');
  const status = doc.createElement('div');
  status.setAttribute('role', 'status');
  const prompt = doc.createElement('div');
  prompt.className = 'helios-ui-inspector-prompt';
  prompt.hidden = true;
  const instruction = doc.createElement('span');
  instruction.setAttribute('role', 'status');
  const cancel = makeButton(doc, 'Cancel');
  prompt.append(instruction, cancel);
  const heading = doc.createElement('strong');
  const summary = doc.createElement('div');
  summary.className = 'helios-ui-inspector__summary';
  const select = makeButton(doc, 'Select');
  summary.append(heading, select);
  const fields = doc.createElement('div');
  root.append(switchLabel, tools, find, pickOnGraph, status, summary, fields);

  let target = null;
  let tool = null;
  let source = null;
  let frame = null;
  let returnToInspector = false;
  let networkOff = [];
  let subscriptions = [];
  let rows = new Map();
  let intersects = false;
  let releasePicking = null;
  function syncPicking() {
    const active = ui.container.dataset.interfaceVisible !== 'false' &&
      (tool || (intersects && !panel.collapsed() && !panel.element.hidden &&
        panel.element.dataset.interfaceState !== 'background' && panel.element.dataset.interfaceVisible !== 'false'));
    if (active && !releasePicking) releasePicking = helios._retainInspectorPicking();
    if (!active && releasePicking) {
      releasePicking();
      releasePicking = null;
    }
  }

  const editable = () => options.editable === true && helios.editing();
  const selection = options.editable === true ? helios.getBehavior('selection') : null;
  function syncSelection() {
    const state = selection?.state;
    const nodeCount = state?.selectedNodes.size ?? 0;
    const edgeCount = state?.selectedEdges.size ?? 0;
    remove.disabled = nodeCount + edgeCount === 0;
    select.hidden = !target || !selection || !editable();
    const selected = target?.scope === 'node'
      ? state?.selectedNodes.has(target.id) : state?.selectedEdges.has(target?.id);
    select.textContent = selected ? 'Deselect' : 'Select';
    select.setAttribute('aria-pressed', String(Boolean(selected)));
  }
  function resetRows() {
    rows = new Map();
    fields.replaceChildren();
  }
  function inspectElement(kind, index) {
    if (target?.scope !== kind || target?.id !== index) resetRows();
    target = kind ? { scope: kind, id: index } : null;
    scope.value = kind ?? 'node';
    id.value = kind ? String(index) : '';
    render();
  }
  function render() {
    const item = target && helios.inspectElement(target.scope, target.id);
    summary.hidden = !item;
    if (!item) {
      if (target) status.textContent = 'This ' + target.scope + ' no longer exists.';
      target = null;
      heading.textContent = '';
      syncSelection();
      resetRows();
      return;
    }
    heading.textContent = item.scope === 'node' ? 'Node ' + item.id : 'Edge ' + item.id +
      ' (' + item.source + (helios.network.directed ? ' → ' : ' — ') + item.target + ')';
    syncSelection();
    const retained = new Map();
    const write = editable() ? (name, value) => {
      try {
        helios.setElementAttribute(item.scope, item.id, name, value);
        status.textContent = 'Updated ' + name + '.';
        return true;
      } catch (error) {
        status.textContent = error.message;
        return false;
      }
    } : null;
    for (const attr of item.attributes) {
      const prior = rows.get(attr.name);
      const signature = [attr.type, attr.dimension, Boolean(write && attr.editable), printable(attr.value),
        ...(attr.choices ?? []).map(choice => [choice.id, choice.label])];
      const key = JSON.stringify(signature);
      const keep = prior && (prior.key === key || (prior.el.dataset.dirty && write && attr.editable && prior.type === attr.type && prior.dimension === attr.dimension));
      const row = keep ? prior : { key, type: attr.type, dimension: attr.dimension, el: fieldEditor(doc, attr, write) };
      if (!prior) fields.append(row.el);
      else if (!keep) prior.el.replaceWith(row.el);
      retained.set(attr.name, row);
    }
    for (const [name, row] of rows) if (!retained.has(name)) row.el.remove();
    rows = retained;
  }
  function refresh() {
    if (!target || frame !== null) return;
    frame = ui._scheduleFrame(() => { frame = null; render(); });
  }
  function selectTool(next) {
    tool = next;
    source = null;
    addNode.setAttribute('aria-pressed', String(tool === 'node'));
    addEdge.setAttribute('aria-pressed', String(tool === 'edge'));
    status.textContent = tool === 'node' ? 'Click the graph to place a node.'
      : tool === 'edge' ? 'Choose the source node, then the target node.'
        : !tool && target ? '' : 'Click a node or edge to inspect it.';
    if (tool) {
      selection?.areaTool('off');
      if (ui.interfaceBehavior?.isFullscreen()) {
        returnToInspector = true;
        ui.interfaceBehavior.closeControlsSurface();
        instruction.textContent = status.textContent;
        prompt.hidden = false;
      }
    } else if (returnToInspector) {
      returnToInspector = false;
      prompt.hidden = true;
      ui.interfaceBehavior.activateControl(panel.id);
    }
    syncPicking();
  }
  function syncEditing() {
    editing.checked = helios.editing();
    tools.hidden = !editable();
    selectTool(null);
    resetRows();
    render();
  }
  function onGraphClick({ detail }) {
    if (!releasePicking) return;
    try {
      if (tool === 'node' && editable()) {
        const rect = helios.layers.canvas.getBoundingClientRect();
        const position = positionOnFocusPlane(helios.renderer.camera, rect, detail.x, detail.y);
        const index = helios.addNode({ position });
        selectTool(null);
        inspectElement('node', index);
        status.textContent = 'Added node ' + index + '.';
      } else if (tool === 'edge' && editable()) {
        if (detail.kind !== 'node') return;
        if (source == null) {
          source = detail.index;
          status.textContent = 'Choose the target for node ' + source + '.';
          instruction.textContent = status.textContent;
          return;
        }
        const index = helios.addEdge(source, detail.index);
        selectTool(null);
        inspectElement('edge', index);
        status.textContent = 'Added edge ' + index + '.';
      } else {
        if (tool === 'inspect') selectTool(null);
        status.textContent = '';
        inspectElement(detail.kind, detail.index);
        if (!target) status.textContent = 'Click a node or edge to inspect it.';
      }
    } catch (error) { status.textContent = error.message; }
  }
  function bindNetwork() {
    networkOff.forEach(off => off());
    const net = helios.network;
    const changed = ({ detail }) => {
      if (target?.scope === detail.scope && !detail.name?.startsWith('_helios') &&
          (detail.index == null || detail.index === target.id)) refresh();
    };
    const removed = () => {
      if (source != null && !net.hasNodeIndex(source)) selectTool(null);
      if (target && !(target.scope === 'node' ? net.hasNodeIndex(target.id) : net.hasEdgeIndex(target.id))) {
        inspectElement(null);
        status.textContent = 'The inspected element was removed.';
      }
    };
    networkOff = [
      ...['attribute:changed', 'attribute:defined', 'attribute:removed', 'category:changed'].map(event => net.on(event, changed)),
      net.on('nodes:removed', removed), net.on('edges:removed', removed),
    ];
    inspectElement(null);
    selectTool(null);
  }
  const escape = event => { if (tool && event.key === 'Escape') selectTool(null); };
  function teardown() {
    intersection.disconnect();
    visibility.disconnect();
    releasePicking?.();
    for (const off of [...subscriptions, ...networkOff]) off();
    subscriptions = [];
    networkOff = [];
    if (frame !== null) ui._cancelScheduledFrame(frame);
    doc.removeEventListener('keydown', escape);
    prompt.remove();
  }
  const panel = ui.createPanel({
    ...options, id: options.id ?? 'helios-ui-inspector', title: options.title ?? 'Inspector',
    dock: options.dock ?? 'right', persistencePath: false, content: root, onDestroy: teardown,
  });
  const intersection = new IntersectionObserver(entries => {
    intersects = entries[entries.length - 1].isIntersecting;
    syncPicking();
  });
  intersection.observe(root);
  const visibility = new MutationObserver(syncPicking);
  visibility.observe(panel.element, { attributes: true, attributeFilter: ['data-collapsed', 'hidden', 'data-interface-visible', 'data-interface-state'] });
  visibility.observe(ui.container, { attributes: true, attributeFilter: ['data-interface-visible'] });
  ui.container.append(prompt);
  pickOnGraph.addEventListener('click', () => selectTool('inspect'));
  cancel.addEventListener('click', () => selectTool(null));
  select.addEventListener('click', () => {
    if (!target || !selection) return;
    if (target.scope === 'node') selection.setNodeSelected(target.id, !selection.state.selectedNodes.has(target.id));
    else selection.setEdgeSelected(target.id, !selection.state.selectedEdges.has(target.id));
  });
  remove.addEventListener('click', () => {
    if (!editable() || remove.disabled) return;
    const nodes = selection.state.selectedNodes.size;
    const edges = selection.state.selectedEdges.size;
    const counts = [countLabel(nodes, 'node'), countLabel(edges, 'edge')].filter(Boolean).join(' and ');
    const incident = nodes ? ' Deleting a node also removes all of its connected edges.' : '';
    if (!doc.defaultView.confirm('Delete the selected ' + counts + '?' + incident)) return;
    try {
      const result = helios.deleteSelection();
      const removed = [countLabel(result.nodes, 'node'), countLabel(result.edges, 'edge')].filter(Boolean);
      status.textContent = removed.length ? 'Deleted ' + removed.join(' and ') + '.' : 'Selection is empty.';
      syncSelection();
    } catch (error) { status.textContent = error.message; }
  });
  editing.addEventListener('change', () => helios.editing(editing.checked));
  addNode.addEventListener('click', () => selectTool(tool === 'node' ? null : 'node'));
  addEdge.addEventListener('click', () => selectTool(tool === 'edge' ? null : 'edge'));
  find.addEventListener('submit', event => {
    event.preventDefault();
    selectTool(null);
    inspectElement(scope.value, id.valueAsNumber);
  });
  doc.addEventListener('keydown', escape);
  subscriptions = [
    helios.on('inspector:pick', onGraphClick), helios.on('network:replaced', bindNetwork),
    helios.on('editing:changed', syncEditing),
    helios.on('selection:area-tool', ({ detail }) => { if (tool && detail.tool !== 'off') selectTool(null); }),
  ];
  if (selection) subscriptions.push(selection.on('change', syncSelection));
  bindNetwork();
  syncEditing();
  return panel;
}
