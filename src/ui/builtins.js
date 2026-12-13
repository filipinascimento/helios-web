/**
 * The built-in entries of the registry: the control of each kind, and the
 * components the library builds for itself.
 */
import { defaultRegistry } from './core/registry.js';
import { registerBuiltinTools } from './components/bars/builtinTools.js';
import { HeliosCanvasToolbar } from './components/bars/HeliosCanvasToolbar.js';
import { registerBuiltinControls } from './components/controls/kinds.js';
import { registerBuiltinAnalysisMethods } from './components/data/analysis/registration.js';
import { registerBuiltinGenerators } from './components/data/generators/builtinGenerators.js';
import { registerBuiltinArrangements } from './components/docks/arrangements.js';
import { registerBuiltinChannelMethods } from './components/editors/channelMethodRegistry.js';
import { HeliosDirectionGlobe } from './components/editors/HeliosDirectionGlobe.js';
import { HeliosPalettePicker } from './components/editors/HeliosPalettePicker.js';
import { HeliosDialog } from './components/windows/HeliosDialog.js';
import { HeliosMenu } from './components/windows/HeliosMenu.js';
import { HeliosNotice } from './components/windows/HeliosNotice.js';
import { HeliosWindow } from './components/windows/HeliosWindow.js';
import { registerBuiltinPresets } from './workspace/presets.js';

/** The control kinds the editors add to those of the controls. */
export const BUILTIN_EDITORS = Object.freeze({
  palette: HeliosPalettePicker,
  direction: HeliosDirectionGlobe,
});

/** The components the library builds for itself, by role. A workspace replaces one with `ui.components.set(role, Class)`. */
export const BUILTIN_COMPONENTS = Object.freeze({
  dialog: HeliosDialog,
  window: HeliosWindow,
  notice: HeliosNotice,
  menu: HeliosMenu,
  'canvas-toolbar': HeliosCanvasToolbar,
});

/**
 * Registers the built-in controls, components, arrangements, tools, presets and analysis methods in a registry. Entries that
 * are already there are kept. `defineHeliosUI()` does this for the default
 * registry; a page that defines single classes with `defineElement` calls it
 * when it wants a settings row to find every control kind, or a mark to find
 * the dialog. No custom element is defined by it.
 *
 * @public
 * @param {import('./core/registry.js').UIRegistry} [registry] - Default: the default registry.
 * @returns {import('./core/registry.js').UIRegistry}
 */
export function registerBuiltins(registry = defaultRegistry) {
  registerBuiltinControls(registry);
  for (const [kind, Class] of Object.entries(BUILTIN_EDITORS)) {
    if (!registry.controls.has(kind)) registry.controls.set(kind, Class);
  }
  for (const [role, Class] of Object.entries(BUILTIN_COMPONENTS)) {
    if (!registry.components.has(role)) registry.components.set(role, Class);
  }
  registerBuiltinArrangements(registry);
  registerBuiltinTools(registry);
  registerBuiltinPresets(registry);
  registerBuiltinAnalysisMethods(registry);
  registerBuiltinChannelMethods(registry);
  registerBuiltinGenerators(registry);
  return registry;
}
