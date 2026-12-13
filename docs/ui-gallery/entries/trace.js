import { HeliosTrace } from '../../../src/ui/index.js';

// A quantity that cools: each reading is a little less than the one before.
const cooling = (start = 1, factor = 0.82) => {
  let value = start / factor;
  return () => { value *= factor; return value; };
};

const filled = (el, props, count = 14) => {
  const trace = el(HeliosTrace, props);
  for (let index = 1; index < count; index += 1) trace.sample();
  return trace;
};

/** Gallery entry of `HeliosTrace`. */
export default {
  id: 'trace',
  title: 'Trace',
  component: HeliosTrace,
  width: 220,
  states: {
    default: { title: 'A cooling quantity', build: ({ el }) => filled(el, { read: cooling(), paused: true }) },
    log: {
      title: 'Logarithmic, with fixed bounds and a format',
      build: ({ el }) => filled(el, { read: cooling(1, 0.6), scale: 'log', min: 0.001, max: 1, format: (value) => value.toFixed(4), paused: true }),
    },
    one: { title: 'One sample', build: ({ el }) => el(HeliosTrace, { read: () => 0.42, paused: true }) },
    empty: { title: 'Nothing to read', build: ({ el }) => el(HeliosTrace, {}) },
  },
};
