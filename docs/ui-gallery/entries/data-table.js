import { HeliosButton, HeliosDataTable } from '../../../src/ui/index.js';

// Rows of a host's own: the table needs no network for them.
const PAPERS = [
  ['Attention is all you need', 2017, 'Vaswani'],
  ['The structure and function of complex networks', 2003, 'Newman'],
  ['Emergence of scaling in random networks', 1999, 'Barabási'],
  ['Collective dynamics of small-world networks', 1998, 'Watts'],
  ['Fast unfolding of communities in large networks', 2008, 'Blondel'],
  ['Community detection in graphs', 2010, 'Fortunato'],
];

// A source over an array, with search and selection: the least a host writes.
function paperSource(count = PAPERS.length) {
  const listeners = new Set();
  const selected = new Set();
  let rows = Array.from({ length: count }, (_, index) => index);
  const text = (index) => PAPERS[index % PAPERS.length];
  const tell = (change) => listeners.forEach((listener) => listener(change));
  return {
    columns: [
      { id: 'id', label: 'ID', width: 52, kind: 'id' },
      { id: 'title', label: 'Title', minWidth: 180 },
      { id: 'year', label: 'Year', width: 60 },
      { id: 'author', label: 'First author', minWidth: 108 },
    ],
    get count() { return rows.length; },
    searchPlaceholder: 'Find a title',
    read(ordinals, write) {
      for (const ordinal of ordinals) {
        const index = rows[ordinal];
        if (index !== undefined) write(ordinal, index, text(index).map(String));
      }
    },
    setQuery({ text: query, selectedOnly }) {
      const term = query.trim().toLowerCase();
      rows = [];
      for (let index = 0; index < count; index += 1) {
        if (selectedOnly && !selected.has(index)) continue;
        if (!term || text(index)[0].toLowerCase().includes(term)) rows.push(index);
      }
      tell({ rows: true, reset: true });
    },
    isSelected: (id) => selected.has(id),
    select(id, mode) {
      if (mode === 'replace') selected.clear();
      if (mode === 'remove') selected.delete(id);
      else selected.add(id);
      tell({ selection: true });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Gallery entry of `HeliosDataTable`. */
export default {
  id: 'data-table',
  title: 'Data table',
  component: HeliosDataTable,
  width: 460,
  states: {
    default: { title: 'Rows of a host', build: ({ el }) => el(HeliosDataTable, { source: paperSource() }) },
    many: { title: 'A hundred thousand rows', build: ({ el }) => el(HeliosDataTable, { source: paperSource(100_000) }) },
    actions: {
      title: 'With an action in the foot',
      build: ({ el }) => el(HeliosDataTable, { source: paperSource(40) }, el(HeliosButton, { slot: 'actions', label: 'Inspect selection' })),
    },
    plain: {
      title: 'Without search or selection',
      build: ({ el }) => el(HeliosDataTable, {
        source: {
          columns: [{ id: 'id', label: 'ID', width: 52, kind: 'id' }, { id: 'title', label: 'Title' }],
          count: PAPERS.length,
          read: (ordinals, write) => ordinals.forEach((index) => write(index, index, [PAPERS[index][0]])),
          subscribe: () => () => {},
        },
      }),
    },
    empty: { title: 'No rows', build: ({ el }) => el(HeliosDataTable, { source: paperSource(0) }) },
  },
};
