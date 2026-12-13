/**
 * `simpleTable`: a plain table of a few rows with the cells of the data table.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, section 10.7.
 */
import { adoptSheets } from '../../core/styles.js';
import { simpleTableStyles } from './simpleTable.styles.js';

/**
 * A plain table of a few rows (the attributes of a network, a sample of
 * values, the values of a result) with the look of the cells of the data
 * table. For many rows use `HeliosDataTable`, which draws only the visible
 * rows.
 *
 * The table has the class `helios-table`; its rows have `helios-table__row`,
 * its headings `helios-table__heading` and its cells `helios-table__cell`.
 *
 * Styles: the function adopts `simpleTableStyles` into `document` itself, so
 * a table placed anywhere in that document is styled. A component that puts
 * such a table in a shadow root lists `simpleTableStyles` in its
 * `static styles`, which adopts the sheet into the root it lives in. A sheet
 * is adopted once per root either way.
 *
 * @public
 * @param {Document} document - The document the table is made in.
 * @param {string[]} headings - The text of each column's heading.
 * @param {Array<Array<unknown>>} rows - The values of each row, in the order of the headings. A value is shown as `String(value)`; `null` and `undefined` show nothing.
 * @returns {HTMLTableElement} A new table with a head and a body.
 * @example
 * panel.append(simpleTable(document, ['Name', 'Type'], [['degree', 'Float'], ['community', 'Category']]));
 */
export function simpleTable(document, headings, rows) {
  adoptSheets(document, [simpleTableStyles]);
  const table = document.createElement('table');
  table.className = 'helios-table';
  const head = table.createTHead().insertRow();
  head.className = 'helios-table__row';
  for (const heading of headings ?? []) {
    const cell = document.createElement('th');
    cell.className = 'helios-table__heading';
    cell.scope = 'col';
    cell.textContent = String(heading ?? '');
    head.append(cell);
  }
  const body = table.createTBody();
  for (const values of rows ?? []) {
    const row = body.insertRow();
    row.className = 'helios-table__row';
    for (const value of values ?? []) {
      const cell = row.insertCell();
      cell.className = 'helios-table__cell';
      cell.textContent = value == null ? '' : String(value);
    }
  }
  return table;
}
