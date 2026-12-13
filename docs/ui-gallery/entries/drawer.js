import { HeliosButton, HeliosDrawer, OverlayLayer, provide } from '../../../src/ui/index.js';

// A box with an overlay layer of its own, as a workspace has.
const desk = (el, height, fill) => {
  const box = el('div', {
    class: 'gallery-desk',
    style: { position: 'relative', blockSize: `${height}px`, overflow: 'hidden', border: '1px dashed var(--helios-ui-border)', borderRadius: '6px' },
  });
  provide(box, 'overlay', new OverlayLayer({ host: box }));
  fill(box);
  return box;
};

const row = (el, label, note) => el('div', {
  style: { display: 'flex', alignItems: 'center', gap: '8px', minBlockSize: '36px', padding: '0 6px', borderBlockStart: '1px solid var(--helios-ui-border)' },
}, el('span', { text: label, style: { flex: '1 1 auto' } }), note ? el('small', { text: note, style: { color: 'var(--helios-ui-muted)' } }) : null);

const group = (el, title, ...rows) => [
  el('p', { text: title, style: { margin: '8px 0 4px', color: 'var(--helios-ui-muted)', fontSize: '12px' } }),
  ...rows,
];

const drawer = (el, box, style, props, ...content) => {
  const trigger = el(HeliosButton, { text: 'Research topics', style: { position: 'absolute', ...style } });
  // Written beside its trigger: it opens when the page is shown, and stays for the picture.
  box.append(trigger, el(HeliosDrawer, { trigger, heading: 'Workspaces', dismissal: 'manual', focusOnOpen: false, opened: true, ...props }, ...content));
};

/** Gallery entry of `HeliosDrawer`. */
export default {
  id: 'drawer',
  title: 'Drawer',
  component: HeliosDrawer,
  width: 920,
  states: {
    beside: {
      title: 'Beside its trigger: a title that stays and a list',
      build: ({ el }) => desk(el, 300, (box) => {
        drawer(el, box, { insetBlockStart: '14px', insetInlineStart: '14px' }, {},
          ...group(el, 'On this device', row(el, 'Research topics', 'Current'), row(el, 'Character study')),
          ...group(el, 'Examples', row(el, 'Karate club'), row(el, 'Les Misérables')));
      }),
    },
    long: {
      title: 'A long list scrolls under the title; the drawer takes at most three quarters of the height',
      build: ({ el }) => desk(el, 300, (box) => {
        drawer(el, box, { insetBlockStart: '14px', insetInlineStart: '14px' }, {},
          ...group(el, 'Examples', ...Array.from({ length: 14 }, (_, index) => row(el, `Network ${index + 1}`))));
      }),
    },
    above: {
      title: 'Above its trigger, from the start edge: the place it takes in the phone layout',
      build: ({ el }) => desk(el, 300, (box) => {
        drawer(el, box, { insetBlockEnd: '12px', insetInlineStart: '40px' }, { placement: 'above' },
          ...group(el, 'On this device', row(el, 'Research topics', 'Current'), row(el, 'Character study')));
      }),
    },
  },
};
