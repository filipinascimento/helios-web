import { HeliosTabBar } from '../../../src/ui/index.js';

export const MAPPING_TABS = [
  { id: 'nodes', label: 'Nodes', icon: 'nodes' },
  { id: 'edges', label: 'Edges', icon: 'edges' },
  { id: 'labels', label: 'Labels', icon: 'labels' },
  { id: 'density', label: 'Density', icon: 'density' },
  { id: 'legends', label: 'Legends', icon: 'legends' },
];

const SCENE_TABS = [
  { id: 'canvas', label: 'Scene', icon: 'scene-tab' },
  { id: 'camera', label: 'Camera', icon: 'camera' },
  { id: 'advanced', label: 'Rendering', icon: 'rendering' },
];

// The bar fits the width of what holds it.
const framed = (el, width, props) => el('div', { style: { inlineSize: `${width}px` } }, el(HeliosTabBar, props));

/** Gallery entry of `HeliosTabBar`. */
export default {
  id: 'tab-bar',
  title: 'Tab bar',
  component: HeliosTabBar,
  states: {
    labels: {
      title: 'Labels fit',
      build: ({ el }) => framed(el, 360, { label: 'Scene & effects', tabs: SCENE_TABS, value: 'camera' }),
    },
    icons: {
      title: 'Labels do not fit: icons, names in tooltips',
      build: ({ el }) => framed(el, 240, { label: 'Mapping & style', tabs: MAPPING_TABS, value: 'edges' }),
    },
    text: {
      title: 'Tabs without icons keep their labels and scroll',
      build: ({ el }) => framed(el, 240, {
        label: 'Reports',
        tabs: ['Quarterly summary', 'Regional breakdown', 'Annual comparison', 'Notes'].map((label, index) => ({ id: `t${index}`, label })),
      }),
    },
    states: {
      title: 'A disabled tab and a hidden one',
      build: ({ el }) => framed(el, 360, {
        label: 'Data',
        tabs: [
          { id: 'nodes', label: 'Nodes', icon: 'nodes' },
          { id: 'edges', label: 'Edges', icon: 'edges', disabled: true },
          { id: 'hidden', label: 'Hidden', icon: 'panel', hidden: true },
          { id: 'attributes', label: 'Attributes', icon: 'attributes' },
        ],
      }),
    },
    fixed: {
      title: 'display="icons"',
      build: ({ el }) => framed(el, 360, { label: 'Scene & effects', tabs: SCENE_TABS, display: 'icons' }),
    },
  },
};
