import { HeliosPanel, HeliosWindow, OverlayLayer, provide } from '../../../src/ui/index.js';
import panelEntry, { SCENE_PANEL } from './panel.js';

// A box that is the space its windows float in: it has an overlay layer of
// its own, as a workspace has. Without one, windows float over the page.
const desk = (el, height, fill) => {
  const box = el('div', {
    class: 'gallery-desk',
    style: { position: 'relative', blockSize: `${height}px`, overflow: 'hidden', border: '1px dashed var(--helios-ui-border)', borderRadius: '6px' },
  });
  provide(box, 'overlay', new OverlayLayer({ host: box }));
  fill(box);
  return box;
};

const notes = (el, count = 2) => Array.from({ length: count }, (unused, index) => el('p', {
  text: index === 0 ? 'A window holds any content a host gives it.' : `Line ${index + 1}. The content scrolls when the window is shorter than it.`,
  style: { margin: '0 0 8px' },
}));

/** Gallery entry of `HeliosWindow`. */
export default {
  id: 'window',
  title: 'Window',
  component: HeliosWindow,
  width: 920,
  settings: panelEntry.settings,
  states: {
    host: {
      title: 'Content of a host: a title bar that moves it, a close button, a grip',
      build: ({ el }) => desk(el, 260, (box) => {
        HeliosWindow.open(box, el('div', null, ...notes(el)), { heading: 'Notes', icon: 'data', x: 24, y: 24, width: 300 });
      }),
    },
    panel: {
      title: 'A panel inside: the panel header is the title bar',
      build: ({ el }) => desk(el, 430, (box) => {
        HeliosWindow.open(box, el(HeliosPanel, { view: SCENE_PANEL }), { x: 24, y: 20 });
      }),
    },
    sized: {
      title: 'A chosen height: the content scrolls',
      build: ({ el }) => desk(el, 300, (box) => {
        HeliosWindow.open(box, el(HeliosPanel, { view: SCENE_PANEL, pinned: true }), { x: 24, y: 20, width: 340, height: 230 });
        HeliosWindow.open(box, el('div', null, ...notes(el, 9)), { heading: 'Log', x: 420, y: 20, width: 280, height: 180 });
      }),
    },
    cascade: {
      title: 'Opened without a position: each a step from the last, the newest on top',
      build: ({ el }) => desk(el, 300, (box) => {
        for (const heading of ['First', 'Second', 'Third']) {
          HeliosWindow.open(box, el('div', null, ...notes(el)), { heading, width: 260 });
        }
      }),
    },
  },
};
