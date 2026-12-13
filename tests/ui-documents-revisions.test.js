// What the Workspace view reads of the document model: docs/ui/spec/11_views_project_and_data.md, section 2 (the
// History tab and the recovery draft switch). `draftsKey` names the key of the switch; the summary of the current
// document carries the times of its save, its previous save and its draft, and follows each operation.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DocumentController, DOCUMENT_DRAFTS_KEY } from '../src/ui/workspace/documents/DocumentController.js';
import { MemoryCatalog } from '../src/ui/workspace/documents/MemoryCatalog.js';
import { MemorySettings } from '../src/ui/core/settings/MemorySettings.js';

class FakeNetwork extends EventTarget {
  nodeCount = 3;
  edgeCount = 2;
  on(type, handler, options) {
    this.addEventListener(type, handler, options);
    return () => this.removeEventListener(type, handler, options);
  }
}

// The members of Helios the controller uses; a network file is JSON.
class FakeHelios extends EventTarget {
  network = new FakeNetwork();
  on(type, handler, options) {
    this.addEventListener(type, handler, options);
    return () => this.removeEventListener(type, handler, options);
  }
  async saveNetwork() { return new Blob([JSON.stringify({ nodes: this.network.nodeCount })]); }
  async serializeVisualizationStateAsync() { return {}; }
  async loadNetwork() {}
  async restoreVisualizationState() {}
  networkFile() { return { name: null, baseName: null, format: null }; }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('draftsKey names the key of "Keep a local recovery draft", which the controller registers', () => {
  const settings = new MemorySettings();
  const documents = new DocumentController({ helios: new FakeHelios(), catalog: new MemoryCatalog(), settings, window: null });
  assert.equal(documents.draftsKey, DOCUMENT_DRAFTS_KEY);
  assert.equal(documents.draftsKey, 'workspace.drafts');
  assert.ok(settings.entry(documents.draftsKey));
  documents.destroy();
});

test('the current summary carries the times of the save, the previous save and the draft', async () => {
  const settings = new MemorySettings();
  const documents = new DocumentController({ helios: new FakeHelios(), catalog: new MemoryCatalog(), settings, window: null, draftDelay: 5 });
  await documents.init();
  const first = documents.current();
  assert.ok(Number.isFinite(first.saved.modified));
  assert.equal(first.draft, null);
  await sleep(3);
  await documents.save();
  const second = documents.current();
  assert.ok(second.saved.modified >= first.saved.modified);
  assert.equal(documents.capabilities.previous, true);
  assert.ok(Number.isFinite(second.previous?.modified));
  // An edit, then the draft: the summary has its time, and the state says so.
  documents.markChanged('test');
  await documents.draft();
  assert.equal(documents.state, 'draft');
  assert.ok(Number.isFinite(documents.current().draft?.modified));
  // A revert discards the draft.
  await documents.revert();
  assert.equal(documents.current().draft, null);
  assert.equal(documents.changed, false);
  documents.destroy();
});
