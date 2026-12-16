/**
 * Reading a table of comma- or tab-separated values, for the "Import tables"
 * dialog. Pure: no DOM, no network.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 8
 * ("Import tables", rules 2 and 7). Mockup: `parse`, `import.js` 101 to 140.
 */

/** Above this many characters `readTable` reads a table in slices (5 megabytes). */
export const TABLE_SLICE_THRESHOLD = 5 * 1024 * 1024;

/** How long one slice of `parseTableSliced` may run before it yields, in milliseconds. */
export const TABLE_SLICE_BUDGET_MS = 7;

// Characters scanned between two looks at the clock.
const SLICE_CHARS = 32768;

const QUOTE = 34;
const LF = 10;
const TAB = 9;
const COMMA = 44;

/**
 * An error of a table that cannot be read or imported. Its `message` is the
 * code; the text the user sees is the string key `key` with `params`.
 *
 * Codes: `unclosedQuote`, `tooFewRows`, `columns` (parsing); `nodeIds`,
 * `sameColumns`, `unknownEndpoint` (importing; `params.value` is the endpoint).
 *
 * @public
 */
export class TableError extends Error {
  /**
   * @param {'unclosedQuote' | 'tooFewRows' | 'columns' | 'nodeIds' | 'sameColumns' | 'unknownEndpoint'} code
   * @param {Record<string, unknown>} [params] - The parameters of the text.
   */
  constructor(code, params = {}) {
    super(code);
    this.name = 'TableError';
    /** The code of the error. @type {string} */
    this.code = code;
    /** The string key of the text the user sees: `tables.error.<code>`. @type {string} */
    this.key = `tables.error.${code}`;
    /** The parameters of that text. @type {Record<string, unknown>} */
    this.params = Object.freeze({ ...params });
  }
}

/**
 * A table that was read: its column names and its rows of text.
 * @typedef {object} ParsedTable
 * @property {string[]} header - The column names.
 * @property {string[][]} data - The rows, each with one text per column.
 */

// The state of a scan, kept between slices.
function startScan(text) {
  const firstBreak = text.indexOf('\n');
  const firstLine = firstBreak < 0 ? text : text.slice(0, firstBreak);
  return {
    delimiter: firstLine.includes('\t') ? TAB : COMMA,
    rows: [],
    row: [],
    value: '',
    quoted: false,
  };
}

// Reads the characters from `from` up to `to`; returns where it stopped (past `to` when a doubled quote straddles it).
function scan(state, text, from, to) {
  const { delimiter } = state;
  let { value, quoted, row } = state;
  let start = from;   // the first character of the run not yet added to `value`
  let i = from;
  for (; i < to; i += 1) {
    const code = text.charCodeAt(i);
    if (code === QUOTE) {
      value += text.slice(start, i);
      if (quoted && text.charCodeAt(i + 1) === QUOTE) {
        value += '"';
        i += 1;
      } else {
        quoted = !quoted;
      }
      start = i + 1;
    } else if (!quoted && code === delimiter) {
      row.push(value + text.slice(start, i));
      value = '';
      start = i + 1;
    } else if (!quoted && code === LF) {
      const last = value + text.slice(start, i);
      row.push(last.endsWith('\r') ? last.slice(0, -1) : last);
      state.rows.push(row);
      row = [];
      value = '';
      start = i + 1;
    }
  }
  const end = Math.max(i, to);
  if (start < end) value += text.slice(start, Math.min(end, text.length));
  state.value = value;
  state.quoted = quoted;
  state.row = row;
  return end;
}

function finishScan(state) {
  if (state.quoted) throw new TableError('unclosedQuote');
  const last = state.value;
  state.row.push(last.endsWith('\r') ? last.slice(0, -1) : last);
  state.rows.push(state.row);
  const nonempty = state.rows.filter((row) => row.some((value) => value !== ''));
  if (nonempty.length < 2) throw new TableError('tooFewRows');
  const [header, ...data] = nonempty;
  header[0] = header[0].replace(/^﻿/, '');
  return validateTable(header, data);
}

