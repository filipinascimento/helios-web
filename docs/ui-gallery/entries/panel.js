import { HeliosPanel } from '../../../src/ui/index.js';

const number = (label, value = 0.5, max = 2) => ({ type: 'number', default: value, ui: { label, controller: 'slider', min: 0, max, step: 0.01 } });
const toggle = (label, value = false) => ({ type: 'boolean', default: value, ui: { label, controller: 'toggle' } });

const SETTINGS = {
  'demo.scene.background': { type: 'color', default: '#0d1117', ui: { label: 'Background', controller: 'color' } },
  'demo.scene.opacity': number('Background opacity', 1, 1),
  'demo.scene.diffuse': number('Diffuse', 0.8),
  'demo.scene.specular': number('Specular', 0.3),
  'demo.scene.shininess': number('Shininess', 1.2),
  'demo.scene.edgeWidth': number('Edge width', 1),
  'demo.scene.edgeOpacity': number('Edge opacity', 0.6, 1),
  'demo.scene.curved': toggle('Curved edges'),
  'demo.scene.fov': number('Field of view', 0.9),
  'demo.scene.orbit': toggle('Orbit'),
  'demo.scene.orbitSpeed': number('Orbit speed', 0.4),
  'demo.scene.supersampling': number('Supersampling', 1),
  'demo.scene.antialias': toggle('Antialiasing', true),
};

/** A panel as a host registers one: three tabs, a section, columns in a row dock. */
export const SCENE_PANEL = {
  id: 'demo.scene',
  name: 'Scene & effects',
  shortName: 'Scene',
  icon: 'scene',
  tabs: { canvas: 'Scene', camera: 'Camera', advanced: 'Rendering' },
  tabIcons: { canvas: 'scene-tab', camera: 'camera', advanced: 'rendering' },
  sections: { shading: { name: 'Shading', tab: 'canvas' } },
  columns: { canvas: true },
  render({ body, tab, ui }) {
    if (tab === 'canvas') {
      body.append(
        ui.group('Background', ui.setting('demo.scene.background'), ui.setting('demo.scene.opacity')),
        ui.part('shading', 'Shading', ui.setting('demo.scene.diffuse'), ui.setting('demo.scene.specular'), ui.setting('demo.scene.shininess')),
        ui.group('Edges', ui.setting('demo.scene.edgeWidth'), ui.setting('demo.scene.edgeOpacity'), ui.setting('demo.scene.curved')),
      );
    } else if (tab === 'camera') {
      body.append(ui.group('Camera', ui.setting('demo.scene.fov'), ui.setting('demo.scene.orbit'), ui.setting('demo.scene.orbitSpeed')));
    } else {
      body.append(ui.group('Quality', ui.setting('demo.scene.supersampling'), ui.setting('demo.scene.antialias')));
    }
  },
};

const LAYOUT_PANEL = {
  id: 'demo.layout',
  name: 'Layout',
  icon: 'layout-run',
  render({ body, ui }) {
    body.append(ui.group('Forces', ui.setting('demo.scene.diffuse'), ui.setting('demo.scene.specular')));
  },
};

const framed = (el, width, height, props, ...children) => el('div', { style: { inlineSize: `${width}px` } },
  el(HeliosPanel, { style: { blockSize: `${height}px` }, ...props }, ...children));

/** Gallery entry of `HeliosPanel`. */
export default {
  id: 'panel',
  title: 'Panel',
  component: HeliosPanel,
  width: 920,
  settings: SETTINGS,
  states: {
    side: {
      title: 'In a side dock: 322 wide, the tabs on their own line',
      build: ({ el }) => framed(el, 322, 330, { view: SCENE_PANEL, dock: 'right', movable: true }),
    },
    row: {
      title: 'In a row dock: one header line, the groups in columns',
      build: ({ el }) => framed(el, 900, 190, { view: SCENE_PANEL, dock: 'bottom', movable: true }),
    },
    single: {
      title: 'One view: no tabs',
      build: ({ el }) => framed(el, 322, 150, { view: LAYOUT_PANEL, dock: 'left', pinned: true }),
    },
    section: {
      title: 'A section as a panel of its own',
      build: ({ el }) => framed(el, 322, 150, { view: SCENE_PANEL, section: 'shading', dock: 'left', pinned: true }),
    },
    collapsed: {
      title: 'Collapsed: the header only',
      build: ({ el }) => framed(el, 322, 40, { view: SCENE_PANEL, collapsible: true, collapsed: true, closable: false, pinnable: false, arrangeable: false }),
    },
    host: {
      title: 'Content of the host, no view, no actions',
      build: ({ el }) => framed(el, 322, 110, { heading: 'Notes', icon: 'data', closable: false, pinnable: false, arrangeable: false },
        el('p', { text: 'A panel can hold any content a host gives it.', style: { margin: '6px 0' } })),
    },
  },
};
