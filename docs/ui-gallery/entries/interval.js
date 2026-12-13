import { HeliosInterval } from '../../../src/ui/index.js';

/** Gallery entry of `HeliosInterval`. */
export default {
  id: 'interval',
  title: 'Interval',
  component: HeliosInterval,
  width: 280,
  settings: {
    'demo.degree': { type: 'vector', default: [5, 40], ui: { label: 'Degree', min: 0, max: 120, step: 1 } },
    'demo.sizeMin': { type: 'number', default: 2, ui: { label: 'Smallest size', min: 0, max: 50, step: 0.5 } },
    'demo.sizeMax': { type: 'number', default: 12, ui: { label: 'Largest size', min: 0, max: 50, step: 0.5 } },
  },
  states: {
    default: { title: 'Default', build: ({ el }) => el(HeliosInterval, { label: 'Degree', min: 0, max: 100, step: 1, value: [30, 70] }) },
    same: { title: 'Both ends together', build: ({ el }) => el(HeliosInterval, { label: 'Degree', min: 0, max: 100, step: 1, value: [50, 50] }) },
    reverse: { title: 'May be reversed', build: ({ el }) => el(HeliosInterval, { label: 'Size range', min: 0, max: 50, allowReverse: true, value: [12, 2] }) },
    bound: { title: 'Bound to one key', build: ({ el }) => el(HeliosInterval, { key: 'demo.degree' }) },
    keys: { title: 'Bound to two keys', build: ({ el }) => el(HeliosInterval, { label: 'Size range', minKey: 'demo.sizeMin', maxKey: 'demo.sizeMax' }) },
    disabled: { title: 'Disabled', build: ({ el }) => el(HeliosInterval, { label: 'Degree', min: 0, max: 100, value: [20, 60], disabled: true }) },
  },
  contract: {
    setting: { type: 'vector', default: [30, 70], ui: { label: 'Degree', min: 0, max: 100, step: 1 } },
    build: ({ el }, props) => el(HeliosInterval, { label: 'Degree', min: 0, max: 100, step: 1, value: [30, 70], ...props }),
    role: 'group',
    name: 'Degree',
    focus: { role: 'slider', name: 'Minimum slider' },
    keys: ['ArrowRight'],
    other: [10, 20],
  },
};
