import { HeliosPanelHeader } from '../../../src/ui/index.js';
import { MAPPING_TABS } from './tab-bar.js';

const SCENE_TABS = [
  { id: 'canvas', label: 'Scene', icon: 'scene-tab' },
  { id: 'camera', label: 'Camera', icon: 'camera' },
  { id: 'advanced', label: 'Rendering', icon: 'rendering' },
];

/** The actions of a panel in a dock, named after the panel. */
export const actionsFor = (name, { pinned = false } = {}) => [
  { id: 'pin', icon: 'pin', label: `Keep ${name} open`, hint: pinned ? 'Unpin panel' : 'Keep panel open', pressed: pinned },
  { id: 'arrange', icon: 'more', label: `Arrange ${name}`, hint: 'Arrange panel' },
  { id: 'close', icon: 'close', label: `Close ${name}`, hint: 'Close' },
];

const framed = (el, width, props) => el('div', { style: { inlineSize: `${width}px` } }, el(HeliosPanelHeader, props));

/** Gallery entry of `HeliosPanelHeader`. */
export default {
  id: 'panel-header',
  title: 'Panel header',
  component: HeliosPanelHeader,
  states: {
    stacked: {
      title: 'Stacked: a side dock, 322 wide',
      build: ({ el }) => framed(el, 322, { heading: 'Scene & effects', icon: 'scene', tabs: SCENE_TABS, tab: 'canvas', actions: actionsFor('Scene & effects'), movable: true }),
    },
    inline: {
      title: 'Inline: a row dock',
      build: ({ el }) => framed(el, 900, { heading: 'Mapping & style', icon: 'mapping', tabs: MAPPING_TABS, tab: 'nodes', actions: actionsFor('Mapping & style'), inlineAllowed: true, movable: true }),
    },
    compact: {
      title: 'Narrow: the tabs show icons',
      build: ({ el }) => framed(el, 255, { heading: 'Mapping & style', icon: 'mapping', tabs: MAPPING_TABS, tab: 'edges', actions: actionsFor('Mapping & style', { pinned: true }), movable: true }),
    },
    single: {
      title: 'One view: no tabs',
      build: ({ el }) => framed(el, 322, { heading: 'Layout', icon: 'layout-run', actions: actionsFor('Layout') }),
    },
    long: {
      title: 'A long title is cut; the actions keep their size',
      build: ({ el }) => framed(el, 322, { heading: 'Betweenness centrality of the largest connected component', icon: 'analyze', actions: actionsFor('this panel') }),
    },
    tabs: {
      title: 'mode="tabs": only the tab bar',
      build: ({ el }) => framed(el, 322, { heading: 'Scene & effects', tabs: SCENE_TABS, tab: 'camera', mode: 'tabs' }),
    },
  },
};
