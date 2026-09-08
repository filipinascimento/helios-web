import HeliosNetwork from 'helios-network';
import { Helios } from '../../../src/index.js';

const groups = [
  'Engineering',
  'Humanities',
  'Life Sciences',
  'Other',
  'Life Sciences',
  'Engineering',
  'Humanities',
  'Engineering',
  'Other',
  'Life Sciences',
  'Humanities',
  'Other',
];

const colorsByLabel = new Map([
  ['Engineering', '#ff6b6bff'],
  ['Humanities', '#ffd43bff'],
  ['Life Sciences', '#51cf66ff'],
  ['Other', '#adb5bdff'],
]);

const network = await HeliosNetwork.create({
  directed: false,
  initialNodes: groups.length,
  initialEdges: 16,
});

network.addEdges(new Uint32Array([
  0, 1,
  1, 2,
  2, 3,
  3, 4,
  4, 5,
  5, 6,
  6, 7,
  7, 8,
  8, 9,
  9, 10,
  10, 11,
  11, 0,
  0, 6,
  2, 8,
  4, 10,
  1, 7,
]));

// High-level attribute writes infer strings, but the GPU mapper consumes
// numeric buffers. Categorization creates those codes and keeps their labels
// in a dictionary for legends and other UI-free application code.
network.nodeAttribute('group', groups, { type: 'string' });
network.categorizeNodeAttribute('group', { sortOrder: 'alphabetical' });
network.nodeAttribute(
  '_helios_visuals_position',
  groups.map((_, index) => [
    ((index % 4) - 1.5) * 110,
    (1 - Math.floor(index / 4)) * 110,
    0,
  ]),
  { type: 'float', dimension: 3 },
);

const categoryEntries = network
  .getNodeAttributeCategoryDictionary('group')
  .entries;
const domain = categoryEntries.map(({ id }) => id);
const range = categoryEntries.map(
  ({ label }) => colorsByLabel.get(label) ?? '#888888ff',
);

const helios = new Helios(network, {
  container: document.querySelector('#app'),
  renderer: new URLSearchParams(window.location.search).get('renderer') || undefined,
  mode: '2d',
  layout: {
    type: 'static',
    options: { bounds: [-220, -165, 220, 165] },
  },
  quickControls: false,
  ui: false,
});

await helios.ready;

const colorApplied = helios.behavior.mappers.setChannelConfig('node', 'color', {
  type: 'categorical',
  attributes: 'group',
  domain,
  range,
  defaultValue: '#888888ff',
  meta: {
    categorical: {
      sortOrder: 'alphabetical',
      preferScheme: false,
    },
  },
});

helios.behavior.mappers.setChannelConfig('node', 'size', {
  type: 'constant',
  value: 12,
});
helios.behavior.labels.mode('off');
helios.frameNetwork({ animate: false });

const legend = document.querySelector('#legend-items');
for (const { label } of categoryEntries) {
  const item = document.createElement('div');
  item.className = 'example-legend__item';

  const swatch = document.createElement('span');
  swatch.className = 'example-legend__swatch';
  swatch.style.backgroundColor = colorsByLabel.get(label) ?? '#888888ff';

  const text = document.createElement('span');
  text.textContent = label;

  item.append(swatch, text);
  legend.appendChild(item);
}

window.__helios = helios;
window.__categoricalColorExample = {
  categoryEntries,
  colorApplied,
  colorsByLabel: Object.fromEntries(colorsByLabel),
  groups,
};
