import { HeliosAttributePicker, isMappable } from '../../../src/ui/index.js';
import { withNetwork } from './attribute-network.js';

/** Gallery entry of `HeliosAttributePicker`. */
export default {
  id: 'attribute-picker',
  title: 'Attribute picker',
  component: HeliosAttributePicker,
  width: 200,
  settings: {
    'demo.colorSource': { type: 'string', default: 'Degree', ui: { label: 'Color by' } },
  },
  states: {
    default: {
      title: 'The node attributes, with the dot of the chosen one',
      build: (context) => withNetwork(context, context.el(HeliosAttributePicker, { label: 'Attribute' })),
    },
    extra: {
      title: 'Mappable attributes, then "None"',
      build: (context) => withNetwork(context, context.el(HeliosAttributePicker, { label: 'Color by', accept: isMappable, extra: [['', 'None']] })),
    },
    edge: {
      title: 'The edge attributes',
      build: (context) => withNetwork(context, context.el(HeliosAttributePicker, { label: 'Edge attribute', scope: 'edge' })),
    },
    bound: {
      title: 'Bound to a key',
      build: (context) => withNetwork(context, context.el(HeliosAttributePicker, { key: 'demo.colorSource' })),
    },
    empty: {
      title: 'No attribute to offer: disabled',
      build: (context) => withNetwork(context, context.el(HeliosAttributePicker, { label: 'Attribute' }), { scopes: [] }),
    },
    compact: {
      title: 'Compact',
      build: (context) => withNetwork(context, context.el(HeliosAttributePicker, { label: 'Attribute', compact: true })),
    },
  },
};
