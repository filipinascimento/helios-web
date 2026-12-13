import { HeliosSegmented } from '../../../src/ui/index.js';

const VISIBILITY = ['Auto labels', 'All labels', 'Hidden'];

/** Gallery entry of `HeliosSegmented`. */
export default {
  id: 'segmented',
  title: 'Segmented',
  component: HeliosSegmented,
  settings: {
    'demo.theme': { type: 'enum', default: 'auto', ui: { label: 'Interface theme', options: [['auto', 'Auto'], ['dark', 'Dark'], ['light', 'Light']] } },
  },
  states: {
    default: { title: 'Three options', build: ({ el }) => el(HeliosSegmented, { label: 'Visibility', options: VISIBILITY, value: 'Auto labels' }) },
    narrow: {
      title: 'Long options in 120 pixels',
      width: 120,
      build: ({ el }) => el(HeliosSegmented, { label: 'Detail', options: ['Automatic detail', 'Everything shown', 'Nothing shown'] }),
    },
    icons: { title: 'With icons', build: ({ el }) => el(HeliosSegmented, { label: 'File type', options: [{ value: 'png', label: 'PNG', icon: 'export' }, { value: 'svg', label: 'SVG' }, { value: 'pdf', label: 'PDF', disabled: true }] }) },
    unnamed: { title: 'No label', build: ({ el }) => el(HeliosSegmented, { options: ['World', 'Camera'] }) },
    bound: { title: 'Bound to a key', build: ({ el }) => el(HeliosSegmented, { key: 'demo.theme' }) },
    disabled: { title: 'Disabled', build: ({ el }) => el(HeliosSegmented, { label: 'Visibility', options: VISIBILITY, disabled: true }) },
  },
  contract: {
    setting: { type: 'enum', default: 'Auto labels', ui: { label: 'Visibility', options: VISIBILITY } },
    build: ({ el }, props) => el(HeliosSegmented, { label: 'Visibility', options: VISIBILITY, ...props }),
    role: 'radiogroup',
    name: 'Visibility',
    focus: { role: 'radio', name: 'Auto labels' },
    keys: ['ArrowRight'],
    other: 'Hidden',
  },
};
