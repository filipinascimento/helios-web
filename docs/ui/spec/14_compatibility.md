# Compatibility with 0.12

Version 0.13.0 makes the new interface the default and deletes the old implementation. Everything a host could call in 0.12 keeps working until 1.0 through a deprecated layer: thin adapters in `src/ui/compat/` that translate each old call into the new components. This file is the complete list of what 0.12 exposes and what happens to each part.

It follows two confirmed decisions of the [master plan](plan.md): D3 (the whole 0.12 `HeliosUI` API keeps working as a deprecated layer; the old implementation is deleted; each deprecated call logs one notice that names its replacement; the adapters are removed in 1.0) and D4 (one switch release).

- **Current**, the baseline for every row below: `helios-web` 0.12.1 at commit `489f14a`. The class, [`src/ui/HeliosUI.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/HeliosUI.js) (9,636 lines); the exports, [`src/index.js` 161 to 188](https://github.com/filipinascimento/helios-web/blob/489f14a/src/index.js#L161-L188); the guide, [`docs/UI.md`](https://github.com/filipinascimento/helios-web/blob/489f14a/docs/UI.md); how the engine creates the interface, [`src/Helios.js` 16125 to 16184](https://github.com/filipinascimento/helios-web/blob/489f14a/src/Helios.js#L16125-L16184).
- Parts of this subject are specified where they belong and only summarized here: saved state and `PanelManager` in [07, section 13](07_docks_and_arrangement.md#13-compatibility); the quick controls in [08, section 9](08_bars_and_tools.md#9-compatibility); old token names in [02, section 11](02_themes_and_tokens.md#11-old-names); schemas in [04, section 8](04_settings.md#8-heliossettingsview-and-the-schema).

## Contents

| # | Part |
| --- | --- |
| 1 | [Rules of the deprecated layer](#1-rules-of-the-deprecated-layer) |
| 2 | [What a 0.12 page looks like after the switch](#2-what-a-012-page-looks-like-after-the-switch) |
| 3 | [Exports](#3-exports) |
| 4 | [Constructor options](#4-constructor-options) |
| 5 | [Members of `HeliosUI`](#5-members-of-heliosui) |
| 6 | [Panel factories and panel names](#6-panel-factories-and-panel-names) |
| 7 | [The panel object and the `helios-panel` element](#7-the-panel-object-and-the-helios-panel-element) |
| 8 | [State helpers and binding events](#8-state-helpers-and-binding-events) |
| 9 | [Control factories and source paths](#9-control-factories-and-source-paths) |
| 10 | [Class names, attributes and tokens](#10-class-names-attributes-and-tokens) |
| 11 | [Saved state, sessions and responsive modes](#11-saved-state-sessions-and-responsive-modes) |
| 12 | [What changes on purpose](#12-what-changes-on-purpose) |
| 13 | [The library's own tests](#13-the-librarys-own-tests) |
| 14 | [Checks](#14-checks) |
| 15 | [Open questions](#15-open-questions) |

---

## 1. Rules of the deprecated layer

1. **Where it lives.** `src/ui/compat/`, one module per 0.12 part (`factories.js`, `PanelFacade.js`, `PanelManagerFacade.js`, `UIAttribute.js`, `controls.js`, `schema.js`, `names.js`, `deprecate.js`). Nothing outside this folder imports from it, apart from `HeliosUI.js`, which installs the deprecated methods from it, and the two entry files. Removing the folder in 1.0 is then one deletion and one edit.
2. **Adapters, not copies.** An adapter calls the public API of the new library and holds no panel code of its own. It may not read private members of a component. If an old call cannot be expressed with the public API, the public API is missing something: fix that first.
3. **What is kept is the JavaScript contract**: names, arguments, return values, the ids of panels, the events, and the saved state. **What is not kept is the DOM inside a panel.** A host that reaches into `.helios-ui-subpanel__header` finds new markup. The few class names that are kept are listed in section 10.
4. **Notices.** The first use of each deprecated name logs one `console.warn` per page: `[helios-web] ui.createLayoutPanel() is deprecated and will be removed in 1.0. Use ui.open('layout'). See https://heliosweb.io/docs/ui/migrating`. The same name does not warn twice. `HeliosUI.deprecations = 'warn'` (default), `'silent'` or `'throw'` sets the behaviour; the library's own tests run with `'throw'`, apart from the tests of this layer.
5. **No behaviour hides behind a notice.** A deprecated call does what it did, or the nearest thing the new library has, as the tables say. A row marked **ignored** does nothing and says so in its notice.
6. **The layer is loaded only when used.** The deprecated methods are small stubs on the class that import `compat/` on first call (the import is synchronous inside the `helios-web/ui` bundle; the stubs exist so that tree shaking can drop the adapters from a host bundle that never calls them).
7. **Timeline.** 0.13.0: the switch; every row below holds. 0.13.x and later minors: rows may gain notices but lose nothing. 1.0: `src/ui/compat/` and the deprecated exports of the root entry are removed. The removal list is this file.

---

## 2. What a 0.12 page looks like after the switch

Three kinds of page exist today. Each row says what the same code shows with 0.13.

| 0.12 code | 0.12 shows | 0.13 shows |
| --- | --- | --- |
| `new Helios(network, { ui: true })` | eight panels: Scene with Data, Metrics, Mappers, Layout, Legends, Filter, Camera, Selection ([`Helios.js` 16155](https://github.com/filipinascimento/helios-web/blob/489f14a/src/Helios.js#L16153-L16184)) | the `studio` preset: the rail with every panel, the default arrangement `explore` ([13, section 3](13_shell_and_documents.md#3-presets)) |
| `new Helios(network, { ui: { theme, panels: ['camera', 'layout'] } })` | the listed panels | the `studio` preset with only the listed panels in the rail (names mapped by section 6.2). The default arrangement is used for the panels it shares with the list; if it shares none, the first listed panel opens in the right dock. |
| `const ui = new HeliosUI({ helios }); ui.createCameraPanel(); ui.createPanel({ ... });` | exactly the panels the code creates | the `panels` preset: exactly the panels the code creates, in the docks 0.12 used, with no rail |
| `new HeliosUI({ container })` without `helios` | panels in the host element | the same, with the `panels` preset in that element |

### How the preset is chosen when the host names none

1. `Helios({ ui })` passes `preset: 'studio'` unless the `ui` object has a `preset`.
2. For a direct `new HeliosUI(options)` without `preset`: the workspace element exists when the constructor returns, and its parts (rail, docks, toolbar) are created at the end of the current microtask queue. If a 0.12 factory (`createPanel`, `createTabbedPanel` or any `create<Name>Panel`) was called before then, the preset is `panels`. Otherwise it is `studio`.
3. A factory called later, on a `studio` workspace, opens its panel in that workspace in the dock 0.12 used. Its notice names `preset: 'panels'` as the way to get the old layout.
4. `preset: 'panels'` written by the host is always respected, and is the one line a 0.12 embed adds to keep its look for good.

The rule is deterministic for the pattern every 0.12 example uses (construct, then create panels in the same task, [`UI.md` 22 to 36](https://github.com/filipinascimento/helios-web/blob/489f14a/docs/UI.md#L22-L36)). See open question 1.

### The `classic` arrangement

A registered arrangement named `classic` reproduces the 0.12 standard set: left dock `scene`, `data`, `analyze`, `mapping`, `filters`; right dock `layout`, `legends`, `camera`, `inspect`. It is what `Helios({ ui: { preset: 'panels' } })` shows, and `ui.arrange('classic')` applies it in any preset. The 0.12 corner docks become side docks: `top-left` and `bottom-left` are `left`, `top-right` and `bottom-right` are `right` ([07, section 13](07_docks_and_arrangement.md#13-compatibility)).

---

## 3. Exports

Every name the root entry `helios-web` exports for the interface today, and its state after the switch. "Kept" means exported from `helios-web/ui` as a supported name; "deprecated" means exported from both entries until 1.0, with a notice on first use.

| 0.12 export | State | In the new library |
| --- | --- | --- |
| `HeliosUI` | kept | [13, section 1](13_shell_and_documents.md#1-heliosui). Importing it from `helios-web` is deprecated; from `helios-web/ui` it is the supported import. |
| `UIAttribute` | deprecated | section 8 |
| `TabbedPanel` | deprecated | a thin class over `HeliosTabBar` ([05](05_panels.md#compatibility-with-tabbedpanel)) |
| `PanelStack` | deprecated | a thin class over `HeliosDisclosure` elements ([04, section 6](04_settings.md#6-heliosdisclosure)): `add({ id, title, content, collapsed })`, `element`, `destroy()` |
| `LogSliderControls` | deprecated | builds a `HeliosValueControl` with `scale="log"`; exponents are converted ([03](03_controls.md#10-heliosvaluecontrol)) |
| `TwoHandleRange` | deprecated | builds a `HeliosInterval` ([03](03_controls.md#11-heliosinterval)) |
| `createTooltipManager` | deprecated | an object with the same `attachTooltip` and `destroy`, backed by the tooltip service ([06](06_windows_and_overlays.md#8-heliostooltip)) |
| `createFpsThrottle` | kept | moved to `src/ui/core/timing.js`, same signature. It is not an interface part and has no replacement. |
| `defineHeliosWebComponents(document)` | deprecated | calls `defineHeliosUI()` of [01, section 4](01_architecture.md#4-defining-elements): defines every element, not only `helios-panel` |
| `ensureDefaultStyles(document)` | deprecated | calls `adoptStyles(document)` ([01, section 5](01_architecture.md#5-styles)) |
| `FILTERS_PANEL_SCHEMA`, `LABELS_PANEL_SCHEMA`, `LAYOUT_PANEL_SCHEMA`, `LEGENDS_PANEL_SCHEMA`, `MAPPERS_PANEL_SCHEMA`, `SCENE_PANEL_SCHEMA`, `SELECTION_PANEL_SCHEMA` | kept as data | unchanged; the parity test asserts every key they name is shown by some built-in view ([04, section 8](04_settings.md#8-heliossettingsview-and-the-schema)) |
| `normalizePanelSchema`, `panelSchemaKeys`, `panelSchemaSectionKeys`, `panelSchemaStatus`, `panelSchemaSectionStatus`, `resolvePanelItemLabel`, `humanizeControlLabel` | kept | unchanged ([04](04_settings.md#8-heliossettingsview-and-the-schema)) |
| `createPanelSchemaIndicator` | deprecated | returns a `HeliosSettingMark` with a `prefix` covering the schema's keys |
| `HeliosUIPanelName` ([`apiValues.js` 865 to 878](https://github.com/filipinascimento/helios-web/blob/489f14a/src/apiValues.js#L865-L878)) | deprecated | the thirteen old names keep their values and map by section 6.2. The new ids are plain strings; a constant `PanelId` is added for them. |
| `InterfaceMode` (`desktop`, `compact`, `fullscreen`), `DockSide` (`left`, `right`), `Theme` (`dark`, `light`), `PanelGroup` (`default`, `all`) | kept | owned by the engine, not by the interface; section 11 says how the three modes map |
| `createDefaultUIState` | kept | returns the new shape; reads the old one (core change C6) |

The root entry keeps these exports as static re-exports of the interface chunk. A page that imports only `{ Helios }` and is built with a bundler does not include the chunk; a page that loads `dist/helios-web.es.js` directly fetches it only when the engine creates the interface (`ui` not `false`) or the page imports one of these names. The UMD build contains everything, as it does today. See open question 2.

---

## 4. Constructor options

**Current:** the constructor, [`HeliosUI.js` 338 to 400](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/HeliosUI.js#L338-L400).

| 0.12 option | Default | State | In the new library |
| --- | --- | --- | --- |
| `helios` | `null` | kept | |
| `container` | the engine's overlay layer | kept | |
| `theme` | the engine's automatic theme, else `'dark'` | kept | the default becomes `'auto'`, which gives the same result ([02](02_themes_and_tokens.md)) |
| `styles` | `'default'`; `false` turns the built-in style sheet off | kept | `false`: the library adopts no style sheet and the host supplies all CSS. `'default'` is read as `true`. `null` is treated as `false`, which is what the guide always said ([master plan, appendix D](plan.md)). |
| `layerName` | `'ui'` | kept | the name of the engine layer the workspace is mounted in |
| `document` | `document` | kept | the document elements are created in |
| `allowDrag` | `true` | deprecated | `false` is the workspace option `arrangeable: false` ([13, section 1](13_shell_and_documents.md#1-heliosui)) |
| `labelColumn` | none | deprecated | sets `--helios-ui-label-col` on the workspace ([04, section 7](04_settings.md#7-the-label-column)) |
| `persistenceIndicators` | `true` when storage supports them | deprecated | `false` is the workspace option `marks: false`: no setting marks are drawn |
| `interface`, `behaviors.options.interface` | none | kept | options handed to `InterfaceBehavior` |

Options of `Helios` that concern the interface ([`Helios.js` 16125 to 16141](https://github.com/filipinascimento/helios-web/blob/489f14a/src/Helios.js#L16125-L16141)):

| 0.12 | State | In the new library |
| --- | --- | --- |
| `ui: true` | kept | section 2 |
| `ui: false`, or no `ui` | kept | no interface; the canvas toolbar still follows `quickControls` ([08, section 9](08_bars_and_tools.md#9-compatibility)) |
| `ui: { ...options }` | kept | the options of [13, section 1](13_shell_and_documents.md#1-heliosui) and of the table above |
| `ui.panels`: `true`, `'default'`, `'all'`, a name or a list of names | kept | section 6.2 |
| `ui.panelOptions`, `ui.panelsOptions`: options per panel name | deprecated | handed to the factory of that name (section 6.1); the new form is `ui.panels.configure(id, options)` |
| the engine option `debug` adding the Debug panel | kept | adds the capability `debug`, which shows the Diagnostics fold ([11, section 2](11_views_project_and_data.md#2-workspace-view-workspace)) |
| `helios.ui` | kept | the instance |

---

## 5. Members of `HeliosUI`

**Current:** line numbers are those of `HeliosUI.js` at `489f14a`.

| 0.12 member | Line | State | In the new library |
| --- | --- | --- | --- |
| `helios`, `container`, `theme`, `layerName` | 339 to 365 | kept | `container` is the element the workspace is mounted in; `theme` stays the current theme name, a string, which the engine reads ([`Helios.js` 16135](https://github.com/filipinascimento/helios-web/blob/489f14a/src/Helios.js#L16135)). The new library therefore has no `ui.theme` object: a theme is chosen with `setTheme` or the settings key `ui.theme`. |
| `styles`, `persistenceIndicators` | 355, 356 | deprecated | read-only reflections of the options `styles` and `marks` |
| `panelManager` | 385 | deprecated | a facade ([07, section 13](07_docks_and_arrangement.md#13-compatibility)) |
| `interfaceBehavior` | 391 | kept | |
| `setTheme(theme, options)` | 684 | kept | engine contract |
| `toggleTheme(options)` | 698 | kept | switches between the light and the dark theme of the current family ([02](02_themes_and_tokens.md)) |
| `serializeState()`, `restoreState(state)` | 713, 732 | kept | engine contract; both shapes ([07, section 13](07_docks_and_arrangement.md#13-compatibility)) |
| `getViewportWidth()`, `applyInterfaceBehaviorState(state)` | 750, 774 | kept | engine contract |
| `registerStateControl(path, options)` | 545 | deprecated | `helios.states.register(path, options)`, which is what it calls today |
| `writeStateControl(path, value, options)` | 588 | deprecated | `ui.settings.set(path, value, options)` ([04](04_settings.md)) |
| `createStateIndicator(path, scope, options)` | 626 | deprecated | returns a `HeliosSettingMark` for the key, or for the prefix when `options.mode` is `'scope'` |
| `bindHeliosAccessor(name, options)`, `bindBehaviorAccessor(behavior, name, options)` | 1460, 1529 | deprecated | section 8 |
| `createPanel(options)` | 1652 | kept | section 7. It stays a supported method: the shortest way to show host content in a panel. |
| `createTabbedPanel(options)` | 1689 | deprecated | a panel whose content is a `TabbedPanel`; the new form is a view with `tabs` ([15, section 6](15_extending_and_reuse.md)) |
| `createDemoPanel`, `createMappersPanel`, `createLayoutPanel`, `createLegendsPanel`, `createCameraPanel`, `createSelectionPanel`, `createInspectorPanel`, `createFilterPanel`, `createMetricsPanel`, `createDebugPanel` | 1717 to 9633 | deprecated | section 6.1 |
| `destroy()` | 7541 | kept | |

The members whose names start with an underscore were never public and are not kept. The engine reads about a dozen of them today; core change C2 of the master plan replaces those reads with a host interface before the switch.

---

## 6. Panel factories and panel names

### 6.1 Factories

Each factory keeps its name, accepts the options it accepted and returns a panel object (section 7) whose `id` is the 0.12 id. Called twice, a factory returns the same object, as it does today.

| Factory | 0.12 id, title and dock | Opens | Options |
| --- | --- | --- | --- |
| `createDemoPanel(options)` | `helios-ui-demo`, "Scene", `top-left`; and, unless `includeDataPanel` is `false`, `helios-ui-data`, "Data", `top-left` ([4598 to 4630](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/HeliosUI.js#L4598-L4630)) | the `scene` view; and for the Data panel the views `data`, `export` and `workspace`, the last two collapsed. Returns the Scene panel. | `id`, `title`, `position`, `dock`; `includeDataPanel`, `dataPanelId`, `dataPanelTitle`, `dataPanelPosition`, `dataPanelDock`; `showNetworkFileActions: false` removes the capability `files`; `showPersistenceSync: false` removes `sync`; `showSessionTab: false` removes `sessions` for this workspace ([1922 to 1924](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/HeliosUI.js#L1922-L1924)) |
| `createMappersPanel(options)` | `helios-ui-mappers`, "Mappers", `top-left` | the `mapping` view | `showDistributions: false` hides the histograms of the range editors ([`MappersPanel.js` 385](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/MappersPanel.js#L385)); `defaultNodeChannel` and `defaultEdgeChannel` select the channel shown first in each scope (line 1310) |
| `createLayoutPanel(options)` | `helios-ui-layout`, "Layout", `top-right` | the `layout` view | |
| `createLegendsPanel(options)` | `helios-ui-legends`, "Legends", `top-right` | the section `legends` of the mapping view, as a panel of its own ([05, section 7](05_panels.md)) | |
| `createCameraPanel(options)` | `helios-ui-camera`, "Camera", `top-right` | the section `camera` of the scene view, as a panel of its own | |
| `createSelectionPanel(options)` | `helios-ui-selection`, "Selection", `top-right` | the `inspect` view at the tab `selection` | |
| `createInspectorPanel(options)` | `helios-ui-inspector`, "Inspector", `right` ([`InspectorPanel.js` 320](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/InspectorPanel.js#L320-L321)) | the `inspect` view at the tab `inspector` | `editable` sets whether values can be edited in the grid |
| `createFilterPanel(options)` | `helios-ui-filter`, "Filter", `top-left` | the section `filters` of the inspect view, as a panel of its own | |
| `createMetricsPanel(options)` | `helios-ui-metrics`, "Metrics", `top-left` | the `analyze` view | |
| `createDebugPanel(options)` | `helios-ui-debug`, "Debug", `right` | the `workspace` view at the tab `history` with the Diagnostics fold open | |

Rules:

1. **Common options** `id`, `title`, `position`, `dock`, `width`, `minWidth`, `collapsed` are applied to the panel that opens. A `title` replaces the panel's heading. An `id` other than the default becomes an alias of the panel's id.
2. **Two factories, one view.** `createSelectionPanel` and `createInspectorPanel` both open `inspect`. The second call returns an object over the same panel and selects its own tab. Each object answers to its own 0.12 id.
3. **Ids.** A panel has two id attributes in 0.12: `panel-id`, and `data-panel-id`, which the tests and other projects select by ([`Panel.js` 35](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/Panel.js#L35)). In the new library `panel-id` always holds the new id (`inspect`). `data-panel-id` holds the 0.12 id (`helios-ui-selection`) when a factory made the panel, so `[data-panel-id="helios-ui-selection"]` still matches, and the new id otherwise. `panelManager.getPanel('helios-ui-selection')` and `ui.panel('helios-ui-selection')` both find it. The saved state is written under the new id and read under either.
4. **Where the old tabs went.** A host that documented its interface for its users needs this table.

| 0.12 panel and tab | Now |
| --- | --- |
| Scene: Appearance | Scene & effects: Canvas and Advanced; node and edge scale in Mapping & style: Nodes and Edges |
| Scene: Labels | Mapping & style: Labels |
| Scene: Advanced | Scene & effects: Advanced |
| Data: Network (open, save, sync) | Workspace: Import; Export: Network; the save state in the rail |
| Data: Figure | Export: Figure |
| Data: Attributes | Network data: Attributes |
| Data: Session | Workspace: History; the workspace switch |
| Mappers: Nodes, Edges, Density | Mapping & style, the same tabs |
| Legends | Mapping & style: Legends |
| Layout | Layout |
| Camera | Scene & effects: Camera |
| Selection | Inspect & select: Selection and Interaction styles |
| Inspector | Inspect & select: Inspector |
| Filter | Inspect & select: Filters |
| Metrics | Analyze |
| Debug | Workspace: History, Diagnostics |

### 6.2 Panel names

For `Helios({ ui: { panels } })`, the workspace option `panels`, `ui.open(name)` and the deprecated constants. The names of the design mockup are accepted too, because documents written by it exist.

| Name | Kind | Resolves to |
| --- | --- | --- |
| `demo`, `scene` | 0.12 | `scene` |
| `data` | 0.12 | `data`, and makes `export` and `workspace` available |
| `mappers` | 0.12 | `mapping` |
| `legends` | 0.12 | the section `legends` as a panel |
| `layout` | 0.12 | `layout` |
| `camera` | 0.12 | the section `camera` as a panel |
| `filter`, `filters` | 0.12 | the section `filters` as a panel |
| `selection`, `inspector` | 0.12 | `inspect`, at the tab `selection` or `inspector` |
| `metrics` | 0.12 | `analyze` |
| `debug` | 0.12 | `workspace`, tab `history`, Diagnostics open |
| `explore` | mockup | `inspect` |
| `style` | mockup | `mapping` |
| `motion` | mockup | `layout` |
| `output` | mockup | `export` |
| `home`, `documents` | mockup | `workspace` |
| `true`, `'default'`, `'all'` | 0.12 | every registered panel |

A 0.12 name logs the deprecation notice once; a mockup name is translated silently when read from a saved arrangement and with a notice when passed by code.

---

## 7. The panel object and the `helios-panel` element

### The object returned by a factory

**Current:** `Panel`, [`src/ui/panels/Panel.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/Panel.js). In the new library the factories return a `PanelFacade` over a `HeliosPanel` element ([05, section 2](05_panels.md#2-heliospanel)).

| 0.12 member | State | In the new library |
| --- | --- | --- |
| `id`, `title` | kept | the 0.12 id; the heading |
| `element` | kept | the `helios-panel` element |
| `body` | kept | the element host content is appended to: the panel's content slot |
| `header`, `titleEl`, `actionsEl` | kept | the documented parts `__header`, `__title` and `__actions` of the panel. Appending a button to `actionsEl` still places it in the header. |
| `collapseButton` | deprecated | the collapse action of the header, or `null` when the panel has none |
| `resizeHandle` | deprecated, `null` | panels have no width handle; the dock has one resizer ([07, section 6](07_docks_and_arrangement.md)) |
| `position`, `lastFreePosition`, `dock`, `width`, `minWidth`, `draggable` | deprecated | getters over the panel's place in the arrangement: `dock` gives `'free'` for a window and `left`, `right`, `top`, `bottom` for a dock |
| `setPosition(x, y)` | deprecated | moves the window, or floats a docked panel at that point |
| `setDock(mode)` | deprecated | `ui.arrangement.move(id, place)`; corner modes become sides |
| `collapsed()`, `setCollapsed(value)`, `toggleCollapsed()` | deprecated | the panel's `collapsed` property |
| `setZIndex(n)` | deprecated, ignored | the window manager owns stacking ([06, section 2](06_windows_and_overlays.md#2-windowmanager)) |
| `setDockEdgeOverride(side)`, `setResponsiveMode(mode)`, `syncDockStyles()` | deprecated, ignored | the layout mode is the workspace's |
| `beginDragFromHeaderPointer`, `handlePointerMove`, `handlePointerUp`, `handleResizeMove`, `handleResizeUp` | removed | event handlers that were public only by accident; nothing outside the library calls them (searched in the projects of [master plan, section 11](plan.md)) |
| `serializeState()`, `restoreState(state)` | deprecated | the 0.12 shape of one panel ([07, section 13](07_docks_and_arrangement.md#13-compatibility)) |
| `destroy()` | kept | closes the panel and, for a panel made by `createPanel`, unregisters it |
| options `onDestroy`, `onDockChange` | kept | called on close and on a change of place |
| option `onHeaderPointerDown`, `dockThreshold`, `getContainerRect` | deprecated, ignored | |

`createPanel(options)` accepts `{ id, title, content, position, dock, width, minWidth, collapsed, icon, draggable, persistencePath, panelSchema, onDestroy }`. `persistencePath` and `panelSchema` decide the scope of the mark in the panel's header, as today ([1657 to 1676](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/HeliosUI.js#L1652-L1679)): `persistencePath: false` gives no mark.

### The element

**Current:** [`HeliosPanelElement.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/web-components/HeliosPanelElement.js): attributes and properties `heading`, `dock`, `panel-id` (`panelId`), `panel-icon` (`panelIcon`), `collapsed`, and the property `bodyEl`.

All of them stay on the new `helios-panel` with the same names and meaning ([05, section 2](05_panels.md#2-heliospanel)). `bodyEl` is deprecated in favour of `setContent(element)` and the default slot. The standalone example of the guide ([`UI.md` 243 to 261](https://github.com/filipinascimento/helios-web/blob/489f14a/docs/UI.md#L243-L261)) keeps working: a `div.helios-ui` with `data-theme`, a `helios-panel` inside it, content appended to `bodyEl`.

---

## 8. State helpers and binding events

**Current:** [`UIAttribute.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/state/UIAttribute.js): `value()`, `write(value, context)`, `notify()`, `subscribe(listener, options)`, the statics `number`, `string`, `boolean`, and the fields `id`, `label`, `domain`, `recommendedRange`, `step`, `readOnly`. `bindHeliosAccessor` wraps an engine accessor as one and keeps it current from the engine event `ui:binding-change` ([`Helios.js` 2440 and 2864](https://github.com/filipinascimento/helios-web/blob/489f14a/src/Helios.js#L2440)).

| 0.12 | State | In the new library |
| --- | --- | --- |
| `UIAttribute` and its statics | deprecated | the same class, 60 lines, with no dependency on the rest. The deprecated control factories of section 9 take one, as today, and read `domain` as `min` and `max`, `recommendedRange` as the slider's soft range and `step` as `step`. The new components do not know the class: their form is a settings key, or `value` with the `helios-change` event ([03, section 1](03_controls.md#1-helioscontrol)). |
| `ui.bindHeliosAccessor(name, options)` | deprecated | returns a `UIAttribute` whose `value()` and `write()` go through the settings key registered for that accessor, so the mark, reset and saving behave as for a bound control. An accessor with no key yet is bound directly, as today. |
| `ui.bindBehaviorAccessor(behavior, name, options)` | deprecated | the same, for `behaviors.<id>.<name>` |
| `Store` (`src/ui/state/Store.js`) | deprecated | kept as a file; the library does not use it |
| the engine event `ui:binding-change` and `Helios.UI_BINDINGS` | deprecated | still emitted until 1.0. `helios-mac` listens to it and `AppearanceBehavior` subscribes to it. The new interface does not: it follows `helios.states`. |

**Change to the master plan.** Core change C9 ("retire `ui:binding-change`, `UI_BINDINGS` and `bindHeliosAccessor` at the switch") contradicts D3. It moves to 1.0; at the switch the three are only marked deprecated. Recorded in [17](17_phases_and_tasks.md).

---

## 9. Control factories and source paths

The package's export map has one entry, `.` ([`package.json` 49 to 56](https://github.com/filipinascimento/helios-web/blob/489f14a/package.json#L49-L56)), so a published version cannot be imported by source path. Source paths matter for the projects that alias `helios-web` to the monorepo source and for the library's own tests. Each 0.12 file keeps its path until 1.0 as a module that re-exports from the place the code now lives.

| 0.12 file under `src/ui/` | Exports kept | Backed by |
| --- | --- | --- |
| `controls/createToggleControl.js` | `createToggleControl` | `HeliosSwitch` with `on-label` and `off-label`, so the On and Off text stays |
| `controls/createSegmentedToggleControl.js` | `createSegmentedToggleControl` | `HeliosModeSwitch` |
| `controls/createSelectControl.js` | `createSelectControl`, with `setOptions(options, value)` | `HeliosSelect` |
| `controls/createSliderRow.js`, `SuggestedSliderControls.js`, `LogSliderControls.js` | the factories and classes | `HeliosValueControl` in a `HeliosSettingRow` |
| `controls/TwoHandleRange.js` | `TwoHandleRange` | `HeliosInterval` |
| `controls/createAlignedRowEl.js` | `createAlignedRowEl({ title, hint, controls, dirtyIndicator, attachTooltip, rowClass })` | `HeliosSettingRow` |
| `controls/createDirtyIndicator.js` | `createDirtyIndicator({ helios, path, scope, mode })` | `HeliosSettingMark` |
| `controls/createTooltipManager.js` | `createTooltipManager` | the tooltip service |
| `controls/ColormapPickerControl.js` | `ColormapPickerControl` | `HeliosPalettePicker` |
| `controls/LightDirectionControl.js` | `createLightDirectionControl(attribute, { mode })` | `HeliosDirectionGlobe` |
| `controls/DiscreteAssignmentTable.js` | `createCategoryAssignments`, `createRangeAssignments` | the assignment editors of [10](10_editors.md) |
| `controls/createFpsThrottle.js`, `controls/figurePreviewSchedule.js` | unchanged | moved to `core/`; logic only |
| `panels/TabbedPanel.js`, `panels/PanelStack.js`, `panels/Panel.js`, `panels/PanelManager.js` | the classes | sections 3 and 7; [07, section 13](07_docks_and_arrangement.md#13-compatibility) |
| `panels/docking.js`, `panels/resize.js` | `DOCK_MODES`, `resolveDockTarget`, `isSideDockMode`, `computeDockMode`, `computeResizedWidth` | unchanged pure functions; the library no longer calls them |
| `panels/panelSchema.js` | section 3 | [04, section 8](04_settings.md#8-heliossettingsview-and-the-schema) |
| `panels/CameraPanel.js`, `LayoutPanel.js`, `MappersPanel.js` | the pure helpers the tests import: `createTrailingThrottle`, `buildSparklinePath`, and the palette helpers `resolveCategoricalPaletteCatalogGroup`, `shouldShowCategoricalPaletteEntry`, `resolveCategoricalDefaultPalette`, `isSpecialNoneCategoryLabel`, `orderCategoricalEntries` | the helpers move to the view's module and the old path re-exports them |
| the classes `CameraPanel`, `LayoutPanel`, `LegendsPanel`, `MappersPanel`, `SelectionPanel` and the function `createInspectorPanel(ui, options)` in those files | removed | They were never exported by the package and are constructed only by the factories of section 6. See open question 4. |
| `panels/AttributeRuleEditor.js` | `createAttributeRuleEditor(options)` | the rule editor of [09](09_data_and_charts.md) |
| `state/UIAttribute.js`, `state/Store.js` | section 8 | |
| `style/defaultStyles.js` | `ensureDefaultStyles` | section 3 |
| `utils/attributes.js`, `utils/colors.js`, `utils/numbers.js`, `utils/colormapPreview.js` | unchanged | moved to `core/`; logic only |
| `utils/channelConfig.js` | `shallowCloneChannelConfig` | moved to `src/behaviors` (core change C3); the old path re-exports it |
| `web-components/defineHeliosWebComponents.js`, `HeliosPanelElement.js` | section 3; the element class | `HeliosPanel` |
| `panelIcons.js` | `resolvePanelIconKind`, `createPanelIcon` | the icon registry ([01, section 14](01_architecture.md#14-icons)); the function keeps mapping old ids and titles to icon names |

A factory returns what it returned: an object with `element` and `destroy`, plus the members that file documents (`setOptions`, `setValue`, and so on). The element inside is a new component, so its markup differs.

---

## 10. Class names, attributes and tokens

The DOM inside panels is new. A small set of 0.12 names is kept on the new elements, as extra classes, because other software reads them or because hosts style them. They are removed in 1.0 with the layer.

| 0.12 name | Kept on | Who relies on it |
| --- | --- | --- |
| `.helios-ui`, with `data-theme="dark"` or `"light"` | the workspace element and every `helios-scope` | `helios-desktop` reads both for its native dialogs; every host style sheet starts there |
| `.helios-ui-panel` with `data-panel-id` | every `helios-panel`. The attribute holds the 0.12 id when a factory made the panel, else the new id (section 6.1, rule 3). | the validator of `heliosweb.io`; the smoke test of `heliosweb-dev`; the library's tests |
| `.helios-ui-panel__header`, `__title`, `__actions`, `__body` | the panel's parts | host style sheets; the guide's own example |
| `.helios-ui-row`, `.helios-ui-label`, `.helios-ui-label__title` | `helios-setting-row`, its label cell and its label text | the guide's "create a new controller" example ([`UI.md` 293 to 303](https://github.com/filipinascimento/helios-web/blob/489f14a/docs/UI.md#L293-L303)); the most used selectors in host code |
| `.helios-ui-button`, `.helios-ui-select`, `.helios-ui-number`, `.helios-ui-text` | the button, select, number field and text field | host style sheets |
| `.helios-ui-dialog`, `__title`, `__body`, `__meta`, `__actions` | the dialog's parts ([06](06_windows_and_overlays.md#4-heliosdialog)) | `helios-desktop` |
| `.helios-quick-controls`, with `data-theme`, and `data-helios-quick-control="{name}"` on each tool | the canvas toolbar and its tools, for one release ([08, section 9](08_bars_and_tools.md#9-compatibility)) | host style sheets; the library's tests |

Not kept: every other `.helios-ui-*` class (the 0.12 style sheet names 222), among them `.helios-ui-subpanel*`, `.helios-ui-tab*`, `.helios-ui-toggle*`, `.helios-ui-colormap-*`, `.helios-ui-network*`, `.helios-ui-session-tab*`, `.helios-ui-resume-prompt*`, `.helios-ui-dock*`, `.helios-ui-resize-handle`, `.helios-ui-dirty-indicator`. A host that styled them moves to tokens or to the documented parts of the new components ([15, section 1](15_extending_and_reuse.md#1-what-a-host-can-rely-on)).

Tokens: all 38 `--helios-ui-*` custom properties of 0.12 keep working; five change their default value and four become aliases ([02, section 11](02_themes_and_tokens.md#11-old-names)).

Globals set by the app, not by the library, and kept by the app: `window.__heliosUI`, `window.__heliosSelectionPanel` (the second becomes the facade returned by `createSelectionPanel`).

---

## 11. Saved state, sessions and responsive modes

| 0.12 | In the new library | Specified in |
| --- | --- | --- |
| `serializeState()` returning `{ theme, panels, dockOrder, interface }` | returns `{ theme, arrangement, interface }`; `restoreState` reads both shapes | [07, section 13](07_docks_and_arrangement.md#13-compatibility); [13, section 1](13_shell_and_documents.md#1-heliosui) |
| the `uiState` payload of a session and `createDefaultUIState()` | the settings key `ui.arrangement`; the old payload is read (core change C6) | [13, section 6](13_shell_and_documents.md#6-documentcatalog-and-its-implementations) |
| a session written by 0.12 | opens: the network, the visual state, the panels in the docks they were in, mapped by section 6.2 | check compat-state-01 |
| a portable network file written by 0.12 with attached state | opens with its state; panels are mapped the same way | check compat-state-02 |
| the keys `ui.responsive.compactDockSide`, `ui.responsive.lastViewportClass`, `ui.responsive.preferredMode` | still registered and read; the first is no longer written, because the single side dock of the compact mode is gone | [01, section 7.4](01_architecture.md#74-interface-state) |
| the resume prompt | a notice with the action "Resume" | [13, section 4](13_shell_and_documents.md#4-start-up-readiness-and-the-empty-workspace) |

### Responsive modes

`InterfaceBehavior` keeps publishing its three modes. The interface maps them:

| `InterfaceMode` (0.12 name in the guide) | 0.12 presentation | New layout |
| --- | --- | --- |
| `desktop` (Full) | dock columns on both sides | `desktop` |
| `compact` (Mid) | every side panel on one chosen side, with a button to flip the side | `desktop` with `data-narrow`: both docks stay, each at most 42% of the canvas area; the flip button is gone ([08, section 9.2](08_bars_and_tools.md#92-other-012-parts)) |
| `fullscreen` (Mobile) | one scrolling flow of all panels with a launcher | `phone`: one panel at a time in a bottom sheet, the rail as a strip ([01, section 12](01_architecture.md#12-layout-mode); [06, section 3](06_windows_and_overlays.md#3-heliossheet)) |

`applyInterfaceBehaviorState(state)` accepts the behavior's state as today and sets the layout mode from it.

### Sync and save states

The Data panel of 0.12 shows a sync status text beside a Sync button ([`HeliosUI.js` 1985 to 2032](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/HeliosUI.js#L1985-L2032)). The save item of the status bar replaces it ([08, section 7](08_bars_and_tools.md#7-heliosstatusbar)).

| 0.12 text | 0.12 button state | Save state |
| --- | --- | --- |
| "Synced" | `saved` | `saved` |
| "Unsynced changes", "Unsynced positions" | `dirty` | `dirty`, or `draft` once the catalogue keeps drafts apart ([13, gap S1](13_shell_and_documents.md#6-documentcatalog-and-its-implementations)) |
| "Syncing...", "Sync still running" | `syncing` | `saving` |
| "Sync failed" | `error` | `error`, with the reason in the tooltip |
| "Network too large" | `error` | `error`, with the tooltip "Network too large to keep in this browser · Download workspace" |
| "Not synced", or no text | none | `dirty` when there are pending changes, else `saved` |

The summary line "Last synced {relative time}." and "Not synced yet." moves to the History tab of the Workspace view.

---

## 12. What changes on purpose

A 0.12 host sees these differences without changing a line. Each is a decision recorded elsewhere; none is an accident of the port.

| Change | Where decided |
| --- | --- |
| `ui: true` shows a navigation rail and one open panel in place of eight open panels | master plan D3, D4 |
| Panels dock on four sides; corner docks are gone; snapping within 18 pixels is replaced by the push rule | [07, section 7](07_docks_and_arrangement.md) |
| One resizer per dock in place of a width handle on every panel | [07, section 6](07_docks_and_arrangement.md) |
| The radius, the font size and the label column have new default values | [02, section 11](02_themes_and_tokens.md#11-old-names) |
| Switches have no On and Off text (the deprecated `createToggleControl` keeps it) | [03, open question 1](03_controls.md) |
| The setting mark shows an override of the key, and resets through one menu | master plan D7; [04, section 4](04_settings.md#4-heliossettingmark) |
| The quick controls are the canvas toolbar: joined tools, one frame | [08, section 9](08_bars_and_tools.md#9-compatibility) |
| On a phone, panels open one at a time in a bottom sheet | [06, section 3](06_windows_and_overlays.md#3-heliossheet) |
| Errors are shown as notices over the canvas, not only in the console | [06, section 9](06_windows_and_overlays.md#9-heliosnotice) |
| The Data panel is three panels: Network data, Export, Workspace | section 6.1 |
| `styles: null` now turns the built-in styles off, as documented | section 4 |

Defects of 0.12 that are not carried over are in appendix D of the master plan.

---

## 13. The library's own tests

Fifty-five of the 218 test files of `helios-web` touch the interface. The switch must not weaken what they check about the engine. Each belongs to one of four groups, decided by how it reaches the interface: the number of 0.12 class selectors it uses, what it imports from `src/ui/`, and which API it calls (counted at `489f14a`).

### Group A: pass unchanged

They construct the interface or import a path that is kept, and select nothing by a name that is removed.

| Test | Depends on |
| --- | --- |
| `camera-controls.test.js`, `mappersBehavior.test.js`, `storageManager.test.js`, `publicApiSurface.test.js` | `HeliosUI`, `ui: true` or a factory, with no selector |
| `ui-attributes.test.js` | `HeliosUI.js`, `state/Store.js`, `state/UIAttribute.js`; `bindHeliosAccessor` |
| `ui-binding-events.test.js` | the engine event `ui:binding-change` |
| `ui-docking.test.js`, `ui-resize.test.js` | `panels/docking.js`, `panels/resize.js` |
| `logSliderControls.test.js` | `controls/LogSliderControls.js` |
| `colormapPreview.test.js`, `figurePreviewSchedule.test.js` | `utils/colormapPreview.js`, `controls/figurePreviewSchedule.js` |
| `cameraPanel.test.js`, `mappersPanel.test.js`, `layoutBehavior.test.js`, `gpuForceLayout.test.js` | pure helpers exported by `panels/CameraPanel.js`, `MappersPanel.js` and `LayoutPanel.js` |
| `labelsUiSchema.test.js`, `persistence.test.js` | `panels/panelSchema.js`, `controls/createDirtyIndicator.js`, `HeliosUI.js` |
| `panelIcons.test.js` | `panelIcons.js` |
| `tool-navigation.spec.js`, `move-nodes.spec.js`, `hover-label-forced-overlay.spec.js`, `rendering-options.spec.js`, `categorical-colors-no-ui.spec.js` | only the quick control names kept by section 10 (`.helios-quick-controls`, its `data-theme`, `data-helios-quick-control`), or the absence of the interface |

A test of this group that fails after the switch is a defect of the deprecated layer, never a reason to edit the test.

### Group B: same assertions, new selectors

Browser tests that drive the panels and assert an effect on the engine or the canvas. Their selectors use 0.12 classes that are removed. They are ported once: selectors become roles and accessible names, and the assertions stay word for word. The port is reviewed as a diff in which only locators change. The group states the most that may be edited, not that an edit is needed: a test of this group that passes as it is stays as it is.

| Test (0.12 class selectors) | Ported into the checks of |
| --- | --- |
| `controls-appearance.spec.js` (53), `edge-decorations.spec.js` (6) | [12, section 4](12_views_appearance_and_output.md#4-scene--effects-view-scene) and 2.3 |
| `density-map.spec.js` (77) | [12, section 2.5](12_views_appearance_and_output.md) |
| `mappers-colormap-picker.spec.js` (32), `mappers-panel-scale-apply.spec.js` (15), `mappers-panel-network-replaced.spec.js` (8), `mappers-panel-tooltips.spec.js` (5), `mappers-panel-edge-node-passthrough-endpoints.spec.js` (2), `docs-basic-mappers-serializable.spec.js` (9), `docs-basic-edge-color-endpoints.spec.js` (1) | [10](10_editors.md) and [12, section 2](12_views_appearance_and_output.md#2-mapping--style-view-mapping) |
| `label-mappings.spec.js` (7), `labels-ui.spec.js` (3), `labels-multiline.spec.js` (1), `labels-render-continuity.spec.js` (1) | [12, section 2.4](12_views_appearance_and_output.md) |
| `legends-overlay.spec.js` (2) | [12, section 2.6](12_views_appearance_and_output.md) |
| `figure-export.spec.js` (22), `figure-export-availability.spec.js` (2), `vector-figure.spec.js` (1) | [12, section 5](12_views_appearance_and_output.md#5-export-view-export) |
| `basic-selection-panel.spec.js` (24), `inspector.spec.js` (8), `controls-filter.spec.js` (10) | [11, section 4](11_views_project_and_data.md#4-inspect--select-view-inspect) |
| `docs-basic-metrics-panel.spec.js` (18) | [11, section 5](11_views_project_and_data.md#5-analyze-view-analyze) |
| `network-io.spec.js` (17), `docs-basic-network-io.spec.js` (5) | [13, section 8](13_shell_and_documents.md#8-dialogs-that-create-or-open) and [12, section 5](12_views_appearance_and_output.md#5-export-view-export) |
| `interface-persistence.spec.js` (74) | [04](04_settings.md) (marks and reset), [07](07_docks_and_arrangement.md) (saved places, insets), [13](13_shell_and_documents.md) (sessions, resume) |
| `ui-responsiveness.spec.js` (3), `ui-boot-no-errors.spec.js` (4) | [01, section 16](01_architecture.md#16-performance-rules) |
| `quick-controls-layout.spec.js` (6) | [08, section 4](08_bars_and_tools.md#4-built-in-tools) and [12, section 3](12_views_appearance_and_output.md#3-layout-view-layout) |

### Group C: replaced

Tests of chrome that no longer exists. Each is replaced by named checks of the part that took over, and deleted with the old implementation.

| Test | Covered | Replaced by |
| --- | --- | --- |
| `interfaceMobileUi.test.js` (953 lines) | the compact dock toggle, the full screen launcher and flow, transparency while a control is in use, return to desktop placement | the sheet and the phone checks of [06, section 3](06_windows_and_overlays.md#3-heliossheet), the layout mode checks of [01, section 12](01_architecture.md#12-layout-mode), docks-layout checks of [07](07_docks_and_arrangement.md). Its last two cases (the render viewport shifts to the visible side; viewport layers disable text selection) test the engine and move to `interfaceBehavior.test.js` unchanged. |
| `quick-controls.test.js` (433 lines) | the markup and options of the quick controls, built on a fake DOM | bars-compat-01 to 03 and the toolbar checks of [08](08_bars_and_tools.md) |
| `toggleControl.test.js`, `segmentedToggleControl.test.js` | the markup of two 0.12 controls | the control checks of [03](03_controls.md), sections 4 and 5; the factories keep a smoke test each in the tests of this layer |

### Group D: new tests of the layer

`tests/ui-compat-*.test.js` and `tests/ui-compat-*.spec.js`, one file per section of this document, run with `HeliosUI.deprecations = 'warn'` and a spy on `console.warn`. They are the checks of section 14.

The other 163 test files do not touch the interface and must pass unchanged.

---

## 14. Checks

| # | Check | How to verify |
| --- | --- | --- |
| compat-layer-01 | Every row of sections 3 to 9 marked kept or deprecated resolves to a function, class or value. | A generated test over a list extracted from this file |
| compat-layer-02 | Each deprecated name warns once, names its replacement, and warns never with `deprecations = 'silent'`; with `'throw'` it throws. | Unit test over the same list |
| compat-layer-03 | No module outside `src/ui/compat/`, `HeliosUI.js` and the entries imports from `compat/`. | The boundary rule of [16](16_testing.md) |
| compat-layer-04 | A host bundle that calls no deprecated name does not contain `compat/factories.js`. | Bundle analysis in CI |
| compat-page-01 | The quick start of the 0.12 guide, lines 14 to 29, runs without an error and shows the `classic` arrangement with no rail. | Fixture page, screenshot |
| compat-page-02 | `new Helios(network, { ui: true })` shows the `studio` preset. `ui: { panels: ['camera', 'layout', 'legends', 'selection'] }` shows a rail with exactly those four. | Fixture pages |
| compat-page-03 | `new HeliosUI({ helios })` followed, after an awaited timer, by `createCameraPanel()` shows the camera panel inside a `studio` workspace and one notice that names `preset: 'panels'`. | Fixture page |
| compat-page-04 | The standalone `helios-panel` example of the guide renders a themed panel with its content. | Fixture page |
| compat-api-01 | Each factory returns an object with the 0.12 id, `element`, `body`, `header`, `actionsEl`; a second call returns the same object. | Unit test per factory |
| compat-api-02 | `createSelectionPanel()` then `createInspectorPanel()` give one panel, two objects, and `panelManager.getPanel` finds it under both ids. | Unit test |
| compat-api-03 | `createDemoPanel({ showNetworkFileActions: false })` shows no control that opens or saves a file. | Browser test |
| compat-api-04 | `ui.createPanel({ id, title, content, dock: 'top-right' })` shows the content in the right dock; `panel.setCollapsed(true)` collapses it; `panel.destroy()` removes it and calls `onDestroy`. | Browser test |
| compat-api-05 | `bindHeliosAccessor('nodeSizeScale', ...)` gives an attribute whose `write(2)` changes the engine and the Node scale row, and whose subscriber is called when `helios.nodeSizeScale(3)` is called. | Port of `ui-attributes.test.js` lines 45 to 108 plus a browser test |
| compat-api-06 | Each control factory of section 9 returns an object with `element` and `destroy`, and writing through it changes its `UIAttribute`. | Unit test per factory |
| compat-names-01 | Each name of section 6.2 opens the panel, section or tab of its row. | Table-driven browser test |
| compat-state-01 | A session database written by 0.12.1 (fixture) lists its sessions and opens one with the same panels in the same docks. | Fixture; shell-catalog-03 |
| compat-state-02 | A `.zxnet` file saved by 0.12.1 with attached state opens with its mapping, camera and panels. | Fixture file |
| compat-state-03 | The state object of 0.12.1 restores, and the new state object restores in a 0.12.1 reader. | docks-compat-01, 02 |
| compat-css-01 | Each class of section 10 is present on the element named in its row, and `data-theme` follows the theme. | Browser test |
| compat-css-02 | The validator of `heliosweb.io` (`.helios-ui-panel[data-panel-id]`) and the selectors `helios-desktop` reads find what they look for in the app. | Run both projects' checks against a build |
| compat-tests-01 | Group A passes with no edit to the test files. | CI job that fails when a group A file differs from `489f14a` |
| compat-tests-02 | For each group B test, the port's diff changes locators only. | Review rule; a script lists changed `expect(` lines |

---

## 15. Open questions

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | How should a direct `new HeliosUI({ helios })` without `preset` behave? The rule of section 2 decides at the end of the microtask queue from whether a 0.12 factory was called. The alternative is simpler: the constructor's default preset is `panels` and only `Helios({ ui: true })` gives `studio`. | Keep the rule of section 2. It makes the new interface the default everywhere, which is what was decided, and 0.12 code that follows the guide keeps its layout. Its cost is one case that surprises: a host that creates panels later gets them inside the studio workspace, with a notice that says how to opt out. |
| 2 | "Lazy re-exports" of the deprecated names from the root entry cannot be lazy for a static `import { HeliosUI } from 'helios-web'`. | Accept static re-exports of a separate chunk, as section 3 describes, and measure: check compat-layer-04 and the size budget of [16](16_testing.md). The engine's own use stays a dynamic import. |
| 3 | The Data panel becomes three panels. A single compatibility panel with the four old tabs, built from the three views, would look closer to 0.12. | Three panels. A composite view would be a second layout of the same controls to maintain, for hosts that are being asked to move anyway. Revisit if a project of the master plan's section 11 depends on the single panel. |
| 4 | Which 0.12 class names to keep (section 10) is a judgement. The list covers what other projects read and the selectors hosts use most. | Before the switch, search the projects of the master plan's section 11 and the twelve standalone visualizations for `.helios-ui-` selectors and add any that three or more of them use. |
| 5 | Should the deprecated layer also keep the 0.12 look (radius 12, font 12, fixed label column) under `preset: 'panels'`? | No. One look. A host that wants the old values sets five tokens, listed in [02, section 11](02_themes_and_tokens.md#11-old-names); the migration page gives the snippet. |
| 6 | Core change C9 moves to 1.0 (section 8). | Confirm with the master plan update. |
