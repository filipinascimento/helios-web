import { HeliosDisclosure, HeliosSetting, HeliosSettingGroup } from '../../../src/ui/index.js';

const SETTINGS = {
  'demo.shading.enabled': { type: 'boolean', default: true, ui: { controller: 'toggle' } },
  'demo.shading.diffuse': { type: 'number', default: 0.5, ui: { label: 'Diffuse intensity', controller: 'slider', min: 0, max: 2, step: 0.01 } },
  'demo.shading.specular': { type: 'number', default: 0.2, ui: { label: 'Specular intensity', controller: 'slider', min: 0, max: 2, step: 0.01 } },
  'demo.shading.color': { type: 'color', default: '#ffffff', ui: { label: 'Light colour', controller: 'color' } },
  'demo.shading.shininess': { type: 'number', default: 24, ui: { label: 'Shininess', controller: 'slider', min: 1, max: 128, step: 1 } },
  'demo.render.blend': { type: 'boolean', default: false, ui: { label: 'Blend nodes', controller: 'toggle' } },
  'demo.render.sampling': { type: 'string', default: 'off', ui: { label: 'Supersampling', controller: 'select', options: [['off', 'Off'], ['1.5', '1.5×'], ['2', '2×']] } },
};

const rows = (el) => [
  el(HeliosSetting, { key: 'demo.shading.color' }),
  el(HeliosSetting, { key: 'demo.shading.diffuse' }),
  el(HeliosSetting, { key: 'demo.shading.specular' }),
];

/** Gallery entry of `HeliosSettingGroup`. */
export default {
  id: 'setting-group',
  title: 'Setting group',
  component: HeliosSettingGroup,
  width: 297,
  settings: SETTINGS,
  states: {
    plain: { title: 'With a heading', build: ({ el }) => el(HeliosSettingGroup, { heading: 'Shading' }, rows(el)) },
    untitled: {
      title: 'Without a heading',
      build: ({ el }) => el(HeliosSettingGroup, null,
        el(HeliosSetting, { key: 'demo.render.blend' }),
        el(HeliosSetting, { key: 'demo.render.sampling' })),
    },
    detachable: { title: 'A section that can open as a panel', build: ({ el }) => el(HeliosSettingGroup, { heading: 'Shading', section: 'shading' }, rows(el)) },
    power: {
      title: 'With a switch, on',
      build: ({ el }) => el(HeliosSettingGroup, { heading: 'Shading', section: 'shading', toggleKey: 'demo.shading.enabled' }, rows(el)),
    },
    off: {
      title: 'With a switch, off',
      build: ({ el, settings }) => {
        settings.set('demo.shading.enabled', false);
        return el(HeliosSettingGroup, { heading: 'Shading', section: 'shading', toggleKey: 'demo.shading.enabled' }, rows(el));
      },
    },
    changed: {
      title: 'A changed setting inside',
      build: ({ el, settings }) => {
        settings.set('demo.shading.diffuse', 1.4);
        return el(HeliosSettingGroup, { heading: 'Shading' }, rows(el));
      },
    },
    alone: {
      title: 'Alone in its own panel',
      build: ({ el }) => el(HeliosSettingGroup, { heading: 'Shading', section: 'shading', headingHidden: true }, rows(el)),
    },
    nested: {
      title: 'With a disclosure',
      build: ({ el }) => el(HeliosSettingGroup, { heading: 'Shading' },
        rows(el),
        el(HeliosDisclosure, { heading: 'Material & targets' }, el(HeliosSetting, { key: 'demo.shading.shininess' }))),
    },
    two: {
      title: 'Two groups',
      build: ({ el }) => el('div', null,
        el(HeliosSettingGroup, { heading: 'Rendering' },
          el(HeliosSetting, { key: 'demo.render.blend' }),
          el(HeliosSetting, { key: 'demo.render.sampling' })),
        el(HeliosSettingGroup, { heading: 'Shading' }, rows(el))),
    },
  },
};
