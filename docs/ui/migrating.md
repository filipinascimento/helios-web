# Migrating from 0.12

In 0.12 the interface was the `HeliosUI` class exported by `helios-web`, with its panel factories (`createCameraPanel()` and the others), `UIAttribute` and the `helios-panel` element. Since 0.13 the interface is the library `helios-web/ui`: the engine builds it, and `HeliosUI` is its class. The 0.12 implementation is gone; the 0.12 names run through a deprecated layer over the new components. This page says what 0.12 code shows and does in 0.13, the new equivalent of each part, what is not kept, and when the old names go.

## Timeline

| Version | What happens |
| --- | --- |
| 0.13 | The new library is the interface of the engine. The 0.12 names keep working through the deprecated layer: each deprecated name logs one notice per page that names its replacement. |
| 0.13.x and later minors | Deprecated names may gain notices; none is removed. |
| 1.0 | The deprecated layer and the deprecated exports of `helios-web` are removed. |

A notice reads:

```text
[helios-web] panel.setDock() is deprecated and will be removed in 1.0. Use ui.arrangement.move(id, place). See https://heliosweb.io/docs/ui/migrating
```

A deprecated name that no longer does anything says "It does nothing in this version." in its notice. `HeliosUI.deprecations` sets what a deprecated name does in the page: `'warn'` (the default, one notice per name and page), `'silent'`, or `'throw'` (useful in tests, to find every old call). Another value throws a `RangeError`.

```js
import { HeliosUI } from 'helios-web/ui';

HeliosUI.deprecations = 'throw';
```

These deprecated parts log no notice: a `UIAttribute` that code constructs itself, the `bodyEl` property of `<helios-panel>`, and the options `onHeaderPointerDown`, `dockThreshold` and `getContainerRect` of `createPanel`, which are not read.

What is kept is the JavaScript contract: names, arguments, return values, panel ids, events and saved state. What is not kept is the DOM inside a panel: a host that reaches into the markup of a 0.12 panel finds new markup.

## What 0.12 code shows in 0.13

| 0.12 code | What it shows now |
| --- | --- |
| `new Helios(network, { ui: true })`, or no `ui` option | The `studio` preset: the navigation rail, the docks, the canvas toolbar, and the Workspace panel open in the right dock. Without the option the interface is built unless the engine option `debug` is `false`, as in 0.12. |
| `new Helios(network, { ui: { theme, panels: [...] } })` | The `studio` preset; the rail lists only the panels named, and only they may open. 0.12 names are translated (one notice per name); `data` also brings `export` and `workspace`. |
| `new Helios(network, { ui: { preset: 'panels' } })` | Panels over the canvas, no rail, with the `classic` arrangement: the 0.12 standard set in the two side docks. |
| `new Helios(network, { ui: false })` | No interface. The canvas toolbar follows the engine option `quickControls`. |
| `new HeliosUI({ helios })`, then `createPanel`, `createTabbedPanel` or a `create<Name>Panel` factory in the same task | The `panels` preset: exactly the panels the code created, no rail. |
| `new HeliosUI({ helios })` and no such call in that task | The `studio` preset. A `createPanel` call later opens the panel in that workspace and warns once. |

Name the preset (`preset: 'panels'` or `preset: 'studio'`) to avoid the guess.

## The shortest move

