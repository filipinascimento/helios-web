# Panels

A panel is a titled surface that shows one view: a header with the panel's name, its tabs and its actions, and a body that scrolls. This file specifies the abstract surface class, the panel, its header, the tab bar, the scroll area, the column layout, sections that open as panels of their own, the panel registry, and the state a panel saves.

Where a panel is placed (a dock, a window, a phone sheet, or a host's own element) is not decided here. Read [06_windows_and_overlays.md](06_windows_and_overlays.md) and [07_docks_and_arrangement.md](07_docks_and_arrangement.md) for that. Read [00_conventions.md](00_conventions.md), [01_architecture.md](01_architecture.md) and [04_settings.md](04_settings.md) first.

- **Mockup:** `openPanel`, `show`, `reveal`, `paint`, `hide`, `setPinned`, `detach` in [`studio.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L250-L578); [`panel-registry.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/panel-registry.js); [`builtin-panels.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/builtin-panels.js); [`adaptive-tabs.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/adaptive-tabs.js) and [`adaptive-tabs.css`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/adaptive-tabs.css); [`scroll-hints.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/scroll-hints.js); [`column-layout.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/column-layout.js) and [`horizontal-panels.css`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/horizontal-panels.css).
- **Current:** [`Panel.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/Panel.js), [`HeliosPanelElement.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/web-components/HeliosPanelElement.js), [`TabbedPanel.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/TabbedPanel.js).
- **Pictures:** [`component-panel-header`](reference/images/component-panel-header.png), [`component-tabs-stacked`](reference/images/component-tabs-stacked.png), [`component-tabs-inline`](reference/images/component-tabs-inline.png), [`component-tabs-icons`](reference/images/component-tabs-icons.png), [`component-scroll-hints`](reference/images/component-scroll-hints.png), [`component-detached-section`](reference/images/component-detached-section.png), and every `panel-*` picture in [reference/README.md](reference/README.md).

## Contents

| # | Component | Tag | File | Replaces in 0.12 |
| --- | --- | --- | --- | --- |
| 1 | [`HeliosSurface`](#1-heliossurface-abstract) (abstract) | | `surfaces/HeliosSurface.js` | |
| 2 | [`HeliosPanel`](#2-heliospanel) | `helios-panel` | `surfaces/HeliosPanel.js` | `Panel`, `HeliosPanelElement` |
| 3 | [`HeliosPanelHeader`](#3-heliospanelheader) | `helios-panel-header` | `surfaces/HeliosPanelHeader.js` | the header built by `HeliosPanelElement` |
| 4 | [`HeliosTabBar`](#4-heliostabbar) | `helios-tab-bar` | `bars/HeliosTabBar.js` | `TabbedPanel` |
| 5 | [`HeliosScrollArea`](#5-heliosscrollarea) | `helios-scroll-area` | `surfaces/HeliosScrollArea.js` | |
| 6 | [`HeliosColumns`](#6-helioscolumns) | `helios-columns` | `surfaces/HeliosColumns.js` | |
| 7 | [Sections that open as panels](#7-sections-that-open-as-panels) | | | |
| 8 | [The panel registry](#8-the-panel-registry) | | `core/registry.js` | `ui.createPanel`, `ui.addPanel` |
| 9 | [What a panel saves](#9-what-a-panel-saves) | | | `Panel.serializeState` |
| 10 | [Tests to port](#10-tests-to-port) | | | |
| 11 | [Open questions](#11-open-questions) | | | |

Files are under `src/ui/components/`.

The master plan lists a `HeliosSection` component. It is `HeliosSettingGroup` with a `section` id ([04_settings.md](04_settings.md#5-heliossettinggroup)); no separate class is needed.

---

## 1. `HeliosSurface` (abstract)

extends `HeliosElement` · `surfaces/HeliosSurface.js`

Everything that is drawn as a sheet of material above the canvas extends this class: the panel, the window, the phone sheet, the drawer, the dialog, the popover and the menu. It gives them one material, one set of regions and one way to open and close.

### Members

| Member | Kind | Description |
| --- | --- | --- |
| `heading` | property, attribute `heading` | The title. Also the accessible name of the surface. |
| `icon` | property, attribute `icon` | An icon name from the registry ([architecture 14](01_architecture.md#14-icons)) |
| `material` | property, attribute `material` | `'auto'` (default), `'glass'` or `'solid'`. `auto` takes the workspace's material from context ([themes 7](02_themes_and_tokens.md#7-surface-material)). Reflected, resolved, as `data-material`. |
| `opened` | property, reflected as `data-open` | Whether the surface is shown |
| `open(options?)` | method | Shows the surface. Returns a promise that resolves when it is laid out. |
| `close(reason?)` | method | Hides it. `reason` is passed to the event: `'user'`, `'escape'`, `'outside'`, `'replace'`, `'api'`. |
| `headerElement`, `bodyElement`, `footerElement` | read-only | The regions. A subclass that has no header returns `null`. |
| `renderHeader()`, `renderBody()`, `renderFooter()` | protected | Override points. `render()` calls them in this order. |

### Events

| Event | Detail | Cancellable | When |
| --- | --- | --- | --- |
| `helios-before-close` | `{ reason }` | yes | Before closing. Cancelling keeps the surface open. |
| `helios-close` | `{ reason }` | | After it closed |
| `helios-open` | | | After it opened and was laid out |

### Rules

1. **One material rule.** The surface background, blur, border and shadow come only from the tokens of [themes 3.1 and 7](02_themes_and_tokens.md#31-surfaces). A subclass never sets a background colour of its own. A header inside a glass surface is transparent or a faint wash, so that the canvas behind it is filtered once. **Mockup:** [`dock-surfaces.css` 28 to 35](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/dock-surfaces.css#L28-L35).
2. **While being dragged a surface is solid.** A blurred surface that moves costs a filter pass per frame. A surface with `data-moving` uses `--helios-ui-bg-solid`. **Mockup:** `.module:not(.moving)` in the same rule, and [`instruments.css` 64](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/instruments.css#L64).
3. **The surface is the coordinate space of what it shows over its content**: scroll hints, resize handles. It has `position: relative` and `isolation: isolate`.
4. **The surface stops canvas gestures.** Pointer and wheel events inside a surface do not reach the graph.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| panels-surface-01 | `new HeliosSurface()` throws. | Unit test (also core-element-01) |
| panels-surface-02 | With the workspace material `glass`, a panel, a window, the drawer and a menu have the same computed `background-color` and `backdrop-filter`. | Computed styles |
| panels-surface-03 | Cancelling `helios-before-close` keeps the surface open; `helios-close` then does not fire. | Browser test |
| panels-surface-04 | A wheel event over a panel body does not zoom the graph. | Camera state before and after |

---

## 2. `HeliosPanel`

`<helios-panel>` · extends `HeliosSurface` · `surfaces/HeliosPanel.js`

### Reference

- **Mockup:** `openPanel`, [`studio.js` 413 to 514](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L413-L514), and `paint`, [539 to 578](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L539-L578). Box styles: [`studio.css` 203 to 219](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L203-L219), [`dock-surfaces.css` 1 to 17](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/dock-surfaces.css#L1-L17).
- **Current:** `new Panel({ id, title, icon, content, dock, position, width, minWidth, collapsed, draggable })` creates a `<helios-panel>` element with the attributes `heading`, `collapsed`, `dock`, `panel-id` and `panel-icon`, and keeps position, dock, drag and resize itself ([`Panel.js` 9 to 66](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/Panel.js#L9-L66)).
- **Pictures:** [`panel-scene-canvas`](reference/images/panel-scene-canvas.png) (322 wide, right dock), [`panel-mapping-nodes`](reference/images/panel-mapping-nodes.png) (390 wide), [`shell-float`](reference/images/shell-float.png) (floating), [`shell-phone-sheet-half`](reference/images/shell-phone-sheet-half.png) (sheet).

### Anatomy

```
 helios-panel.helios-panel   [data-dock="right"] [data-tab="canvas"] [data-focus] [data-pinned]
 ┌──────────────────────────────────────────────────┐
 │ ⠿ ◇ Scene & effects                  📌  ⋯  ×   │  __header   HeliosPanelHeader (section 3)
 │ ──────────────────────────────────────────────── │
 │ [▣ Scene] [◎ Camera] [⇄ Rendering]               │             its HeliosTabBar (section 4)
 ├──────────────────────────────────────────────────┤
 │                                                  │  __content  HeliosScrollArea (section 5)
 │   groups and rows drawn by the view              │             role="tabpanel" when the panel has tabs
 │                                                  │    __body   HeliosColumns (section 6); the view draws here
 │                        ⌄                         │             scroll hint
 └──────────────────────────────────────────────────┘
```

Measured (desktop; [`reference/metrics.json`](reference/metrics.json)):

| Part | Right dock | Bottom dock |
| --- | --- | --- |
| panel | 322 wide (390 for Network data and Mapping & style) | the row's width; 260 high by default |
| header | 321 by 71.8 (title line and tab line) | 1612 by 36 (one line) |
| content | padding `5px 11px 8px 13px`; `scrollbar-gutter: stable` | the same |

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `view` | `view` | string, a `PanelSpec`, or a `HeliosView` class | required | What the panel shows. A string is an id of the panel registry found through context. |
| `panelId` | `panel-id` | string | the view's id | The identity of this panel in the arrangement and in saved state. **Current** attribute, kept. |
| `section` | `section` | string | `''` | Show only this section of the view (section 7) |
| `tab` | `tab` | string | the remembered tab, else `openTab`, else the first | The tab shown. Reflected as `data-tab`. |
| `heading` | `heading` | string | the spec's `name` | **Current** attribute, kept |
| `icon` | `icon`, and `panel-icon` (**Current**, kept as an alias) | string | the spec's icon | |
| `pinned` | `pinned` | boolean | `false` | A pinned panel stays when another panel is opened (section 8.3) |
| `collapsed` | `collapsed` | boolean | `false` | Only the header is shown. **Current** attribute, kept. |
| `dock` | `dock`, reflected as `data-dock` | `'left'`, `'right'`, `'top'`, `'bottom'`, `'float'`, `'sheet'`, `'external'` | `'external'` | Where the panel is. Set by the container that holds it, never by the panel. The old value `'free'` is read as `'float'`. |
| `width` | | number | the spec's `width`, else `--helios-ui-panel-width` (322) | Preferred width in a side dock or a window, clamped to 240 to 650. **Mockup:** line 423. |
| `height` | | number or `null` | `null` | A height chosen by the user for a window. `null` means as tall as the content. |
| `closable`, `pinnable`, `arrangeable`, `collapsible` | the same names | boolean | `true`, `true`, `true`, `false` | Which header actions exist. The container sets them; a host that mounts a panel itself usually sets `closable`, `pinnable` and `arrangeable` to `false`. |
| `header` | `header` | `'full'`, `'tabs'`, `'none'` | `'full'` | `tabs` shows only the tab bar; `none` shows no header (the host draws its own) |
| `headingLevel` | `heading-level` | number | `2` | The level of the title heading, for a host page with its own outline |

Read-only: `spec` (the resolved `PanelSpec`), `viewInstance` (the `HeliosView`, when the spec has a view class), `tabBar`, `signal` (the lifetime of the tab shown).

### Methods

| Method | Description |
| --- | --- |
| `show(tab?)` | Shows a tab. Without an argument, shows the current one again (a redraw). |
| `refresh(reason?)` | Asks the view to update without rebuilding: `'network'`, `'selection'`, `'theme'`, or a custom reason. A render function without a `refresh` is drawn again. |
| `close(reason?)` | Closes the panel. Inherited. |
| `focusPanel()` | Makes this the focused panel and moves keyboard focus to its selected tab, or to its first control when it has no tabs. |
| `setCollapsed(value)`, `toggleCollapsed()` | **Current**, kept |
| `setContent(node)` | **Current**, kept: replaces the body with a node. The panel then has no view. |
| `serializeState()`, `restoreState(state)` | Section 9. **Current** names, kept. |
| `ensureBuilt()` | **Current**, kept as a no-op. The element builds itself when connected. |

### Events

| Event | Detail | When |
| --- | --- | --- |
| `helios-tab-change` | `{ tab, previous }` | After a tab was shown |
| `helios-pin-change` | `{ pinned }` | The pin was pressed |
| `helios-collapse-change` | `{ collapsed }` | |
| `helios-panel-focus` | `{ panelId }` | Focus or a pointer press entered the panel. Bubbles; the workspace keeps one focused panel. |
| `helios-arrange-request` | `{ panelId, anchor }` | The arrange button was pressed. The workspace opens the arrange dialog of the panel ([07](07_docks_and_arrangement.md)). |
| `helios-section-detach` | `{ section }` | From a group inside (section 7). Bubbles. |
| `helios-state-change` | `{ state }` | Anything of section 9 changed. The arrangement model listens to this one event. |

### Behaviour

1. **Showing a tab.** `show(tab)`:
   1. aborts the lifetime of the tab shown before, and calls the cleanup function its render returned;
   2. creates a new `AbortController`; its signal is the lifetime of this tab;
   3. sets `data-tab`, updates the tab bar, and names the content region after the selected tab;
   4. empties the body;
   5. calls the view: `viewInstance.activate({ tab, signal })` for a view class, or `spec.render(context)` for a render function ([architecture 8.2](01_architecture.md#82-collections-and-their-entries));
   6. moves each section of this tab that is open as its own panel out of the body (section 7).

   **Mockup:** `paint`, lines 539 to 578.
2. **Which tab.** The first of: the tab asked for, the tab shown now, the tab saved for this panel, the spec's `openTab`, the first tab. The spec's `resolveTab(tab, context)` may map an old or virtual id to a real one. An id that is not a tab of the panel gives the first tab. **Mockup:** lines 509 to 512; `resolveTab` in [`builtin-panels.js` 20 and 54 to 57](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/builtin-panels.js#L20).
3. **A panel with one tab has no tab bar.** The content is then a region named by the title, not a tab panel. **Mockup:** lines 434 and 478; `horizontal-panels.mjs` line 118 asserts "Layout has one view and no tabs".
4. **Focus.** A pointer press or keyboard focus inside the panel sets `data-focus` and dispatches `helios-panel-focus`. The workspace removes `data-focus` from the others and marks the panel's button in the navigation rail as current. **Mockup:** `focus`, lines 250 to 259.
5. **Errors.** An error thrown by the view is caught. The body shows the message, the view's name and a "Try again" button that calls `show()`. Other panels are not affected ([architecture 15](01_architecture.md#15-errors-and-lifetimes)). **New**
6. **Network replaced.** The panel calls `refresh('network')`. A view that cannot update in place is shown again with the same tab; scroll position is kept when the content height allows it.
7. **Collapse.** Workspace panels in Studio and Panels have a minus button beside Close. The icon switches between minus and plus without a selected background or border. It hides the tabs and body and leaves the current view alive. The plus button restores the same tab, size and pin state. The arrangement remembers the collapsed state. In a phone sheet the plus button also opens a sheet dragged down to its title row.
8. **Size.** In a side dock the panel takes the dock's width; panels of one column share one width ([07](07_docks_and_arrangement.md)). In a window the panel is as tall as its content up to the window's limit, or `height` when set. The panel is at least `--helios-ui-panel-min-height` high.
9. **Borders.** A docked panel has no border, radius or shadow of its own: the dock draws the seams. Only a window has a complete frame, and the window draws it: a panel inside a window (`data-dock="float"`) has no background, border or shadow ([06](06_windows_and_overlays.md#1-helioswindow)). **Mockup:** [`dock-surfaces.css` 1 to 12](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/dock-surfaces.css#L1-L12).

10. **Moving.** A panel is moved between containers when the user docks it, floats it, or when the layout mode changes: the element gets a new parent. A move must not end the tab's lifetime, redraw the view, or lose a value being edited. The panel therefore ends its lifetime a microtask after it was disconnected, and only if it is still disconnected then. Components inside follow the rule of [architecture 2.1](01_architecture.md#21-lifecycle): a moved element keeps its DOM and attaches its listeners again. **Mockup:** `place` appends the same box to another host ([`studio.js` 277 to 294](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L277-L294)); the views are not drawn again.

### Keyboard

| Key | Where | Action |
| --- | --- | --- |
| Tab | | Header actions, then the selected tab, then the content, in DOM order |
| F6, Shift+F6 | anywhere in the workspace | Next and previous panel (`focusPanel()`). **New**; neither source has a panel cycle. |
| Escape | inside an unpinned panel in a window | Closes it. In a dock Escape does nothing, so that a field's own Escape is never ambiguous. **New** |

### Accessibility

The host has role `region` and is named by its title. The title is a heading of level `headingLevel`. With tabs, the content has role `tabpanel` and `aria-labelledby` the selected tab; each tab has `aria-controls` the content. **Mockup:** lines 431 to 434 and 498, and `paint` lines 545 to 550.

### Tokens

`--helios-ui-panel-width`, `--helios-ui-panel-width-wide`, `--helios-ui-panel-min-height`, `--helios-ui-panel-header-height`, the surface tokens.

### Example

In a workspace a host does not create panels; it opens them: `ui.open('scene', { tab: 'camera' })`. On its own page:

```html
<helios-scope id="scope">
  <aside class="my-sidebar">
    <helios-panel view="scene" tab="canvas" closable="false" pinnable="false" arrangeable="false"></helios-panel>
    <helios-panel view="mapping" section="legends" heading="Legend settings" header="none"></helios-panel>
  </aside>
</helios-scope>
```

A panel with host content and no view, as in 0.12:

```js
const panel = document.createElement('helios-panel');
panel.heading = 'Notes';
panel.setContent(myElement);
```

### Extending

| Override point | Kind | Typical use |
| --- | --- | --- |
| `renderHeader()` | method | a different header, or more actions ([recipe 8](15_extending_and_reuse.md#8-recipe-a-variation-of-a-built-in-component)) |
| `renderError(error)` | method | a different error display |
| `createContext(tab, signal)` | method | add services to the render context |
| `static actions` | array | header action specs: `{ id, icon, label, pressed?, expanded?, run }`. The default list is `sheet`, `pin`, `arrange`, `collapse`, `close`. |

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| panels-panel-01 | A panel with three tabs has a tab list named after the panel, three tabs, and a tab panel labelled by the selected tab. | Role queries |
| panels-panel-02 | A panel with one tab has no element with role `tablist` or `tab`. | Port of `studio-panel.mjs` lines 116 to 117 |
| panels-panel-03 | Changing tab aborts the previous tab's signal exactly once and calls its cleanup. | Port of `studio-panel.mjs` lines 104 to 110 and 118 (the `stops` list) |
| panels-panel-04 | Closing the panel aborts the signal; afterwards an event on the network does not call the view's listener. | Port of lines 119 to 122 |
| panels-panel-05 | A view that throws shows its message and a "Try again" button; a second panel keeps working. | core-life-01 |
| panels-panel-06 | `tab="nonexistent"` shows the first tab; a `resolveTab` that maps `debug` to `history` shows History. | Browser test |
| panels-panel-07 | Width is clamped: setting 100 gives 240, setting 900 gives 650. | Property test |
| panels-panel-08 | The old attributes work: `<helios-panel heading="Notes" panel-icon="data" collapsed>` shows the title, the icon and only the header. | Browser test |
| panels-panel-09 | `collapsed` keeps the view alive: its signal is not aborted, and expanding shows the same elements. | Element identity |
| panels-panel-10 | F6 moves focus through the open panels in arrangement order and wraps. | Keyboard test |
| panels-panel-11 | A docked panel's computed border radius and box shadow are none. For a floating panel the window around it has both and the panel has none. | Computed styles |
| panels-panel-12 | Moving a panel from the right dock to the bottom dock, to a window and back does not abort the tab's signal, keeps the same control elements, and keeps a value typed but not yet committed in a number field. | Element identity and a signal spy across three moves |

---

## 3. `HeliosPanelHeader`

`<helios-panel-header>` · extends `HeliosElement` · `surfaces/HeliosPanelHeader.js`

### Reference

- **Mockup:** built in `openPanel`, [`studio.js` 424 to 468](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L424-L468); styles at [`adaptive-tabs.css` 29 to 71](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/adaptive-tabs.css#L29-L71) and [`instruments.css` 22 to 26](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/instruments.css#L22-L26).
- **Current:** a title wrap with an icon and a title, and one collapse button ([`HeliosPanelElement.js` 21 to 65](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/web-components/HeliosPanelElement.js#L21-L65)).
- **Pictures:** [`component-panel-header`](reference/images/component-panel-header.png), [`component-tabs-inline`](reference/images/component-tabs-inline.png).

### Anatomy

Two layouts. `stacked` (any side dock, a window, a phone sheet):

```
 ┌──────────────────────────────────────────────────────────────┐
 │ ⠿ ◇ Scene & effects                              📌  ⋯  ×   │  line 1: identity | actions     min-height 35
 │ ────────────────────────────────────────────────────────────  │  rule, 1px
 │ [▣ Scene] [◎ Camera] [⇄ Rendering]                           │  line 2: tabs                   29 (36 touch)
 └──────────────────────────────────────────────────────────────┘
   grid-template-columns: minmax(0, 1fr) auto;  column-gap 6;  padding 3 5 3 7
```

`inline` (a top or bottom dock at least 580 pixels wide):

```
 ┌──────────────────────────────────────────────────────────────────────────────────┐
 │ ⠿ ⇄ Mapping & style  [○ Nodes] [╱ Edges] [T Labels] [◎ Density] [☰ Legends]   📌 ⋯ × │   36 high
 └──────────────────────────────────────────────────────────────────────────────────┘
   grid-template-columns: max-content max-content minmax(max-content, 1fr)
```

| Part | Class | Notes |
| --- | --- | --- |
| identity | `__identity` | flex, gap 5, `min-width: 0` |
| grip | `__grip` | 5 by 14 pixels of dots (a radial gradient, 3 by 4 pixel cells). Shows that the header can be dragged. Hidden in touch mode and when the panel cannot move. |
| icon | `__icon` | 16 pixels, stroke 1.55, colour `--helios-ui-muted` |
| title | `__title` | 14.5px, weight 680, letter spacing −0.02em, colour `--helios-ui-fg-strong`; one line with an ellipsis; `title` attribute with the full name |
| tabs | the `HeliosTabBar` | section 4 |
| actions | `__actions` | flex, gap 1, at the end; `HeliosIconButton` of size `header` (26 by 27 minimum; 36 in touch mode) |

Header background: on glass, a wash of `--helios-ui-fg` at 8% (`rgb(151 170 186 / 8%)` measured); on solid, `--helios-ui-header-bg` with a rule below.

### Actions

| Id | Icon | Accessible name | Tooltip | Shown when |
| --- | --- | --- | --- | --- |
| `sheet` | sheet height | "Change sheet height · {size}" | the same | the panel is in a phone sheet ([06](06_windows_and_overlays.md)) |
| `pin` | pin | "Keep {name} open" | "Keep panel open", or "Unpin panel" when pressed | `pinnable` |
| `arrange` | three dots | "Arrange {name}" | "Arrange panel" | `arrangeable` |
| `collapse` | minus, or plus when collapsed | "Collapse {name}" or "Expand {name}" | the same | `collapsible` |
| `close` | cross | "Close {name}" | "Close" | `closable` |

The pin is a toggle button with `aria-pressed`. Pressed: background `--helios-ui-selected-bg` (`#263946`), colour `--helios-ui-active` (`#a0e6e3` measured). **Mockup:** the pin at lines 424 to 428, arrange at 438 to 439, close at 440 to 449, the sheet button at 450 to 453, and `setPinned`, 272 to 276.

### Properties

| Property | Type | Description |
| --- | --- | --- |
| `heading`, `icon`, `headingLevel` | | from the panel |
| `tabs`, `tab` | | passed to the tab bar |
| `actions` | array of action specs | from the panel |
| `layout` | `'stacked'` or `'inline'`, read-only, reflected as `data-tab-layout` | decided by the fit algorithm of section 4 |
| `dragArea` | element, read-only | the part of the header a container may use as a drag handle: everything except buttons and tabs |

### Behaviour

1. **The header is the handle, and the container does the moving.** The header starts nothing itself. A dock, a window or a sheet starts a pointer session ([architecture 10](01_architecture.md#10-pointer-sessions)) on `dragArea`: in a dock or window the press moves the panel ([07](07_docks_and_arrangement.md)); in a phone sheet it resizes the sheet ([06](06_windows_and_overlays.md)). **Mockup:** lines 455 to 457 and 466. The cursor is `grab` only when the container has registered a session.
2. **The title never pushes the actions out.** The title shrinks first (ellipsis), then the tabs lose their labels (section 4). The actions keep their size.
3. **Keyboard move.** The arrange button is the keyboard path to everything a drag can do.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| panels-header-01 | In a 322 pixel panel with three tabs the header is 72 pixels high (within 1) and has `data-tab-layout="stacked"`. | Bounding box |
| panels-header-02 | In a bottom dock 1612 wide the header is 36 high with `data-tab-layout="inline"`, and title, tabs and actions follow each other on one line. | Port of `adaptive-tabs.mjs` lines 88 to 94 |
| panels-header-03 | At widths 710, 390, 322, 255 and 240: tabs and actions lie inside the header, above the content; the heading stays visible. | Port of `adaptive-tabs.mjs` lines 43 to 72 |
| panels-header-04 | Header buttons are 36 pixels high in touch mode. | Port of `scroll-hints.mjs` lines 93 to 96 |
| panels-header-05 | The pin has `aria-pressed`; its name is "Keep Scene & effects open". Close is "Close Scene & effects"; arrange is "Arrange Scene & effects". | Role queries |
| panels-header-06 | A 60 character title is cut with an ellipsis and the three actions keep their boxes. | Bounding boxes before and after |

---

## 4. `HeliosTabBar`

`<helios-tab-bar>` · extends `HeliosBar` · `bars/HeliosTabBar.js`

A tab list that keeps every tab reachable at any width: with labels when they fit, as icons with captions when they do not.

### Reference

- **Mockup:** `mountAdaptiveTabs`, [`adaptive-tabs.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/adaptive-tabs.js#L4-L120) (the whole file); styles at [`adaptive-tabs.css` 1 to 12 and 49 to 71](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/adaptive-tabs.css#L1-L12); test [`tests/adaptive-tabs.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/adaptive-tabs.mjs).
- **Current:** `new TabbedPanel({ tabs, activeId, variant, barRight, onActiveChanged })` with `addTab`, `setActive`, `activeId`. A tab with an icon element shows its title as a tooltip and accessible name ([`TabbedPanel.js` 20 to 60](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/TabbedPanel.js#L20-L60)).
- **Pictures:** [`component-tabs-stacked`](reference/images/component-tabs-stacked.png), [`component-tabs-inline`](reference/images/component-tabs-inline.png), [`component-tabs-icons`](reference/images/component-tabs-icons.png).

### Anatomy

```
 with labels       [▣ Scene] [◎ Camera] [⇄ Rendering]            each tab as wide as its content, gap 2
 icons only        [   ▣   ][   ◎   ][   ⇄   ]                    equal widths that fill the bar; icon 18
                            ┌────────┐
                            │ Camera │                            caption under the hovered or focused tab
                            └────────┘
```

| Part | Measure |
| --- | --- |
| tab | min-height 29 (36 and min-width 36 in touch mode); padding `3px 6px`; icon and label gap 4; radius 4; border 1px transparent; font 12px, line height 1.1 |
| tab icon | 15 pixels with a label, 18 pixels alone |
| selected tab | background `--helios-ui-tab-bg` (`#30434f`), text `--helios-ui-tab-fg` (`#effcfa`), border `--helios-ui-tab-border` (`#607d87`) |
| hovered tab | wash `--helios-ui-hover` |
| icons only, stacked | `flex: 1 0 0; min-width: 34px` (36 in touch mode) |
| icons only, inline | fixed 28 pixels (36 in touch mode), padding 3 |
| focus | `2px solid var(--helios-ui-focus-ring)`, offset −3 pixels so it stays inside the bar |

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `tabs` | | array of `{ id, label, icon?, iconPath?, disabled?, hidden? }` | `[]` | |
| `value` | `value` | string | the first tab | The selected tab |
| `label` | `label` | string | `''` | Accessible name of the list; a panel passes its name |
| `display` | `display` | `'auto'`, `'labels'`, `'icons'` | `'auto'` | `auto` fits |
| `controls` | | element or id | | The element the tabs control; set as `aria-controls` |
| `compact` | reflected as `data-icons-only` | boolean, read-only in `auto` | | Whether labels are hidden now |

### Events

`helios-change` with `{ value, previous }`, after the user chose a tab. Not fired by setting `value`.

### The fit algorithm

The tab bar and the header decide together, from the rendered sizes of the real elements, so that icons, fonts, translated names and any number of actions are accounted for. **Mockup:** `fit`, lines 38 to 59.

```
fit():
  if the header has no width: stop
  horizontal = layout mode is desktop
               and the panel's dock is top or bottom
               and header.clientWidth >= 580
  header.layout = horizontal ? 'inline' : 'stacked'
  compact = false
  if horizontal and header.scrollWidth > header.clientWidth:
      compact = true
      if header.scrollWidth > header.clientWidth:   # still too wide
          header.layout = 'stacked'
  if header.layout == 'stacked':
      compact = false
      compact = tabList.scrollWidth > tabList.clientWidth
```

Rules:

1. **Observe the panel, not the list.** The list's own width changes when it becomes compact, so observing it would feed its layout back into itself. `fit` runs when the panel's width changes, when its dock changes, when the layout mode changes, and when fonts finish loading; at most once per frame. **Mockup:** lines 60 to 83.
2. **A tab without an icon keeps its label** when the bar is compact. A host may register tabs with long names and no icons. **Mockup:** `adaptive-tabs.mjs` lines 101 to 143.
3. **When even icons do not fit**, the list scrolls sideways and shows scroll hints on the x axis (section 5). **Mockup:** `studio.js` line 505.
4. **Equal widths.** Compact tabs in a stacked header share the bar's width equally, so the row reads as one segmented strip. **Mockup:** test lines 21 to 34: widths within 1 pixel of each other, no spare width, icon 18.

### Captions

A compact tab shows its name in a tooltip ([06](06_windows_and_overlays.md), `HeliosTooltip`): on pointer hover (not touch) and on keyboard focus (`:focus-visible`), centred under the tab with a gap of 4, above it when there is no room below, and never closer than 4 pixels to the window edge. It is removed on Escape, on any scroll, and when the pointer or focus leaves. It has role `tooltip`. **Mockup:** `showCaption`, lines 17 to 37; style lines 7 to 12 of the style sheet.

### Keyboard

| Key | Action |
| --- | --- |
| ArrowRight, ArrowLeft | Next and previous tab, wrapping. The tab is selected as focus moves. |
| Home, End | First and last tab |
| Tab | Leaves the list. Only the selected tab is in the tab order. |

Keys with a modifier are ignored. **Mockup:** lines 95 to 108.

### Accessibility

Role `tablist` with `aria-label`; each tab has role `tab`, `aria-selected`, `aria-controls`, and `aria-label` equal to its label when it has an icon, so the name does not depend on the label being visible.

### Compatibility with `TabbedPanel`

`TabbedPanel` stays exported as a thin class over a `HeliosTabBar` and a content element: `addTab({ id, title, icon, content })`, `setActive(id)`, `activeId()`, `destroy()`, the `barRight` slot and `onActiveChanged` keep working ([14_compatibility.md](14_compatibility.md)).

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| panels-tabs-01 | Mapping & style at 710 pixels: stacked, labels visible. At 240 and 255: stacked, icons only. | Port of `adaptive-tabs.mjs` lines 68 to 72 |
| panels-tabs-02 | Compact tabs have equal widths (within 1), fill the bar (within 1), and 18 pixel icons. | Port of lines 21 to 34 |
| panels-tabs-03 | The list never overflows after `fit`: `scrollWidth <= clientWidth + 1`. | Port of the assertion inside `resize`, lines 43 to 67 |
| panels-tabs-04 | Hovering a compact tab shows a tooltip with its name; ArrowRight selects the next tab and moves the tooltip; Escape removes it. | Port of lines 73 to 82 |
| panels-tabs-05 | End makes the last tab the tab stop; Home the first. | Port of lines 83 to 85 |
| panels-tabs-06 | Growing the panel back to 710 removes the tooltip and restores labels. | Port of lines 86 to 87 |
| panels-tabs-07 | Moved to the bottom dock the header becomes inline with labels; back on the right it is stacked; floating at 590 it is stacked with labels. | Port of lines 88 to 100 |
| panels-tabs-08 | A panel registered with long names and no tab icons keeps its labels at 240 pixels. | Port of lines 101 to 143 |
| panels-tabs-09 | On a 320 pixel phone every tab is at least 36 by 36 and reachable. | Port of lines 148 to 157 |
| panels-tabs-10 | `fit` runs at most once per frame during a resize drag. | Count calls with a spy while dragging the dock divider |

---

## 5. `HeliosScrollArea`

`<helios-scroll-area>` · extends `HeliosElement` · `surfaces/HeliosScrollArea.js`, with the function `attachScrollHints` in `surfaces/scrollHints.js`

A region that scrolls and shows, at each edge that hides more content, a small arrow on a soft scrim. The arrow scrolls most of a page when pressed.

### Reference

- **Mockup:** [`scroll-hints.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/scroll-hints.js) (styles lines 5 to 61, `mountScrollHints` 71 to 160, `mountInnerScrollHints` 170 to 217); tests [`tests/scroll-hints.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/scroll-hints.mjs) and [`tests/inner-scroll.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/inner-scroll.mjs).
- **Current:** nothing. Panels scroll with a plain scrollbar.
- **Picture:** [`component-scroll-hints`](reference/images/component-scroll-hints.png).

### Anatomy

```
 ┌────────────────────────────────────┐
 │▒▒▒▒▒▒▒▒▒▒▒▒▒▒ ( ⌃ ) ▒▒▒▒▒▒▒▒▒▒▒▒▒▒│  hint "up": band 30 high (32 touch), scrim fading downwards
 │                                    │
 │  content                           │
 │                                    │
 │▒▒▒▒▒▒▒▒▒▒▒▒▒▒ ( ⌄ ) ▒▒▒▒▒▒▒▒▒▒▒▒▒▒│  hint "down": chip 44 by 20 (48 by 22 touch), a pill
 └────────────────────────────────────┘
```

| Part | Measure |
| --- | --- |
| band, up and down | height 30 (32 with a coarse pointer); as wide as the client area of the scroller |
| band, left and right | width 24; as high as the client area |
| scrim | a gradient from `--helios-ui-scroll-hint-scrim` at the edge to transparent |
| chip, up and down | 44 by 20 (48 by 22 coarse) |
| chip, left and right | 20 wide, `min(100% - 6px, 36px)` high |
| chip | radius 999; border 1px of `--helios-ui-scroll-hint-ink` at 22%; background `--helios-ui-scroll-hint-chip`; shadow `0 1px 5px #0006`; hover and active colour `--helios-ui-active` |
| arrow | 14 pixels, stroke 2.2, path `M5 9l7 7 7-7`, rotated per edge |

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `axes` | `axes` | `'y'`, `'x'`, `'both'` | `'y'` | |
| `scan` | `scan` | boolean | `false` | Also give hints to every region that scrolls inside this one (rule 7) |
| `scroller` | | element, read-only | | The element that scrolls |

```ts
attachScrollHints(scroller: Element, options?: {
  host?: Element;                 // positioned element that does not scroll with the scroller; default its parent
  container?: Element | ShadowRoot;   // where the hint elements are appended; default host
  axes?: ('y' | 'x')[];
  content?: () => Element[];      // elements whose size sets the scroll range; default the scroller's children
}): { refresh(): void; release(): void }
```

### Behaviour

1. **When a hint shows.** An edge shows its hint when more than 1 pixel of content is hidden beyond it and the scroller has a size. **Mockup:** lines 112 to 119.
2. **Where it lies.** On the client area of the scroller, inside its borders and scrollbar: a classic scrollbar is never covered. The hints are siblings of the scroller, positioned in the host's coordinates, so they do not scroll away. **Mockup:** lines 124 to 138.
3. **Sticky headers.** A region declares what a sticky header covers with `scroll-padding-top`; the hint "up" starts below it. A table's hint therefore lies under the column headings. **Mockup:** lines 132 to 135; `inner-scroll.mjs` lines 101 to 105.
4. **Pressing.** A press scrolls by `max(40, 0.8 × the client size)` on that axis, smoothly, or at once under reduced motion. The press does not take focus (the field the user is typing in keeps it). A wheel over the chip scrolls the region. **Mockup:** lines 97 to 104.
5. **Not for assistive technology.** The hints are `aria-hidden`: scrolling is already available by keyboard and to assistive technology. The chip has a tooltip "Scroll down" (and up, left, right).
6. **Updates.** Recomputed at most once per frame after a scroll event or after a size change of the scroller, the host or the content elements (one `ResizeObserver`).
7. **Regions inside.** With `scan`, every descendant whose computed overflow is `auto` or `scroll` on an axis gets hints on that axis, in a zero-size layer that scrolls with the area. Native fields (`textarea`, `select`, `input`) are skipped. The scan runs again, once per frame at most, after a child list change outside a region already known. A region can move without changing its size, when something around it grows, shrinks, appears or goes (a palette list that opens under its field, a section that is hidden), and the layer of the hints lies after the content, so it moves too. The elements beside each region, and beside each of its ancestors up to the area, are therefore watched for size (one `ResizeObserver` for the area), and a change places the hints of every region again in the frame of the change, before it is painted: every region is read first, then every hint is written. **Mockup:** `mountInnerScrollHints`. A panel's content area sets `scan`. Library components that scroll (the data table, lists, the mapping board) call `attachScrollHints` themselves in addition; the scan finds the regions of host views.
8. **Empty state.** A collapsed sheet or a region with no size has no hints.

### Tokens

`--helios-ui-scroll-hint-scrim` (the surface colour at 86%; on glass `rgb(12 14 18 / 62%)`), `--helios-ui-scroll-hint-chip`, `--helios-ui-scroll-hint-ink`.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| panels-scroll-01 | A panel taller than its sheet shows a hint down and none up; the hint is `aria-hidden`. | Port of `scroll-hints.mjs` lines 28 to 35 |
| panels-scroll-02 | The band lies on the bottom edge of the client area, as wide as it; the chip is at least 40 by 20 and narrower than a third of the area. | Port of lines 36 to 46 |
| panels-scroll-03 | One press scrolls 0.8 of a page (within 2 pixels), a focused field keeps focus, and the hint up appears. | Port of lines 47 to 62 |
| panels-scroll-04 | A collapsed sheet has no hints. | Port of lines 63 to 68 |
| panels-scroll-05 | A region with more content on all four sides shows four hints; each pages its axis. | Port of lines 104 to 137 |
| panels-scroll-06 | In a wide bottom dock each column of settings has its own hint. | Port of lines 138 to 164 |
| panels-scroll-07 | A table inside a panel shows down at the first row, up and down in the middle, up only at the last; the hint up starts below the column headings. | Port of `inner-scroll.mjs` lines 89 to 108 |
| panels-scroll-08 | A list inside a panel gets a hint on its own lower edge. | Port of `inner-scroll.mjs` lines 110 to 122 |
| panels-scroll-09 | With a classic (space-taking) scrollbar the band does not cover the scrollbar. | Force classic scrollbars in the test browser |
| panels-scroll-10 | Scrolling a 10 000 row table does not run the scan. | Spy on the scan while scrolling |
| panels-scroll-11 | The hints of a region inside stay on its edges when content before or after it changes size, appears, goes or is hidden, and when the region itself is resized, in the frame of the change. | Change each, wait one frame, and compare the hint with the lower edge of its region |

---

## 6. `HeliosColumns`

`<helios-columns>` · extends `HeliosElement` · `surfaces/HeliosColumns.js`

In a wide panel (a top or bottom dock), groups are laid out in columns that scroll separately. In a narrow one they stack. The children stay where they are in the DOM.

### Reference

- **Mockup:** `StudioColumns`, [`column-layout.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/column-layout.js#L16-L85); which bodies use columns and the width per column at [`horizontal-panels.css` 1 to 47](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/horizontal-panels.css#L1-L47); test [`tests/horizontal-panels.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/horizontal-panels.mjs).
- **Pictures:** [`row-scene-canvas`](reference/images/row-scene-canvas.png), [`row-mapping-nodes`](reference/images/row-mapping-nodes.png), [`row-data-nodes`](reference/images/row-data-nodes.png), [`row-layout-layout`](reference/images/row-layout-layout.png), [`row-analyze-metrics`](reference/images/row-analyze-metrics.png), and [`shell-four-docks`](reference/images/shell-four-docks.png).

### Decision: a layout-only shadow root

Decision D1 of the master plan is that components use the light DOM. `HeliosColumns` is the one exception, and it keeps what D1 protects.

The children of a panel body are live controls. Moving them between column elements would disconnect and reconnect every custom element, drop focus, close an open colour picker and lose an edit in progress, each time a dock gains or loses a column. The mockup avoids this with a shadow root that contains only a measuring probe, one `<slot>` for the stacked state and one scrolling box with a `<slot>` per column, and assigns children to slots by hand (`slotAssignment: 'manual'`). The children never move in the document. **Mockup:** lines 2 to 3 and 17 to 26.

The library keeps this. The rule that goes with the exception:

1. The shadow root holds layout boxes and slots only: no text, no control, no id that anything refers to.
2. The children stay in the light DOM, so ARIA references between them, document queries, and the styles of every component work as everywhere else.
3. The root adopts two sheets: its own layout sheet and the scroll hint sheet.
4. No other component of the library may attach a shadow root. A source-rule test allows `attachShadow` in this file only.

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `columnMin` | `column-min` | CSS length | `0px` (stacked) | The narrowest useful column. Normally not set here: it comes from `--helios-ui-column-min`, which a container query sets when the panel is wide (rule 1). |
| `maxColumns` | `max-columns` | number | no limit | |
| `columns` | reflected as `data-columns` | number, read-only | `0` | The number of columns now; `0` is stacked |

### Behaviour

1. **When there are columns.** The panel's content area is a size container. A container query sets `--helios-ui-column-min: 285px` on a body when that container is at least 580 pixels wide and the panel is in a top or bottom dock on a desktop layout. The count is `min(number of children, floor(width / column minimum))`; fewer than 2 means stacked. **Mockup:** `fitColumns`, lines 49 to 53; [`horizontal-panels.css` 2 to 18](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/horizontal-panels.css#L2-L18).
2. **Which view uses columns** is declared by the view, per tab: `static columns = { canvas: true, advanced: true }`, or `columns: true` in a `PanelSpec`. **New.** The mockup lists panel ids and tabs in one style sheet, which a registered panel cannot extend.
3. **Assignment.** Child `i` goes to column `i mod count`. Order within a column follows document order. A child never breaks across columns.
4. **Scrolling.** Each column scrolls on its own and has its own hints (`attachScrollHints` with `axes: ['y']`). The panel's content area does not scroll while columns are shown. Columns are separated by a 1 pixel line of the text colour at 16%, with 7 pixels of padding each side (2 at the outer edges).
5. **Reading and focus order** follow the document order of the children, which is row by row across the columns. With the modulo assignment this means Tab moves across before it moves down. See open question 1.
6. **Recomputing.** On a size change of the element or of the probe (the probe changes when the container query flips, even if the element's own width does not), at most once per frame; and at once when the child list changes.
7. **Nested columns.** An embedded group may hold a `HeliosColumns` of its own (the settings of an effect group below its enabling switch). The switch and the heading stay visible above; the inner columns take the remaining height. **Mockup:** [`horizontal-panels.css` 18 to 33](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/horizontal-panels.css#L18-L33).
8. **Things that keep the full width.** A table fills the panel and keeps its own virtual scroll; a single child is limited to 38rem; ordinary rows in a wide single column are limited to 36rem so that a label and its control stay near each other. **Mockup:** lines 37 and 43 to 46.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| panels-columns-01 | The Scene tab in a 1612 pixel bottom dock has three columns of about 520 pixels. | `reference/metrics.json`, "desktop, row dock", column width 520.3 |
| panels-columns-02 | Adding or removing a column does not reconnect any child: no `disconnectedCallback` runs, and a focused field keeps focus and its caret. | Port of `horizontal-panels.mjs` lines 27 to 58 (sibling boxes stay; scroll position kept) |
| panels-columns-03 | Three sections wrap into two columns when the row contracts. | Port of lines 70 to 87 |
| panels-columns-04 | Two panels in one row dock cross the column threshold independently. | Port of lines 88 to 94 |
| panels-columns-05 | A table in a row dock fills the panel's width. | Port of lines 95 to 102 |
| panels-columns-06 | On a phone the same body is stacked and the page does not scroll sideways. | Port of lines 142 to 147 |
| panels-columns-07 | `attachShadow` is called in `HeliosColumns.js` and in no other file under `src/ui`. | Source-rule test |
| panels-columns-08 | `aria-labelledby` from a control in one column to a label in another resolves. | Accessible name query |

---

## 7. Sections that open as panels

A group of a view can be opened as a panel of its own, so that the user can keep it in sight while working elsewhere: Shading, Ambient occlusion, Camera, Legends, Filters.

### Reference

- **Mockup:** `sections` in a panel definition ([`panel-registry.js` 35 to 42](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/panel-registry.js#L35-L42)); `ui.part(id, title, ...)`; `detach` and `refreshOwner` in [`studio.js` 314 to 331](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L314-L331); the second half of `paint`, [554 to 577](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L554-L577).
- **Picture:** [`component-detached-section`](reference/images/component-detached-section.png).

### Declaration

```js
ui.panels.register({
  id: 'scene',
  name: 'Scene & effects',
  tabs: { canvas: 'Scene', camera: 'Camera', advanced: 'Rendering' },
  sections: {
    shading:   { name: 'Shading',           tab: 'canvas' },
    occlusion: { name: 'Ambient occlusion', tab: 'canvas' },
    camera:    { name: 'Camera',            tab: 'camera' },
  },
  view: SceneView,
});
```

Each section id is also a panel id: `ui.open('shading')` opens the section as a panel. A section id must be unique among panel ids, and its tab must exist. **Mockup:** the registry throws otherwise (lines 36 to 37 and 43 to 46).

### Behaviour

1. **Detaching.** The detach button of the group ([04](04_settings.md#5-heliossettinggroup)) dispatches `helios-section-detach`. The workspace opens the section's panel, pinned. If the section has no saved place, it opens in the side dock opposite its owner (owner on the left gives right; otherwise left). **Mockup:** `detach`, lines 319 to 331.
2. **One element, two homes.** The group element itself moves to the section's panel; it is not drawn twice. In the owner, a row takes its place: the section's name and "Show panel ↗". Pressing it focuses the section's panel and moves keyboard focus to its pin. **Mockup:** lines 568 to 577.
3. **The section's panel** has the section's name as its title, the owner's icon, no tabs, and the group shown without its heading bar or detach button ([04](04_settings.md#5-heliossettinggroup), `headingHidden`).
4. **Closing the section's panel** returns the group to the owner, if the owner shows that tab. **Mockup:** `hide` calls `refreshOwner`, line 270.
5. **The owner may be closed.** A section's panel works when its owner is closed, including after a session restore that opens only the section. The section's panel then asks the view to draw the owning tab into a detached scratch element, takes the group out of it, and aborts the scratch lifetime. **Mockup:** lines 555 to 565. With a view class this is `view.renderSection(sectionId, { signal })`, which built-in views implement directly without drawing the whole tab ([11_views_project_and_data.md](11_views_project_and_data.md)).
6. **Changing the owner's tab** leaves detached sections where they are.
7. **In a host's own layout** a section is mounted directly: `<helios-panel view="scene" section="shading">`.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| panels-section-01 | "Open Filters as a separate panel" opens a panel with the key `filters`, and the filter controls work there. | Port of `selection-filters.mjs` lines 56 to 61 |
| panels-section-02 | "Open Camera as a separate panel" opens the camera section; its controls drive the camera. | Port of `camera-orbit.mjs` lines 107 to 113 |
| panels-section-03 | While detached, the owner shows a "Show panel" row in place of the group, and the group element exists once in the document. | DOM count |
| panels-section-04 | Closing the section's panel puts the same element back in the owner. | Element identity |
| panels-section-05 | With the owner closed, restoring an arrangement that contains only `shading` shows the Shading controls bound to the engine. | Browser test |
| panels-section-06 | A section opened first from a left-docked owner appears in the right dock, pinned. | Browser test |
| panels-section-07 | Registering a section whose tab does not exist, or whose id equals an existing panel id, throws a `TypeError` naming the id. | Node test |

---

## 8. The panel registry

`ui.panels` is the `panels` collection of the registry ([architecture 8](01_architecture.md#8-registries)). The entry type `PanelSpec` and the render context are defined in [architecture 8.2](01_architecture.md#82-collections-and-their-entries). This section adds the rules of the collection.

### 8.1 Validation

`register(spec)` throws a `TypeError` when:

| Condition | Message names |
| --- | --- |
| `id` is not a string matching `^[a-z][a-z0-9._-]*$` | the id |
| `name` is empty | the id |
| neither `view` nor `render` nor `schema` is given | the id |
| a tab id is invalid or a tab label is empty | the tab |
| a section has no name or names a tab that does not exist | the section |

`group` is optional and defaults to `'View'` (the mockup requires it). A panel without `tabs` has one tab, `main`, labelled with the panel's name. **Mockup:** [`panel-registry.js` 12 to 23](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/panel-registry.js#L12-L23).

Registering an id twice: the mockup throws (`Duplicate panel id`, line 45; asserted in `studio-panel.mjs` lines 88 to 97). The library keeps that protection against accidents, in every collection ([architecture 8.1](01_architecture.md#81-uiregistry)): `register` throws for a duplicate unless `{ replace: true }` is passed, and `ui.panels.set(id, spec)` is the short form that always replaces. A host's workspace can still shadow a built-in panel without either, because built-ins are in the parent registry.

### 8.2 Three ways to give content

| Field | Content |
| --- | --- |
| `view: SomeView` | a class that extends `HeliosView` ([11](11_views_project_and_data.md)) |
| `render(context)` | a function that fills `context.body`. It may return a cleanup function; `context.signal` aborts at the same time. |
| `schema` | a settings schema, drawn by `HeliosSettingsView` ([04](04_settings.md#8-heliossettingsview-and-the-schema)) |

All built-in panels use the same contract as a host's. **Mockup:** the comment at [`builtin-panels.js` 6](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/builtin-panels.js#L6).

### 8.3 Opening

`ui.open(id, { tab?, pin?, place?, params? })`. `params` is handed to the view (`activate({ tab, signal, params })`) and says what to show inside the tab: `{ channel: 'size' }` for Mapping & style, `{ focus: 'orbit-axis' }` for the camera ([12](12_views_appearance_and_output.md)). A view ignores keys it does not know. **Mockup:** `show`, [`studio.js` 515 to 526](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L515-L526).

1. If the panel is not open, every open panel that is not pinned is closed first. Opening a panel from the navigation rail therefore replaces the previous one, unless the user pinned it.
2. The panel opens where it was last (its saved state), else in the right dock.
3. It becomes the focused panel and is scrolled into view: if its column scrolls and the panel is partly out of view, the panel starts at the top of the column; otherwise its header is brought into view with the least movement. **Mockup:** `reveal`, lines 529 to 538.
4. On a phone, a sheet at its smallest size grows to half height.
5. With no document open, any id opens the Workspace panel's overview instead (the mockup's empty state, line 516). The condition is a capability, `requires: ['network']`, checked by the workspace ([architecture 8.3](01_architecture.md#83-capabilities)).

`ui.close(id)`, `ui.toggle(id)`, `ui.isOpen(id)`, `ui.panel(id)` (the `HeliosPanel` element, or `undefined`).

### 8.4 A panel registered late

A saved arrangement may name a panel that is not registered: an extension that loads after the workspace, or one that is not installed here. Its saved state is kept aside. When the panel is registered, it opens with that state. If it never is, the state is written back unchanged when the arrangement is saved, so an installation without the extension does not lose the user's layout. **Mockup:** `awaitingRegistration`, [`studio.js` 77, 226, 244 to 245 and 939 to 942](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L244-L245); `studio-panel.mjs` lines 132 to 188.

The navigation rail updates when the registry changes, without a reload. **Mockup:** `onPanelRegistration`; `studio-panel.mjs` lines 87 to 100.

### 8.5 Built-in panels

| Id | Name | Rail label | Group | Width | Tabs | Sections |
| --- | --- | --- | --- | --- | --- | --- |
| `workspace` | Workspace | Overview | Project | 322 | `contents` Overview, `import` Import, `history` History | |
| `data` | Network data | Data | Data | 390 | `network`, `nodes`, `edges`, `fields` Attributes | |
| `inspect` | Inspect & select | Inspector | Data | 322 | `inspect` Inspector, `select` Selection, `filter` Filters, `states` Interaction styles | `filters` |
| `analyze` | Analyze | Analyze | Data | 322 | `metrics` Analysis | |
| `mapping` | Mapping & style | Mapping | View | 390 | `nodes`, `edges`, `labels`, `density`, `legends` | `legends` |
| `layout` | Layout | Layout | View | 322 | `layout` | |
| `scene` | Scene & effects | Scene | View | 322 | `canvas` Scene, `camera` Camera, `advanced` Rendering | `shading`, `occlusion`, `camera` |
| `export` | Export | Export | Output | 322 | `figure`, `network`, `workspace` | |

**Mockup:** [`builtin-panels.js` 12 to 105](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/builtin-panels.js#L12-L105). The mockup's ids `explore`, `style`, `motion` and `output` become `inspect`, `mapping`, `layout` and `export`. The old ids are accepted by `ui.open` and when reading a saved arrangement, so that arrangements saved by the mockup's deployment load.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| panels-registry-01 | A panel registered after the workspace started appears in the rail without a reload. | Port of `studio-panel.mjs` lines 87 to 100 |
| panels-registry-02 | Registering the same id again throws; with `{ replace: true }` it replaces and open panels of that id are drawn again. | Port of lines 88 to 97, plus a browser test |
| panels-registry-03 | Opening a second panel from the rail closes an unpinned first one and aborts its lifetime; a pinned one stays. | Port of lines 112 to 119 |
| panels-registry-04 | A panel registered before the workspace restores its arrangement opens with its saved tab and its saved field values. | Port of lines 132 to 151 |
| panels-registry-05 | Two extension panels in different docks: saving, then loading without the extension, then with it again, restores both placements, the pin and the values. | Port of lines 153 to 188 |
| panels-registry-06 | `ui.open('style')` opens the Mapping panel. | Browser test |
| panels-registry-07 | Each row of the table in 8.5 matches `ui.panels.get(id)`: name, short name, group, width, tab ids in order, section ids. | Node test over the table |

---

## 9. What a panel saves

```ts
interface PanelState {
  key: string;            // panelId
  tab: string | null;
  dock: 'left' | 'right' | 'top' | 'bottom' | 'float' | 'external';
  pinned: boolean;
  width: number;          // 240 to 650
  x?: number; y?: number; // window position, as chosen (not as clamped to the viewport)
  height?: number | null; // window height chosen with the grip
  collapsed?: boolean;    // New: Current keeps it, the mockup has no collapse
}
```

**Mockup:** `panelState`, [`studio.js` 211 to 216](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L211-L216). **Current:** `Panel.serializeState()` returns `{ position, lastFreePosition, dock, width, collapsed }` ([`Panel.js` 230 to 266](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/Panel.js#L230-L266)); `restoreState` accepts that shape too and maps `position` to `x` and `y`, and `dock: 'free'` to `'float'`.

Rules:

1. `serializeState()` returns this object; `restoreState(state)` applies what it finds and ignores unknown fields.
2. The state of a closed panel is kept (the mockup's `placements`), so that it reopens where it was, with the tab it showed. **Mockup:** `hide`, line 264.
3. A panel does not write anywhere. It dispatches `helios-state-change`; the arrangement model stores the states under `ui.arrangement` ([07](07_docks_and_arrangement.md)).
4. The values of the controls inside the panel are not part of this state. They are settings ([architecture 7](01_architecture.md#7-settings-and-state-binding)).
5. Scroll position and open disclosures are session state, not saved to a file ([04](04_settings.md#6-heliosdisclosure)).

| # | Check | How to verify |
| --- | --- | --- |
| panels-state-01 | Close a panel on its second tab in the left dock, reopen it: left dock, second tab. | Browser test |
| panels-state-02 | `restoreState` with the 0.12 shape (`{ position: { x, y }, dock: 'free', width, collapsed }`) gives a floating panel at that position. | Node test |
| panels-state-03 | A window position saved while the window was clamped to a small viewport is the chosen position, not the clamped one. | Port of `float-fit.mjs` lines 78 to 87 (a narrower window moves the panel left; it returns when the window grows) |

---

## 10. Tests to port

| Existing test | What it covers | Becomes |
| --- | --- | --- |
| `heliosweb-dev/tests/adaptive-tabs.mjs` (159 lines, three engines) | the fit algorithm at five widths and in three places, captions, keyboard, text-only tabs, phone targets, rail labels | panels-header-02, 03; panels-tabs-01 to 09 |
| `heliosweb-dev/tests/scroll-hints.mjs` (184 lines) | hints in panels, columns, the rail and any region; pressing; touch sizes | panels-scroll-01 to 06; panels-header-04 |
| `heliosweb-dev/tests/inner-scroll.mjs` | a table fills its panel; hints of tables and lists inside a panel | panels-scroll-07, 08; the table side is in [09_data_and_charts.md](09_data_and_charts.md) |
| `heliosweb-dev/tests/horizontal-panels.mjs` (155 lines) | columns, shared row dock, tables at full width, phone layout | panels-columns-01 to 06 |
| `heliosweb-dev/tests/studio-panel.mjs` (lines 76 to 188) | registration, duplicate ids, lifetimes, replacing unpinned panels, late registration, placements kept without the extension | panels-panel-02 to 04; panels-registry-01 to 05 |
| `heliosweb-dev/tests/studio-extension-guide.mjs` | both examples of the extension guide run against an open workspace | extend-08 in [15](15_extending_and_reuse.md) |
| `heliosweb-dev/tests/selection-filters.mjs` lines 56 to 61, `camera-orbit.mjs` lines 107 to 113 | detached sections | panels-section-01, 02 |
| `helios-web/tests/interface-persistence.spec.js`, `interfaceMobileUi.test.js`, `ui-boot-no-errors.spec.js` | the current panel: collapse, the `dock` attribute, saved state, the phone flow, a boot without errors | panels-panel-08, 09; panels-state-02. The remaining cases run against the deprecated layer ([14_compatibility.md](14_compatibility.md)). |

---

## 11. Open questions

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | Column assignment. The mockup deals children round-robin (child `i` to column `i mod count`), so reading and Tab order run across the columns while the eye reads down a column. The alternative is to fill columns in order (the first third of the groups in the first column), which makes visual and DOM order agree but lets column heights differ more. | Fill in order, balancing by measured height: start a new column when the running height passes the total divided by the count. It keeps Tab order equal to reading order, which is an accessibility requirement (WCAG 2.4.3), and gives columns of similar height. This is a deliberate difference from the mockup; panels-columns-03 is ported with the new expected placement. |
| 2 | Escape closing an unpinned floating panel, and F6 cycling panels, are new. | Keep F6. Make Escape-to-close a setting of the workspace, off by default in the first release, because a stray Escape that closes a panel is costly. |
| 3 | Collapse exists in the current library and not in the mockup. | Keep the feature and the API. Show the button only in the `panels` preset and in host mounts (`collapsible`). |
| 4 | Should `register` throw on a duplicate id (mockup) or replace silently? | Throw unless `{ replace: true }`, as specified in 8.1. An accidental clash between two extensions is then loud, and a deliberate override is one word. |
