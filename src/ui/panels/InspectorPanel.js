import { inspectSelectedNodes, writeSelectedNodeAttribute } from '../../editing/networkElements.js';
import { createToggleControl } from '../controls/createToggleControl.js';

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
  const touched = new Set();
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
    if (attribute.mixed?.[i]) {
      if (attribute.dimension > 1) inputs.classList.add('helios-ui-inspector__values--mixed');
      if (choice) {
        const placeholder = new Option('Multiple values', '');
        placeholder.disabled = true;
        el.add(placeholder, 0);
      } else {
        el.placeholder = 'Multiple values';
        el.required = false;
      }
      el.value = '';
    } else {
      el.value = printable(v);
    }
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
    const markDirty = event => {
      const index = components.indexOf(event.target);
      if (index < 0) return;
      touched.add(index);
      if (event.target.type === 'number') event.target.required = true;
      save.hidden = false;
      form.dataset.dirty = 'true';
    };
    form.addEventListener('input', markDirty);
    form.addEventListener('change', markDirty);
    form.addEventListener('submit', event => {
      event.preventDefault();
      const values = components.map(el => {
        if (attribute.type === 'boolean') return el.value === 'true';
        if (el.type === 'number' || attribute.type === 'category') return Number(el.value);
        return el.value;
      });
      if (touched.size && write(attribute, values, touched)) {
        touched.clear();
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
    if (attribute.mixed?.some(Boolean)) value.textContent = 'Multiple values';
    form.append(value);
  }
  return form;
}

export function createInspectorPanel(ui, options) {
  const helios = ui.helios;
  const doc = ui.container.ownerDocument;
  const root = doc.createElement('div');
  root.className = 'helios-ui-inspector';
  const switchLabel = doc.createElement('label');
  const editing = createToggleControl({ checked: helios.editing(), ariaLabel: 'Edit network' });
  switchLabel.append('Edit network', editing);
  switchLabel.hidden = options.editable !== true;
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
  const cancel = makeButton(doc, 'Cancel');
  cancel.classList.add('helios-ui-inspector-prompt');
  cancel.hidden = true;
  const heading = doc.createElement('strong');
  const summary = doc.createElement('div');
  summary.className = 'helios-ui-inspector__summary';
  const select = makeButton(doc, 'Select');
  summary.append(heading, select);
  const fields = doc.createElement('div');
  root.append(switchLabel, find, pickOnGraph, status, summary, fields);

  let target = null;
  let group = false;
  let groupIds = null;
  let frame = null;
  let pickingOnGraph = false;
  let networkOff = [];
  let subscriptions = [];
  let rows = new Map();
  let intersects = false;
  let releasePicking = null;
  function syncPicking() {
    const active = ui.container.dataset.interfaceVisible !== 'false' &&
      (pickingOnGraph || (intersects && !panel.collapsed() && !panel.element.hidden &&
        panel.element.dataset.interfaceState !== 'background' && panel.element.dataset.interfaceVisible !== 'false'));
    if (active && !releasePicking) {
      releasePicking = helios._retainInspectorPicking();
      if (group) refresh();
    }
    if (!active && releasePicking) {
      releasePicking();
      releasePicking = null;
    }
  }

  const editable = () => options.editable === true && helios.editing();
  const selection = options.editable === true ? helios.getBehavior('selection') : null;
  function syncSelection() {
    const state = selection?.state;
    select.hidden = group || !target || !selection || !editable();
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
    const selected = helios.behaviors?.get('selection')?.state.selectedNodes;
    if (kind === 'node' && selected?.size > 1 && selected.has(index)) {
      showSelectedNodes();
      return;
    }
    if (group || target?.scope !== kind || target?.id !== index) resetRows();
    group = false;
    groupIds = null;
    target = kind ? { scope: kind, id: index } : null;
    scope.value = kind ?? 'node';
    id.value = kind ? String(index) : '';
    render();
  }
  function showSelectedNodes() {
    resetRows();
    group = true;
    groupIds = null;
    target = null;
    scope.value = 'node';
    id.value = '';
    status.textContent = '';
    refresh();
  }
  function selectionChanged({ detail }) {
    const selected = detail.state.selectedNodes;
    if (detail.storageKeys?.includes('selection.selectedNodes') ||
        ['restore', 'restore-attribute', 'detach', 'network-replaced'].includes(detail.reason)) {
      if (selected.size > 1) showSelectedNodes();
      else if (group) inspectElement(selected.size ? 'node' : null, selected.values().next().value);
    }
    syncSelection();
  }
  function render() {
    if (group && !releasePicking) return;
    if (group && !groupIds) {
      const selected = helios.behaviors?.get('selection')?.state.selectedNodes ?? [];
      groupIds = [];
      for (const index of selected) {
        if (helios.network.hasNodeIndex(index)) groupIds.push(index);
      }
    }
    const item = group ? inspectSelectedNodes(helios.network, groupIds)
      : target && helios.inspectElement(target.scope, target.id);
    summary.hidden = !item;
    if (!item) {
      if (target) status.textContent = 'This ' + target.scope + ' no longer exists.';
      target = null;
      heading.textContent = '';
      syncSelection();
      resetRows();
      return;
    }
    heading.textContent = group ? groupIds.length + ' selected nodes' : item.scope === 'node' ? 'Node ' + item.id : 'Edge ' + item.id +
      ' (' + item.source + (helios.network.directed ? ' → ' : ' — ') + item.target + ')';
    syncSelection();
    const retained = new Map();
    const ids = groupIds;
    const write = editable() ? (field, values, touched) => {
      try {
        if (!editable() || (ids && ids !== groupIds)) return false;
        if (ids) writeSelectedNodeAttribute(helios.network, ids, field.name, values, touched);
        else helios.setElementAttribute(item.scope, item.id, field.name, field.dimension > 1 ? values : values[0]);
        refresh();
        status.textContent = '';
        return true;
      } catch (error) {
        status.textContent = error.message;
        return false;
      }
    } : null;
    for (const attr of item.attributes) {
      const prior = rows.get(attr.name);
      const signature = [attr.type, attr.dimension, Boolean(write && attr.editable), attr.mixed, printable(attr.value),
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
    if ((!group && !target) || (group && !releasePicking) || frame !== null) return;
    frame = ui._scheduleFrame(() => { frame = null; render(); });
  }
  function pickOnGraphMode(active) {
    if (pickingOnGraph === active) return;
    pickingOnGraph = active;
    cancel.hidden = !active;
    if (active) {
      helios._toolbarEditor?.setTool('pointer');
      helios.behaviors?.get('selection')?.areaTool('off');
      ui.interfaceBehavior.closeControlsSurface();
    } else {
      ui.interfaceBehavior.activateControl(panel.id);
    }
    syncPicking();
  }
  function syncEditing() {
    editing.checked = helios.editing();
    resetRows();
    render();
  }
  function onGraphClick({ detail }) {
    if (!releasePicking) return;
    pickOnGraphMode(false);
    status.textContent = '';
    const selected = helios.behaviors?.get('selection')?.state.selectedNodes;
    if (detail.kind !== 'edge' && selected?.size > 1) showSelectedNodes();
    else inspectElement(detail.kind, detail.index);
  }
  function bindNetwork() {
    networkOff.forEach(off => off());
    const net = helios.network;
    const changed = ({ detail }) => {
      if (group && detail.scope === 'node' && !detail.name?.startsWith('_helios') &&
          (detail.index == null || helios.behaviors.get('selection')?.state.selectedNodes.has(detail.index))) refresh();
      if (target?.scope === detail.scope && !detail.name?.startsWith('_helios') &&
          (detail.index == null || detail.index === target.id)) refresh();
    };
    const removed = () => {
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
    const selected = helios.behaviors?.get('selection')?.state.selectedNodes;
    if (selected?.size > 1) showSelectedNodes();
    status.textContent = '';
  }
  const escape = event => { if (pickingOnGraph && event.key === 'Escape') pickOnGraphMode(false); };
  function teardown() {
    intersection.disconnect();
    visibility.disconnect();
    releasePicking?.();
    for (const off of [...subscriptions, ...networkOff]) off();
    subscriptions = [];
    networkOff = [];
    if (frame !== null) ui._cancelScheduledFrame(frame);
    doc.removeEventListener('keydown', escape);
    cancel.remove();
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
  ui.container.append(cancel);
  pickOnGraph.addEventListener('click', () => pickOnGraphMode(true));
  cancel.addEventListener('click', () => pickOnGraphMode(false));
  select.addEventListener('click', () => {
    if (!target || !selection) return;
    if (target.scope === 'node') selection.setNodeSelected(target.id, !selection.state.selectedNodes.has(target.id));
    else selection.setEdgeSelected(target.id, !selection.state.selectedEdges.has(target.id));
  });
  editing.addEventListener('change', () => helios.editing(editing.checked));
  find.addEventListener('submit', event => {
    event.preventDefault();
    status.textContent = '';
    inspectElement(scope.value, id.valueAsNumber);
  });
  doc.addEventListener('keydown', escape);
  subscriptions = [
    helios.on('inspector:pick', onGraphClick), helios.on('network:replaced', bindNetwork),
    helios.on('editing:changed', syncEditing), helios.on('selection:changed', selectionChanged),
  ];
  bindNetwork();
  syncEditing();
  return panel;
}
