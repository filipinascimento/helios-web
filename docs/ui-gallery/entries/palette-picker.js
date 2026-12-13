import { HeliosPalettePicker, HeliosSettingGroup, HeliosSettingRow } from '../../../src/ui/index.js';

const WORKSPACE = ['#ef8fa7', '#ffaf64', '#bb9af7', '#69cdb6', '#78afff'];

const SETTINGS = {
  'demo.palette': { type: 'string', default: 'interpolateViridis', ui: { label: 'Palette', controller: 'palette' } },
};

// A picker in a row, with a row after it: the open list pushes that row down.
const inRows = (el, props) => el(HeliosSettingGroup, { heading: 'Color mapping' },
  el(HeliosSettingRow, { label: 'Palette' }, el(HeliosPalettePicker, props)),
  el(HeliosSettingRow, { label: 'After' }, el('span', { text: 'The next row' })));

/** Gallery entry of `HeliosPalettePicker`. */
export default {
  id: 'palette-picker',
  title: 'Palette picker',
  component: HeliosPalettePicker,
  width: 295,
  settings: SETTINGS,
  contract: {
    setting: { type: 'string', default: 'interpolateViridis', ui: { label: 'Palette', controller: 'palette' } },
    build: ({ el }, props) => el(HeliosPalettePicker, { label: 'Palette', kind: 'sequential', value: 'interpolateViridis', ...props }),
    role: 'button',
    name: 'Choose palette',
    // Opens the list, moves to the second row and chooses it.
    keys: ['ArrowDown', 'ArrowDown', 'Enter'],
    commits: 1,
    other: 'interpolateMagma',
  },
  states: {
    default: { title: 'Sequential', build: ({ el }) => el(HeliosPalettePicker, { kind: 'sequential', value: 'interpolateViridis' }) },
    row: { title: 'In a settings row', build: ({ el }) => inRows(el, { kind: 'sequential', value: 'interpolateMagma' }) },
    open: { title: 'Open, in a row', build: ({ el }) => inRows(el, { kind: 'sequential', value: 'interpolateViridis', open: true }) },
    categorical: { title: 'Categorical', build: ({ el }) => el(HeliosPalettePicker, { kind: 'categorical' }) },
    diverging: { title: 'Diverging', build: ({ el }) => el(HeliosPalettePicker, { kind: 'diverging' }) },
    current: { title: 'With the workspace colours', build: ({ el }) => inRows(el, { kind: 'categorical', current: WORKSPACE }) },
    bound: { title: 'Bound to a key', build: ({ el }) => inRows(el, { key: 'demo.palette' }) },
    disabled: { title: 'Disabled', build: ({ el }) => el(HeliosPalettePicker, { value: 'interpolateViridis', disabled: true }) },
  },
};
