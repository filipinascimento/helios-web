# Documents

A document is a workspace the user names, saves and switches: a network, its visual settings and the arrangement of the panels, under a name. The document model is optional. Without it an interface shows one network and keeps nothing of its own; with it the interface has a save state in the rail, a workspace switch, the History tab of the Workspace panel, and the commands that save and open workspaces.

## Turning documents on

```js
import { HeliosUI, MemoryCatalog } from 'helios-web/ui';

// The sessions of the instance's storage are the documents.
const ui = new HeliosUI({ helios, documents: true });

// Or a catalogue of your own choice, with options.
const other = new HeliosUI({
  helios: otherHelios,
  documents: { catalog: new MemoryCatalog(), drafts: true, confirmLeave: false, draftDelay: 1500 },
});
await ui.ready;
ui.documents.current();      // { id, name, icon, saved, draft, previous? }
```

| `documents` | Meaning |
| --- | --- |
| `true` | The sessions of `helios.storage` are the documents (`SessionCatalog`), when that storage keeps sessions. When it does not, the interface has no documents. |
| a catalogue | `MemoryCatalog`, `SessionCatalog`, or one of yours. |
| `{ catalog, drafts, confirmLeave, draftDelay }` | `drafts: false` writes no recovery draft; `confirmLeave: false` asks nothing when the page is left with unsaved changes; `draftDelay` is the wait after the last edit before a draft, in milliseconds (1500). Without `catalog` it is as `true`. |
| `false` or nothing | No documents. |

The option is off unless you give it, in every preset. `ui.documents` is `null` until `ui.ready` settles, which happens when the document to show is open. A start that fails sets `data-error` on the workspace, shows the reason as a notice that stays, and rejects `ui.ready`; the canvas keeps working.

At start the controller opens the active document of the catalogue (its draft if it has one), or creates the first document from what the engine shows, named after the network's file or "Untitled workspace".

## `DocumentController`

`ui.documents` is a `DocumentController`. Every operation that reads or writes runs after the previous one has settled. The controller dispatches events and shows nothing: the workspace shows the notices and the save button.

