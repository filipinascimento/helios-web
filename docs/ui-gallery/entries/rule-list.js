import { HeliosRuleList } from '../../../src/ui/index.js';
import { withNetwork } from './attribute-network.js';

/** Gallery entry of `HeliosRuleList`. */
export default {
  id: 'rule-list',
  title: 'Rule list',
  component: HeliosRuleList,
  width: 320,
  settings: {
    'demo.cards.cards': { type: 'array', default: ['Field', 'Degree'] },
    'demo.cards.Field.chosen': { type: 'array', default: ['Physics'] },
    'demo.cards.Degree.min': { type: 'number', default: 2 },
    'demo.cards.Degree.max': { type: 'number', default: 5 },
    'demo.text.cards': { type: 'array', default: ['Topic', '$query'] },
    'demo.text.Topic.operator': { type: 'string', default: 'starts_with' },
    'demo.text.Topic.value': { type: 'string', default: 'S' },
    'demo.text.$query.value': { type: 'string', default: 'Degree > 4' },
  },
  states: {
    empty: {
      title: 'No rule yet: the list says so, and offers the attributes',
      build: (context) => withNetwork(context, context.el(HeliosRuleList, { keyPrefix: 'demo.none', addLabel: 'Add filter…', emptyText: 'No filters.' })),
    },
    cards: {
      title: 'A category and a number: one card each, as wide as the list',
      build: (context) => withNetwork(context, context.el(HeliosRuleList, { keyPrefix: 'demo.cards' })),
    },
    text: {
      title: 'A text attribute and a query',
      build: (context) => withNetwork(context, context.el(HeliosRuleList, { keyPrefix: 'demo.text' })),
    },
  },
};
