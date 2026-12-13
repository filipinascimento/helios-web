import { HeliosSearchField } from '../../../src/ui/index.js';

/** Gallery entry of `HeliosSearchField`. */
export default {
  id: 'search-field',
  title: 'Search field',
  component: HeliosSearchField,
  width: 220,
  settings: {
    'demo.query': { type: 'string', default: '', ui: { label: 'Search attributes' } },
  },
  states: {
    empty: { title: 'Empty', build: ({ el }) => el(HeliosSearchField, { label: 'Search attributes', placeholder: 'Search' }) },
    text: { title: 'With text', build: ({ el }) => el(HeliosSearchField, { label: 'Search attributes', value: 'deg' }) },
    count: { title: 'With a count', build: ({ el }) => el(HeliosSearchField, { label: 'Search attributes', value: 'deg', count: '12 of 340' }) },
    bound: { title: 'Bound to a key', build: ({ el }) => el(HeliosSearchField, { key: 'demo.query' }) },
    disabled: { title: 'Disabled', build: ({ el }) => el(HeliosSearchField, { label: 'Search attributes', value: 'deg', disabled: true }) },
  },
  contract: {
    setting: { type: 'string', default: '', ui: { label: 'Search attributes' } },
    build: ({ el }, props) => el(HeliosSearchField, { label: 'Search attributes', delay: 0, ...props }),
    role: 'searchbox',
    name: 'Search attributes',
    type: 'x',
    keys: [],
    other: 'degree',
  },
};
