import { HeliosAttributeList, HeliosButton } from '../../../src/ui/index.js';
import { withNetwork } from './attribute-network.js';

/** Gallery entry of `HeliosAttributeList`. */
export default {
  id: 'attribute-list',
  title: 'Attribute list',
  component: HeliosAttributeList,
  width: 380,
  settings: {
    'demo.fields.active': { type: 'string', default: '' },
  },
  states: {
    default: {
      title: 'Every attribute, with the details of the first',
      build: (context) => withNetwork(context, context.el(HeliosAttributeList)),
    },
    actions: {
      title: 'A vector chosen, with an action in the details',
      build: (context) => withNetwork(context, context.el(HeliosAttributeList, { active: 'node.Position' },
        context.el(HeliosButton, { slot: 'actions', label: 'Map to node color' }))),
    },
    network: {
      title: 'A network attribute: its element is the graph',
      build: (context) => withNetwork(context, context.el(HeliosAttributeList, { scope: 'network' })),
    },
    bound: {
      title: 'The chosen attribute kept in a key',
      build: (context) => withNetwork(context, context.el(HeliosAttributeList, { key: 'demo.fields.active', scope: 'node' })),
    },
    noValues: {
      title: 'A network without nodes: no values',
      build: (context) => withNetwork(context, context.el(HeliosAttributeList, { scope: 'node' }), { nodes: 0 }),
    },
    empty: {
      title: 'No attributes in the scope',
      build: (context) => withNetwork(context, context.el(HeliosAttributeList), { scopes: [] }),
    },
  },
};
