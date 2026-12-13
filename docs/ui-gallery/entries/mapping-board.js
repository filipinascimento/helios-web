import { HeliosMappingBoard } from '../../../src/ui/index.js';

// A host's lists, with no Helios instance: the board is a general patch board.
const ATTRIBUTES = Object.freeze([
  { name: 'Field', kind: 'category' },
  { name: 'Topic', kind: 'text' },
  { name: 'Degree', kind: 'number' },
  { name: 'Score', kind: 'number' },
  { name: 'Embedding', kind: 'vector' },
]);

const channels = () => [
  { id: 'color', label: 'Color', colorToken: '--helios-ui-channel-color' },
  { id: 'size', label: 'Size', colorToken: '--helios-ui-channel-size' },
  { id: 'shape', label: 'Shape', colorToken: '--helios-ui-channel-shape' },
  { id: 'outline', label: 'Outline width', colorToken: '--helios-ui-channel-outline' },
  { id: 'outlineColor', label: 'Outline color', colorToken: '--helios-ui-channel-outline-color' },
  { id: 'position', label: 'Position', colorToken: '--helios-ui-channel-position' },
];

// Numbers drive sizes and widths; categories and text drive colours and shapes; a vector drives the position.
const canConnect = (channel, attribute) => {
  const kind = ATTRIBUTES.find((entry) => entry.name === attribute)?.kind;
  if (channel === 'position') return kind === 'vector';
  if (kind === 'vector') return false;
  if (channel === 'size' || channel === 'outline') return kind === 'number';
  return true;
};

const board = (el, props = {}) => el(HeliosMappingBoard, {
  scope: '',
  sources: ATTRIBUTES,
  channels: channels(),
  canConnect,
  ...props,
});

/** Gallery entry of `HeliosMappingBoard`. */
export default {
  id: 'mapping-board',
  title: 'Mapping board',
  component: HeliosMappingBoard,
  width: 360,
  // Stand-ins for the mapper keys a board marks (`mappers.node` in the Mapping view).
  settings: {
    'demo.mappers.color': { type: 'string', default: '', ui: { label: 'Color' } },
    'demo.mappers.size': { type: 'string', default: '', ui: { label: 'Size' } },
  },
  states: {
    default: { title: 'Two cables', build: ({ el }) => board(el, { connections: { color: 'Field', size: 'Degree' } }) },
    shared: {
      title: 'An attribute that feeds two visuals',
      build: ({ el }) => board(el, { connections: { color: 'Field', shape: 'Field', size: 'Score' } }),
    },
    empty: { title: 'Nothing connected', build: ({ el }) => board(el, { connections: {} }) },
    search: { title: 'A search with no match', build: ({ el }) => board(el, { connections: { color: 'Field' }, query: 'zzz' }) },
    short: { title: 'A chosen height of 72 pixels', build: ({ el }) => board(el, { connections: { color: 'Field', size: 'Score' }, listHeight: 72 }) },
    marked: {
      title: 'A mark after the heading of the visuals',
      build: ({ el, settings }) => {
        settings.set('demo.mappers.size', 'Degree');
        return board(el, { connections: { color: 'Field', size: 'Degree' }, markKeys: ['demo.mappers'] });
      },
    },
  },
};
