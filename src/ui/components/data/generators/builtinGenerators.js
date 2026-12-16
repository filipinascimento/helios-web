/**
 * The built-in models of the "Generate network" dialog, and the spiral
 * that gives a new network its start positions.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 8
 * ("Generate network"). Mockup: `generator` and `position`, `import.js` 14 to 100.
 */
import { normalizeGenerator } from '../../../core/generatorSpec.js';
import { attributeTypeCode, generateNetwork } from '../attributes.js';

/** The node attribute the engine draws a node at. */
export const POSITION_ATTRIBUTE = '_helios_visuals_position';

/** The angle between two nodes of the start spiral, in radians (the golden angle). */
export const SPIRAL_ANGLE = 2.39996323;

/** The radius of node `i` of the start spiral is this times the square root of `i`. */
export const SPIRAL_SPACING = 22;

const NODES_MIN = 6;
const NODES_MAX = 10000;

/** The fewest and the most nodes a built-in model makes. */
export const GENERATOR_NODE_RANGE = Object.freeze({ min: NODES_MIN, max: NODES_MAX });

const NODES = /* @__PURE__ */ Object.freeze({
  key: 'nodes', label: 'Nodes', labelKey: 'generator.nodes', type: 'number', initial: 120,
  min: NODES_MIN, max: NODES_MAX, step: 1, rangeKey: 'generator.nodes.range',
});

const SEED = Object.freeze({ key: 'seed', label: 'Seed', labelKey: 'generator.seed', type: 'number', initial: 1, min: 0, max: 4294967295, step: 1 });

function number(key, label, initial, min, max, step = 1) {
  return { key, label, labelKey: `generator.${key}`, type: 'number', initial, min, max, step };
}

// The registry uses "nodes", the network library "nodeCount".
function networkOptions({ nodes, ...params }) {
  return { nodeCount: nodes, ...params };
}

function blockOptions({ nodes, blocks, within, between, seed }) {
  const blockSizes = Array.from({ length: blocks }, (_, i) => Math.floor(nodes / blocks) + Number(i < nodes % blocks));
  const probabilities = blockSizes.map((_, i) => blockSizes.map((_, j) => i === j ? within : between));
  return { blockSizes, probabilities, seed };
}

/* @__NO_SIDE_EFFECTS__ */
function model(id, label, labelKey, generator, parameters, options = networkOptions) {
  return normalizeGenerator({
    id,
    label,
    labelKey,
    parameters,
    async generate(values, context) {
      const network = await generateNetwork(generator, options(values, context));
      return placeOnSpiral(network);
    },
  });
}

/**
 * The built-in models in the order of the Model select.
 * @type {ReadonlyArray<Readonly<import('../../../core/generatorSpec.js').NetworkGenerator>>}
 */
export const BUILTIN_GENERATORS = Object.freeze([
  model('small-world', 'Small world', 'generator.smallWorld', 'WattsStrogatz', [
    NODES, number('rewiringProbability', 'Rewiring probability', 0.1, 0, 1, 0.01),
    number('neighborLevel', 'Neighbors per side', 2, 1, 3), SEED,
  ]),
  model('preferential-attachment', 'Preferential attachment', 'generator.preferentialAttachment', 'BarabasiAlbert', [
    NODES, number('edgesPerNewNode', 'Edges per new node', 2, 1, 5), SEED,
  ]),
  model('random-geometric', 'Random geometric', 'generator.randomGeometric', 'RandomGeometric', [
    NODES, number('radius', 'Radius', 0.12, 0, 1, 0.01), SEED,
  ]),
  model('waxman', 'Waxman', 'generator.waxman', 'Waxman', [
    NODES, number('alpha', 'Alpha', 0.4, 0.01, 1, 0.01), number('beta', 'Beta', 0.2, 0, 1, 0.01), SEED,
  ]),
  model('lattice', '2D lattice', 'generator.lattice', 'Lattice2D', [
    number('rows', 'Rows', 10, 2, 100), number('columns', 'Columns', 12, 2, 100),
    { key: 'periodic', label: 'Wrap edges', labelKey: 'generator.periodic', type: 'toggle', initial: false },
  ], (values) => values),
  model('block', 'Stochastic block', 'generator.block', 'StochasticBlockModel', [
    NODES, number('blocks', 'Groups', 3, 2, 6), number('within', 'Within groups', 0.18, 0, 1, 0.01),
    number('between', 'Between groups', 0.01, 0, 1, 0.001), SEED,
  ], blockOptions),
  model('configuration', 'Configuration model', 'generator.configuration', 'ConfigurationModel', [
    NODES, number('degree', 'Degree', 4, 1, 20), SEED,
  ], ({ nodes, degree, seed }, { t }) => {
    if (nodes * degree % 2) throw new Error(t('generator.odd'));
    return { degrees: new Uint32Array(nodes).fill(degree), allowSelfLoops: true, allowMultiEdges: true, seed };
  }),
]);

/**
 * Registers the built-in models in a registry's `generators` collection.
 * A model whose id is already there is kept.
 *
 * @public
 * @param {import('../../../core/registry.js').UIRegistry} registry
 * @returns {import('../../../core/registry.js').UIRegistry} The registry.
 * @example
 * registerBuiltinGenerators(ui.registry);
 */
export function registerBuiltinGenerators(registry) {
  const collection = registry?.generators;
  if (!collection) throw new TypeError('Helios UI: registerBuiltinGenerators needs a registry with a generators collection.');
  for (const generator of BUILTIN_GENERATORS) {
    if (!collection.has(generator.id)) collection.register(generator);
  }
  return registry;
}

/**
 * Gives the nodes of a network start positions on a spiral: the node of
 * ordinal `i` lies at the angle `i × 2.39996323` and the radius `22 × √i`,
 * at depth 0. The position attribute is defined first, then written in one
 * buffer session.
 *
 * @public
 * @param {object} network - A `helios-network` instance.
 * @returns {object} The same network.
 */
export function placeOnSpiral(network) {
  if (!network?.nodeCount) return network;
  // Allocate first, view second.
  if (!network.hasNodeAttribute(POSITION_ATTRIBUTE)) network.defineNodeAttribute(POSITION_ATTRIBUTE, attributeTypeCode('Float'), 3);
  network.withBufferAccess(() => {
    const ids = network.nodeIndices;
    const { view, bumpVersion } = network.getNodeAttributeBuffer(POSITION_ATTRIBUTE);
    for (let i = 0; i < ids.length; i += 1) {
      const angle = i * SPIRAL_ANGLE;
      const radius = SPIRAL_SPACING * Math.sqrt(i);
      const offset = ids[i] * 3;
      view[offset] = radius * Math.cos(angle);
      view[offset + 1] = radius * Math.sin(angle);
      view[offset + 2] = 0;
    }
    bumpVersion?.();
  }, { nodeIndices: true });
  return network;
}
