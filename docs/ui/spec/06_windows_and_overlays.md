# Windows and overlays

This file specifies everything that lies above the canvas and the docks: the floating window, the phone sheet, the dialog, the drawer, the popover, the menu, the tooltip and the notice. All of them except the tooltip and the notice extend `HeliosSurface` ([05_panels.md](05_panels.md#1-heliossurface-abstract)), and all are mounted through the overlay layer ([architecture 9](01_architecture.md#9-overlay-layer)).

Read [00_conventions.md](00_conventions.md), [01_architecture.md](01_architecture.md) and [05_panels.md](05_panels.md) first.

- **Mockup:** floating panels in [`studio.js` 296 to 313](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L296-L313) and [`float-resize.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/float-resize.js); the sheet in [`phone-sheet.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/phone-sheet.js) and [`phone-sheet.css`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/phone-sheet.css); the dialog in [`index.html` 80 to 86](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/index.html#L80-L86) and [`studio.js` 96 to 105](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L96-L105); the drawer in [`studio.js` 644 to 671](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L644-L671); menus in [`canvas-tools.js` 53 to 163](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/canvas-tools.js#L53-L163); the tab caption in [`adaptive-tabs.js` 17 to 37](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/adaptive-tabs.js#L17-L37); the notice in [`studio.js` 80 to 85](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L80-L85).
- **Current:** free panels in [`Panel.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/Panel.js) and `PanelManager`; the dialog markup in [`HeliosUI.js` 2143 to 2197](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/HeliosUI.js#L2143-L2197) and `SelectionPanel.js` 560 to 619; [`createTooltipManager.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/createTooltipManager.js); the menu of [`createDirtyIndicator.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/createDirtyIndicator.js).
- **Pictures:** [`shell-float`](reference/images/shell-float.png), [`shell-phone-sheet-peek`](reference/images/shell-phone-sheet-peek.png), [`shell-phone-sheet-half`](reference/images/shell-phone-sheet-half.png), [`shell-phone-sheet-full`](reference/images/shell-phone-sheet-full.png), [`component-placement-menu`](reference/images/component-placement-menu.png), [`component-arrangements-menu`](reference/images/component-arrangements-menu.png), [`component-workspace-drawer`](reference/images/component-workspace-drawer.png), [`component-canvas-toolbar-dimension`](reference/images/component-canvas-toolbar-dimension.png), [`component-canvas-toolbar-links`](reference/images/component-canvas-toolbar-links.png), [`component-tabs-icons`](reference/images/component-tabs-icons.png).

## Contents

| # | Component | Tag | Replaces in 0.12 |
| --- | --- | --- | --- |
| 1 | [`HeliosWindow`](#1-helioswindow) | `helios-window` | a `Panel` with `dock: 'free'` |
| 2 | [`WindowManager`](#2-windowmanager) | | z-order in `PanelManager` |
| 3 | [`HeliosSheet`](#3-heliossheet) | `helios-sheet` | the fullscreen panel flow on phones |
| 4 | [`HeliosDialog`](#4-heliosdialog) | `helios-dialog` | `.helios-ui-dialog` |
| 5 | [`HeliosDrawer`](#5-heliosdrawer) | `helios-drawer` | |
| 6 | [`HeliosPopover`](#6-heliospopover) | `helios-popover` | the colormap popover |
| 7 | [`HeliosMenu` and `HeliosMenuItem`](#7-heliosmenu-and-heliosmenuitem) | `helios-menu`, `helios-menu-item` | the resume menu, the indicator menu |
| 8 | [`HeliosTooltip`](#8-heliostooltip) | `helios-tooltip` | `createTooltipManager` |
| 9 | [`HeliosNotice`](#9-heliosnotice) | `helios-notice` | |
| 10 | [Rules for every overlay](#10-rules-for-every-overlay) | | |
| 11 | [Tests to port](#11-tests-to-port) | | |
| 12 | [Open questions](#12-open-questions) | | |

Files are in `src/ui/components/windows/`.

---

## 1. `HeliosWindow`

`<helios-window>` · extends `HeliosSurface` · `windows/HeliosWindow.js`

A frame that floats over the canvas. It holds a panel, or any content of a host. It can be moved by its header, resized by a grip in its corner, and it stays inside the workspace.

### Reference

- **Mockup:** a floating panel is the panel's own box with the class `floating` inside `#floats`. `place`, `fitFloat` and the resize listener are at [`studio.js` 277 to 313](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L277-L313); the grip is [`float-resize.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/float-resize.js); styles at [`studio.css` 329 to 339](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L329-L339), [625 to 633](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L625-L633) and [806 to 809](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L806-L809); test [`tests/float-fit.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/float-fit.mjs).
- **Current:** a `Panel` with `dock: 'free'` keeps `position`, clamps it to the container (`_clampFreePosition`), has a width handle, and is raised with `setZIndex` ([`Panel.js` 68 to 78 and 323 to 342](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/Panel.js#L68-L78)).
- **Picture:** [`shell-float`](reference/images/shell-float.png).

### Decision: the window is the frame, the panel is the content

In the mockup the panel box itself floats. In the library a window is a separate element that contains the panel. Reasons:

1. A host can put its own content in a window (`<helios-window heading="Notes">…</helios-window>`), which the request for reusable window components asks for.
2. Position, size, stacking and keeping in view live in one class, and the panel has no code for them.
3. There is still one material: a panel inside a window has `data-dock="float"`, draws no background, border or shadow, and its header is the window's title bar.

### Anatomy

```
 helios-window.helios-window   [data-focus] [data-sized]         position: absolute in the window layer
 ┌──────────────────────────────────────────────┐  border 1px --helios-ui-window-border, radius --helios-ui-radius
 │ ⠿ ◇ Scene & effects              📌  ⋯  ×   │  the panel's header: the drag handle
 │ [▣ Scene] [◎ Camera] [⇄ Rendering]           │
 ├──────────────────────────────────────────────┤
 │  content, scrolling when the window is       │
 │  shorter than it                             │
 │                                            ◢ │  __grip: 18 by 18, in the corner
 └──────────────────────────────────────────────┘  shadow --helios-ui-shadow
```

With content that is not a panel, the window draws a header of its own: the title, and a close button when `closable`.

| Part | Measure | Mockup |
| --- | --- | --- |
| frame | border 1px (`#3b4857` measured), radius 6, shadow `0 10px 48px` at 40% black | `studio.css` 329 to 336; border and radius from `instruments.css` 19, which is loaded later |
| grip | 18 by 18 at the end corner; icon 10 pixels, two diagonal lines (`M11 4L4 11M11 8l-3 3`), stroke 1.4; colour `--helios-ui-muted`, `--helios-ui-active` on hover and while resizing; cursor `nwse-resize`; `touch-action: none` | `studio.css` 806 to 809 |
| largest height | `min(75dvh, 100dvh − top − 8px)` without a chosen height; `100dvh − top − 8px` with one | `studio.css` 628 and 631 |
| least height | 160 | `floatMinHeight`, `studio.js` 296 |
| width | 240 to `min(650, workspace width − left)` | `studio.js` 470 to 477 |

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `x`, `y` | `x`, `y` | number or `null` | `null` | The chosen position of the top left corner, in the workspace's coordinates. `null` places the window at 30% of the workspace width and 80 pixels from the top. |
| `width` | `width` | number | the panel's width, else 322 | |
| `height` | `height` | number or `null` | `null` | `null`: as tall as the content, up to the largest height |
| `movable`, `resizable`, `closable` | the same | boolean | `true` | |
| `minWidth`, `maxWidth`, `minHeight` | | number | 240, 650, 160 | |
| `heading`, `icon`, `material` | | | | from `HeliosSurface`; used when the content is not a panel |

Read-only: `frame` (the rectangle shown now, after fitting), `panel` (the `HeliosPanel` inside, or `null`).

### Methods

`moveTo(x, y)`, `resizeTo(width, height)`, `fit()` (apply the rules below again), `bringToFront()`, `open()`, `close()`.

### Events

| Event | Detail | When |
| --- | --- | --- |
| `helios-window-move` | `{ x, y }` | After a move ended |
| `helios-window-resize` | `{ width, height }` | After a resize ended |
| `helios-window-front` | | The window was raised |

### Behaviour

1. **The chosen position is kept; the shown position is fitted.** `x` and `y` are what the user chose. Each time the window or the workspace changes size, the shown position is computed again:
   `left = clamp(x, 0, workspace width − min(width, workspace width))`, `top = clamp(y, 0, workspace height − 160 − 8)`.
   The window therefore returns to its place when the workspace grows again. **Mockup:** `fitFloat`, lines 299 to 310, and the comment above it; `float-fit.mjs` lines 78 to 87.
2. **It ends above the bottom edge.** The window is never taller than the space from its top to 8 pixels above the bottom of the workspace; its content scrolls instead. **Mockup:** `--float-top`, line 305; `float-fit.mjs` lines 66 to 70.
3. **When too little would remain, it moves up.** If fewer than 160 pixels would be left between the top and the bottom edge, the top moves up so that 160 are. **Mockup:** `float-fit.mjs` lines 73 to 76.
4. **Resizing.** Dragging the grip sets width and height together, within the limits. A double press on the grip sets `height` back to `null`. A window with a chosen height has `data-sized`; its content fills the height and scrolls. **Mockup:** `float-resize.js` lines 17 to 45.
5. **Moving.** The header's `dragArea` starts a pointer session. In a workspace, the drag is the dock drag of [07_docks_and_arrangement.md](07_docks_and_arrangement.md): the window can be dropped on a dock. Without a workspace (a host page), it only moves. While it is dragged the window keeps its size, even past the bottom edge, and is solid ([05, rule 2](05_panels.md#rules)). When dropped with only its header in view it moves up as in rule 3. **Mockup:** `float-fit.mjs` lines 115 to 126.
6. **Focus raises.** A pointer press or keyboard focus inside the window brings it to the front (section 2). **Current** behaviour, kept. In the mockup the last window placed is on top and focus does not change the order.
7. **A table inside a sized window fills it**, and the window does not scroll around the table ([09_data_and_charts.md](09_data_and_charts.md)). **Mockup:** `data-table.css` 90 to 95; `inner-scroll.mjs` lines 65 to 87.
8. **Phones.** In the phone layout there are no windows. A panel whose saved place is `float` is shown in the sheet, and keeps `float` as its saved place.

### Keyboard

| Key | Where | Action |
| --- | --- | --- |
| Arrow keys | on the grip (it is focusable, role `separator` is not used; see Accessibility) | Resize by 16 pixels; with Shift by 1 |
| Enter | on the grip | The same as a double press: height back to the content's |
| Alt+Arrow keys | focus in the header | Move by 16 pixels; with Shift by 1. **New** |
| Escape | during a move or a resize | Cancels and restores the position or size at the start |

Moving to a dock by keyboard goes through the arrange dialog ([07](07_docks_and_arrangement.md)).

### Accessibility

Role `dialog` without `aria-modal` (a non-modal window), named by its title. The grip is a button named "Resize panel" (string `window.resize`) with the tooltip "Resize panel · press twice to fit the content". **Mockup** gives the grip a title only and no keyboard access; keyboard resizing is **New**.

### Tokens

`--helios-ui-window-border`, `--helios-ui-radius` (6px), `--helios-ui-shadow`, `--helios-ui-shadow-drag` while moving, `--helios-ui-window-min-height` (160px), `--helios-ui-window-edge-gap` (8px), `--helios-ui-z-window`.

### Example

```html
<helios-scope>
  <helios-window heading="Notes" x="40" y="60" width="300">
    <p>Any content.</p>
  </helios-window>
</helios-scope>
```

```js
ui.open('scene', { place: 'float', x: 420, y: 90 });   // in a workspace: a window that holds the Scene panel
```

### Extending

| Override point | Kind | Typical use |
| --- | --- | --- |
| `renderGrip()` | method | grips on other corners or edges |
| `fitFrame(chosen, bounds)` | method | a different rule for keeping the window in view, for example snapping to a grid |

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| windows-window-01 | With room below, a floating panel shows all its content and does not scroll. | Port of `float-fit.mjs` lines 58 to 65 |
| windows-window-02 | In a 360 pixel high workspace it keeps its top and left, ends 8 pixels above the bottom edge, and its content scrolls. | Port of lines 66 to 72 |
| windows-window-03 | In a 240 pixel high workspace it moves up and is 160 pixels high. | Port of lines 73 to 77 |
| windows-window-04 | A narrower workspace moves it left; growing the workspace returns it to the chosen place. | Port of lines 78 to 87 |
| windows-window-05 | The grip sets width and height; a shorter window scrolls; a taller one stops above the bottom edge; pressing the grip twice returns the height to the content's. | Port of lines 88 to 114 |
| windows-window-06 | While dragged past the bottom edge the window keeps its height; dropped there it moves up to show 160 pixels. | Port of lines 115 to 126 |
| windows-window-07 | Pressing inside a window that lies under another raises it. | Elements from point before and after |
| windows-window-08 | Arrow keys on the grip resize by 16 pixels, Shift by 1; Escape during a drag restores the size. | Keyboard test |
| windows-window-09 | A window with host content and no panel has a title bar with the heading and a close button, and moves by that bar. | Browser test on a page without Helios |
| windows-window-10 | The window and the panel inside it have one background between them: the panel's computed background is transparent. | Computed styles |

---

## 2. `WindowManager`

`windows/WindowManager.js`. Not an element. One per scope, provided as the context `windows`.

| Member | Description |
| --- | --- |
| `layer` | The element that holds the windows: the first child of the overlay layer, with `--helios-ui-z-window`. Windows are positioned inside it, so their coordinates are the workspace's. |
| `open(content, options)` | Creates a `HeliosWindow` around a panel or an element and returns it. Options: `x`, `y`, `width`, `height`, `heading`. |
| `windows` | The open windows, back to front |
| `front` | The window on top, or `null` |
| `bringToFront(window)` | Moves the window to the end of the order |
| `cascade()` | Gives windows without a chosen position places offset by 24 pixels, so that two new windows do not cover each other exactly. **New** |
| `fitAll()` | Calls `fit()` on every window. Called on a resize of the scope (one `ResizeObserver`). |

Rules:

1. **Order is DOM order.** Raising a window changes its `z-index` within the layer, not its position in the DOM, so that focus, selection and an open native picker survive. The manager keeps a counter and renumbers when it passes 1000. **Current:** `Panel.setZIndex`.
2. **Tab order follows the stacking order** from back to front, after the docks.
3. **Saved order.** The arrangement stores windows in back to front order ([07](07_docks_and_arrangement.md)).

| # | Check | How to verify |
| --- | --- | --- |
| windows-manager-01 | Raising a window does not disconnect it or its content. | A `disconnectedCallback` spy |
| windows-manager-02 | Two windows opened without positions do not have the same frame. | Bounding boxes |
| windows-manager-03 | After saving and restoring an arrangement with three windows the stacking order is the same. | Elements from point |
| windows-manager-04 | Resizing the scope calls `fit` once per window per frame at most. | Spy while dragging the browser window size |

---

## 3. `HeliosSheet`

`<helios-sheet>` · extends `HeliosSurface` · `windows/HeliosSheet.js`

On a phone the focused panel is shown as a sheet that rises from the bottom edge, over the lower part of the graph.

### Reference

- **Mockup:** `mountPhoneSheet`, [`phone-sheet.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/phone-sheet.js#L9-L146); styles in [`phone-sheet.css`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/phone-sheet.css) and [`studio.css` 554 to 560 and 641 to 643](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L554-L560); test [`tests/phone-sheet.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/phone-sheet.mjs).
- **Current:** on a narrow screen a panel opens fullscreen from a navigation of panels ([`interfaceMobileUi.test.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/tests/interfaceMobileUi.test.js)).
- **Pictures:** [`shell-phone-closed`](reference/images/shell-phone-closed.png), [`shell-phone-sheet-peek`](reference/images/shell-phone-sheet-peek.png), [`shell-phone-sheet-half`](reference/images/shell-phone-sheet-half.png), [`shell-phone-sheet-full`](reference/images/shell-phone-sheet-full.png).

### Anatomy

```
        graph
 ───────── ▬▬▬ ─────────    __grip: a pill 36 by 4, centred; its target is 104 wide and reaches 24 above the edge
 ┌──────────────────────┐
 │ ◇ Scene & effects ↕ 📌 ⋯ × │  the panel's header; pressing and dragging it resizes the sheet too
 │ [Scene][Camera][Rendering]  │
 ├──────────────────────┤
 │ content               │
 └──────────────────────┘
   navigation strip
```

### Sizes

| Size | Height | Shows |
| --- | --- | --- |
| `peek` | the title row plus 4 pixels | the title row only; tabs and content are hidden |
| `half` | as tall as the content, up to 46% of the viewport height | the default |
| `tall` | 76% of the viewport height, also for a short panel | |
| `custom` | a dragged height, at most 76% | |

**Mockup:** `sheetSizes` and `tallFraction`, lines 3 to 5; the limits at 25 to 32; `studio.css` 555 and 641 to 643; `phone-sheet.css` 42 to 49.

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `size` | `size`, reflected as `data-size` | `'peek'`, `'half'`, `'tall'`, `'custom'` | `'half'` | |
| `height` | | number | | The height in pixels when `size` is `custom` |
| `panel` | | `HeliosPanel` | | The panel shown. The workspace sets it to the focused panel. |

Methods: `cycle()` (peek, half, tall, and around), `setSize(size, height?)`.

Event: `helios-sheet-resize` with `{ size, height }`.

### Behaviour

1. **One panel at a time.** The sheet shows the focused panel. The other open panels stay open and are reached from the navigation strip. **Mockup:** `studio.css` 554.
2. **Dragging.** The grip, and the panel's title row outside its buttons and tabs, start a resize. The sheet follows the pointer and keeps the released height (`custom`). A press that moves less than 4 pixels is not a resize, so the header buttons still activate. **Mockup:** `drag`, lines 68 to 121; the threshold at line 84.
3. **Settling** on release:
   - below the content floor (the header's height plus 28 pixels): `peek`;
   - within 12 pixels of the ceiling: `tall`;
   - a pull up of more than 24 pixels from `peek` that ends below the content floor: `half`;
   - otherwise `custom` with that height.

   **Mockup:** `settle` and `finish`, lines 55 to 62 and 90 to 99.
4. **Cancelling.** Escape, a lost pointer capture on the surface itself, `pointercancel` or the window losing focus restore the size at the start. **Mockup:** lines 104 to 120.
5. **The size button** in the panel header (`sheet` action, [05](05_panels.md#actions)) cycles the sizes. Its name is "Change sheet height · {size}". It draws its own icon; a text arrow would become a colour emoji on iOS. **Mockup:** `describe`, lines 34 to 39; `phone-sheet.mjs` lines 63 to 67.
6. **Opening a panel** while the sheet is at `peek` grows it to `half`. **Mockup:** `studio.js` 517.
7. **Landscape.** On a shallow landscape phone (landscape, width 560 to 1000, height at most 500) there is no sheet: the focused panel stands beside the graph at full height, in a column of `min(40%, 340px)`, with no grip and no size button. **Mockup:** `phone-sheet.css` 51 to 54, `workspace.css` 100.
8. **Content gets the room.** A table in the sheet grows with it. **Mockup:** `phone-sheet.mjs` lines 132 to 142.

### Keyboard

The grip is focusable.

| Key | Action |
| --- | --- |
| ArrowUp, ArrowDown | Taller or shorter by 16 pixels; with Shift by 1. From `peek`, ArrowUp gives `half`. |
| Home | `peek` |
| End | `tall` |

**Mockup:** lines 127 to 141.

### Accessibility

The grip has role `separator`, `aria-orientation="horizontal"`, the name "Resize panel", and `aria-valuemin`, `aria-valuemax` and `aria-valuenow` in pixels. **Mockup:** lines 12 to 16 and 43 to 45.

### Tokens

`--helios-ui-sheet-half` (46dvh), `--helios-ui-sheet-tall` (76dvh), `--helios-ui-sheet-grip` (the pill colour, `#6c7f8d`; `--helios-ui-active` when hovered, focused or dragged), `--helios-ui-z-sheet`.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| windows-sheet-01 | The size button has no text, one icon path, and the name "Change sheet height · half". | Port of `phone-sheet.mjs` lines 63 to 67 |
| windows-sheet-02 | The grip is hit 12 pixels above the sheet's edge and 3 pixels below it; its role is `separator`. | Port of lines 69 to 75 |
| windows-sheet-03 | The sheet follows the pointer during a drag and keeps the released height; the button then says "custom". | Port of lines 77 to 87 |
| windows-sheet-04 | Dragging to the bottom leaves one row under 60 pixels with no content; a short pull reopens `half`. | Port of lines 89 to 97 |
| windows-sheet-05 | `tall` makes a panel that is shorter than the fitted limit grow. | Port of lines 99 to 106 |
| windows-sheet-06 | The title row resizes the sheet, and the header buttons still activate. | Port of lines 108 to 118 |
| windows-sheet-07 | Arrow keys, Home and End on the grip; `aria-valuenow` equals the height. | Port of lines 120 to 130 |
| windows-sheet-08 | A dragged height gives a data table the added room. | Port of lines 132 to 142 |
| windows-sheet-09 | The landscape side panel and the desktop docks have no grip and no size button. | Port of lines 145 to 149 |
| windows-sheet-10 | Chromium is driven with real touch events; the other engines drive the same handlers with a mouse. | As in the mockup's test, lines 37 to 61 |

---

## 4. `HeliosDialog`

`<helios-dialog>` · extends `HeliosSurface` · `windows/HeliosDialog.js`

A modal surface for a short task: a confirmation, a name, a choice of place.

### Reference

- **Mockup:** one `<dialog id="dialog">` reused for every task, filled by `dialog(name)` ([`studio.js` 96 to 105](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L96-L105)); styles at [`studio.css` 366 to 392](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L366-L392); it takes the panel material ([`dock-surfaces.css` 59 to 70](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/dock-surfaces.css#L59-L70)).
- **Current:** a `<dialog class="helios-ui-dialog">` with the parts `__title`, `__body`, `__meta` and `__actions` ([`HeliosUI.js` 2143 to 2197](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/HeliosUI.js#L2143-L2197); styles at [`defaultStyles.js` 1357 to 1400](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/style/defaultStyles.js#L1357-L1400)).
- **Pictures:** [`component-placement-menu`](reference/images/component-placement-menu.png), [`component-arrangements-menu`](reference/images/component-arrangements-menu.png).

### Anatomy

```
 ┌────────────────────────────────────────┐  width --helios-ui-dialog-width; max-height 86dvh; padding 16; radius --helios-ui-dialog-radius (12)
 │ Scene & effects                     ×  │  __title: h2, 17px; close button "Close dialog"
 │                                        │
 │ body: any content                      │  __body: scrolls when tall
 │                                        │
 │                     [ Cancel ] [ OK ]  │  __actions: at the end; only when actions are given
 └────────────────────────────────────────┘
   backdrop: --helios-ui-backdrop (#0d1217 at 56%); shadow --helios-ui-shadow-raised
```

The component wraps a native `<dialog>` opened with `showModal()`: the browser provides the top layer, the focus trap, inertness of the page behind, and Escape.

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `heading` | `heading` | string | `''` | |
| `actions` | | array of `{ id, label, variant?, value?, autofocus? }` | `[]` | Buttons at the end. Pressing one closes the dialog with its `value`. |
| `dismissible` | `dismissible` | boolean | `true` | Escape, the close button and a press on the backdrop close it |
| `width` | `width` | CSS length | `--helios-ui-dialog-width` | |
| `returnValue` | | any | | The value of the action that closed it; `undefined` when dismissed |

### Static helpers

```js
const ok = await HeliosDialog.confirm(scope, {
  heading: 'Restore defaults',
  message: 'Restore 12 settings in Shading to their defaults?',
  confirmLabel: 'Restore', danger: false,
});                                            // true or false

const name = await HeliosDialog.prompt(scope, { heading: 'Save selection', label: 'Name', value: 'Selection 1' });
                                               // the text, or null when cancelled

const dialog = HeliosDialog.open(scope, { heading: 'Arrange Scene & effects', body: element });
```

`scope` is any element inside the workspace or scope the dialog belongs to; the dialog is mounted in that scope's overlay layer so that it has the right theme. In a workspace `ui.dialogs.confirm(...)`, `ui.dialogs.prompt(...)` and `ui.dialogs.open(...)` are the same calls with the scope filled in.

### Behaviour

1. **Focus.** On opening, focus goes to the element marked `autofocus`, else to the first field, else to the first action, else to the close button. On closing it returns to the element that had focus before ([architecture 11](01_architecture.md#11-focus)).
2. **One at a time.** A second dialog opened while one is shown waits until the first closed. **Mockup** reuses one element; a second call replaces the first's content, which loses a pending confirmation.
3. **Confirmations that destroy** use the `danger` variant for the confirming action and put focus on Cancel.
4. **Enter** in a single-line field of a prompt confirms.
5. **The dialog scrolls inside.** The title and the actions stay; the body scrolls, with scroll hints.
6. **Material.** The dialog follows the workspace's surface material like every surface.
7. **On a phone** the dialog is the same centred box, at most 94% of the width.

### Accessibility

Native `dialog` role with `aria-modal` (set by `showModal()`), named by the title. A `confirm` is described by its message (`aria-describedby`); one with `danger` (a confirmation that destroys) has the role `alertdialog`.

The title bar (`__title`) and the button row (`__actions`) are `<div>` elements. A `<header>` or a `<footer>` there would be a landmark of the page (banner, content information) inside the dialog. The same holds for the title bar and the button row of every window, sheet, popover and drawer: none is a `header` or a `footer` element.

### Compatibility

The class names `helios-ui-dialog`, `helios-ui-dialog__title`, `__body`, `__meta` and `__actions` stay on the parts, so a host style sheet written for 0.12 still applies ([14_compatibility.md](14_compatibility.md)).

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| windows-dialog-01 | `confirm` resolves `true` on the confirming action, `false` on Cancel, on Escape and on a backdrop press. | Browser test |
| windows-dialog-02 | While a dialog is open, Tab never reaches an element of a panel behind it. | Keyboard walk |
| windows-dialog-03 | Closing returns focus to the button that opened it. | `document.activeElement` |
| windows-dialog-04 | A dialog opened from a light scope on a dark page is light. | core-overlay-01 for dialogs |
| windows-dialog-05 | `prompt` returns the typed text on Enter and `null` on Escape. | Browser test |
| windows-dialog-06 | Two `confirm` calls in one task show one dialog after the other and resolve separately. | Browser test |
| windows-dialog-07 | With a body taller than the viewport, the title and the actions are visible and the body scrolls. | Bounding boxes |

---

## 5. `HeliosDrawer`

`<helios-drawer>` · extends `HeliosSurface` · `windows/HeliosDrawer.js`

A larger popover that belongs to a trigger: the list of workspaces that opens from the document button of the rail.

### Reference

- **Mockup:** `<section id="workspace-drawer" popover="auto">` ([`index.html` 34 to 37](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/index.html#L34-L37)), `configureWorkspaceDrawer` ([`studio.js` 644 to 671](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L644-L671)), styles at [`workspace.css` 37 to 46](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/workspace.css#L37-L46).
- **Picture:** [`component-workspace-drawer`](reference/images/component-workspace-drawer.png).

### Anatomy

```
 [trigger] ┌───────────────────────────────┐  width min(300px, 100vw − 12px); max-height 75dvh
           │ Workspaces                 ×  │  __header: stays; h2 600 15px; close 36 by 36
           │ [New workspace…] [Open file…] │
           │ On this device                │  __body: scrolls under the header, with scroll hints
           │  ⁂ Research topics   Current ⋯│
           │ Examples                      │
           │  ⁂ Karate club                │
           └───────────────────────────────┘  radius --helios-ui-menu-radius (7); border 1px; shadow --helios-ui-shadow-menu; padding 0 10 8
```

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `heading` | `heading` | string | `''` | |
| `trigger` | `trigger` | element or id | | The element that opens it. Gets `aria-expanded` and `aria-controls`. |
| `placement` | `placement` | `'auto'`, `'end'`, `'above'` | `'auto'` | Where it opens (rule 1) |

### Behaviour

1. **Placement.** On a desktop layout the drawer opens beside the trigger: its left edge 7 pixels after the trigger's right edge, its top at the trigger's top but at least 5 pixels from the top of the scope. In the touch layouts it opens above the trigger: 6 pixels from the left edge, its bottom 5 pixels above the trigger's top. It is positioned again when the scope is resized. **Mockup:** `position`, lines 649 to 660.
2. **Light dismiss.** A press outside, Escape, or pressing the trigger again closes it (`popover="auto"`). Choosing an item closes it. **Mockup:** `workspace-navigation.mjs` lines 19 to 24.
3. **Content is drawn when it opens**, not kept up to date while closed. **Mockup:** the `beforetoggle` handler, lines 661 to 668.
4. **The header stays** and the list scrolls under it.

### Accessibility

Role `dialog` without `aria-modal`, named by its heading; the trigger has `aria-expanded` and `aria-controls`; the close button is named "Close {heading in lower case}" ("Close workspaces"). The header that stays (`__header`) is a `<div>`, not a `<header>`: it is no banner of the page.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| windows-drawer-01 | Pressing the trigger opens the drawer beside it on a desktop and above it on a phone; the trigger's `aria-expanded` follows. | Bounding boxes in two viewports |
| windows-drawer-02 | Choosing an item closes the drawer. | Port of `workspace-navigation.mjs` lines 19 to 24 |
| windows-drawer-03 | With many items the header keeps its place and the list scrolls; the drawer is at most 75% of the viewport height. | Port of lines 66 to 69 |
| windows-drawer-04 | Escape closes the drawer and returns focus to the trigger. | Keyboard test |

---

## 6. `HeliosPopover`

`<helios-popover>` · extends `HeliosSurface` · `windows/HeliosPopover.js`

A small surface anchored to an element: a colour picker, a palette list, a short form. Menus, drawers and tooltips build on the same positioning.

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `anchor` | `anchor` | element or id | required | |
| `placement` | `placement` | `'bottom-start'`, `'bottom'`, `'bottom-end'`, `'top-start'`, `'top'`, `'top-end'`, `'start'`, `'end'` | `'bottom-start'` | The preferred side. It flips when there is no room. |
| `offset` | `offset` | number | `4` | Gap to the anchor in pixels |
| `dismiss` | `dismiss` | `'auto'`, `'manual'` | `'auto'` | `auto`: a press outside or Escape closes it |
| `matchWidth` | `match-width` | boolean | `false` | As wide as the anchor (for select-like lists) |

### Behaviour

1. **Mounting.** The popover is mounted in the overlay layer of its scope with `overlay.mount(element, { anchor, placement })` and uses the native `popover` attribute, so it is in the top layer and still inherits the scope's tokens ([architecture 9](01_architecture.md#9-overlay-layer)).
2. **Placement** is computed by `core/overlay.js`: the preferred side, flipped when it does not fit, then clamped to the scope with a margin of 8 pixels. It is recomputed when an ancestor scrolls, when the scope is resized and when the anchor moves.
3. **The anchor shows the state**: `aria-expanded`, and `aria-controls` with the popover's id. It also says what it opens with `aria-haspopup` (`dialog` for a popover, `menu` for a menu; a subclass answers in `anchorPopup`). An anchor that opens no popup of those kinds has none: a list of links is shown and hidden by its button, which `aria-expanded` and `aria-controls` say (section 7). The word of the popover's class is the popover's to write and to take away, also when a popover that opened from the same anchor before left it; an anchor that says another word (`true`, `listbox`) keeps it.
4. **Focus** moves into the popover when it opens (the first focusable element) and returns to the anchor when it closes.
5. **Nesting.** A popover opened from inside another stays open with it; Escape closes the innermost only.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| windows-popover-01 | A popover near the bottom edge opens above its anchor; near the right edge it stays inside the scope. | Bounding boxes (core-overlay-03) |
| windows-popover-02 | Scrolling the panel that holds the anchor moves the popover with it, or closes it when the anchor leaves the view. | Browser test |
| windows-popover-03 | Escape in a nested popover closes only the inner one. | Keyboard test |
| windows-popover-04 | Nothing is appended to `document.body`. | core-overlay-02 |

---

## 7. `HeliosMenu` and `HeliosMenuItem`

`<helios-menu>` · extends `HeliosPopover` · `windows/HeliosMenu.js`; `<helios-menu-item>` · extends `HeliosElement` · `windows/HeliosMenuItem.js`

### Reference

- **Mockup:** the dimension menu of the canvas toolbar, `role="menu"` with two `menuitemradio` items ([`canvas-tools.js` 108 to 163](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/canvas-tools.js#L108-L163)); the links menu at the corner mark ([53 to 83](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/canvas-tools.js#L53-L83)); test [`tests/dimension-tool.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/dimension-tool.mjs).
- **Current:** the menu of the dirty indicator, `role="menu"` with one item ([`createDirtyIndicator.js` 60 to 110](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/createDirtyIndicator.js#L60-L110)); the resume menu of the session prompt.
- **Pictures:** [`component-canvas-toolbar-dimension`](reference/images/component-canvas-toolbar-dimension.png), [`component-canvas-toolbar-links`](reference/images/component-canvas-toolbar-links.png).

### Item

```ts
interface MenuItemSpec {
  id?: string;
  label: string;
  icon?: string;
  hint?: string;                    // a shortcut or a short note at the end of the row
  type?: 'item' | 'radio' | 'checkbox' | 'link' | 'separator' | 'heading';
  checked?: boolean;                // radio and checkbox
  group?: string;                   // radio group
  disabled?: boolean;
  danger?: boolean;
  href?: string; target?: string;   // link: rendered as an <a> with rel="noopener"
  command?: string;                 // a command id; label, hint and enabled state come from the command
  run?(event): void | Promise<void>;
  items?: MenuItemSpec[];           // a submenu
}
```

### Properties of the menu

| Property | Type | Description |
| --- | --- | --- |
| `items` | `MenuItemSpec[]` | Or `<helios-menu-item>` children |
| `label` | string | Accessible name |
| `orientation` | `'vertical'` (default) or `'horizontal'` | The dimension menu is horizontal: its items lie beside the toolbar arm |
| `anchor`, `placement`, `offset` | | from `HeliosPopover` |

Static helper: `HeliosMenu.open(anchor, items, options)` returns the menu; in a workspace `ui.menus.open(...)`.

### Measures

| Part | Measure |
| --- | --- |
| menu | padding 4; min-width 165; radius `--helios-ui-menu-radius` (7); border 1px `--helios-ui-border-strong`; shadow `--helios-ui-shadow-menu`; the panel material |
| item | min-height `--helios-ui-control-height` (touch: 36); padding `4px 8px`; radius 4; icon 15 pixels, gap 8 |
| hovered or focused item | wash `--helios-ui-hover` |
| checked item | a check mark at the start for `checkbox`; a dot for `radio`; in a horizontal menu the selected style of a pressed tool |
| separator | 1 pixel rule with 4 pixels above and below |

**Mockup:** `.helios-links` at `workspace.css` 37 and 47.

### Behaviour

1. **Opening.** Focus goes to the checked item of a radio group, else to the first enabled item. **Mockup:** lines 154 to 156.
2. **Choosing** an item runs it and closes the menu (and its parents). A `checkbox` item keeps the menu open when `keepOpen` is set on it.
3. **A choice that takes time** (switching the scene between 2D and 3D moves the camera) is the caller's work: the menu closes at once, and the trigger shows `aria-busy` until the work is done. **Mockup:** `choose`, lines 122 to 137.
4. **Links** open in a new tab with `rel="noopener"`. **Mockup:** lines 62 to 72.

### Keyboard

| Key | Action |
| --- | --- |
| ArrowDown, ArrowUp (vertical), ArrowRight, ArrowLeft (horizontal) | Next and previous enabled item, wrapping |
| Home, End | First and last |
| Enter, Space | Activate |
| A letter | The next item whose label starts with it |
| ArrowRight on an item with a submenu; ArrowLeft inside a submenu | Open; close |
| Escape | Close this menu and return focus to its trigger. Nothing is changed. |
| Tab | Closes the menu and moves on |

**Mockup:** lines 157 to 162; `dimension-tool.mjs` lines 51 to 59.

**A key shows the item it moved to.** A menu with more items than fit scrolls (the menu itself, see Accessibility below). Focus moved by a key scrolls the menu, and nothing around it, just far enough for the item to be whole inside the padding of the menu: the first item brings the menu to its start and the last to its end. Focus that follows the pointer never scrolls, because the item is under the pointer already.

### Accessibility

Role `menu`; items have `menuitem`, `menuitemradio` or `menuitemcheckbox` with `aria-checked`. The trigger has `aria-haspopup="menu"`, `aria-expanded` and `aria-controls`. A list of plain links is a navigation with links, not a menu: `HeliosMenu` renders it that way when every item is a link, and its trigger then has no `aria-haspopup`: it is a button that shows and hides the list (`aria-expanded`, `aria-controls`).

**Nothing stands between the menu and its items.** The element that lays the items out (`.helios-menu__list`) has `role="none"` and does not scroll: the menu itself scrolls when its items do not fit. A box that scrolls, takes focus or carries a listener stays in the accessibility tree, and with one between a menu and its items the platform gives the menu as a plain group (macOS: `AXGroup` in place of `AXMenu`). The rule holds for every container with a role (a list box, a radio group, a toolbar): its items are its children in the tree. One case does not meet it yet: a bar whose `overflow` is `scroll` (the tab bar, the navigation rail) scrolls in its track, which so stays in the tree between the bar and its items ([08, section 1](08_bars_and_tools.md#1-heliosbar)); macOS still gives a tab list as a tab group that lists its tabs. **Mockup:** the links popover is a `nav` (line 58).

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| windows-menu-01 | The dimension menu shows two `menuitemradio` items, "2D" and "3D", with `aria-checked` on the current one; the trigger's `aria-expanded` is true. | Port of `dimension-tool.mjs` lines 37 to 43 |
| windows-menu-02 | Its items lie beside the toolbar arm, level with the button and of the same size. | Port of lines 44 to 49 |
| windows-menu-03 | Opening focuses the checked item; an arrow key moves to the other; Escape closes and changes nothing (the save state is the same). | Port of lines 51 to 59 |
| windows-menu-04 | Choosing an item closes the menu and runs it once. | Port of lines 61 to 70 |
| windows-menu-05 | Typing a letter moves to the next item that starts with it; disabled items are skipped. | Keyboard test |
| windows-menu-06 | A menu of links only has the role `navigation` and contains links with `rel="noopener"`. | Role queries |
| windows-menu-07 | An item with `command` shows the command's label and shortcut and is disabled while the command is. | Browser test |
| windows-menu-08 | In a menu of 40 items that does not fit, End, Home, each arrow step, the wrap from the last item to the first and a letter leave the item in focus whole inside the menu; the menu scrolls no further than one item per step, and the page does not scroll. | Keyboard test |

---

## 8. `HeliosTooltip`

`<helios-tooltip>` · extends `HeliosElement` · `windows/HeliosTooltip.js`, with the service `tooltips` in context

A short text that names or explains a control.

### Reference

- **Mockup:** native `title` attributes everywhere, and one custom tooltip, the tab caption ([`adaptive-tabs.js` 17 to 37](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/adaptive-tabs.js#L17-L37); style at [`adaptive-tabs.css` 7 to 12](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/adaptive-tabs.css#L7-L12)).
- **Current:** `createTooltipManager({ compact, scheduler })` returns `attachTooltip(element, hint)`; a tooltip opens above its anchor, or below when there is no room, 8 pixels away (4 when compact), kept 8 pixels inside the window ([`createTooltipManager.js` 10 to 60](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/createTooltipManager.js#L10-L60)). Hints come from the description of a state entry.

### Two kinds

| Kind | Content | Used for | Style |
| --- | --- | --- | --- |
| `name` (compact) | the name of a control that shows only an icon | icon buttons, tools, compact tabs | padding `4px 7px`; border 1px `--helios-ui-border-strong`; radius 4; background `--helios-ui-tooltip-bg` (`#202d3a`); text `--helios-ui-fg-strong`; shadow `0 2px 6px` at 25% black; font 500 12px/1.35; one line when it fits, else wrapping anywhere |
| `hint` | an explanation of a setting, from the state entry's `description` | setting labels | the same, with a max width of 260 pixels and normal weight |

### The service

```js
const tooltips = this.context('tooltips');
const release = tooltips.attach(element, { text, kind: 'name', placement: 'bottom' });
// or declaratively, on any element inside a scope:
// <button data-helios-tooltip="Fit network">…</button>
```

`HeliosControl` attaches a tooltip for its `hint` property, and `HeliosIconButton` for its `label`, so a component author rarely calls the service.

`text` is a string or a function. The service reads it when the tooltip opens, and again while the tooltip is shown whenever the text of the anchor may have changed (behaviour 7). It learns of a change from where the text is read, and never by polling:

| The text is read from | How the service learns of a change |
| --- | --- |
| the attribute `data-helios-tooltip` (and `data-helios-tooltip-kind`) | It observes these two attributes of the anchor while the tooltip is shown. |
| another attribute of the anchor, through a `text` function | The owner names the attributes: `attach(element, { text: () => element.getAttribute('aria-label') ?? '', attributes: ['aria-label'] })`. They are observed while the tooltip is shown. |
| a property of a component, through a `text` function | The owner calls `tooltips.refresh(element)` from its `update`, as `HeliosControl`, `HeliosIconButton`, `HeliosSettingRow`, `HeliosSettingMark` and `<helios-tooltip>` do. |
| the text written in a `<helios-tooltip>` | The element observes its own content while it is connected, and calls `refresh`. |

`refresh(element?)` does nothing when no tooltip is shown, or when the one shown belongs to another element.

### Behaviour

1. **When it shows.** On pointer hover after 500 milliseconds (at once when another tooltip was shown in the last 300 milliseconds), and on keyboard focus (`:focus-visible`) at once. Never for a touch pointer: on touch, a long press on an icon button shows the name until release. **Mockup:** touch is skipped (line 85); the delay is **New** (the mockup's caption appears at once, which flickers when the pointer crosses a toolbar).
2. **When it hides.** When the pointer or focus leaves, on Escape, on any scroll, on a press, and when the anchor is removed. **Mockup:** lines 109 to 111.
3. **Placement.** `name` tooltips open below the anchor, centred, 4 pixels away; `hint` tooltips above, 8 pixels away. Each flips when there is no room and stays 4 pixels inside the scope. **Mockup:** lines 31 to 36. **Current:** above with a fallback below.
4. **One at a time.** One tooltip element per scope, reused.
5. **Never the only way to learn something.** A tooltip repeats the accessible name or the description; it never holds content that is nowhere else.
6. **No native `title`** on library components: it would show a second, delayed tooltip. Tests that look for a title use the accessible name instead.
7. **It follows its anchor.** A tooltip repeats the name or the description of its anchor, so it never says what the anchor no longer says. When the text it would show changes while it is shown (the button that folds the navigation is pressed and is now named "Collapse navigation"; "Run layout" becomes "Pause layout"), the text of the same element is replaced in place, with its kind, and the tooltip is placed again for its new size. When the anchor has no text any more, the tooltip closes. **New:** before, a shown tooltip kept the text it opened with until the pointer or the focus left.

### Accessibility

The tooltip element has role `tooltip`. For a `hint`, the anchor gets `aria-describedby`. For a `name`, the anchor already has that text as its `aria-label`, so no reference is added and a screen reader does not read it twice.

### Compatibility

`createTooltipManager` stays exported and returns an object with the same `attachTooltip` and `destroy`, backed by the service ([14_compatibility.md](14_compatibility.md)).

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| windows-tooltip-01 | Hovering a compact tab shows a tooltip with the tab's name, with role `tooltip`. | Port of `adaptive-tabs.mjs` lines 73 to 76 |
| windows-tooltip-02 | Keyboard focus shows it at once; Escape hides it. | Port of lines 77 to 82 |
| windows-tooltip-03 | A touch tap on an icon button shows no tooltip. | Touch emulation |
| windows-tooltip-04 | The tooltip of a tool at the right edge of the scope stays inside the scope. | Bounding boxes |
| windows-tooltip-05 | No element rendered by the library has a `title` attribute. | DOM scan of the workspace with every panel opened once |
| windows-tooltip-06 | A setting whose entry has a description shows it as a hint, and the control has `aria-describedby`. | Browser test (kept from the current `mappers-panel-tooltips.spec.js`) |
| windows-tooltip-07 | A tooltip that is shown follows a text that changes, in place (the same element, placed again), and closes when its anchor has none: for the attribute `data-helios-tooltip`, an icon button's `label` and `hint`, a control's `hint`, the `text` and the content of `<helios-tooltip>`, an attribute named in `attributes`, and `refresh()`. | Browser test; the two cases of the audit in `tests/ui-bars-rail.spec.js` and `tests/ui-editors-monitor.spec.js` |

---

## 9. `HeliosNotice`

`<helios-notice>` · extends `HeliosElement` · `windows/HeliosNotice.js`, with the service `notices` in context

A line of text that reports what just happened: "Saved", "Imported 3 attributes", an error message.

### Reference

- **Mockup:** `<output id="notice" role="status">`, shown for 3.2 seconds by `notice(message)`; a new message replaces the old one ([`studio.js` 80 to 85](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L80-L85)); every action is wrapped so that a thrown error becomes a notice ([86 to 95](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L86-L95)); styles at [`studio.css` 452 to 463 and 568](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L452-L463).
- **Current:** none. Errors are logged or shown inside the panel that caused them.

### Anatomy

One line, centred over the canvas area near its bottom edge (near the top on a phone, where the sheet covers the bottom). Padding `6px 11px`; radius 8; border 1px; one line with an ellipsis, at most 95% of the canvas width. It ignores the pointer unless it has an action.

### The service

```js
const notices = this.context('notices');
notices.show('Imported 3 attributes');
notices.show('Could not read the file', { kind: 'error' });
notices.show('Removed 12 nodes', { action: { label: 'Undo', run: () => helios.undo() }, duration: 8000 });
```

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `kind` | `'info'`, `'success'`, `'warning'`, `'error'` | `'info'` | Sets the border colour from the status tokens |
| `duration` | milliseconds, or `0` to stay | 3200; 8000 with an action; 6000 for errors | |
| `action` | `{ label, run }` | | One button. With an action the notice takes pointer events. |
| `id` | string | | A later notice with the same id replaces this one instead of queueing |

In a workspace: `ui.notify(message, options)`.

### Behaviour

1. **One at a time.** A new notice replaces the one shown. **Mockup:** line 81.
2. **Errors of actions.** A command or tool whose `run` throws shows the error's message as an `error` notice and logs the error. **Mockup:** `run`, lines 86 to 95. Built into `commands.run` and the tool bar, so an author does not write the wrapper.
3. **It pauses** while the pointer is over it or focus is on its action.
4. **Announced.** Role `status` (polite live region); `error` notices have role `alert`.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| windows-notice-01 | `show` displays the text for 3.2 seconds, then hides it. | Fake timers |
| windows-notice-02 | A second notice replaces the first. | DOM count is 1 |
| windows-notice-03 | A command that throws shows its message as an error notice and the workspace keeps working. | Browser test |
| windows-notice-04 | A notice with an action stays 8 seconds, pauses on hover, and runs the action once. | Browser test |
| windows-notice-05 | On a phone the notice is near the top of the canvas and does not take taps meant for the graph. | Elements from point |

---

## 10. Rules for every overlay

1. **Mounted in the scope's overlay layer**, never on `document.body` ([architecture 9](01_architecture.md#9-overlay-layer)).
2. **Stacking by token**, in this order from back to front: dock, toolbar, rail, window, sheet, guide, popover (menus, popovers, drawers), tooltip, notice ([themes 4](02_themes_and_tokens.md#4-scale-tokens)). Dialogs use the browser's top layer and lie above all of them.
3. **Escape closes the topmost one only**: a tooltip first, then a menu or popover, then a drawer, then a dialog. A window does not close on Escape unless the setting of [05, open question 2](05_panels.md#11-open-questions) is on.
4. **Focus returns** to the trigger when an overlay that took focus closes.
5. **Removing the workspace removes every overlay** and resolves every pending `confirm` or `prompt` as cancelled.
6. **One material.** Every overlay that is a surface follows the workspace's material; tooltips and notices are always solid, because they are small and must be readable over anything.
7. **Reduced motion.** Overlays appear and disappear without animation under `prefers-reduced-motion`; otherwise a fade of `--helios-ui-motion-fast` (130 milliseconds) and no movement. The sheet settles to a size in `--helios-ui-motion` (180 milliseconds).
8. **Canvas gestures stop** at an overlay: a wheel or a drag over it never reaches the graph.

| # | Check | How to verify |
| --- | --- | --- |
| windows-all-01 | With a tooltip over a menu over a dialog, three presses of Escape close them one at a time, in that order. | Keyboard test |
| windows-all-02 | `ui.destroy()` with a `confirm` pending resolves it `false` and leaves no node of the library in the document. | Browser test |
| windows-all-03 | Every overlay class passes the contract: opens in the overlay layer, inherits the scope's theme, returns focus. | One parametrised test over the seven classes |

---

## 11. Tests to port

| Existing test | What it covers | Becomes |
| --- | --- | --- |
| `heliosweb-dev/tests/float-fit.mjs` (129 lines) | a floating panel inside the window, the grip, dragging past the edge | windows-window-01 to 06 |
| `heliosweb-dev/tests/phone-sheet.mjs` (151 lines) | the sheet's sizes, grip, title-row drag, keyboard, landscape | windows-sheet-01 to 10 |
| `heliosweb-dev/tests/dimension-tool.mjs` | the dimension menu | windows-menu-01 to 04; the toolbar side is in [08_bars_and_tools.md](08_bars_and_tools.md) |
| `heliosweb-dev/tests/workspace-navigation.mjs` lines 19 to 31 and 66 to 69 | the workspace drawer | windows-drawer-02, 03 |
| `heliosweb-dev/tests/adaptive-tabs.mjs` lines 73 to 82 | captions | windows-tooltip-01, 02 |
| `helios-web/tests/mappers-panel-tooltips.spec.js` | hints on the current mapper controls | windows-tooltip-06 |
| `helios-web/tests/interfaceMobileUi.test.js` | the current phone flow | kept for the deprecated layer; the new flow is covered by the sheet checks |

---

## 12. Open questions

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | The mockup's floating panel is the panel itself; here a window wraps the panel. Moving a panel between a dock and a window then moves an element into a new parent. | Keep the wrapper. Moves between containers already happen between docks, and [05](05_panels.md#2-heliospanel) requires a panel to survive them. The gain is a window component a host can use for its own content. |
| 2 | Tooltip delay of 500 milliseconds on hover is new. | Keep it, with the token `--helios-ui-tooltip-delay` so that a host can set `0ms`. Keyboard focus shows the tooltip at once. |
| 3 | Should arrow dialogs (the earlier idea of an arrow from a dialog to the thing it changes) be part of `HeliosDialog`? It was offered earlier and not decided. | Not in the first release. `HeliosPopover` covers the anchored case; an `arrow` option can be added to it later without changing the API. |
| 4 | Undo in a notice after a destructive action. | The notice supports an action now. Which operations offer Undo is decided per view in files 11 and 12. |
