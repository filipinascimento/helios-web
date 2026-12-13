import { HeliosChannelEditor, HeliosScope } from '../../../src/ui/index.js';
import { sampleNetwork } from './attribute-network.js';

/**
 * A stand-in for an engine: the sample network and a mappers behaviour that
 * keeps one config per channel and says when one changes.
 * @param {Record<string, object>} configs - Configs by `scope.channel`.
 * @returns {object}
 */
function sampleEngine(configs = {}) {
  const target = new EventTarget();
  const stored = new Map(Object.entries(configs));
  const mappers = {
    getChannelConfig: (scope, channel) => {
      const config = stored.get(`${scope}.${channel}`);
      return config ? { ...config } : null;
    },
    setChannelConfig: (scope, channel, config) => {
      stored.set(`${scope}.${channel}`, { ...config });
      target.dispatchEvent(new CustomEvent('change', { detail: { reason: 'channel', mode: scope, channel } }));
      return true;
    },
    on: (type, handler) => {
      target.addEventListener(type, handler);
      return () => target.removeEventListener(type, handler);
    },
  };
  return { network: sampleNetwork(), behavior: { mappers }, on: () => () => {} };
}

const editor = ({ el, settings }, props, configs) => el('div', null,
  el(HeliosScope, { helios: sampleEngine(configs), settings }, el(HeliosChannelEditor, props)));

/** Gallery entry of `HeliosChannelEditor`. */
export default {
  id: 'channel-editor',
  title: 'Channel editor',
  component: HeliosChannelEditor,
  width: 320,
  states: {
    fixed: { title: 'A fixed colour, with its alpha', build: (context) => editor(context, { scope: 'node', channel: 'color' }) },
    categories: {
      title: 'Colour by categories, with the palette and the assignments',
      build: (context) => editor(context, { scope: 'node', channel: 'color' }, {
        'node.color': { type: 'categorical', attributes: 'Field', domain: [0, 1, 2], range: ['#ef8fa7ff', '#ffaf64ff', '#bb9af7ff'], defaultValue: '#888888ff' },
      }),
    },
    scale: {
      title: 'Size by a scale: output range, data domain over the histogram, and the fold',
      build: (context) => editor(context, { scope: 'node', channel: 'size' }, {
        'node.size': { type: 'linear', attributes: 'Degree', domain: [1, 8], range: [2, 12], transformType: 'linear', transformPower: 1 },
      }),
    },
    colorScale: {
      title: 'A colour scale',
      build: (context) => editor(context, { scope: 'node', channel: 'color' }, {
        'node.color': { type: 'colormap', attributes: 'Rank', colormap: 'interpolateViridis', domain: [1, 6], transformType: 'linear', transformPower: 1, alpha: 1, clamp: true },
      }),
    },
    ranges: {
      title: 'Shape by ranges',
      build: (context) => editor(context, { scope: 'node', channel: 'shape' }, {
        'node.shape': { type: 'threshold', attributes: 'Degree', domain: [3, 6], range: ['circle', 'square', 'star'], defaultValue: 'circle' },
      }),
    },
    text: {
      title: 'A text attribute: "Create categories", and the reason it cannot be applied yet',
      build: (context) => editor(context, { scope: 'node', channel: 'color' }, {
        'node.color': { type: 'categorical', attributes: 'Topic', domain: ['Motifs'], range: ['#ff0000ff'], defaultValue: '#888888ff' },
      }),
    },
    manual: {
      title: 'Manual mode, with Revert and Apply',
      build: (context) => editor(context, { scope: 'edge', channel: 'width', apply: 'manual' }, {
        'edge.width': { type: 'constant', value: { source: 1, target: 4 } },
      }),
    },
    nodeSource: {
      title: 'An edge colour from the nodes, with its endpoints',
      build: (context) => editor(context, { scope: 'edge', channel: 'opacity' }, {
        'edge.opacity': { type: 'nodeAttribute', nodeAttribute: 'Degree', endpoints: 'source', attributes: ['@node.Degree'] },
      }),
    },
    custom: {
      title: 'A custom mapping, shown read only',
      build: (context) => editor(context, { scope: 'node', channel: 'size' }, {
        'node.size': { type: 'linear', attributes: 'Degree', scale: (value) => value * 2, meta: { name: 'Doubled', description: 'Twice the degree', source: 'lab notebook' } },
      }),
    },
    attribute: {
      title: 'The details of an attribute',
      build: (context) => editor(context, { scope: 'node', channel: 'size', attribute: 'Degree' }, {
        'node.size': { type: 'linear', attributes: 'Degree', domain: [1, 8], range: [2, 12], transformType: 'linear', transformPower: 1 },
      }),
    },
  },
};
