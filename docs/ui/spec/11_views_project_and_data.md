# Views: project and data

A view is the content of a panel. This file specifies the abstract class every built-in view extends, and four views: Workspace, Network data, Inspect & select, and Analyze. The views of appearance and output are in [12_views_appearance_and_output.md](12_views_appearance_and_output.md).

Read [00_conventions.md](00_conventions.md) (section 6 is the template used here), [04_settings.md](04_settings.md), [05_panels.md](05_panels.md) and [09_data_and_charts.md](09_data_and_charts.md) first.

- **Mockup:** [`builtin-panels.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/builtin-panels.js), [`network-views.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/network-views.js), [`analysis-view.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/analysis-view.js), [`analysis-methods.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/analysis-methods.js), [`workspace-overview.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/workspace-overview.js), `workspaceView` in [`studio.js` 699 to 757](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L699-L757).
- **Current:** the Data, Filter, Metrics and Debug panels built inline in [`HeliosUI.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/HeliosUI.js); [`SelectionPanel.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/SelectionPanel.js) (1,661 lines); [`InspectorPanel.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/InspectorPanel.js); [`SelectionBehavior.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/behaviors/SelectionBehavior.js), [`HoverBehavior.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/behaviors/HoverBehavior.js), [`FilterBehavior.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/behaviors/FilterBehavior.js).
- **Keys:** state keys are from [`reference/state-keys.json`](reference/state-keys.json); mockup keys and defaults from [`reference/controls.json`](reference/controls.json).

## Contents

| # | Part | Id | File |
| --- | --- | --- | --- |
| 1 | [`HeliosView`](#1-heliosview) (abstract) | | `views/HeliosView.js` |
| 2 | [Workspace view](#2-workspace-view-workspace) | `workspace` | `views/WorkspaceView.js` |
| 3 | [Network data view](#3-network-data-view-data) | `data` | `views/DataView.js` |
| 4 | [Inspect & select view](#4-inspect--select-view-inspect) | `inspect` | `views/InspectView.js` |
| 5 | [Analyze view](#5-analyze-view-analyze) | `analyze` | `views/AnalyzeView.js` |
| 6 | [Tests to port](#6-tests-to-port) | | |
| 7 | [Open questions](#7-open-questions) | | |

---

## 1. `HeliosView`

Abstract · extends `HeliosElement` · `src/ui/views/HeliosView.js`

The class behind every built-in panel's content. A panel creates one view element and asks it to draw a tab. The class exists so that a view is written the same way by the library and by a host, and so that a host can vary a built-in view by subclassing it or by adding to it.

### Reference

- **Mockup:** views are functions `view(tab, ui, helios, { signal })` that return elements, mounted by `({ body, tab, ui, helios, signal }) => body.append(...view(...))` ([`builtin-panels.js` 6 to 10](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/builtin-panels.js#L6-L10)); a panel empties its body and draws the tab again when something changes (`paint`, [`studio.js` 539 to 567](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L539-L567)).
- **Earlier files:** the member table in [conventions 4](00_conventions.md), the `PanelSpec` in [architecture 8.2](01_architecture.md#82-collections-and-their-entries), the recipes in [15, sections 6 and 7](15_extending_and_reuse.md).

### Static members

| Member | Type | Description |
| --- | --- | --- |
| `tag` | string | the element's tag, `helios-<id>-view` for built-ins |
| `id` | string | the panel id |
| `title`, `shortName` | string | header title and rail label |
| `group` | string | `Project`, `Data`, `View` or `Output` |
| `icon`, `tabIcons` | string, object | icon names |
| `tabs` | `Record<tabId, label>` | absent for a view with no tabs |
| `openTab` | string | the tab shown first; default the first of `tabs` |
| `sections` | `Record<id, { name, tab }>` | groups that can open as panels ([panels 7](05_panels.md#7-sections-that-open-as-panels)) |
| `columns` | `Record<tabId, boolean>` or boolean | tabs whose groups flow into columns in a row dock ([panels 6](05_panels.md#6-helioscolumns)) |
| `width` | number | preferred width, default 322 |
| `requires` | string[] | capabilities; the panel is disabled in the rail without them |
| `keys` | string[] | the state keys and prefixes the view shows; read by the parity test ([16_testing.md](16_testing.md)) |
| `resolveTab(tab, context)` | function | maps an old or alias tab id to a real one |

`ui.panels.register(SomeView)` reads these into a `PanelSpec`.

### Instance members

| Member | Description |
| --- | --- |
| `helios`, `settings`, `registry`, `workspace` | from context; `helios` may be undefined |
| `tab` | the active tab id, or `null` |
| `panel` | the `HeliosPanel` that holds the view, or `null` when a host mounted the view directly |
| `activate({ tab, signal, params })` | draws a tab. Called by the panel; a host that mounts a view itself sets the `tab` attribute instead. `params` is the object given to `ui.open` ([05, section 8.3](05_panels.md#83-opening)); a view reads the keys it knows. |
| `refresh(reason, detail)` | called when something the view may show has changed; the default redraws the active tab. See "What causes a redraw". |
| `renderSection(id, { signal })` | returns the element of one section without drawing the rest; the default draws the section's tab into a detached element and takes the group out ([panels 7, rule 5](05_panels.md#7-sections-that-open-as-panels)) |
| `signal` | aborts when the tab changes or the view is removed |

### What a subclass writes

| Method | Returns | When |
| --- | --- | --- |
| `render<Tab>Tab(ui, { signal })` | an element, an array of elements, or a promise of either | for the tab with that id in Pascal case: `renderCameraTab` for `camera` |
| `renderContent(ui, { signal })` | the same | for a view with no tabs |
| `render<Group>Group(ui, context)` | one element | by convention, one method per group, so that a subclass replaces one group and keeps the rest |
| `refresh(reason, detail)` | | to react more finely than a redraw |

`ui` is the settings builder of [04, section 9](04_settings.md): `ui.group`, `ui.setting`, `ui.row`, `ui.more`, `ui.action`, `ui.columns`, `ui.part`.

Standalone panel actions align to the end of the row, including when they wrap. Actions that submit fields use the control column so their edges match the fields above. Workspace import buttons fill their rows.

### Groups have ids

Every group a built-in view draws has an id, unique within its tab. The builder takes it with the title, `ui.group({ id: 'shading', title: 'Shading' }, ...children)`; a group made with a plain title gets the title in kebab case ("Network summary" gives `network-summary`), and `ui.part(id, title, ...)` uses the section id. The id is the group element's `groupId` property and `group-id` attribute ([04, section 5](04_settings.md#5-heliossettinggroup)). It is public API: `ui.panels.extend(panelId, { tab, before, after })` places a host's group beside it, `ui.panels.configure(panelId, { hiddenGroups })` hides it, and a section that opens as a panel is the group whose id is the section's id. Each view below lists its group ids.

### Drawing

1. **One tab at a time.** `activate` aborts the previous tab's signal, empties the body, calls the tab's method, and appends what it returns in order. The body is the panel's `HeliosColumns` when the tab declares columns, else the scroll area.
2. **Contributions.** After the view's own groups, the groups registered with `ui.panels.extend` for this tab are drawn and placed by their `before` and `after`. A contribution whose target id does not exist goes to the end, with one console warning in development.
3. **Async tabs.** A tab method may be async. While it is pending the body shows nothing for 150 milliseconds, then a `status` "Loading…". If the signal aborts before the promise settles, its result is discarded and its error ignored. **Mockup:** the analysis test's cancel case; [core-life-03](01_architecture.md#15-errors-and-lifetimes).
4. **Errors.** A tab method that throws shows a message in the body ("This tab could not be shown." with the error's message below and a "Try again" button), logs the error once, and leaves the panel, its tabs and the other panels working. **New**
5. **Empty states.** A view whose capability is missing does not draw a broken tab: `requires` disables it in the rail, and a view opened anyway by a host shows "Open a network to use {title}." **Mockup:** `show` opens the Workspace overview instead ([`studio.js` 516](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L516)).

### What causes a redraw

The workspace calls `refresh(reason, detail)` on the views of open panels. The default implementation redraws the active tab for the reasons in the view's `static refreshOn`, and ignores the others.

| Reason | When | Default `refreshOn` |
| --- | --- | --- |
| `network` | `network:replaced`: another network is shown | yes |
| `attributes` | an attribute was defined or removed | no |
| `topology` | nodes or edges were added or removed | no |
| `selection` | the selection changed | no |
| `dimension` | `scene.dimension` changed | no |
| `editing` | `editing:changed` | no |
| `capabilities` | a capability appeared or went | yes |
| `document` | the document was renamed, saved or reverted | no |

Rules:

1. **Bound controls never need a redraw.** A control bound to a key follows the store by itself ([architecture 7.2](01_architecture.md#72-what-a-bound-control-does)). A redraw is for a change of structure: other rows, other options.
2. **A redraw keeps the user's place.** Before a redraw the view records the scroll position of each scroll region, the set of open folds (by group id and title), and the focused control (by key, else by its group id and its index among the group's controls); after it, they are restored. Focus that cannot be restored goes to the tab. **Mockup:** the mapping view keeps its open folds across a redraw ([`style-views.js` 214 to 216](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/style-views.js#L214-L216)) and the board its list positions ([`mapping-board.js` 492 and 540 to 541](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/mapping-board.js#L540-L541)); every other view starts again from the top. Scroll and focus for every view are **New**.
3. **Redraws are batched**: at most one per frame per view, and none while the panel is hidden (collapsed, on a tab that is not shown, or in a sheet at its smallest size). A hidden view that missed a reason redraws when it is shown.
4. **A component that follows the network itself** (the data table, the inspector grid, the board) is not redrawn for the reasons it handles; the view's `refreshOn` leaves them out.

### Example

The class form is in [15, section 6.3](15_extending_and_reuse.md). A variation of a built-in view:

```js
import { SceneView } from 'helios-web/ui';

class LabSceneView extends SceneView {
  static tag = 'lab-scene-view';
  renderShadingGroup(ui, context) {
    const group = super.renderShadingGroup(ui, context);
    group.append(ui.setting('lab.shading.rimLight'));
    return group;
  }
}
ui.panels.register(LabSceneView);   // same id, 'scene': it takes the built-in's place in this workspace
```

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| views-view-01 | Registering a view class gives a panel with its title, tabs, sections and width, and `activate` calls the method named after the tab. | Unit test with a sample view |
| views-view-02 | Switching tabs while an async tab is pending shows only the new tab; the old promise's result is not appended. | core-life-03; port of the cancel case |
| views-view-03 | A tab method that throws shows the message and "Try again"; other tabs and panels still work. | Browser test |
| views-view-04 | A redraw keeps the scroll position, the open folds and the focused control. | Browser test: focus a field in an open fold, cause `refresh('network')`, compare |
| views-view-05 | A contribution with `after: 'shading'` is drawn directly after that group; with an unknown target, at the end. | Unit test |
| views-view-06 | `configure({ hiddenGroups, hiddenTabs, tabOrder })` hides and orders without touching the view class, in one registry only. | Unit test with two workspaces |
| views-view-07 | A subclass that overrides one group method changes that group only. | The example above |
| views-view-08 | Ten `refresh` calls in one frame draw once; a collapsed panel draws nothing until it is expanded. | Counter in a sample view |
| views-view-09 | Every group of every built-in view has a `group-id` that is listed in its specification, and every listed id exists. | Test generated from the tables of 11 and 12 |
| views-view-10 | Every key in a built-in view's `static keys` exists in the state registry, and every registered key with a controller appears in some view. | The parity test |

---

## 2. Workspace view (`workspace`)

The document as a whole: its names, its size, how to bring data in, and its saved revisions.

- Title "Workspace", rail label "Overview", group Project, width 322. Tabs: `contents` Overview, `import` Import, `history` History. `resolveTab`: `documents` gives `contents`; `debug` gives `history` with the Diagnostics fold open.
- **Mockup:** `workspaceView`, [`studio.js` 699 to 757](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L699-L757); [`workspace-overview.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/workspace-overview.js); the diagnostics, [`view-views.js` 371 to 383](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/view-views.js#L371-L383).
- **Current:** the Session tab of the Data panel, the resume prompt, and the Debug panel.
- **Pictures:** [`panel-workspace-contents`](reference/images/panel-workspace-contents.png), [`panel-workspace-import`](reference/images/panel-workspace-import.png), [`panel-workspace-history`](reference/images/panel-workspace-history.png).
- The document model (names, saving, drafts, revisions) is in [13_shell_and_documents.md](13_shell_and_documents.md). This view only shows it. `requires`: none for the panel; each group states its own.

### Tab: Overview (`contents`)

| Group (id) | Label | Control | State key | Default | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Names (`names`) | Workspace name | text field, required | the document's name ([13](13_shell_and_documents.md)) | | | Bound |
| Names | Network name | text field | a network attribute: the first of `title`, `name`, `_studio_network_name` that is a String, else the first of the three that does not exist | empty | | Bound |
| Measures (`measures`) | Nodes, Edges, Network type, Mean degree | [stat list](09_data_and_charts.md#106-heliosstatlist) | read from the network | | | Bound |
| Session (`session`) | Auto sync network persistence | switch | `network.persistence.autosave` | `false` | | Bound |
| Session | the sync status: "Unsynced positions", "Not synced yet." or "Last synced {time}.", and the reason when auto sync was turned off for size | text, `role="status"` | read from `helios.storage.persistenceStatus()` | | | Current only |
| Session | Sync now | button | `helios.storage.sync(...)` | | | Current only |

Rules:

1. **A name field commits on Enter or on leaving it.** An empty name restores the previous one. Escape restores and leaves the field. A rename that fails (a duplicate name, storage refused) restores the previous name and shows the reason as a notice. **Mockup:** `nameField`, `workspace-overview.js` 4 to 28.
2. **The network name** is written with `network.networkAttribute(key, name, { type: 'string' })` and marks the document changed. The library uses `title` or `name`; it reads `_studio_network_name` from files the mockup wrote and does not create it. **Mockup:** lines 35 to 45.
3. **Measures** follow `topology:changed`. "Mean degree" is `2m / n` for an undirected network; for a directed one the label is "Mean out-degree" and the value `m / n`. Numbers use the locale's grouping and at most two decimals. **Mockup:** lines 46 to 61.
4. With no network: "No network loaded." and the Import tab's actions below it. **Mockup:** line 63; the actions are **New** (the mockup shows only the sentence).
5. The Workspace name row needs the `sessions` capability; without it (a host with no storage) the group shows the network name only.
6. **The group Session** is drawn only without a document model (`documents: false`, or a storage that gives none) and with an engine storage that keeps sessions: the sync row of the 0.12 Data panel. The switch is disabled, with the engine's reason as its tooltip, while the engine turned auto sync off for size. With a document model the save state, "Save workspace" and the drafts switch are its counterpart.

### Tab: Import (`import`)

Columns in a row dock. Needs the `files` capability; without it the tab is not listed.

| Group (id) | Label | Control | Action | Status |
| --- | --- | --- | --- | --- |
| Network file (`network-file`) | Open a network… | button | command `network.open`; below it the text "XNet, BXNet, ZXNet, GML or GT." | Bound |
| Workspace file (`workspace-file`) | Open a workspace… | button | command `workspace.open` | Bound |
| Create (`create`) | Import node & edge tables… | button | command `network.import-tables` (the dialog "Import tables") | Bound |
| Create | Generate network… | button | command `network.generate` (the dialog "Generate network") | Bound |
| Create | New network… | button | command `workspace.new` (the dialog "New workspace") | Bound |

Rules:

1. The list of formats is read from the engine's importers, not written in the view. **New**
2. The three dialogs are specified with the document model in [13](13_shell_and_documents.md). Each ends by opening the new document, with the notice "Opened {name}" ("Created workspace" for a new empty one). The panels stay as they are; a new empty document shows this panel's Overview ([13, section 4](13_shell_and_documents.md), "The empty workspace", rule 5). **Mockup:** `createFromGraph`, `studio.js` 788 to 797; `newDialog`, 771 to 780.
3. A file can also be dropped on the canvas or on this tab; the tab shows a dashed outline while a file is dragged over the window. **Current:** the canvas drop of the app. **New** for the tab.

### Tab: History (`history`)

| Group (id) | Label | Control | Action | Status |
| --- | --- | --- | --- | --- |
| Saved revisions (`revisions`) | Last explicit save | a list button: the label, and the time of the save below it | pressing it reverts to the last save; notice "Restored last save" | Bound |
| Saved revisions | Previous save | a list button of the same form | shown when a previous revision exists; notice "Restored previous revision" | Bound |
| Saved revisions | Current draft | the text "Current draft · {time}" | shown when a recovery draft exists | Bound |
| Saved revisions | Keep a local recovery draft | switch | the state key `workspace.drafts` (on by default); the mockup kept it in the Overview tab (`localStorage` `helios-studio.autodraft`) | Bound |
| Diagnostics (`diagnostics`), a fold | Tracked states, State changes, UI changes, Persistence changes, Network status, Session | read-only values | from `helios.storage.debugStats({ windowMs: 300000, includeRecent: false, includeKeys: false, includeNetworkData: false })` | Bound |
| Diagnostics | Refresh counts | button | reads again | Bound |

Rules:

1. Restoring asks first when the document has unsaved changes: "Discard changes since the last save?" with "Restore" and "Cancel". **New:** the mockup restores at once. A list button's accessible name says what it does: "Restore last explicit save, {time}". **New:** the mockup's name is the label and the time.
2. Times are shown as a time of day for today and as a date and time otherwise, with the full date as the tooltip. **New:** the mockup always shows the time of day.
3. The Diagnostics group is headed "Last 5 minutes" inside the fold. It is not shown with no network. **Mockup:** `studio.js` 755.
4. `ui.open('debug')` opens this tab with the fold open, so the 0.12 Debug panel keeps an address ([14_compatibility.md](14_compatibility.md)).

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| views-workspace-01 | Renaming the workspace updates the header, the document switch and the stored document; an empty name is restored. | Browser test |
| views-workspace-02 | Typing a network name writes a String network attribute and marks the document unsaved. | Browser test |
| views-workspace-03 | Adding a node updates "Nodes" and "Mean degree" without a redraw of the tab. | Element identity |
| views-workspace-04 | The panel has no button named "Open network" or "Save network"; those are in the rail. There is exactly one button on the page whose name ends in "Save workspace" (the save item, "Saved. Save workspace"). | Port of `network-overview.mjs` lines 21 to 25 |
| views-workspace-05 | Without the `files` capability the Import tab is absent; without `sessions`, the Workspace name and History are absent. | Unit test with a stub host |
| views-workspace-06 | Pressing "Last explicit save", with unsaved changes, asks first; after it the document equals the saved one. | Browser test |
| views-workspace-07 | `ui.open('debug')` shows the History tab with Diagnostics open. | panels-panel-06 |

---

## 3. Network data view (`data`)

What is in the network: a summary, the tables of nodes and edges, and the attributes.

- Title "Network data", rail label "Data", group Data, width 390. Tabs: `network` Network, `nodes` Nodes, `edges` Edges, `fields` Attributes. `requires: ['network']`.
- **Mockup:** `dataView`, [`network-views.js` 108 to 203](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/network-views.js#L108-L203); the tables, [`data-table.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/data-table.js); test [`network-overview.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/network-overview.mjs).
- **Current:** the Stats and Attributes tabs of the Data panel. There are no tables.
- **Pictures:** [`panel-data-network`](reference/images/panel-data-network.png), [`panel-data-nodes`](reference/images/panel-data-nodes.png), [`panel-data-edges`](reference/images/panel-data-edges.png), [`panel-data-fields`](reference/images/panel-data-fields.png), [`row-data-nodes`](reference/images/row-data-nodes.png).

### Tab: Network (`network`)

| Group (id) | Label | Control | State key | Default | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Network summary (`summary`) | Type | text: "Directed" or "Undirected" | read | | | Bound |
| Network summary | Browse {n} nodes, Browse {m} edges | two count buttons of a [stat list](09_data_and_charts.md#106-heliosstatlist) | | | | Bound |
| Network summary | Editable network | switch, the last item of the line | to register: `editing.enabled`, bound to `helios.editing()` | `false` | `inspector.edit` | Bound |
| Metrics (`metrics`), headed "Metrics" | Mean degree | text | read | | | Bound |
| Metrics | (list) | one row per result of the network's analysis book: the method, its output attribute (a button), the method's `summarize`, a note, and Recalculate {label} | `registry.analysis.book(network)` | | | **New** |
| Metrics | Calculate metrics in Analyze | quiet button, while nothing was calculated: `panel.open` with `{ id: 'analyze' }` | | | | **New** |

Rules:

1. **The summary is one line**: the type, then the two counts, in that order and on one baseline. Each count is a button 44 to 85 pixels wide with no border, at least 36 high on a phone; the number is large and the word below it. Pressing one shows the Nodes or Edges tab. The group has the role `group` and the name "Network summary". **Mockup:** `data-table.css` 113 to 142; `network-overview.mjs` lines 18 to 38 and 43 to 48.
2. **Editable network** turns the engine's editing on and off. With it on, the edit tools appear in the canvas toolbar ([08, section 4](08_bars_and_tools.md)) and the Inspector's values become controls. The switch is here and nowhere else: the Inspector has no editing switch of its own. The value is saved with the workspace. **Mockup:** `network-overview.mjs` lines 49 to 76.
   **New:** the switch is the last item of the summary group, a settings row of the store (`ui.setting('editing.enabled')`, with its mark). It stands on the line of the type and the counts, at its right end, when the panel is wide enough; otherwise it goes to the next line and stays at the right end. It is at least 36 pixels high on a phone. The separate group `editing` of the mockup is gone (the owner's request: in a small panel the switch was lost at the bottom of the tab).
3. The tab never scrolls sideways, in a panel of 300 and 390 pixels and on a phone. **Mockup:** line 38.
4. **Metrics. New.** The group lists the mean degree (read from the network, always current), then every result the workspace keeps for the network shown ([5.3, rule 9](#53-tab-analysis-metrics)): one row per method and output attribute, in the order they were first calculated. A row shows the method's label, its output attribute as a button that shows it in the Attributes tab (`inspectField('node', name)`), and the one line its method's `summarize` makes of the result ([5.1](#51-the-method-contract)); a method without `summarize` has a row without a value. The row is named, in its button, "{method}" or "{method} · {attribute}" when the attribute is not the method's id, as the Analyze view names a result.
5. **Out of date.** While `reportState` is not `current` the row says so in words ("Network changed · recalculate", "Output attribute changed · recalculate"), its value is muted, and it has an icon button "Recalculate {label}" with that tooltip, which runs the method again with the result's own parameters (`runAnalysis`). While the method runs, each of its rows shows the run's message ("Calculating…", "{current} / {total} {unit}") and the button is "Cancel {label}"; a run that records nothing leaves its message ("Canceled", an error) in the row. A finished run replaces the row's value and clears the note. A current row has no button.
6. **In place.** The group follows the book (`book.subscribe`), `topology`, `attributes` and `network`, and the `attribute:changed` events of the attributes its results depend on; it patches the rows that changed, adds a row at the end for a new result and removes the row of a result that is gone. It never draws the tab again. Another network shows the rows of its own book.
7. While nothing was calculated the group offers one quiet action, "Calculate metrics in Analyze", which runs `panel.open` with `{ id: 'analyze' }`. It is hidden when the scope has no such command or no panel `analyze`.
8. The book lives in memory for the session ([5.3, rule 13](#53-tab-analysis-metrics)): after a reload the attributes a method wrote are in the network, but they are not listed as metrics until they are calculated again.

### Tabs: Nodes (`nodes`) and Edges (`edges`)

Each tab is one [`HeliosDataTable`](09_data_and_charts.md#4-heliosdatatable) with `scope` `node` or `edge`, filling the panel.

| Part | Behaviour | Mockup |
| --- | --- | --- |
| column heading | shows that attribute in the Attributes tab (`ui.inspectField(scope, name)`) | `data-table.js` 105 to 110 |
| a double click or Enter on a row | selects the element and opens Inspect & select at the Inspector | lines 119 to 131 |
| foot action "Inspect selection" | opens Inspect & select at the Inspector; disabled with no selection | line 73 |
| search text and "Selected rows" | kept in `data.<scope>.query` and `data.<scope>.selectedOnly` for the session. **New:** the mockup forgets them when the tab changes. | |

Only the table viewport scrolls. Search, selection controls and the footer stay visible. A row dock initially reserves `23dvh` for the viewport. When resized, the expanded panel keeps room for a heading and one row within the dock height limit.

### Tab: Attributes (`fields`)

The table spans the panel in every dock. Rows scroll under opaque, sticky headings while the scope controls stay in place. The eye button beside Scope toggles internal attributes for this tab and stays pressed across tab changes. Its tooltip and accessible name are "Show internal attributes".

| Group (id) | Label | Control | State key | Default | Options | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Attributes (`attributes`) | Scope | select | UI state `data.fields.scope` | All | All, Node, Edge, Network | `data.fields.scope` | Bound |
| Attributes | (list) | [`HeliosAttributeList`](09_data_and_charts.md#7-heliosattributelist) | UI state `data.fields.active` | none | | `data.fields.active` | Bound |
| Selected row | Description | text while reading, textarea while editing | network metadata | empty | | | Bound |
| Attributes (`internal`) | Show internal attributes | eye toggle | UI state `data.fields.hidden` | `false` | | `data.fields.hidden` | Bound |

Rules:

1. A click on a row opens its description. A second click on that row or a click outside the rows clears the selection. Clicking another attribute switches directly to it.
2. `ui.inspectField(scope, name)` (from a table heading, from the Inspector, from the mapping editor's "View attribute data") opens this tab with that attribute chosen and "All" in the Scope select. It is a method of the workspace, and the same call is on the render context. **Mockup:** `inspectField`, [`studio.js` 613 to 619](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L613-L619).
3. The list follows `attribute:defined` and `attribute:removed` by itself.
4. Descriptions are plain text in the optional network String attribute `_helios_attribute_descriptions`. It contains a JSON object keyed by scope and exact name, for example `{"node.weight":"Mass in grams","edge.weight":"Distance in metres"}`. Dots in names are preserved. Editing writes through immediately. Clearing the last note removes the metadata attribute. An incompatible existing field is left untouched.

### Group ids

`summary` and `metrics` belong to Network. The `attributes` group contains the scope and visibility controls and the inline list. The table tabs have no groups; a contribution to them is placed in the table's `actions` slot.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| views-data-01 | The summary shows the type and the two counts on one line, in order, with the stated widths; on a phone each is at least 36 high. | Port of `network-overview.mjs` lines 26 to 37 |
| views-data-02 | Enter on "Browse 119 nodes" selects the Nodes tab; the same for edges. | Port of lines 43 to 48 |
| views-data-03 | "Editable network" (in the summary group) off by default; on, the "Add node" tool appears; off again, it goes. | Port of lines 49 to 53 and 75 to 76 |
| views-data-04 | A double click on a node row opens the Inspector with an editable field for that node; the Inspector has no editing switch; turning editing off removes the field; editing survives a save and reload. | Port of lines 54 to 74 |
| views-data-05 | The Network tab does not scroll sideways at 1440, 390 and 320 pixels. | Port of line 38 |
| views-data-06 | Calling `mapToColor` programmatically on a Category attribute sets the node colour channel to that attribute in the engine and opens Mapping & style. | Browser test with `getChannelConfig` |
| views-data-07 | A table heading opens the Attributes tab with that attribute chosen. | data-table-05 |
| views-data-08 | The search text of the Nodes tab is still there after visiting another tab. | Browser test |
| views-data-09 | The Metrics group lists "Mean degree"; after Calculate in the Analyze panel it lists Degree with its attribute and "Mean 2 · max 2", without a Recalculate button; the attribute's button shows it in the Attributes tab. | Browser test |
| views-data-10 | Adding a node or an edge marks each metric "Network changed · recalculate" with a button "Recalculate {label}"; pressing it brings the new value back and the row is current; while a method in steps runs, its row shows its progress and the button cancels it ("Canceled"). | Browser test |
| views-data-11 | Out of date, recalculated, and after an attribute was defined and removed, the Metrics group and its other rows are the same elements, and the tab was not drawn again. | Element identity |
| views-data-12 | With nothing calculated, "Calculate metrics in Analyze" opens the Analyze panel; it goes once a metric is listed, and a scope without the panel `analyze` does not show it. | Browser test |
| views-data-13 | "Editable network" is the last item of the summary group: on the line of the counts at its right end in a panel of 640 pixels, under them at the right end at 300; at least 36 high on a phone (390 × 844); the tab does not scroll sideways at 640, 300 or on the phone; its mark shows once it is on. | Browser test |

---

## 4. Inspect & select view (`inspect`)

Working with elements: looking at one, selecting many, hiding some, and how the canvas shows each state.

- Title "Inspect & select", rail label "Inspector", group Data, width 322. Tabs: `inspect` Inspector, `select` Selection, `filter` Filters, `states` Interaction styles. Section: `filters` (the Filters group opens as its own panel). `requires: ['network']`; the Selection tab also needs `selection`. The mockup's panel id `explore` is accepted as an alias.
- **Mockup:** `inspector`, `selection`, `filters`, `styles` and `ruleBuilder` in [`network-views.js` 205 to 718](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/network-views.js#L205-L718); test [`selection-filters.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/selection-filters.mjs).
- **Current:** the Inspector, Selection and Filter panels. `SelectionPanel.js` has the same interaction settings and is the reference for their engine calls.
- **Pictures:** [`panel-inspect-inspect`](reference/images/panel-inspect-inspect.png), [`panel-inspect-select`](reference/images/panel-inspect-select.png), [`panel-inspect-filter`](reference/images/panel-inspect-filter.png), [`panel-inspect-states`](reference/images/panel-inspect-states.png).

### Tab: Inspector (`inspect`)

| Group (id) | Label | Control | State key | Default | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- |
| (`scope`) | Nodes / Edges | segmented, shown when both nodes and edges are selected | UI state `inspect.scope` | Nodes | `inspect.scope` | Bound |
| (`grid`) | | [`HeliosInspectorGrid`](09_data_and_charts.md#8-heliosinspectorgrid) | the selection | | | Bound |
| (`grid`) | Edit network | label at the start, switch at the end of the row above the grid | `editing.enabled` | | | Bound |
| (`grid`) | Deselect | text button at the end of the selection heading | `selection.clearSelection()` | | | Bound |

Rules: with nothing picked and nothing selected the tab is one line, the grid's "No nodes selected.": no button, and no "Edit network" (the switch is shown with the element it makes editable; the same setting is "Editable network" of Network data). The grid follows the selection and the editing state itself. An attribute's name in the grid opens it in the Attributes tab of Network data.

### Tab: Selection (`select`)

| Group (id) | Label | Control | State key or call | Default | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Current selection (`current`) | (count) | text "{n} nodes · {m} edges" | `behaviors.selection.selectedNodes`, `selectedEdges` | | | Bound |
| Current selection | Center | button | `centerSelectedNodesOrNetwork()` | | | Bound |
| Current selection | Expand neighbors | button | `expandSelectionToNeighbors()` | | | Bound |
| Current selection | Clear | button | `clearSelection()` | | | Bound |
| Select matching nodes (`match`) | Add rule… and the cards | [`HeliosRuleList`](09_data_and_charts.md#91-heliosrulelist), scope node: "No rules." at first, then one card per rule, as wide as the panel | UI state under `selection.node.rule` (`.cards`, and each card's state) | no card | `selection.node.rule.*` | Bound |
| Select matching nodes | Replace | button | `applyNodeSelectionQuery(rules, 'replace')`, with the complete rules of the cards | | | Bound |
| Select matching nodes | Add matches | button | `applyNodeSelectionQuery(rules, 'add')` | | | Bound |
| Select matching nodes | Replace on change | switch | UI state `selection.auto` | `false` | `selection.auto` | Bound |
| Saved selections (`saved`), a fold | Recall | select: "Current selection", then the saved names | `behaviors.selection.savedSelectionAttribute`; choosing a name calls `restoreSelectionFromAttribute(name)` | `__current_selection__` | `selection.saved` | Bound |
| Saved selections | Attribute name | text | UI state `selection.name` | `selection` | `selection.name` | Bound |
| Saved selections | Save selection | button | `saveSelectionToAttribute(name)` | | | Bound |

Rules:

1. The count follows the selection without a redraw of the tab. The three buttons of "Current selection" are disabled with nothing selected, except Center, which centres the network.
2. **Replace on change:** with it on, any committed change inside a card applies the rules as a replacement. **Mockup:** lines 407 to 409.
3. The group starts with no rule and the text "No rules." (the owner's word, 2026-12-15: a tab does not open with an attribute already chosen). "Replace" and "Add matches" are disabled while no card has a complete rule ([09, rule builder, behaviour 4](09_data_and_charts.md#9-heliosrulebuilder)); with several cards a node must match every rule.
4. A saved selection is a Boolean node or edge attribute; the names come from `collectSavedSelectionAttributes()`. The engine sets the Recall value back to "Current selection" when the selection is changed by hand ([`SelectionBehavior.js` 459](https://github.com/filipinascimento/helios-web/blob/489f14a/src/behaviors/SelectionBehavior.js#L459)), and the select follows. Saving under an existing name asks before replacing it. **New:** the mockup overwrites.
5. The rules a selection was made from are kept by the engine in `behaviors.selection.selectors.node.rules`; the view does not show them as a list in the first release (open question 2).

### Tab: Filters (`filter`)

One group, `filters`, which is also the section that opens as a panel. Columns in a row dock.

| Group (id) | Label | Control | State key or call | Default | Options | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Filters (`filters`) | Nodes / Edges | segmented, at the top | UI state `filter.scope` | Nodes | | `filter.scope` | Bound |
| Filters | Add filter… | a select at the end of the same row: the attributes of the scope that have no filter yet, and "Query" | adds a card ([`HeliosRuleList`](09_data_and_charts.md#91-heliosrulelist)) | | | | Bound |
| Filters | (the filters) | "No filters." at first; then one card per filter, as wide as the panel, with a border: the attribute's name and kind, a button that removes it, and the controls of its rule (the categories as a list with their counts; a numeric range with an interactive histogram, a bin and scale menu, and two fields below the slider) | `behaviors.filters.rules`, written with `replaceRules({ nodeRules, edgeRules, scope, minComponentSize })` as a card changes; UI state under `filter.<scope>.rule` | no card | | `filter.<scope>.rule.*` | Bound |
| Filters | Apply to | segmented, under the cards | `behaviors.filters.scope` | `render` | `render` Drawing only, `render+layout` Drawing and layout | `filter.target` | Bound |
| Filters | Minimum component size | a slider from 1 to 10 with a field beside it that takes any size from 1, step 1 | `behaviors.filters.minComponentSize` | 1 | | `filter.component` | Bound |
| Filters | (result) | a `status` text at the foot: what the filter leaves, "Filter on: 6 of 12 nodes and 3 of 12 edges shown" or "Filter off: everything shown" | the sizes the engine keeps with its filter (`getGraphFilter()`: `nodeCount`, `edgeCount`, `baseNodeCount`, `baseEdgeCount`) | | | | Bound |
| Filters | Clear filters | button, beside the result; disabled while there is no filter and no card | `behavior.filters.clear()`, and every card is removed | | | | Bound |

Rules:

1. **Filters are cards, as in 0.12** (the owner's word, 2026-12-15). The tab starts with "No filters.": no attribute is chosen for the user. "Add filter…" adds the card of an attribute; there is one filter per attribute (a rule has the id `scope-attribute`), so an attribute with a card is no longer offered. A card is as wide as the panel and has a border of its own, so that one filter ends where the next begins.
2. **A filter is applied as its card changes** and removed with its card: there is no "Add filter" button to press after building a rule, and no list of rules beside the builder. A card whose rule is incomplete (no category chosen, no text) filters nothing. The changes of one frame are applied once.
3. **There is no "Enabled" switch.** In the engine a filter is on while it has a rule or a component size above 1, and turning it off (`behaviors.filters.enabled = false`) clears both; a switch could not turn the same filter on again. "Clear filters" says what that does. The canvas toolbar and the status bar still read `behaviors.filters.enabled`.
4. Changing "Nodes / Edges" changes which cards are shown and which attributes "Add filter…" offers; the cards of the other scope stay and keep filtering. **Mockup:** `selection-filters.mjs` lines 41 to 48.
5. **The cards follow the filter behavior:** a filter set from code, from a legend click or loaded with a session gets its cards, and a card whose filter was taken away from code is removed. Until a person changes something in the tab, the engine's filter is what the cards show: a card left over from an earlier visit is not applied by being drawn.
6. **The result is said.** At the foot of the group a text with role `status` (a polite live region) says what the filter leaves: "Filter on: {shown} of {number} nodes and {shown} of {number} edges shown" while `behaviors.filters.enabled` is on, with the sizes of the graph that is drawn and of the whole network, and "Filter off: everything shown" while it is off. The nouns follow the size of the network ("1 of 1 node"), and the numbers use the locale's grouping. A filter that is on without a rule leaves everything, and the numbers say so ("12 of 12 nodes"). The numbers are the ones the engine keeps with its filter; the view counts nothing. The text is written when the switch is turned and when the result changes (a rule added, removed or set from code, the fold's two settings, another network), once for a result: the changes of one frame end in one write, a result that did not change is not written again, and writing a rule in the builder writes nothing, because the builder changes no result until "Add filter". So a screen reader hears the result of a switch, where the switch alone says only "on" or "off". **New.**

### Tab: Interaction styles (`states`)

| Group (id) | Label | Control | State key | Default | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Picking (`picking`) | Select nodes on click | switch | `behaviors.selection.nodeClick` | `true` | `interaction.nodeClick` | Bound |
| Picking | Select edges on click | switch | `behaviors.selection.edgeClick` | `false` | `interaction.edgeClick` | Bound |
| Picking | Hover nodes | switch | to register: `behaviors.hover.nodeHover` | `true` | `interaction.nodeHover` | Bound |
| Picking | Hover edges | switch | to register: `behaviors.hover.edgeHover` | `false` | `interaction.edgeHover` | Bound |
| Emphasis (`emphasis`) | State | select | UI state `inspect.emphasis.state` | Selected | `style.emphasis.state` | Bound |
| Emphasis | Apply to | segmented: Nodes, Edges | UI state `inspect.emphasis.kind` | Nodes | `style.emphasis.kind` | Bound |
| Emphasis | Use highlight style | switch, for Hover only | to register: `behaviors.hover.hoverStyleFromHighlight` | `false` | `…useHighlight` | Stored only |
| Emphasis | Size (nodes) or Width (edges) | slider with number, 0 to 3, step 0.05 | the style's `sizeMul` or `widthMul` | 1 | `…size` | Stored only |
| Emphasis | Opacity gain | slider with number, 0 to 3 | `opacityMul` | 1 | `…opacity` | Stored only |
| Emphasis | Outline (nodes) | slider with number, 0 to 3 | `outlineMul` | 1 | `…outline` | Stored only |
| Emphasis, fold "Color & visibility" | Visibility boost (not for the two "Other" states) | switch | `forceMaxAlpha` | `false` | `…boost` | Stored only |
| the same fold | Discard | switch | `discard` | `false` | `…discard` | Stored only |
| the same fold | Tint, Tint alpha | colour; slider 0 to 1 | `colorMul` | white, 1 | `…tint`, `…tintAlpha` | Stored only |
| the same fold | Blend, Blend alpha | colour; slider 0 to 1 | `colorAdd` | white, 0 | `…blend`, `…blendAlpha` | Stored only |
| the same fold | Automatic color, Auto mix (the two "Other" states) | switch; slider 0 to 1 | the tone's `enabled` and `amount` | on, 0.5 (engine: 0.4 for selection) | `…autoColor`, `…autoMix` | Stored only |
| Connected edges (`connected`), a fold | On hover | switch | to register: `behaviors.hover.hoverConnectedEdges` | `true` | `interaction.hoverConnectedEdges` | Bound |
| Connected edges | On highlight | switch | to register: `behaviors.hover.highlightConnectedEdges` | `false` | `interaction.highlightConnectedEdges` | Bound |
| Connected edges | On selection | switch | `behaviors.selection.selectedConnectedEdges` | `true` | `interaction.selectedConnectedEdges` | Bound |
| Connected edges | Direction | select: Both, Incoming, Outgoing | `behaviors.selection.selectedEdgeDirection` | `both` | `interaction.edgeDirection` | Bound |
| Hover labels & draw order (`hover`), a fold | Dim others on hover | switch | to register: `behaviors.hover.hoverAffectsOtherElements` | `false` | `interaction.hoverAffectsOtherElements` | Bound |
| the same fold | Hover label | switch | to register: `behaviors.hover.hoverLabel` | `true` | `interaction.hoverLabel` | Bound |
| the same fold | Label source | select: Auto, then the String node attributes | to register: `behaviors.hover.hoverLabelSource` | `auto` | `interaction.labelSource` | Bound |
| the same fold | Draw active items on top | switch | to register: `behaviors.appearance.interactionRenderOrder`, bound to `helios.interactionRenderOrder()` | `true` | `interaction.onTop` | Bound |

Where each state's style lives in the engine. The mockup stores these values and nothing reads them; the current Selection panel drives the engine, and the new view does the same.

| State | Nodes | Edges | Current |
| --- | --- | --- | --- |
| Selected | `helios.nodeStateStyle('selected', style)` | `helios.edgeStateStyle('selected', style)` | [`SelectionPanel.js` 1018 to 1020 and 1171 to 1173](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/SelectionPanel.js#L1018-L1020) |
| Highlighted | `nodeStateStyle('highlighted', style)` | `edgeStateStyle('highlighted', style)` | the same |
| Hover | `helios.nodeHoverStyle(style)` | `helios.edgeHoverStyle(style)` | lines 1337 to 1345 |
| Other when selected | `behaviors.selection.otherSelectedNodeStyle` and `otherSelectedNodeTone` | `otherSelectedEdgeStyle` and `otherSelectedEdgeTone` | registered keys |
| Other when highlighted | the hover behavior's `otherHighlightNodeStyle` and `otherHighlightNodeTone` | `otherHighlightEdgeStyle` and `otherHighlightEdgeTone` | [`HoverBehavior.js` 50 to 53](https://github.com/filipinascimento/helios-web/blob/489f14a/src/behaviors/HoverBehavior.js#L50-L53) |

Rules:

1. **One editor, ten styles.** "State" and "Apply to" choose which style the rows below edit. They are UI state; changing them writes nothing to the engine.
2. **State keys to register.** The hover behavior's settings and the selected, highlighted and hover styles are engine state without entries in the state registry today, so they are neither saved per workspace nor synchronised. Registering them is part of core change C5 of the master plan. Proposed keys: `behaviors.hover.<name>` for each hover setting above; `behaviors.selection.selectedNodeStyle`, `selectedEdgeStyle`; `behaviors.hover.highlightedNodeStyle`, `highlightedEdgeStyle`, `nodeStyle`, `edgeStyle`, `otherHighlightNodeStyle`, `otherHighlightEdgeStyle`, `otherHighlightNodeTone`, `otherHighlightEdgeTone`. C5 lands before this view ([17_phases_and_tasks.md](17_phases_and_tasks.md)), so the view is written against the keys and has no second way of reaching the hover behavior.
3. **A style is one object.** A row edits one field of it and writes the whole object back, at most once per frame while a slider moves.
4. **Use highlight style** makes Hover copy Highlighted. While it is on, the other Hover rows are shown read-only with the note "Hover is using the Highlighted style." **Current.**
5. Tint is the multiply colour and its alpha; Blend is the added colour and its alpha. The colour field edits the three colour components and the slider the fourth.
6. The engine's defaults are the defaults shown; the mockup's column of defaults above is what its sample stores. Where they differ, the engine wins.

### Group ids

`scope`, `grid` (Inspector); `current`, `match`, `saved` (Selection); `filters` (Filters); `picking`, `emphasis`, `connected`, `hover` (Interaction styles).

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| views-inspect-01 | With nothing selected the Selection tab reads "0 nodes · 0 edges" and "No rules."; adding the card of Degree shows the attribute's least and greatest value in its range. | `tests/ui-views-inspect.spec.js` |
| views-inspect-02 | Setting the minimum to the greatest degree and pressing "Replace" selects exactly the nodes of that degree. | Port of lines 37 to 39 |
| views-inspect-03 | In Filters, "Add filter…" adds a card and the card's button removes it; switching to Edges offers the attributes of the edges. | `tests/controls-filter.spec.js` |
| views-inspect-04 | Back on Selection the card of Degree still shows the typed minimum; back on Filters, the cards that were there. | By hand; the cards and their state are settings keys |
| views-inspect-05 | "Open Filters as a separate panel" opens the panel `filters`, where adding and removing a filter works. | Port of lines 56 to 61; panels-section-01 |
| views-inspect-06 | Filters starts with "No filters."; a card is as wide as the panel and its filter is in `helios.behavior.filters.serialize()` as it changes; a filter set from code gets its card; "Apply to" and the component-size slider write the behavior; "Clear filters" ends with "No filters." and the filter off. | `tests/ui-views-inspect.spec.js` |
| views-inspect-07 | Each of the ten styles changes what the canvas draws: for "Selected, Nodes", Size 2 doubles the drawn radius of a selected node. | Pixel measurement in WebGL |
| views-inspect-08 | With "Use highlight style" on, the Hover rows are read-only and the note is shown. | Browser test |
| views-inspect-09 | "Save selection" creates a Boolean attribute; "Recall" restores the same elements after the selection was cleared. | Browser test |
| views-inspect-10 | `tests/inspector.spec.js`, `tests/basic-selection-panel.spec.js` and `tests/controls-filter.spec.js` of the library pass through the deprecated layer, after the locator-only port of [14, section 13](14_compatibility.md#13-the-librarys-own-tests). | Run them |
| views-inspect-11 | In Filters a `status` at the foot reads "Filter off: everything shown"; a card makes it "Filter on: 6 of 12 nodes and 3 of 12 edges shown", written once; several rule changes in one frame write the last result once and an unchanged result writes nothing; turning Enabled off writes "Filter off: everything shown", and on without a rule "Filter on: 12 of 12 nodes and 12 of 12 edges shown". The detached panel has the same status. | Mutation record of the status; the listener of `tests/ui-a11y-speech.js` |

---

## 5. Analyze view (`analyze`)

Runs a measure over the network, shows a summary of the result, and writes the values to an attribute that the other views can map, filter and select by.

- Title "Analyze", group Data, width 322. One tab: `metrics` Analysis. `resolveTab`: `dimension` and `community` choose that method and give `metrics`. `requires: ['network']`. Columns in a row dock: the settings in one column, the result in the next.
- **Mockup:** `analysisView` and `methodEditor`, [`analysis-view.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/analysis-view.js); the methods, [`analysis-methods.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/analysis-methods.js); test [`analysis.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/analysis.mjs).
- **Current:** the Metrics panel.
- **Pictures:** [`panel-analyze-metrics`](reference/images/panel-analyze-metrics.png), [`row-analyze-metrics`](reference/images/row-analyze-metrics.png), [`component-analysis-result`](reference/images/component-analysis-result.png).

### 5.1 The method contract

The registry collection `analysis` ([architecture 8.2](01_architecture.md#82-collections-and-their-entries)). It is the mockup's `registerAnalysisMethod` contract, unchanged, so a method written for the mockup runs in the library.

```ts
interface AnalysisMethod {
  id: string;
  label: string;
  group: string;                         // the group in the metric list: 'Metrics', 'Communities'
  parameters: AnalysisParameter[];
  run(network, params, context): unknown | Promise<unknown>;     // returns compact report data
  renderResult(result): Node[];
  summarize?(result, { t }): string;     // one line for the whole network, for the Metrics list of Network data
  channels?: ('color' | 'size')[];       // the "Map to node …" actions offered; default both
}
interface AnalysisParameter {
  key: string; label: string;
  type: 'select' | 'number' | 'text' | 'toggle';
  initial: unknown;
  options?: [value, label][] | ((context: { weights: string[]; network }) => [value, label][]);
  min?: number; max?: number; step?: number; sliderMax?: number;
  advanced?: boolean;                    // grouped under "Calculation settings" when multiple advanced options are visible
  when?(params): boolean;                // the row is hidden while false
  limit?(params): number;                // a maximum that depends on the other parameters
}
interface AnalysisContext {
  signal: AbortSignal;
  check(): void;                         // throws an AbortError if the run was cancelled or its inputs changed
  yield(): Promise<void>;                // waits `yieldMs`, so the page stays responsive
  progress(current: number, total: number, unit?: string): void;
}
```

Rules, all **Mockup** ([`analysis-methods.js` 11 to 44](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/analysis-methods.js#L11-L44)):

1. A method needs an id, a label, a group, parameters, `run` and `renderResult`; otherwise registering throws a `TypeError`. A duplicate id throws ([architecture 8.1](01_architecture.md#81-uiregistry)).
2. `run` returns summary data only (the bins of a histogram, the six largest groups), never the values themselves. The values go to the output attribute inside the network.
3. Registering and unregistering update an open view at once. If the method being shown is removed, the view shows the first method.
4. A parameter named `output` is the name of the node attribute the method writes; a parameter named `weight` names the edge weight it reads. The view gives these two names meaning (rules of 5.3).
5. **New.** `summarize(result, { t })`, optional, sums up what `run` returned in one short line for the whole network, in the language of `t`: the Metrics list of the Network data view ([section 3, rule 4](#3-network-data-view-data)) shows it beside the method. It reads the result only: it computes nothing over the network and keeps no copy of its values. A method without it is listed without a value; a `summarize` that is not a function makes registering throw a `TypeError`. The built-in methods give "Mean {mean} · max {max}" (the five node measures), "Global max {max}" (Dimensionality) and "{n} communities · modularity {q}" (Leiden), with numbers of four significant digits, and "No finite values" for a result without values.

### 5.2 Built-in methods

| Id | Label | Group | Parameters (advanced in italics) | Engine call | Result |
| --- | --- | --- | --- | --- | --- |
| `degree` | Degree | Metrics | Direction (Both, Incoming, Outgoing), Output attribute `degree` | `measureDegree` | histogram |
| `strength` | Strength | Metrics | Edge weight, Direction, Aggregate (Sum, Average, Minimum, Maximum), Output attribute `strength` | `measureStrength` | histogram |
| `clustering` | Local clustering | Metrics | Variant (Unweighted, Onnela, Newman), Edge weight (for a weighted variant), Output attribute | `measureLocalClusteringCoefficient` | histogram |
| `eigenvector` | Eigenvector centrality | Metrics | Edge weight, Output attribute, *iteration limits* | `measureEigenvectorCentrality` | histogram |
| `betweenness` | Betweenness centrality | Metrics | Edge weight, Output attribute `betweenness_centrality`, *Sources per step, Step timeout (ms), Yield (ms)* | `measureBetweennessCentrality`, in steps | histogram |
| `dimension` | Dimensionality | Metrics | Estimator (Least squares, Centered, Backward, Forward difference), Maximum distance 12, Output attribute `dimension_max`, *Order, Save per-node profiles, Profile attribute, Profile encoding, String precision, the step budget* | `createDimensionSession` | profile chart |
| `community` | Leiden | Communities | Resolution (0 to 4), Edge weight, Output attribute `community`, *Seed, Maximum levels, Maximum passes, the step budget* | `createLeidenSession`, in a worker | community chart; channel `color` only |

**Mockup:** `analysis-methods.js` 46 to 360; the test asserts the two option groups with 6 and 1 entries (`analysis.mjs` lines 75 to 83). The result elements are the charts of [09, section 10](09_data_and_charts.md#10-charts). The exact parameter lists of the library's built-ins are the mockup's; a parameter the engine does not accept is a defect of this table, not a new feature.

### 5.3 Tab: Analysis (`metrics`)

| Group (id) | Label | Control | State key | Default | Mockup key | Status |
| --- | --- | --- | --- | --- | --- | --- |
| (`method`) | Method | collapsible metric rows with a run or sync button | UI state `analysis.metric` | `degree` | `analysis.metric` | Bound |
| (`parameters`) | one row per parameter | by its `type`: select, number (with a slider when `sliderMax` is given), text, switch | UI state `analysis.<method>.<key>` | the parameter's `initial` | the same | Bound |
| (`parameters`) | a single advanced option inline, several under "Calculation settings" | | | | | Bound |
| (`run`) | Calculate | button | | | | Bound |
| (`run`) | (feedback) | a polite live `output`, and a progress bar named "Analysis progress" | | | | Bound |
| (`result`) | | a region named "Analysis result": the method's label, what `renderResult` returns, a note, and the map actions | | | | Bound |
| (`recent`) | | buttons for other results and running methods | | | | Bound |

Each metric has a button that opens its settings and a separate action on the right. Only one editor opens at a time. Its Calculate button aligns with the input fields. The action runs the metric with its current settings, or stops a running calculation. It leaves all metric disclosures and the selected editor unchanged. A check indicates a current result. A refresh arrow indicates changed settings, topology, weights or output attributes, including the optional distance profile. Reverting the settings restores the check if the matching result is still valid.

Rules. **Mockup** line numbers are of `analysis-view.js`.

1. **The button's name says what it will do.** "Calculate"; "Replace {attribute}" when the output attribute already exists (tooltip "Recalculate and overwrite {attribute}"); "Cancel" while this method runs. Lines 173 to 193.
2. **Before a run** every visible field is validated with the browser's validity messages; a network with no nodes gives "Add nodes before running an analysis." Lines 91 to 99.
3. **A run is tied to its inputs.** It is cancelled when the network is replaced, when the topology changes, when the weight attribute it reads changes, or when the user presses Cancel. `context.check()` compares a fingerprint of the node and edge topology versions and the weight attribute's version. A cancelled run writes "Canceled" and leaves the output attribute as it was. Lines 19 to 24 and 100 to 116; `analysis.mjs` lines 159 to 172.
4. **Runs continue when the view is closed or shows another method.** The run belongs to the network, not to the view: reopening the panel shows its progress or its result. A run in another method appears in the recent list with "Running…" or a percentage. Lines 4 to 14, 121 to 125 and 299 to 305.
5. **Progress.** `progress(current, total, unit)` sets the bar and the text "{current} / {total} {unit}"; without a total the bar is indeterminate and the text "Calculating…". Lines 135 to 142.
6. **After a run** the chart stays visible. The metric name in the result opens the statistics and timing. The mapping icons share this row. The feedback is "Wrote {attribute} · {n} ms", the result is shown, and the canvas is asked to draw. Lines 145 to 164.
7. **A result knows whether it is current.** Its note is the run's message while the network and the output attribute are unchanged; "Network changed · recalculate" after a change of topology or weight; "Output attribute changed · recalculate" when the attribute was written by something else. The view re-checks on `topology:changed` and on `attribute:changed` for the two attributes it depends on, and ignores every other attribute event before doing any work. Lines 232 to 258 and 355 to 364.
8. **Map actions.** A result with an output attribute offers "Map to node color" and "Map to node size" (or the method's `channels`). They are disabled unless the result is current. Pressing one connects the attribute to that channel through the [channel model](10_editors.md#3-the-channel-model) and opens Mapping & style at Nodes with the channel selected. Lines 259 to 275; `analysis.mjs` lines 122 to 126 and 141 to 145.
9. **Recent results.** Each method keeps one result per output attribute for the life of the network. The results that are not shown are listed as buttons named "Show {method} · Result" or "Show {method} · {attribute} · Result". Pressing one shows it and puts its parameters back into the fields, so the user sees what produced it. Lines 277 to 327; `analysis.mjs` lines 131 to 140.
10. **Parameters that depend on others.** On every change the view hides the rows whose `when` is false, and lowers a number above its `limit`. Lines 63 to 76.
11. **Edge weight options** are "Unweighted" and the edge attributes of dimension 1 with a Float, Double, Integer or UnsignedInteger type. **Mockup:** `analyzeView`, `network-views.js` 719 to 724.
12. `analysis.lastRun` (`{ method, attribute, time }`) is written after a run with an output, for a host that wants to show it. Line 163.
13. Results are not saved with the workspace: the attribute is, and the chart can be recalculated. Open question 3.

### Group ids

`method`, `parameters`, `run`, `result`, `recent`.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| views-analyze-01 | The metric list has the groups Metrics with six entries and Communities with one. | Port of `analysis.mjs` lines 75 to 83 |
| views-analyze-02 | Each of the seven methods runs on the fixture network and shows its chart and its summary text. | Port of lines 84 to 121 |
| views-analyze-03 | While betweenness runs in steps, choosing Degree shows a recent button for Betweenness and keeps the previous result on screen. | Port of lines 100 to 110 |
| views-analyze-04 | "Map to node color" after Leiden sets the node colour channel to `community` in the engine and opens Mapping & style at Nodes. | Port of lines 122 to 126, asserting `getChannelConfig` |
| views-analyze-05 | With the attribute present the button reads "Replace community"; the result survives a redraw of the view. | Port of lines 127 to 130 |
| views-analyze-06 | Two degree results with different outputs are both recallable, and recalling one restores its parameters. | Port of lines 131 to 145 |
| views-analyze-07 | The betweenness values written by the stepped run equal the engine's direct result within a millionth. | Port of lines 146 to 156 |
| views-analyze-08 | Adding a node disables the map action; Cancel during a run shows "Canceled"; a run cancelled by parking the network leaves the attribute's version unchanged; replacing the network removes the result. | Port of lines 157 to 176 |
| views-analyze-09 | A method registered at run time appears in the list and accepts changed parameters. Removing the selected method opens Degree. | Port of lines 177 to 194 |
| views-analyze-10 | A run started before the panel is closed has finished when it is reopened, and its result is shown. | Browser test |
| views-analyze-11 | During a stepped run no task is longer than 50 milliseconds. | Long task observer |
| views-analyze-12 | Each built-in method has `summarize`; on results of real runs it gives the texts of 5.1 rule 5, the same for a copy of the result; it uses the `t` it is given; registering a method whose `summarize` is not a function throws. | Unit test |

---

## 6. Tests to port

| Existing test | What it covers | Becomes |
| --- | --- | --- |
| `heliosweb-dev/tests/network-overview.mjs` (109 lines) | the summary line, the count buttons, the rail's file actions, editing, the download and reopen of a network, phone landscape | views-data-01 to 05; views-workspace-04; the rail and phone parts in [08](08_bars_and_tools.md) and [07](07_docks_and_arrangement.md) |
| `heliosweb-dev/tests/selection-filters.mjs` (66 lines) | the rule builder in Selection and Filters, remembered state, the detached Filters panel | views-inspect-01 to 05 |
| `heliosweb-dev/tests/analysis.mjs` (203 lines) | seven methods, progress, recent results, mapping, cancelling, network replacement, an added method | views-analyze-01 to 09 |
| `heliosweb-dev/tests/data-table.mjs`, `attribute-types.mjs` | the tables and captions | [09](09_data_and_charts.md) |
| `heliosweb-dev/tests/studio-panel.mjs`, `studio-extension-guide.mjs` | registering a panel, the extension guide's examples | views-view-01; [15](15_extending_and_reuse.md) |
| `helios-web/tests/inspector.spec.js`, `basic-selection-panel.spec.js`, `controls-filter.spec.js` | the current panels | views-inspect-10; listed one by one in [14](14_compatibility.md) |

---

## 7. Open questions

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | "Keep a local recovery draft" is on by default in the mockup; the engine's `preferences.autosave` is off by default. | Keep the engine's default in the library and let the app turn it on. A library that writes to a user's storage without being asked surprises a host. |
| 2 | The engine keeps the selector rules a selection was built from. Should the Selection tab list them, like the Filters tab lists its rules? | Not in the first release. It would make selection look like a second filter, and the mockup tested well without it. Keep the key in the view's `static keys` as "not shown" so the parity test passes. |
| 3 | Should analysis results (the summaries) be saved with the workspace, so a reopened workspace shows the chart of an attribute it already has? | Later. The summaries are small plain objects (09, rule 5 of charts), so saving them under `analysis.results` is cheap; it needs the fingerprint to be stable across sessions, which the topology version is not. |
| 4 | The Interaction styles tab is the largest tab of the panel and is about appearance. Should it move to Mapping & style? | Keep it here, as the mockup has it: it describes how selecting and hovering look, and the user who changes it is working with selection. |
| 5 | Diagnostics is a fold of the History tab (mockup) and a panel of its own in 0.12. | The fold, with `ui.open('debug')` as an alias. A developer who wants it always visible opens it as a section: add `diagnostics` to the view's sections. |
