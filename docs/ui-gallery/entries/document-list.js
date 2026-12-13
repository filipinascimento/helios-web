import { HeliosDocumentList } from '../../../src/ui/index.js';

const HOUR = 3600 * 1000;
const snap = (age, nodes, edges) => ({ modified: Date.UTC(2026, 0, 1) - age * HOUR, nodes, edges });

/**
 * A stand-in for a `DocumentController`, for the gallery: what the list and
 * the switch read (`list()`, `current()`, `examples`, `capabilities`) and
 * the events they follow. It opens nothing.
 * @param {{ empty?: boolean }} [options] - `empty`: no documents and no examples.
 * @returns {EventTarget & { list(): Promise<object[]>, current(): object | null, examples: object[], capabilities: object }}
 */
export function sampleDocuments({ empty = false } = {}) {
  const documents = empty ? [] : [
    { id: 'character', name: 'Character study', icon: 'cast', saved: snap(30, 77, 254), draft: null },
    { id: 'research', name: 'Research topics', icon: 'topics', saved: snap(2, 119, 340), draft: null },
    { id: 'imported', name: 'Imported workspace with a long name that does not fit', icon: 'unknown', saved: snap(80, 1200, 4810), draft: snap(70, 1204, 4811) },
  ];
  const examples = empty ? [] : [
    { id: 'example:karate', name: 'Karate club', icon: 'club', nodes: 34, edges: 78, load: async () => ({ network: null }) },
    { id: 'example:miserables', name: 'Les Misérables', icon: 'cast', nodes: 77, edges: 254, load: async () => ({ network: null }) },
  ];
  const target = new EventTarget();
  return Object.assign(target, {
    list: async () => documents.map((entry) => ({ ...entry })),
    current: () => documents.find((entry) => entry.id === 'research') ?? null,
    examples,
    capabilities: { drafts: true, previous: true, thumbnails: false },
  });
}

/** Gallery entry of `HeliosDocumentList`. */
export default {
  id: 'document-list',
  title: 'Document list',
  component: HeliosDocumentList,
  width: 300,
  states: {
    default: {
      title: 'The current document first, then the others newest first, and the examples not opened yet',
      build: ({ el }) => el(HeliosDocumentList, { documents: sampleDocuments() }),
    },
    bare: {
      title: 'Without the two buttons',
      build: ({ el }) => el(HeliosDocumentList, { documents: sampleDocuments(), actions: false }),
    },
    empty: {
      title: 'No documents and no examples: the two buttons alone',
      build: ({ el }) => el(HeliosDocumentList, { documents: sampleDocuments({ empty: true }) }),
    },
  },
};
