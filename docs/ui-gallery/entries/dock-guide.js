import { HeliosDockGuide } from '../../../src/ui/index.js';

// The guide as it lies over a workspace while a panel is dragged.
function guideIn({ el }, show) {
  const guide = el(HeliosDockGuide, { graphLeft: 64 });
  const box = el('div', {
    class: 'gallery-desk',
    style: {
      position: 'relative',
      inlineSize: '760px',
      blockSize: '380px',
      overflow: 'hidden',
      border: '1px dashed var(--helios-ui-border)',
      borderRadius: '6px',
    },
  }, guide);
  show(guide);
  return box;
}

/** Gallery entry of `HeliosDockGuide`. */
export default {
  id: 'dock-guide',
  title: 'Dock guide',
  component: HeliosDockGuide,
  width: 800,
  states: {
    float: {
      title: 'No target: the four docks are named, and the panel would float',
      build: (context) => guideIn(context, (guide) => {
        guide.showHint(guide.labelOf(''), 330, 190);
      }),
    },
    empty: {
      title: 'An empty dock is the target: the room the panel will take',
      build: (context) => guideIn(context, (guide) => {
        guide.target = 'right';
        guide.showPreview({ left: 760 - 300, top: 0, width: 300, height: 240 }, 'panel');
        guide.showHint(guide.labelOf('right'), 760 - 300 + 12, 7);
      }),
    },
    seam: {
      title: 'A dock with panels is the target: a bar at the seam the panel is inserted at',
      build: (context) => guideIn(context, (guide) => {
        guide.target = 'bottom';
        guide.showPreview({ left: 380, top: 380 - 130, width: 4, height: 130 }, 'bar');
        guide.showHint(guide.labelOf('bottom'), 392, 380 - 130 + 7);
      }),
    },
  },
};
