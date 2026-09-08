const DIMENSIONS = Object.freeze({
  visibilityEvidence: Object.freeze([
    'constant',
    'bounded-overlap',
    'webgpu-existing-depth',
    'quarter-depth',
    'test-oracle',
  ]),
  slotDirection: Object.freeze([
    'baseline',
    'screen-radial',
    'projected-world-radial',
    'projected-sector',
  ]),
  eligibilityClock: Object.freeze([
    'per-identity',
    'baseline',
    'continuous-service',
  ]),
  retentionLiveness: Object.freeze([
    'time-coherent',
    'material-only',
    'forced-max-stick',
  ]),
  cpuPlanning: Object.freeze([
    'baseline-sync',
    'lower-exact-cutoff',
    'resumable-exact',
  ]),
  placementGeometry: Object.freeze([
    'baseline',
    'unified-gap',
    'unified-gap-and-spring',
  ]),
  pathCoherence: Object.freeze([
    'off',
    'diagnostic',
    'bounded-orbit-distance-guard',
  ]),
  semanticLod: Object.freeze([
    'off',
    'representative-category',
    'hierarchy',
  ]),
});

const DEFAULTS = Object.freeze(Object.fromEntries(
  Object.entries(DIMENSIONS).map(([key, values]) => [key, values[0]]),
));

function normalizedValue(key, value) {
  const values = DIMENSIONS[key];
  const normalized = String(value ?? DEFAULTS[key]).trim().toLowerCase();
  if (!values.includes(normalized)) {
    throw new RangeError(`Unsupported label experiment ${key}: ${String(value)}`);
  }
  return normalized;
}

/**
 * Test/demo-only experiment modes. This configuration is deliberately kept
 * outside LabelsBehavior state so it is neither public API nor persisted UI
 * state. Production construction uses the frozen baseline object.
 */
export function resolveLabelExperimentConfig(input = null) {
  if (input == null) return DEFAULTS;
  if (typeof input !== 'object' || Array.isArray(input)) {
    throw new TypeError('Label experiment configuration must be an object');
  }
  const unknown = Object.keys(input).filter((key) => !Object.hasOwn(DIMENSIONS, key));
  if (unknown.length) {
    throw new RangeError(`Unknown label experiment dimensions: ${unknown.sort().join(', ')}`);
  }
  const result = {};
  for (const key of Object.keys(DIMENSIONS)) result[key] = normalizedValue(key, input[key]);
  return Object.freeze(result);
}

export function labelExperimentDimensions() {
  return Object.freeze(Object.fromEntries(
    Object.entries(DIMENSIONS).map(([key, values]) => [key, Object.freeze([...values])]),
  ));
}

export function isBaselineLabelExperiment(config = DEFAULTS) {
  return Object.keys(DEFAULTS).every((key) => config?.[key] === DEFAULTS[key]);
}

export const BASELINE_LABEL_EXPERIMENTS = DEFAULTS;
