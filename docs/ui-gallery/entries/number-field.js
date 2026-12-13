import { HeliosNumberField } from '../../../src/ui/index.js';

/** Gallery entry of `HeliosNumberField`. */
export default {
  id: 'number-field',
  title: 'Number field',
  component: HeliosNumberField,
  settings: {
    'demo.exponent': { type: 'number', default: 0.5, ui: { label: 'Semantic zoom exponent', min: 0, max: 4, step: 0.05 } },
  },
  states: {
    default: { title: 'Default', build: ({ el }) => el(HeliosNumberField, { label: 'Semantic zoom exponent', value: 0.5 }) },
    limits: { title: 'With limits', build: ({ el }) => el(HeliosNumberField, { label: 'Opacity', min: 0, max: 1, step: 0.05, value: 0.8 }) },
    unit: { title: 'With a unit', build: ({ el }) => el(HeliosNumberField, { label: 'Width', unit: 'px', value: 12 }) },
    integer: { title: 'Whole numbers', build: ({ el }) => el(HeliosNumberField, { label: 'Iterations', step: 1, min: 0, value: 300 }) },
    long: { title: 'Many digits', build: ({ el }) => el(HeliosNumberField, { label: 'Scale', value: 0.123456789 }) },
    bound: { title: 'Bound to a key', build: ({ el }) => el(HeliosNumberField, { key: 'demo.exponent' }) },
    disabled: { title: 'Disabled', build: ({ el }) => el(HeliosNumberField, { label: 'Width', value: 2, disabled: true }) },
  },
  contract: {
    setting: { type: 'number', default: 1, ui: { label: 'Width', min: 0, max: 10, step: 0.5 } },
    build: ({ el }, props) => el(HeliosNumberField, { label: 'Width', min: 0, max: 10, step: 0.5, value: 1, ...props }),
    role: 'spinbutton',
    name: 'Width',
    keys: ['ArrowUp'],
    other: 4,
  },
};
