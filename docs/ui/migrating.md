# Migrating from 0.12

The 0.12 interface is the `HeliosUI` class exported by `helios-web`, with its panel factories (`createCameraPanel()` and the others), `UIAttribute` and the `helios-panel` element. The new library is `helios-web/ui`. This page says what 0.12 code keeps doing, the new equivalent of each part, and when the old names go.

## Timeline

| Version | What happens |
| --- | --- |
| 0.13 | The new library becomes the default. The 0.12 names keep working through a deprecated layer: each deprecated name logs one notice per page that names its replacement. |
| 0.13.x and later minors | Deprecated names may gain notices; none is removed. |
| 1.0 | The deprecated layer and the deprecated exports of `helios-web` are removed. |

A notice reads:

```text
[helios-web] panel.setDock() is deprecated and will be removed in 1.0. Use ui.arrangement.move(id, place). See https://heliosweb.io/docs/ui/migrating
```

`HeliosUI.deprecations` sets what a deprecated name does: `'warn'` (the default, one notice per name and page), `'silent'`, or `'throw'` (useful in tests, to find every old call):

```js
import { HeliosUI } from 'helios-web/ui';

HeliosUI.deprecations = 'throw';
```

What is kept is the JavaScript contract: names, arguments, return values, panel ids, events and saved state. What is not kept is the DOM inside a panel: a host that reaches into the markup of a 0.12 panel finds new markup.