| 0.12 | New |
| --- | --- |
| `import { HeliosUI } from 'helios-web'` | Still works: the root entry re-exports the new class. `import { HeliosUI } from 'helios-web/ui'` is the entry of the whole library. |
| `new Helios(network, { ui: true })` | The same call gives the `studio` preset. `ui: { preset: 'panels' }` keeps panels over the canvas without a rail. |
| `new Helios(network, { ui: { theme, panels: [...] } })` | The same call, best with the new panel ids. |
| `const ui = new HeliosUI({ helios }); ui.createCameraPanel();` | `const ui = new HeliosUI({ helios, preset: 'panels' }); ui.open('camera');` |
| `ui.createPanel({ id, title, content, dock })` | The same call: it is kept and supported. Or register a panel and open it (see [Panels and views](panels-and-views.md#writing-a-panel)). |

## Entries, files and source paths

- `helios-web` exports, from the library, the interface names 0.12 exported: `HeliosUI` (the new class), `createFpsThrottle`, the seven `*_PANEL_SCHEMA` constants (`FILTERS_PANEL_SCHEMA`, `LABELS_PANEL_SCHEMA`, `LAYOUT_PANEL_SCHEMA`, `LEGENDS_PANEL_SCHEMA`, `MAPPERS_PANEL_SCHEMA`, `SCENE_PANEL_SCHEMA`, `SELECTION_PANEL_SCHEMA`), the seven schema helpers (`humanizeControlLabel`, `normalizePanelSchema`, `panelSchemaKeys`, `panelSchemaSectionKeys`, `panelSchemaSectionStatus`, `panelSchemaStatus`, `resolvePanelItemLabel`), and, deprecated, `LogSliderControls`, `PanelStack`, `TabbedPanel`, `TwoHandleRange`, `UIAttribute`, `createPanelSchemaIndicator`, `createTooltipManager`, `defineHeliosWebComponents` and `ensureDefaultStyles`.
- `helios-web/ui` exports the same names and the whole library.
- The 0.12 source files (`src/ui/HeliosUI.js`, `src/ui/panelIcons.js`, and the files under `src/ui/controls/`, `src/ui/panels/`, `src/ui/state/`, `src/ui/web-components/`, `src/ui/style/` and `src/ui/utils/`) are modules that re-export the new code and the deprecated layer, for a project that imports them by path. `src/ui/state/Store.js` and `src/ui/utils/colormapPreview.js` keep their code. `panels/InspectorPanel.js`, `panels/LegendsPanel.js` and `panels/SelectionPanel.js` are deleted. `panels/Panel.js` gives `PanelFacade`, `panels/PanelManager.js` the panel manager of the layer, and `web-components/HeliosPanelElement.js` the new `HeliosPanel`.
- Deploy these five ES files together. `dist/helios-web.es.js` (the engine), `dist/helios-web-ui.es.js` (the entry `helios-web/ui`), `dist/helios-web-ui-base.es.js` (the part of the interface the engine's canvas toolbar is made of), `dist/helios-web-ui-network.es.js` (the one part of the interface that imports `helios-network`) and `dist/helios-web-ui-tables.es.js` (loaded on demand for Parquet or Feather). The engine loads the interface with `import()` when an instance asks for one, so a bundled project that passes `ui: false` and uses no interface name does not load the workspace at start. A page that loads `dist/helios-web.es.js` without a bundler downloads the four non-table files, whatever its `ui` option. A bundled page that imports a control from `helios-web/ui` and nothing that reads a network gets neither the network file nor `helios-network`.
- The UMD build is one file, `dist/helios-web.umd.cjs` (global `HeliosWeb`).

## Constructor options

| 0.12 option | State | New |
| --- | --- | --- |
| `helios`, `container`, `layerName`, `document` | kept | The same. |
| `theme` | kept | The default is `'auto'`, which follows the system. |
| `allowDrag` | deprecated, applied | `arrangeable` |
| `styles` | `true` and `'default'` are accepted silently; `false` and `null` are ignored (one warning) | The elements always adopt their style sheets. `ui.styles` returns the value given (deprecated). |
| `labelColumn` | deprecated, applied | A number is pixels, a string a CSS length; it sets the token `--helios-ui-label-col` on the workspace. Another value is ignored, with the notice. |
| `persistenceIndicators` | deprecated, applied | `marks`: `false` hides every setting mark of the workspace. |
| `interface` | applied | The options of the engine's `InterfaceBehavior` (the 0.12 form `behaviors.options.interface` is read too). With `compactBreakpoint` or `fullscreenBreakpoint`, and no `layout`, the mode of the behavior sets the layout mode (see [Responsive modes](#responsive-modes)). Every other key logs a notice that it does nothing. |

Any option the new class does not know is named in one console warning.

Options of `Helios`:

| 0.12 | New |
| --- | --- |
| `ui: true`, `ui: { … }` without `preset` | The `studio` preset, with the other keys as options of `HeliosUI`. |
| `ui: { preset, … }` | The preset named, with the options of `HeliosUI`. `'panels'` gets the arrangement `classic` unless the object names one. A preset nobody registered rejects `helios.ready` with an error that names the registered ones. |
| `ui.panels` | The panels the rail lists and that may open. 0.12 names are translated with one notice each; `true`, `'default'` and `'all'` mean every panel. |
| `ui.panelOptions`, `ui.panelsOptions` | Deprecated (one notice). Once the interface is ready, the 0.12 factory of each listed panel that has options is called with them, and logs its own notice. Prefer `ui.open(id, { params })`. |
| `ui: false` | No interface; the canvas toolbar follows `quickControls`. |
| `debug` | On unless it is `false` (or `{ enabled: false }`): an interface the engine builds gets the capability `debug`, which shows the Diagnostics of the Workspace panel, unless the `capabilities` of the `ui` object say otherwise. |

The interface is `helios.ui` once `helios.ready` resolves.

## Members of `HeliosUI`

| 0.12 member | State | In the new class |
| --- | --- | --- |
| `helios`, `container`, `layerName` | kept | The same. |
| `theme`, `setTheme(name)`, `toggleTheme()` | kept | `theme` is the theme in effect, a string. |
| `createPanel(options)` | kept | See [createPanel](#createpanel). |
| `destroy()` | kept | The same. |
| `serializeState()`, `restoreState(state)` | kept | `serializeState()` returns `{ theme, arrangement, interface, panels, dockOrder }`: the new shape and, beside it, the 0.12 part, where a panel a factory made is named by its 0.12 id. `restoreState()` reads both shapes and applies the theme only when it differs from the one shown. `ui.arrangement.snapshot()` and `ui.arrangement.restore(snapshot)` hold the places of the panels alone. |
| `interfaceBehavior`, `getViewportWidth()`, `applyInterfaceBehaviorState(state)` | kept | See [Responsive modes](#responsive-modes). |
| `styles`, `persistenceIndicators` | deprecated | The option given; read the option `marks`. |
| `panelManager` | deprecated | `ui.arrangement`, `ui.panel(id)`, `ui.insets`. `panelManager.getPanel(id)` finds a panel a factory or `createPanel` made by the id it was made with. `setResponsivePresentation()` is ignored. |
| `registerStateControl(path, options)` | deprecated | `helios.states.register(owner, prefix, entries)` |
| `writeStateControl(path, value, options)` | deprecated | `ui.settings.set(path, value, options)` |
| `createStateIndicator(path)` | deprecated | `<helios-setting-mark key="…">`, with `scope` for a prefix |
| `bindHeliosAccessor(name)`, `bindBehaviorAccessor(behavior, name)` | deprecated | A control or a `<helios-setting>` bound to the accessor's state key (see [Settings and state](settings-and-state.md#bound-controls)). The `UIAttribute` they return is bound to that setting, so the mark, the reset and saving behave as for a bound control. |
| `createTabbedPanel(options)` | deprecated | A panel with `tabs` (see [Panels and views](panels-and-views.md#a-view-class)). It returns the panel object; its `tabs` is the `TabbedPanel`. |
| `create<Name>Panel(options)` | deprecated | `ui.open(id)`: see [Panel factories and panel names](#panel-factories-and-panel-names). |

### `createPanel`

`createPanel({ id, title, content, dock, position, width, minWidth, collapsed, icon, draggable, onDestroy, onDockChange })` registers a panel and opens it in one call, and returns a panel object.

- The panel is registered under the id in lower case, with each run of other characters as one `-` (`'Free Panel'` is `free-panel`); the element keeps the given id in `data-panel-id`, and `ui.panel(id)` takes either.
- `dock: 'free'` (or none) is a window at `position`; `left`, `right`, `top` and `bottom` are the docks; a corner (`'top-right'`) is its side.
- The panel is pinned, has no close button, and stays registered when something else closes it: `ui.open(id)` shows it again. `panel.destroy()` ends it.
- `persistencePath` and `panelSchema` are not applied (one warning each): the panel has no mark in its header.

The panel object:

| Member | State | New |
| --- | --- | --- |
| `id`, `title`, `element`, `body`, `header`, `titleEl`, `actionsEl`, `destroyed`, `destroy()` | kept | `element` is the new `helios-panel`; append to `body`; a button appended to `actionsEl` stands in the header. |
| `position`, `lastFreePosition` | deprecated | `ui.arrangement.panel(id)` (`x`, `y`) |
| `dock` | deprecated | `ui.arrangement.dockOf(id)`; reads `'free'` for a window |
| `width` | deprecated | `panel.element.width` |
| `minWidth` | deprecated | The width of the dock, `ui.arrangement.state.sideWidths` |
| `draggable` | deprecated | `panel.element.arrangeable` |
| `collapseButton` | deprecated | `panel.element.collapsed`, and `collapsible` for the button |
| `resizeHandle` | deprecated, `null` | A window is resized by its grip, a dock by its divider. |
| `setPosition(x, y)` | deprecated | `ui.arrangement.move(id, 'float', { x, y })` |
| `setDock(mode)` | deprecated | `ui.arrangement.move(id, place)` |
| `collapsed()`, `setCollapsed(value)`, `toggleCollapsed()` | deprecated | `panel.element.collapsed`, `panel.element.toggleCollapsed()` |
| `serializeState()`, `restoreState(state)` | deprecated | `panel.element.serializeState()`, `panel.element.restoreState(state)` |
| `setZIndex()`, `setDockEdgeOverride()`, `setResponsiveMode()`, `syncDockStyles()` | deprecated, do nothing | The window manager and the layout mode own these. |

## Panel factories and panel names

Each 0.12 factory opens its new panel, section or tab with `ui.open`, pinned, in the dock 0.12 used (a corner is its side). It sets `data-panel-id` to the 0.12 id (`helios-ui-layout`; `panel-id` keeps the new one), returns a panel object as `createPanel` does, and returns the same object on a second call while the panel lives. The options `id` (an alias), `title`, `dock`, `position`, `width`, `collapsed`, `onDestroy` and `onDockChange` are applied. A factory called while its panel is open leaves the panel where it is, unless `dock` is given.

| 0.12 factory | New |
| --- | --- |
| `createDemoPanel()` | `ui.open('scene')` and `ui.open('data')`. The factory opens Network data, Export and Workspace (the last two collapsed) beside Scene & effects in the left dock; its object's `dataPanel` is the object of the Data panel. `showNetworkFileActions: false`, `showPersistenceSync: false` and `showSessionTab: false` turn the capabilities `files`, `sync` and `sessions` off. |
| `createMappersPanel()` | `ui.open('mapping')`. `showDistributions`, `defaultNodeChannel` and `defaultEdgeChannel` are passed to the view (`HeliosMappingView.showDistributions`, `defaultNodeChannel`, `defaultEdgeChannel`, also read from `params` of `ui.open('mapping', { params })`). |
| `createLayoutPanel()` | `ui.open('layout')` |
| `createLegendsPanel()` | `ui.open('legends')`: the Legends section of Mapping & style, as a panel |
| `createCameraPanel()` | `ui.open('camera')`: the Camera section of Scene & effects, as a panel |
| `createSelectionPanel()` | `ui.open('inspect', { tab: 'select' })` |
| `createInspectorPanel()` | `ui.open('inspect', { tab: 'inspect' })`. `editable` is passed to the view (`HeliosInspectView.editable`). With `createSelectionPanel` it gives a second object over the same panel. |
| `createFilterPanel()` | `ui.open('filters')`: the Filters section of Inspect & select, as a panel |
| `createMetricsPanel()` | `ui.open('analyze')`; the factory opens it collapsed |
| `createDebugPanel()` | `ui.capabilities.set('debug', true)` and `ui.open('workspace', { tab: 'debug' })`: the Diagnostics fold, in the History tab, or at the end of the Overview tab where History is not available (without documents). The factory opens it collapsed. |

`ui.panels.configure(id, options)` does not take the view options above; give them as `params` of `ui.open`.

Where the 0.12 tabs went:

| 0.12 panel and tab | Now |
| --- | --- |
| Scene: Appearance | Scene & effects: Scene and Rendering; node and edge scale in Mapping & style: Nodes and Edges |
| Scene: Labels | Mapping & style: Labels |
| Scene: Advanced | Scene & effects: Rendering |
| Data: Network (open, save) | Workspace: Import; Export: Network; the save state in the rail |
| Data: Figure | Export: Figure |
| Data: Attributes | Network data: Attributes |
| Data: Session | Without documents, Workspace: Overview, the group Session ("Auto sync network persistence", the sync status, "Sync now"). With documents, Workspace: History and the workspace switch. |
| Mappers: Nodes, Edges, Density | Mapping & style, the same tabs |
| Legends | Mapping & style: Legends |
| Layout | Layout |
| Camera | Scene & effects: Camera |
| Selection | Inspect & select: Selection and Interaction styles |
| Inspector | Inspect & select: Inspector |
| Filter | Inspect & select: Filters |
| Metrics | Analyze |
| Debug | Workspace: the Diagnostics fold (History, or Overview without documents) |

Earlier names are accepted wherever a panel id is (`ui.open`, `ui.arrange`, the option `panels`, saved state):

- the 0.12 names `demo` (Scene & effects), `mappers` (Mapping & style), `filter` (the Filters section), `metrics` (Analyze), `selection` and `inspector` (Inspect & select at its Selection or Inspector tab) and `debug` (the Diagnostics of Workspace);
- the ids of the 0.12 panels, `helios-ui-demo` to `helios-ui-debug`, as saved states and sessions hold them;
- the names of the design preview: `explore`, `style`, `motion`, `output`, `home` and `documents`.

Each logs one notice per name. 0.12 names that are now panel or section ids (`scene`, `data`, `layout`, `legends`, `camera`, `filters`) work as they are, with no notice. `data` in a list of panels also brings `export` and `workspace`. The aliases are `PANEL_ID_ALIASES` and `PANEL_TAB_ALIASES`; they stay after 1.0, since saved arrangements need them.

## State helpers and controls

The deprecated controls are adapters over the new components; each logs one notice that names its replacement. The names in the first column that are not exported by `helios-web` or `helios-web/ui` are reached through the 0.12 source paths.

| 0.12 | New |
| --- | --- |
| `UIAttribute`, `bindHeliosAccessor` | A settings key. Every control takes `key`; `<helios-setting key="…">` is a whole row. The mark, the reset and saving come with the key. |
| `ui:binding-change`, `Helios.UI_BINDINGS` | The new library follows `helios.states`; listen with `helios.states` or `ui.settings.subscribe(key, callback)`. |
| `TabbedPanel` | `<helios-tab-bar>`, or a panel with `tabs` |
| `PanelStack` | `<helios-disclosure>` elements |
| `LogSliderControls` | `<helios-value-control scale="log">`. `LogSliderControls` keeps its 0.12 implementation: its `slider` and `input` are native inputs. |
| `createSliderRow`, `SuggestedSliderControls` | `<helios-setting key="…">`, or `<helios-value-control>` with `soft-min` and `soft-max` for the suggested range |
| `TwoHandleRange` | `<helios-interval>` |
| `createToggleControl`, `createSegmentedToggleControl`, `createSelectControl` | `<helios-switch>` (with `on-label` and `off-label` for the On and Off text), `<helios-mode-switch>`, `<helios-select>`. The factories return the element, as in 0.12. |
| `createAlignedRowEl` | `<helios-setting-row>` |
| `createDirtyIndicator`, `createPanelSchemaIndicator` | `<helios-setting-mark>` |
| `createTooltipManager` | `hint` on any control, `<helios-tooltip>` |
| `ColormapPickerControl` | `<helios-palette-picker>` |
| `createLightDirectionControl` | `<helios-direction-globe>` |
| `createCategoryAssignments`, `createRangeAssignments` | `<helios-assignment-table>` |
| `createAttributeRuleEditor` | `<helios-rule-list>` (the cards, with "Add filter…"); `<helios-rule-builder>` is one rule |
| `defineHeliosWebComponents(document)` | `defineHeliosUI()` |
| `ensureDefaultStyles(document)` | `adoptStyles(document)`; components adopt their styles by themselves |
| `normalizePanelSchema`, `panelSchemaKeys`, `panelSchemaSectionKeys`, `panelSchemaStatus`, `panelSchemaSectionStatus`, `resolvePanelItemLabel`, `humanizeControlLabel`, the `*_PANEL_SCHEMA` constants | Kept, not deprecated |
| `createFpsThrottle` | Kept, not deprecated |

A 0.12 schema draws in `<helios-settings-view>`: its items' `inputMin`, `inputMax` and `suggested` are read as `min`, `max` and the slider range.

## The `helios-panel` element

The new `<helios-panel>` keeps the attributes `heading`, `dock`, `panel-id` and `panel-icon`, their properties (`panelId`, `panelIcon`) and the property `collapsed`; the dock `'free'` is read as `'float'`. Its content is drawn by a registered panel (`view`), or set with `setContent(element)`. `bodyEl` is a deprecated getter for `bodyElement`.

The standalone example of the 0.12 guide still works: a `div` with the class `helios-ui` and `data-theme` gets that theme's tokens, and a `helios-panel` inside it, with content appended to `bodyEl`, is drawn in that theme and follows a change of `data-theme`.

In a page where another class already holds the tag `helios-panel` (a second copy of the library, for example), the new class is registered as `helios-panel-2`, with one warning about a second copy.

## Class names, tokens and quick controls

The components write these 0.12 class names, so host style sheets that select them find elements:

- `.helios-ui`, with `data-theme` (the theme in effect, never `auto`), on `<helios-workspace>` and on every `<helios-scope>`;
- `.helios-ui-panel` with `data-panel-id` on `helios-panel`, and `.helios-ui-panel__header`, `__title`, `__actions` and `__body` on its parts;
- `.helios-ui-row`, `.helios-ui-label` and `.helios-ui-label__title` on `<helios-setting-row>`, its label cell and its label text;
- `.helios-ui-button`, `.helios-ui-select`, `.helios-ui-number` and `.helios-ui-text` on those controls;
- `.helios-ui-dialog` and its parts `__title`, `__body` and `__actions` on the dialog.

Other 0.12 class names (`.helios-ui-subpanel*`, `.helios-ui-tab*`, `.helios-ui-dock*`, `.helios-ui-dialog__meta`, …) are not on the new markup: move such styles to tokens.

The `--helios-ui-*` tokens of 0.12 keep their names; some have new default values (radius, font size, label column). Five 0.12 tokens are deprecated, and each one the page sets on the interface is named once by a notice after `ready`: `--helios-ui-text` (use `--helios-ui-fg`), `--helios-ui-range2-thumb` (still read first as the thumb size of the interval), `--helios-ui-range2-marker-w` (the interval has no marker), and `--helios-inspector-pressed-bg` and `--helios-inspector-pressed-fg` (still read first by the pressed option of the Inspect view's scope switch; the theme names are `--helios-ui-selected-bg` and `-fg`). The list is `DEPRECATED_TOKENS`.

The canvas toolbar replaces the quick controls. It keeps the class `helios-quick-controls` with `data-theme`, and `data-helios-quick-control="{name}"` on each built-in tool, and `--helios-quick-size` sizes its tools. The engine's `quickControls` option still describes it.

## Saved state and sessions

- `ui.serializeState()` and `ui.restoreState()` read and write both shapes (see [Members of HeliosUI](#members-of-heliosui)).
- The arrangement reads a 0.12 saved state: its panel ids through the aliases; a 0.12 panel that is now a tab opens at that tab; of two 0.12 panels that are one panel now (Selection and Inspector), the first is kept.
- `createDefaultUIState()` (exported by `helios-web`) returns `{ theme, arrangement, interface }`; the 0.12 shape `{ theme, panels, dockOrder, interface }` becomes `arrangement: { panels, dockOrder }`.
- The interface calls `helios.behaviors.setUI(ui)`, so a session restored while the interface is shown reaches `ui.restoreState`.

## Responsive modes

The three 0.12 modes become two layout modes, decided from the size of the workspace:

| 0.12 | New |
| --- | --- |
| Full (`desktop`) | `desktop` |
| Mid (`compact`) | `desktop` with `data-narrow`: both docks stay, narrower |
| Mobile (`fullscreen`) | `phone`: one panel at a time in a bottom sheet, the rail as a strip |

The engine's `InterfaceBehavior` still publishes one of the three modes, and the two agree. By default the workspace decides its layout from its own box (width and height: a 900 by 480 box is `phone`) and reports it with `InterfaceBehavior.setViewportSize(width, height, { mode })`; the behavior then publishes the mode that goes with the layout: `fullscreen` for `phone`, `compact` for a narrow desktop, `desktop` otherwise. When the host gives the behavior its breakpoints (`interface: { compactBreakpoint, fullscreenBreakpoint }`) and no `layout`, the behavior decides from the width and its mode sets the layout: `fullscreen` is `phone`, `desktop` and `compact` are `desktop`. The mode is always written on the workspace as `data-interface-mode`. `ui.interfaceBehavior` attaches the behavior when it is first read, if the instance has none yet.

## What changes on purpose

- `preset: 'studio'` shows a navigation rail and one open panel (Workspace) in place of eight open panels.
- Panels dock on four sides; the corner docks are gone (a corner is its side). One divider per dock replaces the width handle on every panel.
- Switches have no On and Off text unless they are given `on-label` and `off-label`.
- The setting mark shows that a key was set (the engine's state has an override for it, as the 0.12 indicator showed). Pressing it opens a menu whose item "Reset to default" resets it, as the 0.12 indicator's menu did. A value that was set and then put back by hand is still a choice: the mark stays until it is reset.
- The quick controls are the canvas toolbar: joined tools in one frame, the area tools named "Lasso" and "Rectangle", links in a list under the corner.
- On a phone, panels open one at a time in a bottom sheet.
- Errors are shown as notices over the canvas, not only in the console.
- The Data panel is three panels: Network data, Export and Workspace.

## What is different or not kept

These parts of 0.12 behave differently in 0.13, or are not kept.

Options and the panel object:

- `styles: false` and `styles: null` are ignored: the elements always adopt their style sheets.
- `minWidth` of `createPanel` and of the factories is kept on the panel object and is not a floor of the dock: a dock has one width for all its panels, 240 to 650 pixels.
- `persistencePath` and `panelSchema` of `createPanel` are not applied; `onHeaderPointerDown`, `dockThreshold` and `getContainerRect` are not read.
- The marks hidden by `marks: false` are those inside the workspace: panels mounted outside it with `ui.mount` are not covered.

Removed:

- The DOM inside a panel: a host that reaches into the markup of a 0.12 panel finds new markup.
- The internal panel classes `CameraPanel`, `LayoutPanel`, `LegendsPanel`, `MappersPanel`, `SelectionPanel` and the module function `createInspectorPanel` (the package never exported them). `ui.create<Name>Panel()` are the factories of the layer.
- `defaultStylesText` and `DEFAULT_STYLE_ELEMENT_ID` of `style/defaultStyles.js`; that path keeps `ensureDefaultStyles` alone.
- The option `attachTooltip` of `createPanelSchemaIndicator`.
- `LogSliderControls` has no default export in the library; the 0.12 path `controls/LogSliderControls.js` still gives one.

The deprecated controls:

- `ColormapPickerControl` lists the palettes of the registry; `catalog`, `groupOrder`, `filters`, `searchPlaceholder`, `formatDisplay`, `portalRoot` and `seedQuery` are not applied.
- `TabbedPanel` ignores `variant`; `PanelStack` does not apply `setStatus`, `headerControls` or `statusDot`.
- `createRangeAssignments` reads `getExtent()` once and has "Add range break" and "Remove last break" in place of a remove button on each row.
- `createAttributeRuleEditor` edits one rule at a time: `collectRules()` gives `[rule]` or `[]`, and `refreshFromNetwork()` does nothing, since the builder follows the network.

The panels:

- The Layout view stops a layout with the reason `'ui:layout'` (0.12: `'ui:layout-panel'`), writes `behaviors.layout.*` with the scope `workspace` (0.12 wrote `layout.pauseOnInteraction` and `layout.parameters.*` with the scope `network`), and has no 150 ms and 220 ms debounce.
- A control writes a value only when it differs from the one it shows: typing the default into a field at its default records no override (0.12 recorded it). A number typed outside the range of its key is written clamped to that range (0.12 passed it on and the behavior clamped it).
- Filters are cards, as in 0.12: "Add filter…" adds the card of an attribute, a filter is applied as its card is edited, and the card's button removes it. The category list has the counts per category, All and None, and "N of M selected"; a number has its histogram over a range as wide as the card. "Comp. size" is "Minimum component size", a slider with a field, and "Render Only / Layout+Render" is "Apply to". New: "Clear filters", and a line that says what the filter leaves.
- "Selected edge direction" is "Direction" under Interaction styles › Connected edges, and is hidden (0.12: disabled) while "On selection" is off.
- A panel has no indicator of its own: marks stand on groups and rows. The mark of the mapper channels stands after "Visuals" on the mapping board, and the mark of the last metrics output in the heading "Result" of Analyze.
- The Inspector tab keeps inspector picking on while it can be seen, as the 0.12 inspector did, through the public `helios.retainInspectorPicking()` and `EVENTS.INSPECTOR_PICK`. It has "Select", "Pick on graph" in the phone layout, the "removed" status, a field per vector component, and "Edit network" while `editable` is `null` and an element is shown (0.12: `editable: true`). With nothing selected the tab is the line "No nodes selected."; editing is then turned on with "Editable network" of Network data or `helios.editing(true)`. A value is written when its field commits (Enter or leaving the field); there are no "Apply" buttons. The "pick" cursor of 0.12 is not set.
- "Start positions" of the Layout view shows "Current positions" again after a choice was applied, also while the layout is stopped (0.12 kept the chosen name then), so "Random positions" can be chosen again. Its options are selected by label; the 0.12 `<option value="$random">` is not in the page.
- "Delete selection" of the workspace toolbar asks above 50 elements, with the dialog of the interface; 0.12 asked before every removal with the browser's dialog (the engine's own toolbar, `ui: false`, still does).
- Analyze writes `metrics.lastOutput` as 0.12 did, beside `analysis.lastRun`. Its `metric` is the id of the method in the new registry (`clustering`, `eigenvector`), not the 0.12 name (`local-clustering`, `eigenvector-centrality`).
- A scale domain that follows the data is fitted again to a new network only while the channel editor is in the page.
- The name of the network and the name of its file are two things: Workspace, Overview, "Network name" is the network's attribute, which a file carries; a downloaded file is named after the document, else after the file the network was loaded from. 0.12 had one editable field, the file's base name.

Sessions and the layout:

- "Save Session" of the Session tab is "Save a copy" in "Manage workspace" of the open workspace (`ui.documents.saveCopy()`): a new workspace with what is shown, while the open one stays open. "Duplicate" opens the copy.
- The open workspace has no "Delete": open another one first.
- The offer to resume earlier work is a notice. It stays until it is answered, dismissed with its button "Dismiss", or replaced by another notice; the earlier work stays in the list of workspaces.
- A dock lies over the graph in every layout and the engine is told the room it takes (`helios.overlayInsets()`); 0.12 moved the render viewport beside a dock in compact mode. Up to 1180 pixels a side dock takes at most 29% of the workspace, so a panel is not widened past that.
- The toolbar of a workspace does not read `quickControls.areaSelection`: it has the lasso and the rectangle, and `tools: { select: false }` takes the selection tools away. The engine's own toolbar (`ui: false`) reads the option as before.
- `<helios-notice>` and the other new elements write a reflected attribute only once its property leaves the default: select the default as the absence of the attribute.

The package:

- A bundle that calls no deprecated name still holds the deprecated layer: the deprecated members are methods of `HeliosUI`, and a bundler cannot drop a method of a class.
- A session of 0.12 opens with its panels in the docks they were in when the engine builds the interface, and whenever a session is restored while an interface is shown (`ui.restoreState`). An interface you construct after the engine restored a session is not given that state. Note that 0.12 itself wrote the panels into a session only with `saveSession({ fullVisualizationState: true })`; its autosave did not.
