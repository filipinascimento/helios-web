// The rules and the extent of HeliosRuleBuilder: docs/ui/spec/09_data_and_charts.md, section 9
// (checks data-rule-01, -02, -05 and -06 for the pure parts; the element is in ui-data-rules.spec.js).
import assert from 'node:assert/strict';
import test from 'node:test';
import HeliosNetwork, { AttributeType } from 'helios-network';
import { HeliosFilter } from '../src/filters/HeliosFilter.js';
import { distribution } from '../src/ui/components/charts/distribution.js';
import { describeAttribute, listAttributes } from '../src/ui/components/data/attributes.js';
import { EXTENT_SCAN_CHUNK, extentLimits, readExtent, scanExtent } from '../src/ui/components/data/extent.js';
import {
  RULE_QUERY, RULE_STRING_OPERATORS, buildRule, isRuleAttribute, parseCategoryText, regexError, ruleId, ruleKind, sameRule,
} from '../src/ui/components/data/rules.js';

async function fixture() {
  const network = await HeliosNetwork.create();
  const nodes = network.addNodes(8);
  network.addEdges([[0, 1], [1, 2], [2, 3], [3, 4]]);
  network.defineNodeAttribute('Degree', AttributeType.Float, 1);
  network.defineNodeAttribute('count', AttributeType.Integer, 1);
  network.defineNodeAttribute('flag', AttributeType.Boolean, 1);
  network.defineNodeAttribute('Name', AttributeType.String, 1);
  network.defineNodeAttribute('kind', AttributeType.String, 1);
  network.defineNodeAttribute('point', AttributeType.Float, 3);
  network.defineNodeAttribute('big', AttributeType.BigInteger, 1);
  network.defineEdgeAttribute('Weight', AttributeType.Float, 1);
  ['Myriel', 'Napoleon', 'Cosette', 'Valjean', 'Marius', 'Fantine', 'Javert', 'Gavroche'].forEach((name, id) => network.setNodeStringAttribute('Name', nodes[id], name));
  ['west', 'east', 'west', 'north', 'east', 'west', 'south', 'north'].forEach((kind, id) => network.setNodeStringAttribute('kind', nodes[id], kind));
  network.categorizeNodeAttribute('kind');
  network.withBufferAccess(() => {
    network.getNodeAttributeBuffer('Degree').view.set([2, 7.5, -1.25, NaN, 4, Infinity, 3, 9]);
    network.getNodeAttributeBuffer('count').view.set([5, 5, 5, 5, 5, 5, 5, 5]);
    network.getNodeAttributeBuffer('flag').view.set([1, 0, 1, 1, 0, 0, 1, 0]);
    network.getEdgeAttributeBuffer('Weight').view.set([0.5, 1.5, 2.5, 3.5]);
  });
  return { network, nodes };
}

// The finite values of an attribute of the active elements, read the way a test may: a copy, here only.
function valuesOf(network, scope, name) {
  const indexKey = scope === 'node' ? 'nodeIndices' : 'edgeIndices';
  return network.withBufferAccess(() => {
    const view = network[`get${scope === 'node' ? 'Node' : 'Edge'}AttributeBuffer`](name).view;
    return Array.from(network[indexKey], (id) => Number(view[id]));
  }, { [indexKey]: true });
}

test('the attributes a rule is built over, and the kind of each', async () => {
  const { network } = await fixture();
  const offered = listAttributes(network, 'node').filter(isRuleAttribute).map((attribute) => attribute.name);
  assert.deepEqual(offered, ['Degree', 'count', 'flag', 'Name', 'kind']);
  assert.equal(ruleKind(describeAttribute(network, 'node', 'Degree')), 'numeric');
  assert.equal(ruleKind(describeAttribute(network, 'node', 'flag')), 'numeric');
  assert.equal(ruleKind(describeAttribute(network, 'node', 'Name')), 'string');
  assert.equal(ruleKind(describeAttribute(network, 'node', 'kind')), 'categorical');
  assert.equal(ruleKind({ type: 'MultiCategory', dimension: 1 }), 'categorical');
  assert.equal(ruleKind(describeAttribute(network, 'node', 'point')), null);
  assert.equal(ruleKind(describeAttribute(network, 'node', 'big')), null);
  assert.equal(ruleKind(null), null);
  assert.equal(ruleId('node', 'Degree'), 'node-Degree');
  assert.equal(ruleId('edge', RULE_QUERY), 'edge-query');
  network.dispose?.();
});

