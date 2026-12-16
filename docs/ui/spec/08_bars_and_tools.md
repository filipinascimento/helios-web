# Bars and tools

This file specifies the bars of the workspace and what goes in them: the abstract bar, the generic toolbar, tools and how one becomes a button, the built-in tools, the canvas toolbar with its dimension button, links corner and selection chip, the navigation rail and its phone strip, the status bar, and commands with their shortcuts.

Read [00_conventions.md](00_conventions.md), [01_architecture.md](01_architecture.md) (sections 8, 11 and 14) and [03_controls.md](03_controls.md) (sections 2 and 3) first. The tab bar is also a bar; it is specified with the panel it belongs to, in [05_panels.md](05_panels.md#4-heliostabbar).

- **Mockup:** [`canvas-tools.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/canvas-tools.js); the rail's markup at [`index.html` 23 to 62](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/index.html#L23-L62); `setNavExpanded`, `stats`, `saveIndicator` and `renderNavigation` in [`studio.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L133-L171); toolbar styles at [`studio.css` 716 to 750](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L716-L750) and [`instruments.css` 37 to 49](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/instruments.css#L37-L49); rail styles at [`studio.css` 507 to 522](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L507-L522) and [`instruments.css` 9 to 17](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/instruments.css#L9-L17).
- **Current:** the quick controls built inside the core ([`Helios.js` 12445 to 12990](https://github.com/filipinascimento/helios-web/blob/489f14a/src/Helios.js#L12445), option `quickControls`, defaults at [1346 to 1359](https://github.com/filipinascimento/helios-web/blob/489f14a/src/Helios.js#L1346-L1359)); the edit tools of [`src/editing/toolbarEditor.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/editing/toolbarEditor.js); tests `tests/quick-controls.test.js`, `tests/quick-controls-layout.spec.js`, `tests/tool-navigation.spec.js`, `tests/toolbarEditor.test.js`.
- **Pictures:** [`component-canvas-toolbar`](reference/images/component-canvas-toolbar.png), [`component-canvas-toolbar-dimension`](reference/images/component-canvas-toolbar-dimension.png), [`component-canvas-toolbar-links`](reference/images/component-canvas-toolbar-links.png), [`shell-default`](reference/images/shell-default.png) (collapsed rail), [`shell-rail-expanded`](reference/images/shell-rail-expanded.png), [`shell-phone-closed`](reference/images/shell-phone-closed.png) (the strip).

## Contents

| # | Part | Tag or file | Replaces in 0.12 |
| --- | --- | --- | --- |
| 1 | [`HeliosBar`](#1-heliosbar) | abstract, `bars/HeliosBar.js` | |
| 2 | [`HeliosToolbar`](#2-heliostoolbar) | `helios-toolbar` | |
| 3 | [Tools](#3-tools) | registry collection `tools` | the fixed buttons of the quick controls |
| 4 | [Built-in tools](#4-built-in-tools) | `bars/builtinTools.js` | `autoFit`, `layout`, `zoom`, `areaSelection` and the edit tools |
| 5 | [`HeliosCanvasToolbar`](#5-helioscanvastoolbar) | `helios-canvas-toolbar` | `.helios-quick-controls` |
| 6 | [`HeliosNavigationRail`](#6-heliosnavigationrail) | `helios-navigation-rail` | panel navigation of the full screen mode |
| 7 | [`HeliosStatusBar`](#7-heliosstatusbar) | `helios-status-bar` | counts in the Data panel, sync status text |
| 8 | [Commands and shortcuts](#8-commands-and-shortcuts) | registry collection `commands`, `core/shortcuts.js` | |
| 9 | [Compatibility](#9-compatibility) | | |
| 10 | [Tests to port](#10-tests-to-port) | | |
| 11 | [Open questions](#11-open-questions) | | |

Files are in `src/ui/components/bars/`.

---

## 1. `HeliosBar`

Abstract · extends `HeliosElement` · `bars/HeliosBar.js`

A row or column of items that is one stop in the Tab order.

### Members

| Member | Kind | Type | Description |
| --- | --- | --- | --- |
| `orientation` | property, attribute | `'horizontal'` or `'vertical'` | The direction items flow in. Sets `aria-orientation`. |
| `label` | property, attribute | string | The accessible name of the bar |
| `overflow` | property, attribute | `'wrap'`, `'scroll'`, `'menu'` or `'none'` | What happens when the items do not fit (rule 3) |
| `items` | getter | element[] | The focusable items, in order |
| `itemSelector` | static | string | Which descendants are items. Default `'[data-bar-item]'`. |
| `focusItem(index or id)` | method | | Moves focus to an item |
| `renderItems()` | protected | | Subclasses build their items here. Called by `render()`. |

### Rules

1. **One tab stop.** `rovingFocus(this, { selector, orientation, wrap: false })` ([architecture 11](01_architecture.md#11-focus)). Tab enters the bar at the item that had focus last (the first one at start) and leaves it. Arrow keys along the orientation move between items; Home and End go to the first and last. Disabled items are skipped. Hidden items are not items.
2. **Role.** `toolbar` for `HeliosToolbar` and `HeliosCanvasToolbar`; `tablist` for `HeliosTabBar`; `navigation` for the rail (which contains a toolbar of panel buttons); `status` for the status bar, which has no focusable items of its own unless a host adds some.
3. **Overflow.**

   | Value | Behaviour | Used by |
   | --- | --- | --- |
   | `wrap` | items wrap to further lines | the edit row of the canvas toolbar |
   | `scroll` | the bar scrolls along its orientation with a hidden scrollbar and scroll hints ([05, section 5](05_panels.md#5-heliosscrollarea)) | the view column, the rail, the strip |
   | `menu` | items that do not fit move into a last item "More", which opens a menu of them ([06, section 7](06_windows_and_overlays.md#7-heliosmenu-and-heliosmenuitem)). **New** | `HeliosToolbar` in a host layout |
   | `none` | items shrink or are clipped by the host | |

   The items stand in a track (`.helios-bar__track`, `role="presentation"`), which is nothing to a reader: the items are the children of the bar in the accessibility tree. With `scroll` the track is the element that scrolls and has `tabindex="-1"`, so that a browser does not make it a tab stop of its own; it then stays in the tree between the bar and its items, as every element that scrolls or takes focus does. With the other values it has no `tabindex` and is not in the tree.
4. **Groups.** Items carry `data-group`. A bar draws a separator between groups (a 1 pixel line of `--helios-ui-border`, with role `separator`) when it shows more than one.
5. **Touch.** With a coarse pointer or in the phone layout every item is at least `--helios-ui-touch-target` in both directions.
6. **Tooltips.** An item without visible text gets its name as a tooltip through the tooltip service, never through the `title` attribute ([06, section 8](06_windows_and_overlays.md#8-heliostooltip)).

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| bars-bar-01 | `new HeliosBar()` throws a `TypeError`. | core-element-01 |
| bars-bar-02 | In each concrete bar exactly one item has `tabindex="0"`; arrow keys move it; Tab leaves the bar. | Keyboard walk over the toolbar, the canvas toolbar, the rail and the tab bar |
| bars-bar-03 | A disabled item is skipped by the arrow keys. | Browser test |
| bars-bar-04 | With `overflow="menu"` in a container too narrow for all items, the last item is "More" and its menu lists the hidden items in order. | Browser test at three widths |
| bars-bar-05 | No item of any bar has a `title` attribute. | DOM query |

---

## 2. `HeliosToolbar`

`<helios-toolbar>` · extends `HeliosBar` · `bars/HeliosToolbar.js`

A generic toolbar. It shows tools of the registry, or items a host gives it. The canvas toolbar is built from two of them.

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `tools` | `tools` | string or string[] | all | Which tool groups to show, in this order: `'edit'`, `'select'`, `'view'`, or a host's group |
| `toolIds` | | string[] | | Exact tool ids instead of groups |
| `content` | | `ToolSpec[]` | | Items given directly, not through the registry |
| `orientation`, `label`, `overflow` | | | `'horizontal'`, "Tools", `'wrap'` | From `HeliosBar` |
| `size` | `size` | `'tool'` or `'compact'` | `'tool'` | `tool`: buttons of `--helios-ui-tool-size` (35 pixels; 39 on touch). `compact`: 28 pixels, for a host's header. |
| `material` | `material` | `'auto'`, `'glass'`, `'solid'`, `'none'` | `'none'` | The frame around the buttons. `auto` follows the scope's surface ([themes 7](02_themes_and_tokens.md#7-surface-material)). |
| `reverse` | `reverse` | boolean | `false` | Lays items out from the end, so the first item is nearest the end. The edit row uses it: the pointer is beside the corner. |

### Behaviour

1. The toolbar subscribes to `registry.tools` and redraws when a tool is registered, replaced or removed. Buttons of tools that did not change keep their elements.
2. A tool whose `requires` names a missing capability has no button ([architecture 8.3](01_architecture.md#83-capabilities)). When the capability appears (editing is enabled), the button appears.
3. With no Helios instance in the scope, tools whose functions need one are disabled; a tool given as `content` with a `run` that takes no argument still works.

### Example

```html
<helios-scope id="app">
  <helios-toolbar tools="view" label="View" overflow="menu"></helios-toolbar>
</helios-scope>
```

```js
const bar = ui.mountTools(document.querySelector('#tools'), { orientation: 'horizontal', groups: ['view'] });
bar.content = [{ id: 'lab.reset', icon: 'history', label: 'Reset view', run: () => helios.requestFrameNetwork() }];
```

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| bars-toolbar-01 | `tools="view"` shows the five view tools in the order of section 4. | Role query for names |
| bars-toolbar-02 | Registering a tool adds its button without replacing the other buttons' elements. | Element identity before and after |
| bars-toolbar-03 | A toolbar in a host's element, outside the workspace, runs the same tools on the same Helios instance. | extend-03 ([15](15_extending_and_reuse.md#14-checks)) |

---

## 3. Tools

A tool is an entry of the registry collection `tools`. A toolbar turns each entry into one button.

### `ToolSpec`

This is the complete interface. [Architecture 8.2](01_architecture.md#82-collections-and-their-entries) shows the same one.

```ts
type Dynamic<T> = T | ((helios: Helios | undefined) => T);

interface ToolSpec {
  id: string;                          // 'view.fit', 'lab.snapshot'
  group: 'edit' | 'select' | 'view' | string;
  label: Dynamic<string>;              // name and tooltip
  icon?: Dynamic<string>;              // icon name (architecture 14)
  text?: Dynamic<string>;              // a short text face instead of an icon: '2D'
  order?: number;                      // within the group; default: registration order
  requires?: string[];                 // capabilities
  visible?(helios): boolean;           // default true
  enabled?(helios): boolean;           // default true
  pressed?(helios): boolean;           // makes it a toggle
  exclusive?: string;                  // tools with one name are a set of which one is pressed
  busy?(helios): boolean;              // sets aria-busy
  run?(helios, event): void | Promise<void>;
  command?: string;                    // run and enabled come from this command (section 8)
  menu?(helios): MenuItemSpec[];       // opens a menu instead of running
  menuOrientation?: 'vertical' | 'horizontal';
  watch?: string[];                    // settings keys and Helios events that change any Dynamic value
  render?(context): HTMLElement;       // a custom item, for what a button cannot show
}
```

### From a spec to a button

| Spec | Element | Accessibility |
| --- | --- | --- |
| `run` only | `HeliosIconButton` ([03, section 3](03_controls.md#3-heliosiconbutton)) | `button`, name from `label` |
| `pressed` | the same, as a toggle | `aria-pressed` |
| `exclusive` | the same, as a toggle; pressing one releases the others of the set | `aria-pressed` on each. **Mockup:** [`canvas-tools.js` 98 to 104](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/canvas-tools.js#L98-L104) |
| `menu` | a button that opens a `HeliosMenu` | `aria-haspopup="menu"`, `aria-expanded`, `aria-controls` |
| `text` | a button with the text as its face: 12px, weight 650, letter spacing 0.02em | the name is `label`, not the text |
| `render` | the returned element, which must be focusable and carry `data-bar-item` | the element's own |

### Rules

1. **Refresh.** The button reads its dynamic values when it is created and again when a `watch` entry fires. An entry containing a colon is a Helios event (`'camera:change'`); any other is a settings key. The read is coalesced to once per frame. A tool with dynamic values and no `watch` is read on every change of the selection and of the layout state, and a development build warns once.
2. **Running.** A press calls `run(helios, event)`. While a returned promise is pending the button has `aria-busy="true"` and further presses are ignored. An error becomes an error notice ([06, section 9](06_windows_and_overlays.md#9-heliosnotice)).
3. **Changing icon and name.** When `icon` or `label` changes, the button's element stays; its icon and name are replaced. **Mockup:** the layout button, [lines 191 to 194](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/canvas-tools.js#L191-L194).
4. **Order.** Within a group: `order`, then registration order. Built-in tools use the orders 10, 20, 30 and so on, so a host can place a tool between two of them.
5. **Ids.** Built-in ids have the form `group.name`. A host's ids start with its own prefix (`lab.snapshot`). Registering a taken id throws unless replacing ([architecture 8.1](01_architecture.md#81-uiregistry)).
6. **Appearance.** A tool button is square, `--helios-ui-tool-size`, radius `--helios-ui-radius-control`, padding 6 pixels (7 on touch), transparent with a 1 pixel transparent border; hover `--helios-ui-hover`; pressed: background `--helios-ui-selected-bg`, border `--helios-ui-border-strong`, text `--helios-ui-fg-strong`. Icons are drawn with a stroke of 1.8. **Mockup:** [`instruments.css` 44 to 48](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/instruments.css#L44-L48); measured 35 by 35 on a desktop and 39 by 39 on a phone (`reference/metrics.json`).

### Example

```js
const key = 'behaviors.legends.enabled';
ui.tools.register({
  id: 'lab.legends',
  group: 'view',
  order: 25,                                   // after Fit (20), before Layout (30)
  icon: 'legends',
  label: (helios) => helios.states.get(key) ? 'Hide legends' : 'Show legends',
  pressed: (helios) => helios.states.get(key),
  run: (helios) => helios.states.set(key, !helios.states.get(key), { source: 'ui' }),
  watch: [key],
});
```

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| bars-tool-01 | Each row of the table "From a spec to a button" gives the stated role and attributes. | Unit test, one spec per row |
| bars-tool-02 | A tool with `watch: ['camera:change']` reads `pressed` after that event and not otherwise; several events in one frame cause one read. | Spy on `pressed` |
| bars-tool-03 | While `run` is pending the button is busy and a second press does not call `run`. | Browser test with a deferred promise |
| bars-tool-04 | A `run` that throws shows an error notice with the error's message and leaves the button usable. | Browser test |
| bars-tool-05 | A tool with `order: 25` in the group `view` is between Fit and the layout button. | DOM order |
| bars-tool-06 | The example above toggles the legends, and the Legends switch of the Mapping panel follows it and shows the mark of a change. | Browser test |

---

## 4. Built-in tools

`bars/builtinTools.js` registers these in the default registry. The orders are in the sequence shown.

| Id | Group | Name | Icon | Kind | What it does | Requires |
| --- | --- | --- | --- | --- | --- | --- |
| `edit.delete` | `edit` | Delete selection | `delete-selection` | button | Runs the command `selection.delete`. Visible only while something is selected. | `editing`, `selection` |
| `edit.add-node` | `edit` | Add node | `add-node` | exclusive `pointer` | `editor.setTool('add-node')` | `editing` |
| `edit.add-edge` | `edit` | Add edge | `add-edge` | exclusive `pointer` | `editor.setTool('add-edge')` | `editing` |
| `select.lasso` | `select` | Lasso | `lasso` | exclusive `pointer` | `selection.areaTool('lasso')` | `selection` |
| `select.rectangle` | `select` | Rectangle | `rectangle` | exclusive `pointer` | `selection.areaTool('rectangle')` | `selection` |
| `select.move` | `select` | Move nodes | `move-nodes` | exclusive `pointer` | `editor.setTool('move-nodes')`; the area tool is off | |
| `select.pointer` | `select` | Pointer | `pointer` | exclusive `pointer`, pressed at start | the area tool is off; `editor.setTool('pointer')` | |
| `view.dimension` | `view` | Dimension: 2D, or Dimension: 3D | text `2D` or `3D` | menu, horizontal | section 5.3 | |
| `view.fit` | `view` | Fit network | `fit` | toggle | Turns automatic fit on and frames the network at once; pressed while `camera.controls.autoFit` is true. Pressing it while on turns automatic fit off. | |
| `view.layout` | `view` | Pause layout, or Run layout | `pause` or `play` | button whose icon and name follow the layout state | `helios.stopLayout()` or `helios.startLayout()` | |
| `view.zoom-in` | `view` | Zoom in | `plus` | button | zoom by 1.25, and automatic fit off | |
| `view.zoom-out` | `view` | Zoom out | `minus` | button | zoom by 0.8, and automatic fit off | |

Notes:

1. **The pointer set.** Exactly one of the six `pointer` tools is pressed. Choosing an area tool sets the editor's tool to `pointer`, and choosing an editor tool turns the area tool off, so the canvas has one meaning for a drag. **Current:** `ToolbarEditor.setTool` accepts `pointer`, `add-node`, `add-edge`, `move-nodes` ([`toolbarEditor.js` 52 to 89](https://github.com/filipinascimento/helios-web/blob/489f14a/src/editing/toolbarEditor.js#L52-L89)); "optional area buttons share one active tool with the selection behavior" (`tests/quick-controls.test.js` line 337). **Mockup:** the area tools call `selection.areaTool` and the other buttons only show the pressed state ([lines 99 to 103](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/canvas-tools.js#L99-L103)); the library wires them to the editor as the current app does.
2. **Shift with the add tools.** While Shift is held, the two add tools show a minus badge in place of the plus and a click removes what it hits. The badge has one anchor, the lower right, in both states. **Mockup:** `editIcon`, [lines 22 to 30](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/canvas-tools.js#L22-L30). **Current:** `tests/quick-controls-layout.spec.js` line 78.
3. **Zoom.** In two dimensions the zoom and the pan are both multiplied by the factor, so the point at the centre stays there; in three the distance is divided by it. **Mockup:** `zoom`, [lines 174 to 179](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/canvas-tools.js#L174-L179). **Current:** "zoom buttons preserve the panned center even when the scale is clamped" (`tests/quick-controls.test.js` line 323). The factor is the option `zoomFactor` (1.25).
4. **Fit.** **Mockup:** [lines 165 to 168 and 190](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/canvas-tools.js#L165-L168). The mockup only turns automatic fit on; the current quick control toggles it (label "Toggle automatic fit"). The library keeps the toggle and the mockup's name.
5. **Watch lists.** `view.fit`: `camera.controls.autoFit`, `camera:change`. `view.layout`: `layout:state`. `view.dimension`: `mode:changed`. The pointer set: `editing:changed` and the selection behavior's `change`. **Mockup:** [lines 196 to 198](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/canvas-tools.js#L196-L198).
6. **Icons.** The path data moves from `canvas-tools.js` lines 4 to 39 into the icon registry under the names in the table (`fit`, `pause`, `play`, `plus`, `minus`, `pointer`, `move-nodes`, `lasso`, `rectangle`, `delete-selection`, `add-node`, `add-edge`, and the two Shift variants `remove-node`, `remove-edge`). The comment at line 3 says they match the current app's toolbar; the port keeps one copy.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| bars-builtin-01 | The registry holds the twelve tools of the table with these ids, groups and names. | Node test over the table |
| bars-builtin-02 | Exactly one tool of the pointer set is pressed at any time; choosing Lasso sets the area tool to `lasso` and the editor's tool to `pointer`; choosing Add node turns the area tool off. | Port of `tests/quick-controls.test.js` lines 337 to 369, extended to the edit tools |
| bars-builtin-03 | With editing disabled the three edit tools have no buttons; enabling editing shows Add node and Add edge; Delete selection appears only with a selection. | Port of the returned function of `mountCanvasTools`, lines 203 to 211 |
| bars-builtin-04 | Zoom in then zoom out returns to the same pose in two and in three dimensions; a panned centre stays in place. | Port of `tests/quick-controls.test.js` lines 296 to 336 |
| bars-builtin-05 | The layout button reads "Pause layout" while the layout runs and "Run layout" when it is stopped, and its element is the same one. | Browser test |
| bars-builtin-06 | With Shift held over the canvas, the add tools show the minus badge at the same place as the plus. | Port of `tests/quick-controls-layout.spec.js` lines 78 onwards |
| bars-builtin-07 | A two-finger zoom works with every tool chosen, and neither edits nor clears the selection. | `tests/tool-navigation.spec.js` line 60 keeps passing |

---

## 5. `HeliosCanvasToolbar`

`<helios-canvas-toolbar>` · extends `HeliosBar` · `bars/HeliosCanvasToolbar.js`

The toolbar over the graph: two arms that meet in a corner at the top right of the canvas area.

### 5.1 Anatomy

```
                                   edit row (wraps to the left)         corner
        ┌──────────────────────────────────────────────────────────────┬──────┐
        │ [del] [+node] [+edge] [lasso] [rect] [move] [pointer]        │ mark │  40 high (43 on touch)
        └──────────────────────────────────────────────────────────────┼──────┤
                                              [ Inspect 12 ]  chip     │  2D ◣│  view column
                                                                       │  fit │  (scrolls when the
                                                                       │ pause│   window is short)
                                                                       │   +  │
                                                                       │   −  │
                                                                       └──────┘
                                                                       40 wide (43 on touch)
```

| Part | Class | Content |
| --- | --- | --- |
| edit row | `__row` | a `HeliosToolbar` with `tools="edit select"`, `reverse`, `overflow="wrap"` |
| corner | `__corner` | the Helios mark; shows the list of links (5.4) |
| view column | `__column` | a `HeliosToolbar` with `tools="view"`, `orientation="vertical"`, `overflow="scroll"` |
| chip | `__chip` | the selection chip (5.5), under the row |

Measured values (**Mockup**, `reference/metrics.json` and the style rules cited above):

| Property | Desktop | Touch or phone |
| --- | --- | --- |
| bar thickness `--helios-ui-tool-corner` | 40 | 43 |
| tool button `--helios-ui-tool-size` | 35 by 35 (34 high in the row) | 39 by 39 |
| padding of the row and the column | 2 | 2 |
| gap between buttons | 0 | 0 |
| corner padding | 6 | 8 |
| position | top 8, right 8 plus the right dock's width | top 8, right 8 (5 and 5 in the shallow landscape layout) |
| radius | row `7px 0 0 7px`; corner `0 7px 0 0`; column `0 0 7px 7px` | same |
| gap between the row and the chip | 5 | 5 |

The three parts read as one L: the row has no border at its end, the corner none at its start and below, the column none above. Fill `--helios-ui-chrome`, border `--helios-ui-border-strong`; with the glass material they have the blur of a panel ([themes 7](02_themes_and_tokens.md#7-surface-material)). **Mockup:** `instruments.css` 38 to 42; `dock-surfaces.css` 59 to 70.

### 5.2 Layout rules

1. **The two arms size independently**, and the toolbar's own box ignores the pointer, so the graph between the arms and under the empty corner of the grid stays interactive. **Mockup:** the comment at `studio.css` 716 and `pointer-events: none` at 725. **Current:** "quick tool rows wrap inside the canvas and leave the empty corner available" (`tests/quick-controls-layout.spec.js` line 3).
2. **Width.** The toolbar is at most the canvas area minus both side docks minus 28 pixels; in the phone layout at most the canvas area minus 16. When the row does not fit it wraps to more lines, growing down and to the left. **Mockup:** `studio.css` 721 and 732; `instruments.css` 77.
3. **Height.** The column is at most the height of the canvas area minus the corner and 16 pixels. When it does not fit it scrolls. **Mockup:** `studio.css` 722 and 733; `workspace.css` 119.
4. **Beside the docks.** The toolbar's right edge follows the right dock's width ([07, section 10](07_docks_and_arrangement.md#10-what-the-engine-is-told), rule 2). **Current:** "quick controls stay inside the graph viewport when a right dock is active" (`tests/quick-controls.test.js` line 257).
5. **Legends keep clear.** The width of the column plus 8 pixels is part of the right inset given to the engine, so legends and labels are not drawn under it. **Current:** the option `reserveLegendSpace` and "quick controls render by default and reserve right-side legend space" (line 235).
6. **Empty workspace.** With no network open the toolbar is hidden. **Mockup:** `workspace.css` 23.
7. **Stacking.** `--helios-ui-z-toolbar`, above the docks' seams and below the rail and windows.

### 5.3 The dimension button

The first item of the view column. Its face is the current dimension, `2D` or `3D`, with a small triangle at the lower left that marks it as a menu button.

- **Mockup:** [`canvas-tools.js` 108 to 163 and 182 to 189](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/canvas-tools.js#L108-L163); styles at [`workspace.css` 50 to 57](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/workspace.css#L50-L57); test [`tests/dimension-tool.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/dimension-tool.mjs).
- **Picture:** [`component-canvas-toolbar-dimension`](reference/images/component-canvas-toolbar-dimension.png).

Rules:

1. **Name.** "Dimension: 2D" or "Dimension: 3D" (string `tool.dimension`, parameter `value`).
2. **Menu.** Pressing it opens a horizontal menu with two `menuitemradio` items, `2D` and `3D`, beside the view column and level with the button; each item has the size of the button. The checked item has focus when the menu opens; an arrow key moves to the other; Escape closes it and changes nothing. The menu itself is specified in [06, section 7](06_windows_and_overlays.md#7-heliosmenu-and-heliosmenuitem).
3. **Choosing** closes the menu, shows the chosen dimension on the button at once, and calls `helios.setMode(mode)`. The switch moves the camera for a moment; during it the button has `aria-busy="true"`. A choice made during a switch is applied after it: the loop is `while (helios.mode() !== wanted) await helios.setMode(wanted)`. **Mockup:** `choose`, lines 122 to 137.
4. **One value, three places.** The dimension is the settings key `scene.dimension`. The toolbar, the switch in the Scene panel and the camera view all change it and all follow it; the setting's mark shows a change when it differs from its default. **Mockup:** `controls.follow('scene.dim', …)` on `mode:changed` at [`studio.js` 891 to 894](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L891-L894); `dimension-tool.mjs` lines 73 to 100.
5. **Saved** with the workspace, like any setting.

### 5.4 The corner

A button with the Helios mark, in a square of `--helios-ui-tool-corner`. Name "Helios Web links" (string `toolbar.corner`). It shows a list of links below itself, aligned to its right edge, 4 pixels down, and hides it again. The list is no menu, and the button does not promise one: it has `aria-expanded`, `aria-controls` while the list is shown, and no `aria-haspopup`; its name has no word "menu". The keys are those of a menu (ArrowDown, ArrowUp, Home, End, Escape), and Tab walks the links.

- **Mockup:** [`canvas-tools.js` 53 to 85](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/canvas-tools.js#L53-L85); styles at `workspace.css` 37, 47 and 58 to 59; `workspace-navigation.mjs` lines 27 to 32.
- **Current:** the button "Helios links" with a menu of "Go to heliosweb.io" and "Report a problem" ([`Helios.js` 12675 to 12698](https://github.com/filipinascimento/helios-web/blob/489f14a/src/Helios.js#L12675-L12698)); "quick controls expose Helios links menu" (`tests/quick-controls.test.js` line 268).
- **Picture:** [`component-canvas-toolbar-links`](reference/images/component-canvas-toolbar-links.png).

| Default link | Address |
| --- | --- |
| Helios Web website | `https://heliosweb.io/` |
| Open the app | `https://heliosweb.io/app/` |
| Documentation | `https://heliosweb.io/docs/` |
| Report a problem | the issues address the current quick controls use (kept from 0.12) |

Rules:

1. A list of links only is a navigation named "Helios Web links" (string `toolbar.links`), with real `a` elements that open in a new tab with `rel="noopener"` ([06, section 7](06_windows_and_overlays.md#7-heliosmenu-and-heliosmenuitem)). The list is at least 165 pixels wide and each link at least 34 pixels high (the touch target on touch).
2. The mark is drawn as a mask in `currentColor`, so it follows the theme. **Mockup:** `instruments.css` 43. The mark's path data is inlined in the library; it is not fetched from a site.
3. A host sets the links, adds actions, or removes the corner. With an action among the items the popup is a menu, and only then does the button have `aria-haspopup="menu"`:

   ```js
   new HeliosUI({ helios, toolbar: { corner: { label: 'Lab menu', icon: 'lab-flask', items: [
     { label: 'Lab handbook', href: 'https://example.org/handbook' },
     { label: 'About this view', run: () => ui.dialogs.open({ heading: 'About', content: aboutElement }) },
   ] } } });
   new HeliosUI({ helios, toolbar: { corner: false } });   // the row and the column then meet in a plain corner
   ```

### 5.5 The selection chip

The toolbar leaves the area below the pointer tool clear by default. Setting `toolbar: { chip: true }` adds an optional selection count button under the row. Pressing it opens the Inspector (`ui.open('inspect', { tab: 'inspect' })`).

**Mockup:** [`canvas-tools.js` 200 to 207](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/canvas-tools.js#L200-L207); style at `studio.css` 747 to 750: padding `2px 6px`, 1 pixel border, radius 4, font 11px. The count is formatted for the locale. Strings `chip.inspect.one` and `chip.inspect.other`. The chip requires the capability `selection`. It is an item of the toolbar for the arrow keys, after the row's items.

### 5.6 Properties

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `rowTools` | string[] | `['edit', 'select']` | groups of the row |
| `columnTools` | string[] | `['view']` | groups of the column |
| `corner` | object or `false` | the default links | section 5.4 |
| `chip` | boolean | `false` | section 5.5 |
| `zoomFactor` | number | `1.25` | read by the zoom tools |
| `reserveLegendSpace` | boolean | `true` | rule 5 of 5.2 |
| `label` | string | "Canvas tools" | accessible name |

### 5.7 Accessibility and keyboard

Role `toolbar`, name "Canvas tools". The whole L is one tab stop. ArrowLeft and ArrowRight move along the row; ArrowUp and ArrowDown along the column; from the corner, ArrowLeft enters the row and ArrowDown the column. Home goes to the first item of the current arm, End to the last. The corner belongs to both arms, as the last stop after the row and the first before the column: from it Home goes to the first item of the row and End to the last item of the column, the two ends of the L. Where that arm has no item, the corner is the end and the key leaves focus on it. **New:** the mockup's buttons are separate tab stops.

### 5.8 Checks

| # | Check | How to verify |
| --- | --- | --- |
| bars-canvas-01 | The dimension button is the first item of the view column, shows `2D` and has the name "Dimension: 2D". | Port of `dimension-tool.mjs` lines 30 to 34 |
| bars-canvas-02 | Pressing it shows `2D` and `3D` beside the column, level with the button and of its size; arrows move between them; Escape closes and leaves the workspace unchanged. | Port of lines 37 to 59 (with windows-menu-01 to 04) |
| bars-canvas-03 | Choosing `3D` switches the view, the button says `3D`, the workspace has a change to keep, the Scene panel's switch is on and its mark shows a change; switching back there returns the button to `2D` and the mark to default. | Port of lines 61 to 100 |
| bars-canvas-04 | On a phone the dimension button and its two choices are 39 by 39, like the other tools. | Port of lines 108 to 123 |
| bars-canvas-05 | Two choices made in quick succession end in the second one, with one switch running at a time. | Browser test with a slowed `setMode` |
| bars-canvas-06 | The corner is a button named "Helios Web links" with `aria-expanded` and no `aria-haspopup`; it shows a navigation named "Helios Web links" whose first link goes to `https://heliosweb.io/`, and has `aria-controls` with the id of that navigation while it is shown; Escape closes it. A corner with an action among its items has `aria-haspopup="menu"` and opens a menu. | Port of `workspace-navigation.mjs` lines 27 to 32; role queries |
| bars-canvas-07 | With `corner: false` there is no corner button and the frame of the row and column is continuous. | Screenshot and role query |
| bars-canvas-08 | Selection leaves the toolbar unchanged by default. With the chip enabled, selecting three nodes shows "Inspect 3". Press it to open the Inspector or clear the selection to hide it. | Browser test |
| bars-canvas-09 | At a canvas width where the row does not fit, it wraps, stays inside the canvas area, and a click in the empty cell under the row reaches the graph. | Port of `tests/quick-controls-layout.spec.js` lines 3 to 77 |
| bars-canvas-10 | With a 322 pixel panel in the right dock, the toolbar's right edge is 8 pixels left of the dock. | Port of `tests/quick-controls.test.js` lines 257 to 267 |
| bars-canvas-11 | In a window 400 pixels high the column scrolls and its last tool can be reached. | Browser test |
| bars-canvas-12 | Appearance matches `component-canvas-toolbar` in the dark theme and is legible in the light and high contrast themes. | Screenshot comparison; contrast check of the pressed state |
| bars-canvas-13 | The toolbar follows the scope's theme when it changes. | Port of `tests/quick-controls.test.js` lines 395 to 423 |
| bars-canvas-14 | From the corner, Home moves focus to the first item of the row and End to the last item of the column; in an arm both keys stay in the arm; with `rowTools: []` Home, and with `columnTools: []` End, leaves focus on the corner. Neither key opens the corner's menu. | Browser test with the keyboard |

---

## 6. `HeliosNavigationRail`

`<helios-navigation-rail>` · extends `HeliosBar` · `bars/HeliosNavigationRail.js`

The launcher of panels at the left edge of the workspace. On a phone it is a strip along the bottom.

### 6.1 Reference

- **Mockup:** markup at [`index.html` 23 to 62](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/index.html#L23-L62); `renderNavigation` at [`studio.js` 849 to 878](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L849-L878); `focus` at [250 to 259](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L250-L259); `setNavExpanded` at [133 to 140](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L133-L140); the rail's scroll hints at [46 to 57](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L46-L57); the strip at [`studio.css` 613 to 620](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L613-L620) and [`instruments.css` 129 to 136](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/instruments.css#L129-L136).
- **Pictures:** [`shell-default`](reference/images/shell-default.png), [`shell-rail-expanded`](reference/images/shell-rail-expanded.png), [`shell-phone-closed`](reference/images/shell-phone-closed.png).

### 6.2 Anatomy

```
 collapsed (68)        expanded (173)
 ┌──────┐              ┌───────────────────────┐
 │ ◉  › │  brand       │ ◉ Helios            ‹ │   brand, fold button
 │ ▣    │  switch      │ ▣ Research topics   ⌄ │   workspace switch (13)
 │Library│             ├───────────────────────┤
 │ ⌂    │              │ ⌂ Workspace           │   panel buttons, in groups,
 │ Home │              ├───────────────────────┤   separated by lines
 │──────│              │ ▦ Network data        │
 │ ▦    │              │ ◎ Inspect & select    │
 │ Data │              │ ∿ Analyze             │
 │ …    │              ├───────────────────────┤
 │──────│              │ …                     │
 │ ⇪    │  actions     │ ⇪ Open network        │   action buttons
 │ ⇩    │              │ ⇩ Save network        │
 │      │              │                       │
 │ ▤    │  arrange     │ ▤ Arrange             │   foot
 │      │              │ NETWORK               │   counts (drawn when expanded)
 │      │              │ 77 nodes · 254 edges  │
 │      │              │ 0 selected            │
 │ ✓    │  save        │ ✓ Saved               │   save state
 │Saved │              └───────────────────────┘
 └──────┘
```

| Part | Class | Content |
| --- | --- | --- |
| brand | `__brand` | the Helios mark (23 pixels), named "Helios" for a screen reader |
| switch | `__switch` | slot `switch`: the workspace switch of [13](13_shell_and_documents.md). Absent when the host has no documents. |
| panels | `__panels` | one button per registered panel, grouped by `group` |
| actions | `__actions` | one button per rail action (6.4) |
| foot | `__foot` | the Arrange button and the status bar (section 7): its save state. Its counts are not drawn in the rail. |

Measured values (**Mockup**, `reference/metrics.json`):

| Property | Collapsed | Expanded | Strip (phone) |
| --- | --- | --- | --- |
| size | 68 wide, full height | 173 wide | full width, 47 high |
| padding | `5px 3px` | 8 | `0 2px` |
| gap | 3 | 5 | 0 |
| panel button | 61 by 44, icon over a short name, 11px text | 156 by 32, icon beside the name, 13px text, padding `5px 7px`, gap 8 | at least 54 by 46, icon over a short name |
| icon | 21 by 21, stroke 1.65 | 21 by 21 | 21 by 21 (18 in the shallow landscape layout) |
| group separator | 1 pixel line, margin `4px 8px` | same | none |
| fill | `--helios-ui-header-bg`; glass: `rgba(12, 14, 18, 0.72)` with the panel blur | same | same, with a 1 pixel line above |

### 6.3 Panel buttons

1. **Source.** `registry.panels.list()`, filtered by capabilities, grouped by `group` in the order the groups first appear, each group in `order` then registration order. The panel `workspace` is first whenever it is registered, even when a host registered its own panels before the workspace started. **Mockup:** `renderNavigation`, lines 851 to 856.
2. **Names.** Collapsed and in the strip: `shortName`. Expanded: `name`. The accessible name and the tooltip are always `name`.
3. **Pressing a button** runs `ui.open(id, { tab: spec.openTab })` ([05, section 8.3](05_panels.md#83-opening)).
4. **States.**

   | State | Meaning | Appearance |
   | --- | --- | --- |
   | `aria-current="true"` | the focused panel | background `--helios-ui-rail-current-bg`, text `--helios-ui-fg-strong`, icon in `--helios-ui-active` with a soft glow |
   | `data-open` | open, not focused | a 2 pixel line of `--helios-ui-active` inside the left edge (inside the top edge in the strip) |
   | disabled | no network is open, for every panel except `workspace` | the disabled style of a button |

   **Mockup:** `focus`, lines 252 to 255; `instruments.css` 12 to 13; `studio.css` 564 and 619; line 870.
5. **Late registration.** The rail subscribes to `registry.panels`. A panel registered later appears without a reload; buttons that did not change keep their elements, and focus stays where it was. **Mockup:** lines 850, 861 to 869 and 877; `studio-panel.mjs` line 87.
6. **Pressing the button of the focused panel** leaves it open. Closing is done from the panel's header. **Mockup:** `show` only opens.

### 6.4 Rail actions

Buttons under the panels that run a command and open nothing of their own.

| Default action | Command | Icon | Requires |
| --- | --- | --- | --- |
| Open network | `network.open` | `open-network` | `files` |
| Save network | `network.save` (opens Export at the Network tab) | `save-network` | `files` |

A host adds one with `ui.rail.actions.add({ id, command, icon, label, shortLabel })`, or replaces the list. **Mockup:** `index.html` 44 to 51; `studio.js` 1008 to 1009.

### 6.5 The fold button and the foot

1. **One width.** The rail is the narrow column of 68 pixels, with a short name under each icon, and has no wider form: the owner's word on 2026-12-15 ("I don't think we need the expanded version of the panels bar on the left. Just keep the version compact"). The fold button, the property `expanded`, the settings key `ui.rail.expanded`, the event `helios-rail-toggle`, the command `rail.toggle` and the token `--helios-ui-rail-width-expanded` that this section, [architecture 7.4](01_architecture.md#74-interface-state) and [02](02_themes_and_tokens.md) described are not in the library.
2. **Arrange.** A button named "Arrange workspace", with the face "Arrange", that runs the command `arrange.open` ([07, section 9](07_docks_and_arrangement.md#9-named-arrangements)).
3. **Status bar.** Its counts and the selection are not drawn in the rail or in the strip (the owner's word on 2026-12-15: "we don't need any of this", of the block "Network · 10,000 nodes · 20,000 edges · 0 selected"). The rail sets the bar's `compact` (section 7): the facts are not drawn, take no room, and stay in the page as the same polite live region, so a change of the selection or of the counts is announced once in every layout. They are hidden with the class of a text for a screen reader alone (`helios-visually-hidden`, of the base sheet `theme/base.styles.js`), not with `hidden` or `display: none`, which would take them from a screen reader too.
4. **Save state.** The save item of the status bar is shown in both states, as the last item of the rail.

### 6.6 Layout modes

| Mode | Rail |
| --- | --- |
| `desktop` | a column at the left edge, over the full height, beside the docks. It scrolls as a whole when the window is short, with scroll hints in a layer over the workspace. |
| `phone` | a strip along the bottom edge, under the sheet's resting place. It shows, from the start: the workspace switch as a 50 pixel button with the caption "Library"; the panel buttons and the rail actions, which scroll sideways with hints, the first button staying in view; the Arrange button; the save state. The brand, the fold button and the group separators are not shown. The counts of the status bar are not drawn; they are announced as in the collapsed rail (6.5, rule 3). |
| `phone`, shallow landscape | the same strip; its items are at least 43 pixels high |

**Mockup:** `studio.css` 613 to 620, `workspace.css` 73 to 79 and 123 to 125, `instruments.css` 80 and 129 to 136. The file actions are in the strip, after the panel buttons, as in the picture `shell-phone-closed`; they are reached from the Workspace panel too.

### 6.7 Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `brand` | | `{ icon, label }` or `false` | the Helios mark and "Helios" | a host's own mark, or none |
| `panelFilter` | | `(spec) => boolean` | all | which panels get a button |
| `actions` | | action[] | section 6.4 | |
| `showStatus` | `show-status` | boolean | `true` | Whether the foot has the status bar: the save state, drawn, and the counts and the selection, which are announced and not drawn. |
| `orientation` | | | `'vertical'`; `'horizontal'` in the phone layout, set by the workspace | A host can set it to place a strip in its own layout. |

### 6.8 Accessibility and keyboard

The element has role `navigation` and the name "Workspace navigation". The panel buttons and the actions are one toolbar inside it, named "Workspace tools", with one tab stop and arrow keys. The switch, the fold button, the Arrange button and the save state are separate tab stops, because each does something of a different kind. **New:** in the mockup every button is a tab stop.

### 6.9 Checks

| # | Check | How to verify |
| --- | --- | --- |
| bars-rail-01 | The rail is 68 wide with 61 by 44 buttons. | `reference/metrics.json`; bounding boxes |
| bars-rail-02 | The rail has no wide form: no fold button, no `expanded`, and the facts of the status bar are not drawn in it. | `tests/ui-bars-rail.spec.js`, the keyboard test |
| bars-rail-03 | The button of the focused panel has `aria-current="true"`; a second open panel has `data-open`. | Attribute checks after opening two pinned panels |
| bars-rail-04 | With no network open every panel button except Workspace is disabled. | Browser test with an empty workspace |
| bars-rail-05 | A panel registered after start appears in its group without a reload, and the focused button keeps focus. | Port of `studio-panel.mjs` lines 87 to 96 |
| bars-rail-06 | A panel that requires `storage` has no button when storage is off. | core-registry-04 |
| bars-rail-07 | In a 390 by 844 window the strip is 47 high at the bottom, its buttons are at least 54 by 46, the strip scrolls sideways and the first button stays in view. | Bounding boxes; scroll test |
| bars-rail-08 | In a window 500 pixels high on a desktop the rail scrolls and a hint down is shown. | Port of `scroll-hints.mjs` (rail part) |
| bars-rail-09 | Pressing "Arrange workspace" opens the arrange dialog. | Browser test |
| bars-rail-10 | With `brand: false` and a `panelFilter`, the rail shows no mark and only the chosen panels. | Browser test |

---

## 7. `HeliosStatusBar`

`<helios-status-bar>` · extends `HeliosBar` · `bars/HeliosStatusBar.js`

A few short facts about the network and the workspace, kept current.

### Reference

- **Mockup:** `#context` and `#save` ([`index.html` 56 to 61](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/index.html#L56-L61)); `stats` and `saveIndicator` at [`studio.js` 141 to 171](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L141-L171); colours at [`workspace.css` 66 to 68](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/workspace.css#L66-L68).
- **Current:** the sync status text of the Data panel ("Not synced", "Syncing...", "Unsynced changes", "Sync failed", "Network too large": [`HeliosUI.js` 1867 to 2032](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/HeliosUI.js#L1867-L2032)).

### Items

| Id | Shows | Source |
| --- | --- | --- |
| `counts` | "77 nodes · 254 edges", under a small heading "Network" | `helios.network.nodeCount` and `edgeCount`; `topology:changed` and `network:replaced` |
| `selection` | "0 selected" (nodes and edges together), muted, 12px | the selection behavior's `change` |
| `save` | a button with an icon and a word for the save state | the document model of [13](13_shell_and_documents.md) |
| `layout` | "Layout running" or nothing. **New**, off by default | `layout:state` |

Numbers use tabular figures and the locale's grouping. With no network: "0 nodes · 0 edges" and "0 selected".

### The save item

| State | Word | Tooltip | Icon | Icon colour |
| --- | --- | --- | --- | --- |
| `saved` | Saved | "Workspace saved at {time}", or "Workspace saved" | a check | `--helios-ui-status-success` (the mockup's `#8bd8bf` is folded into it) |
| `dirty` | Unsaved | "Unsaved changes · Save workspace" | a disk | `--helios-ui-status-running` (the mockup's `#f3c48d`) |
| `draft` | Draft | "Local recovery draft kept · Save workspace" | a disk | text colour |
| `saving` | Saving… | "Saving workspace…" | a disk | text colour |
| `error` | Retry save | "Save failed · Retry" | a disk | `--helios-ui-status-error` (the mockup's `#ef9e9e`) |

Pressing it runs the command `workspace.save`. Its accessible name begins with the word it shows and then says the action: "Saved. Save workspace", "Unsaved. Save workspace", "Draft. Save workspace", "Saving… Save workspace", "Retry save. Save workspace" (strings `save.<state>.name`). So the name contains the visible text, at its start (WCAG 2.5.3, Label in Name): what a sighted user reads on the button is what a screen reader says first, and what a voice command can say to press it. The state is also given as `data-state`. The tooltip is also its description (`aria-description`): it says what the name does not, the time of the last save and the shortcut. The states map from the current library's sync states as [14_compatibility.md](14_compatibility.md) lists.

### Properties

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `content` | (string or `StatusItemSpec`)[] | `['counts', 'selection', 'save']` | which items, in order |
| `orientation` | | `'vertical'` in the rail; `'horizontal'` alone | |
| `compact` | boolean (attribute `compact`) | `false`; set by the rail when it is collapsed or a strip | Whether the facts are left out of the drawing, for a place with room for the save item alone. They stay in the page as the same live region (rule 3). |

```ts
interface StatusItemSpec {
  id: string;
  render(context: { helios, settings, signal }): HTMLElement | string;
  watch?: string[];        // as for tools
}
```

### Rules

1. The bar has role `status` and `aria-live="polite"` for the counts and the selection, with `aria-atomic="false"`. Updates are coalesced to once per 250 milliseconds, so a drag selection does not flood a screen reader. The save item is a button and is outside the live region; a change to `error` is announced through an error notice.
2. A status bar works alone in a host's page: `<helios-status-bar>` inside a scope.
3. **Compact.** With `compact` the facts are not drawn and take no room: the bar is as large as its save item. The live region is the same element with the same texts, hidden with the class `helios-visually-hidden`, so what rule 1 says holds: a change is announced once, as in a bar that draws the facts. Setting `compact` builds nothing again and says nothing by itself.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| bars-status-01 | Counts follow adding a node and replacing the network. | Browser test |
| bars-status-02 | The selection count is the sum of selected nodes and edges, and is "0 selected" when cleared. | Browser test |
| bars-status-03 | Each state of the table gives the stated word, tooltip and `data-state`; the icon is a check only when saved. | Unit test with a stub document model |
| bars-status-04 | A setting change moves the save state from `saved` to `dirty` or `draft`. | Port of `dimension-tool.mjs` lines 61 to 68 |
| bars-status-05 | A drag selection over 500 nodes updates the live region at most four times per second. | Mutation count |
| bars-status-06 | A host item with `watch` is redrawn when its key changes. | Unit test |
| bars-status-07 | In each state the accessible name of the save item is its visible word and then "Save workspace" ("Unsaved. Save workspace"); the shortcut and the time are in the description, not in the name. | Role and name queries per state |
| bars-status-08 | With `compact` the facts are one pixel that is clipped away, the bar is as tall as its save item, the live region keeps its role and texts, and a change of the selection is written to it; without `compact` the same elements are drawn again. In the workspace a selection is announced once with the rail collapsed, expanded and as the phone strip. | Bounding boxes; the listener of `tests/ui-a11y-speech.js` |

---

## 8. Commands and shortcuts

A command is a named action with no button of its own. Tools, rail actions, menu items and shortcuts all run commands, so one action has one implementation and one enabled rule.

### `CommandSpec`

```ts
interface CommandSpec {
  id: string;                       // 'workspace.save'
  label: string;                    // shown in menus and tooltips
  shortcut?: string | string[];     // 'Mod+S'; Mod is Ctrl, or Cmd on a Mac
  enabled?(): boolean;
  run(event?): void | Promise<void>;
  group?: string;                   // for a future command palette
}
```

```js
ui.commands.register({ id: 'lab.snapshot', label: 'Save a snapshot', shortcut: 'Mod+Shift+S', run: () => saveSnapshot(helios) });
await ui.commands.run('view.fit');        // resolves when the command has finished
ui.commands.enabled('selection.delete');  // false when nothing is selected
```

### Built-in commands

| Id | Label | Shortcut | Does |
| --- | --- | --- | --- |
| `workspace.save` | Save workspace | `Mod+S` | saves the current document ([13](13_shell_and_documents.md)) |
| `network.open` | Open network | `Mod+O` **New** | the file chooser of the host or the browser |
| `workspace.open` | Open workspace | | the file chooser, for a workspace file ([13](13_shell_and_documents.md)) |
| `workspace.new` | New workspace | | the dialog "New workspace" ([13, section 8](13_shell_and_documents.md#8-dialogs-that-create-or-open)) |
| `network.generate`, `network.import-tables` | Generate network, Import tables | | the two dialogs of [13, section 8](13_shell_and_documents.md#8-dialogs-that-create-or-open) |
| `network.save` | Save network | | opens Export at the Network tab |
| `arrange.open` | Arrange workspace | | the dialog of [07, section 9](07_docks_and_arrangement.md#9-named-arrangements) |
| `arrange.reset`, `arrange.undo` | Reset arrangement, Undo arrangement | | |
| `panel.open` | (takes `{ id, tab, focus, keep }`; `focus: true` moves keyboard focus into the panel, as the rail asks; `keep: true`, which a link inside a panel passes, leaves the open panels open and outlines the target for a moment where it stands) | | `ui.open` |
| `panel.next`, `panel.previous` | Next panel, Previous panel | `F6`, `Shift+F6` | [05](05_panels.md#keyboard) |
| `view.fit`, `view.zoom-in`, `view.zoom-out`, `view.layout-toggle` | as the tools | | the tools of section 4 run these |
| `view.dimension` | (takes `'2d'` or `'3d'`) | | section 5.3 |
| `selection.clear` | Clear selection | `Escape`, only when focus is on the canvas **New** | |
| `selection.delete` | Delete selection | `Delete`, `Backspace`, only when focus is on the canvas and editing is on | asks for confirmation above 50 elements |

**Mockup:** the only shortcut is `Mod+S` ([`studio.js` 1053 to 1054](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L1053-L1054)); the rest are **New** and can be removed by a host.

### Shortcut rules

`core/shortcuts.js`.

1. **Where keys are heard.** One `keydown` listener on the workspace's host element. With the option `shortcuts: 'document'` (the default for the `studio` preset, where the workspace is the page) the listener is on the document. With `shortcuts: false` there is none.
2. **Typing wins.** When focus is in a text field, a select, a slider or an editable element, shortcuts without `Mod` are ignored. `Mod+S` works everywhere.
3. **Syntax.** Keys joined by `+`: `Mod`, `Ctrl`, `Alt`, `Shift`, `Meta`, then one key name as in `KeyboardEvent.key` (`S`, `F6`, `Delete`, `ArrowLeft`). Letters match without regard to case.
4. **One command per shortcut.** Registering a second command with a taken shortcut logs a warning and the later one wins. `ui.shortcuts.list()` returns every binding, for a help view.
5. **`preventDefault`** is called only when a command ran, so the browser's own keys keep working when a command is disabled.
6. **Shown to the user.** A tool or a button that runs a command shows the shortcut in its tooltip, written for the platform ("⌘S" on a Mac, "Ctrl+S" elsewhere).
7. **Errors.** `commands.run` catches an error from `run`, shows an error notice and rejects its promise ([06, section 9](06_windows_and_overlays.md#9-heliosnotice)).
8. **Scope.** Commands live in the workspace's registry. Two workspaces on a page have separate commands and each hears only the keys pressed inside it (rule 1).

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| bars-commands-01 | `Mod+S` saves the workspace with focus on the canvas, in a text field and in a panel. | Browser test |
| bars-commands-02 | `Delete` with focus in a text field edits the text and deletes no node. | Browser test |
| bars-commands-03 | A disabled command does not run and does not call `preventDefault`. | Spy |
| bars-commands-04 | With two workspaces on a page, a shortcut pressed in one runs only its command. | Two workspaces |
| bars-commands-05 | The tooltip of the save item shows "⌘S" or "Ctrl+S" by platform. | Unit test with a stubbed platform |
| bars-commands-06 | `ui.commands.run` of a command that throws rejects and shows one error notice. | Browser test |
| bars-commands-07 | Each row of the built-in table is registered with that id and shortcut. | Node test over the table |

---

## 9. Compatibility

### 9.1 The `quickControls` option

The core creates the quick controls today, with or without `HeliosUI`. In the new library the core creates a `HeliosCanvasToolbar` in their place (master plan, change C1): the toolbar's module is small and has no dependency on the panels.

| 0.12 option | New behaviour |
| --- | --- |
| `quickControls: false` | no canvas toolbar |
| `quickControls: true` (default) | the canvas toolbar with the view column and the corner; the row shows the pointer set only when a tool beyond Pointer is available |
| `autoFit: false` (or `fit: false`), `layout: false`, `zoom: false` | those tools are unregistered in this instance's registry |
| `areaSelection: true` | registers `select.lasso` and `select.rectangle` (with `HeliosUI` they are always registered) |
| `reserveLegendSpace` | the property of the same name |
| `theme` | sets the theme of the toolbar's scope when there is no `HeliosUI`; ignored with a notice otherwise |
| `buttonSize` (28 to 96, default 34) | sets `--helios-ui-tool-size` on the toolbar |
| `gap`, `margin` (defaults 6 and 12) | accepted. `margin` sets the toolbar's distance from the canvas edge. `gap` is ignored, because the tools are now joined in one frame; one deprecation notice. |
| `legendOffset`, `zoomFactor` | kept |

The class names `.helios-quick-controls*` and the custom properties `--helios-quick-*` stay for one release as aliases: the toolbar's root also carries the old class and reflects the theme as `data-theme`, each tool also carries `data-helios-quick-control` with its 0.12 control name ([`Helios.js` 12607](https://github.com/filipinascimento/helios-web/blob/489f14a/src/Helios.js#L12607)), and each old property is read as the fallback of the new one ([themes 11](02_themes_and_tokens.md#11-old-names)).

### 9.2 Other 0.12 parts

| 0.12 | In the new library |
| --- | --- |
| "Helios links" menu with "Go to heliosweb.io" and "Report a problem" | the corner (5.4); both links are kept in the default list |
| Edit tools created by the app through `ToolbarEditor` | the tools `edit.*` and `select.move`, which call the same `ToolbarEditor`; the class is unchanged |
| Panel navigation of the full screen mode, and the dock side toggle | the strip of the rail (6.6); the dock side is a place in the arrangement ([07](07_docks_and_arrangement.md)) |
| Sync status text in the Data panel | the save item of the status bar; the text stays in the Data panel's Session tab through the deprecated layer |

### 9.3 Checks

| # | Check | How to verify |
| --- | --- | --- |
| bars-compat-01 | `new Helios({ quickControls: false })` creates no toolbar. | Port of `tests/quick-controls.test.js` line 424 |
| bars-compat-02 | `quickControls: { zoom: false }` shows fit and layout and no zoom buttons. | Port of the option tests in the same file |
| bars-compat-03 | A host style that sets `--helios-quick-size: 44px` still sizes the tools. | Browser test |
| bars-compat-04 | `tests/toolbarEditor.test.js` and `tests/tool-navigation.spec.js` pass unchanged. | Run them |
| bars-compat-05 | `Helios.js` has no quick controls code and no private stylesheet for them. | Source search for `helios-quick-controls__` in `src/Helios.js` |

---

## 10. Tests to port

| Existing test | What it covers | Becomes |
| --- | --- | --- |
| `heliosweb-dev/tests/dimension-tool.mjs` (129 lines) | the dimension button, its menu, the Scene panel's switch, saving, phone sizes | bars-canvas-01 to 04; bars-status-04; windows-menu-01 to 04 |
| `heliosweb-dev/tests/workspace-navigation.mjs` lines 20 to 32 | the workspace switch, the links corner | bars-canvas-06; the switch is in [13](13_shell_and_documents.md) |
| `heliosweb-dev/tests/studio-panel.mjs` lines 87 to 96 | a panel registered late appears in the navigation | bars-rail-05 |
| `heliosweb-dev/tests/scroll-hints.mjs` (rail and strip) | hints of the rail | bars-rail-07, 08 |
| `helios-web/tests/quick-controls.test.js` (lines 235 to 424) | default render, legend space, dock offset, links, fit, layout, zoom, area tools, theme, disabling | bars-builtin-02, 04; bars-canvas-06, 10, 13; bars-compat-01, 02 |
| `helios-web/tests/quick-controls-layout.spec.js` | wrapping rows, the empty corner, badge alignment | bars-canvas-09; bars-builtin-06 |
| `helios-web/tests/tool-navigation.spec.js`, `toolbarEditor.test.js` | gestures with tools; the editor | bars-builtin-07; bars-compat-04 |

---

## 11. Open questions

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | The canvas toolbar becomes one tab stop with arrow keys (the toolbar pattern); the mockup has one stop per button. | Use the pattern. Twelve stops before the first panel is a long way for a keyboard user, and the pattern is what the role `toolbar` promises. |
| 2 | Should pressing the rail button of the focused panel close it? | No, as in the mockup. A toggle makes a double press lose the panel, and the header's close button is one move away. |
| 3 | A command palette (search all commands) is not in the mockup. | Not in the first release. Commands have `label` and `group` so that a palette needs no change to them. |
| 4 | `Mod+O`, `Delete` and `Escape` on the canvas are new shortcuts. | Include them, each removable (`ui.commands.unregister`). Confirm with the user before the release that `Escape` clearing the selection does not surprise current users. |
| 5 | Without `HeliosUI`, the core alone now loads the toolbar module (and through it the element base). | Accept it: the base is small ([architecture 16](01_architecture.md#16-performance-rules) gives the budget), and it removes about 550 lines and a private stylesheet from the core. The alternative, keeping a second toolbar in the core, is the duplication this plan removes. |
