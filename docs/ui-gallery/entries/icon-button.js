import { HeliosIconButton } from '../../../src/ui/index.js';

/** Gallery entry of `HeliosIconButton`. */
export default {
  id: 'icon-button',
  title: 'Icon button',
  component: HeliosIconButton,
  states: {
    header: { title: 'Header', build: ({ el }) => el(HeliosIconButton, { icon: 'close', label: 'Close panel' }) },
    tool: { title: 'Tool', build: ({ el }) => el(HeliosIconButton, { icon: 'search', label: 'Find a node', size: 'tool' }) },
    text: { title: 'Text', build: ({ el }) => el(HeliosIconButton, { text: '3D', label: 'Switch to three dimensions', size: 'tool' }) },
    control: { title: 'Among controls', build: ({ el }) => el(HeliosIconButton, { icon: 'reheat', label: 'Reheat layout', size: 'control' }) },
    expanded: { title: 'Menu open', build: ({ el }) => el(HeliosIconButton, { icon: 'more', label: 'More actions', expanded: true }) },
    pressed: { title: 'Pressed', build: ({ el }) => el(HeliosIconButton, { icon: 'check', label: 'Keep selection', pressed: true }) },
    disabled: { title: 'Disabled', build: ({ el }) => el(HeliosIconButton, { icon: 'reset', label: 'Reset view', disabled: true }) },
  },
};
