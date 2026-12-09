import test from 'node:test';
import assert from 'node:assert/strict';
import HeliosNetwork, { AttributeType } from 'helios-network';
import { MapperCollection } from '../src/pipeline/Mapper.js';
import { VisualAttributes } from '../src/pipeline/VisualAttributes.js';
import { deriveLegendItems } from '../src/legends/SvgLegendController.js';
import { createLabelMapping } from '../src/labels/labelMappings.js';
import { resolveLabelTextStyle } from '../src/labels/labelStyles.js';

test('label recipes read source values by candidate ID and produce independent SVG styles', async () => {
  const network = await HeliosNetwork.create();
  try {
    const [a, b, c] = network.addNodes(3);
    network.defineNodeAttribute('group', AttributeType.String, 1);
    network.setNodeStringAttribute('group', c, 'west');
    network.defineNodeAttribute('score', AttributeType.Float, 1);
    network.withBufferAccess(() => network.getNodeAttributeBuffer('score').view.set([0, 0.5, NaN]));
    const visuals = new VisualAttributes(network);
    const labelMapper = new MapperCollection('label', network);
    const helios = { network, visuals, labelMapper };
    const initialNames = network.getNodeAttributeNames();
    assert.equal(createLabelMapping(helios), null);
    labelMapper.channel('size').from('score').linear([0, 1], [10, 20]).default(14).done();
    labelMapper.channel('color').from('group').categorical(['west'], ['#119955']).default('#555555').done();
    labelMapper.channel('outlineColor').from('score').colormap('interpolateViridis', { domain: [0, 1] }).done();
    labelMapper.channel('outline').from('absent').linear([0, 10], [0, 4]).default(2).done();
    labelMapper.channel('style').constant('italic').done();
    const mapped = createLabelMapping(helios).resolve([{ id: c }, { id: b }]);
    assert.equal(mapped.has(a), false);
    assert.equal(mapped.get(b).fontSizePx, 15);
    assert.equal(mapped.get(b).fill, '#555555');
    assert.match(mapped.get(b).outlineColor, /^rgba\(/);
    assert.equal(mapped.get(c).fill, '#119955');
    assert.equal(mapped.get(c).fontSizePx, 14);
    assert.equal(mapped.get(c).outlineWidth, 2);
    const selected = resolveLabelTextStyle({ fontSizeScale: 1 }, { semanticBand: 2 }, mapped.get(c));
    assert.equal(selected.fontSizePx, 14 + 2 * 96 / 72);
    assert.equal(selected.fontWeight, 'bold');
    assert.equal(selected.fontStyle, 'italic');
    assert.deepEqual(network.getNodeAttributeNames(), initialNames);
    assert.throws(() => labelMapper.channel('fontFamily').constant('serif').done(), /Unknown label mapper channel/);
  } finally {
    network.dispose();
  }
});

test('a mapped label color scale has an opt-in legend', () => {
  const mapper = new MapperCollection('label', null);
  mapper.channel('color').from('score').colormap('interpolateViridis', { domain: [0, 100] }).done();
  const input = { nodeChannels: new Map(), edgeChannels: new Map(), labelChannels: mapper.defaultMapper.channels };
  assert.deepEqual(deriveLegendItems(input), []);
  const [item] = deriveLegendItems({ ...input, config: { showLabelColor: true } });
  assert.equal(item.kind, 'labelColor');
  assert.equal(item.title, 'score');
  assert.deepEqual(item.domain, [0, 100]);
});

test('label passthrough follows uniform and stored node colors without allocating a label buffer', async () => {
  const network = await HeliosNetwork.create();
  try {
    const [a, b] = network.addNodes(2);
    const visuals = new VisualAttributes(network);
    const labelMapper = new MapperCollection('label', network);
    const nodeMapper = new MapperCollection('node', network);
    labelMapper.channel('outlineColor').from('color').passthrough().done();
    const mapping = createLabelMapping({ network, visuals, labelMapper });
    const apply = () => visuals.applyMappers({ nodeMapper: nodeMapper.toCombinedMapper() });
    const sample = () => mapping.resolve([{ id: b }, { id: a }]);
    nodeMapper.channel('color').constant([0, 1, 0, 0.5]).done();
    apply();
    assert.deepEqual(sample().get(b), { outlineColor: 'rgba(0,255,0,0.5)' });
    assert.equal(network.hasNodeAttribute('_helios_visuals_color'), false);

    nodeMapper.channel('color').from('$index').threshold([b], ['#ff0000', '#0000ff']).done();
    apply();
    const names = network.getNodeAttributeNames();
    const mapped = sample();
    assert.deepEqual(mapped.get(a), { outlineColor: 'rgba(255,0,0,1)' });
    assert.deepEqual(mapped.get(b), { outlineColor: 'rgba(0,0,255,1)' });
    assert.deepEqual(network.getNodeAttributeNames(), names);

    nodeMapper.channel('color').constant('#ff00ff').done();
    apply();
    assert.deepEqual(sample().get(b), { outlineColor: 'rgba(255,0,255,1)' });
  } finally {
    network.dispose();
  }
});

test('automatic outlines use the final fill and respect explicit state outlines', () => {
  const config = { outlineColor: 'auto-contrast', fill: '#777777', selectedStyle: { fill: 'navy' },
    hoverStyle: { fill: 'navy', outlineColor: '#ff00ff' } };
  const stroke = (candidate, mapped) => resolveLabelTextStyle(config, candidate, mapped).outlineColor;
  assert.equal(stroke({}), '#000000');
  assert.equal(stroke({}, { fill: '#757575' }), '#ffffff');
  assert.equal(stroke({}, { fill: 'rgba(255,255,0,0.6)' }), '#000000');
  assert.equal(stroke({ semanticBand: 2 }, { fill: 'white' }), '#ffffff');
  assert.equal(stroke({ labelStyleKind: 'hover' }), '#ff00ff');
});
