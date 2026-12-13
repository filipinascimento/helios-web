import { HeliosDockChoices } from '../../../src/ui/index.js';

// The grid as it stands in the arrange dialog of a panel.
function choicesIn({ el }, props) {
  return el('div', { style: { inlineSize: '340px' } }, el(HeliosDockChoices, props));
}

/** Gallery entry of `HeliosDockChoices`. */
export default {
  id: 'dock-choices',
  title: 'Dock choices',
  component: HeliosDockChoices,
  width: 380,
  states: {
    default: {
      title: 'The five places, the panel is in the right dock',
      build: (context) => choicesIn(context, { value: 'right' }),
    },
    sides: {
      title: 'A layout without rows offers three places',
      build: (context) => choicesIn(context, { value: 'float', options: ['left', 'right', 'float'] }),
    },
    disabled: {
      title: 'Disabled',
      build: (context) => choicesIn(context, { value: 'left', disabled: true }),
    },
  },
};
