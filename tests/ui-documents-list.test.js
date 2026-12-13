// The order of the document list: docs/ui/spec/13_shell_and_documents.md, section 7, rules 1, 2 and 4.
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  orderDocuments, availableExamples, newestSnapshotTime, documentCounts, documentIconName,
} from '../src/ui/index.js';

const snap = (modified, nodes = 1, edges = 0) => ({ modified, nodes, edges });

test('shell-list-01: the current document is first, the others follow by the time of the newest snapshot', () => {
  const summaries = [
    { id: 'old', name: 'Old', saved: snap(100), draft: null },
    { id: 'current', name: 'Current', saved: snap(50), draft: null },
    { id: 'drafted', name: 'Drafted', saved: snap(10), draft: snap(400) },
    { id: 'new', name: 'New', saved: snap(300), draft: null },
  ];
  const ordered = orderDocuments(summaries, 'current');
  assert.deepEqual(ordered.map((entry) => entry.id), ['current', 'drafted', 'new', 'old']);
  // The input is not changed, and the summaries are the same objects.
  assert.deepEqual(summaries.map((entry) => entry.id), ['old', 'current', 'drafted', 'new']);
  assert.equal(ordered[0], summaries[1]);
  // Without a current document: by time alone; an unknown current id changes nothing.
  assert.deepEqual(orderDocuments(summaries, null).map((entry) => entry.id), ['drafted', 'new', 'old', 'current']);
  assert.deepEqual(orderDocuments(summaries, 'gone').map((entry) => entry.id), ['drafted', 'new', 'old', 'current']);
  // The same time keeps the given order.
  const tied = [{ id: 'a', saved: snap(5) }, { id: 'b', saved: snap(5) }, { id: 'c', saved: snap(5) }];
  assert.deepEqual(orderDocuments(tied, 'c').map((entry) => entry.id), ['c', 'a', 'b']);
  assert.deepEqual(orderDocuments(null, 'x'), []);
});

test('the newest snapshot is the draft or the save, whichever is newer', () => {
  assert.equal(newestSnapshotTime({ saved: snap(20), draft: snap(10) }), 20);
  assert.equal(newestSnapshotTime({ saved: snap(20), draft: snap(30) }), 30);
  assert.equal(newestSnapshotTime({ saved: null, draft: null }), 0);
  assert.equal(newestSnapshotTime(null), 0);
});

test('a row counts the draft when there is one, else the save, else what an example says', () => {
  assert.deepEqual(documentCounts({ saved: snap(1, 10, 20), draft: snap(2, 11, 21) }), { nodes: 11, edges: 21 });
  assert.deepEqual(documentCounts({ saved: snap(1, 10, 20), draft: null }), { nodes: 10, edges: 20 });
  assert.deepEqual(documentCounts({ id: 'example:karate', nodes: 34, edges: 78 }), { nodes: 34, edges: 78 });
  assert.deepEqual(documentCounts({}), { nodes: 0, edges: 0 });
});

test('examples are offered only while no document has their id', () => {
  const examples = [{ id: 'example:karate', name: 'Karate club' }, { id: 'example:miserables', name: 'Les Misérables' }];
  assert.deepEqual(availableExamples(examples, [{ id: 'a' }]).map((entry) => entry.id), ['example:karate', 'example:miserables']);
  assert.deepEqual(availableExamples(examples, [{ id: 'example:karate' }]).map((entry) => entry.id), ['example:miserables']);
  assert.deepEqual(availableExamples(null, []), []);
});

test('a glyph name gives its document icon; an unknown name gives network', () => {
  assert.equal(documentIconName('topics'), 'document-topics');
  assert.equal(documentIconName('club'), 'document-club');
  assert.equal(documentIconName('cast'), 'document-cast');
  assert.equal(documentIconName('network'), 'document-network');
  assert.equal(documentIconName('nothing-like-it'), 'document-network');
  assert.equal(documentIconName(undefined), 'document-network');
  // A registered icon of the host is its own glyph.
  assert.equal(documentIconName('lab.mark', { has: (name) => name === 'lab.mark' }), 'lab.mark');
});
