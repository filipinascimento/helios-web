import { HeliosDirectionGlobe, HeliosSetting, HeliosSettingGroup, HeliosVectorField, HeliosSettingRow } from '../../../src/ui/index.js';

const DIAGONAL = [1, 1, 1].map((part) => part / Math.sqrt(3));

const SETTINGS = {
  'demo.light': { type: 'array', default: DIAGONAL, ui: { label: 'Light from', controller: 'direction' } },
  'demo.light.representation': { type: 'string', default: 'xyz' },
  'demo.axis': { type: 'array', default: [0, 1, 0], ui: { label: 'Orbit axis', controller: 'direction' } },
};

// A camera turned a quarter about the vertical axis: the world's X axis points at the viewer.
const QUARTER_TURN = {
  toView: ([x, y, z]) => [-z, y, x],
  fromView: ([x, y, z]) => [z, y, -x],
};

/** Gallery entry of `HeliosDirectionGlobe`. */
export default {
  id: 'direction-globe',
  title: 'Direction globe',
  component: HeliosDirectionGlobe,
  width: 295,
  settings: SETTINGS,
  contract: {
    setting: { type: 'array', default: [0, 0, 1], ui: { label: 'Light from', controller: 'direction' } },
    build: ({ el }, props) => el(HeliosDirectionGlobe, { value: [0, 0, 1], ...props }),
    role: 'button',
    name: 'Set light source direction',
    keys: ['ArrowRight'],
    other: [1, 0, 0],
  },
  states: {
    default: { title: 'A light', build: ({ el }) => el(HeliosDirectionGlobe) },
    back: { title: 'A light behind the globe', build: ({ el }) => el(HeliosDirectionGlobe, { value: [0.5, 0.4, -0.77] }) },
    angles: { title: 'As azimuth and elevation', build: ({ el }) => el(HeliosDirectionGlobe, { value: [0.6, 0.3, 0.74], representation: 'angles' }) },
    axis: { title: 'A signed axis', build: ({ el }) => el(HeliosDirectionGlobe, { mode: 'axis', value: [0.6, 0, 0.8] }) },
    axisBack: { title: 'An axis that points away', build: ({ el }) => el(HeliosDirectionGlobe, { mode: 'axis', value: [0.5, 0.5, -0.707] }) },
    bound: {
      title: 'Bound to a key, in a group',
      build: ({ el }) => el(HeliosSettingGroup, { heading: 'Shading' },
        el(HeliosSetting, { key: 'demo.light' }),
        el(HeliosSettingRow, { label: 'Same key' }, el(HeliosVectorField, { key: 'demo.light', normalized: true }))),
    },
    basis: { title: 'A world axis seen by a turned camera', build: ({ el }) => el(HeliosDirectionGlobe, { mode: 'axis', value: [1, 0, 0], basis: QUARTER_TURN }) },
    disabled: { title: 'Disabled', build: ({ el }) => el(HeliosDirectionGlobe, { disabled: true }) },
  },
};
