/**
 * The built-in views: the panels the library ships.
 *
 * Specification: docs/ui/spec/15_extending_and_reuse.md, section 6.
 */
import { defaultRegistry } from '../core/registry.js';
import { HeliosAnalyzeView } from './HeliosAnalyzeView.js';
import { HeliosDataView } from './HeliosDataView.js';
import { HeliosExportView } from './HeliosExportView.js';
import { HeliosInspectView } from './HeliosInspectView.js';
import { HeliosLayoutView } from './HeliosLayoutView.js';
import { HeliosMappingView } from './HeliosMappingView.js';
import { HeliosSceneView } from './HeliosSceneView.js';
import { HeliosWorkspaceView } from './HeliosWorkspaceView.js';

/**
 * The view classes the library ships, in the order of the rail. A host
 * replaces one with `ui.panels.set(MyView)`, removes one with
 * `ui.panels.unregister(id)`, changes one without code with
 * `ui.panels.configure(id, options)` and adds to one with
 * `ui.panels.extend(id, contribution)`.
 * @public
 */
export const BUILTIN_VIEWS = Object.freeze([HeliosWorkspaceView, HeliosDataView, HeliosInspectView, HeliosAnalyzeView, HeliosMappingView, HeliosLayoutView, HeliosSceneView, HeliosExportView]);

/**
 * The ids of the built-in panels, for `ui.open(id)`, `ui.panels`, an
 * arrangement and the `panels` option. They replace the names of
 * `HeliosUIPanelName`, which 0.12 used and which are still read. A panel a
 * host registers has an id of its own: any string.
 * @public
 * @remarks
 * - `PanelId.Workspace` = `'workspace'`
 * - `PanelId.Data` = `'data'`
 * - `PanelId.Inspect` = `'inspect'`
 * - `PanelId.Analyze` = `'analyze'`
 * - `PanelId.Mapping` = `'mapping'`
 * - `PanelId.Layout` = `'layout'`
 * - `PanelId.Scene` = `'scene'`
 * - `PanelId.Export` = `'export'`
 * @example
 * import { PanelId } from 'helios-web/ui';
 * helios.ui.open(PanelId.Mapping);
 */
export const PanelId = Object.freeze({
  Workspace: 'workspace',
  Data: 'data',
  Inspect: 'inspect',
  Analyze: 'analyze',
  Mapping: 'mapping',
  Layout: 'layout',
  Scene: 'scene',
  Export: 'export',
});

/**
 * Registers the built-in views as panels in a registry. Panels that are
 * already there are kept. `new HeliosUI()` does this for the default
 * registry; a page that places views itself calls it, or registers the single
 * views it uses.
 * @public
 * @param {import('../core/registry.js').UIRegistry} [registry] - Default: the default registry.
 * @returns {import('../core/registry.js').UIRegistry}
 * @example
 * import { defineHeliosUI, registerBuiltinViews } from 'helios-web/ui';
 * defineHeliosUI();
 * registerBuiltinViews();
 */
export function registerBuiltinViews(registry = defaultRegistry) {
  for (const View of BUILTIN_VIEWS) {
    if (!registry.panels.has(View.id)) registry.panels.register(View);
  }
  return registry;
}
