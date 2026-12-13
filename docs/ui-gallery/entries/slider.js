import { HeliosSlider } from '../../../src/ui/index.js';

/** Gallery entry of `HeliosSlider`. */
export default {
  id: 'slider',
  title: 'Slider',
  component: HeliosSlider,
  width: 220,
  settings: {
    'demo.opacity': { type: 'number', default: 0.8, ui: { label: 'Opacity', min: 0, max: 1, step: 0.01 } },
  },
  states: {
    default: { title: 'Default', build: ({ el }) => el(HeliosSlider, { label: 'Opacity', min: 0, max: 1, value: 0.5 }) },
    start: { title: 'At the start', build: ({ el }) => el(HeliosSlider, { label: 'Opacity', min: 0, max: 1, value: 0 }) },
    end: { title: 'At the end', build: ({ el }) => el(HeliosSlider, { label: 'Opacity', min: 0, max: 1, value: 1 }) },
    log: { title: 'Logarithmic', build: ({ el }) => el(HeliosSlider, { label: 'Repulsion', scale: 'log', min: 0.01, max: 100, value: 1 }) },
    integer: { title: 'Whole numbers', build: ({ el }) => el(HeliosSlider, { label: 'Iterations', min: 0, max: 20, step: 1, value: 5 }) },
    vertical: { title: 'Vertical', build: ({ el }) => el(HeliosSlider, { label: 'Zoom', orientation: 'vertical', min: 0, max: 10, value: 3 }) },
    bound: { title: 'Bound to a key', build: ({ el }) => el(HeliosSlider, { key: 'demo.opacity' }) },
    disabled: { title: 'Disabled', build: ({ el }) => el(HeliosSlider, { label: 'Opacity', value: 0.3, disabled: true }) },
  },
  contract: {
    setting: { type: 'number', default: 0.5, ui: { label: 'Opacity', min: 0, max: 1, step: 0.01 } },
    build: ({ el }, props) => el(HeliosSlider, { label: 'Opacity', min: 0, max: 1, step: 0.01, value: 0.5, ...props }),
    role: 'slider',
    name: 'Opacity',
    keys: ['ArrowRight'],
    other: 0.25,
  },
};
