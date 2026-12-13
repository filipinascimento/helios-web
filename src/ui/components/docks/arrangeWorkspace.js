/**
 * The "Arrange workspace" dialog: the named arrangements, the reset, the
 * undo, and the material of the panels.
 *
 * Specification: docs/ui/spec/07_docks_and_arrangement.md, section 9.
 */
import { HeliosButton } from '../controls/HeliosButton.js';
import { HeliosSwitch } from '../controls/HeliosSwitch.js';
import { HeliosSettingRow } from '../settings/HeliosSettingRow.js';
import { HeliosDialog } from '../windows/HeliosDialog.js';
import { createElement } from '../../core/HeliosElement.js';
import { contextOf } from '../../core/context.js';
import { resolveString } from '../../core/strings.js';

/**
 * Opens the "Arrange workspace" dialog. In order it shows: a switch for the
 * material of the panels, when a surface manager is given; one row per
 * registered arrangement, which applies it and closes the dialog; "Reset
 * arrangement"; and "Undo arrangement" while the model has an arrangement to
 * return to.
 *
 * @public
 * @param {object} options
 * @param {Element} options.scope - An element of the workspace: the dialog is shown in its overlay layer, with its strings.
 * @param {import('./ArrangementModel.js').ArrangementModel} options.model
 * @param {import('../../core/registry.js').UIRegistry | null} [options.registry] - Its `arrangements` are the rows.
 * @param {import('../../theme/surface.js').SurfaceManager | null} [options.surface] - Gives the switch "Blur panel backgrounds".
 * @param {(() => void) | null} [options.reset] - What "Reset arrangement" does. Without it the row is not shown.
 * @param {typeof HeliosDialog} [options.dialogClass] - The dialog class. Default: `HeliosDialog`.
 * @returns {HeliosDialog}
 * @example
 * arrangeWorkspace({ scope: workspace, model: workspace.arrangement, registry: ui.registry, reset: () => workspace.resetArrangement() });
 */
export function arrangeWorkspace({ scope, model, registry = null, surface = null, reset = null, dialogClass = HeliosDialog }) {
  const doc = scope.ownerDocument;
  const strings = contextOf(scope, 'strings');
  const t = (name, params) => resolveString(strings, name, params);
  const body = [];
  // `dialog` is assigned below, before anything can be pressed.
  let dialog = null;
  const row = (label, caption, run) => {
    const button = createElement(doc, HeliosButton, { variant: 'row', label, caption });
    button.addEventListener('helios-press', () => {
      dialog.close('action');
      run();
    });
    return button;
  };

  if (surface) {
    const blur = createElement(doc, HeliosSwitch, { value: surface.resolved === 'glass' });
    blur.addEventListener('change', (event) => surface.set(event.detail?.value ? 'glass' : 'solid'));
    body.push(createElement(doc, HeliosSettingRow, { label: t('arrange.blur'), layout: 'spread' }, [blur]));
  }
  for (const [, spec] of registry?.arrangements?.entries() ?? []) {
    const item = row(spec.name, spec.caption ?? '', () => model.apply(spec));
    item.dataset.arrangement = spec.id;
    body.push(item);
  }
  if (reset) body.push(row(t('arrange.reset'), t('arrange.resetCaption'), reset));
  if (model.canUndo) body.push(row(t('arrange.undo'), '', () => model.undo()));

  dialog = dialogClass.open(scope, { heading: t('arrange.workspace'), body });
  return dialog;
}
