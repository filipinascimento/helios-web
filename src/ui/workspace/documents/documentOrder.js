/**
 * The order of the document list and the examples it still offers: pure
 * functions over document summaries, without the page.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 7, rules 1
 * and 4. Mockup: `homeView`, concepts/workspace/studio/home-view.js lines 156
 * to 175.
 */

/**
 * When the newest snapshot of a document was taken: its draft or its last
 * save, whichever is newer.
 * @public
 * @param {{ saved?: { modified?: number } | null, draft?: { modified?: number } | null } | null | undefined} summary - A document summary.
 * @returns {number} Milliseconds since 1970; `0` for a document without snapshots.
 */
export function newestSnapshotTime(summary) {
  const time = (snapshot) => (Number.isFinite(snapshot?.modified) ? Number(snapshot.modified) : 0);
  return Math.max(time(summary?.saved), time(summary?.draft));
}

/**
 * The documents in the order the list shows them: the current document
 * first, then by the time of the newest snapshot, newest first. Documents
 * of the same time keep the order they were given in.
 * @public
 * @param {ReadonlyArray<{ id: string, saved?: object | null, draft?: object | null }>} summaries - Document summaries, as `DocumentController.list()` gives them.
 * @param {string | null | undefined} currentId - The id of the current document, or nothing.
 * @returns {Array<object>} A new array; the summaries themselves are not copied.
 */
export function orderDocuments(summaries, currentId) {
  return (summaries ?? [])
    .map((summary, index) => ({ summary, index, time: newestSnapshotTime(summary) }))
    .sort((a, b) => {
      const aCurrent = currentId != null && a.summary.id === currentId;
      const bCurrent = currentId != null && b.summary.id === currentId;
      if (aCurrent !== bCurrent) return aCurrent ? -1 : 1;
      return b.time - a.time || a.index - b.index;
    })
    .map((entry) => entry.summary);
}

/**
 * The examples the list offers: those for which no document with the
 * example's id exists yet.
 * @public
 * @param {ReadonlyArray<{ id: string }> | null | undefined} examples - The app's examples (`ExampleSpec[]`).
 * @param {ReadonlyArray<{ id: string }> | null | undefined} summaries - The documents.
 * @returns {Array<object>} The examples not opened yet, in their order.
 */
export function availableExamples(examples, summaries) {
  const opened = new Set((summaries ?? []).map((summary) => summary.id));
  return (examples ?? []).filter((example) => example && !opened.has(example.id));
}

/**
 * The node and edge counts a row shows: those of the draft when there is
 * one, else those of the last save, else the counts the entry carries itself
 * (an example, before it is loaded).
 * @public
 * @param {{ nodes?: number, edges?: number, saved?: { nodes?: number, edges?: number } | null, draft?: { nodes?: number, edges?: number } | null }} entry - A summary or an example.
 * @returns {{ nodes: number, edges: number }}
 */
export function documentCounts(entry) {
  const source = entry?.draft ?? entry?.saved ?? entry ?? {};
  const count = (value) => (Number.isFinite(value) ? Number(value) : 0);
  return { nodes: count(source.nodes), edges: count(source.edges) };
}
