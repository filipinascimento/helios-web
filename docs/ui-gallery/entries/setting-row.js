import {
  HeliosButton, HeliosSelect, HeliosSettingRow, HeliosSwitch, HeliosTextField, HeliosValueControl,
} from '../../../src/ui/index.js';

const SETTINGS = {
  'demo.diffuse': { type: 'number', default: 0.5, ui: { label: 'Diffuse intensity', min: 0, max: 2, step: 0.01 } },
  'demo.blend': { type: 'boolean', default: false, ui: { label: 'Blend nodes' } },
};

/** Gallery entry of `HeliosSettingRow`. */
export default {
  id: 'setting-row',
  title: 'Setting row',
  component: HeliosSettingRow,
  width: 295,
  settings: SETTINGS,
  states: {
    columns: {
      title: 'Columns',
      build: ({ el }) => el(HeliosSettingRow, { label: 'Diffuse intensity' },
        el(HeliosValueControl, { min: 0, max: 2, step: 0.01, value: 0.5, defaultValue: 0.5 })),
    },
    changed: {
      title: 'Changed, without a store',
      build: ({ el }) => el(HeliosSettingRow, { label: 'Diffuse intensity' },
        el(HeliosValueControl, { min: 0, max: 2, step: 0.01, value: 1.2, defaultValue: 0.5 })),
    },
    bound: {
      title: 'A bound control, changed',
      build: ({ el, settings }) => {
        settings.set('demo.blend', true);
        return el(HeliosSettingRow, { label: 'Blend nodes' }, el(HeliosSwitch, { key: 'demo.blend' }));
      },
    },
    select: {
      title: 'A select',
      build: ({ el }) => el(HeliosSettingRow, { label: 'Supersampling' },
        el(HeliosSelect, { options: ['Off', '1.5×', '2×'], value: 'Off', defaultValue: 'Off' })),
    },
    long: {
      title: 'A long label',
      build: ({ el }) => el(HeliosSettingRow, { label: 'Opacity of edges between nodes of different communities' },
        el(HeliosValueControl, { min: 0, max: 1, step: 0.01, value: 0.4, defaultValue: 0.4 })),
    },
    hint: {
      title: 'With a hint',
      build: ({ el }) => el(HeliosSettingRow, { label: 'Depth cue', hint: 'Dims what is far from the camera.' },
        el(HeliosSwitch, { value: true, defaultValue: true })),
    },
    disabled: {
      title: 'Disabled control',
      build: ({ el }) => el(HeliosSettingRow, { label: 'Diffuse intensity' },
        el(HeliosValueControl, { min: 0, max: 2, step: 0.01, value: 0.5, disabled: true })),
    },
    spread: {
      title: 'Spread',
      build: ({ el }) => el(HeliosSettingRow, { label: 'Enable shading', layout: 'spread' }, el(HeliosSwitch, { value: true })),
    },
    stacked: {
      title: 'Stacked',
      build: ({ el }) => el(HeliosSettingRow, { label: 'Description', layout: 'stacked' },
        el(HeliosTextField, { multiline: true, value: 'Co-authorship, 2019 to 2024' })),
    },
    bare: {
      title: 'Bare',
      build: ({ el }) => el(HeliosSettingRow, { label: 'Restore the camera', layout: 'bare' }, el(HeliosButton, { label: 'Restore the camera' })),
    },
  },
};
