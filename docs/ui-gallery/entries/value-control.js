import { HeliosValueControl } from '../../../src/ui/index.js';

/** Gallery entry of `HeliosValueControl`. */
export default {
  id: 'value-control',
  title: 'Value control',
  component: HeliosValueControl,
  width: 220,
  settings: {
    'demo.nodeSize': { type: 'number', default: 1, ui: { label: 'Node size', min: 0, max: 100, sliderMin: 0.25, sliderMax: 3, step: 0.01 } },
  },
  states: {
    default: { title: 'Two ranges', build: ({ el }) => el(HeliosValueControl, { label: 'Node size', min: 0, max: 100, softMin: 0.25, softMax: 3, step: 0.01, value: 1 }) },
    narrow: { title: 'In a 170 pixel column', width: 170, build: ({ el }) => el(HeliosValueControl, { label: 'Node size', min: 0, max: 100, softMin: 0.25, softMax: 3, step: 0.01, value: 1 }) },
    log: { title: 'Logarithmic', build: ({ el }) => el(HeliosValueControl, { label: 'Repulsion', scale: 'log', min: 0.001, max: 1000, value: 1 }) },
    integer: { title: 'Whole numbers', build: ({ el }) => el(HeliosValueControl, { label: 'Iterations', min: 0, max: 50, step: 1, value: 10 }) },
    field: { title: 'No soft range', build: ({ el }) => el(HeliosValueControl, { label: 'Seed', min: 0, value: 42 }) },
    unit: { title: 'With a unit', build: ({ el }) => el(HeliosValueControl, { label: 'Tilt', min: -90, max: 90, unit: '°', value: 15 }) },
    bound: { title: 'Bound to a key', build: ({ el }) => el(HeliosValueControl, { key: 'demo.nodeSize' }) },
    disabled: { title: 'Disabled', build: ({ el }) => el(HeliosValueControl, { label: 'Node size', min: 0, max: 3, value: 1, disabled: true }) },
  },
  contract: {
    setting: { type: 'number', default: 1, ui: { label: 'Node size', min: 0, max: 100, sliderMin: 0, sliderMax: 4, step: 0.5 } },
    build: ({ el }, props) => el(HeliosValueControl, { label: 'Node size', min: 0, max: 100, softMin: 0, softMax: 4, step: 0.5, value: 1, ...props }),
    role: 'spinbutton',
    name: 'Node size',
    keys: ['ArrowUp'],
    other: 3,
  },
};
