/**
 * The four built-in models of the "Generate network" dialog, and the spiral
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

// One model: its id, label, the library's generator, and its own parameter (the option of the generator it sets).
/* @__NO_SIDE_EFFECTS__ */
function model(id, label, labelKey, generator, parameter) {
  return normalizeGenerator({
    id,
    label,
    labelKey,
    parameters: [NODES, parameter, SEED],
    async generate(values) {
      const network = await generateNetwork(generator, {
        nodeCount: values.nodes,
        seed: values.seed,
        [parameter.key]: values[parameter.key],
      });
      return placeOnSpiral(network);
    },
  });
}

/**
 * The built-in models: Small world, Preferential attachment, Random geometric
 * and Waxman, in the order of the Model select.
 * @type {ReadonlyArray<Readonly<import('../../../core/generatorSpec.js').NetworkGenerator>>}
 */
export const BUILTIN_GENERATORS = Object.freeze([
  model('small-world', 'Small world', 'generator.smallWorld', 'WattsStrogatz', {
    key: 'rewiringProbability', label: 'Rewiring probability', labelKey: 'generator.rewiringProbability',
    type: 'number', initial: 0.1, min: 0, max: 1, step: 0.01,
  }),
  model('preferential-attachment', 'Preferential attachment', 'generator.preferentialAttachment', 'BarabasiAlbert', {
    key: 'edgesPerNewNode', label: 'Edges per new node', labelKey: 'generator.edgesPerNewNode',
    type: 'number', initial: 2, min: 1, max: 5, step: 1,
  }),
  model('random-geometric', 'Random geometric', 'generator.randomGeometric', 'RandomGeometric', {
    key: 'radius', label: 'Radius', labelKey: 'generator.radius', type: 'number', initial: 0.12, min: 0, max: 1, step: 0.01,
  }),
  model('waxman', 'Waxman', 'generator.waxman', 'Waxman', {
    key: 'alpha', label: 'Alpha', labelKey: 'generator.alpha', type: 'number', initial: 0.4, min: 0, max: 1, step: 0.01,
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
