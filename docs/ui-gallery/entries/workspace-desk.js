import { HeliosWorkspace, UIRegistry, defaultRegistry } from '../../../src/ui/index.js';
import { SCENE_PANEL } from './panel.js';

const group = (ui, title, ...keys) => ui.group(title, ...keys.map((key) => ui.setting(key)));

/** Panels as a host registers them, for a workspace in the gallery. */
export const DESK_PANELS = [
  { ...SCENE_PANEL, id: 'scene' },
  {
    id: 'layout',
    name: 'Layout',
    icon: 'layout-run',
    render({ body, ui }) {
      body.append(group(ui, 'Forces', 'demo.scene.diffuse', 'demo.scene.specular'));
    },
  },
  {
    id: 'data',
    name: 'Network data',
    icon: 'data',
    width: 390,
    tabs: { nodes: 'Nodes', edges: 'Edges' },
    columns: { nodes: true },
    render({ body, tab, ui }) {
      if (tab === 'nodes') {
        body.append(
          group(ui, 'Size', 'demo.scene.edgeWidth', 'demo.scene.edgeOpacity'),
          group(ui, 'Shading', 'demo.scene.diffuse', 'demo.scene.specular', 'demo.scene.shininess'),
          group(ui, 'Camera', 'demo.scene.fov', 'demo.scene.orbitSpeed'),
        );
      } else {
        body.append(group(ui, 'Edges', 'demo.scene.edgeWidth', 'demo.scene.curved'));
      }
    },
  },
  {
    id: 'inspect',
    name: 'Inspect & select',
    icon: 'inspect',
    render({ body, ui }) {
      body.append(group(ui, 'Quality', 'demo.scene.supersampling', 'demo.scene.antialias'));
    },
  },
];

/**
 * A box with a workspace in it, as an application has one over its canvas.
 * @param {{ el: Function, settings: object, scope: HTMLElement }} context - What the gallery gives a state: its element helper, its settings store and its scope.
 * @param {(workspace: HeliosWorkspace) => void} arrange - Opens the panels to show.
 * @param {{ width?: number, height?: number, props?: object }} [options] - A box of 500 pixels or less in height is a phone to the workspace.
 * @returns {HTMLElement}
 */
export function desk({ el, settings, scope }, arrange, { width = 900, height = 540, props = {} } = {}) {
  const registry = new UIRegistry({ parent: defaultRegistry });
  for (const panel of DESK_PANELS) registry.panels.register(panel);
  // The workspace is a scope of its own: it takes the theme of the gallery, as the scope around it does.
  const workspace = el(HeliosWorkspace, { registry, settings, theme: scope?.theme || 'auto', ...props });
  const box = el('div', {
    class: 'gallery-desk',
    style: {
      position: 'relative',
      inlineSize: `${width}px`,
      blockSize: `${height}px`,
      overflow: 'hidden',
      border: '1px dashed var(--helios-ui-border)',
      borderRadius: '6px',
    },
  }, workspace);
  arrange(workspace);
  return box;
}
