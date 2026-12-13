import { HeliosSelect } from '../../../src/ui/index.js';

const BLENDING = [['alpha', 'Alpha'], ['additive', 'Additive'], ['weighted', 'Weighted']];

/** Gallery entry of `HeliosSelect`. */
export default {
  id: 'select',
  title: 'Select',
  component: HeliosSelect,
  width: 180,
  settings: {
    'demo.blending': { type: 'enum', default: 'alpha', ui: { label: 'Blending', options: BLENDING } },
    'demo.samples': { type: 'number', default: 2, ui: { label: 'Supersampling', controller: 'select', options: [[1, '1×'], [2, '2×'], [4, '4×']] } },
  },
  states: {
    default: { title: 'Default', build: ({ el }) => el(HeliosSelect, { label: 'Blending', options: BLENDING }) },
    groups: {
      title: 'Groups',
      build: ({ el }) => el(HeliosSelect, {
        label: 'Layout',
        options: [
          { value: 'force', label: 'Force', group: 'Dynamic' },
          { value: 'umap', label: 'UMAP', group: 'Dynamic' },
          { value: 'circle', label: 'Circle', group: 'Static' },
          { value: 'grid', label: 'Grid', group: 'Static', disabled: true },
        ],
      }),
    },
    unknown: { title: 'Value not among the options', build: ({ el }) => el(HeliosSelect, { label: 'Blending', options: BLENDING, value: 'screen' }) },
    placeholder: { title: 'Placeholder', build: ({ el }) => el(HeliosSelect, { label: 'Attribute', options: ['degree', 'community'], placeholder: 'Choose…' }) },
    compact: { title: 'Compact', build: ({ el }) => el(HeliosSelect, { label: 'Blending', options: BLENDING, compact: true }) },
    bound: { title: 'Bound to a key', build: ({ el }) => el(HeliosSelect, { key: 'demo.blending' }) },
    numeric: { title: 'Numeric values', build: ({ el }) => el(HeliosSelect, { key: 'demo.samples' }) },
    disabled: { title: 'Disabled', build: ({ el }) => el(HeliosSelect, { label: 'Blending', options: BLENDING, disabled: true }) },
  },
  contract: {
    setting: { type: 'enum', default: 'alpha', ui: { label: 'Blending', options: BLENDING } },
    build: ({ el }, props) => el(HeliosSelect, { label: 'Blending', options: BLENDING, ...props }),
    role: 'combobox',
    name: 'Blending',
    choose: 'Additive',
    keys: [],
    other: 'weighted',
  },
};
