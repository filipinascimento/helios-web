import { HeliosPanel, HeliosSheet } from '../../../src/ui/index.js';
import panelEntry, { SCENE_PANEL } from './panel.js';

// A box the size of a phone: a column with the graph above and the sheet at
// the end. It is a size container, as a workspace is, so the sheet's shares
// are shares of the box.
const phone = (el, props, height = 520) => el('div', {
  class: 'gallery-phone',
  style: {
    containerType: 'size',
    display: 'flex',
    flexDirection: 'column',
    inlineSize: '390px',
    blockSize: `${height}px`,
    overflow: 'hidden',
    border: '1px dashed var(--helios-ui-border)',
    borderRadius: '6px',
  },
},
el('div', { style: { flex: '1 1 auto', minBlockSize: '0' } }),
el(HeliosSheet, props, el(HeliosPanel, { view: SCENE_PANEL })));

/** Gallery entry of `HeliosSheet`. */
export default {
  id: 'sheet',
  title: 'Sheet',
  component: HeliosSheet,
  width: 420,
  settings: panelEntry.settings,
  states: {
    half: {
      title: 'Half: as tall as the content, up to 46% of the space',
      build: ({ el }) => phone(el, { size: 'half' }),
    },
    peek: {
      title: 'Peek: the title row',
      build: ({ el }) => phone(el, { size: 'peek' }, 200),
    },
    tall: {
      title: 'Tall: 76% of the space',
      build: ({ el }) => phone(el, { size: 'tall' }),
    },
    custom: {
      title: 'A dragged height',
      build: ({ el }) => phone(el, { size: 'custom', height: 300 }),
    },
  },
};
