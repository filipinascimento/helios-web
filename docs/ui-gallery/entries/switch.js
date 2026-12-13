import { HeliosSwitch } from '../../../src/ui/index.js';

/** Gallery entry of `HeliosSwitch`. */
export default {
  id: 'switch',
  title: 'Switch',
  component: HeliosSwitch,
  settings: {
    'demo.shaded': { type: 'boolean', default: false, ui: { label: 'Shaded', controller: 'toggle' } },
    'demo.labels': { type: 'boolean', default: true, ui: { label: 'Show labels', controller: 'toggle' } },
  },
  states: {
    off: { title: 'Off', build: ({ el }) => el(HeliosSwitch, { label: 'Show labels' }) },
    on: { title: 'On', build: ({ el }) => el(HeliosSwitch, { label: 'Show labels', value: true }) },
    disabled: { title: 'Disabled', build: ({ el }) => el(HeliosSwitch, { label: 'Show labels', value: true, disabled: true }) },
    busy: { title: 'Busy', build: ({ el }) => el(HeliosSwitch, { label: 'Show labels', busy: true }) },
    text: { title: 'With text', build: ({ el }) => el(HeliosSwitch, { label: 'Depth cue', value: true, onLabel: 'On', offLabel: 'Off' }) },
    bound: { title: 'Bound to a key', build: ({ el }) => el(HeliosSwitch, { key: 'demo.shaded' }) },
    changed: {
      title: 'Changed',
      build: ({ el, settings }) => {
        settings.set('demo.labels', false);
        return el(HeliosSwitch, { key: 'demo.labels' });
      },
    },
    missing: { title: 'Unknown key', warns: true, build: ({ el }) => el(HeliosSwitch, { key: 'demo.nothing' }) },
  },
  contract: {
    setting: { type: 'boolean', default: false, ui: { label: 'Show labels' } },
    build: ({ el }, props) => el(HeliosSwitch, { label: 'Show labels', ...props }),
    role: 'switch',
    name: 'Show labels',
    keys: ['Space'],
    other: true,
  },
};
