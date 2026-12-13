import { HeliosDisclosure, HeliosSetting } from '../../../src/ui/index.js';

const SETTINGS = {
  'demo.material.shininess': { type: 'number', default: 24, ui: { label: 'Shininess', controller: 'slider', min: 1, max: 128, step: 1 } },
  'demo.material.rim': { type: 'number', default: 0.1, ui: { label: 'Rim light', controller: 'slider', min: 0, max: 1, step: 0.01 } },
  'demo.material.edges': { type: 'boolean', default: true, ui: { label: 'Shade edges', controller: 'toggle' } },
  'ui.disclosures': { type: 'object', default: {} },
};

const rows = (el) => [
  el(HeliosSetting, { key: 'demo.material.shininess' }),
  el(HeliosSetting, { key: 'demo.material.rim' }),
  el(HeliosSetting, { key: 'demo.material.edges' }),
];

/** Gallery entry of `HeliosDisclosure`. */
export default {
  id: 'disclosure',
  title: 'Disclosure',
  component: HeliosDisclosure,
  width: 295,
  settings: SETTINGS,
  states: {
    closed: { title: 'Closed', build: ({ el }) => el(HeliosDisclosure, { heading: 'Material & targets' }, rows(el)) },
    open: { title: 'Open', build: ({ el }) => el(HeliosDisclosure, { heading: 'Material & targets', open: true }, rows(el)) },
    changed: {
      title: 'Closed, with a changed setting inside',
      build: ({ el, settings }) => {
        settings.set('demo.material.rim', 0.6);
        return el(HeliosDisclosure, { heading: 'Material & targets' }, rows(el));
      },
    },
    named: {
      title: 'Named: remembers that it is open',
      build: ({ el, settings }) => {
        settings.set('ui.disclosures', { 'demo.material': true });
        return el(HeliosDisclosure, { heading: 'Material & targets', name: 'demo.material' }, rows(el));
      },
    },
  },
};
