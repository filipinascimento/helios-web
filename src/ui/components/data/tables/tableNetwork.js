/**
 * Building a network from a table of nodes and a table of edges, for the
 * "Import tables" dialog, and the tables of "Use sample tables".
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 8
 * ("Import tables", rules 4 and 5). Mockup: `tables`, `import.js` 141 to 240.
 */
import { attributeTypeCode, createNetwork } from '../attributes.js';
import { placeOnSpiral } from '../generators/builtinGenerators.js';
import { TableError, parseTable } from './parseTable.js';

/** Columns whose name starts with this are not imported: they hold the library's own state. */
export const INTERNAL_COLUMN_PREFIX = '_helios_';

/** The text of the sample node table: 4 nodes with a String "Name" and a Float "Score". */
export const SAMPLE_NODES_TEXT = 'id,Name,Score\na,Library,3\nb,Station,8\nc,Museum,5\nd,Park,2';

/** The text of the sample edge table: 4 edges with a Float "Weight". */
export const SAMPLE_EDGES_TEXT = 'source,target,Weight\na,b,2\nb,c,4\nc,d,1\nd,a,3';

/**
 * The tables of "Use sample tables", read.
 *
 * @public
 * @returns {{ nodes: import('./parseTable.js').ParsedTable, edges: import('./parseTable.js').ParsedTable }} New tables at each call.
 */
export function sampleTables() {
  return { nodes: parseTable(SAMPLE_NODES_TEXT), edges: parseTable(SAMPLE_EDGES_TEXT) };
}

/**
 * The type a column becomes: Float when every value is a finite number,
 * otherwise String.
 *
 * @public
 * @param {ReadonlyArray<string>} values - The values of the column.
 * @returns {'Float' | 'String'}
 */
export function columnType(values) {
  return values.length > 0 && values.every((value) => value.trim() !== '' && Number.isFinite(Number(value))) ? 'Float' : 'String';
}

/**
 * Checks the chosen columns and finds the two nodes of each edge, without
 * building anything.
 *
 * @public
 * @param {import('./parseTable.js').ParsedTable} nodes
 * @param {import('./parseTable.js').ParsedTable} edges
 * @param {{ idColumn: number, sourceColumn: number, targetColumn: number }} columns - Column indices.
 * @returns {{ ids: string[], endpoints: Uint32Array }} The node ids in table order, and for each edge the row
 * indices of its two nodes in the node table.
 * @throws {TableError} `nodeIds` ("Each node ID must be present and unique."), `sameColumns` ("Choose different
 * source and target columns.") or `unknownEndpoint` ("Unknown endpoint: {value}").
 */
export function resolveEdges(nodes, edges, { idColumn, sourceColumn, targetColumn }) {
  const ids = nodes.data.map((row) => row[idColumn]);
  const lookup = new Map(ids.map((id, index) => [id, index]));
  if (ids.some((id) => !id) || lookup.size !== ids.length) throw new TableError('nodeIds');
  if (sourceColumn === targetColumn) throw new TableError('sameColumns');
  const endpoints = new Uint32Array(edges.data.length * 2);
  edges.data.forEach((row, index) => {
    for (const [slot, column] of [[0, sourceColumn], [1, targetColumn]]) {
      const value = row[column];
      const found = lookup.get(value);
      if (found === undefined) throw new TableError('unknownEndpoint', { value });
      endpoints[index * 2 + slot] = found;
    }
  });
  return { ids, endpoints };
}

// Writes one column of a table as an attribute of `scope`. `elements` are the ids of the rows, in table order.
function writeColumn(network, scope, name, values, type, elements) {
  const api = scope === 'node' ? 'Node' : 'Edge';
  // Allocate first, view second: the attribute is defined before the buffer is read.
  network[`define${api}Attribute`](name, attributeTypeCode(type), 1);
  if (type === 'String') {
    for (let i = 0; i < values.length; i += 1) network[`set${api}StringAttribute`](name, elements[i], values[i]);
    return;
  }
  network.withBufferAccess(() => {
    const { view, bumpVersion } = network[`get${api}AttributeBuffer`](name);
    for (let i = 0; i < values.length; i += 1) view[elements[i]] = Number(values[i]);
    bumpVersion?.();
  });
}

function writeColumns(network, scope, table, elements, { skip, stringColumn = -1 }) {
  table.header.forEach((name, column) => {
    if (skip.includes(column) || name.startsWith(INTERNAL_COLUMN_PREFIX)) return;
    const values = table.data.map((row) => row[column]);
    const type = column === stringColumn ? 'String' : columnType(values);
    writeColumn(network, scope, name, values, type, elements);
  });
}

/**
 * Builds a network from a node table and an edge table. Every column but the
 * source and target becomes an attribute of its scope: Float when all its
 * values are finite numbers, else String; the node id column is always
 * String; columns whose name starts with `_helios_` are skipped. The nodes get
 * start positions on a spiral.
 *
 * @public
 * @param {import('./parseTable.js').ParsedTable} nodes
 * @param {import('./parseTable.js').ParsedTable} edges
 * @param {object} options
 * @param {number} options.idColumn - The column of the node ids, in the node table.
 * @param {number} options.sourceColumn - The column of the edges' sources.
 * @param {number} options.targetColumn - The column of the edges' targets.
 * @param {boolean} [options.directed=false] - Whether the edges have a direction.
 * @returns {Promise<object>} A new `helios-network` instance, which the caller owns.
 * @throws {TableError} The promise rejects with the errors of `resolveEdges`, before any network is made.
 * @example
 * const { nodes, edges } = sampleTables();
 * const network = await tableNetwork(nodes, edges, { idColumn: 0, sourceColumn: 0, targetColumn: 1 });
 */
export async function tableNetwork(nodes, edges, { idColumn, sourceColumn, targetColumn, directed = false }) {
  const { ids, endpoints } = resolveEdges(nodes, edges, { idColumn, sourceColumn, targetColumn });
  const network = await createNetwork({ directed });
  try {
    const nodeIds = network.addNodes(ids.length);
    const pairs = new Uint32Array(endpoints.length);
    for (let i = 0; i < endpoints.length; i += 1) pairs[i] = nodeIds[endpoints[i]];
    const edgeIds = network.addEdges(pairs);
    writeColumns(network, 'node', nodes, nodeIds, { skip: [], stringColumn: idColumn });
    writeColumns(network, 'edge', edges, edgeIds, { skip: [sourceColumn, targetColumn] });
    return placeOnSpiral(network);
  } catch (error) {
    network.dispose?.();
    throw error;
  }
}
