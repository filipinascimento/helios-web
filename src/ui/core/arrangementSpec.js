/**
 * Arrangement specifications: a named set of panels in places, as a registry
 * stores it.
 *
 * Specification: docs/ui/spec/07_docks_and_arrangement.md, section 9.
 */

/** The places a panel of an arrangement can name. */
export const ARRANGEMENT_PLACES = Object.freeze(['left', 'right', 'top', 'bottom', 'float']);

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = (value) => typeof value === 'string' && value.length > 0;

function fail(Type, message) {
  throw new Type(`Helios UI: ${message}`);
}

/**
 * Checks the panels of an arrangement.
 * @public
 * @param {unknown} panels
 * @throws {TypeError} When `panels` is not an array of `{ key, dock }` objects, or a tab is not a non-empty string.
 * @throws {RangeError} When a panel names a place that is not one of `ARRANGEMENT_PLACES`.
 */
export function checkArrangementPanels(panels) {
  if (!Array.isArray(panels)) fail(TypeError, 'an arrangement lists its panels: { panels: [{ key, dock }] }.');
  for (const item of panels) {
    if (!isRecord(item) || !isText(item.key)) fail(TypeError, 'each panel of an arrangement has a key.');
    if (!ARRANGEMENT_PLACES.includes(item.dock)) fail(RangeError, `the panel "${item.key}" of an arrangement names the dock "${item.dock}", which is not one of ${ARRANGEMENT_PLACES.join(', ')}.`);
    if (item.tab !== undefined && !isText(item.tab)) fail(TypeError, `the tab of the panel "${item.key}" of an arrangement is a non-empty string.`);
  }
}

/**
 * Checks an arrangement that is registered under a name, and returns the copy
 * the registry keeps.
 * @public
 * @param {import('../components/docks/ArrangementModel.js').ArrangementSpec} value - `{ id, name, caption?, panels, rowHeights?, rowEnds? }`.
 * @returns {Readonly<import('../components/docks/ArrangementModel.js').ArrangementSpec>} A frozen copy.
 * @throws {TypeError} For a value without an id or a name, and for panels that are not valid.
 * @example
 * normalizeArrangementSpec({ id: 'compare', name: 'Compare', panels: [{ key: 'data', dock: 'bottom' }] });
 */
export function normalizeArrangementSpec(value) {
  if (!isRecord(value)) fail(TypeError, 'an arrangement is an object: { id, name, panels }.');
  if (!isText(value.id)) fail(TypeError, 'a registered arrangement has an id.');
  if (!isText(value.name)) fail(TypeError, `the arrangement "${value.id}" has a name: the text of its row in the arrange dialog.`);
  if (value.caption !== undefined && typeof value.caption !== 'string') fail(TypeError, `the caption of the arrangement "${value.id}" is a string.`);
  checkArrangementPanels(value.panels);
  const spec = {
    id: value.id,
    name: value.name,
    caption: value.caption ?? '',
    panels: Object.freeze(value.panels.map((item) => Object.freeze({ ...item }))),
  };
  if (isRecord(value.rowHeights)) spec.rowHeights = Object.freeze({ ...value.rowHeights });
  if (isRecord(value.rowEnds)) spec.rowEnds = Object.freeze(Object.fromEntries(Object.entries(value.rowEnds).map(([row, ends]) => [row, isRecord(ends) ? Object.freeze({ ...ends }) : ends])));
  return Object.freeze(spec);
}
