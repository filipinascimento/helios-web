import { validThresholdRanges } from '../../pipeline/Mapper.js';

function createTable(headers, label, columns) {
  const viewport = document.createElement('div');
  viewport.className = 'helios-ui-assignments';
  viewport.tabIndex = 0;
  viewport.setAttribute('role', 'region');
  viewport.setAttribute('aria-label', label);
  const table = document.createElement('table');
  table.setAttribute('aria-label', label);
  const sizes = document.createElement('colgroup');
  for (const width of columns) {
    const col = document.createElement('col');
    col.style.width = width;
    sizes.appendChild(col);
  }
  table.appendChild(sizes);
  const head = table.createTHead().insertRow();
  for (const title of headers) {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = title;
    head.appendChild(cell);
  }
  const body = table.createTBody();
  viewport.appendChild(table);
  return { viewport, body };
}

// Keep the number of native selects bounded even for large dictionaries.
// Spacer rows preserve the scrollbar and unchanged rows retain their focus.
export function createCategoryAssignments({ entries, range, title, createSelect, onChange }) {
  const root = document.createElement('div');
  const { viewport, body } = createTable(['Category', title], 'Category assignments', ['50%', '50%']);
  const height = 32;
  viewport.style.setProperty('--assignment-row-size', height + 'px');
  let indices = entries.map((_, i) => i);
  const mounted = new Map();
  function spacer() {
    const cell = body.insertRow().insertCell();
    cell.colSpan = 2;
    cell.parentElement.className = 'helios-ui-assignments-spacer';
    cell.parentElement.setAttribute('aria-hidden', 'true');
    return cell;
  }
  const above = spacer();
  const below = spacer();
  function render() {
    const first = Math.min(Math.max(0, Math.floor(viewport.scrollTop / height) - 4), Math.max(0, indices.length - 1));
    const last = Math.min(indices.length, first + Math.ceil((viewport.clientHeight || 224) / height) + 10);
    for (const [i, row] of mounted) {
      if (i < first || i >= last) {
        row.remove();
        mounted.delete(i);
      }
    }
    above.style.height = first * height + 'px';
    below.style.height = (indices.length - last) * height + 'px';
    let next = below.parentElement;
    for (let i = last - 1; i >= first; i--) {
      let row = mounted.get(i);
      if (!row) {
        const index = indices[i];
        const { label } = entries[index];
        row = document.createElement('tr');
        const name = row.insertCell();
        name.textContent = label;
        name.title = label;
        row.insertCell().appendChild(createSelect(label, range[index], value => {
          range[index] = value;
          onChange();
        }));
        body.insertBefore(row, next);
        mounted.set(i, row);
      }
      next = row;
    }
  }
  if (entries.length > 20) {
    const search = document.createElement('input');
    search.type = 'search';
    search.className = 'helios-ui-assignment-search';
    search.placeholder = 'Find a category';
    search.setAttribute('aria-label', 'Find a category');
    const empty = document.createElement('div');
    empty.textContent = 'No matching categories';
    empty.hidden = true;
    search.addEventListener('input', () => {
      const query = search.value.trim().toLowerCase();
      indices = [];
      entries.forEach(({ label }, i) => { if (label.toLowerCase().includes(query)) indices.push(i); });
      for (const row of mounted.values()) row.remove();
      mounted.clear();
      viewport.scrollTop = 0;
      empty.hidden = indices.length > 0;
      render();
    });
    root.append(search, viewport, empty);
  } else {
    root.appendChild(viewport);
  }
  viewport.addEventListener('scroll', render, { passive: true });
  render();
  return root;
}

// Round suggested cuts for display without rounding a manually entered boundary.
export function suggestRangeBoundary(low, high) {
  const midpoint = low / 2 + high / 2;
  const rounded = Number(midpoint.toPrecision(7));
  return rounded > low && rounded < high ? rounded : midpoint;
}

export function createRangeAssignments({ bounds, range, title, createSelect, onChange, getExtent }) {
  const root = document.createElement('div');
  const { viewport, body } = createTable(['From', 'Below', title, ''], 'Range assignments', ['23%', '26%', '41%', '10%']);
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'helios-ui-button helios-ui-button--compact';
  add.textContent = 'Add range';
  const message = document.createElement('small');
  message.setAttribute('role', 'status');
  const footer = document.createElement('div');
  footer.className = 'helios-ui-assignment-footer';
  footer.append(add, message);
  root.append(viewport, footer);

  function validate() {
    const valid = validThresholdRanges(bounds, range);
    add.disabled = !valid;
    message.textContent = valid ? '' : 'Enter finite boundaries in increasing order.';
  }

  function render() {
    body.replaceChildren();
    range.forEach((value, i) => {
      const row = body.insertRow();
      const from = row.insertCell();
      from.textContent = i === 0 ? '−∞' : String(bounds[i - 1]);
      from.title = from.textContent;
      const upper = row.insertCell();
      if (i === bounds.length) upper.textContent = '+∞';
      else {
        const input = document.createElement('input');
        input.type = 'number';
        input.step = 'any';
        input.value = String(bounds[i]);
        input.setAttribute('aria-label', 'Upper bound for range ' + (i + 1));
        input.addEventListener('input', () => {
          bounds[i] = input.valueAsNumber;
          const lower = body.rows[i + 1].cells[0];
          lower.title = lower.textContent = input.value || '…';
          validate();
          onChange();
        });
        upper.appendChild(input);
      }
      row.insertCell().appendChild(createSelect(title + ' for range ' + (i + 1), value, next => {
        range[i] = next;
        onChange();
      }));
      const actions = row.insertCell();
      if (i < bounds.length) {
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'helios-ui-assignment-remove';
        remove.textContent = '×';
        remove.setAttribute('aria-label', 'Remove range ' + (i + 1));
        remove.addEventListener('click', () => {
          bounds.splice(i, 1);
          range.splice(i, 1);
          render();
          onChange();
          add.focus();
        });
        actions.appendChild(remove);
      }
    });
    validate();
  }
  add.addEventListener('click', () => {
    const extent = getExtent();
    const last = bounds.at(-1) ?? extent[0];
    const midpoint = suggestRangeBoundary(last, extent[1]);
    const next = midpoint > last ? midpoint : last + Math.max(1, Math.abs(last) * 0.1);
    if (!Number.isFinite(next)) {
      message.textContent = 'Lower the last boundary before adding a range.';
      return;
    }
    bounds.push(next);
    range.push(range.at(-1));
    render();
    body.rows[bounds.length - 1].querySelector('input').focus();
    onChange();
  });
  render();
  return root;
}
