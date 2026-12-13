/**
 * The arrange dialog of a panel: everything a drag does, for the keyboard and
 * for touch.
 *
 * Specification: docs/ui/spec/07_docks_and_arrangement.md, section 8.
 */
import { HeliosButton } from '../controls/HeliosButton.js';
import { HeliosSlider } from '../controls/HeliosSlider.js';
import { HeliosSwitch } from '../controls/HeliosSwitch.js';
import { HeliosSettingRow } from '../settings/HeliosSettingRow.js';
import { HeliosDialog } from '../windows/HeliosDialog.js';
import { createElement } from '../../core/HeliosElement.js';
import { ARRANGEMENT_PLACES } from '../../core/arrangementSpec.js';
import { contextOf } from '../../core/context.js';
import { PANEL_WIDTH_RANGE, resolvePanel } from '../../core/panelSpec.js';
import { resolveString } from '../../core/strings.js';
import { HeliosDockChoices } from './HeliosDockChoices.js';

const SIDES = Object.freeze(['left', 'right']);
const ROWS = Object.freeze(['top', 'bottom']);

/**
 * Opens the arrange dialog of an open panel. Its title is the panel's name.
 * In order it shows: the places (choosing one moves the panel, pins it and
 * closes the dialog); the pin; the size of the dock or of the window, which
 * follows the slider as it moves; for a row, which corners it has; the order
 * within a dock; and the sections that open as panels of their own.
 *
 * Every change is one operation of the arrangement model.
 *
 * @public
 * @param {object} options
 * @param {Element} options.scope - An element of the workspace: the dialog is shown in its overlay layer, with its strings.
 * @param {import('./PanelPresenter.js').PanelPresenter} options.presenter - The presenter that shows the panel.
 * @param {string} options.key - The id of an open panel.
 * @param {{ left?: Element, right?: Element, top?: Element, bottom?: Element } | null} [options.docks] - The dock elements: their `limits` and `size` give the range and the value of the size slider. Without them a dock has no slider.
 * @param {string[] | null} [options.places] - The places offered. Default: all five.
 * @param {typeof HeliosDialog} [options.dialogClass] - The dialog class. Default: `HeliosDialog`.
 * @param {typeof HeliosDockChoices} [options.choicesClass] - The class of the grid of places. Default: `HeliosDockChoices`.
 * @returns {HeliosDialog | null} The dialog, or `null` when the panel is not open.
 * @example
 * panel.addEventListener('helios-arrange-request', () => arrangePanel({ scope: workspace, presenter, key: panel.panelId, docks }));
 */
export function arrangePanel({ scope, presenter, key, docks = null, places = null, dialogClass = HeliosDialog, choicesClass = HeliosDockChoices }) {
  const model = presenter.model;
  const id = model.resolveKey(key);
  const dock = model.dockOf(id);
  // Not for a closed panel, and not for one a host placed in its own layout.
  if (!ARRANGEMENT_PLACES.includes(dock)) return null;
  const doc = scope.ownerDocument;
  const strings = contextOf(scope, 'strings');
  const t = (name, params) => resolveString(strings, name, params);
  const make = (tag, props, children) => createElement(doc, tag, props, children);
  const panel = presenter.panel(id);
  const found = resolvePanel(model.panels, id);
  const nameOf = (panelId) => {
    const other = resolvePanel(model.panels, panelId);
    return other ? (other.section ? other.spec.sections[other.section].name : other.spec.name) : panelId;
  };
  const body = [];
  // One operation, then the dialog closes; `dialog` is assigned below, before anything can be pressed.
  let dialog = null;
  const row = (label, caption, run) => {
    const button = make(HeliosButton, { variant: 'row', label, caption });
    button.addEventListener('helios-press', () => {
      dialog.close('action');
      run();
    });
    return button;
  };
  const heading = (text) => make('h3', { class: 'helios-dialog__subheading', text });

  // --- the places ---
  const choices = make(choicesClass, { value: dock, options: places, label: t('dock.choices') });
  choices.addEventListener('helios-choose', (event) => {
    dialog.close('action');
    model.move(id, event.detail.value, { pin: true });
  });
  body.push(choices);

  // --- the pin ---
  if (panel?.pinnable) {
    const pinned = Boolean(model.panel(id)?.pinned);
    body.push(row(t(pinned ? 'arrange.unpin' : 'arrange.pin'), '', () => model.setPinned(id, !pinned)));
  }

  // --- the size ---
  const inRow = ROWS.includes(dock);
  const inSide = SIDES.includes(dock);
  const holder = inRow || inSide ? docks?.[dock] ?? null : null;
  if (dock === 'float' || holder) {
    const [min, max] = dock === 'float' ? [PANEL_WIDTH_RANGE.min, PANEL_WIDTH_RANGE.max] : holder.limits;
    const now = dock === 'float' ? (model.panel(id)?.width ?? PANEL_WIDTH_RANGE.min) : holder.size;
    const size = make(HeliosSlider, {
      label: t(inRow ? 'arrange.size.row' : (inSide ? 'arrange.size.side' : 'arrange.size.float')),
      min, max, step: 1, integer: true,
      value: Math.min(max, Math.max(min, Math.round(now))),
    });
    // The dock follows as the slider moves.
    size.addEventListener('input', (event) => {
      const value = Number(event.detail?.value);
      if (!Number.isFinite(value)) return;
      if (inRow) model.resizeRow(dock, value);
      else if (inSide) model.resizeSide(dock, value);
      else model.resizeWindow(id, { width: value });
    });
    body.push(heading(t(inRow ? 'arrange.height' : 'arrange.width')), size);
  }

  // --- the corners of a row ---
  if (inRow) {
    for (const side of SIDES) {
      const corner = make(HeliosSwitch, { value: model.state.rowEnds[dock][side] !== false });
      corner.addEventListener('change', (event) => model.setRowEnd(dock, side, Boolean(event.detail?.value)));
      body.push(make(HeliosSettingRow, { label: t(`arrange.rowEnd.${side}`), layout: 'spread' }, [corner]));
    }
  }

  // --- the order within a dock ---
  const siblings = dock === 'float' ? [] : model.keys(dock);
  if (siblings.length > 1) {
    const at = siblings.indexOf(id);
    const step = (label, delta, disabled) => {
      const button = make(HeliosButton, { label, disabled });
      button.addEventListener('helios-press', () => {
        dialog.close('action');
        model.reorder(id, delta);
      });
      return button;
    };
    body.push(heading(t('arrange.order')), make('div', { class: 'helios-dialog__buttons' }, [
      step(t('arrange.earlier'), -1, at <= 0),
      step(t('arrange.later'), 1, at >= siblings.length - 1),
    ]));
  }

  // --- sections ---
  if (found?.section) {
    const owner = found.spec;
    body.push(row(t('arrange.return', { name: owner.name }), '', () => {
      model.close(id);
      model.open(owner.id, { tab: owner.sections[found.section].tab });
    }));
  } else if (found) {
    const parts = Object.keys(found.spec.sections);
    if (parts.length) body.push(heading(t('arrange.sections')));
    for (const part of parts) {
      body.push(row(nameOf(part), t(model.isOpen(part) ? 'arrange.sectionOpen' : 'arrange.sectionClosed'), () => presenter.detachSection(part)));
    }
  }

  dialog = dialogClass.open(scope, { heading: nameOf(id), body });
  return dialog;
}
