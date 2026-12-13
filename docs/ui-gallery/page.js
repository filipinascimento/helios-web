import { entries, mountState } from './gallery.js';

const params = new URLSearchParams(location.search);
const root = document.getElementById('gallery');
const controls = {
  theme: document.getElementById('theme'),
  size: document.getElementById('size'),
  dir: document.getElementById('dir'),
};
for (const [name, select] of Object.entries(controls)) {
  if (params.has(name)) select.value = params.get(name);
  select.addEventListener('change', () => {
    params.set(name, select.value);
    history.replaceState(null, '', `?${params}`);
    draw();
  });
}

function draw() {
  const options = { theme: controls.theme.value, size: controls.size.value, dir: controls.dir.value };
  document.body.dataset.pageTheme = options.theme === 'light' ? 'light' : 'dark';
  root.replaceChildren();
  // ?only=switch,setting-row shows those entries alone.
  const only = params.get('only')?.split(',').filter(Boolean) ?? null;
  for (const entry of entries) {
    if (only && !only.includes(entry.id)) continue;
    const section = document.createElement('section');
    section.className = 'gallery-entry';
    section.id = entry.id;
    const heading = document.createElement('h2');
    heading.textContent = entry.title;
    const states = document.createElement('div');
    states.className = 'gallery-states';
    for (const [stateId, state] of Object.entries(entry.states)) {
      const cell = document.createElement('div');
      cell.className = 'gallery-state';
      const title = document.createElement('h3');
      title.textContent = state.title ?? stateId;
      cell.append(title);
      mountState(cell, entry.id, stateId, options);
      states.append(cell);
    }
    section.append(heading, states);
    root.append(section);
  }
}

draw();
