/**
 * The state entries of a Helios instance, each with the control its entry
 * asks for: a settings view over `helios.states`, drawn from the entries and
 * nothing else. Used by the gallery's states page and by the test fixture.
 */
import HeliosNetwork, { AttributeType } from 'helios-network';
import { Helios } from '../../src/index.js';
import * as lib from '../../src/ui/index.js';
import { colormaps } from '../../src/colors/colormaps.js';

lib.registerPalettes(colormaps);

export { lib, AttributeType };

/**
 * A small network and a Helios instance that draws it, with no interface of
 * its own.
 * @param {HTMLElement} container - Where the canvas goes.
 * @param {{ renderer?: 'webgl' | 'webgpu' | null, mode?: '2d' | '3d', options?: object }} [options] - `options`: more options of the Helios constructor.
 * @returns {Promise<object>} The Helios instance, ready.
 */
export async function createHelios(container, { renderer = null, mode = '2d', options = {} } = {}) {
  const network = await HeliosNetwork.create({ directed: false, initialNodes: 0 });
  network.defineNodeAttribute('_helios_visuals_position', AttributeType.Float, 3);
  const nodes = network.addNodes(12);
  // Allocate first, view second: the buffer is read only inside the access block.
  network.withBufferAccess(() => {
    const position = network.getNodeAttributeBuffer('_helios_visuals_position').view;
    nodes.forEach((id, index) => {
      const angle = (index / nodes.length) * Math.PI * 2;
      position[id * 3] = Math.cos(angle) * 60;
      position[id * 3 + 1] = Math.sin(angle) * 60;
      position[id * 3 + 2] = 0;
    });
  });
  // A ring. `nodes` is a typed array: its own `map` would turn each pair into a number.
  network.addEdges(Array.from(nodes, (id, index) => [id, nodes[(index + 1) % nodes.length]]));
  const helios = new Helios(network, {
    container,
    layout: { type: 'static', options: { bounds: [-100, -100, 100, 100] } },
    mode,
    renderer,
    // The pages of the gallery mount their own parts over the instance; the engine builds no interface of its own.
    ui: false,
    ...options,
  });
  await helios.ready;
  return helios;
}

/**
 * The entries of a store that take a control, by the part of the key before
 * its last segment.
 * @param {object} settings - A settings store.
 * @param {object} registry - The registry that holds the control kinds.
 * @returns {Map<string, Array<{ key: string, kind: string, entry: object }>>}
 */
export function controlledEntries(settings, registry = lib.defaultRegistry) {
  const groups = new Map();
  for (const [key, entry] of settings.entries()) {
    const kind = lib.resolveControlKind(entry, (name) => registry.controls.has(name));
    if (kind === 'none') continue;
    const prefix = key.includes('.') ? key.slice(0, key.lastIndexOf('.')) : key;
    if (!groups.has(prefix)) groups.set(prefix, []);
    groups.get(prefix).push({ key, kind, entry });
  }
  return groups;
}

/**
 * The schema of a settings view that shows every entry with a control: one
 * section for each group of keys.
 * @param {object} settings
 * @param {object} [registry]
 * @returns {{ id: string, sections: object[] }}
 */
export function statesSchema(settings, registry) {
  const sections = [];
  for (const [prefix, list] of controlledEntries(settings, registry)) {
    sections.push({ id: prefix, title: prefix, items: list.map((item) => item.key) });
  }
  return { id: 'gallery.states', sections };
}

/**
 * Mounts the settings view of a Helios instance inside a `<helios-scope>`.
 * @param {HTMLElement} container
 * @param {object} helios
 * @param {{ theme?: string, dir?: 'ltr' | 'rtl', width?: number }} [options]
 * @returns {{ scope: HTMLElement, view: HTMLElement, settings: object, schema: object }}
 */
export function mountStates(container, helios, { theme = 'dark', dir = 'ltr', width = 320 } = {}) {
  lib.defineHeliosUI();
  const settings = new lib.HeliosStatesStore(helios.states);
  const scope = new lib.HeliosScope();
  scope.settings = settings;
  scope.theme = theme;
  scope.dir = dir;
  const schema = statesSchema(settings);
  const view = lib.createElement(document, lib.HeliosSettingsView, { schema });
  const frame = document.createElement('div');
  frame.className = 'gallery-frame';
  frame.style.inlineSize = `${width}px`;
  frame.append(view);
  scope.append(frame);
  container.append(scope);
  return { scope, view, settings, schema };
}
