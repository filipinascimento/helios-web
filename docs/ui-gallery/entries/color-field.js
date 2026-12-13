import { HeliosColorField } from '../../../src/ui/index.js';

/** Gallery entry of `HeliosColorField`. */
export default {
  id: 'color-field',
  title: 'Colour field',
  component: HeliosColorField,
  settings: {
    'demo.background': { type: 'vector', default: [0.05, 0.07, 0.09, 1], ui: { label: 'Background', controller: 'color' } },
    'demo.ink': { type: 'color', default: '#a7baff', ui: { label: 'Ink' } },
  },
  states: {
    hex: { title: 'Hexadecimal', build: ({ el }) => el(HeliosColorField, { label: 'Background', value: '#27506a' }) },
    alpha: { title: 'With opacity', build: ({ el }) => el(HeliosColorField, { label: 'Outline', value: '#f5dfb080' }) },
    array: { title: 'Array of numbers', build: ({ el }) => el(HeliosColorField, { label: 'Tint', value: [0.2, 0.6, 0.9] }) },
    swatches: { title: 'With suggestions', build: ({ el }) => el(HeliosColorField, { label: 'Ink', value: '#78b7df', swatches: ['#78b7df', '#eba67d', '#82c7aa', '#b1a0d1'] }) },
    bound: { title: 'Bound to an array key', build: ({ el }) => el(HeliosColorField, { key: 'demo.background' }) },
    disabled: { title: 'Disabled', build: ({ el }) => el(HeliosColorField, { label: 'Background', value: '#27506a', disabled: true }) },
  },
  contract: {
    setting: { type: 'vector', default: [0.2, 0.4, 0.6, 1], ui: { label: 'Background' } },
    build: ({ el }, props) => el(HeliosColorField, { label: 'Background', value: [0.2, 0.4, 0.6, 1], ...props }),
    role: 'button',
    name: /^Background, #/,
    focus: { role: 'spinbutton', name: 'Opacity of Background' },
    keys: ['ArrowDown'],
    other: [0.9, 0.1, 0.1, 0.5],
  },
};
