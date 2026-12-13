import { HeliosSetting } from '../../../src/ui/index.js';

const SETTINGS = {
  'demo.labels.fontSizeScale': { type: 'number', default: 1, ui: { label: 'Font Size', controller: 'slider', min: 0.25, max: 8, step: 0.05 } },
  'demo.appearance.nodeSizeScale': { type: 'number', default: 1, ui: { controller: 'auto' } },
  'demo.appearance.ssaoRadius': { type: 'number', default: 0.5, ui: { controller: 'auto', min: 0, max: 4, step: 0.01 } },
  'demo.appearance.shadedEnabled': { type: 'boolean', default: false, ui: { controller: 'toggle' } },
  'demo.appearance.shadedLightColor': { type: 'color', default: '#ffffff', ui: { controller: 'color', label: 'Light colour' } },
  'demo.appearance.background': { type: 'string', default: 'dark', ui: { controller: 'select', label: 'Background', options: [['dark', 'Dark'], ['light', 'Light'], ['paper', 'Paper']] } },
  'demo.scene.title': { type: 'string', default: '', ui: { controller: 'text', label: 'Title', description: 'Shown in exported figures.' } },
  'demo.mappers.node': { type: 'object', default: {}, ui: { controller: 'custom' } },
};

/** Gallery entry of `HeliosSetting`. */
export default {
  id: 'setting',
  title: 'Setting',
  component: HeliosSetting,
  width: 295,
  settings: SETTINGS,
  states: {
    value: { title: 'A number with a range', build: ({ el }) => el(HeliosSetting, { key: 'demo.labels.fontSizeScale' }) },
    number: { title: 'A number without a range', build: ({ el }) => el(HeliosSetting, { key: 'demo.appearance.nodeSizeScale' }) },
    ranged: {
      title: 'A range given on the row',
      build: ({ el }) => el(HeliosSetting, { key: 'demo.appearance.nodeSizeScale', attrs: { min: 0, max: 100, 'soft-min': 0.25, 'soft-max': 3, step: 0.01 } }),
    },
    kind: { title: 'A kind given on the row', build: ({ el }) => el(HeliosSetting, { key: 'demo.labels.fontSizeScale', control: 'number' }) },
    toggle: { title: 'A switch', build: ({ el }) => el(HeliosSetting, { key: 'demo.appearance.shadedEnabled' }) },
    select: { title: 'A select', build: ({ el }) => el(HeliosSetting, { key: 'demo.appearance.background' }) },
    color: { title: 'A colour', build: ({ el }) => el(HeliosSetting, { key: 'demo.appearance.shadedLightColor' }) },
    text: { title: 'A text with a hint', build: ({ el }) => el(HeliosSetting, { key: 'demo.scene.title' }) },
    humanized: { title: 'A label from the key', build: ({ el }) => el(HeliosSetting, { key: 'demo.appearance.ssaoRadius' }) },
    changed: {
      title: 'Changed',
      build: ({ el, settings }) => {
        settings.set('demo.labels.fontSizeScale', 2.5);
        return el(HeliosSetting, { key: 'demo.labels.fontSizeScale' });
      },
    },
    when: {
      title: 'Shown while a key is on',
      build: ({ el, settings }) => {
        settings.set('demo.appearance.shadedEnabled', true);
        return el(HeliosSetting, { key: 'demo.appearance.shadedLightColor', when: 'demo.appearance.shadedEnabled' });
      },
    },
    hidden: {
      title: 'Hidden while a key is off',
      blank: true,
      build: ({ el }) => el(HeliosSetting, { key: 'demo.appearance.shadedLightColor', when: 'demo.appearance.shadedEnabled' }),
    },
    custom: {
      title: 'A key a view must draw',
      blank: true,
      warns: true,
      build: ({ el }) => el(HeliosSetting, { key: 'demo.mappers.node' }),
    },
    missing: { title: 'Unknown key', blank: true, warns: true, build: ({ el }) => el(HeliosSetting, { key: 'demo.nothing' }) },
  },
};
