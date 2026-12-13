/**
 * The reader of the `.helios-workspace` files the design preview (the
 * Studio mockup) writes, so that documents downloaded from it can be opened.
 * The library never writes this format.
 *
 * The file is a 4 byte little-endian length, a JSON header of that length
 * (`format: 'helios-workspace'`, `version: 1`, `name`, `icon`, `view`,
 * `arrangement`, the counts), then the network in BXNet.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 9.
 * Mockup: `unpack`, concepts/workspace/studio/workspaces.js, lines 166 to 190.
 */
import { resolveString } from '../../core/strings.js';

/** The file ending of the design preview's workspace files. */
export const STUDIO_WORKSPACE_EXTENSION = '.helios-workspace';

function fail(strings, key) {
  const error = new Error(resolveString(strings, key));
  error.code = key;
  return error;
}

/**
 * Reads a `.helios-workspace` file.
 *
 * @public
 * @param {Blob} file - The file, or any `Blob` with its bytes.
 * @param {object} [options]
 * @param {object | null} [options.strings] - A strings collection for the error messages and the default name.
 * @returns {Promise<{ name: string, icon: string, empty: boolean, view: object | null, arrangement: object, network: Blob | null, nodes: number, edges: number, modified: number }>}
 * The document: `network` is the BXNet part of the file as a `Blob` (no copy), `null` for an empty workspace.
 * @throws {Error} With `code` the string key of the message: `documents.file.choose` ("Choose a Helios workspace file") for a file too short to be one, `documents.file.header` ("Invalid workspace header") for a length or a header that cannot be read, `documents.file.unsupported` ("Unsupported workspace document") for another format or version, or a header without a view or an arrangement, and `documents.file.missingNetwork` ("Missing workspace graph") for a file whose network part is empty.
 * @example
 * const { name, network, view, arrangement } = await readStudioWorkspace(file);
 */
export async function readStudioWorkspace(file, { strings = null } = {}) {
  if (!file || typeof file.slice !== 'function' || !(file.size >= 5)) throw fail(strings, 'documents.file.choose');
  const size = new DataView(await file.slice(0, 4).arrayBuffer()).getUint32(0, true);
  if (!size || size > file.size - 4) throw fail(strings, 'documents.file.header');
  let header;
  try {
    header = JSON.parse(await file.slice(4, 4 + size).text());
  } catch {
    throw fail(strings, 'documents.file.header');
  }
  if (!header || typeof header !== 'object') throw fail(strings, 'documents.file.header');
  const { format, version, name, icon, ...state } = header;
  const empty = state.empty === true;
  const isRecord = (value) => !!value && typeof value === 'object';
  if (format !== 'helios-workspace' || version !== 1 || (!empty && !isRecord(state.view)) || !isRecord(state.arrangement)) {
    throw fail(strings, 'documents.file.unsupported');
  }
  const network = empty ? null : file.slice(4 + size, file.size, 'application/octet-stream');
  if (!empty && !network.size) throw fail(strings, 'documents.file.missingNetwork');
  const count = (value) => (Number.isFinite(value) ? Number(value) : 0);
  return {
    name: String(name || resolveString(strings, 'documents.imported')),
    icon: typeof icon === 'string' && icon ? icon : 'network',
    empty,
    view: empty ? null : state.view,
    arrangement: state.arrangement,
    network,
    nodes: count(state.nodes),
    edges: count(state.edges),
    modified: count(state.modified),
  };
}
