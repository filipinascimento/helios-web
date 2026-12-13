import { HeliosButton, HeliosPopover, OverlayLayer, provide } from '../../../src/ui/index.js';

// A box with an overlay layer of its own, as a workspace has: the popover is
// placed in it and kept inside it.
const desk = (el, height, fill) => {
  const box = el('div', {
    class: 'gallery-desk',
    style: { position: 'relative', blockSize: `${height}px`, overflow: 'hidden', border: '1px dashed var(--helios-ui-border)', borderRadius: '6px' },
  });
  provide(box, 'overlay', new OverlayLayer({ host: box }));
  fill(box);
  return box;
};

const anchored = (el, box, style, label, props, ...content) => {
  const button = el(HeliosButton, { text: label, style: { position: 'absolute', ...style } });
  // A popover written beside its anchor: it opens when the page is shown, and stays for the picture.
  const popover = el(HeliosPopover, { anchor: button, dismissal: 'manual', focusOnOpen: false, opened: true, ...props }, ...content);
  box.append(button, popover);
};

const text = (el, value) => el('p', { text: value, style: { margin: '0', maxInlineSize: '220px' } });

/** Gallery entry of `HeliosPopover`. */
export default {
  id: 'popover',
  title: 'Popover',
  component: HeliosPopover,
  width: 920,
  states: {
    below: {
      title: 'Below its anchor, from the start edge',
      build: ({ el }) => desk(el, 150, (box) => {
        anchored(el, box, { insetBlockStart: '16px', insetInlineStart: '16px' }, 'Anchor', { heading: 'Note' }, text(el, 'A small surface that belongs to an element.'));
      }),
    },
    flipped: {
      title: 'No room below: it opens above. No room at the end: it stays inside',
      build: ({ el }) => desk(el, 150, (box) => {
        anchored(el, box, { insetBlockEnd: '12px', insetInlineEnd: '12px' }, 'Near the corner', { heading: 'Note', placement: 'bottom-end' }, text(el, 'Flipped to the side that has room.'));
      }),
    },
    side: {
      title: 'Beside its anchor, and as wide as it',
      build: ({ el }) => desk(el, 150, (box) => {
        anchored(el, box, { insetBlockStart: '16px', insetInlineStart: '16px' }, 'To the end', { placement: 'end' }, text(el, 'placement="end"'));
        anchored(el, box, { insetBlockStart: '16px', insetInlineStart: '460px', inlineSize: '260px' }, 'A field that opens a list', { matchWidth: true }, text(el, 'match-width'));
      }),
    },
  },
};
