import { HeliosTextField } from '../../../src/ui/index.js';

/** Gallery entry of `HeliosTextField`. */
export default {
  id: 'text-field',
  title: 'Text field',
  component: HeliosTextField,
  width: 220,
  settings: {
    'demo.title': { type: 'string', default: 'Untitled', ui: { label: 'Title' } },
  },
  states: {
    default: { title: 'Default', build: ({ el }) => el(HeliosTextField, { label: 'Name', value: 'Untitled' }) },
    placeholder: { title: 'Placeholder', build: ({ el }) => el(HeliosTextField, { label: 'Name', placeholder: 'Name of the view' }) },
    multiline: { title: 'Several lines', build: ({ el }) => el(HeliosTextField, { label: 'Notes', multiline: true, value: 'First line\nSecond line' }) },
    pattern: { title: 'With a pattern', build: ({ el }) => el(HeliosTextField, { label: 'Identifier', pattern: '[a-z_][a-z0-9_]*', value: 'degree' }) },
    live: { title: 'Commits while typing', build: ({ el }) => el(HeliosTextField, { label: 'Filter', commitOn: 'input' }) },
    bound: { title: 'Bound to a key', build: ({ el }) => el(HeliosTextField, { key: 'demo.title' }) },
    disabled: { title: 'Disabled', build: ({ el }) => el(HeliosTextField, { label: 'Name', value: 'Locked', disabled: true }) },
  },
  contract: {
    setting: { type: 'string', default: 'Untitled', ui: { label: 'Name' } },
    build: ({ el }, props) => el(HeliosTextField, { label: 'Name', value: 'Untitled', ...props }),
    role: 'textbox',
    name: 'Name',
    type: 'x',
    keys: ['Enter'],
    other: 'Second',
  },
};
