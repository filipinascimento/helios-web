import { HeliosSettingNote } from '../../../src/ui/index.js';

/** Gallery entry of `HeliosSettingNote`. */
export default {
  id: 'setting-note',
  title: 'Setting note',
  component: HeliosSettingNote,
  width: 295,
  states: {
    default: { title: 'A note', build: ({ el }) => el(HeliosSettingNote, { text: 'Shading needs a 3D view.' }) },
    long: {
      title: 'A long note wraps',
      build: ({ el }) => el(HeliosSettingNote, { text: 'Ambient occlusion darkens the places where nodes and edges are close together. It costs one more pass per frame.' }),
    },
    content: { title: 'Own content', build: ({ el }) => el(HeliosSettingNote, {}, 'See ', el('strong', { text: 'Scene' }), ' for the lights.') },
  },
};
