import { HeliosHistogram, distribution } from '../../../src/ui/index.js';

// A skewed set of values, the same on every load: most nodes have a low degree.
function* skewed(count = 240) {
  let seed = 7;
  for (let index = 0; index < count; index += 1) {
    seed = (seed * 16807) % 2147483647;
    const unit = seed / 2147483647;
    yield Math.round(1 + 30 * unit ** 3);
  }
}

/** Gallery entry of `HeliosHistogram`. */
export default {
  id: 'histogram',
  title: 'Histogram',
  component: HeliosHistogram,
  width: 280,
  states: {
    default: { title: 'A skewed distribution', build: ({ el }) => el(HeliosHistogram, { summary: distribution(skewed) }) },
    equal: { title: 'All values equal: one bin', build: ({ el }) => el(HeliosHistogram, { summary: distribution([4, 4, 4]), caption: 'Clustering' }) },
    empty: { title: 'No finite values', build: ({ el }) => el(HeliosHistogram, { summary: distribution([Number.NaN]) }) },
    compact: {
      title: 'Compact, the backdrop of an interval',
      build: ({ el }) => el('div', { style: { blockSize: '28px' } }, el(HeliosHistogram, { summary: distribution(skewed), compact: true, 'aria-hidden': 'true' })),
    },
  },
};
