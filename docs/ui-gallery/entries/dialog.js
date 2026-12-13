import { HeliosButton, HeliosDialog, HeliosSetting } from '../../../src/ui/index.js';

const SETTINGS = {
  'demo.dialog.opacity': { type: 'number', default: 0.8, ui: { label: 'Opacity', controller: 'slider', min: 0, max: 1, step: 0.01 } },
  'demo.dialog.blend': { type: 'boolean', default: false, ui: { label: 'Blend nodes', controller: 'toggle' } },
};

// A button that opens a dialog and shows what it closed with.
const opener = (el, label, open) => {
  const result = el('output', { class: 'gallery-result' });
  const button = el(HeliosButton, {
    label,
    on: {
      click: async (event) => {
        const value = await open(event.currentTarget);
        result.textContent = JSON.stringify(value) ?? 'undefined';
      },
    },
  });
  return el('div', { style: { display: 'flex', gap: '10px', alignItems: 'center' } }, button, result);
};

const paragraphs = (el, count) => Array.from({ length: count }, (unused, index) => el('p', {
  text: `Paragraph ${index + 1}. A dialog scrolls inside: its title and its actions stay where they are while the content moves.`,
}));

/** Gallery entry of `HeliosDialog`. Each state is a button that opens the dialog. */
export default {
  id: 'dialog',
  title: 'Dialog',
  component: HeliosDialog,
  settings: SETTINGS,
  states: {
    confirm: {
      title: 'Confirmation',
      build: ({ el }) => opener(el, 'Restore defaults…', (scope) => HeliosDialog.confirm(scope, {
        heading: 'Restore defaults',
        message: 'Restore 12 settings in Shading to their defaults?',
        confirmLabel: 'Restore',
      })),
    },
    danger: {
      title: 'Confirmation that destroys',
      build: ({ el }) => opener(el, 'Delete workspace…', (scope) => HeliosDialog.confirm(scope, {
        heading: 'Delete workspace',
        message: 'Delete the workspace "Collaboration 2024"? This cannot be undone.',
        confirmLabel: 'Delete',
        danger: true,
      })),
    },
    prompt: {
      title: 'Prompt',
      build: ({ el }) => opener(el, 'Save selection…', (scope) => HeliosDialog.prompt(scope, {
        heading: 'Save selection',
        label: 'Name',
        value: 'Selection 1',
      })),
    },
    content: {
      title: 'Any content',
      build: ({ el }) => opener(el, 'Arrange…', (scope) => HeliosDialog.open(scope, {
        heading: 'Arrange Scene & effects',
        body: [el(HeliosSetting, { key: 'demo.dialog.opacity' }), el(HeliosSetting, { key: 'demo.dialog.blend' })],
        actions: [{ id: 'done', label: 'Done', variant: 'primary', value: 'done' }],
      }).closed),
    },
    tall: {
      title: 'Tall content',
      build: ({ el }) => opener(el, 'Read…', (scope) => HeliosDialog.open(scope, {
        heading: 'About this view',
        body: paragraphs(el, 40),
        actions: [{ id: 'close', label: 'Close', value: 'closed' }],
      }).closed),
    },
    required: {
      title: 'Not dismissible',
      build: ({ el }) => opener(el, 'Choose…', (scope) => HeliosDialog.open(scope, {
        heading: 'Unsaved changes',
        body: el('p', { text: 'Save the changes to "Collaboration 2024" before closing?' }),
        dismissible: false,
        actions: [
          { id: 'discard', label: 'Discard', variant: 'danger', value: 'discard' },
          { id: 'cancel', label: 'Cancel', value: 'cancel' },
          { id: 'save', label: 'Save', variant: 'primary', value: 'save', autofocus: true },
        ],
      }).closed),
    },
  },
};
