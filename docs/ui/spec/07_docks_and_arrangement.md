# Docks and arrangement

This file specifies where panels are and how they get there: the frame of the workspace, the model that holds the arrangement, the side docks, the rows above and below the graph, the dividers that resize them, the corner rule between a row and a side dock, dragging a panel to a dock, the arrange dialog, named arrangements, what the engine is told about the space the docks cover, and panels a host places itself.

Read [00_conventions.md](00_conventions.md), [01_architecture.md](01_architecture.md), [05_panels.md](05_panels.md) and [06_windows_and_overlays.md](06_windows_and_overlays.md) first.

- **Mockup:** `arrangeSnapshot`, `restore`, `place`, `resizeDock` and `placement` in [`studio.js` 217 to 412](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L217-L412) and `arrangementsMenu` at [672 to 698](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L672-L698); [`panel-drag.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/panel-drag.js); [`dock-resize.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/dock-resize.js) and [`dock-resize.css`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/dock-resize.css); [`row-ends.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/row-ends.js); [`dock-slots.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/dock-slots.js); the grid at [`studio.css` 569 to 611](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L569-L611); [`dock-surfaces.css`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/dock-surfaces.css).
- **Current:** [`PanelManager.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/PanelManager.js) (left and right docks, drag to dock, reorder within a dock, shared dock width), [`docking.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/docking.js), [`resize.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/resize.js); unit tests `tests/ui-docking.test.js` and `tests/ui-resize.test.js`.
- **Pictures:** [`shell-default`](reference/images/shell-default.png), [`shell-four-docks`](reference/images/shell-four-docks.png), [`shell-float`](reference/images/shell-float.png), [`shell-narrow`](reference/images/shell-narrow.png), [`shell-arrangement-inspect-data`](reference/images/shell-arrangement-inspect-data.png), [`shell-arrangement-design-figure`](reference/images/shell-arrangement-design-figure.png), [`component-dock-drag-guide`](reference/images/component-dock-drag-guide.png), [`component-placement-menu`](reference/images/component-placement-menu.png), [`component-placement-menu-row`](reference/images/component-placement-menu-row.png), [`component-arrangements-menu`](reference/images/component-arrangements-menu.png).

## Contents

| # | Part | Tag or file | Replaces in 0.12 |
| --- | --- | --- | --- |
| 1 | [The frame of the workspace](#1-the-frame-of-the-workspace) | | the dock layout of `PanelManager` |
| 2 | [`ArrangementModel`](#2-arrangementmodel) | `docks/ArrangementModel.js` | `PanelManager` state, `docking.js` |
| 3 | [`HeliosDock`](#3-heliosdock) | `helios-dock` | `.helios-ui-dock--left`, `--right` |
| 4 | [`HeliosDockRow`](#4-heliosdockrow) | `helios-dock-row` | none (top and bottom docking is disabled today) |
| 5 | [`HeliosDockResizer`](#5-heliosdockresizer) | `helios-dock-resizer` | the resize handle, `resize.js` |
| 6 | [`HeliosRowEnds`](#6-heliosrowends) | `helios-row-ends` | |
| 7 | [`DockDrag` and `HeliosDockGuide`](#7-dockdrag-and-heliosdockguide) | `docks/DockDrag.js`, `helios-dock-guide` | drag and reorder in `PanelManager` |
| 8 | [The arrange dialog of a panel](#8-the-arrange-dialog-of-a-panel) | `docks/arrangePanel.js`, `helios-dock-choices` | |
| 9 | [Named arrangements](#9-named-arrangements) | `docks/arrangements.js` | |
| 10 | [What the engine is told](#10-what-the-engine-is-told) | `docks/insets.js` | `getDockInsets`, `onDockMetricsChange` |
| 11 | [Narrow and phone layouts](#11-narrow-and-phone-layouts) | | `setResponsivePresentation` |
| 12 | [Panels a host places itself](#12-panels-a-host-places-itself) | | the `container` option |
| 13 | [Compatibility](#13-compatibility) | | |
| 14 | [Tests to port](#14-tests-to-port) | | |
| 15 | [Open questions](#15-open-questions) | | |

Files are in `src/ui/components/docks/`.

---

## 1. The frame of the workspace

```
 ┌──────┬─────────────────────────────────────────────────────────────┐
 │      │ top row                                  ◂grip   grip▸      │  row 1: fit-content(top limit)
 │      ├───────────┬─────────────────────────────────┬───────────────┤
 │ rail │ left dock │                                 │ right dock    │  row 2: the canvas area
 │      │ (column,  │          graph                  │ (column,      │
 │      │  scrolls  │          canvas toolbar         │  scrolls      │
 │      │  as one)  │          windows                │  as one)      │
 │      ├───────────┴─────────────────────────────────┴───────────────┤
 │      │ bottom row                                                  │  row 3: fit-content(bottom limit)
 └──────┴─────────────────────────────────────────────────────────────┘
  column 1: auto      column 2: minmax(0, 1fr)
```

Rules, all **Mockup** ([`studio.css` 569 to 611](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L569-L611), [`dock-surfaces.css` 72 to 87](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/dock-surfaces.css#L72-L87)):

1. **The graph is drawn once, under everything.** The render canvas fills the whole workspace. Docks, rows, the toolbar and windows lie over it. A glass surface therefore shows the graph behind it, and no dock change resizes the render canvas. **Mockup:** `#graph { position: fixed; inset: 0 }`; `dock-stability.mjs` asserts that the render canvas has the size of the window in both phone orientations (lines 191 to 195) and does not change when the tabs of a row are switched (lines 73 to 78).
2. **The side docks share the grid cell of the canvas area.** The left dock is aligned to its start, the right dock to its end. A dock is as wide as its panels (`width: max-content`) and at most 42% of the canvas area. An empty dock takes no space and no pointer events.
3. **The rows are grid rows of their own**, above and below the canvas area, each at most its limit: `min(the chosen height or 34dvh, 100dvh × the row fraction)`. The row fraction is 0.5, or 0.36 when both rows are in use.
4. **The canvas area** is what is left between the docks. The toolbar, the notice and new windows are placed in it. Its insets are given to the engine (section 10).
5. **Seams.** A dock draws the lines between its panels and at its edge towards the graph; panels have no border of their own ([05](05_panels.md#2-heliospanel), rule 9).
6. **Layers** follow the stacking tokens ([themes 4](02_themes_and_tokens.md#4-scale-tokens)).

The element structure, inside `HeliosWorkspace` ([13_shell_and_documents.md](13_shell_and_documents.md)):

```html
<helios-workspace>
  <helios-navigation-rail></helios-navigation-rail>
  <div class="helios-workspace__canvas-area"> … toolbar, notice … </div>
  <helios-dock side="left"></helios-dock>
  <helios-dock side="right"></helios-dock>
  <helios-dock-row side="top"></helios-dock-row>
  <helios-dock-row side="bottom"></helios-dock-row>
  <helios-row-ends row="top"></helios-row-ends>
  <helios-row-ends row="bottom"></helios-row-ends>
  <div class="helios-workspace__resizers"> four helios-dock-resizer </div>
  <div class="helios-overlay-layer"> window layer, guides, popovers, tooltips, notices </div>
</helios-workspace>
```

---

## 2. `ArrangementModel`

`docks/ArrangementModel.js`. Not an element. It has no DOM access, so it runs in Node tests. One per workspace, provided as the context `arrangement`.

The mockup keeps the arrangement in the DOM and in a few maps, and reads it back with `arrangeSnapshot` ([`studio.js` 217 to 228](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L217-L228)). The library keeps it in a model and makes the DOM follow, so that every change is one operation that can be tested, saved and undone.

### State

```ts
interface Arrangement {
  version: 2;
  focus: string | null;                     // panelId
  docks: {                                  // open panels, in order
    left: string[]; right: string[];        // top to bottom
    top: string[]; bottom: string[];        // start to end
    float: string[];                        // back to front
    external: string[];                     // panels a host placed (section 12)
  };
  panels: Record<string, PanelState>;       // open and remembered (closed) panels; see 05, section 9
  sideWidths: { left?: number; right?: number };       // 240 to 650
  rowHeights: { top?: number; bottom?: number };       // at least 96; undefined: fit the content
  rowEnds: { top: { left: boolean; right: boolean }; bottom: { left: boolean; right: boolean } };
                                            // true: the row has priority over that side dock (section 6)
  pending: PanelState[];                    // panels of ids that are not registered (05, section 8.4)
}
```

Differences from the mockup's snapshot, each read on import:

| Mockup field | Library |
| --- | --- |
| `panels: PanelState[]` in DOM order, with `dock` on each | `docks` lists the order; `panels[key].dock` still says where |
| `placements: PanelState[]` (closed panels) | entries of `panels` that are in no `docks` list |
| `width` on each side panel, kept equal by code | `sideWidths`, one number per side; `panels[key].width` is used for windows |
| `settings: controls.snapshot()` | not part of the arrangement: settings are in the settings store |
| `navExpanded` | not carried: the rail has one width ([08, section 6](08_bars_and_tools.md)) |
| `bottomHeight` (an older field) | read as `rowHeights.bottom`, as the mockup does (line 233) |

### Operations

Every operation is synchronous, validates its arguments, changes the state, and emits one `change` event. None touches the DOM.

| Operation | Effect |
| --- | --- |
| `open(key, { tab?, dock?, pin?, x?, y? })` | Opens a panel where it was last, else at `dock`, else on the right. Closes unpinned panels first when the panel was not open ([05](05_panels.md#83-opening)). Sets focus. |
| `close(key)` | Removes it from its dock list and keeps its state. Focus goes to the panel opened most recently. |
| `move(key, dock, { before?, x?, y? })` | Moves an open panel to another dock, or within one (`before` is the key it goes in front of; none means last). Moving to a side dock gives the panel that dock's width. |
| `reorder(key, delta)` | One step earlier (−1) or later (+1) within its dock |
| `resizeSide(side, width)` | Sets `sideWidths[side]`, clamped to 240 to 650 |
| `resizeRow(row, height)` | Sets `rowHeights[row]`, at least 96; `undefined` returns to fitting the content |
| `resizeWindow(key, { width?, height? })`, `moveWindow(key, x, y)` | For a floating panel |
| `setPinned(key, value)`, `setTab(key, tab)`, `setCollapsed(key, value)`, `setFocus(key)` | |
| `setRowEnd(row, side, across)` | Section 6 |
| `apply(arrangement)` | Replaces the whole state, after remembering the current one for `undo()` |
| `undo()` | Returns to the state before the last `apply`. One level. |
| `snapshot()` | A deep copy of the state, safe to serialise |
| `restore(snapshot)` | Replaces the state without touching `undo`. Accepts version 2, the mockup's shape, and the 0.12 shape (section 13). Panels whose id is not registered go to `pending`. |
| `subscribe(listener)` | Returns an unsubscribe function. The listener receives `{ operation, keys, state }`. |

### Rules

1. **A key is in at most one dock list.**
2. **Panels of one side dock have one width.** Moving a panel into a side dock that already has panels gives it that dock's width; moving it into an empty one makes its own width the dock's. **Mockup:** `place`, lines 282 to 283, and `resizeDock`, 337 to 341. **Current:** `_syncDockedWidths` and `_matchSideDockWidth` do the same.
3. **Docking pins.** A panel the user placed (by drag or by the arrange dialog) becomes pinned, so that opening another panel does not close it. **Mockup:** `commit` in the drag (line 466) and in `placement` (line 356).
4. **The model is the source.** The docks, the window manager and the sheet render from the model; a user gesture calls an operation, never moves an element directly. During a drag the element follows the pointer as a preview; the model changes once, on release.
5. **Storage.** The workspace writes `snapshot()` to the settings key `ui.arrangement` (scope `workspace`) after a change, at most once per animation frame, and restores from it on start and when a session is loaded. When the value reaches storage is the store's matter ([architecture 7](01_architecture.md#7-settings-and-state-binding)). **Mockup:** every change calls `scheduleDraft` (lines 184 to 190), which saves a draft of the document 1500 milliseconds after the last change (`queueDraft`, lines 172 to 183).
6. **Unknown fields are kept.** `restore` then `snapshot` returns unknown top-level fields unchanged, so a newer file survives an older build.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| docks-model-01 | Each operation gives the expected state and exactly one `change` event. | Node test, one case per row of the operations table |
| docks-model-02 | Opening a second panel closes an unpinned first one and keeps a pinned one. | Node test |
| docks-model-03 | Moving a 390 pixel panel into a side dock that holds a 322 pixel panel leaves both at 322; into an empty dock, the dock becomes 390. | Node test |
| docks-model-04 | `restore(snapshot())` is the identity, for an arrangement with all five places in use. | Node test with a deep comparison |
| docks-model-05 | A snapshot written by the mockup (a fixture captured from `f7f29cd`) restores to the same panels, tabs, places, widths, row heights and row ends. | Node test with the fixture `tests/fixtures/arrangement-mockup.json` |
| docks-model-06 | `apply` then `undo` returns the previous state; a second `undo` does nothing. | Node test |
| docks-model-07 | The file has no reference to `document`, `window` or an element. | Source-rule test |
| docks-model-08 | A snapshot with an unregistered panel id keeps that entry through restore and snapshot. | Node test (05, panels-registry-05) |

---

## 3. `HeliosDock`

`<helios-dock side="left|right">` · extends `HeliosElement` · `docks/HeliosDock.js`

A column of panels at one side of the canvas area.

### Reference

- **Mockup:** `#left` and `#right`; [`studio.css` 181 to 192 and 581 to 590](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L581-L590); the column rule at [`dock-surfaces.css` 78 to 87](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/dock-surfaces.css#L78-L87); the column's scroll hints at [`studio.js` 58 to 66](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L58-L66).
- **Current:** `.helios-ui-dock--left` and `--right` in `PanelManager`.
- **Pictures:** [`shell-default`](reference/images/shell-default.png), [`shell-four-docks`](reference/images/shell-four-docks.png).

### Behaviour

1. **Each panel takes the height it needs, and the column scrolls as one.** No panel in a side dock scrolls on its own; when the panels together are taller than the dock, the dock scrolls, with scroll hints over the column. Each panel is at least `--helios-ui-panel-min-height` (86 pixels). **Mockup:** the comment at `dock-surfaces.css` 79 to 80; `dock-stability.mjs` lines 48 to 67 and 101 to 133. The scrollbar is hidden. Hints and the wheel scroll the column. When a shorter tab replaces a taller one, the column preserves the current scroll offset up to the last panel header. Scrolling back up releases the extra space.
2. **Width.** The dock is as wide as `sideWidths[side]`, never more than 42% of the canvas area, and never more than 29% of the viewport in a window 801 to 1180 pixels wide. **Mockup:** `studio.css` 581 and 646 to 648.
3. **Extent.** The dock spans the canvas area's height. When a row has given up its corner (section 6), the dock extends over the row's height too.
4. **Bringing a panel into view** is the rule of [05, section 8.3](05_panels.md#83-opening).
5. **Empty.** A dock with no panels is not displayed and its resizer is hidden.
6. **Switching a tab keeps the others in place.** When a panel grows because a longer tab was chosen, the panels above it do not move. **Mockup:** `dock-stability.mjs` lines 85 to 96.

### Accessibility

Role `group` with the name "Left dock" or "Right dock" (strings `dock.left`, `dock.right`). Panels inside are regions ([05](05_panels.md#accessibility)).

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| docks-dock-01 | A panel shorter than the dock keeps the height it needs and its content does not scroll on its own. | Port of `dock-stability.mjs` lines 48 to 56 |
| docks-dock-02 | With a bottom row that has priority, the column ends at the row, scrolls by exactly what does not fit, and the last control can be reached above the row; the page itself does not scroll. | Port of lines 57 to 67 |
| docks-dock-03 | Two stacked panels in a short window: neither scrolls alone; the column scrolls more than 100 pixels; both move together; the hint down pages the column. | Port of lines 101 to 133 |
| docks-dock-04 | Choosing a longer tab in the upper panel grows it and keeps the header positions above it. | Port of lines 85 to 96 |
| docks-dock-05 | A side dock is never wider than 42% of the canvas area. | Bounding boxes at three viewport widths |

---

## 4. `HeliosDockRow`

`<helios-dock-row side="top|bottom">` · extends `HeliosElement` · `docks/HeliosDockRow.js`

A row of panels above or below the graph. **Current:** none; `computeDockMode` says "Top/bottom edge docking is intentionally disabled" ([`docking.js` 45 to 47](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/docking.js#L45-L47)). This is new behaviour in the library.

### Reference

- **Mockup:** `#top` and `#bottom`; [`studio.css` 591 to 610](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L591-L610); `setRowHeight` at [`studio.js` 69 to 75](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L69-L75); [`dock-slots.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/dock-slots.js); tests [`dock-geometry.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/dock-geometry.mjs) and [`row-ends.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/row-ends.mjs).
- **Pictures:** [`row-scene-canvas`](reference/images/row-scene-canvas.png), [`row-data-nodes`](reference/images/row-data-nodes.png), [`shell-arrangement-inspect-data`](reference/images/shell-arrangement-inspect-data.png).

### Behaviour

1. **Panels share the width equally.** The row is a grid with one column per panel, each `minmax(min(235px, 100%), 1fr)`. When the panels do not fit at 235 pixels each, the row scrolls sideways. **Mockup:** `studio.css` 593 to 598; `dock-geometry.mjs` lines 70 to 76.
2. **Expanded panels of a row share a height.** Collapsed panels show just the header against the dock edge. When all are collapsed the row shrinks to the headers. The expanded height is `rowHeights[side]` when the user chose one, else the height the content had when the first panel entered the row, at most the row limit (section 1, rule 3). The height does not change when a tab is switched; it is measured again only when every panel that was in the row has left. **Mockup:** `--initial-row-height` in `dock-slots.js` lines 9 to 18.
3. **Limits.** At least 96 pixels; at most the row fraction of the viewport height (0.5, or 0.36 with both rows in use). **Mockup:** `dockLimits`, [`dock-resize.js` 5 to 11](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/dock-resize.js#L5-L11).
4. **Inside a row, a panel uses columns** ([05, section 6](05_panels.md#6-helioscolumns)) and an inline header ([05, section 3](05_panels.md#3-heliospanelheader)) when it is at least 580 pixels wide.
5. **Width of the row.** By default a row spans the whole canvas area, over the side docks' corners. Section 6 changes that per corner.
6. **A table in a row** has no radius and fills the panel. **Mockup:** `dock-geometry.mjs` lines 30 to 37.

### Accessibility

Role `group`, named "Dock above the graph" or "Dock below the graph".

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| docks-row-01 | A panel in the bottom row starts at the canvas area's left edge, has its width, and ends at the bottom of the window; the right dock ends at the row's top. | Port of `dock-geometry.mjs` lines 24 to 37 |
| docks-row-02 | Two panels in the bottom row share the width: the first starts at the canvas edge, they touch, the second ends at the other edge, and both have one height. One resizer serves the row and none is inside a panel. | Port of lines 70 to 78 |
| docks-row-03 | Switching tabs in a row panel changes neither the row's box nor the render canvas. | Port of `dock-stability.mjs` lines 73 to 78 and `dock-geometry.mjs` lines 45 to 46 |
| docks-row-04 | Two panels in the top row have equal widths and touch. With both rows in use the canvas area keeps at least 240 pixels and neither row is taller than 36% of the viewport. | Port of `row-ends.mjs` lines 105 to 115; the 36% limit is a new bounding box check |
| docks-row-05 | The render canvas has the size of the workspace with a panel in each of the four docks, and in both phone orientations. | Port of `dock-stability.mjs` lines 191 to 195 for the phone; the four docks are a new bounding box check |

---

## 5. `HeliosDockResizer`

`<helios-dock-resizer side="left|right|top|bottom">` · extends `HeliosElement` · `docks/HeliosDockResizer.js`

The divider between a dock and the graph. Dragging it changes the dock's width or the row's height.

### Reference

- **Mockup:** `mountDockResizers`, [`dock-resize.js` 13 to 122](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/dock-resize.js#L13-L122); [`dock-resize.css`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/dock-resize.css).
- **Current:** a `.helios-ui-resize-handle` inside each panel, on the edge towards the graph; `computeResizedWidth` ([`resize.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/resize.js)).

### Anatomy

An 8 pixel wide strip along the dock's edge towards the graph, lying on the dock's side of the edge. In its middle, a 2 pixel line, `min(32px, 65%)` long, radius 2, colour `--helios-ui-border-strong` (`#526675` measured), and `--helios-ui-active` when hovered, focused or pressed. Cursor `ew-resize` or `ns-resize`. `touch-action: none`.

The four resizers are children of one layer of the workspace, not of the docks: panels can then move between docks without rebuilding them. **Mockup:** the comment at `dock-resize.js` line 2.

### Behaviour

1. **Dragging** sets the size to `start size ± pointer movement`, rounded and clamped to the limits (240 to 650 for a side; 96 to the row limit for a row). The model changes as the pointer moves (`resizeSide` or `resizeRow`); it is written to storage once, on release.
2. **Cancelling.** Escape, `pointercancel`, a lost capture, or the window losing focus return the size at the start. **Mockup:** lines 69 to 100.
3. **A press without movement changes nothing.** **Mockup:** line 64.
4. **Position.** The resizer is placed from the dock's measured box after every layout change of a dock or the canvas area (one `ResizeObserver` and one `MutationObserver` on the docks, at most once per frame). It is hidden when its dock is empty or the layout is not desktop. **Mockup:** `update`, lines 101 to 119; the observers at [`studio.js` 926 to 936](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L926-L936).

### Keyboard

The resizer is focusable.

| Key | Action |
| --- | --- |
| ArrowLeft, ArrowRight (side) or ArrowUp, ArrowDown (row) | 16 pixels in that direction; with Shift, 1 pixel. The arrow moves the divider the way it points, so for the right dock ArrowLeft makes the dock wider. |
| Home, End | Smallest and largest size. **New** |

**Mockup:** lines 40 to 50; `dock-geometry.mjs` lines 41 to 51 and 98 to 100.

### Accessibility

Role `separator`, `aria-orientation` (vertical for a side, horizontal for a row), `aria-controls` the dock, the name "Resize left dock" (and right, top, bottom), `aria-valuemin`, `aria-valuemax` and `aria-valuenow` in pixels. Focus outline 1 pixel, inside. **Mockup:** lines 26 to 31 and 109 to 111.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| docks-resizer-01 | The bottom resizer has `aria-orientation="horizontal"`; ArrowDown makes the row 16 pixels shorter; the value survives a reload. | Port of `dock-geometry.mjs` lines 41 to 51 |
| docks-resizer-02 | ArrowLeft on the right resizer widens both panels of the right dock by 16. Dragging it 31 pixels to the left widens them by 31 more, and Escape during that drag restores the width before it. | Port of lines 98 to 108 |
| docks-resizer-03 | A drag ended with Escape writes nothing to storage; a drag ended by release writes once. | Browser test with a storage spy |
| docks-resizer-04 | No resizer is visible for an empty dock or in the phone layout. | Role query count |
| docks-resizer-05 | `aria-valuenow` equals the dock's measured size after a drag. | Attribute check |
| docks-resizer-06 | The right resizer starts at the top of its dock and has the dock's height; exactly one resizer exists per dock in use. | Port of lines 86 to 97 |

---

## 6. `HeliosRowEnds`

`<helios-row-ends row="top|bottom">` · extends `HeliosElement` · `docks/HeliosRowEnds.js`

Where a row meets a side dock, one of them has the corner. By default the row has it: the row spans the full width and the side dock ends at the row. The user can give a corner to the side dock, so that a tall inspector keeps its full height and the row is shorter.

### Reference

- **Mockup:** `createRowEnds`, [`row-ends.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/row-ends.js); the grid rules at [`studio.css` 589 to 590 and 601 to 610](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L601-L610); the grips at [779 to 800](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L779-L800); test [`tests/row-ends.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/row-ends.mjs).
- **Picture:** [`shell-four-docks`](reference/images/shell-four-docks.png).

### State

`rowEnds[row][side]` is `true` when the row has priority over that side dock (the default) and `false` when the side dock has it.

| `rowEnds.bottom.right` | Result |
| --- | --- |
| `true` | The bottom row runs under the right dock. The right dock ends at the row's top. |
| `false` | The right dock runs down to the bottom edge. The row ends at the dock's left edge, but only while the dock is tall enough to reach the row (rule 2). |

### Anatomy

At each end of a row that has a side dock beside it, a grip: 11 pixels wide, `min(46px, 90%)` high, centred on the row's height, radius 3, showing two thin vertical lines (3 by 22 pixels); a wash on hover, focus and while dragged; cursor `ew-resize`.

### Behaviour

1. **Pressing a grip** toggles the corner. **Dragging** it sets the corner by position: the row has priority while the pointer is outside the side dock's middle, towards the window edge (for the left dock: left of its middle). A drag of less than 4 pixels is a press. Escape or a lost capture restores the state at the start. **Mockup:** lines 52 to 92.
2. **An unused corner belongs to the row.** With the side dock given priority, the bottom row is shortened only while the side dock's panels really reach down to the row. When the dock is shorter, the row uses the vacant corner. For the top row the side dock always starts at the top, so the row is always shortened. **Mockup:** `overlapsBottom` and `updateOverlap`, lines 15 to 26; `data-bottom-overlaps-left` in the grid rules; `dock-stability.mjs` lines 78 to 83.
3. **The grip is shown** only when both the row and that side dock have panels.
4. **The same choice is in the arrange dialog** of a panel that is in a row: two switches, "Priority over left dock" and "Priority over right dock" (section 8). **Mockup:** `options`, lines 105 to 120.
5. **A dragged panel's preview** uses the same rule, so the preview is where the panel will be. **Mockup:** `bounds`, lines 27 to 35, passed to the drag as `rowBounds`.

### Accessibility

Each grip is a toggle button with `aria-pressed` (true: the row has priority) and the name "Give top row priority over left dock" (and the other three). Tooltip: the name, then "· drag or click" (string `rowEnds.hint`). **Mockup:** lines 46 to 48.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| docks-ends-01 | A panel dragged to the top edge docks above and the two side docks keep their panels. | Port of `row-ends.mjs` lines 42 to 51 |
| docks-ends-02 | Dragging the top row's left grip to the inner side of the left dock gives the dock the corner (`aria-pressed` false); Enter on the right grip does the same on the right. Both side docks then start at the top of the window and the row lies between them. A press on the bottom row's left grip shortens that row only when the left dock reaches down to it. | Port of lines 52 to 75 |
| docks-ends-03 | With side priority, a row whose side dock is short still occupies the unused corner. | Port of lines 76 to 103, and `dock-stability.mjs` lines 79 to 83 |
| docks-ends-04 | A wide row shows the full panel title without an ellipsis. | Port of `row-ends.mjs` lines 84 to 92 |
| docks-ends-05 | In the phone layout one panel is visible, no grip is visible, and the page does not scroll sideways. | Port of lines 124 to 130 |
| docks-ends-06 | The saved arrangement holds the four values, and they are in force again after a save and a reload. | docks-model-04, and a port of lines 116 to 123 |

---

## 7. `DockDrag` and `HeliosDockGuide`

`docks/DockDrag.js` (not an element) and `<helios-dock-guide>` · extends `HeliosElement` · `docks/HeliosDockGuide.js`

Dragging a panel by its header lifts it into a window that follows the pointer. Dropping it leaves it floating, or docks it where the guide shows.

### Reference

- **Mockup:** `enablePanelDragging`, [`panel-drag.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/panel-drag.js#L8-L200); guide styles at [`instruments.css` 50 to 63 and 141 to 142](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/instruments.css#L50-L63); tests [`dock-push.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/dock-push.mjs), [`dock-geometry.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/dock-geometry.mjs) lines 53 to 68, [`float-fit.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/float-fit.mjs) lines 115 to 126.
- **Current:** `PanelManager` snaps a free panel to the left or right dock when it comes within 18 pixels of that edge (`computeDockMode`), shows a drop line while reordering inside a dock, and lets a panel be dragged out of a dock.
- **Picture:** [`component-dock-drag-guide`](reference/images/component-dock-drag-guide.png).

### The guide

```
                         ┌ Dock above ┐
 ┌───────────┐                                          ┌────────────┐
 │▮ Dock left│            (the lifted panel             │ Dock right▮│
 └───────────┘             follows the pointer)         └────────────┘
                         ┌ Dock below ┐
   ░░░░░░░░░░░░   preview: where the panel will be     [ Dock right ]  hint beside the pointer
```

| Part | Appearance |
| --- | --- |
| markers | four labels, "Dock left", "Dock right", "Dock above", "Dock below", at the middle of each edge of the canvas area, 10 pixels in; a dashed 1 pixel border, a small diagram of the side before the text; font 550 12px. The marker of the current target is hidden, because the preview shows it. |
| preview | In an empty dock: a rectangle the size the panel will have, 1 pixel line and a fill of `--helios-ui-guide-fill`. In a dock with panels: a 4 pixel bar of `--helios-ui-guide-border` at the seam where the panel will be inserted. |
| hint | a small label beside the pointer with the name of the target, or "Float panel" when there is none |
| receiving dock | its panels' content is dimmed (brightness 0.65) |

The guide is `aria-hidden` and ignores the pointer. It is not shown in the phone layout, where panels are not dragged.

### The algorithm

1. **Start.** A primary-button press on the header's `dragArea` in the desktop layout. `preventDefault` on the press, so no text is selected. The drag begins after the pointer moved 6 pixels. **Mockup:** lines 10 to 20 and 77.
2. **Lift.** The panel becomes a window at the place where it was, keeping its size; the pointer keeps its offset inside the header (at most the panel's width minus 12). The panel is solid while it moves ([05, rule 2](05_panels.md#rules)). **Mockup:** lines 78 to 85.
3. **Follow.** The window follows the pointer, kept inside the workspace: its left edge between 0 and the width minus its own width; its top between 0 and the height minus the header's height. A panel taller than the space below it therefore stops only when its header reaches the bottom edge. **Mockup:** lines 87 to 90.
4. **Target.** The first that applies:
   1. the pointer is over a marker: that side;
   2. the pointer is over a dock that has panels (with a margin of 6 pixels, 10 below): that dock;
   3. the pointer is within 4 pixels of the bottom or top edge of the window: bottom or top (in full screen the pointer cannot leave the window, so reaching the edge is the push);
   4. the pointer is within 80 pixels of the left or right edge of the canvas area: left or right;
   5. the panel is **pushed** past where it stops: that side (step 5);
   6. otherwise none: the panel will float.

   **Mockup:** lines 91 to 113.
5. **Push.** For each side, how far the pointer has carried the panel past the place where it stopped: left and right 12 pixels, top and bottom 24. The measure starts from where the panel met the edge, wherever the header was grabbed; an edge of the panel that was already outside when it was lifted counts only once it is pushed further. Easing off releases the target, so a panel can still float flush with an edge. **Mockup:** `pushToDock`, lines 2 to 4, and `pushedSide`, lines 51 to 72; `dock-push.mjs`.
6. **Insertion point.** In a dock with panels, the panel goes before the first panel whose middle is after the pointer (along the dock's direction), else last. **Mockup:** lines 126 to 131.
7. **Preview size.** In a row: the row's height (or, for an empty row, the least of the panel's content height, the row's chosen height or 34% of the viewport, and 50% of the viewport), and the width the row will have by the corner rule (section 6). In a side dock: the panel's width, at most 42% of the canvas area and at most 29% of a window up to 1180 pixels wide. **Mockup:** lines 132 to 157.
8. **Drop.** With a target: `arrangement.move(key, side, { before })`. Without: `arrangement.move(key, 'float', { x, y })` at the place where it was dropped, fitted to the workspace ([06](06_windows_and_overlays.md#1-helioswindow)). The panel becomes pinned. **Mockup:** `finish`, lines 161 to 184.
9. **Cancel.** Escape, `pointercancel` or the window losing focus put the panel back where it was: the same dock, the same position among its neighbours, the same width. **Mockup:** lines 165 to 169 and 192 to 198.

### Keyboard

There is no keyboard drag. The arrange dialog (section 8) reaches every place a drag can, and the resizers and row grips have their own keys.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| docks-drag-01 | Dragging a panel by its title selects no text, lifts it to a window, and shows "Float panel" beside the pointer. | Port of `dock-geometry.mjs` lines 53 to 60 and `float-fit.mjs` line 122 |
| docks-drag-02 | At the bottom edge the preview spans the canvas area; dropping docks the panel there with the row height it had. | Port of lines 61 to 68 |
| docks-drag-03 | Held near its left end, a panel carried to the right edge meets the frame with the pointer far inside; it still floats; pushed 12 pixels further it shows "Dock right"; easing off returns to floating. | Port of `dock-push.mjs` lines 51 to 66 |
| docks-drag-04 | A panel that is wider when lifted than when docked starts outside the frame; that is not a push until it is pushed further. | Port of lines 68 to 89 |
| docks-drag-05 | On the left the frame is the edge of the graph beside the rail. | Port of lines 91 to 101 |
| docks-drag-06 | Resting against the top edge the panel floats; with the pointer at the edge of the window it docks above. Hanging below the window is not a push; 24 pixels past the place where the header stops docks below. | Port of lines 103 to 124 |
| docks-drag-07 | Escape during a drag returns the panel to its dock, its place among its neighbours and its width. | Port of lines 125 to 127 |
| docks-drag-08 | Dropping between two panels of a dock inserts the panel at the seam the bar showed. | Browser test with three panels |
| docks-drag-09 | The model changes once per drag, on release. | Count `change` events |
| docks-drag-10 | The guide adds nothing to `document.body`. | core-overlay-02 |
| docks-drag-11 | A window keeps its size while it is dragged, even past the bottom edge. Dropped with only its header in view, it moves up into view and its content scrolls. | Port of `float-fit.mjs` lines 115 to 126 |

---

## 8. The arrange dialog of a panel

`docks/arrangePanel.js` builds the content; `<helios-dock-choices>` · extends `HeliosControl` · `docks/HeliosDockChoices.js` is the grid of places.

The arrange button of a panel header (three dots) opens a dialog titled with the panel's name. It is the keyboard and touch path to everything a drag does.

### Reference

- **Mockup:** `placement`, [`studio.js` 343 to 412](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L343-L412); styles at [`instruments.css` 144 to 146](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/instruments.css#L144-L146).
- **Pictures:** [`component-placement-menu`](reference/images/component-placement-menu.png) (a panel in the right dock), [`component-placement-menu-row`](reference/images/component-placement-menu-row.png) (a panel in a row).

### Content, in order

| Part | Shown | Detail |
| --- | --- | --- |
| Places | always | `HeliosDockChoices`: five toggle buttons in two columns, each with a small diagram of the workspace with that place filled: "Attach left", "Attach right", "Attach above graph", "Attach below graph", "Float on canvas". The current place is pressed. Choosing one moves the panel, pins it and closes the dialog. Buttons are at least 42 pixels high. |
| Pin | when `pinnable` | A row: "Keep panel open", or "Unpin panel" when pinned |
| Size | in a dock or a window | A heading "Width" (side dock or window) or "Height" (row), and a slider over the limits of section 5. Its name is "Dock width", "Dock height" or "Panel width". The dock follows as the slider moves. |
| Corners | in a row | Two switches: "Priority over left dock", "Priority over right dock" |
| Order | in a dock with more than one panel | A heading "Stack order" and two buttons, "Earlier" and "Later"; each is disabled at its end |
| Return | for a section's panel | A row "Return to {owner}": closes this panel and opens the owner at the section's tab |
| Sections | for a panel with sections | A heading "Open as separate panel" and one row per section, with "Open" when it is already detached |

### `HeliosDockChoices`

A control whose value is a place: `'left'`, `'right'`, `'top'`, `'bottom'`, `'float'`. Property `options` limits the places offered (a host layout with no rows passes `['left', 'right', 'float']`). Role `radiogroup` with one tab stop and arrow keys, as `HeliosSegmented` ([03](03_controls.md#6-heliossegmented)). **New:** the mockup uses five separate toggle buttons with `aria-pressed`; a radio group states that exactly one is chosen.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| docks-arrange-01 | "Arrange Mapping & style", then "Attach below graph", moves the panel to the bottom row; then "Attach right" and "Float on canvas" move it again. | Port of `adaptive-tabs.mjs` lines 88 to 99 |
| docks-arrange-02 | The current place is checked; the others are not. | Role queries |
| docks-arrange-03 | The size slider's range is 240 to 650 for a side dock and 96 to the row limit for a row; moving it resizes the dock as it moves. | Browser test |
| docks-arrange-04 | A second panel attached to the right goes below the first, at the same left edge. "Earlier" then moves it above, and is disabled for the first panel. | Port of `dock-geometry.mjs` lines 79 to 84 for the stacking; the order buttons are a new browser test (the mockup has none) |
| docks-arrange-05 | For the Scene panel the dialog lists Shading, Ambient occlusion and Camera under "Open as separate panel"; choosing one detaches it. | Picture `component-placement-menu`; browser test |
| docks-arrange-06 | Every place can be reached with the keyboard alone, from focus on the panel's header. | Keyboard walk |

---

## 9. Named arrangements

`docks/arrangements.js`; registry collection `arrangements`.

An arrangement is a set of panels in places, applied in one step for a task.

### Reference

- **Mockup:** `arrangementsMenu`, [`studio.js` 672 to 698](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L672-L698); opened from the "Arrange" button at the foot of the rail and by the command `arrange.open`. The mockup's second button, "Arrange panels…" in the Workspace panel, was removed at the owner's request ([18](18_as_built.md)).
- **Pictures:** [`component-arrangements-menu`](reference/images/component-arrangements-menu.png), [`shell-arrangement-inspect-data`](reference/images/shell-arrangement-inspect-data.png), [`shell-arrangement-design-figure`](reference/images/shell-arrangement-design-figure.png).

### Built-in arrangements

| Id | Name | Caption | Panels |
| --- | --- | --- | --- |
| `explore` | Explore | Mapping and style | `mapping` · `nodes` · right |
| `inspect-data` | Inspect data | Table and inspector | `data` · `nodes` · bottom (560); `inspect` · `inspect` · right |
| `design-figure` | Design a figure | Mapping and figure preview | `mapping` · `nodes` · left (390); `export` · `figure` · right |

With more than one panel, every panel of the arrangement is pinned. Focus goes to the last one.

```ts
interface ArrangementSpec {
  id: string; name: string; caption?: string;
  panels: { key: string; tab?: string; dock: string; width?: number; pinned?: boolean; x?: number; y?: number }[];
  rowHeights?: { top?: number; bottom?: number };
  rowEnds?: Arrangement['rowEnds'];
}
ui.arrangements.register(spec);        // returns an unregister function
ui.arrange('inspect-data');            // apply by id
ui.arrange({ panels: [ … ] });         // or apply an ad hoc one
ui.arrangement.undo();
```

### The "Arrange workspace" dialog

| Part | Detail |
| --- | --- |
| "Blur panel backgrounds" | a switch bound to `ui.surface` ([themes 7](02_themes_and_tokens.md#7-surface-material)) |
| one row per registered arrangement | name and caption; choosing one applies it and closes the dialog |
| "Reset arrangement" | caption "Restore the default panel positions and widths": the preset's default arrangement |
| "Undo arrangement" | only after an arrangement or a reset was applied in this session |

### Rules

1. Applying an arrangement keeps the remembered states of panels it does not name, so a panel closed by it reopens where it was. **Mockup:** line 683 passes the previous `placements`.
2. Applying changes no setting other than the arrangement itself. **Mockup:** "Undo" restores the arrangement with the settings as they are now (line 696).
3. An arrangement that names a panel that is not registered, or that the current capabilities do not allow, skips that panel.
4. The default arrangement of a preset is an `ArrangementSpec` too (`studio`: `explore`; `panels`: the 0.12 layout; `viewer` and `none`: no panels) ([13](13_shell_and_documents.md)).

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| docks-arrangements-01 | "Inspect data" puts Network data · Nodes in the bottom row and the Inspector on the right, both pinned. | Picture `shell-arrangement-inspect-data`; browser test |
| docks-arrangements-02 | After "Design a figure", "Reset arrangement" leaves one panel (Workspace, right) and "Undo arrangement" brings Mapping back on the left. The network name and every other setting are untouched by both. | Port of `workspace-navigation.mjs` lines 50 to 62 |
| docks-arrangements-03 | A registered arrangement appears in the dialog and `ui.arrange(id)` applies it. | Browser test |
| docks-arrangements-04 | Each row of the built-in table matches `ui.arrangements.get(id)`. | Node test over the table |

---

## 10. What the engine is told

`docks/insets.js`.

The graph is drawn under the docks (section 1, rule 1), so the engine must know which part of the canvas is free: to fit the network into it, and to keep labels and legends out from under the panels.

### Reference

- **Mockup:** `updateInsets`, [`studio.js` 904 to 925](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L904-L925).
- **Current:** `PanelManager.getDockInsets()` returns `{ top: 0, right, bottom: 0, left }` from the dock widths, `onDockMetricsChange(callback)` reports changes, and `HeliosUI` passes them to `helios.overlayInsets(insets)` ([`PanelManager.js` 291 to 319](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/PanelManager.js#L291-L319); [`Helios.js` 13007](https://github.com/filipinascimento/helios-web/blob/489f14a/src/Helios.js#L13007)). Tests: `tests/interface-persistence.spec.js` lines 1387 to 1595 and `tests/legends-overlay.spec.js` line 187.

### Rules

1. After any change of a dock's box, of the canvas area, of the rail, or of dock membership, at most once per frame, the workspace measures the canvas area against the render canvas and calls:

   ```js
   helios.overlayInsets({
     top:    8 + area.top - surface.top,
     left:   leftDockWidth + area.left - surface.left,
     right:  rightDockWidth + surface.right - area.right + cornerToolWidth + 8,
     bottom: surface.bottom - area.bottom,
   });
   ```

   The right inset also leaves room for the toolbar's column. **Mockup:** lines 919 to 924.
2. The workspace sets `--helios-ui-left-dock-width` and `--helios-ui-right-dock-width` (the current token names, kept) on itself, which the rows read for the corner rule and the canvas toolbar reads to stay beside the docks ([08](08_bars_and_tools.md)). **Mockup:** `--tool-left` and `--tool-right`, lines 913 to 914.
3. In the phone layout the side insets are 0; the bottom inset is the sheet's height while the sheet is at `half` or less, and the `half` limit when it is taller (the graph does not refit to a sheet that covers most of it).
4. `ui.insets` returns the last insets; the event `helios-insets-change` on the workspace reports changes. `getDockInsets()` and `onDockMetricsChange()` stay as deprecated aliases that return the same numbers (now with real `top` and `bottom`).
5. A workspace without Helios skips the call and still sets the two custom properties.
6. The legends behaviour keeps its own switch for this: with `behaviors.legends.respectDockInsets` off, legends ignore the insets, as today. The key and its control in the Mapping panel are unchanged.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| docks-insets-01 | With a 322 pixel panel on the right, `helios.overlayInsets().right` is 322 plus the toolbar column plus 8, within 1. | Browser test |
| docks-insets-02 | Dragging a resizer calls `overlayInsets` at most once per frame. | Spy |
| docks-insets-03 | A legend drawn by the engine does not lie under a docked panel in any of the four docks. | Bounding box of the legend overlay against the docks |
| docks-insets-04 | Changing the canvas background reaches the pixel under each glass surface, in each of the four docks; under a solid surface it does not. | Port of `dock-stability.mjs` lines 135 to 160 |

---

## 11. Narrow and phone layouts

The layout mode is defined in [architecture 12](01_architecture.md#12-layout-mode). What the docks do in each:

| Mode | Docks | Windows | Resizers, row grips, drag |
| --- | --- | --- | --- |
| `desktop` | as specified above | yes | yes |
| `desktop`, window 801 to 1180 wide | side panels are at most 29% of the viewport wide | yes | yes |
| `phone` (portrait or small) | not shown. The focused panel is in the sheet ([06](06_windows_and_overlays.md#3-heliossheet)). Other open panels stay open in the model. | no; a floating panel is shown in the sheet | none |
| `phone`, shallow landscape | the focused panel stands beside the graph, `min(40%, 340px)` wide, full height | no | none |

Rules:

1. **The arrangement is not rewritten by the layout mode.** A panel docked at the bottom on a desktop keeps `bottom` in the model while it is shown in a phone sheet, and is at the bottom again when the window grows. **Mockup:** the media queries change presentation only, and nothing writes the arrangement when the layout changes; `row-ends.mjs` lines 124 to 130 show a panel of the top row in the phone layout.
2. **Changing mode moves elements** between the docks and the sheet. Panels survive the move ([05, rule 10](05_panels.md#behaviour)).
3. **The navigation strip marks open panels** that are not the focused one, so the user can see what else is open. **Mockup:** `studio.css` 619.

| # | Check | How to verify |
| --- | --- | --- |
| docks-layout-01 | Shrinking a desktop window with four docks in use to 390 by 844 shows one panel in a sheet; growing it again restores the four docks, their sizes and orders. | Port of `row-ends.mjs` lines 124 to 130 for the phone half; growing the window again is a new step |
| docks-layout-02 | In the phone layout `ui.arrangement.snapshot()` is unchanged by opening the sheet at any size. | Compare snapshots |
| docks-layout-03 | At 1100 pixels a side panel is at most 29% of the viewport wide; lifted, it has its own width again. | Port of `dock-push.mjs` lines 68 to 79 |

---

## 12. Panels a host places itself

A host can keep the canvas and put panels in its own page structure ([15, recipe 4](15_extending_and_reuse.md#4-recipe-panels-in-your-own-layout)).

```js
const ui = new HeliosUI({ helios, preset: 'none' });
ui.mount('scene', document.querySelector('#sidebar'), { tab: 'canvas' });
```

1. **The place `external`.** A mounted panel is in `docks.external`. The model stores its tab and its collapsed state, and nothing about position or size: those belong to the host's layout.
2. **No frame.** With `preset: 'none'` the workspace creates no docks, rows, resizers or rail. `ui.open(id)` for a panel that is not mounted opens it in a window, in the overlay layer of the scope.
3. **Both at once.** A host can use the workspace's docks and also mount some panels itself. A panel is in one place: mounting a panel that is open in a dock moves it.
4. **Insets.** Panels outside the canvas cover none of it, so they add nothing to the insets. A host whose own elements cover the canvas calls `helios.overlayInsets` itself, or `ui.setExtraInsets({ left, right, top, bottom })`, which the workspace adds to its own.
5. **Header actions.** A mounted panel has no close, pin or arrange action unless the host asks for them ([05](05_panels.md#properties)).
6. **Unmounting** (`ui.unmount(id)`, or removing the target element) closes the panel in the model and keeps its tab for the next mount.
7. **Layout mode.** A mounted panel has no workspace around it, so it never moves to the phone sheet ([15, section 4.2](15_extending_and_reuse.md#42-rules), rule 9).

| # | Check | How to verify |
| --- | --- | --- |
| docks-external-01 | With `preset: 'none'` the workspace contains no dock, row, resizer or rail element. | DOM query |
| docks-external-02 | A mounted panel's tab survives a save and restore of the session. | Browser test |
| docks-external-03 | Mounting a panel that is open in the right dock leaves one element, now in the host's target. | Element identity and count |
| docks-external-04 | `ui.setExtraInsets({ left: 200 })` adds 200 to the left inset given to the engine. | Spy on `overlayInsets` |

---

## 13. Compatibility

What 0.12 exposes, and what happens to it ([14_compatibility.md](14_compatibility.md) has the complete table).

| 0.12 | In the new library |
| --- | --- |
| `HeliosUI.serializeState()` returning `{ theme, panels: { [id]: { id, dock, position, lastFreePosition, width, collapsed } }, dockOrder: { left, right }, interface }` ([`HeliosUI.js` 713 to 722](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/HeliosUI.js#L713-L722); the panel part at [`Panel.js` 230 to 239](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/Panel.js#L230-L239)) | still returned, computed from the model. Panels in a row report `dock: 'top'` or `'bottom'`; windows report `'free'`. |
| `HeliosUI.restoreState(state)` with that shape | accepted. `dockOrder` becomes `docks.left` and `docks.right`; `position` becomes `x` and `y`; `'free'` becomes `float`; the corner modes `'top-left'`, `'bottom-left'`, `'top-right'` and `'bottom-right'` become `left` and `right`, as `resolveDockTarget` maps them today. |
| `PanelManager` (`createPanel`, `getPanel`, `getPanels`, `removePanel`, `getDockInsets`, `onDockMetricsChange`, `setResponsivePresentation`) | `ui.panelManager` is a facade with these methods over the model and the registry |
| `DOCK_MODES`, `resolveDockTarget`, `isSideDockMode`, `computeDockMode`, `computeResizedWidth` | still exported, unchanged, deprecated. The library does not call them. |
| Snap to a side dock within 18 pixels (`dockThreshold`) | replaced by the push rule of section 7. The option is accepted and ignored, with one deprecation notice. |
| Dragging a panel inside a dock to reorder it, with a drop line | kept: it is the insertion bar of section 7 |
| A width handle on each panel | replaced by one resizer per dock. `Panel.minWidth` is read as the lower limit of that panel's dock when larger than 240. |
| Automatic label column width per panel (`_autoFitLabelColumn`) | removed. The label column is the track rule of [04, section 7](04_settings.md#7-the-label-column). |

| # | Check | How to verify |
| --- | --- | --- |
| docks-compat-01 | A state object saved by 0.12.1 (fixture `tests/fixtures/ui-state-0.12.json`, captured from `489f14a`) restores: the same panels in the same docks and order, the same widths, the same free positions, the same collapsed flags. | Browser test |
| docks-compat-02 | `serializeState()` of the new library, passed to a 0.12.1 build, restores without an error. | Node test of the shape against the 0.12 reader copied into the test |
| docks-compat-03 | `ui.panelManager.getDockInsets()` equals `ui.insets`. | Browser test; `tests/legends-overlay.spec.js` keeps passing |
| docks-compat-04 | `tests/ui-docking.test.js` and `tests/ui-resize.test.js` pass unchanged. | Run them |

---

## 14. Tests to port

| Existing test | What it covers | Becomes |
| --- | --- | --- |
| `heliosweb-dev/tests/dock-geometry.mjs` (148 lines) | the boxes of docks and canvas after docking and after a reload; resizer keys; drag to the bottom; shared rows; stacking; side dock widths | docks-row-01 to 03; docks-resizer-01, 02, 06; docks-drag-01, 02; docks-arrange-04 |
| `heliosweb-dev/tests/dock-push.mjs` (135 lines) | the push rule on all four sides | docks-drag-03 to 07; docks-layout-03 |
| `heliosweb-dev/tests/dock-stability.mjs` (210 lines) | columns that scroll as one, rows with priority, the vacant corner, tab changes, composited pixels under glass, the render canvas size | docks-dock-01 to 04; docks-ends-03; docks-insets-04; docks-row-05 |
| `heliosweb-dev/tests/row-ends.mjs` (142 lines) | corner priority, a second panel in the top row, a save and reload, the phone layout | docks-ends-01 to 06; docks-row-04; docks-layout-01 |
| `heliosweb-dev/tests/workspace-navigation.mjs` lines 50 to 62 | an arrangement, reset and undo | docks-arrangements-02 |
| `heliosweb-dev/tests/float-fit.mjs` lines 115 to 126 | a window dragged past the bottom edge | docks-drag-11 |
| `heliosweb-dev/tests/adaptive-tabs.mjs` lines 88 to 99 | the arrange dialog moving a panel to a row, a side and a window | docks-arrange-01 |
| `heliosweb-dev/tests/studio-panel.mjs` lines 153 to 188 | placements kept for panels of an extension that is not loaded | docks-model-08 |
| `helios-web/tests/interface-persistence.spec.js` lines 1387 to 1595 | the resume prompt and the quick controls stay inside the visible graph area beside a right dock; resizing a compact dock keeps the graph viewport aligned | docks-insets-01, 03 |
| `helios-web/tests/legends-overlay.spec.js` (uses `getDockInsets`) | legends keep clear of the docks | docks-insets-03; docks-compat-03 |
| `helios-web/tests/ui-docking.test.js`, `ui-resize.test.js` | the deprecated helpers | docks-compat-04 |

---

## 15. Open questions

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | A side dock scrolls as one column with a hidden scrollbar. With many panels a user who does not notice the hint may not find the lower ones. | Keep the mockup's rule, which matches the current app's docks, and keep the hints. The navigation rail marks every open panel, and choosing one there scrolls to it. |
| 2 | One level of "Undo arrangement" (the mockup) or a history? | One level in the first release. `apply` already records the previous state, so a deeper history is a change inside the model only. |
| 3 | Should a drag be possible with a keyboard (pick up with Space, move with arrows, drop with Space)? | No. The arrange dialog covers every outcome with fewer keys, and a keyboard drag over five targets and insertion points would be slow to use and to test. |
| 4 | Tabs of several panels in one dock slot (a tabbed group of panels) exist in neither source. | Not in this plan. The model's `docks` lists leave room: an entry could later be a group. |
