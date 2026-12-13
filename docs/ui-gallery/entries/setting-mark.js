import { HeliosSettingMark } from '../../../src/ui/index.js';

const SETTINGS = {
  'demo.shading.enabled': { type: 'boolean', default: false, ui: { label: 'Shading' } },
  'demo.shading.diffuse': { type: 'number', default: 0.5, ui: { label: 'Diffuse intensity', min: 0, max: 2, step: 0.01 } },
  'demo.shading.specular': { type: 'number', default: 0.2, ui: { label: 'Specular intensity', min: 0, max: 2, step: 0.01 } },
};

// A mark is drawn after a word, as it is after a label.
const after = (el, mark) => el('span', { class: 'gallery-mark-line' }, 'Diffuse intensity', mark);

/** Gallery entry of `HeliosSettingMark`. */
export default {
  id: 'setting-mark',
  title: 'Setting mark',
  component: HeliosSettingMark,
  settings: SETTINGS,
  states: {
    default: { title: 'Default (hidden)', build: ({ el }) => after(el, el(HeliosSettingMark, { key: 'demo.shading.diffuse' })) },
    changed: {
      title: 'Changed',
      build: ({ el, settings }) => {
        settings.set('demo.shading.diffuse', 1.2);
        return after(el, el(HeliosSettingMark, { key: 'demo.shading.diffuse' }));
      },
    },
    partial: {
      title: 'Scope, some changed',
      build: ({ el, settings }) => {
        settings.set('demo.shading.diffuse', 1.2);
        return after(el, el(HeliosSettingMark, { key: 'demo.shading', scope: true, name: 'Shading' }));
      },
    },
    scope: {
      title: 'Scope, all changed',
      build: ({ el, settings }) => {
        settings.set('demo.shading.enabled', true);
        settings.set('demo.shading.diffuse', 1.2);
        settings.set('demo.shading.specular', 0.6);
        return after(el, el(HeliosSettingMark, { key: 'demo.shading', scope: true, name: 'Shading' }));
      },
    },
    unbound: { title: 'Without a store', build: ({ el }) => after(el, el(HeliosSettingMark, { state: 'changed' })) },
  },
};