test('data-rule-01: each kind of rule has the shape of the anatomy table', () => {
  assert.deepEqual(buildRule({ scope: 'node', kind: 'string', attribute: 'Name', operator: 'starts_with', value: 'Ma' }),
    { scope: 'node', attribute: 'Name', id: 'node-Name', type: 'string', operator: 'starts_with', value: 'Ma' });
  for (const operator of RULE_STRING_OPERATORS) {
    assert.equal(buildRule({ scope: 'node', kind: 'string', attribute: 'Name', operator, value: 'a' }).operator, operator);
  }
  assert.deepEqual(buildRule({ scope: 'node', kind: 'categorical', attribute: 'kind', entry: 'list', chosen: ['west', 'north'], categories: ['west', 'east', 'north'] }),
    { scope: 'node', attribute: 'kind', id: 'node-kind', type: 'categorical', values: ['west', 'north'] });
  assert.deepEqual(buildRule({ scope: 'node', kind: 'categorical', attribute: 'kind', entry: 'text', values: ' east, ,north , east' }).values, ['east', 'north']);
  assert.deepEqual(buildRule({ scope: 'edge', kind: 'numeric', attribute: 'Weight', range: [1, 3] }),
    { scope: 'edge', attribute: 'Weight', id: 'edge-Weight', type: 'numeric', min: 1, max: 3 });
  assert.deepEqual(buildRule({ scope: 'node', kind: 'query', query: '  Degree > 4 ' }),
    { scope: 'node', type: 'query', id: 'node-query', query: 'Degree > 4' });
});

test('data-rule-01: incomplete rules are null', () => {
  assert.equal(buildRule({ scope: 'node', kind: 'string', attribute: 'Name', operator: 'contains', value: '' }), null);
  assert.equal(buildRule({ scope: 'node', kind: 'string', attribute: 'Name', operator: 'contains', value: '   ' }), null);
  assert.equal(buildRule({ scope: 'node', kind: 'string', attribute: 'Name', operator: 'regex', value: '(un' }), null);
  assert.equal(buildRule({ scope: 'node', kind: 'categorical', attribute: 'kind', entry: 'list', chosen: [] }), null);
  // A category that is no longer one of the attribute's is not chosen.
  assert.equal(buildRule({ scope: 'node', kind: 'categorical', attribute: 'kind', entry: 'list', chosen: ['gone'], categories: ['west'] }), null);
  assert.equal(buildRule({ scope: 'node', kind: 'categorical', attribute: 'kind', entry: 'text', values: ' , ' }), null);
  assert.equal(buildRule({ scope: 'node', kind: 'numeric', attribute: 'Degree', range: [5, 2] }), null);
  assert.equal(buildRule({ scope: 'node', kind: 'numeric', attribute: 'Degree', range: null }), null);
  assert.equal(buildRule({ scope: 'node', kind: 'numeric', attribute: 'Degree', range: [null, 2] }), null);
  assert.equal(buildRule({ scope: 'node', kind: 'query', query: '  ' }), null);
  assert.equal(buildRule({ scope: 'graph', kind: 'query', query: 'x > 1' }), null);
  assert.equal(buildRule({ scope: 'node', kind: null }), null);
  assert.equal(buildRule({ scope: 'node', kind: 'numeric', attribute: RULE_QUERY, range: [1, 2] }), null);
});

test('regular expressions, category text and the equality of rules', () => {
  assert.equal(regexError('^Ma.*$'), null);
  assert.match(regexError('(un'), /./);
  assert.equal(regexError('(un'), (() => { try { new RegExp('(un'); } catch (error) { return error.message; } return null; })());
  assert.deepEqual(parseCategoryText('a, b ,,a, c'), ['a', 'b', 'c']);
  assert.deepEqual(parseCategoryText(''), []);
  assert.equal(sameRule({ a: 1 }, { a: 1 }), true);
  assert.equal(sameRule(null, undefined), true);
  assert.equal(sameRule({ a: 1 }, null), false);
});

test('data-rule-01: the engine accepts every rule as it is, and the rules select what they say', async () => {
  const { network, nodes } = await fixture();
  const select = (rule) => {
    const filter = new HeliosFilter({ rules: [rule] });
    const query = filter.compileScopeQuery(rule.scope);
    return Array.from(rule.scope === 'node' ? network.selectNodes(query) : network.selectEdges(query)).sort((a, b) => a - b);
  };
  assert.deepEqual(select(buildRule({ scope: 'node', kind: 'string', attribute: 'Name', operator: 'starts_with', value: 'Ma' })), [nodes[4]]);
  assert.deepEqual(select(buildRule({ scope: 'node', kind: 'string', attribute: 'Name', operator: 'contains', value: 'av' })), [nodes[6], nodes[7]]);
  assert.deepEqual(select(buildRule({ scope: 'node', kind: 'string', attribute: 'Name', operator: 'ends_with', value: 'ne' })), [nodes[5]]);
  assert.deepEqual(select(buildRule({ scope: 'node', kind: 'string', attribute: 'Name', operator: 'regex', value: '^(My|Na)' })), [nodes[0], nodes[1]]);
  assert.deepEqual(select(buildRule({ scope: 'node', kind: 'categorical', attribute: 'kind', entry: 'list', chosen: ['north', 'south'] })), [nodes[3], nodes[6], nodes[7]]);
  assert.deepEqual(select(buildRule({ scope: 'node', kind: 'categorical', attribute: 'kind', entry: 'text', values: 'east' })), [nodes[1], nodes[4]]);
  assert.deepEqual(select(buildRule({ scope: 'node', kind: 'numeric', attribute: 'Degree', range: [2, 4] })), [nodes[0], nodes[4], nodes[6]]);
  assert.deepEqual(select(buildRule({ scope: 'edge', kind: 'numeric', attribute: 'Weight', range: [1, 3] })), [1, 2]);
  assert.deepEqual(select(buildRule({ scope: 'node', kind: 'query', query: 'Degree > 7' })), [nodes[1], nodes[5], nodes[7]]);
  network.dispose?.();
});

