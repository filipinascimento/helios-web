import { HeliosColumns, HeliosSetting, HeliosSettingGroup } from '../../../src/ui/index.js';

const number = (label, value = 0.5) => ({ type: 'number', default: value, ui: { label, controller: 'slider', min: 0, max: 2, step: 0.01 } });

const SETTINGS = {
  'demo.nodes.size': number('Size scale', 1),
  'demo.nodes.opacity': number('Opacity', 1),
  'demo.nodes.outline': number('Outline width', 0.2),
  'demo.nodes.color': { type: 'color', default: '#58a6ff', ui: { label: 'Outline colour', controller: 'color' } },
  'demo.edges.width': number('Width scale', 1),
  'demo.edges.opacity': number('Opacity', 0.6),
  'demo.edges.curved': { type: 'boolean', default: false, ui: { label: 'Curved edges', controller: 'toggle' } },
  'demo.labels.size': number('Font size', 1),
  'demo.labels.limit': number('Maximum visible', 1.2),
  'demo.labels.outline': number('Outline width', 0.4),
  'demo.labels.fade': number('Fade distance', 0.8),
  'demo.labels.all': { type: 'boolean', default: false, ui: { label: 'Show all labels', controller: 'toggle' } },
  'demo.labels.color': { type: 'color', default: '#ffffff', ui: { label: 'Colour', controller: 'color' } },
};

const group = (el, heading, prefix) => el(HeliosSettingGroup, { heading },
  Object.keys(SETTINGS).filter((key) => key.startsWith(prefix)).map((key) => el(HeliosSetting, { key })));

const groups = (el) => [group(el, 'Nodes', 'demo.nodes.'), group(el, 'Edges', 'demo.edges.'), group(el, 'Labels', 'demo.labels.')];

/** Gallery entry of `HeliosColumns`. */
export default {
  id: 'columns',
  title: 'Columns',
  component: HeliosColumns,
  width: 920,
  settings: SETTINGS,
  states: {
    three: {
      title: 'Three groups in three columns that scroll separately',
      build: ({ el }) => el(HeliosColumns, { columnMin: '285px', style: { blockSize: '150px' } }, groups(el)),
    },
    two: {
      title: 'Three groups wrap into two columns',
      build: ({ el }) => el(HeliosColumns, { columnMin: '285px', maxColumns: 2, style: { blockSize: '190px' } }, groups(el)),
    },
    stacked: {
      title: 'No column minimum: stacked',
      build: ({ el }) => el(HeliosColumns, { style: { inlineSize: '300px' } }, groups(el)),
    },
    container: {
      title: 'Inside a size container named helios-columns, as in a row dock',
      build: ({ el }) => el('div', { style: { containerType: 'inline-size', containerName: 'helios-columns', display: 'flex', flexDirection: 'column', blockSize: '150px' } },
        el(HeliosColumns, null, groups(el))),
    },
  },
};
