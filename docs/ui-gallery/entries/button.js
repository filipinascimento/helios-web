import { HeliosButton } from '../../../src/ui/index.js';

/** Gallery entry of `HeliosButton`. */
export default {
  id: 'button',
  title: 'Button',
  component: HeliosButton,
  states: {
    default: { title: 'Default', build: ({ el }) => el(HeliosButton, { label: 'Run layout' }) },
    primary: { title: 'Primary', build: ({ el }) => el(HeliosButton, { label: 'Run force layout', icon: 'layout-run', variant: 'primary' }) },
    quiet: { title: 'Quiet', build: ({ el }) => el(HeliosButton, { label: 'Cancel', variant: 'quiet' }) },
    danger: { title: 'Danger', build: ({ el }) => el(HeliosButton, { label: 'Delete selection', variant: 'danger' }) },
    toggle: { title: 'Toggle', build: ({ el }) => el(HeliosButton, { label: 'Pin', pressed: false }) },
    pressed: { title: 'Pressed', build: ({ el }) => el(HeliosButton, { label: 'Pin', pressed: true }) },
    disabled: { title: 'Disabled', build: ({ el }) => el(HeliosButton, { label: 'Run layout', disabled: true }) },
    busy: { title: 'Busy', build: ({ el }) => el(HeliosButton, { label: 'Exporting', busy: true }) },
    content: { title: 'Own content', build: ({ el }) => el(HeliosButton, {}, 'Save ', el('strong', { text: 'now' })) },
    row: {
      title: 'Rows of a list: the text at the start, the caption at the end',
      build: ({ el }) => el('div', { style: { inlineSize: '330px' } },
        el(HeliosButton, { variant: 'row', label: 'Inspect data', caption: 'Table and inspector' }),
        el(HeliosButton, { variant: 'row', label: 'Reset arrangement', caption: 'Restore the default panel positions and widths' }),
        el(HeliosButton, { variant: 'row', label: 'Undo arrangement' }),
        el(HeliosButton, { variant: 'row', label: 'Shading', caption: 'Open', disabled: true })),
    },
  },
};