test('data-rule-02: the extent spans the least and greatest finite value of the active elements', async () => {
  const { network, nodes } = await fixture();
  assert.deepEqual(readExtent(network, 'node', 'Degree').extent, [-1.25, 9]);
  assert.equal(readExtent(network, 'node', 'Degree').count, 6);
  assert.equal(readExtent(network, 'node', 'Degree').summary, null);
  assert.deepEqual(readExtent(network, 'edge', 'Weight').extent, [0.5, 3.5]);
  // Equal ends: the upper limit of the range is one more.
  assert.deepEqual(readExtent(network, 'node', 'count').extent, [5, 5]);
  assert.deepEqual(extentLimits([5, 5]), [5, 6]);
  assert.deepEqual(extentLimits([-1.25, 9]), [-1.25, 9]);
  // Removed elements do not count.
  network.removeNodes([nodes[7]]);
  assert.deepEqual(readExtent(network, 'node', 'Degree').extent, [-1.25, 7.5]);
  // No finite value: [0, 1].
  network.withBufferAccess(() => network.getNodeAttributeBuffer('Degree').view.fill(NaN));
  assert.deepEqual(readExtent(network, 'node', 'Degree'), { extent: [0, 1], count: 0, summary: null });
  assert.deepEqual(readExtent(network, 'node', 'Degree', { bins: true }).summary, { count: 0, bins: [] });
  network.dispose?.();
});

test('data-rule-06: the bins of the extent are those of distribution', async () => {
  const { network } = await fixture();
  const expected = distribution(valuesOf(network, 'node', 'Degree'));
  assert.deepEqual(readExtent(network, 'node', 'Degree', { bins: true }).summary, expected);
  assert.deepEqual(readExtent(network, 'node', 'flag', { bins: true }).summary, distribution(valuesOf(network, 'node', 'flag')));
  assert.deepEqual(readExtent(network, 'node', 'count', { bins: true }).summary, { count: 8, min: 5, max: 5, mean: 5, bins: [8] });
  network.dispose?.();
});

test('transformed bins agree across scans and Index counts only active ids', async () => {
  const { network, nodes } = await fixture();
  network.withBufferAccess(() => {
    network.getNodeAttributeBuffer('Degree').view.set([0, 1, 4, 9, 16, 25, 36, 49]);
  });
  const options = { bins: { count: 8, scale: 'sqrt' } };
  const result = readExtent(network, 'node', 'Degree', options);
  assert.deepEqual(result.summary.bins, Array(8).fill(1));
  assert.deepEqual(result.extent, [0, 49]);
  assert.deepEqual(await scanExtent(network, 'node', 'Degree', options), result);
  network.removeNodes([nodes[0], nodes[4]]);
  const ids = await scanExtent(network, 'node', null, { bins: true });
  assert.deepEqual(ids.summary, distribution([1, 2, 3, 5, 6, 7]));
  assert.deepEqual(ids, readExtent(network, 'node', null, { bins: true }));
  network.dispose?.();
});

test('data-rule-05: the sliced read gives the same extent and bins, in turns, and stops when asked', async () => {
  const network = await HeliosNetwork.create();
  const count = EXTENT_SCAN_CHUNK * 40 + 17;
  network.addNodes(count);
  network.defineNodeAttribute('value', AttributeType.Double, 1);
  network.withBufferAccess(() => {
    const view = network.getNodeAttributeBuffer('value').view;
    for (let id = 0; id < count; id += 1) view[id] = id % 97 === 0 ? NaN : Math.sin(id) * 1000 + (id % 13);
  });
  const whole = readExtent(network, 'node', 'value', { bins: true });
  assert.deepEqual(whole.summary, distribution(valuesOf(network, 'node', 'value')));
  const sliced = await scanExtent(network, 'node', 'value', { bins: true });
  assert.deepEqual(sliced, whole);
  assert.deepEqual(await scanExtent(network, 'node', 'value'), readExtent(network, 'node', 'value'));
  // Stopped by a signal, or by a newer read: null.
  const controller = new AbortController();
  controller.abort();
  assert.equal(await scanExtent(network, 'node', 'value', { signal: controller.signal }), null);
  assert.equal(await scanExtent(network, 'node', 'value', { bins: true, current: () => false }), null);
  network.dispose?.();
});
