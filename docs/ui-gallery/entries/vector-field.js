import { HeliosVectorField } from '../../../src/ui/index.js';

/** Gallery entry of `HeliosVectorField`. */
export default {
  id: 'vector-field',
  title: 'Vector field',
  component: HeliosVectorField,
  width: 240,
  settings: {
    'demo.light': { type: 'vector', default: [0.3, 0.65, -0.7], ui: { label: 'Light', min: -1, max: 1, step: 0.05 } },
  },
  states: {
    default: { title: 'Three components', build: ({ el }) => el(HeliosVectorField, { label: 'Light', value: [0.3, 0.65, -0.7] }) },
    two: { title: 'Two components', build: ({ el }) => el(HeliosVectorField, { label: 'Offset', value: [4, -2], labels: ['dx', 'dy'] }) },
    normalized: { title: 'Unit length', build: ({ el }) => el(HeliosVectorField, { label: 'Direction', value: [0.6, 0, 0.8], normalized: true }) },
    bound: { title: 'Bound to a key', build: ({ el }) => el(HeliosVectorField, { key: 'demo.light' }) },
    disabled: { title: 'Disabled', build: ({ el }) => el(HeliosVectorField, { label: 'Light', value: [0, 1, 0], disabled: true }) },
  },
  contract: {
    setting: { type: 'vector', default: [1, 2, 3], ui: { label: 'Light', step: 0.5 } },
    build: ({ el }, props) => el(HeliosVectorField, { label: 'Light', step: 0.5, value: [1, 2, 3], ...props }),
    role: 'group',
    name: 'Light',
    focus: { role: 'spinbutton', name: 'Light y' },
    keys: ['ArrowUp'],
    other: [4, 5, 6],
  },
};
