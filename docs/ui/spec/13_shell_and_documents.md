# Shell and documents

The shell is what a host constructs: the class `HeliosUI`, the root element `HeliosWorkspace` it creates, and the presets that decide which parts exist. The documents part is how a workspace is named, saved, drafted, listed, opened, created and exported.

Read [01_architecture.md](01_architecture.md), [07_docks_and_arrangement.md](07_docks_and_arrangement.md) and [08_bars_and_tools.md](08_bars_and_tools.md) first. The views that show documents are in [11, section 2](11_views_project_and_data.md#2-workspace-view-workspace) and [12, section 5](12_views_appearance_and_output.md#5-export-view-export).

- **Mockup:** `start`, [`studio.js` 880 to 1063](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L880-L1063); the page, [`index.html` 21 to 86](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/index.html#L21-L86); [`workspaces.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/workspaces.js); [`home-view.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/home-view.js); [`import.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/import.js); [`workspace-examples.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/workspace-examples.js); test [`workspace-navigation.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/workspace-navigation.mjs).
- **Current:** the constructor of [`HeliosUI.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/HeliosUI.js); sessions in [`HeliosStorageManager.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/storage/HeliosStorageManager.js); the Session tab and the resume prompt of the current interface.
- **Decisions this file follows:** D8 of the master plan (documents are a view over `helios.storage` sessions; the portable file is the engine's network file with the visualization state attached; the mockup's own database and its `.helios-workspace` container are not ported) and D3, D4 (the 0.12 constructor options keep working, [14_compatibility.md](14_compatibility.md)).

## Contents

| # | Part | File |
| --- | --- | --- |
| 1 | [`HeliosUI`](#1-heliosui) | `workspace/HeliosUI.js` |
| 2 | [`HeliosWorkspace`](#2-heliosworkspace) | `workspace/HeliosWorkspace.js` |
| 3 | [Presets](#3-presets) | `workspace/presets.js` |
| 4 | [Start-up, readiness and the empty workspace](#4-start-up-readiness-and-the-empty-workspace) | |
| 5 | [The document model](#5-the-document-model) | `workspace/documents/DocumentController.js` |
| 6 | [`DocumentCatalog` and its implementations](#6-documentcatalog-and-its-implementations) | `workspace/documents/` |
| 7 | [The workspace switch and the document list](#7-the-workspace-switch-and-the-document-list) | `workspace/documents/HeliosDocumentList.js` |
| 8 | [Dialogs that create or open](#8-dialogs-that-create-or-open) | `workspace/documents/` |
| 9 | [Files and the host](#9-files-and-the-host) | |
| 10 | [Tests to port](#10-tests-to-port) | |
| 11 | [Open questions](#11-open-questions) | |

---

## 1. `HeliosUI`

Class · `src/ui/workspace/HeliosUI.js` · exported from `helios-web/ui` and, deprecated, from `helios-web`

The object a host holds. It owns a registry, a settings store, a theme scope and, unless the preset is `none`, a `HeliosWorkspace` element. `Helios({ ui: true })` constructs one with the `studio` preset.

### Options

```js
import { HeliosUI } from 'helios-web/ui';

const ui = new HeliosUI({
  helios,
  preset: 'studio',
  theme: 'auto',
  panels: ['data', 'inspect', 'mapping', 'layout', 'scene', 'export'],
  documents: true,
  arrangement: 'explore',
});
```

| Option | Type | Default | Description | Specified in |
| --- | --- | --- | --- | --- |
| `helios` | Helios | none | The instance to control. Without it the object still serves controls and themes; panels that need an instance are disabled (capability `helios`). | |
| `container` | element | the Helios overlay layer | Where the workspace element is mounted. With a host element the interface lies in that element and not over the canvas. **Current.** | section 2 |
| `preset` | `'studio'`, `'panels'`, `'viewer'`, `'none'` | `'studio'` | Which parts exist | section 3 |
| `theme` | theme name or `'auto'` | `'auto'` | `auto` follows the engine's automatic theme, else the system's | [02](02_themes_and_tokens.md) |
| `surface` | `'auto'`, `'glass'`, `'solid'` | `'auto'` | Surface material | [02](02_themes_and_tokens.md) |
| `styles` | boolean | `true` | `false`: the library adopts no style sheet and the host supplies all CSS. **Current.** | [14, section 4](14_compatibility.md#4-constructor-options) |
| `marks` | boolean | `true` | `false`: no setting marks are drawn | [04, section 4](04_settings.md#4-heliossettingmark) |
| `arrangeable` | boolean | `true` | `false`: panels cannot be dragged, the dock resizers are hidden and the arrange actions are absent; code can still arrange | [07](07_docks_and_arrangement.md) |
| `panels` | panel ids, or `false` | every registered panel | Which panels are listed in the rail and may open. Old 0.12 names are accepted. | [05, section 8](05_panels.md) |
| `tools` | object | all | Which tool groups the canvas toolbar shows: `{ edit, view, links }` | [08](08_bars_and_tools.md) |
| `toolbar` | object or `false` | | Canvas toolbar options: `corner`, `reserveLegendSpace`, `zoomFactor` | [08, section 5](08_bars_and_tools.md) |
| `documents` | boolean, or a `DocumentCatalog` | `true` when the capability `sessions` holds | The document model: `false` removes the switch, the save state and the History tab | sections 5 and 6 |
| `examples` | `ExampleSpec[]` | `[]` | Sample networks offered in the document list | section 7 |
| `arrangement` | a name or an `ArrangementSpec` | the preset's | The arrangement used when the document has none | [07, section 9](07_docks_and_arrangement.md#9-named-arrangements) |
| `layout` | `'auto'`, `'desktop'`, `'phone'` | `'auto'` | Forces a layout mode | [01, section 12](01_architecture.md#12-layout-mode) |
| `capabilities` | object | computed | Sets or overrides capabilities | [01, section 8.3](01_architecture.md#83-capabilities) |
| `shortcuts` | `'workspace'`, `'document'`, `false` | `'document'` for `studio`, else `'workspace'` | Where keys are heard | [08, section 8](08_bars_and_tools.md) |
| `mapping` | `{ apply: 'live' or 'manual' }` | `{ apply: 'live' }` | How the mapping editor commits | [10](10_editors.md#6-helioschanneleditor) |
| `files` | `{ open?, save? }` | the browser's chooser and download | Lets a host take over opening and saving files | section 9 |
| `strings`, `icons` | objects | | Replacements for built-in strings and icons | [01, sections 13 and 14](01_architecture.md#13-strings) |
| `registry` | `UIRegistry` | a child of the default registry | For a host that shares one registry among several instances | [01, section 8](01_architecture.md#8-registries) |
| `isolate` | boolean | `false` | Puts the whole workspace in one shadow root | master plan, D1 |
| `storageKey` | string | `'helios-ui'` | Prefix of what the interface keeps in the browser outside sessions (the active document id, the last rail state) | |

Unknown options log one warning each. A 0.12 option is translated before this table is read ([14](14_compatibility.md)).

### Members

| Member | Description | Specified in |
| --- | --- | --- |
| `ui.helios`, `ui.element`, `ui.registry`, `ui.settings` | the instance, the workspace element (or `null`), the registry, the settings store | |
| `ui.panels`, `ui.tools`, `ui.commands`, `ui.controls`, `ui.components`, `ui.analysis`, `ui.generators`, `ui.arrangements`, `ui.themes`, `ui.strings`, `ui.icons` | the registry's collections | [01, section 8](01_architecture.md#8-registries) |
| `ui.open(id, { tab, pin, place, params })`, `ui.close(id)`, `ui.isOpen(id)`, `ui.panel(id)` | panels | [05, section 8](05_panels.md) |
| `ui.createPanel(options)` | a panel with host content, registered and opened in one call; kept from 0.12 | [14, section 7](14_compatibility.md#7-the-panel-object-and-the-helios-panel-element) |
| `ui.inspectField(scope, name)` | shows an attribute in Network data | [11, section 3](11_views_project_and_data.md#3-network-data-view-data) |
| `ui.mount(id, container, options)`, `ui.unmount(id)`, `ui.mountTools(container, options)`, `ui.scope()` | parts placed in the host's own layout | [15, section 4](15_extending_and_reuse.md) |
| `ui.arrange(name)`, `ui.arrangement.snapshot()`, `ui.arrangement.undo()`, `ui.setExtraInsets(insets)` | arrangement | [07](07_docks_and_arrangement.md) |
| `ui.theme` (the current theme name, a string, as in 0.12), `ui.setTheme(name)`, `ui.toggleTheme()`, `ui.themes.list()`, `ui.surface.set(material)`, `ui.surface.configure(options)` | appearance | [02](02_themes_and_tokens.md) |
| `ui.notify(message, options)`, `ui.dialogs.confirm`, `.prompt`, `.open`, `ui.menus.open` | overlays | [06](06_windows_and_overlays.md) |
| `ui.commands.run(id, argument)`, `ui.shortcuts.list()` | commands | [08, section 8](08_bars_and_tools.md) |
| `ui.documents` | the document controller, or `null` | section 5 |
| `ui.use(plugin)` | installs a plugin | [15, section 12](15_extending_and_reuse.md) |
| `ui.ready` | a promise that settles when start-up has finished | section 4 |
| `ui.destroy()` | removes the element, the listeners, the registry's own entries and the store's subscriptions | |
| `ui.serializeState()`, `ui.restoreState(state)`, `ui.getViewportWidth()`, `ui.applyInterfaceBehaviorState(state)`, `ui.setTheme(name)`, and the string `ui.theme` | the contract the engine calls; unchanged names | master plan 4.12 |

Events. `HeliosUI` extends `EventTarget` (**New**). It dispatches three events of its own, each also dispatched, bubbling, on the workspace element: `helios-ui-ready`, `helios-document-change` (`{ document, reason }`) and `helios-save-state` (`{ state }`). The events of the parts bubble through the workspace element and are dispatched again on `ui`, so a host needs one place to listen: `helios-open` and `helios-close` of a panel ([05](05_panels.md)), `helios-theme-change` ([02](02_themes_and_tokens.md)), `helios-insets-change` ([07](07_docks_and_arrangement.md)). Changes of the arrangement are heard with `ui.arrangement.subscribe(listener)`.

### Rules

1. **One instance per Helios instance** owns the overlay layer. A second `new HeliosUI({ helios })` for the same instance with a preset other than `none` throws, naming `preset: 'none'` and `ui.mount` as the way to place more parts.
2. **Nothing global.** Registries, stores, themes and shortcuts belong to the instance. Two instances on one page do not see each other ([01, checks of section 6](01_architecture.md#64-checks)).
3. **The parts are created at the end of the microtask queue.** The workspace element exists when the constructor returns; the rail, docks and toolbar are created when the current microtasks have run, so that the preset can still be settled by what the host calls first ([14, section 2](14_compatibility.md#2-what-a-012-page-looks-like-after-the-switch)). Calls made before then (`ui.open`, `ui.arrange`) are applied in order when the parts exist.
4. **`destroy` is complete.** After it the page has no element, listener, timer, observer or style sheet reference that the instance created, and `new HeliosUI` with the same instance works. The count test of [16](16_testing.md) checks it.
5. **The engine contract is kept.** `serializeState()` returns `{ theme, arrangement, interface }` and still accepts, in `restoreState`, the 0.12 shape `{ theme, panels, dockOrder, interface }` (core change C6).

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| shell-ui-01 | `new HeliosUI({ helios })` gives the `studio` preset over the canvas; `Helios({ ui: true })` does the same. | Browser test |
| shell-ui-02 | Every option of the table changes what its description says; an unknown option logs one warning. | Unit tests, one per option |
| shell-ui-03 | Two instances with two Helios instances on one page keep separate panels, themes, shortcuts and documents. | Browser test |
| shell-ui-04 | After `destroy()` the counts of elements, listeners and observers are those from before construction. | The leak test of 16 |
| shell-ui-05 | `restoreState` accepts a state saved by 0.12 and opens the same panels in the same docks. | Fixture from a 0.12 session |
| shell-ui-06 | With `isolate: true` the page's style sheets do not reach the interface and its style sheets do not reach the page. | Browser test with a hostile page style |

---

## 2. `HeliosWorkspace`

`<helios-workspace>` · extends `HeliosElement` · `src/ui/workspace/HeliosWorkspace.js`

The root element: the grid of rail, rows, docks and canvas area, and the overlay layer. Its frame and its children are specified in [07, section 1](07_docks_and_arrangement.md#1-the-frame-of-the-workspace); this section adds what the element itself does.

- **Mockup:** `<main id="studio">` and its children, `index.html` 22 to 79; the frame styles cited in 07.

### Properties and attributes

| Property | Attribute | Type | Description |
| --- | --- | --- | --- |
| `preset` | `preset` | string | reflected; set by `HeliosUI` |
| `layout` | `data-layout` | `desktop` or `phone` | the layout mode, with the modifiers `data-narrow`, `data-landscape` and `data-touch` ([01, section 12](01_architecture.md#12-layout-mode)) |
| `empty` | `data-empty` | boolean | no network is shown (section 4) |
| `ready` | `data-ready` | boolean | start-up has finished; tests wait for it |

### What it does

1. **Mounting.** Over the canvas it is placed in the engine's overlay layer and fills it; in a `container` it fills that element. It never moves or resizes the render canvas ([07, section 1, rule 1](07_docks_and_arrangement.md#1-the-frame-of-the-workspace)).
2. **It provides context**: the Helios instance, the settings store, the registry, the theme scope, the overlay layer, the notices service and the layout mode ([01, section 6.2](01_architecture.md#62-context-keys)).
3. **It tells the engine the insets** of the visible canvas area on every change of a dock, a row, the rail or its own size, once per frame ([07, section 10](07_docks_and_arrangement.md#10-what-the-engine-is-told)). **Mockup:** `updateInsets` and its scheduling, `studio.js` 904 to 936.
4. **It calls `refresh(reason)`** on the views of open panels for the reasons of [11, section 1](11_views_project_and_data.md#1-heliosview): it listens to `network:replaced`, `topology:changed`, `attribute:defined` and `attribute:removed`, the selection behavior's change, `mode:changed`, `editing:changed` and the document controller. **Mockup:** lines 893 to 895 and 1015 to 1046.
5. **Notices** are shown in the canvas area by the notices service ([06, section 9](06_windows_and_overlays.md#9-heliosnotice)). The mockup's first notice, "Opening workspace…", is shown from construction until start-up has finished (`index.html` line 67, `studio.js` line 1059).
6. **The page title** is not touched by the library. The app sets "{document name} · Helios" from `helios-document-change`. **Mockup:** line 990, which sets it directly.
7. **It names the network view.** The network is drawn in the canvas of the instance (`helios.layers.canvas`), which a browser gives assistive technology as an image without a name. While the workspace is in the page with an instance, that canvas has `role="img"` and `aria-label` "Network view" (the string `workspace.canvas`, read from the strings of the workspace). Nothing else of the canvas changes: not what the engine draws, not its size, not its events, and it is no tab stop. A role or a name that is on the canvas already (the host's) stays, and what the workspace wrote is taken off when the workspace leaves the page or is given another instance. **New.**

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| shell-workspace-01 | The element fills the overlay layer and the render canvas keeps its size when docks open and close. | Size of the canvas before and after |
| shell-workspace-02 | A control inside any panel, window, sheet or dialog of the workspace resolves the same store and theme. | Context test |
| shell-workspace-03 | `data-ready` appears once, after the first document is shown, and `ui.ready` settles then. | Browser test |
| shell-workspace-04 | In a 600 pixel wide `container` the workspace uses the phone layout although the window is wide. | Container test ([01, section 12](01_architecture.md#12-layout-mode)) |
| shell-workspace-05 | With the interface over an instance the engine's canvas is an image named "Network view"; the name follows the strings of the workspace, a name of the host stays, the canvas keeps its size and is no tab stop, and after `destroy()` the canvas has the attributes it had. | Browser test; the platform's tree in Chrome on macOS (`AXImage` with the name) |

---

## 3. Presets

`src/ui/workspace/presets.js`. A preset is a plain object that says which parts the workspace creates. Presets are a registry collection, `presets`: a host adds its own to `defaultRegistry.presets`, or to the registry it passes as the option `registry`, before it constructs `HeliosUI`.

| Part | `studio` | `panels` | `viewer` | `none` |
| --- | --- | --- | --- | --- |
| workspace element | yes | yes | yes | no |
| navigation rail | yes | no | no | no |
| docks, rows and windows | yes | yes | no | no |
| canvas toolbar | yes | yes | yes | no |
| status (counts, save state) | in the rail | no | no | no |
| documents | when available | no | no | no |
| default arrangement | `explore` | the 0.12 layout | none | none |
| panels listed | all | all; opened by code (`ui.open`, or the 0.12 factories) | none | none; `ui.mount` places them |
| shortcuts | `document` | `workspace` | `workspace` | off |

Rules:

1. **`studio`** is the mockup. **`panels`** is what an embed that used 0.12 looks like after the switch: the same panels in the same docks, with the new components, and no rail. It is the preset the deprecated layer selects when a host calls the 0.12 `create<Name>Panel()` factories without choosing one ([14](14_compatibility.md)).
2. **`viewer`** is a canvas with its toolbar: a figure in an article. **`none`** creates no element; the host mounts parts itself ([15, section 4](15_extending_and_reuse.md)).
3. A preset is a starting point: every option of section 1 overrides what the preset says (`new HeliosUI({ helios, preset: 'panels', documents: true })`).
4. A preset spec: `{ id, rail, docks, toolbar, status, documents, arrangement, panels, shortcuts }`, each part a boolean or the option's value.

Checks:

| # | Check | How to verify |
| --- | --- | --- |
| shell-preset-01 | Each preset creates exactly the parts of its column. | Element counts per preset |
| shell-preset-02 | With `preset: 'none'`, importing and constructing `HeliosUI` adds no element to the page. | Browser test |
| shell-preset-03 | A page that used 0.12 with `ui: true` and no further code shows the `studio` preset after the switch; one that called `createLayoutPanel()` shows that panel in the dock 0.12 used. | Two fixture pages |

---

## 4. Start-up, readiness and the empty workspace

### Start-up

The order, **Mockup** `start`, `studio.js` 880 to 1063, with the app's own parts left to the app:

1. Create the registry, the store and the theme scope; apply the theme before any element is shown, so there is no flash of the other theme.
2. Create the workspace element with the parts of the preset; show the notice "Opening workspace…".
3. Register the built-in views (`registerBuiltinViews()`), tools and commands.
4. If documents are on: `ui.documents.init()` opens the active document, or the engine's unfinished session, or creates the first document from the network that is shown (section 5).
5. Apply the arrangement: the document's, else the option's, else the preset's.
6. Begin to follow the engine (the list of section 2, rule 4) and to mark the document changed (section 5.3).
7. Hide the notice, set `data-ready`, settle `ui.ready`, dispatch `helios-ui-ready`.

Rules:

1. **Start-up is async and can fail.** A failure shows its message as a notice that stays, sets `data-error` on the workspace element and rejects `ui.ready`. The canvas keeps working. **Mockup:** lines 1064 to 1068.
2. **The budget** is 50 milliseconds before the first frame with no panel open ([01, section 16](01_architecture.md#16-performance-rules)). Views, editors and dialogs are imported when first shown.
3. **Routing is the app's.** The mockup opens a panel from `?tool=` and `&tab=` (lines 999 to 1002). The library offers `ui.open`; the app reads its own address. The library reads no part of the page's address, with one exception a host must ask for: the fragment that names a fold ([12, section 4.2, rule 4](12_views_appearance_and_output.md#42-tab-camera-camera)).
4. **A panel that is not registered yet** when an arrangement names it is opened when its registration arrives. **Mockup:** `awaitingRegistration`, lines 938 to 947; [05, section 8](05_panels.md).

### Resuming

**Current.** When the page opens a network and the engine holds an unfinished session, 0.12 shows a prompt over the canvas, "Resume previous session from {source}?" (or "Resume a previous session?" when there are several), with a button "Resume" and a menu of the sessions ([`HeliosUI.js` 1035 to 1085 and 1180 to 1192](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/HeliosUI.js#L1035-L1085), from `helios.storage.getResumePrompt()`).

1. With documents on and no network given by the host, there is nothing to ask: `init()` opens the active document, as the mockup does.
2. When the host gives a network (a page that always shows one data set) and `getResumePrompt()` returns a prompt, the given network is shown and a notice that stays offers the earlier work: the same sentence, with the action "Resume". Pressing it runs `ui.documents.open(sessionId)`. With several sessions the action is "Choose…" and opens the document list.
3. The notice is dismissed by any edit, since an edit is an answer. Its id is `resume`, so it never queues behind another notice.
4. With `preset: 'panels'` and the deprecated layer the same notice is used; the 0.12 class names of the prompt are not kept ([14](14_compatibility.md)).

### The empty workspace

A document can have no network: a new workspace before anything is imported. The engine always holds a network, so "empty" is a state of the workspace, not of the engine.

1. While empty, the workspace has `data-empty`, the canvas is inert and shows nothing of the previous network, the capability `network` is false (so every panel but Workspace is disabled in the rail, the Workspace overview takes the place of the panels that are open, and `ui.open` of another panel opens the Workspace overview), "Save network" and "Arrange" are disabled, a running layout is stopped and running analyses are cancelled. **Mockup:** `showEmpty`, lines 958 to 968; `show`, line 516.
2. The canvas area shows the welcome: the heading "Add a network" and three buttons, "Open network…" (primary), "Import tables…" and "Generate…". **Mockup:** lines 948 to 953.
3. Leaving the empty state (a network is opened, imported or generated) shows the network with the default mapping, frames it without animation, and opens the Workspace overview in the right dock. When the state is left because another document was opened, that document's own panels are shown instead (rule 5). **Mockup:** `installGraph`, lines 969 to 984.
4. The counts in the rail read "0 nodes · 0 edges" and "0 selected". **Mockup:** `stats`, lines 141 to 155.
5. The workspace shows the overview by itself only for these two changes of the empty state. Opening a document or an example, duplicating a document, and importing or generating into a document that has a network change no panel: a document shows the arrangement it was saved with, and one that was saved without an arrangement (an example) keeps the panels that are open. What the workspace opens for the empty state is part of the document operation and is not an edit: the document stays `saved`. **Mockup deviation:** the mockup ended every one of these operations by showing the overview, which was its start panel; as built at the owner's request the start panel is another one ([07, section 9](07_docks_and_arrangement.md)), and a panel opened after the operation would be an edit of the document that was just opened (file 18).

Checks:

| # | Check | How to verify |
| --- | --- | --- |
| shell-start-01 | The theme is applied before the first paint of the workspace. | Screenshot of the first frame |
| shell-start-02 | A start-up error is shown as a notice, sets `data-error`, and leaves the canvas interactive. | Browser test with a failing catalogue |
| shell-start-03 | A new workspace shows "Add a network", disables every rail entry but Overview, and stops a running layout. | Browser test |
| shell-start-04 | Generating a network from the empty state fills the same document, frames the network and opens the overview. | Browser test |
| shell-start-05 | An arrangement that names a panel registered 200 milliseconds later shows that panel when it arrives. | Port of `studio-panel.mjs` lines 132 on |
| shell-start-06 | With a network given by the host and one unfinished session, the notice offers "Resume"; pressing it shows the session; editing first dismisses it. | Browser test with a seeded session |
| shell-start-07 | Opening an example, duplicating a document and generating into a document with a network keep the open panels; a new workspace shows the overview in their place; a document opened again shows the panels it was saved with; after each the state is `saved`. | Browser test |

---

## 5. The document model

`src/ui/workspace/documents/DocumentController.js` · reached as `ui.documents`

A **document** is what the user calls a workspace: a network, its visual settings and the arrangement of panels, under a name. The controller is the one place that opens, saves and switches documents. It keeps no data itself: it captures from the engine and stores through a `DocumentCatalog` (section 6).

- **Mockup:** `createLibrary`, [`workspaces.js` 55 to 308](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/workspaces.js#L55-L308); the save state, [`studio.js` 156 to 210](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L156-L210).

### 5.1 Records

```ts
interface DocumentSummary {
  id: string;
  name: string;
  icon: string;                     // a glyph name: 'network', 'topics', 'club', 'cast', or a registered icon
  saved: SnapshotInfo | null;       // the last explicit save
  draft: SnapshotInfo | null;       // a recovery draft newer than the save
  previous?: SnapshotInfo | null;   // the save before the last one
  thumbnail?: string;               // an object URL or data URL, when the catalogue has one
}
interface SnapshotInfo { modified: number; nodes: number; edges: number; }
interface Snapshot extends SnapshotInfo {
  empty?: boolean;
  network: ArrayBuffer | Blob | null;   // the network in a portable format; null when empty
  view: object | null;                  // the engine's visualization state
  arrangement: object;                  // the ArrangementModel snapshot (07, section 2)
}
```

**Mockup:** `metadata`, lines 4 to 13; `capture`, lines 63 to 85. A snapshot is captured with `helios.serializeVisualizationStateAsync()` and `helios.saveNetwork('bxnet', { output: 'blob' })`, and applied with `helios.loadNetwork(network, { format, restoreVisualizationState: false })`, then `helios.restoreVisualizationState(view)`, then the arrangement (lines 86 to 100).

### 5.2 The controller

| Member | Description | Mockup lines |
| --- | --- | --- |
| `init()` | opens the active document, else creates the first one from what is shown | 201 to 208 |
| `current()` | the current document's summary, or `null` | 210 |
| `empty()` | whether the current document has no network | 211 |
| `list()` | every document's summary | 209 |
| `state` | `'saved'`, `'dirty'`, `'draft'`, `'saving'` or `'error'` | section 5.3 |
| `open(id)` | switches to another document | 127 to 139 |
| `save()` | an explicit save of the current document | 140 to 145 |
| `draft()` | writes a recovery draft if the document has changed | 120 to 126 |
| `rename(name, id?)` | renames; an empty name throws "Enter a workspace name" | 215 to 225 |
| `duplicate(id?)` | opens the document if needed, then creates "{name} copy" from its newest snapshot | 226 to 230 |
| `remove(id)` | deletes a document that is not the current one. **New:** the mockup cannot delete. | |
| `newDocument(name)` | a new empty document named `name` or "Untitled workspace" | 248 to 262 |
| `addNetwork(name, network)` | into an empty document: fills and saves it; otherwise a new document with that name | 263 to 278 |
| `loadFile(file, format)` | loads a network file into the current document and saves | 279 to 290 |
| `openExample(example)` | opens the example's document, creating it the first time | 231 to 247 |
| `revert()` | back to the last explicit save; the draft is discarded | 291 to 295 |
| `previous()` | swaps the last save and the one before it | 296 to 304 |
| `exportFile(id?)` | the portable file of a document, as a Blob | 146 to 165, section 9 |
| `importFile(file)` | a new document from a portable file | 166 to 190, section 9 |
| `markChanged(reason)` | tells the controller the document changed; views and hosts call it for changes the controller cannot see | `scheduleDraft` |

Rules:

1. **Operations are serial.** Every method above that reads or writes runs after the previous one has settled, so two quick saves, or a save and a switch, cannot interleave. **Mockup:** `serial`, lines 192 to 199.
2. **A switch never loses work.** Before another document is shown, a draft of the current one is written if it has changed. **Mockup:** `await draft()` at the start of `open`, `importFile`, `newDocument`, `addNetwork`, `loadFile`, `openExample`.
3. **A failed switch goes back.** If applying the target throws, the current document's newest snapshot is applied again and the error is rethrown, to be shown as a notice. **Mockup:** the `catch` blocks, for example lines 135 to 138.
4. **Opening shows the newest snapshot**: the draft if there is one, else the save. The state is then `draft` or `saved`. **Mockup:** lines 133 and 205 to 208.
5. **A save keeps one earlier save.** `save()` moves the last save to `previous`, writes the new one and clears the draft. **Mockup:** line 142.
6. **While a document operation runs** (`transition` in the mockup), changes are not recorded as edits and no draft is scheduled; panels are redrawn once at its end. **Mockup:** `workspaceAction`, `studio.js` 599 to 612.
7. **The active document** is remembered in the browser under `{storageKey}.active`, so a reload opens it. **Mockup:** `dataKey`, line 54.
8. **Events.** `helios-document-change` with `reason` `'open'`, `'rename'`, `'save'`, `'revert'`, `'create'` or `'remove'`; `helios-save-state` on every change of `state`.

### 5.3 The save state

```
            edit                1.5 s without another edit, drafts on
  saved ───────────▶ dirty ───────────────────────────────────▶ draft
    ▲                  │  ▲                                        │
    │                  │  └────────────── edit ────────────────────┘
    │   save()         ▼
    └──────────── saving ──── failure ──▶ error ── save() ──▶ saving
```

| State | Meaning | Save button: word and tooltip (**Mockup:** `saveIndicator`, lines 157 to 171) |
| --- | --- | --- |
| `saved` | the document equals its last explicit save | "Saved"; "Workspace saved at {time}"; a check mark |
| `dirty` | changed since, and no draft of the change yet | "Unsaved"; "Unsaved changes · Save workspace" |
| `draft` | changed since, and a recovery draft holds the change | "Draft"; "Local recovery draft kept · Save workspace" |
| `saving` | a save is in progress | "Saving…"; "Saving workspace…" |
| `error` | the last save failed | "Retry save"; "Save failed · Retry" |

The button itself is the status part of the rail ([08, section 7](08_bars_and_tools.md)); its accessible name is the word it shows and then the action, "Saved. Save workspace" or "Unsaved. Save workspace", so it always ends in "Save workspace". The state is on it as `data-state`.

Rules:

1. **What counts as an edit.** `markChanged` is called by the controller's own listeners for: a write, with source `ui`, to a settings key that the document carries (every key but those of scope `user` or `session`, [01, section 7.4](01_architecture.md#74-interface-state)); `topology:changed`; `attribute:changed` for an attribute whose name does not start with `_helios_`, plus changes to or removal of the network's `_helios_attribute_descriptions` metadata; a selection change the user made (the reasons `node-selection`, `edge-selection`, `node-selection-set`, `edge-selection-set`, `clear`, `selector-rules`, `restore-attribute`, `options`, `binding`); a camera move whose origin is `user`, `interaction` or `ui`; a committed change of the arrangement; starting, pausing or reheating a layout; `network:replaced` outside a document operation. **Mockup:** `studio.js` 887 to 889, 902, 1012 to 1052. Renderer bookkeeping and programmatic camera moves are not edits. Folding the rail is not an edit either: `ui.rail.expanded` is the user's preference, not the document's. **Mockup:** line 1012 counts it.
2. **Revisions.** Every edit increases a revision counter. A draft or a save that finishes after a newer edit does not set the state to `draft` or `saved`: the state stays `dirty` and another draft is scheduled. **Mockup:** lines 175 to 182 and 192 to 203.
3. **Drafts.** A draft is written 1.5 seconds after the last edit, when "Keep a local recovery draft" is on ([11, section 2](11_views_project_and_data.md#2-workspace-view-workspace)). With it off the state goes from `dirty` only by saving. **Mockup:** `queueDraft`, lines 172 to 183.
4. **Saving** shows the notice "Saved workspace". If the user switched documents while it ran, the state of the new document is left alone. **Mockup:** `saveCurrent`, lines 191 to 204.
5. **Leaving the page** with the state `dirty` (no draft holds the change) asks the browser to confirm, through `beforeunload`. With a draft there is nothing to lose and nothing is asked. **New:** the mockup does not ask. A host turns this off with `documents: { confirmLeave: false }`.
6. **`Mod+S`** runs `workspace.save` from anywhere in the page with the `studio` preset. **Mockup:** lines 1053 to 1058.

### 5.4 Checks

| # | Check | How to verify |
| --- | --- | --- |
| shell-doc-01 | Opening an example from the list shows its name in the switch, closes the list and keeps the open panels; the overview, once opened, shows its network name and node count. | Port of `workspace-navigation.mjs` lines 20 to 26 |
| shell-doc-02 | Renaming the workspace and the network changes the state to `dirty`, then `draft`; saving gives `saved`; after a reload both names are there and the state is `saved`. | Port of lines 35 to 48 |
| shell-doc-03 | Ten `save()` calls in a row write ten times in order and end `saved`. | Unit test with a slow catalogue |
| shell-doc-04 | Opening a document whose network cannot be read shows the error and leaves the previous document on screen, unchanged. | Unit test with a corrupt record |
| shell-doc-05 | An edit made while a save is in progress leaves the state `dirty` after the save. | Unit test |
| shell-doc-06 | With drafts off, an edit gives `dirty` and no catalogue write; `beforeunload` is cancelled. With drafts on and the state `draft`, it is not. | Unit test |
| shell-doc-07 | A programmatic camera move, a hover and a legend redraw are not edits. | Unit test over the listener list |
| shell-doc-08 | `previous()` twice returns to the same save. | Unit test |
| shell-doc-09 | `duplicate()` creates "{name} copy" with the same counts and leaves the original unchanged. | Unit test |
| shell-doc-10 | With `documents: false` the rail has no switch and no save button, the Workspace view has no History tab and no Workspace name, and `ui.documents` is `null`. | views-workspace-05 |

---

## 6. `DocumentCatalog` and its implementations

`src/ui/workspace/documents/DocumentCatalog.js`

The storage the controller writes to. It is an interface, so that the browser, a desktop host and a test each bring their own.

```ts
interface DocumentCatalog {
  list(): Promise<DocumentSummary[]>;
  read(id: string, which: 'saved' | 'draft' | 'previous'): Promise<Snapshot | null>;
  write(id: string, which: 'saved' | 'draft', snapshot: Snapshot, summary: Partial<DocumentSummary>): Promise<void>;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
  discardDraft(id: string): Promise<void>;
  activeId(): Promise<string | null>;
  setActiveId(id: string): Promise<void>;
  capabilities: { drafts: boolean; previous: boolean; thumbnails: boolean };
  subscribe?(listener: () => void): () => void;     // the list changed elsewhere, for example in another tab
}
```

Rules:

1. Summaries are small and are stored apart from the network bytes, so listing does not read networks. **Mockup:** the `summaries` store, lines 3 to 53.
2. A write is atomic: after a failure the record is what it was. A catalogue that cannot promise this says so in its documentation, and the controller's check shell-doc-04 is run against it.
3. `capabilities` tell the views what to show: without `previous` the History tab has no "Previous save" row; without `drafts` the recovery switch is absent and the state `draft` never occurs.

### Implementations

| Class | Storage | Used by |
| --- | --- | --- |
| `SessionCatalog` | `helios.storage` sessions | the default when the capability `sessions` holds |
| `MemoryCatalog` | a `Map` | tests, and a host with storage off that still wants several documents in one visit |
| a host's own | files, a server | the desktop and Mac apps ([master plan, section 11](plan.md)) |

### `SessionCatalog`: the mapping to the engine

| Catalogue | Engine (`helios.storage`) | State |
| --- | --- | --- |
| `list()` | `listSessionSummaries()` | exists |
| `read(id, 'saved')` and applying it | `restoreSession(id)` | exists; the catalogue lets the engine apply the session instead of handing bytes to the controller |
| `write(id, 'saved')` | `saveSession()` then `acknowledgeSavedSnapshot()` | exists |
| drafts | the engine's autosave (`preferences.autosave`, `network.persistence.autosave`, `positions.persistence.autosave`) and `hasPendingStateChanges()` | exists as autosave into the same session; see gap S1 |
| `rename` | `setSessionNickname(name, id)` | exists |
| `remove` | `deleteSession(id)` | exists |
| a new document | `startNewSession()` | exists |
| `activeId()` | `getUnfinishedSessionId()` and the resume list (`getResumeSessions()`) | exists |
| thumbnails | `captureSessionThumbnail()` | exists |
| `read(id, 'previous')` | none | gap S2 |

Gaps, to be closed in the engine as part of phase 10 (they join the master plan's core changes):

| # | Gap | Proposal |
| --- | --- | --- |
| S1 | The engine autosaves into the session itself. There is no separate "last explicit save" to revert to once autosave has run. | A session keeps two state slots: the explicit save and the autosaved draft. `saveSession({ explicit: true })` writes the first and clears the second; autosave writes the second. `restoreSession(id, { slot })` chooses. Old sessions read as an explicit save with no draft. |
| S2 | No earlier save is kept. | Keep the previous explicit slot when a new explicit save is written (state only when the network is unchanged, to bound storage). Until then `capabilities.previous` is `false` and the row is absent. |
| S3 | The arrangement moves from the `uiState` payload of 0.12 to the settings key `ui.arrangement`, which sessions and portable files carry ([01, section 7.4](01_architecture.md#74-interface-state)). | Core change C6 of the master plan: write the key, read both shapes. |

Until S1 lands, `SessionCatalog` reports `drafts: false` and the interface behaves as 0.12 does: one session, saved by the engine's autosave or by the button, with the 0.12 indicator states mapped onto `saved`, `dirty`, `saving` and `error` ([14](14_compatibility.md)).

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| shell-catalog-01 | The controller's checks shell-doc-01 to 09 pass against `MemoryCatalog`. | Unit tests |
| shell-catalog-02 | The same checks pass against `SessionCatalog` in a browser, with the rows that need S1 or S2 skipped until they land, and the skip listed. | Browser tests |
| shell-catalog-03 | A session written by 0.12 appears in `list()` with its nickname and counts and opens. | Fixture database |
| shell-catalog-04 | A document created in one tab appears in the list of another after it is reopened. | Two pages in one browser context |
| shell-catalog-05 | A quota error during a save gives the state `error`, a notice with the reason, and an intact previous save. | Storage stub that throws |

---

## 7. The workspace switch and the document list

### The switch

The button at the top of the rail ([08, section 6](08_bars_and_tools.md), slot `switch`). **Mockup:** `#document`, `index.html` 34 to 36; `onName`, `studio.js` 985 to 991.

- Content: the document's glyph, its name (one line, cut with an ellipsis; hidden while the rail is collapsed), a small arrow.
- Accessible name "Manage workspaces · {name}", tooltip "Workspaces · {name}", `aria-expanded`, `aria-controls` the drawer.
- Pressing it opens the document list in a [`HeliosDrawer`](06_windows_and_overlays.md#5-heliosdrawer) headed "Workspaces".

### `HeliosDocumentList`

`<helios-document-list>` · extends `HeliosElement` · `workspace/documents/HeliosDocumentList.js`

The content of the drawer, and usable by itself as a home page. **Mockup:** `homeView`, `home-view.js` 112 to 177. **Picture:** [`component-workspace-drawer`](reference/images/component-workspace-drawer.png).

```
 [ New workspace… ] [ Open file… ]         two buttons: primary, secondary
 On this device                            group label
  ⁂  Research topics            Current ⋯  row: glyph, name, "119 nodes · 340 edges", mark, manage button
  ⁂  Character study                    ⋯
 Examples                                  group label; only examples not opened yet
  ⁂  Karate club
```

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `documents` | the controller | from context | |
| `examples` | `ExampleSpec[]` | the workspace's | |
| `actions` | boolean | `true` | Shows the two buttons |

Events: `helios-document-open` `{ id }`, `helios-document-manage` `{ id }`, `helios-document-new`, `helios-document-import`, `helios-example-open` `{ id }`. In a workspace they are handled by the shell; a host that uses the list alone listens to them.

Rules:

1. **Order:** the current document first, then by the time of the newest snapshot, newest first. **Mockup:** lines 156 to 162.
2. **A row** is one button named "Open {name}" holding the glyph, the name and "{n} nodes · {m} edges" (of the draft if there is one), and for the current document the word "Current" and `aria-current="true"`; beside it a button "⋯" named "Manage {name}". **Mockup:** `workspaceRow`, lines 122 to 149.
3. **Glyphs.** Four small drawings of a network, 40 by 32, lines and seven or five dots, each with its own colour set as `--helios-ui-document-color`: `topics` `#72b6d9`, `club` `#b69ade`, `cast` `#deab74`, `network` `#77bba7`. They are registered icons `document-topics`, `document-club`, `document-cast`, `document-network`; an unknown name gives `network`. A catalogue with thumbnails shows the thumbnail in place of the glyph. **Mockup:** lines 6 to 111. **New:** thumbnails.
4. **Examples** are listed only while no document with the example's id exists; opening one creates that document. **Mockup:** lines 172 to 175; `openExample`.
5. **Choosing** a row closes the drawer and switches; the list is drawn when the drawer opens ([06, drawer rule 3](06_windows_and_overlays.md#5-heliosdrawer)).
6. With documents in another tab changing, the list is drawn again from `catalog.subscribe`.

```ts
interface ExampleSpec {
  id: string;                 // 'example:karate'
  name: string; icon?: string;
  nodes: number; edges: number;                 // shown before it is loaded
  load(): Promise<{ network, configure?(helios): void }>;
}
```

The mockup's two examples (Karate club, 34 nodes and 78 edges; Les Misérables, 77 and 254) are data of the app, passed as `examples`. The library ships none.

### The manage dialog

A [`HeliosDialog`](06_windows_and_overlays.md#4-heliosdialog) headed "Manage workspace". **Mockup:** `manageDocument`, `studio.js` 621 to 632.

| Part | Action | Notice |
| --- | --- | --- |
| "Name": a text field named "Workspace name", selected on opening | | |
| Rename | `rename(value, id)` | "Renamed workspace" |
| Duplicate | `duplicate(id)` | "Duplicated workspace" |
| Download | `exportFile(id)`, saved as "{name}" with the portable extension | |
| Save workspace (the current document only) | `save()` | "Saved workspace" |
| Delete (not the current document) | asks "Delete {name}? This cannot be undone.", then `remove(id)` | "Deleted workspace". **New** |

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| shell-list-01 | The current document is first and marked; the others follow by time. | Unit test |
| shell-list-02 | An example disappears from "Examples" once opened and appears under "On this device". | Browser test |
| shell-list-03 | On a phone the drawer lies inside the viewport and "Close workspaces" closes it. | Port of `workspace-navigation.mjs` lines 64 to 69 |
| shell-list-04 | The list alone, in a page without a workspace, shows documents from a given controller and dispatches its events. | Sample page |
| shell-list-05 | Deleting asks first, cannot target the current document, and removes the row. | Browser test |

---

## 8. Dialogs that create or open

Each is a [`HeliosDialog`](06_windows_and_overlays.md#4-heliosdialog) opened by a command, so the rail, the Import tab, the welcome and the document list all open the same thing.

| Command | Heading | Opens from |
| --- | --- | --- |
| `workspace.new` | New workspace | the document list, the Import tab ("New network…") |
| `network.generate` | Generate network | the Import tab, the welcome |
| `network.import-tables` | Import tables | the Import tab, the welcome |
| `network.open` | (the file chooser) | the rail, the Import tab, the welcome |
| `workspace.open` | (the file chooser) | the Import tab, the document list ("Open file…") |

### New workspace

A text field named "New workspace name" holding "Untitled workspace", selected; a button "Create workspace". It calls `newDocument(name)`, closes, and notifies "Created workspace"; the workspace shows the overview for the empty document (section 4, "The empty workspace"). **Mockup:** `newDialog`, `studio.js` 771 to 780.

### Generate network

**Mockup:** `generator`, `import.js` 27 to 100.

| Row | Control | Default | Rule |
| --- | --- | --- | --- |
| Model | icon picker | Small world | Small world (WS), Preferential attachment (BA), Random geometric (GEO), Waxman (WAX), 2D lattice (LA), Stochastic block (SBM), Erdős–Rényi (ER) |
| Nodes | slider and number | 120 | 6 to 10,000, except on the lattice |
| Parameters | sliders and numbers | per model | Hover the question marks for a brief description. |
| Seed | number and dice | 1 | Randomize or enter a repeatable seed. Omitted on the deterministic lattice. |
| Action | button | | "Generate network" into an empty workspace, else "Create workspace" |

Small world starts with two neighbors per side and rewiring probability 0.1. Preferential attachment adds two edges per new node. Random geometric uses radius 0.12. Waxman starts with alpha 0.4 and beta 0.2. The 10 by 12 lattice can wrap opposite sides. Stochastic block divides nodes evenly across groups with separate within-group and between-group probabilities. Erdős–Rényi connects each unordered pair independently with probability 0.05 by default.

The picker shows abbreviated names beside the icons at 726 pixels of content width and above. At smaller widths it runs horizontally with the names underneath. The selected model’s name appears above its parameters. Hover or focus a picker button for the full name. The SBM icon has three irregular clusters. Seed, the dice button and the submit action share a line below the parameters. Host-defined models use the full-name select. The square preview uses the same scale on both axes. It appears beside the parameters when the built-in picker has at least 590 pixels of content width. On smaller screens it sits above the parameters. The illustration draws at most 500 nodes, with a count when sampled. A given seed keeps node positions stable during probability changes. Submitting calls the network library's full generator. The result gets start positions on a spiral (node `i` at angle `i × 2.39996323` and radius `22 × √i`), is given to `addNetwork(modelName, network)`, and an error is shown in the dialog, which stays open. The list of models is a registry collection `generators` (`{ id, label, parameters, generate(values) }`, with the parameter shape of an analysis method), so a host adds its own. **New:** the collection.

### Import tables

**Mockup:** `tables` and `parse`, `import.js` 101 to 240.

1. The side-by-side Nodes and Edges zones each accept one file by drop or “Choose file”. Supported extensions are `.csv`, `.tsv`, `.txt`, `.parquet`, `.feather` and `.arrow`. The binary reader loads on demand, reads Parquet or Feather V2 (Arrow IPC), and preserves 64-bit integer IDs as text. “Use sample tables” fills both zones.
2. **Parsing.** The delimiter is a tab if the first line has one, else a comma. Quoted fields, doubled quotes inside them and line breaks inside them are read. A byte order mark is removed. Errors, shown in the dialog: "Unclosed quoted field."; "Each table needs a header and at least one row."; "Check the column names and number of fields." (an empty or repeated column name, or a row of another length).
3. With both tables read: the status "{n} nodes · {m} edges"; selects "Node ID" (the nodes' columns), "Source" and "Target" (the edges' columns, defaulting to the first and second) and "Direction" (Undirected, Directed); a preview of the edge table's first three rows; the action button, "Import network" into an empty workspace, else "Import as new workspace" (`studio.js` 782 to 784).
4. **Validation on import:** "Each node ID must be present and unique."; "Choose different source and target columns."; "Unknown endpoint: {value}".
5. **Attributes.** Every other column becomes an attribute of its scope; a column whose values are all finite numbers becomes Float, else String; the node id column is always String; columns whose name starts with `_helios_` are skipped.
6. The result is given to `addNetwork('Imported tables', network)`; the dialog closes and the notice reads "Opened {name}" (`createFromGraph`, `studio.js` 788 to 802); the panels stay as they are (section 4, "The empty workspace", rule 5). Generate network ends the same way.
7. Parsing a large file must not block the page: above 5 megabytes it runs in slices with a progress bar. **New:** the mockup parses in one pass.

### Open network

The chooser accepts `.xnet`, `.zxnet`, `.bxnet`, `.gml`, `.gt` and `.gt.zst`; the format is the file's extension with `.zst` removed. It calls `loadFile(file, format)`, shows the Nodes tab of Network data and notifies "Opened {file name}". **Mockup:** `openNetwork`, `studio.js` 580 to 593. The list of extensions comes from the engine's readers.

### Open workspace

The chooser accepts the portable formats of section 9. It calls `importFile(file)` and notifies "Opened workspace". **Mockup:** `pickWorkspace`, `studio.js` 807 to 815, which accepts `.helios-workspace` only.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| shell-create-01 | "Create workspace" gives an empty document with the typed name, the overview open and the welcome on the canvas. | Browser test |
| shell-create-02 | Check the seven model buttons, generation with the requested node count, and the range message for 5 nodes. | Browser test |
| shell-create-03 | The sample tables import as 4 nodes and 4 edges with a Float "Score" and "Weight" and a String "Name". | Unit test of the parser and the builder |
| shell-create-04 | Each parsing and validation message appears for its fixture. | Unit tests, one fixture per message |
| shell-create-05 | A quoted field containing a comma, a doubled quote and a line break is read as one value. | Unit test |
| shell-create-06 | Opening a `.bxnet` file replaces the network of the current document, keeps the earlier save reachable as "Previous save", and notifies. | Port of `network-overview.mjs` lines 84 to 91 |

---

## 9. Files and the host

### The portable file

Decision D8: the file a user downloads as "the workspace" is the engine's portable network file with the visualization state attached, not a container of the interface's own. `exportFile()` calls `helios.storage.saveNetworkSnapshot(format, options)`, which is `helios.savePortableNetwork` with `includeVisualization` on ([`HeliosStorageManager.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/storage/HeliosStorageManager.js), **Current**). The arrangement travels in that state as the key `ui.arrangement`. `importFile(file)` calls `helios.storage.restoreNetworkSnapshot(file)`, which loads the network with `restoreVisualizationState` on, and creates a document named after the file.

| | Mockup | Library |
| --- | --- | --- |
| extension | `.helios-workspace` | the network format's own (`.zxnet` by default) |
| content | a 4 byte length, a JSON header (`format: 'helios-workspace'`, `version: 1`, name, icon, view, arrangement, counts), then the network in BXNet (`pack`, lines 146 to 165) | one network file; the state is a network attribute |
| reading | `unpack`, lines 166 to 190, with the errors "Choose a Helios workspace file", "Invalid workspace header", "Unsupported workspace document", "Missing workspace graph" | the engine's reader; a file without attached state opens as a network with default settings |

The library reads the mockup's `.helios-workspace` files too, through a small reader (`readStudioWorkspace(file)`, 60 lines, the `unpack` above), so documents downloaded from the design preview can be opened. It never writes that format.

Consequences for the interface: "Open a network…" and "Open a workspace…" read the same kind of file. The difference is where the result goes: "Open a network…" loads into the current document; "Open a workspace…" creates a new document from the file. See open question 2.

### A host that owns files

```js
new HeliosUI({
  helios,
  files: {
    async open({ accept, purpose }) { return file; },            // purpose: 'network' or 'workspace'; return a File, a Blob with a name, or null
    async save(blob, name, { purpose }) { /* write it */ },      // purpose: 'network', 'workspace' or 'figure'
  },
});
```

1. With `files.open` the library never creates a file input; with `files.save` it never creates a download link. A desktop host shows its native dialogs. **Current:** the host hooks of core change C2.
2. Without the capability `files`, every control that opens or saves a file is absent ([11](11_views_project_and_data.md), [12](12_views_appearance_and_output.md)).
3. A host with its own `DocumentCatalog` and `files` (the desktop and Mac apps) gets the same interface over files on disk: the switch lists recent files, Save writes the file.
4. Downloads made by the library revoke their object URL after 30 seconds. **Mockup:** `dl`, `studio.js` 107 to 114.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| shell-files-01 | A downloaded workspace file opens in a fresh browser profile with the same network, mapping, camera and panel arrangement. | Browser test with two contexts |
| shell-files-02 | A `.helios-workspace` file written by the mockup opens as a new document. | Fixture file |
| shell-files-03 | With `files.open` and `files.save` given, no `input[type=file]` and no `a[download]` is ever created. | Mutation observer in a browser test |
| shell-files-04 | A network file without attached state opens with default settings and no error. | Browser test |

---

## 10. Tests to port

| Existing test | What it covers | Becomes |
| --- | --- | --- |
| `heliosweb-dev/tests/workspace-navigation.mjs` (72 lines) | the drawer, opening an example, names, the save states across a reload, arrangements with reset and undo, the drawer on a phone | shell-doc-01, 02; shell-list-03; the arrangement part in [07](07_docks_and_arrangement.md); the links corner in [08](08_bars_and_tools.md) |
| `heliosweb-dev/tests/studio-panel.mjs`, `studio-extension-guide.mjs` | registering panels before and after start-up | shell-start-05; [15](15_extending_and_reuse.md) |
| `heliosweb-dev/tests/network-overview.mjs` lines 77 to 91 | download and reopen of a network | shell-create-06; views-export-05 |
| `helios-web/tests/interface-persistence.spec.js`, `ui-responsiveness.spec.js`, `storageManager.test.js` | sessions, the resume flow, storage off | shell-catalog-02, 03; shell-start-06; listed one by one in [14](14_compatibility.md) |

---

## 11. Open questions

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | One name or two? A document has a workspace name and a network name, and one Save. The user asked earlier whether these could be one name and one save. | Keep both in the model, because a network file carries its own title and a workspace can be renamed without touching the data. In the interface, show one field ("Name") while the two are equal and reveal the second only when they differ or the user asks ("Name the network separately"). Build this as a prototype before deciding; it is listed in the offers that are still open. |
| 2 | "Open a network…" replaces the network of the current document (the mockup's `loadFile`); "Generate" and "Import tables" create a new document unless the workspace is empty (`addGraph`). The two rules differ. | Make them the same: into an empty workspace, fill it; otherwise create a new document named after the file. Replacing stays available as "Replace network…" in the Import tab. This is a change from the mockup and needs the user's decision. |
| 3 | The engine has no separate explicit save and no earlier save (gaps S1, S2). | Do S1 in phase 10. Without it the states `draft` and "Restore last save" cannot be honest. S2 can follow later; the row is hidden until then. |
| 4 | Should the library ship the two example networks? | No. They are 40 kilobytes of data that most embeds do not want. The app passes them as `examples`. |
| 5 | Deleting a document is new. Should a deleted document be recoverable? | Not in the first release: ask before deleting, and say it cannot be undone. A "Recently deleted" group needs storage work that nobody has asked for. |
| 6 | Should the library ask before leaving the page with unsaved changes? | Yes, only in the state `dirty`, and let a host turn it off. Desktop hosts handle closing a window themselves through core change C2. |
