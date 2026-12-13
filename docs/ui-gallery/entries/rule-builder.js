import { HeliosRuleBuilder } from '../../../src/ui/index.js';
import { withNetwork } from './attribute-network.js';

/** Gallery entry of `HeliosRuleBuilder`. */
export default {
  id: 'rule-builder',
  title: 'Rule builder',
  component: HeliosRuleBuilder,
  width: 300,
  settings: {
    'demo.numeric.attribute': { type: 'string', default: 'Degree' },
    'demo.numeric.Degree.min': { type: 'number', default: 2 },
    'demo.numeric.Degree.max': { type: 'number', default: 5 },
    'demo.string.attribute': { type: 'string', default: 'Topic' },
    'demo.string.Topic.operator': { type: 'string', default: 'starts_with' },
    'demo.string.Topic.value': { type: 'string', default: 'S' },
    'demo.regex.attribute': { type: 'string', default: 'Topic' },
    'demo.regex.Topic.operator': { type: 'string', default: 'regex' },
    'demo.regex.Topic.value': { type: 'string', default: '(un' },
    'demo.category.attribute': { type: 'string', default: 'Field' },
    'demo.category.Field.chosen': { type: 'array', default: ['Physics'] },
    'demo.categoryText.attribute': { type: 'string', default: 'Field' },
    'demo.categoryText.Field.entry': { type: 'string', default: 'text' },
    'demo.categoryText.Field.values': { type: 'string', default: 'Networks, Biology' },
    'demo.query.attribute': { type: 'string', default: '$query' },
    'demo.query.$query.value': { type: 'string', default: 'Degree > 4' },
  },
  states: {
    numeric: {
      title: 'A numeric attribute: its range, with the distribution behind it',
      build: (context) => withNetwork(context, context.el(HeliosRuleBuilder, { keyPrefix: 'demo.numeric' })),
    },
    plain: {
      title: 'A numeric attribute without the histogram',
      build: (context) => withNetwork(context, context.el(HeliosRuleBuilder, { keyPrefix: 'demo.numeric', histogram: false })),
    },
    string: {
      title: 'A text attribute: how it matches, and the text',
      build: (context) => withNetwork(context, context.el(HeliosRuleBuilder, { keyPrefix: 'demo.string' })),
    },
    regex: {
      title: 'A regular expression that does not compile: the field is invalid',
      build: (context) => withNetwork(context, context.el(HeliosRuleBuilder, { keyPrefix: 'demo.regex' })),
    },
    category: {
      title: 'A category attribute, chosen from the list',
      build: (context) => withNetwork(context, context.el(HeliosRuleBuilder, { keyPrefix: 'demo.category' })),
    },
    categoryText: {
      title: 'A category attribute, typed as text',
      build: (context) => withNetwork(context, context.el(HeliosRuleBuilder, { keyPrefix: 'demo.categoryText' })),
    },
    query: {
      title: 'A query expression',
      build: (context) => withNetwork(context, context.el(HeliosRuleBuilder, { keyPrefix: 'demo.query' })),
    },
    edge: {
      title: 'The edges: their numeric attribute',
      build: (context) => withNetwork(context, context.el(HeliosRuleBuilder, { scope: 'edge', keyPrefix: 'demo.edge' })),
    },
    empty: {
      title: 'A network with no attributes: the query alone',
      build: (context) => withNetwork(context, context.el(HeliosRuleBuilder, { keyPrefix: 'demo.empty' }), { scopes: [] }),
    },
  },
};