In this build both interfaces are present. `import { HeliosUI } from 'helios-web'` and `new Helios(network, { ui: true })` still give the 0.12 interface, unchanged; the new library is used when you import from `helios-web/ui` or pass `ui: { preset }` to the engine. The parts of the deprecated layer that this build has are marked below; the others are listed in [Not in this build yet](#not-in-this-build-yet).

## The shortest move

| 0.12 | New |
| --- | --- |
| `import { HeliosUI } from 'helios-web'` | `import { HeliosUI } from 'helios-web/ui'` |
| `new Helios(network, { ui: true })` | `new Helios(network, { ui: { preset: 'studio' } })` |
| `new Helios(network, { ui: { theme, panels: [...] } })` | `new Helios(network, { ui: { preset: 'studio', theme, panels: [...] } })`, with the new panel ids |
| `const ui = new HeliosUI({ helios }); ui.createCameraPanel();` | `const ui = new HeliosUI({ helios, preset: 'panels' }); ui.open('camera');` |
| `ui.createPanel({ id, title, content, dock })` | The same call: it is kept. Or register a panel and open it (see [Panels and views](panels-and-views.md#writing-a-panel)). |

`preset: 'panels'` is the one option that keeps the look of a 0.12 embed: panels over the canvas, opened by code, with no rail. When a `HeliosUI` names no preset and calls `createPanel` in the task that constructs it, as every 0.12 example does, the interface takes `panels` by itself.

## Constructor options

| 0.12 option | State | New |
| --- | --- | --- |
| `helios`, `container`, `layerName`, `document` | kept | The same. |
| `theme` | kept | The default is `'auto'`, which gives the result the 0.12 default gave. |
| `allowDrag` | deprecated, applied | `arrangeable` |
| `styles` | `true` and `'default'` are accepted silently | The built-in styles are always adopted. |
| `labelColumn` | not applied (one warning) | The token `--helios-ui-label-col` |
| `persistenceIndicators` | `true` is accepted silently; `false` is not applied (one warning) | The setting marks are always shown. |
| `interface` | not applied (one warning) | |

Options of `Helios`:

| 0.12 | New |
| --- | --- |
| `ui: true`, `ui: { … }` without `preset` | Still the 0.12 interface in this build. Add `preset` for the new one. |
| `ui: { preset, … }` | The new interface, with the options of `HeliosUI`; kept as `helios.ui` once ready. |
| `ui.panelOptions`, `ui.panelsOptions` | Not passed on: configure a panel with `ui.panels.configure(id, options)`. |
| `ui: false` | No interface; the canvas toolbar follows `quickControls`. |

## Members of `HeliosUI`

| 0.12 member | In the new class |
| --- | --- |
| `helios`, `container`, `layerName` | Kept. |
| `theme` | Kept: the theme in effect, a string. |
| `setTheme(name)`, `toggleTheme()` | Kept. |
| `createPanel(options)` | Kept and supported (see [createPanel](#createpanel)). |
| `destroy()` | Kept. |
| `panelManager.getPanel(id)` | `ui.panel(id)` for the element, `ui.arrangement` for places. |
| `serializeState()`, `restoreState(state)` | `ui.arrangement.snapshot()` and `ui.arrangement.restore(snapshot)`. `restore` reads the 0.12 shape (`{ theme, panels, dockOrder, interface }`) too. |
| `registerStateControl(path, options)` | `helios.states.register(path, entry)` |
| `writeStateControl(path, value, options)` | `ui.settings.set(path, value, options)` |
| `createStateIndicator(path)` | `<helios-setting-mark key="…">`, or `scope` for a prefix |
| `bindHeliosAccessor(name)`, `bindBehaviorAccessor(behavior, name)` | A control or a `<helios-setting>` bound to the accessor's state key (see [Settings and state](settings-and-state.md#bound-controls)) |
| `createTabbedPanel(options)` | A panel with `tabs` (see [Panels and views](panels-and-views.md#a-view-class)) |
| `create<Name>Panel()` | `ui.open(id)`: see the next section |

### `createPanel`

`createPanel({ id, title, content, dock, position, width, minWidth, collapsed, icon, draggable, onDestroy, onDockChange })` registers a panel and opens it in one call, and returns a panel object.

- The panel is registered under the id in lower case, with each run of other characters as one `-` (`'Free Panel'` is `free-panel`); the element keeps the given id in `data-panel-id`, and `ui.panel(id)` takes either.
- `dock: 'free'` (or none) is a window at `position`; `left`, `right`, `top` and `bottom` are the docks; a corner (`'top-right'`) is its side.
- The panel is pinned, has no close button, and stays registered when something else closes it: `ui.open(id)` shows it again. `panel.destroy()` ends it.
- `persistencePath` and `panelSchema` are not applied in this build (one warning each).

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

Each 0.12 factory has a new panel, section or tab:

| 0.12 factory | New |
| --- | --- |
| `createDemoPanel()` | `ui.open('scene')`; its Data panel is now three panels: `data`, `export` and `workspace` |
| `createMappersPanel()` | `ui.open('mapping')` |
| `createLayoutPanel()` | `ui.open('layout')` |
| `createLegendsPanel()` | `ui.open('legends')`: the Legends section of Mapping & style, as a panel |
| `createCameraPanel()` | `ui.open('camera')`: the Camera section of Scene & effects, as a panel |
| `createSelectionPanel()` | `ui.open('inspect', { tab: 'select' })` |
| `createInspectorPanel()` | `ui.open('inspect', { tab: 'inspect' })` |
| `createFilterPanel()` | `ui.open('filters')`: the Filters section of Inspect & select, as a panel |
| `createMetricsPanel()` | `ui.open('analyze')` |
| `createDebugPanel()` | `ui.open('debug')`: the History tab of Workspace, with Diagnostics open |

Where the 0.12 tabs went:

| 0.12 panel and tab | Now |
| --- | --- |
| Scene: Appearance | Scene & effects: Scene and Rendering; node and edge scale in Mapping & style: Nodes and Edges |
| Scene: Labels | Mapping & style: Labels |
| Scene: Advanced | Scene & effects: Rendering |
| Data: Network (open, save) | Workspace: Import; Export: Network; the save state in the rail |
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

The names of the design preview are accepted wherever a panel id is (`explore`, `style`, `motion`, `output`, `home`, `documents`, `debug`), and 0.12 names that are now panel or section ids (`scene`, `data`, `layout`, `legends`, `camera`, `filters`) work as they are.

## State helpers and controls

| 0.12 | New |
| --- | --- |
| `UIAttribute`, `bindHeliosAccessor` | A settings key. Every control takes `key`; `<helios-setting key="…">` is a whole row. The mark, the reset and saving come with the key. |
| `ui:binding-change`, `Helios.UI_BINDINGS` | The new library follows `helios.states`; listen with `helios.states` or `ui.settings.subscribe(key, callback)`. |
| `TabbedPanel` | `<helios-tab-bar>`, or a panel with `tabs` |
| `PanelStack` | `<helios-disclosure>` elements |
| `LogSliderControls`, `createSliderRow`, `SuggestedSliderControls` | `<helios-value-control scale="log">`; `softMin`/`softMax` for the suggested range |
| `TwoHandleRange` | `<helios-interval>` |
| `createToggleControl`, `createSegmentedToggleControl`, `createSelectControl` | `<helios-switch>` (with `on-label` and `off-label` for the On and Off text), `<helios-mode-switch>`, `<helios-select>` |
| `createAlignedRowEl` | `<helios-setting-row>` |
| `createDirtyIndicator`, `createPanelSchemaIndicator` | `<helios-setting-mark>` |
| `createTooltipManager` | `hint` on any control, `<helios-tooltip>` |
| `ColormapPickerControl` | `<helios-palette-picker>` |
| `createLightDirectionControl` | `<helios-direction-globe>` |
| `defineHeliosWebComponents(document)` | `defineHeliosUI()` |
| `ensureDefaultStyles(document)` | `adoptStyles(document)`; components adopt their styles by themselves |
| `normalizePanelSchema`, `panelSchemaKeys`, `panelSchemaSectionKeys`, `panelSchemaStatus`, `panelSchemaSectionStatus`, `resolvePanelItemLabel`, `humanizeControlLabel` | Kept, exported from `helios-web/ui` |
| `createFpsThrottle` | Kept, exported from `helios-web/ui` |

A 0.12 schema draws in `<helios-settings-view>`: its items' `inputMin`, `inputMax` and `suggested` are read as `min`, `max` and the slider range.

## The `helios-panel` element

The new `<helios-panel>` keeps the attributes `heading`, `dock`, `panel-id` and `panel-icon` and the property `collapsed`. Its content is drawn by a registered panel (`view`), or set with `setContent(element)`. In a page that also defines the 0.12 element, the new class is registered as `helios-panel-2`.

## Class names, tokens and quick controls

The `--helios-ui-*` tokens of 0.12 keep their names; some have new default values (radius, font size, label column). Set them back with CSS if you need the old look.

The canvas toolbar replaces the quick controls. It keeps the class `helios-quick-controls` with `data-theme`, and `data-helios-quick-control="{name}"` on each built-in tool, and `--helios-quick-size` sizes its tools. The engine's `quickControls` option still describes it.

Other 0.12 class names (`.helios-ui-subpanel*`, `.helios-ui-tab*`, `.helios-ui-dock*`, …) are not on the new markup: move such styles to tokens.

## Responsive modes

The three 0.12 modes become two layout modes, decided from the size of the workspace:

| 0.12 | New |
| --- | --- |
| Full (`desktop`) | `desktop` |
| Mid (`compact`) | `desktop` with `data-narrow`: both docks stay, narrower |
| Mobile (`fullscreen`) | `phone`: one panel at a time in a bottom sheet, the rail as a strip |

## What changes on purpose

- `preset: 'studio'` shows a navigation rail and one open panel in place of eight open panels.
- Panels dock on four sides; the corner docks are gone (a corner is its side). One divider per dock replaces the width handle on every panel.
- Switches have no On and Off text.
- The setting mark shows that a key differs from its default, and resets it.
- The quick controls are the canvas toolbar: joined tools in one frame, the area tools named "Lasso" and "Rectangle", links in a menu under the corner.
- On a phone, panels open one at a time in a bottom sheet.
- Errors are shown as notices over the canvas, not only in the console.
- The Data panel is three panels: Network data, Export and Workspace.

## Not in this build yet

These parts of the deprecated layer are planned for 0.13 and are not implemented in this build. Until they are, 0.12 code that uses them keeps working only through the 0.12 interface of `helios-web`.

- **Engine option.** `new Helios(network, { ui: true })` and `ui: { … }` without `preset` still create the 0.12 interface, not the `studio` preset; `ui.panels` with 0.12 names is not mapped to the new panels.
- **The `classic` arrangement** (the 0.12 standard set in the docks) is not registered.
- **Exports of `helios-web/ui`.** Not exported: `UIAttribute`, `TabbedPanel`, `PanelStack`, `LogSliderControls`, `TwoHandleRange`, `createTooltipManager`, `defineHeliosWebComponents`, `ensureDefaultStyles`, the seven `*_PANEL_SCHEMA` constants, `createPanelSchemaIndicator`, a `PanelId` constant, `createDefaultUIState` in the new shape. `helios-web` still exports the 0.12 versions, and its `HeliosUI` is the 0.12 class without a deprecation notice.
- **Options.** `styles: false`, `labelColumn`, `persistenceIndicators: false` (as `marks: false`) and `interface` are not applied (each logs one warning). The engine option `debug` does not add a `debug` capability.
- **Members of `HeliosUI`.** Not on the new class: `styles`, `persistenceIndicators`, `panelManager`, `interfaceBehavior`, `serializeState()`, `restoreState()`, `getViewportWidth()`, `applyInterfaceBehaviorState()`, `registerStateControl()`, `writeStateControl()`, `createStateIndicator()`, `bindHeliosAccessor()`, `bindBehaviorAccessor()`, `createTabbedPanel()`.
- **Panel factories.** None of `createDemoPanel`, `createMappersPanel`, `createLayoutPanel`, `createLegendsPanel`, `createCameraPanel`, `createSelectionPanel`, `createInspectorPanel`, `createFilterPanel`, `createMetricsPanel`, `createDebugPanel` exists on the new class, nor their options (`includeDataPanel`, `showNetworkFileActions`, `showDistributions`, `defaultNodeChannel`, `editable`, …), nor the rule that a factory returns the same object on a second call. The preset guess counts `createPanel` only.
- **0.12 panel names.** `demo`, `mappers`, `filter`, `selection`, `inspector` and `metrics` are not mapped; `data` does not make `export` and `workspace` available; no notice is logged for a 0.12 name. `data-panel-id` holds the 0.12 id only for panels made with `createPanel`.
- **`createPanel`.** `persistencePath` and `panelSchema` (the scope of the header mark) are not applied. The options `onHeaderPointerDown`, `dockThreshold` and `getContainerRect` are not read.
- **`helios-panel`.** The property `bodyEl` is not there; the standalone 0.12 example (a `div.helios-ui` with `data-theme` around a `helios-panel`) is not supported as such.
- **State helpers.** `UIAttribute` and its statics, `bindHeliosAccessor` returning a `UIAttribute` over the state key, `Store`.
- **Source paths.** The 0.12 files under `src/ui/controls/`, `src/ui/panels/`, `src/ui/state/`, `src/ui/web-components/`, `src/ui/style/` and `src/ui/utils/` are still the 0.12 implementations, not re-exports backed by the new components.
- **Class names.** `.helios-ui` with `data-theme` on the workspace and on each scope, `.helios-ui-panel` with `data-panel-id`, `.helios-ui-panel__header`, `__title`, `__actions`, `__body`, `.helios-ui-row`, `.helios-ui-label`, `.helios-ui-label__title`, `.helios-ui-button`, `.helios-ui-select`, `.helios-ui-number`, `.helios-ui-text`, `.helios-ui-dialog` and its parts are not written. (The quick controls names are.)
- **Saved state and sessions.** `serializeState()` returning `{ theme, arrangement, interface }` on the interface; reading the 0.12 `uiState` session payload and `createDefaultUIState()`; opening a session or a portable file written by 0.12 with its panels in the same docks (not verified in this build); the resume prompt as a notice with "Resume"; mapping of `InterfaceBehavior` modes through `applyInterfaceBehaviorState`; the `ui.responsive.*` keys.
- **Old token defaults.** The snippet of the five tokens that restore the 0.12 look is not written.
