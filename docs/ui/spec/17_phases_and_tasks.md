# Phases and tasks

The order of work, phase by phase, with the tasks of each phase, the specification each task implements, the engine changes it needs, the tests it brings and the gate that ends it.

This file refines section 10 of the [master plan](plan.md). The thirteen phases and their order are the same. What is added: tasks, the engine changes found while writing files 07 to 14, the checks each phase owns, and the decisions each phase waits for.

Nothing here starts until the plan is approved.

## Contents

| # | Part |
| --- | --- |
| 1 | [How to read this file](#1-how-to-read-this-file) |
| 2 | [Order](#2-order) |
| 3 | [Engine changes](#3-engine-changes) |
| 4 | [Phases](#4-phases) |
| 5 | [Which checks belong to which phase](#5-which-checks-belong-to-which-phase) |
| 6 | [Decisions each phase waits for](#6-decisions-each-phase-waits-for) |
| 7 | [After 0.13](#7-after-013) |
| 8 | [Before the first task](#8-before-the-first-task) |

---

## 1. How to read this file

- **Sizes** count reviewable changes, as in the master plan: S is up to 3, M is 4 to 8, L is 9 to 15, XL is more than 15.
- **A task** is one reviewable change or a small run of them: one component with its styles, gallery entry, tests and documentation. Its id is the phase and a number (`P3.4`).
- **Spec** names the file and section that says what to build. The task is done when the checks of that section pass and are named in test titles ([16, section 3](16_testing.md#3-from-a-check-to-a-test)).
- **An engine change is the first task of the phase that needs it.** A view's table is tested against registered state keys ([16, section 6](16_testing.md#6-generated-tests)), so the keys come before the view. Each engine change brings its own tests and an entry in `CHANGES.md`, and none touches the native code.
- **Every task follows the repository's instructions:** run the relevant tests after the change; add tests for behaviour changes; update `docs/` and the README when the public API changes; keep `docs/examples/basic` working; never edit `src/index.d.ts` by hand (generate it); read WASM buffers inside `withBufferAccess` and take views after allocating; no fallback or workaround without approval.
- **Branches.** Work lands on `dev` behind the app flag `?interface=studio` until phase 11 (master plan D4). No phase changes what a user of 0.12 sees before the switch, except phase 5 (the canvas toolbar), which is designed to look and behave like the quick controls it replaces.

---

## 2. Order

```
0 ── 1 ── 2 ── 3 ── 4 ── 6 ──┬── 7 ──┐
               └── 5 ────┘   ├── 8 ──┤
                             ├── 9 ──┼── 11 ── 12
                             └── 10 ─┘
```

| Phase | Name | Size | Needs | Can run beside |
| --- | --- | --- | --- | --- |
| 0 | Prepare | S | approval | |
| 1 | Core and themes | M | 0 | |
| 2 | Controls and settings | L | 1 | |
| 3 | Panels, windows and overlays | L | 2 | 5 |
| 4 | Docks and arrangement | L | 3 | 5 |
| 5 | Bars, tools and commands | M | 2 | 3, 4 |
| 6 | Shell and first views | L | 4, 5 | |
| 7 | Data, inspection, selection, filters | L | 6 | 8, 9, 10 |
| 8 | Mapping | XL | 6 | 7, 9, 10 |
| 9 | Analysis, export, import | L | 6 | 7, 8, 10 |
| 10 | Documents | L | 6 | 7, 8, 9 |
| 11 | Switch | M | 7, 8, 9, 10 | |
| 12 | Other projects | M | 11 published | |

Phases 7 to 10 touch separate folders (`views/data`, `views/inspect`, `views/mapping`, `views/analyze`, `views/export`, `workspace/documents`) and separate engine areas, so they can be done by different people at once or by one person in any order. The recommended single-person order is 7, 10, 9, 8: data first because every other view links into it; documents next because saving makes the flagged app usable for real work; mapping last because it is the largest and gains from everything before it.

---

## 3. Engine changes

The master plan lists nine (C1 to C9). The detail files change two and add four.

| # | Change | From | Phase | State |
| --- | --- | --- | --- | --- |
| C1 | The `quickControls` option creates `HeliosCanvasToolbar`; the toolbar code and its private style sheet leave `Helios.js` | master plan; [08, section 9](08_bars_and_tools.md#9-compatibility) | 5 | unchanged |
| C2 | A public host interface in place of the private members the interface reads or installs: confirmation hooks for loading a network and for leaving unsaved work, the last loaded file's name and format, theme defaults, file open and save hooks | master plan; [13, section 9](13_shell_and_documents.md#9-files-and-the-host) | 6 (theme, file name), 9 (confirmations, files) | unchanged |
| C3 | Move `shallowCloneChannelConfig` from `src/ui/utils` to `src/behaviors` | master plan | 8 | unchanged; the old path re-exports it ([14, section 9](14_compatibility.md#9-control-factories-and-source-paths)) |
| C4 | `InterfaceBehavior` takes a height and a container size | master plan; [01, section 12](01_architecture.md#12-layout-mode) | 4 | unchanged |
| C5 | **State metadata audit.** Wider than "register missing keys". Four parts, each landing with the view that needs it | master plan; [01, section 7](01_architecture.md#7-settings-and-state-binding); files 11 and 12 | 2, 6, 7, 8, 9 | **expanded**, below |
| C6 | The arrangement is stored in the settings key `ui.arrangement`; `createDefaultUIState` and the `uiState` payload are read in both shapes | master plan; [07, section 13](07_docks_and_arrangement.md#13-compatibility) | 4 | unchanged |
| C7 | A public accessor for the camera basis vectors | master plan; [12, section 4](12_views_appearance_and_output.md#4-scene--effects-view-scene) | 6 | unchanged |
| C8 | Move the file-drop overlay styles into the core | master plan | 11 | unchanged |
| C9 | Retire the 0.12 accessor-based binding plumbing: `ui:binding-change`, `UI_BINDINGS` and `bindHeliosAccessor`. Binding itself stays and is the base of every control: a control binds to a `helios.states` key ([01, section 7](01_architecture.md#7-settings-and-state-binding)) | master plan | **1.0, not the switch** | **changed**: they are deprecated at the switch and removed in 1.0, because the deprecated layer and `helios-mac` use them ([14, section 8](14_compatibility.md#8-state-helpers-and-binding-events)) |
| C10 | `registerColormap(key, descriptor)`: a host can add a palette | [10, open question 8](10_editors.md) | 8 | **new** |
| C11 | An optional `group` on the bindings of a layout descriptor, so the Layout view groups parameters without matching labels | [12, open question 6](12_views_appearance_and_output.md) | 6 | **new**, backward compatible |
| C12 | Sessions keep an explicit save apart from the autosaved draft (`saveSession({ explicit: true })`, `restoreSession(id, { slot })`), and optionally the previous explicit save | [13, gaps S1 and S2](13_shell_and_documents.md#6-documentcatalog-and-its-implementations) | 10 | **new** |
| C13 | The engine keeps emitting `data-helios-quick-control` and the `.helios-quick-controls` class through the new toolbar for one release | [08, section 9](08_bars_and_tools.md#9-compatibility); [14, section 10](14_compatibility.md#10-class-names-attributes-and-tokens) | 5 | **new**, part of C1 |

### C5 in parts

| Part | What | Needed by | Phase |
| --- | --- | --- | --- |
| C5a | Ranges and steps on the numeric entries that have none (42 `auto` entries), and an explicit controller for array entries (`direction`, `color`) | every bound control ([01, section 7](01_architecture.md#7-settings-and-state-binding)) | 2 |
| C5b | `editing.enabled`, bound to `helios.editing()`, and `behaviors.appearance.interactionRenderOrder`, bound to `helios.interactionRenderOrder()` | the canvas toolbar's edit tools, Network data, Interaction styles ([11, sections 3 and 4](11_views_project_and_data.md#3-network-data-view-data)) | 6 |
| C5c | `behaviors.hover.*` (the hover behavior's settings) and the ten state styles (selected, highlighted, hover, and the "others" styles and tones, for nodes and edges) | Interaction styles ([11, section 4](11_views_project_and_data.md#4-inspect--select-view-inspect)) | 7 |
| C5d | `density.*` (the options of `helios.density`, which the engine does not persist today) and `behaviors.legends.legendClickAction` | Mapping: Density and Legends ([12, sections 2.5 and 2.6](12_views_appearance_and_output.md#2-mapping--style-view-mapping)) | 8 |
| C5e | `behaviors.exporter.*` (thirteen figure options) | Export ([12, section 5](12_views_appearance_and_output.md#5-export-view-export)) | 9 |

Each part: register the keys with label, type, default, range and scope; make the accessor read and write through the key, so that code that calls the accessor and a control that writes the key agree; add the keys to the persistence and portable-state tests; extend the parity fixture. A session saved before the change must open unchanged: a key that is absent takes its default.

---

## 4. Phases

### Phase 0: prepare (S)

Goal: a place to build in, and the measurements later phases are judged against.

| Task | What | Spec |
| --- | --- | --- |
| P0.1 | Bring the working checkout to `origin/dev`. Confirm the decisions of the master plan's section 3 and the questions of section 6 below marked "before phase 0". | |
| P0.2 | Move this folder to `docs/ui/spec/` in the repository, with the reference pictures and data. Fix the relative links to the master plan. | [16, section 3, rule 5](16_testing.md#3-from-a-check-to-a-test) |
| P0.3 | Create `src/ui/` folders of [01, section 1](01_architecture.md#1-layers-and-import-rules), `src/ui/index.js`, the second build entry and the `./ui` export. The old interface moves untouched to `src/ui/legacy/` and stays the one the root entry exports. | [01, section 17](01_architecture.md#17-packaging) |
| P0.4 | The gallery (`docs/ui-gallery/`), the fixture pages, the three new Playwright projects, the three new commands. | [16, sections 2 and 4](16_testing.md#2-files-commands-and-engines) |
| P0.5 | `tests/ui-source-rules.test.js` with the fourteen rules, passing on an empty tree. | [01, section 19](01_architecture.md#19-checks-for-the-foundation) |
| P0.6 | `scripts/ui-checks.mjs`, `tests/ui-checks.json`, the coverage command. | [16, section 3](16_testing.md#3-from-a-check-to-a-test) |
| P0.7 | Capture the 0.12 fixtures: a state object, a session database, a network file with attached state, the class and test id lists. Measure the interface's share of the bundle and store the size baseline. | [16, sections 4 and 8](16_testing.md#8-performance-and-size) |
| P0.8 | The parity fixture: the state keys of `reference/state-keys.json` against the keys the view tables claim, with the "to register" list. | [16, section 6.2](16_testing.md#62-state-key-parity) |

**Done when** an empty element on a stub base class renders in the gallery in three engines, the package builds with both entries, and every existing test passes unchanged.

### Phase 1: core and themes (M)

| Task | What | Spec |
| --- | --- | --- |
| P1.1 | `HeliosElement`, properties, `defineElement` and `defineHeliosUI`, styles, ids | [01, sections 2 to 5](01_architecture.md#2-helioselement) |
| P1.2 | Context, `<helios-scope>`, several instances | [01, section 6](01_architecture.md#6-context) |
| P1.3 | Registries, strings, icons, errors and lifetimes | [01, sections 8, 13, 14, 15](01_architecture.md#8-registries) |
| P1.4 | Overlay layer, pointer sessions, focus, layout mode | [01, sections 9 to 12](01_architecture.md#9-overlay-layer) |
| P1.5 | Tokens, the dark theme from the mockup, the light and high-contrast themes, `ThemeManager`, surface material, density, old names | [02](02_themes_and_tokens.md) |
| P1.6 | The gallery's token page; the contrast test; the two-copies test | [02](02_themes_and_tokens.md); [16, section 7](16_testing.md#7-accessibility) |

**Done when** the source rules pass on the new tree, a host can define a theme and apply it to a subtree, and `HeliosSwitch` (built here as the worked example of [01, section 18](01_architecture.md#18-a-complete-component-start-to-finish)) passes its checks.

### Phase 2: controls and settings (L)

| Task | What | Spec |
| --- | --- | --- |
| P2.1 | **C5a**: ranges, steps and controllers on the state entries | section 3 |
| P2.2 | `SettingsStore`, `HeliosStatesStore`, `MemorySettings`, the controller resolver | [01, section 7](01_architecture.md#7-settings-and-state-binding) |
| P2.3 | `HeliosControl` and the controls, one task each: button, icon button, switch, mode switch, segmented, select, number field, slider, value control, interval, text, color, checklist, vector | [03](03_controls.md) |
| P2.4 | Setting row, setting, mark, group, disclosure, the label column, the settings view and schema, the builder (`ui.setting`, `ui.group`, `ui.row`, ...) | [04](04_settings.md) |
| P2.5 | The palette picker and the direction globe | [10, sections 1 and 2](10_editors.md#1-heliospalettepicker) |
| P2.6 | The first size measurement of both bundles against the baseline | [16, section 8](16_testing.md#8-performance-and-size) |

Ported: `setting-marks`, `light-direction`, `light-orientation`, the globe parts of `camera-orbit`, the segment focus of `mapping-layers`, the column checks of `layout-monitor`; the unit tests for the log slider and the colormap preview.

**Done when** a gallery page bound to a real Helios instance shows every state entry that has a controller, and a generated test round-trips each: set, mark shown, reset, mark gone.

### Phase 3: panels, windows and overlays (L)

| Task | What | Spec |
| --- | --- | --- |
| P3.1 | `HeliosSurface`, `HeliosPanel`, the header, the tab bar with overflow, the scroll area with hints, columns | [05, sections 1 to 6](05_panels.md#1-heliossurface-abstract) |
| P3.2 | Sections that open as panels; the panel registry; what a panel saves | [05, sections 7 to 9](05_panels.md#7-sections-that-open-as-panels) |
| P3.3 | `HeliosWindow` and the window manager | [06, sections 1 and 2](06_windows_and_overlays.md#1-helioswindow) |
| P3.4 | The sheet for phones | [06, section 3](06_windows_and_overlays.md#3-heliossheet) |
| P3.5 | Dialog, drawer, popover, menu, tooltip, notice | [06, sections 4 to 9](06_windows_and_overlays.md#4-heliosdialog) |
| P3.6 | `createPanel` on the new panel, floating only | [14, section 7](14_compatibility.md#7-the-panel-object-and-the-helios-panel-element) |

Ported: `adaptive-tabs`, `scroll-hints`, `inner-scroll`, `float-fit`, `phone-sheet`, the panel parts of `studio-panel`.

**Done when** the template of `helios-web-builder-skill` runs on the new panel in a branch: the first proof of the small-host case.

### Phase 4: docks and arrangement (L)

| Task | What | Spec |
| --- | --- | --- |
| P4.1 | **C4** and **C6** | section 3 |
| P4.2 | `ArrangementModel` with its undo and its storage | [07, section 2](07_docks_and_arrangement.md#2-arrangementmodel) |
| P4.3 | Docks, rows, resizers, row ends | [07, sections 3 to 6](07_docks_and_arrangement.md#3-heliosdock) |
| P4.4 | Dragging, guides and the push rule | [07, section 7](07_docks_and_arrangement.md#7-dockdrag-and-heliosdockguide) |
| P4.5 | The arrange dialog; named arrangements | [07, sections 8 and 9](07_docks_and_arrangement.md#8-the-arrange-dialog-of-a-panel) |
| P4.6 | Insets told to the engine; narrow and phone layouts; panels a host places itself | [07, sections 10 to 12](07_docks_and_arrangement.md#10-what-the-engine-is-told) |

Ported: `dock-geometry`, `dock-push`, `dock-stability`, `row-ends`, `horizontal-panels`. `ui-docking.test.js` and `ui-resize.test.js` keep passing unchanged.

**Done when** an arrangement survives a reload through a session, and frame time with docks open is within 5% of docks closed on the million-node case.

### Phase 5: bars, tools and commands (M)

| Task | What | Spec |
| --- | --- | --- |
| P5.1 | `HeliosBar`, `HeliosToolbar`, the tool contract and registry, the built-in tools | [08, sections 1 to 4](08_bars_and_tools.md#1-heliosbar) |
| P5.2 | The canvas toolbar with the dimension control and the corner | [08, section 5](08_bars_and_tools.md#5-helioscanvastoolbar) |
| P5.3 | **C1** and **C13**: the `quickControls` option creates the toolbar; the old code leaves `Helios.js` | [08, section 9](08_bars_and_tools.md#9-compatibility) |
| P5.4 | Commands and shortcuts | [08, section 8](08_bars_and_tools.md#8-commands-and-shortcuts) |
| P5.5 | The navigation rail and the status bar (used from phase 6) | [08, sections 6 and 7](08_bars_and_tools.md#6-heliosnavigationrail) |

Ported: `dimension-tool`, the toolbar parts of `network-overview`; `tool-navigation.spec.js`, `move-nodes.spec.js` and `toolbarEditor.test.js` keep passing unchanged; `quick-controls.test.js` is replaced by the toolbar checks.

**Done when** the current app, still on the old panels, runs with the new toolbar and no test changes behaviour. This is the first piece users see, and it ships before the switch.

### Phase 6: shell and first views (L)

| Task | What | Spec |
| --- | --- | --- |
| P6.1 | **C2** (theme defaults, file name), **C5b**, **C7**, **C11** | section 3 |
| P6.2 | `HeliosUI`, `HeliosWorkspace`, presets, start-up, the empty workspace | [13, sections 1 to 4](13_shell_and_documents.md#1-heliosui) |
| P6.3 | `HeliosView` and the registration of built-in views | [11, section 1](11_views_project_and_data.md#1-heliosview) |
| P6.4 | The Scene & effects view | [12, section 4](12_views_appearance_and_output.md#4-scene--effects-view-scene) |
| P6.5 | The Layout view with its monitor | [12, section 3](12_views_appearance_and_output.md#3-layout-view-layout); [10, section 8](10_editors.md#8-helioslayoutmonitor) |
| P6.6 | The Labels and Legends tabs of the mapping view | [12, sections 2.4 and 2.6](12_views_appearance_and_output.md#2-mapping--style-view-mapping) |
| P6.7 | The app flag `?interface=studio`; `Helios({ ui: { preset: 'studio' } })` for embeds. A call without `preset` still creates the old interface until phase 11. | master plan, phase 6 |
| P6.8 | Parts in a host layout: `ui.mount`, `ui.mountTools`, `preset: 'none'` | [15, section 4](15_extending_and_reuse.md) |

Ported: `camera-orbit`, `layout-monitor`, `studio-extension-guide`, the registration parts of `studio-panel`.

**Review gate** (from the master plan): save, close and reopen, then compare the view and the selection; switch arrangements while a GPU layout runs and a node is selected; run on WebGPU and WebGL2; compare frame time and memory with the current app on the million-node case; mount one view in a page with no shell.

### Phase 7: data, inspection, selection, filters (L)

| Task | What | Spec |
| --- | --- | --- |
| P7.1 | **C5c** | section 3 |
| P7.2 | The data source, the windowed table, the attribute list and pickers | [09](09_data_and_charts.md) |
| P7.3 | The inspector grid with editing; the rule editor; the checklist of categories | [09](09_data_and_charts.md) |
| P7.4 | The Network data view | [11, section 3](11_views_project_and_data.md#3-network-data-view-data) |
| P7.5 | The Inspect & select view: Inspector, Selection, Filters, Interaction styles | [11, section 4](11_views_project_and_data.md#4-inspect--select-view-inspect) |

Ported: `data-table`, `selection-filters`, `attribute-types`; `controls-filter.spec.js`, `basic-selection-panel.spec.js` and `inspector.spec.js` after their locator port.

**Done when** a table of 1,000,000 rows scrolls with fewer than 30 rows in the DOM and bounded buffer reads, and every row of the two views passes the generated test.

### Phase 8: mapping (XL)

| Task | What | Spec |
| --- | --- | --- |
| P8.1 | **C3**, **C5d**, **C10** | section 3 |
| P8.2 | The channel model: one description of every channel, source and mapper type, tested against `MappersBehavior` before any editor is written | [10, section 3](10_editors.md#3-the-channel-model) |
| P8.3 | The mapping board with cords | [10, sections 4 and 5](10_editors.md#4-heliosmappingboard) |
| P8.4 | The channel editor and the assignment table | [10, sections 6 and 7](10_editors.md#6-helioschanneleditor) |
| P8.5 | The Nodes and Edges tabs: board, editor, node scale, edge geometry | [12, sections 2.1 to 2.3](12_views_appearance_and_output.md#2-mapping--style-view-mapping) |
| P8.6 | The Density tab | [12, section 2.5](12_views_appearance_and_output.md#2-mapping--style-view-mapping) |

`MappersPanel.js` of 0.12 is the reference for engine behaviour: each mapper type gets a test of the engine's result before its editor exists.

Ported: `mapping-cables`, `mapping-connectors`, `mapping-layers`; the mapper specs, `density-map.spec.js` and `legends-overlay.spec.js` after their locator port; `mappersPanel.test.js` unchanged.

**Done when** every mapping a 0.12 session can hold is shown and edited without loss: a fixture of saved mapper configurations is loaded, shown, written back and compared.

### Phase 9: analysis, export, import (L)

| Task | What | Spec |
| --- | --- | --- |
| P9.1 | **C2** (confirmations, file hooks), **C5e** | section 3 |
| P9.2 | The analysis registry with the seven built-in methods; result charts | [11, section 5](11_views_project_and_data.md#5-analyze-view-analyze); [09](09_data_and_charts.md) |
| P9.3 | The Export view: figure, network, workspace | [12, section 5](12_views_appearance_and_output.md#5-export-view-export) |
| P9.4 | The dialogs Generate network, Import tables and the file choosers; the `generators` collection | [13, section 8](13_shell_and_documents.md#8-dialogs-that-create-or-open) |

Ported: `analysis`, `network-overview`; `docs-basic-metrics-panel.spec.js`, `figure-export.spec.js`, `figure-export-availability.spec.js`, `network-io.spec.js` after their locator port.

**Done when** each of the seven methods gives the same result as the 0.12 Metrics panel on the fixture networks, and a figure exported with the new view is byte-identical to one exported with the same options through the exporter behavior.

### Phase 10: documents (L)

| Task | What | Spec |
| --- | --- | --- |
| P10.1 | **C12** | section 3 |
| P10.2 | `DocumentController`, `DocumentCatalog`, `MemoryCatalog`, `SessionCatalog` | [13, sections 5 and 6](13_shell_and_documents.md#5-the-document-model) |
| P10.3 | The workspace switch, the document list, the manage dialog, New workspace | [13, sections 7 and 8](13_shell_and_documents.md#7-the-workspace-switch-and-the-document-list) |
| P10.4 | The Workspace view: Overview, Import, History | [11, section 2](11_views_project_and_data.md#2-workspace-view-workspace) |
| P10.5 | The portable file, the reader for the mockup's files, the host's `files` hooks, storage off | [13, section 9](13_shell_and_documents.md#9-files-and-the-host) |
| P10.6 | The resume notice | [13, section 4](13_shell_and_documents.md#4-start-up-readiness-and-the-empty-workspace) |

Ported: `workspace-navigation`; `interface-persistence.spec.js` and `ui-responsiveness.spec.js` after their locator port.

**Review gate:** a write aborted halfway; a quota error; two documents with one name; edits in two tabs; an embed with storage off; a session written by 0.12.

### Phase 11: switch (M)

| Task | What | Spec |
| --- | --- | --- |
| P11.1 | The deprecated layer `src/ui/compat/` and its tests | [14](14_compatibility.md) |
| P11.2 | Parity test green; the generated view tests green; check coverage complete | [16, section 6](16_testing.md#6-generated-tests) |
| P11.3 | Accessibility pass: keyboard only, a screen reader on the main flows, forced colours, reduced motion | [16, section 7](16_testing.md#7-accessibility) |
| P11.4 | The full matrix: `npm test`, `npm run test:e2e`, headed, headed WebGPU | |
| P11.5 | The app defaults to the new shell; `ui: true` gives `studio`; the preset rule for direct construction | [14, section 2](14_compatibility.md#2-what-a-012-page-looks-like-after-the-switch) |
| P11.6 | Delete `src/ui/legacy/`. The files under the old paths become the re-exports of [14, section 9](14_compatibility.md#9-control-factories-and-source-paths). Apply **C8**. Mark the names of **C9** deprecated. | [14](14_compatibility.md) |
| P11.7 | Root exports, `publicApiSurface.test.js`, generated declarations for both entries, the documentation (`docs/ui/`, with the migration page), `CHANGES.md`. Release 0.13.0. | master plan, section 9 |

**Done when** the definition of "the switch" in [16, section 12](16_testing.md#12-definitions-of-done) holds.

### Phase 12: other projects (M)

The table of the master plan's section 11: the app, `heliosweb.io`, `heliosweb-dev`, `helios-cli`, `helios-desktop`, `helios-mac`, `helios-widget`, `helios-web-builder-skill`, the standalone visualizations, `helios-native`. Each is built against the release candidate during phase 11 and changed after 0.13 is published. The Studio page of `heliosweb-dev` becomes a redirect to the app, and its test list moves to `helios-web`, only then.

---

## 5. Which checks belong to which phase

Used by the coverage job: a phase is finished when every check with these prefixes has a test.

| Phase | Check prefixes |
| --- | --- |
| 1 | `core-*`, `rules`, `theme` |
| 2 | `controls-*`, `settings-*`, `edit-palette`, `edit-globe` |
| 3 | `panels-*`, `windows-*` |
| 4 | `docks-*` |
| 5 | `bars-*` |
| 6 | `shell-ui`, `shell-workspace`, `shell-preset`, `shell-start` (01 to 05), `views-view`, `views-scene`, `views-layout`, `edit-monitor`, `extend` |
| 7 | `data-*` except `data-chart`, `views-data`, `views-inspect` |
| 8 | `edit-model`, `edit-board`, `edit-cords`, `edit-channel`, `edit-assign`, `views-mapping` (04 to 06, the Labels and Legends tabs, belong to phase 6) |
| 9 | `data-chart`, `views-analyze`, `views-export`, `shell-create` |
| 10 | `shell-doc`, `shell-catalog`, `shell-list`, `shell-files`, `shell-start-06`, `views-workspace` |
| 11 | `compat-*` |

---

## 6. Decisions each phase waits for

The specifications hold 68 open questions, each with a recommendation the text already assumes. Most can wait for the phase that builds the part. These change what is built and should be answered before the phase named.

| Before | Question | Where | Recommendation |
| --- | --- | --- | --- |
| 0 | The decisions D1 to D9 of the master plan that are not yet confirmed (D3 and D4 are) | master plan, section 3 | as written |
| 0 | Do the specifications move into the repository as `docs/ui/spec/`? | [16, section 3](16_testing.md#3-from-a-check-to-a-test) | yes |
| 8 | Do mapping edits apply as they are made, or on "Apply"? | [10, open question 1](10_editors.md) | live, with a workspace option for manual |
| 2 | `axe-core` as a development dependency | [16, open question 1](16_testing.md#13-open-questions) | yes; needs approval because it is a new dependency |
| 6 | Direct `new HeliosUI({ helios })` without `preset`: the microtask rule, or `panels` as the constructor's default | [14, open question 1](14_compatibility.md#15-open-questions) | the microtask rule |
| 6 | Where the theme control lives | [12, open question 5](12_views_appearance_and_output.md) | as written there |
| 7 | Where Interaction styles lives; whether selector rules are a list | [11, open questions](11_views_project_and_data.md) | as written there |
| 8 | Should a host be able to add palettes (C10)? | [10, open question 8](10_editors.md) | yes |
| 9 | "Open a network" replaces the current document's network, while Generate and Import create a new document | [13, open question 2](13_shell_and_documents.md#11-open-questions) | make them the same: fill an empty workspace, else create a new document; keep "Replace network…" |
| 10 | One name or two for a workspace and its network, and one Save | [13, open question 1](13_shell_and_documents.md#11-open-questions) | keep both in the model; show one field while they are equal. Prototype before deciding. |
| 10 | The engine keeps an explicit save apart from the draft (C12) | [13, open question 3](13_shell_and_documents.md#11-open-questions) | yes, in this phase |
| 10 | Is the recovery draft on by default? | [11, open question 1](11_views_project_and_data.md) | the engine's default in the library; the app turns it on |
| 11 | The Data panel of 0.12 becomes three panels | [14, open question 3](14_compatibility.md#15-open-questions) | three panels |
| 11 | Which 0.12 class names stay | [14, open question 4](14_compatibility.md#15-open-questions) | the list of section 10 there, extended by a search of the other projects |

Three offers made while the mockup was built are still open and are not part of this plan until asked for: a prototype of the single name and single Save; arrows for dialogs; marks for two-ended ranges, mapper connections and whole sections or panels.

---

## 7. After 0.13

| When | What |
| --- | --- |
| 0.13.x | Fixes. Notices may be added to deprecated names. Nothing deprecated is removed. |
| 0.14 and later minors | New components and views through the public extension points of [15](15_extending_and_reuse.md). The `.helios-quick-controls` aliases leave (kept "for one release"). C12's previous save, if it was deferred. |
| 1.0 | Remove `src/ui/compat/`, the deprecated exports of the root entry, the kept class names of [14, section 10](14_compatibility.md#10-class-names-attributes-and-tokens), the old source paths, and apply C9. The removal list is file 14. |

---

## 8. Before the first task

1. The plan is approved, with answers to the "before phase 0" rows of section 6.
2. The working checkout is brought to `origin/dev` (the specifications were written against commit `489f14a`; if `dev` has moved, the line ranges cited as **Current** are checked again against the new commit and the tables of file 14 are compared with the new exports).
3. The mockup stops receiving features (master plan D5). A design change after this point is made in the specification first.
4. Nothing is committed or pushed for this plan until asked.
