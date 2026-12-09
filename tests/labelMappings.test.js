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