| Member | Meaning |
| --- | --- |
| `current()` | The current document's summary, or `null` before it starts. |
| `list()` | A promise of every document's summary. |
| `state` | The save state: `'saved'`, `'dirty'`, `'draft'`, `'saving'` or `'error'`. |
| `changed` | Whether the current document differs from its last save. |
| `busy` | Whether a switch, a create, a revert or an import runs. |
| `empty()` | Whether the current document has no network. |
| `capabilities` | What the catalogue keeps: `{ drafts, previous, thumbnails }`. |
| `catalog`, `examples`, `draftsKey` | The catalogue, the sample networks, and the settings key of "Keep a local recovery draft" (`'workspace.drafts'`). |
| `save()` | An explicit save: the last save becomes the previous one and the draft is discarded. |
| `draft()` | Writes a recovery draft if the document changed since its save. |
| `open(id)` | Switches: writes a draft of the current document if it changed, then shows the target. If the target cannot be shown, the current document is shown again and the error is thrown. |
| `newDocument(name)` | Creates an empty document and makes it current. |
| `addNetwork(name, network)` | Fills an empty current document with a network, or creates a new document with it. |
| `loadFile(file, format)` | Loads a network file into the current document and saves it. |
| `openExample(example)` | Opens an example's document, creating it the first time. |
| `rename(name, id)`, `duplicate(id)`, `remove(id)` | Rename; a copy named "{name} copy" that becomes current; delete a document that is not the current one. |
| `saveCopy(name)` | Saves what is shown as a new document, "{name} copy" by default, and keeps the current one open with its unsaved changes. The button "Save a copy" of "Manage workspace". |
| `revert()` | Back to the last save; the draft is discarded. |
| `previous()` | Swaps the last save and the one before it, and shows the one before (when the catalogue keeps it). |
| `exportFile(id)` | A promise of the portable file of a document (see [The portable file](#the-portable-file)). |
| `importFile(file)` | A new document from a portable file or a `.helios-workspace` file. |
| `markChanged(reason)` | Tells the controller the document changed, for changes it cannot see. |
| `destroy()` | Stops following edits, the draft timer and the leave listener. |

```js
await ui.ready;
const documents = ui.documents;
documents.addEventListener('helios-save-state', (event) => console.log(event.detail.state));
await documents.rename('Coauthors 2024');
await documents.save();
const all = await documents.list();
await documents.open(all[0].id);
```

What counts as an edit: the controller follows the engine's network, attribute, layout and camera events (camera moves by the user only), writes to the settings store with source `ui`, and the arrangement. Hovers, legend redraws and renderer bookkeeping are not edits. `DOCUMENT_EDIT_EVENTS` lists what it listens to.

### Save states

| State | Meaning |
| --- | --- |
| `saved` | The document is as it was last saved. |
| `dirty` | It changed since the last save. |
| `draft` | It changed, and a recovery draft of the changes is written. |
| `saving` | A save is running. |
| `error` | The last save failed. |

A recovery draft is written `draftDelay` milliseconds after the last edit, when the setting "Keep a local recovery draft" (`workspace.drafts`, on by default; its switch is in the History tab of the Workspace panel) is on and the catalogue keeps drafts. With `confirmLeave`, leaving the page in the state `dirty` asks first.

### Events

Dispatched on the controller, on `ui` and, bubbling, on the workspace element.

| Event | Detail |
| --- | --- |
| `helios-document-change` | `{ reason, id }`, `reason` one of `'open'`, `'rename'`, `'save'`, `'revert'`, `'create'`, `'copy'`, `'remove'`. `'copy'` gives the id of a copy saved beside the open document. On `ui` the detail also has `document`, the current summary. |
| `helios-save-state` | `{ state, previous }` on every change of `state`. |
| `helios-document-error` | `{ error, operation }` when a recovery draft written by the timer failed (`operation: 'draft'`). Errors of the methods are thrown to their callers instead. |

Views receive `refresh('document', { reason, id })` for each `helios-document-change`.

## Catalogues

A catalogue is where documents are stored. The controller keeps no data itself: it captures from the engine and writes through the catalogue.

### `MemoryCatalog`

Keeps documents in memory, for tests and for pages that store nothing. Every write is atomic. Options `delay` (a function that returns a promise, to simulate a slow store) and `failWrite` (a function that returns `true` for a write that should fail).

```js
import { MemoryCatalog } from 'helios-web/ui';

const catalog = new MemoryCatalog();
let writes = 0;
const flaky = new MemoryCatalog({
  delay: () => new Promise((resolve) => setTimeout(resolve, 20)),
  failWrite: () => ++writes === 3,
});
```

### `SessionCatalog`

One document is one session of the engine's storage: `new SessionCatalog({ helios })`, which `documents: true` makes for you. Its capabilities are drafts and, when the storage can capture one, thumbnails; it keeps no earlier save, so `previous()` returns `false` and History shows no "Previous save". The arrangement travels in the session as the settings key `ui.arrangement`.

In this version the engine saves the current session automatically as it changes, so a document of this catalogue goes from `dirty` to `saved` and not to `draft`, and `revert()` returns to what the engine last wrote.

"Keep a local recovery draft" drives that automatic saving. A catalogue may have the optional method `automatic(on)`: the controller calls it at `init()` and whenever whether it writes recovery drafts changes (the setting `workspace.drafts`, the `drafts` option, the catalogue's `capabilities.drafts`), and `destroy()` turns it on again. `SessionCatalog` implements it with `storage.setSessionAutosave(on)` (the engine key `session.autosave`): with drafts off an edit gives `dirty`, nothing is written until "Save workspace", and leaving the page asks first.

Without a document model (`documents: false`) the Workspace view shows the engine's session instead: the group "Session" with the switch "Auto sync network persistence" (`network.persistence.autosave`), the sync status and "Sync now".

### A catalogue of your own

A catalogue implements the `DocumentCatalog` interface. Every method returns a promise. `isDocumentCatalog(value)` checks the shape.

| Member | Meaning |
| --- | --- |
| `list()` | Every document's summary: `{ id, name, icon, saved, draft, previous?, thumbnail? }`, where `saved`, `draft` and `previous` are `{ modified, nodes, edges }` or `null`. |
| `read(id, which)` | One snapshot (`'saved'`, `'draft'` or `'previous'`), or `null`. |
| `write(id, which, snapshot, summary, options)` | Writes `'saved'` or `'draft'` and the `name` and `icon` of `summary`; creates the document when the id is new. Writing `'saved'` moves the last save to `previous` (when kept) and discards the draft, in one atomic step. `options.beside` is `true` for a copy saved beside the open document (`saveCopy()`): a catalogue that writes through the engine leaves the engine on the open document; one that stores the snapshot it is given ignores it. |
| `rename(id, name)`, `remove(id)`, `discardDraft(id)` | |
| `activeId()`, `setActiveId(id)` | The document to open at start, remembered across reloads. |
| `capabilities` | `{ drafts, previous, thumbnails }`: what the views show. |
| `subscribe(listener)` | Optional: calls `listener` when the list changed elsewhere (another tab). |
| `capture(helios, { arrangement, empty })` | Optional: makes the snapshot the controller writes, for a catalogue backed by the engine's storage. |

A snapshot is `{ modified, nodes, edges, empty?, network, format?, view, arrangement, apply? }`: `network` is the network bytes (`ArrayBuffer` or `Blob`, BXNet unless `format` says otherwise, `null` when empty), `view` the engine's visualization state, `arrangement` the arrangement model's snapshot. A snapshot read from a catalogue may have `apply(helios)`, which the controller then calls instead of loading `network` and `view` itself.

```js
import { summaryOf, HeliosUI } from 'helios-web/ui';

class ServerCatalog {
  constructor(baseUrl) {
    this.baseUrl = baseUrl;
    this.capabilities = { drafts: true, previous: false, thumbnails: false };
  }

  async list() {
    const records = await (await fetch(`${this.baseUrl}/documents`)).json();
    return records.map((record) => summaryOf(record, { previous: false }));
  }

  async read(id, which) {
    const response = await fetch(`${this.baseUrl}/documents/${id}/${which}`);
    if (response.status === 404) return null;
    const { meta, view, arrangement } = await response.json();
    const network = await (await fetch(`${this.baseUrl}/documents/${id}/${which}/network`)).arrayBuffer();
    return { ...meta, view, arrangement, network };
  }

  async write(id, which, snapshot, summary) {
    const { network, ...rest } = snapshot;
    const body = new FormData();
    body.append('snapshot', JSON.stringify(rest));
    body.append('summary', JSON.stringify(summary));
    if (network) body.append('network', new Blob([network]));
    await fetch(`${this.baseUrl}/documents/${id}/${which}`, { method: 'PUT', body });
  }

  async rename(id, name) { await fetch(`${this.baseUrl}/documents/${id}`, { method: 'PATCH', body: JSON.stringify({ name }) }); }
  async remove(id) { await fetch(`${this.baseUrl}/documents/${id}`, { method: 'DELETE' }); }
  async discardDraft(id) { await fetch(`${this.baseUrl}/documents/${id}/draft`, { method: 'DELETE' }); }
  async activeId() { return localStorage.getItem('lab.active') ?? null; }
  async setActiveId(id) { localStorage.setItem('lab.active', id); }
}

const ui = new HeliosUI({ helios, documents: new ServerCatalog('/api') });
```

A write must be atomic: after a failure the record is what it was. A catalogue that cannot promise this says so in its documentation. `snapshotInfo`, `summaryOf`, `newDocumentId`, `SNAPSHOT_KINDS` and `DOCUMENT_CHANGE_REASONS` are exported helpers.

The controller can also be used without a workspace: `new DocumentController({ helios, catalog, arrangement, settings })`, then `await documents.init()`.

## Examples

Sample networks the document list offers until each is opened. The library ships none.

```js
const ui = new HeliosUI({
  helios,
  documents: true,
  examples: [
    {
      id: 'example.karate',
      name: 'Karate club',
      icon: 'club',
      nodes: 34,
      edges: 78,
      async load() {
        const network = await loadKarateNetwork();
        return { network, configure: (instance) => instance.behavior.layout.type('gpu-force') };
      },
    },
  ],
});
```

`load()` resolves to `{ network, configure? }`; the first open creates a document with the example's id. The icon is a glyph name (`'network'`, `'topics'`, `'club'`, `'cast'`) or a registered icon.

## The empty workspace

A new document has no network. While `ui.documents.empty()` is true the workspace is empty: it has `data-empty`, its `empty` property is `true`, and it dispatches `helios-empty-change` (`{ empty }`) on entering and leaving the state.

- A cover hides the graph (the engine keeps the network it holds), and the canvas toolbar is hidden.
- The capability `network` reads `false`: panels that need a network are disabled in the rail, the counts read 0, and tools and commands that need a network are not enabled.
- The middle of the canvas shows "Add a network" with "Open network…", "Import tables…" and "Generate…", which run `network.open`, `network.import-tables` and `network.generate`.
- `ui.open(id)` of a panel that needs a network opens the Workspace panel instead.
- On entering, a running layout stops, running analyses are cancelled and the Workspace panel opens at its Overview tab, in the place of the panels that need a network. On leaving because the document got its network, the graph is framed and the Overview stays open; on leaving because another document was opened, that document shows the panels it was saved with.
- Nothing else opens the Overview by itself: opening a document or an example, duplicating one, and importing or generating into a document that has a network leave the panels as they are. A panel that the workspace opens for the empty state is not an edit of the document.

`openNewWorkspaceDialog(scopeElement)`, `openGenerateDialog(scopeElement)` and `openImportTablesDialog(scopeElement)` open the three dialogs from your own buttons; each resolves with whether something was made. With documents their result goes to `documents.newDocument` or `documents.addNetwork`; without them Generate and Import replace the network of the instance.

## The workspace switch, list and manage dialog

While the workspace has documents, `<helios-document-switch>` stands in the rail: it shows the current document and opens the list in a drawer headed "Workspaces". In the collapsed rail it shows the glyph over the word "Library".

`<helios-document-list>` lists the documents (the current one first, then the newest) and the examples not yet opened. Its property `documents` is a controller. It fires `helios-document-open` (`{ id }`), `helios-document-manage` (`{ id }`), `helios-document-new`, `helios-document-import` and `helios-example-open` (`{ id, example }`); the switch handles them. Use the list alone in a page of your own:

```js
const list = document.createElement('helios-document-list');
list.documents = ui.documents;
list.addEventListener('helios-document-open', (event) => ui.documents.open(event.detail.id));
```

`openManageDialog(scopeElement, id)` opens the dialog of one document: Rename, Duplicate, Download (the portable file), Save workspace (the current document) and Delete (another document, after a question). A failure is shown inside the dialog, which stays open.

## Files and host hooks

The interface opens and saves files through one service, `ui.files`: the browser's file chooser and downloads by default, or the hooks of a host that owns files (a desktop shell, a notebook).

```js
const ui = new HeliosUI({
  helios,
  files: {
    async open({ accept, purpose }) {
      return pickFileWithMyDialog(accept, purpose);    // a File, a Blob with a name, or null
    },
    async save(blob, name, { purpose }) {
      await writeFileWithMyDialog(blob, name, purpose);
    },
  },
});
await ui.files.save(new Blob(['id,degree\n'], { type: 'text/csv' }), 'degrees.csv', { purpose: 'table' });
```

`purpose` is `'network'`, `'workspace'`, `'table'` or `'figure'`. With an `open` hook the interface never creates a file input; with a `save` hook it never creates a download link. Figures from the Export panel, portable files from the manage dialog and network files all go through it. `<helios-scope files>` sets the hooks for a scope. `ui.capabilities.set('files', false)` hides everything that opens or saves files.

The engine's own decisions about loading go through `helios.setHostHooks({ confirmNetworkLoad, confirmUnsyncedSession })`, which returns the function that removes the hooks. An interface without a document model registers them itself when it is built and removes them when it is destroyed: a network dropped on the canvas, or opened with "Open network", first asks "Open Network" when the current session has work that is not synced ("Not synced yet." or "Last synced {time}.", and why), and asks again before going on if the engine cannot sync it. With a document model nothing is asked: the network becomes a new document and the previous one is kept. A file dropped on the canvas goes the same way: the interface sets the hook `openNetworkFile`, the engine hands it the dropped file and loads nothing itself, and the file is opened by the command `workspace.open`. A host with its own list of documents can set the same hook: `helios.setHostHooks({ openNetworkFile: ({ source, sourceName, format }) => myDocuments.open(source) })`.

A network file opened as a new document (`importFile`, `addNetwork`, `openExample`) starts from the default mappings of the view, not from those of the document shown before; the state a file carries is applied on top.

## The portable file

`documents.exportFile(id)` gives one file that holds a whole document: the engine's network file (`.zxnet`, `DOCUMENT_PORTABLE_FORMAT`) with the visualization state attached, and the arrangement in that state as the key `ui.arrangement`. "Download" in the manage dialog and the Workspace tab of the Export panel save it. `documents.importFile(file)` reads it back as a new document; the command `workspace.open` does so for a file the user chooses. A `.helios-workspace` file written by the design preview is read too (`readStudioWorkspace`); the library never writes that format.
