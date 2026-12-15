# Components

Every element of the library is a custom element without shadow DOM, styled by theme tokens, with its tag as a class (`.helios-switch`). The class of an element extends `HeliosElement`; every class is exported from `helios-web/ui` and every concrete class is listed in `HELIOS_UI_ELEMENTS`.

Conventions that hold for every element:

- Properties are set as JavaScript properties; the scalar ones (strings, numbers, booleans) also have an attribute in kebab case (`soft-max`, `read-only`).
- Events bubble. A control dispatches `input` and `change` with `detail.value`; other components dispatch `helios-…` events. An event reports what the user did: setting a property from code dispatches nothing.
- An element that needs services (a settings store, the Helios instance, a theme, the overlay layer for its popups) asks the nearest `<helios-scope>` or `<helios-workspace>` around it. See [Extending](extending.md#the-context-protocol).
- Visible text comes from the strings catalogue; see [Themes and styling](themes.md#strings).

## Define only what you use

`defineHeliosUI()` defines every element and registers the built-in controls, components, tools, arrangements, presets, analysis methods, mapping methods and generators in the default registry. For a small bundle, define single classes instead; what you do not import is left out of the bundle.

```js
import { defineElement, HeliosSwitch, HeliosScope, MemorySettings } from 'helios-web/ui';

defineElement(HeliosScope);
defineElement(HeliosSwitch);
const scope = document.querySelector('helios-scope');
scope.settings = new MemorySettings({ 'demo.on': { type: 'boolean', default: true, ui: { label: 'On' } } });
```

`defineHeliosUI({ only: [HeliosSwitch, 'helios-slider'] })` defines a list. A page that defines single classes and wants a `<helios-setting>` row to find every control kind, or a mark to find its menu, also calls `registerBuiltins()`. A component that the library creates itself is defined at that moment. When another copy of the library already took a tag, the class is registered with a suffix (`helios-switch-2`) and one warning is logged; `definedTagOf(Class)` gives the tag in use.

## Sizes and touch

Sizes come from tokens (`--helios-ui-control-height`, `--helios-ui-row-height`, `--helios-ui-tool-size`, …). Two attributes change them for everything inside an element:

- `data-touch`: larger controls and touch targets. The workspace sets it for a coarse pointer and in the phone layout; outside a workspace a coarse pointer has the same effect.
- `data-density="compact"`: smaller rows and controls.

## Scopes

| Tag | Class | Purpose |
| --- | --- | --- |
| `<helios-scope>` | `HeliosScope` | Gives the elements inside it a Helios instance, a settings store, a theme, strings, a registry, capabilities, commands, shortcuts, documents and files. Draws nothing. Properties `helios`, `settings`, `theme`, `strings`, `registry`, `capabilities`, `shortcuts`, `commands`, `documents`, `files`. |
| `<helios-workspace>` | `HeliosWorkspace` | The root of a workspace: everything a scope gives, plus the docks, the rail, the toolbar and the arrangement. `HeliosUI` makes one; see [The workspace](workspace.md). |

## Controls

All controls extend `HeliosControl` and share `value`, `key`, `label`, `hint`, `disabled`, `readOnly`, `busy`, `defaultValue`, `throttle`, the methods `reset()` and `focus()`, the read-only `status` (`'default'` or `'changed'`) and `bound`, and the events `input`, `change` and `helios-status`.

| Tag | Class | Purpose | Main properties |
| --- | --- | --- | --- |
| `<helios-button>` | `HeliosButton` | A button; can run a command. Fires `helios-press` (`{ pressed }`) and `click`. | `label`, `icon`, `variant` (`default`, `primary`, `quiet`, `danger`, `row`), `caption`, `pressed`, `busy`, `command` |
| `<helios-icon-button>` | `HeliosIconButton` | A button with an icon and a tooltip. | `icon`, `label`, `hint`, `text`, `size` (`header`, `tool`, `rail`, `control`), `expanded` |
| `<helios-switch>` | `HeliosSwitch` | On or off. | `value`, `onLabel`, `offLabel` |
| `<helios-mode-switch>` | `HeliosModeSwitch` | A choice between two named modes. | `options`, `value` |
| `<helios-segmented>` | `HeliosSegmented` | A choice among a few options, all in view. | `options`, `value` |
| `<helios-select>` | `HeliosSelect` | A choice from a list. | `options`, `value`, `placeholder`, `compact` |
| `<helios-slider>` | `HeliosSlider` | A slider. | `value`, `min`, `max`, `step`, `scale` (`linear`, `log`), `unit`, `integer`, `orientation` |
| `<helios-number-field>` | `HeliosNumberField` | A number with arrow-key steps. | `value`, `min`, `max`, `step`, `integer`, `unit`, `digits`, `decimals`, `optional`, `placeholder` |
| `<helios-value-control>` | `HeliosValueControl` | A slider beside a number field: the field takes any value within `min`/`max`, the slider covers `softMin`/`softMax`. | `value`, `min`, `max`, `softMin`, `softMax`, `step`, `scale`, `unit`, `digits`, `slider` |
| `<helios-interval>` | `HeliosInterval` | Two numbers that bound a range, with a two-handle slider. | `value` (`[low, high]`), `min`, `max`, `softMin`, `softMax`, `step`, `scale`, `allowReverse`, `minKey`, `maxKey` |
| `<helios-text-field>` | `HeliosTextField` | A line, or lines, of text. | `value`, `placeholder`, `commitOn` (`change`, `input`), `multiline`, `pattern` |
| `<helios-search-field>` | `HeliosSearchField` | A search box that commits after a pause. | `value`, `delay`, `count` |
| `<helios-color-field>` | `HeliosColorField` | A colour, with an optional opacity. | `value`, `format`, `alpha`, `hideAlpha`, `swatches` |
| `<helios-check-list>` | `HeliosCheckList` | Several choices from a list, with "All"; optionally a count at the end of each row, and a line "N of M selected" (a polite live region) with the buttons All and None. | `options`, `value` (an array), `min`, `max`, `allLabel`, `counts` (a number per option, in option order; `null` for none), `summary` |
| `<helios-vector-field>` | `HeliosVectorField` | A vector of numbers. | `value`, `size`, `labels`, `min`, `max`, `step`, `normalized` |

`options` is a list of values, of `[value, label]` pairs, or of `{ value, label }` objects.

```html
<helios-value-control label="Size" min="0" max="100" soft-min="0" soft-max="4" step="0.1" value="1"></helios-value-control>
<helios-segmented id="shape"></helios-segmented>
```

```js
const shape = document.querySelector('#shape');
shape.options = [['circle', 'Circle'], ['square', 'Square'], ['diamond', 'Diamond']];
shape.value = 'circle';
shape.addEventListener('change', (event) => console.log(event.detail.value, event.detail.previous));
```

## Editors

Composite controls for one kind of value. They extend `HeliosControl` (the first two) or `HeliosElement`.

| Tag | Class | Purpose | Main properties and events |
| --- | --- | --- | --- |
| `<helios-palette-picker>` | `HeliosPalettePicker` | Chooses a colour palette from the registered ones, with search. | `value`, `kind` (`any`, `sequential`, `diverging`, `categorical`), `discrete`, `choices`; `helios-toggle` |
| `<helios-direction-globe>` | `HeliosDirectionGlobe` | A direction in space, aimed on a globe or typed as components or angles. | `value` (`[x, y, z]`), `mode` (`light`, `axis`), `representation`, `basis`; `helios-representation` |
| `<helios-layout-monitor>` | `HeliosLayoutMonitor` | The state of a layout (running, paused) with run and reheat buttons and a trace. | `layout`, `quantity` |
| `<helios-channel-editor>` | `HeliosChannelEditor` | Edits how an attribute drives one visual channel (colour, size, …). | `scope`, `channel`, `attribute`, `internal` (include underscore-prefixed sources), `methods`; `helios-draft-change`, `helios-apply`, `helios-select` |
| `<helios-assignment-table>` | `HeliosAssignmentTable` | A value per category, or per range of a number. | `mode`, `entries`, `values`, `bounds`, `palette`, `kind`; `helios-change` |
| `<helios-mapping-board>` | `HeliosMappingBoard` | Two columns joined by cables. The eye beside search reveals Index and hidden fields on network boards. | `scope`, `channels`, `sources`, `connections`, `selected`, `markKeys` (the keys a setting mark after the heading of the visuals covers); `helios-connect`, `helios-disconnect`, `helios-select`, `helios-preview` |

The palette picker offers the palettes of `registry.palettes`. A host that makes its own `HeliosUI` registers the engine's colour maps with `registerPalettes(colormaps, ui.registry)`; the engine does this for an interface it creates.

## Settings

| Tag | Class | Purpose | Main properties and events |
| --- | --- | --- | --- |
| `<helios-setting>` | `HeliosSetting` | One setting as a row: label, control and mark from the entry of its key. | `key`, `control`, `when`, `props`, `label`, `hint`, `layout` |
| `<helios-setting-row>` | `HeliosSettingRow` | A label beside any control. | `label`, `hint`, `layout` (`columns`, `spread`, `stacked`, `bare`) |
| `<helios-setting-group>` | `HeliosSettingGroup` | Rows under a heading; a section; a switch in the heading. | `heading`, `label`, `groupId`, `section`, `toggleKey`, `headingHidden`; `helios-section-detach` |
| `<helios-setting-mark>` | `HeliosSettingMark` | The dot that shows a changed setting; a press opens a menu that resets it. | `key`, `scope`, `keys`, `name`, `restore()`; `helios-before-reset`, `helios-reset` |
| `<helios-disclosure>` | `HeliosDisclosure` | A line that opens to show less-used settings. | `heading`, `open`, `name`; `helios-toggle` |
| `<helios-setting-note>` | `HeliosSettingNote` | A line of muted text. | `text` |
| `<helios-settings-view>` | `HeliosSettingsView` | Groups and rows drawn from a schema. | `schema`, `tab`, `renderers` |

See [Settings and state](settings-and-state.md).

## Surfaces

| Tag | Class | Purpose | Main properties and events |
| --- | --- | --- | --- |
| `<helios-panel>` | `HeliosPanel` | A panel: header with title, tabs and actions, and a scrolling body drawn by a registered panel or a view. | `view`, `section`, `tab`, `params`, `collapsed`, `collapsible`, `closable`, `pinnable`, `pinned`, `header`, `heading`, `icon`, `material`, `width`; `helios-tab-change`, `helios-collapse-change`, `helios-pin-change`, `helios-state-change`, `helios-close` |
| `<helios-panel-header>` | `HeliosPanelHeader` | The header of a panel, usable alone. | `heading`, `icon`, `tabs`, `tab`, `actions`, `mode`; `helios-action`, `helios-change`, `helios-header-layout` |
| `<helios-scroll-area>` | `HeliosScrollArea` | A scrolling region with hints at the edges that have more content. | `axes` (`y`, `x`, `both`), `gutter`, `scan`, `chain` |
| `<helios-columns>` | `HeliosColumns` | Flows its children into as many columns as fit. | `columnMin`, `maxColumns`; `helios-columns-change` |

`HeliosSurface` is the abstract class of the panel, the dialog, the window, the sheet and the popover: `heading`, `icon`, `material` (`auto`, `glass`, `solid`), `open()`, `close(reason)`, and the events `helios-open`, `helios-before-close` (cancelable) and `helios-close`.

## Windows and overlays

Popups lie in the overlay layer of their scope, above its panels, with its theme. A `<helios-workspace>` has one over itself; a `<helios-scope>` has one over the page.

| Tag | Class | Purpose | Main properties, methods and events |
| --- | --- | --- | --- |
| `<helios-dialog>` | `HeliosDialog` | A modal dialog. | `actions`, `dismissible`, `width`, `closed` (a promise); static `open`, `confirm`, `prompt` |
| `<helios-window>` | `HeliosWindow` | A window that floats, moves and resizes. | `x`, `y`, `width`, `height`, `movable`, `resizable`, `closable`; static `open(scope, content, options)`; `helios-window-move`, `helios-window-resize` |
| `<helios-sheet>` | `HeliosSheet` | The bottom sheet of the phone layout: peek, half, tall or a dragged height. | `size`, `height`, `panel`, `beside`; `helios-sheet-resize` |
| `<helios-popover>` | `HeliosPopover` | Content placed against an anchor; closes on a press outside and on Escape. | `anchor`, `placement`, `offset`, `dismissal`, `matchWidth`; static `open(anchor, content, options)` |
| `<helios-menu>` | `HeliosMenu` | A menu of items, radio items, check boxes, links and submenus. | `items`, `label`; static `open(anchor, items, options)`, where `items` is a list of item specifications or, as for a popover, content whose `<helios-menu-item>` elements are the items; `helios-select` |
| `<helios-menu-item>` | `HeliosMenuItem` | One item of a menu. | `itemId`, `label`, `icon`, `hint`, `type`, `checked`, `disabled`, `href` |
| `<helios-drawer>` | `HeliosDrawer` | A popover list that opens from a trigger, above it on a phone. | `trigger`, `side`; `helios-before-open` |
| `<helios-tooltip>` | `HeliosTooltip` | Gives another element a tooltip, from markup. | `anchor`, `text`, `kind` (`hint`, `name`), `placement`, `disabled` |
| `<helios-notice>` | `HeliosNotice` | One line that reports what happened, with an optional action. With `duration: 0` it stays and has a button "Dismiss". | `text`, `kind`, `action`, `duration`; static `show(scope, message, options)` |

`WindowManager`, `NoticeService`, `OverlayLayer`, `PopoverStack` and `TooltipService` are the services behind them.

```js
import { HeliosDialog, HeliosWindow, HeliosPopover, HeliosNotice } from 'helios-web/ui';

const ok = await HeliosDialog.confirm(button, { heading: 'Restore defaults', message: 'Restore 12 settings?', confirmLabel: 'Restore' });

const notes = document.createElement('p');
notes.textContent = 'Any content.';
const win = HeliosWindow.open(button, notes, { heading: 'Notes', x: 40, y: 60, width: 300 });

const form = document.createElement('div');
const popover = HeliosPopover.open(button, form, { placement: 'bottom-end' });
popover.addEventListener('helios-close', () => console.log('closed'));

HeliosNotice.show(button, 'Copied', { kind: 'success', duration: 2000 });
```

The first argument is any element of the scope the popup belongs to. A window or popover written in your markup moves to the overlay layer while it is open; a framework that owns the node it rendered should use the static `open` methods instead.

```html
<button id="fit">Fit</button>
<helios-tooltip anchor="fit" kind="name">Fit network</helios-tooltip>
```

A tooltip that is shown follows its anchor: when its text changes (the `text` of the element, the attribute `data-helios-tooltip`, the `label` of an icon button, the `hint` of a control) the shown text is replaced in place, and when there is no text any more it closes. Code that attaches a tooltip with a `text` function of its own names the attributes the function reads (`attributes: ['aria-label']`), or calls `tooltips.refresh(element)` when the text changed.

## Bars

`HeliosBar` is the abstract class of the bars: `orientation`, `label`, `overflow` (`none`, `wrap`, `scroll`, `menu`), one tab stop with arrow keys between items, and a "More" menu for items that do not fit.

| Tag | Class | Purpose | Main properties and events |
| --- | --- | --- | --- |
| `<helios-tab-bar>` | `HeliosTabBar` | Tabs that turn into icons, then scroll, when they do not fit. | `tabs`, `value`, `display` (`auto`, `labels`, `icons`); `helios-change` |
| `<helios-toolbar>` | `HeliosToolbar` | Buttons of registered tools, by group or id. | `tools` (groups, in order), `toolIds`, `content` (tool specs given directly), `size`, `material`, `options`; `helios-tool-run` |
| `<helios-canvas-toolbar>` | `HeliosCanvasToolbar` | The toolbar over the graph. | `rowTools`, `columnTools`, `corner`, `chip`, `zoomFactor`, `reserveLegendSpace`; `helios-inspect` |
| `<helios-status-bar>` | `HeliosStatusBar` | Counts, selection, layout state and the save button. The counts and the selection are one polite live region. | `content` (`counts`, `selection`, `save`, `layout`, or item specs), `saveFace`, `compact` (the facts are not drawn and are still announced: for a place with room for the save button alone) |
| `<helios-navigation-rail>` | `HeliosNavigationRail` | The launcher of panels. | `brand`, `panelFilter`, `actions`, `showStatus`, `orientation`; `helios-rail-select` |

## Docks

The workspace builds these for its frame; a host rarely writes them. `<helios-dock>` (`HeliosDock`, a side column), `<helios-dock-row>` (`HeliosDockRow`, the top or bottom row), `<helios-dock-resizer>` (`HeliosDockResizer`, a divider), `<helios-row-ends>` (`HeliosRowEnds`, the corner choice of a row), `<helios-dock-guide>` (`HeliosDockGuide`, the drop guide shown while a panel is dragged) and `<helios-dock-choices>` (`HeliosDockChoices`, the place buttons of the arrange dialog). `arrangePanel(options)` and `arrangeWorkspace(options)` build the content of the two arrange dialogs, for a dialog of your own.

## Data

| Tag | Class | Purpose | Main properties and events |
| --- | --- | --- | --- |
| `<helios-data-table>` | `HeliosDataTable` | A table of any number of rows: only the rows in view are drawn. | `source`, `scope`, `columns`, `searchable`, `selectedOnly`, `query`, `fill`; `helios-row-activate`, `helios-column-activate`, `helios-query-change` |
| `<helios-inspector-grid>` | `HeliosInspectorGrid` | The attribute values of some elements, editable together. A value shared by every element is shown, otherwise "Multiple values"; an editable vector has a text field per component (`<attribute> 1`, `<attribute> 2`…), each with its own "Multiple values", and writing one component keeps each element's other components. When the one element shown leaves the network, its status line says "The inspected element was removed." | `scope`, `ids`, `editable`; `helios-edit` (with `component` for a vector's component), `helios-edit-error`, `helios-attribute-activate` |
| `<helios-attribute-picker>` | `HeliosAttributePicker` | A select of the attributes of the network. | `scope`, `accept`, `extra`, `internal`, `key` |
| `<helios-attribute-list>` | `HeliosAttributeList` | The attributes with their types and samples. | `scope`, `active`, `key`; `helios-attribute-change` |
| `<helios-rule-builder>` | `HeliosRuleBuilder` | Builds a rule over one attribute (range, categories, text, query). | `scope`, `keyPrefix`, `histogram`, `attribute`, `stacked`; `helios-rule-change` |
| `<helios-rule-list>` | `HeliosRuleList` | The rules of a scope, one bordered card per rule, with a list that adds one and a text while there is none. The Filters and Selection tabs use it. | `scope`, `keyPrefix`, `addLabel`, `emptyText`, `histogram`; `rules`, `addRule`, `removeRule`, `clearRules`, `setRules`; `helios-rules-change` |

Inside a scope with a Helios instance a table shows the nodes or the edges by itself (`scope="node"`). Give it another source with `source`: a `NetworkTableSource`, or any object with `columns`, `count`, `read(ordinals, write)` and `subscribe`.

The rows of a `NetworkTableSource` are in the order of their ids. They do not follow the order the network is drawn in, which changes when an element is selected, highlighted or under the pointer. After elements were removed from a large network the table says "Searching…" for a moment while the source goes through the ids once.

A table whose source can select rows (`isSelected`, `select`) is a `grid` to assistive technology: the arrow keys move the focus from row to row, Space selects the row that has the focus, and that row says "selected" itself. A table whose source cannot select stays a `table`, with the focus on the button of a row's id.

```js
import { NetworkTableSource } from 'helios-web/ui';

const table = document.createElement('helios-data-table');
table.source = new NetworkTableSource(helios, { scope: 'edge', columns: ['weight'] });

const papers = [{ id: 1, title: 'A' }, { id: 2, title: 'B' }];
const list = document.createElement('helios-data-table');
list.source = {
  columns: [{ id: 'id', label: 'ID', width: 52, kind: 'id' }, { id: 'title', label: 'Title' }],
  count: papers.length,
  read: (ordinals, write) => ordinals.forEach((i) => write(i, papers[i].id, [papers[i].title])),
  subscribe: () => () => {},
};
```

## Charts

| Tag | Class | Purpose | Main properties |
| --- | --- | --- | --- |
| `<helios-histogram>` | `HeliosHistogram` | Bars of a distribution. | `summary` (from `distribution(values)`), `caption`, `unit`, `compact` |
| `<helios-profile-chart>` | `HeliosProfileChart` | A line of values along an axis. | `series`, `xMax`, `xLabel`, `caption` |
| `<helios-community-chart>` | `HeliosCommunityChart` | The sizes of the largest groups. | `summary` (from `summarizeCommunities`), `limit` |
| `<helios-stat-list>` | `HeliosStatList` | Labelled numbers. | `items` |
| `<helios-trace>` | `HeliosTrace` | A small live line of one quantity over time. | `read`, `length`, `sampleMs`, `scale`, `min`, `max`, `format`, `paused` |

```js
import { distribution } from 'helios-web/ui';

const histogram = document.createElement('helios-histogram');
histogram.summary = distribution([1, 2, 2, 3, 5, 8]);
histogram.caption = 'Degree';
```

`renderDistribution`, `renderDimension` and `renderCommunities` draw the results of the analysis methods; `simpleTable` draws a plain table.

## Views and documents

The built-in panels are elements too: `<helios-workspace-view>`, `<helios-data-view>`, `<helios-inspect-view>`, `<helios-analyze-view>`, `<helios-mapping-view>`, `<helios-layout-view>`, `<helios-scene-view>` and `<helios-export-view>`, all subclasses of `HeliosView`. In a scope, with a `tab` attribute, one draws its tab without a panel; see [Panels and views](panels-and-views.md).

`<helios-document-list>` (`HeliosDocumentList`) and `<helios-document-switch>` (`HeliosDocumentSwitch`) show the documents of a workspace; see [Documents](documents.md).
