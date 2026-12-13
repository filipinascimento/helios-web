import { HeliosButton, HeliosSettingsView } from '../../../src/ui/index.js';

const SETTINGS = {
  'demo.layout.running': { type: 'boolean', default: false, ui: { label: 'Run layout', controller: 'toggle' } },
  'demo.layout.algorithm': { type: 'string', default: 'force', ui: { label: 'Algorithm', controller: 'select', options: [['force', 'Force'], ['umap', 'UMAP'], ['grid', 'Grid']] } },
  'demo.layout.speed': { type: 'number', default: 1, ui: { label: 'Speed', controller: 'slider', min: 0, max: 4, step: 0.01 } },
  'demo.layout.gravity': { type: 'number', default: 0.2, ui: { label: 'Gravity', controller: 'slider', min: 0, max: 2, step: 0.01 } },
  'demo.layout.repulsion': { type: 'number', default: 1.5, ui: { label: 'Repulsion', controller: 'slider', min: 0, max: 8, step: 0.05 } },
  'demo.layout.iterations': { type: 'number', default: 300, ui: { label: 'Iterations', step: 10 } },
  'demo.layout.seed': { type: 'number', default: 7, ui: { label: 'Random seed', controller: 'number', step: 1 } },
  'demo.layout.cool': { type: 'boolean', default: true },
  'demo.layout.positions': { type: 'object', default: {}, ui: { controller: 'custom' } },
  'ui.disclosures': { type: 'object', default: {} },
};

/** A schema in the 0.12 shape, with the fields added for the settings view. */
export const DEMO_SCHEMA = Object.freeze({
  id: 'demo.layout',
  title: 'Layout',
  sections: [
    { id: 'runtime', title: 'Runtime', tab: 'run', items: ['demo.layout.running', 'demo.layout.algorithm', { key: 'demo.layout.speed', label: 'Simulation speed' }] },
    {
      id: 'parameters',
      title: 'Parameters',
      tab: 'tune',
      detachable: true,
      toggleKey: 'demo.layout.cool',
      items: [
        'demo.layout.gravity',
        'demo.layout.repulsion',
        { type: 'note', text: 'Forces apply while the layout runs.' },
        { type: 'disclosure', title: 'Advanced', name: 'demo.layout.advanced', items: [{ key: 'demo.layout.iterations', props: { min: 0, max: 5000 } }, 'demo.layout.seed'] },
        { type: 'custom', id: 'layout-positions', keyPrefix: 'demo.layout.positions' },
        { type: 'action', label: 'Restart', command: 'layout.restart' },
      ],
    },
    // A section that belongs to every tab.
    { id: 'shared', title: '', items: ['demo.layout.speed'] },
  ],
});

const renderers = new Map([
  ['layout-positions', (item, { ui }) => ui.row('Positions', ui.el(HeliosButton, { label: 'Pin all' }))],
]);

/** Gallery entry of `HeliosSettingsView`. */
export default {
  id: 'settings-view',
  title: 'Settings view',
  component: HeliosSettingsView,
  width: 295,
  settings: SETTINGS,
  states: {
    schema: { title: 'A schema with a renderer for its custom item', build: ({ el }) => el(HeliosSettingsView, { schema: DEMO_SCHEMA, renderers }) },
    tab: { title: 'One tab', build: ({ el }) => el(HeliosSettingsView, { schema: DEMO_SCHEMA, renderers, tab: 'run' }) },
    undrawn: { title: 'A custom item with no renderer is skipped', warns: true, build: ({ el }) => el(HeliosSettingsView, { schema: DEMO_SCHEMA, tab: 'tune' }) },
    unknown: {
      title: 'A key that is not registered is skipped',
      warns: true,
      build: ({ el }) => el(HeliosSettingsView, { schema: { id: 'demo.partial', sections: [{ id: 'main', title: 'Main', items: ['demo.layout.speed', 'demo.layout.missing'] }] } }),
    },
  },
};
