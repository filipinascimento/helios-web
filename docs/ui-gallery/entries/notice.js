import { HeliosNotice } from '../../../src/ui/index.js';

// Written in the page, where each stays for the picture.
const notice = (el, text, props = {}) => el(HeliosNotice, { text, duration: 0, ...props });

/** Gallery entry of `HeliosNotice`. */
export default {
  id: 'notice',
  title: 'Notice',
  component: HeliosNotice,
  states: {
    info: { title: 'What just happened', build: ({ el }) => notice(el, 'Imported 3 attributes') },
    success: { title: 'Success', build: ({ el }) => notice(el, 'Saved', { kind: 'success' }) },
    warning: { title: 'Warning', build: ({ el }) => notice(el, 'The file has no positions: a layout was started', { kind: 'warning' }) },
    error: { title: 'An error', build: ({ el }) => notice(el, 'Could not read the file', { kind: 'error' }) },
    action: { title: 'With an action', build: ({ el }) => notice(el, 'Removed 12 nodes', { action: { label: 'Undo', run: () => {} } }) },
    long: {
      title: 'One line, cut when it is too long',
      build: ({ el }) => el('div', { style: { inlineSize: '260px' } }, notice(el, 'Close other Helios Studio tabs to update the workspace library.')),
    },
  },
};
