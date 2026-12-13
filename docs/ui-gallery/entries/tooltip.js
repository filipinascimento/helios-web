import { HeliosTooltip, OverlayLayer, provide } from '../../../src/ui/index.js';

// A box with an overlay layer and a tooltip service of its own, as a workspace has.
const desk = (el, height, fill) => {
  const box = el('div', {
    class: 'gallery-desk',
    style: { position: 'relative', blockSize: `${height}px`, overflow: 'hidden', border: '1px dashed var(--helios-ui-border)', borderRadius: '6px' },
  });
  const layer = new OverlayLayer({ host: box });
  provide(box, 'overlay', layer);
  provide(box, 'tooltips', layer.tooltips);
  fill(box);
  return box;
};

// The tooltip is shown as soon as it is in the page, and stays for the picture.
const shown = (tooltip) => {
  const show = () => {
    if (tooltip.isConnected) tooltip.show();
    else requestAnimationFrame(show);
  };
  requestAnimationFrame(show);
  return tooltip;
};

const plain = { position: 'absolute', minBlockSize: '26px', padding: '0 8px' };

/** Gallery entry of `HeliosTooltip`. */
export default {
  id: 'tooltip',
  title: 'Tooltip',
  component: HeliosTooltip,
  width: 920,
  states: {
    name: {
      title: 'A name, below a control that shows only an icon',
      build: ({ el }) => desk(el, 90, (box) => {
        const button = el('button', { type: 'button', text: '⤢', style: { ...plain, insetBlockStart: '14px', insetInlineStart: '60px' } });
        box.append(button, shown(el(HeliosTooltip, { anchor: button, kind: 'name', text: 'Fit network' })));
      }),
    },
    hint: {
      title: 'A hint, above what it explains, at most 260 pixels wide',
      build: ({ el }) => desk(el, 110, (box) => {
        const label = el('span', { text: 'Edge opacity', tabIndex: 0, style: { position: 'absolute', insetBlockEnd: '14px', insetInlineStart: '60px' } });
        box.append(label, shown(el(HeliosTooltip, { anchor: label, text: 'How much of each edge shows. Lower values let dense regions read as a shade instead of a block of lines.' })));
      }),
    },
    edge: {
      title: 'Near the edge of its scope it stays inside',
      build: ({ el }) => desk(el, 90, (box) => {
        const button = el('button', { type: 'button', text: '↗', style: { ...plain, insetBlockStart: '14px', insetInlineEnd: '6px' } });
        box.append(button, shown(el(HeliosTooltip, { anchor: button, kind: 'name', text: 'Open in a new window' })));
      }),
    },
  },
};
