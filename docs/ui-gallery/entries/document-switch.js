import { HeliosDocumentSwitch, OverlayLayer, provide } from '../../../src/ui/index.js';
import { sampleDocuments } from './document-list.js';

/** Gallery entry of `HeliosDocumentSwitch`. */
export default {
  id: 'document-switch',
  title: 'Workspace switch',
  component: HeliosDocumentSwitch,
  width: 200,
  states: {
    default: {
      title: 'The glyph, the name of the current document and the arrow; pressing it opens the list of workspaces',
      build: ({ el }) => {
        // A box with an overlay layer of its own, as a workspace has, for the drawer.
        const box = el('div', { style: { position: 'relative', minBlockSize: '44px' } });
        provide(box, 'overlay', new OverlayLayer({ host: box }));
        box.append(el(HeliosDocumentSwitch, { documents: sampleDocuments() }));
        return box;
      },
    },
    narrow: {
      title: 'A long name is cut with an ellipsis',
      build: ({ el }) => el('div', { style: { inlineSize: '130px' } }, el(HeliosDocumentSwitch, { documents: sampleDocuments() })),
    },
  },
};
