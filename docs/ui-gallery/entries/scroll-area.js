import { HeliosScrollArea } from '../../../src/ui/index.js';

const lines = (el, count, text = 'Setting') => Array.from({ length: count }, (_, index) => el('p', { text: `${text} ${index + 1}`, style: { margin: '0', padding: '6px 10px' } }));

const wide = (el) => el('div', { style: { inlineSize: '640px' } }, lines(el, 14, 'A line that is wider than the area, number'));

/** Gallery entry of `HeliosScrollArea`. */
export default {
  id: 'scroll-area',
  title: 'Scroll area',
  component: HeliosScrollArea,
  width: 280,
  states: {
    down: {
      title: 'More below',
      build: ({ el }) => el(HeliosScrollArea, { style: { blockSize: '180px' } }, lines(el, 16)),
    },
    fits: {
      title: 'Everything fits: no hint',
      build: ({ el }) => el(HeliosScrollArea, { style: { blockSize: '180px' } }, lines(el, 3)),
    },
    both: {
      title: 'Both axes',
      build: ({ el }) => el(HeliosScrollArea, { axes: 'both', style: { blockSize: '180px' } }, wide(el)),
    },
    inner: {
      title: 'A list inside, found by the scan',
      build: ({ el }) => el(HeliosScrollArea, { scan: true, style: { blockSize: '220px' } },
        lines(el, 2),
        el('div', { class: 'gallery-inner-list', style: { blockSize: '90px', overflow: 'auto', margin: '4px 10px', border: '1px solid currentColor' } }, lines(el, 9, 'Item')),
        lines(el, 6)),
    },
  },
};
