import { HeliosMenuItem } from '../../../src/ui/index.js';

const list = (el, ...items) => el('div', {
  role: 'menu',
  'aria-label': 'Items',
  style: { display: 'flex', flexDirection: 'column', inlineSize: '220px', padding: '4px', border: '1px solid var(--helios-ui-border)', borderRadius: '7px' },
}, ...items);

/** Gallery entry of `HeliosMenuItem`. */
export default {
  id: 'menu-item',
  title: 'Menu item',
  component: HeliosMenuItem,
  width: 300,
  states: {
    kinds: {
      title: 'The kinds of item',
      build: ({ el }) => list(el,
        el(HeliosMenuItem, { label: 'Rename…', icon: 'attributes', hint: 'F2' }),
        el(HeliosMenuItem, { label: 'Export', icon: 'export', items: [{ label: 'Picture…' }] }),
        el(HeliosMenuItem, { type: 'separator' }),
        el(HeliosMenuItem, { type: 'heading', label: 'Labels' }),
        el(HeliosMenuItem, { type: 'radio', label: 'All nodes' }),
        el(HeliosMenuItem, { type: 'radio', label: 'Selected only', checked: true }),
        el(HeliosMenuItem, { type: 'checkbox', label: 'Legend', checked: true }),
        el(HeliosMenuItem, { type: 'link', label: 'Documentation', href: 'https://example.org/docs' }),
        el(HeliosMenuItem, { label: 'Locked', icon: 'pin', disabled: true }),
        el(HeliosMenuItem, { label: 'Remove', danger: true })),
    },
  },
};
