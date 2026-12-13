import { HeliosButton, HeliosMenu, OverlayLayer, provide } from '../../../src/ui/index.js';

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

// A menu written beside its anchor: open when the page is shown, and it stays for the picture.
const menuAt = (el, box, style, label, props) => {
  const button = el(HeliosButton, { text: label, style: { position: 'absolute', ...style } });
  box.append(button, el(HeliosMenu, { anchor: button, dismissal: 'manual', focusOnOpen: false, opened: true, ...props }));
};

export const DOCUMENT_ITEMS = [
  { id: 'rename', label: 'Rename…', icon: 'attributes', hint: 'F2' },
  { id: 'duplicate', label: 'Duplicate', icon: 'plus' },
  { id: 'export', label: 'Export', icon: 'export', items: [{ id: 'png', label: 'Picture…' }, { id: 'json', label: 'Workspace file…' }] },
  { type: 'separator' },
  { id: 'locked', label: 'Locked', icon: 'pin', disabled: true },
  { id: 'remove', label: 'Remove', danger: true },
];

/** Gallery entry of `HeliosMenu`. */
export default {
  id: 'menu',
  title: 'Menu',
  component: HeliosMenu,
  width: 920,
  states: {
    commands: {
      title: 'Commands: icons, a hint, a submenu, a separator, a disabled and a dangerous item',
      build: ({ el }) => desk(el, 250, (box) => {
        menuAt(el, box, { insetBlockStart: '14px', insetInlineStart: '16px' }, 'Document', { label: 'Document', items: DOCUMENT_ITEMS });
      }),
    },
    choices: {
      title: 'Choices: a radio group and check boxes under headings',
      build: ({ el }) => desk(el, 250, (box) => {
        menuAt(el, box, { insetBlockStart: '14px', insetInlineStart: '16px' }, 'View', {
          label: 'View',
          items: [
            { type: 'heading', label: 'Labels' },
            { id: 'all', label: 'All nodes', type: 'radio', group: 'labels' },
            { id: 'selected', label: 'Selected only', type: 'radio', group: 'labels', checked: true },
            { type: 'separator' },
            { type: 'heading', label: 'Show' },
            { id: 'legend', label: 'Legend', type: 'checkbox', checked: true, keepOpen: true },
            { id: 'density', label: 'Density', type: 'checkbox', keepOpen: true },
          ],
        });
      }),
    },
    row: {
      title: 'Items in a row beside a tool, and a list of links',
      build: ({ el }) => desk(el, 140, (box) => {
        menuAt(el, box, { insetBlockStart: '14px', insetInlineStart: '16px' }, 'Dimensions', {
          label: 'Dimensions',
          orientation: 'horizontal',
          placement: 'end',
          items: [{ id: '2d', label: '2D', type: 'radio', checked: true }, { id: '3d', label: '3D', type: 'radio' }],
        });
        menuAt(el, box, { insetBlockStart: '14px', insetInlineStart: '420px' }, 'Links', {
          label: 'Links',
          items: [{ label: 'Documentation', href: 'https://example.org/docs' }, { label: 'Source', href: 'https://example.org/source' }],
        });
      }),
    },
  },
};
