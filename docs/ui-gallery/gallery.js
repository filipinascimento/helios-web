/**
 * Mounts gallery entries. Used by the gallery page and by the test fixture.
 */
import * as lib from '../../src/ui/index.js';
import { colormaps } from '../../src/colors/colormaps.js';
import { entries, entryById } from './entries/index.js';

// The interface holds no palette of its own: the page gives it the engine's.
lib.registerPalettes(colormaps);

export { lib, entries, entryById };

function makeScope({ settings, theme, size, dir, density }) {
  const scope = new lib.HeliosScope();
  scope.settings = settings;
  scope.theme = theme;
  scope.dir = dir;
  if (size === 'touch') scope.setAttribute('data-touch', '');
  if (density) scope.setAttribute('data-density', density);
  return scope;
}

// A control that fills its container is shown in a frame of the entry's width.
function frame(element, width) {
  if (!width) return element;
  const box = document.createElement('div');
  box.className = 'gallery-frame';
  box.style.inlineSize = `${width}px`;
  box.append(element);
  return box;
}

const el = (tag, props, ...children) => lib.createElement(document, tag, props, children);

/**
 * Mounts one state of one entry inside a `<helios-scope>`.
 * @param {HTMLElement} container
 * @param {string} entryId
 * @param {string} stateId
 * @param {{ theme?: string, size?: 'pointer' | 'touch', dir?: 'ltr' | 'rtl', density?: string }} [options]
 * @returns {{ scope: HTMLElement, element: HTMLElement, settings: object, entry: object }}
 */
export function mountState(container, entryId, stateId, { theme = 'dark', size = 'pointer', dir = 'ltr', density = '' } = {}) {
  const entry = entryById.get(entryId);
  if (!entry) throw new Error(`The gallery has no entry "${entryId}".`);
  const state = entry.states[stateId];
  if (!state) throw new Error(`The gallery entry "${entryId}" has no state "${stateId}".`);
  lib.defineHeliosUI();
  const settings = new lib.MemorySettings(entry.settings ?? {});
  const scope = makeScope({ settings, theme, size, dir, density });
  const element = state.build({ el, settings, lib, scope });
  scope.append(frame(element, state.width ?? entry.width));
  container.append(scope);
  return { scope, element, settings, entry };
}

/** The key the shared control checks bind a control to. */
export const CONTRACT_KEY = 'demo.contract';

/**
 * Mounts the control an entry declares for the shared control checks
 * (docs/ui/spec/03_controls.md, section 17).
 * @param {HTMLElement} container
 * @param {string} entryId
 * @param {{ bound?: boolean, shadow?: boolean, size?: 'pointer' | 'touch', props?: object }} [options] - `bound` binds the control to `CONTRACT_KEY`; `shadow` mounts it inside a shadow root.
 * @returns {{ scope: HTMLElement, element: HTMLElement, settings: object, entry: object, root: ShadowRoot | null }}
 */
export function mountContract(container, entryId, { bound = false, shadow = false, size = 'pointer', props = {} } = {}) {
  const entry = entryById.get(entryId);
  if (!entry?.contract) throw new Error(`The gallery entry "${entryId}" declares no contract.`);
  lib.defineHeliosUI();
  const settings = new lib.MemorySettings({ [CONTRACT_KEY]: entry.contract.setting });
  const scope = makeScope({ settings, theme: 'dark', size, dir: 'ltr', density: '' });
  const element = entry.contract.build({ el, settings, lib, scope }, bound ? { ...props, key: CONTRACT_KEY, value: undefined, label: undefined } : props);
  scope.append(frame(element, entry.width ?? 0));
  let root = null;
  if (shadow) {
    const host = document.createElement('div');
    host.className = 'gallery-shadow-host';
    root = host.attachShadow({ mode: 'open' });
    root.append(scope);
    container.append(host);
  } else {
    container.append(scope);
  }
  return { scope, element, settings, entry, root };
}
