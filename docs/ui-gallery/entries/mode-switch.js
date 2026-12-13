import { HeliosModeSwitch } from '../../../src/ui/index.js';

const DIMENSIONS = [['2d', '2D'], ['3d', '3D']];

/** Gallery entry of `HeliosModeSwitch`. */
export default {
  id: 'mode-switch',
  title: 'Mode switch',
  component: HeliosModeSwitch,
  settings: {
    'demo.dimension': { type: 'enum', default: '2d', ui: { label: 'Dimension', options: DIMENSIONS } },
  },
  states: {
    off: { title: 'First option', build: ({ el }) => el(HeliosModeSwitch, { label: 'Dimension', options: DIMENSIONS }) },
    on: { title: 'Second option', build: ({ el }) => el(HeliosModeSwitch, { label: 'Dimension', options: DIMENSIONS, value: '3d' }) },
    bound: { title: 'Bound to a key', build: ({ el }) => el(HeliosModeSwitch, { key: 'demo.dimension' }) },
    disabled: { title: 'Disabled', build: ({ el }) => el(HeliosModeSwitch, { label: 'Drag', options: [['orbit', 'Orbit'], ['pan', 'Pan']], disabled: true }) },
  },
  contract: {
    setting: { type: 'enum', default: '2d', ui: { label: 'Dimension', options: DIMENSIONS } },
    build: ({ el }, props) => el(HeliosModeSwitch, { label: 'Dimension', options: DIMENSIONS, ...props }),
    role: 'switch',
    name: /^Dimension, /,
    keys: ['ArrowRight'],
    other: '3d',
  },
};