/** Shared checks for delimited and columnar tables before choosing columns. */
export function validateTable(header, data) {
  if (!data.length) throw new TableError('tooFewRows');
  if (
    !header.length || header.some((name) => !name.trim())
    || new Set(header).size !== header.length
    || data.some((row) => row.length !== header.length)
  ) {
    throw new TableError('columns');
  }
  return { header, data };
}

/**
 * Reads a table in one pass. The delimiter is a tab when the first line has
 * one, else a comma. Quoted fields, doubled quotes inside them and line
 * breaks inside them are read; a byte order mark is removed; rows with only
 * empty fields are skipped.
 *
 * @public
 * @param {string} text - The content of the file.
 * @returns {ParsedTable}
 * @throws {TableError} `unclosedQuote` ("Unclosed quoted field."), `tooFewRows` ("Each table needs a header and
 * at least one row.") or `columns` ("Check the column names and number of fields.": an empty or repeated column
 * name, or a row of another length).
 * @example
 * parseTable('id,Name\na,Library\nb,"Station, north"'); // { header: ['id', 'Name'], data: [['a', 'Library'], ['b', 'Station, north']] }
 */
export function parseTable(text) {
  const source = String(text ?? '');
  const state = startScan(source);
  scan(state, source, 0, source.length);
  return finishScan(state);
}

const defaultYield = () => new Promise((resolve) => { setTimeout(resolve, 0); });

function abortError(signal) {
  const reason = signal?.reason;
  if (reason instanceof Error) return reason;
  const error = new Error('The table was not read: the request was cancelled.');
  error.name = 'AbortError';
  return error;
}

/**
 * Reads a table as `parseTable` does, in slices: each slice runs for about
 * `budgetMs`, then the reading waits one turn of the event loop, so a large
 * file does not block the page. The result is the same as `parseTable`'s.
 *
 * @public
 * @param {string} text - The content of the file.
 * @param {object} [options]
 * @param {AbortSignal} [options.signal] - Stops the reading between two slices; the promise rejects with the signal's reason (an `AbortError`).
 * @param {(fraction: number) => void} [options.onProgress] - Called after each slice with how much was read, from 0 to 1.
 * @param {number} [options.budgetMs=7] - How long one slice may run.
 * @param {() => Promise<void>} [options.yieldTurn] - How the reading waits between slices. Default: `setTimeout(…, 0)`.
 * @returns {Promise<ParsedTable>}
 * @throws {TableError} The promise rejects with the errors of `parseTable`.
 */
export async function parseTableSliced(text, { signal = null, onProgress = null, budgetMs = TABLE_SLICE_BUDGET_MS, yieldTurn = defaultYield } = {}) {
  const source = String(text ?? '');
  const state = startScan(source);
  const length = source.length;
  const budget = Number.isFinite(budgetMs) && budgetMs > 0 ? budgetMs : TABLE_SLICE_BUDGET_MS;
  let position = 0;
  if (signal?.aborted) throw abortError(signal);
  while (position < length) {
    const started = Date.now();
    do {
      position = scan(state, source, position, Math.min(length, position + SLICE_CHARS));
    } while (position < length && Date.now() - started < budget);
    onProgress?.(Math.min(1, position / length));
    if (position < length) {
      await yieldTurn();
      if (signal?.aborted) throw abortError(signal);
    }
  }
  if (!length) onProgress?.(1);
  return finishScan(state);
}

/**
 * Reads a table: in one pass when it is small, in slices (`parseTableSliced`)
 * above `TABLE_SLICE_THRESHOLD` characters.
 *
 * @public
 * @param {string} text - The content of the file.
 * @param {object} [options] - The options of `parseTableSliced`, and:
 * @param {number} [options.threshold=TABLE_SLICE_THRESHOLD] - From how many characters the table is read in slices.
 * @param {AbortSignal} [options.signal]
 * @param {(fraction: number) => void} [options.onProgress] - Called only when the table is read in slices.
 * @param {number} [options.budgetMs]
 * @returns {Promise<ParsedTable>}
 */
export async function readTable(text, { threshold = TABLE_SLICE_THRESHOLD, ...options } = {}) {
  const source = String(text ?? '');
  if (source.length <= threshold) return parseTable(source);
  return parseTableSliced(source, options);
}
