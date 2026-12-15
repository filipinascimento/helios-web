# Editors

An editor edits a value that is larger than one field: a palette chosen from hundreds, a direction in space, the connections between attributes and visual channels, the mapper of one channel. This file specifies the six editors the library ships and the model behind the mapping editors.

Read [00_conventions.md](00_conventions.md), [01_architecture.md](01_architecture.md), [03_controls.md](03_controls.md) and [09_data_and_charts.md](09_data_and_charts.md) first. The views that place these editors in the Mapping & style, Scene & effects and Layout panels are in [12_views_appearance_and_output.md](12_views_appearance_and_output.md).

- **Mockup:** [`palette-picker.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/palette-picker.js), [`light-direction.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/light-direction.js), [`orbit-globe.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/orbit-globe.js), [`mapping-board.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/mapping-board.js), [`mapping-cords.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/mapping-cords.js), [`mapping-board.css`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/mapping-board.css), `mapping` in [`style-views.js` 112 to 495](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/style-views.js#L112-L495), the layout monitor in [`view-views.js` 45 to 161](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/view-views.js#L45-L161).
- **Current:** [`ColormapPickerControl.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/ColormapPickerControl.js), [`LightDirectionControl.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/LightDirectionControl.js), [`DiscreteAssignmentTable.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/DiscreteAssignmentTable.js), [`MappersPanel.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/MappersPanel.js) (5,557 lines), [`MappersBehavior.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/behaviors/MappersBehavior.js).
- **Pictures:** [`component-palette-picker`](reference/images/component-palette-picker.png), [`component-direction-globe`](reference/images/component-direction-globe.png), [`component-orbit-globe`](reference/images/component-orbit-globe.png), [`component-mapping-board`](reference/images/component-mapping-board.png), [`component-layout-monitor`](reference/images/component-layout-monitor.png), [`panel-mapping-nodes`](reference/images/panel-mapping-nodes.png), [`panel-mapping-edges`](reference/images/panel-mapping-edges.png), [`panel-mapping-labels`](reference/images/panel-mapping-labels.png), [`row-mapping-nodes`](reference/images/row-mapping-nodes.png).

## Contents

| # | Part | Tag or file | Replaces in 0.12 |
| --- | --- | --- | --- |
| 1 | [`HeliosPalettePicker`](#1-heliospalettepicker) | `helios-palette-picker` | `ColormapPickerControl` |
| 2 | [`HeliosDirectionGlobe`](#2-heliosdirectionglobe) | `helios-direction-globe` | `createLightDirectionControl` |
| 3 | [The channel model](#3-the-channel-model) | `mapping/channelModel.js` | the wiring inside `MappersPanel.js` |
| 4 | [`HeliosMappingBoard`](#4-heliosmappingboard) | `helios-mapping-board` | the channel select of the Mappers panel |
| 5 | [`MappingCords`](#5-mappingcords) | `mapping/MappingCords.js` | none |
| 6 | [`HeliosChannelEditor`](#6-helioschanneleditor) | `helios-channel-editor` | the editors inside `MappersPanel.js` |
| 7 | [`HeliosAssignmentTable`](#7-heliosassignmenttable) | `helios-assignment-table` | `createCategoryAssignments`, `createRangeAssignments` |
| 8 | [`HeliosLayoutMonitor`](#8-helioslayoutmonitor) | `helios-layout-monitor` | the layout status line and its sparkline |
| 9 | [Tests to port](#9-tests-to-port) | | |
| 10 | [Open questions](#10-open-questions) | | |

Files are in `src/ui/components/editors/` and `src/ui/components/editors/mapping/`.

---

## 1. `HeliosPalettePicker`

`<helios-palette-picker>` · extends `HeliosControl` · control kind `palette` · `editors/HeliosPalettePicker.js`

Chooses one palette or colormap from a searchable list. The value is the palette's key.

### Reference

- **Mockup:** `palettePicker`, [`palette-picker.js` 25 to 189](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/palette-picker.js#L25-L189); the strip, lines 6 to 23; styles at [`mapping-board.css` 176 to 259](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/mapping-board.css#L176-L259); the catalogue and its filters at [`style-views.js` 33 to 40 and 63 to 107](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/style-views.js#L63-L107).
- **Current:** `ColormapPickerControl` ([line 14](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/ColormapPickerControl.js#L14)): a popover in a portal, groups, filter chips and lazily drawn thumbnails. Tests `tests/mappers-colormap-picker.spec.js`, `tests/colormapPreview.test.js`, `tests/mappersPanel.test.js`.
- **Picture:** [`component-palette-picker`](reference/images/component-palette-picker.png).

### Anatomy

```
 Palette   ┌──────────────────────────────────────────┐
           │ ▇▇▇▇▇▇▇▇▇  Viridis                     ⌄ │   trigger: strip, name, chevron
           └──────────────────────────────────────────┘
 ┌────────────────────────────────────────────────────┐
 │ [ Find a palette                                 ] │   search (combobox)
 │ ▌▇▇▇▇▇▇▇▇  Viridis                        d3-scale │   the chosen entry is first, with a bar
 │  ▇▇▇▇▇▇▇▇  Inferno                        d3-scale │   list (listbox), at most 185 high
 │  ▇▇▇▇▇▇▇▇  Magma                          d3-scale │   rows 26 high: strip, name, family
 │  …                                                 │
 └────────────────────────────────────────────────────┘
```

| Part | Class | Rule |
| --- | --- | --- |
| trigger | `__trigger` | a button, at least 25 high (the touch target when the pointer is coarse), padding `3px 7px`; a grid `minmax(36px, 32%) minmax(0, 1fr) auto` with a gap of 7 |
| strip | `__strip` | 12 high, radius 2, a 1 pixel inner line. A gradient of the palette's colours; hard steps for a scheme or when `discrete` is set; one flat colour for a single colour. Hidden from assistive technology. |
| list panel | `__panel` | below the trigger, inside the flow of the panel: margin 4, padding 5, a 1 pixel border, radius 5 |
| list | `__list` | at most 185 high, scrolls, `overscroll-behavior: contain` |
| row | `__item` | 12px text, family in 10px muted text; hover and the active row are filled; the chosen row has a 2 pixel bar of `--helios-ui-accent` at its left edge |
| empty | `__empty` | "No matching palettes", a `status` |

**The list opens in place, not in a floating layer.** It pushes the rows below it down. A panel scrolls, a phone sheet has little room, and a list that stays in the flow needs no positioning and is never cut by its container. **Mockup:** line 53. This differs from the current control, which opens a popover.

### The catalogue

`paletteCatalog()`, exported from `helios-web/ui`, returns the entries built once from the engine's `colormaps` export:

```ts
interface PaletteEntry {
  key: string;            // 'interpolateViridis', 'category18', 'CET_D1', 'cmasher_fusion'
  label: string;          // the key without the prefixes interpolate, scheme, CET_ and cmasher_
  family: string;         // the group the engine lists it under
  kind: 'sequential' | 'diverging' | 'categorical';
  colors(n?: number): string[];   // CSS colours, for the strip
}
```

1. An entry is `categorical` when the engine marks it as a scheme, `diverging` when its key is in the diverging list (nine `interpolate…` keys, sixteen `cmasher_` keys, and any key matching `CET_D` followed by a digit or containing "Diverg"), else `sequential`. **Mockup:** lines 63 to 97. **Current:** `isDivergingColormapKey` ([`MappersPanel.js` 95](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/MappersPanel.js#L95)); the two lists are merged into one exported function `isDivergingPalette(key)`.
2. The catalogue is the engine's, because the engine resolves a palette by its key when it draws ([`colormaps.js` 372 to 377 and 485](https://github.com/filipinascimento/helios-web/blob/489f14a/src/colors/colormaps.js#L372-L377)). The interface adds no palettes of its own: a key the engine does not know would be chosen and then fail to draw. A host narrows or reorders the list with `choices`. Adding a palette needs an engine function that does not exist yet (open question 8).
3. Defaults when a channel has no palette yet: `category18` for categories, `interpolateRdBu` for a diverging scale, `interpolateViridis` otherwise. **Mockup:** lines 98 to 104. **Current:** `resolveCategoricalDefaultPalette` (kept, see section 9).

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `value` | `value` | string | the first choice | the key |
| `kind` | `kind` | `'any'`, `'sequential'`, `'diverging'`, `'categorical'` | `'any'` | which entries are offered. `sequential` offers every entry that is not a scheme; `categorical` offers all. |
| `choices` | | `PaletteEntry[]` | from the catalogue and `kind` | an explicit list |
| `discrete` | `discrete` | boolean | `kind === 'categorical'` | draws every strip in steps |
| `current` | | string[] | | colours the workspace uses now. Adds the entry "Workspace colors" (key `current`) as the first choice and the default value. **Mockup:** line 105. |
| `open` | `open` | boolean | `false` | reflected |
| `label` | `label` | string | "Palette" | |

Events: `helios-change` `{ value, entry }` on a choice; `helios-toggle` `{ open }`.

### Behaviour

1. **Opening** clears the search, lists the choices and moves focus to the search field. **Mockup:** lines 137 to 144.
2. **Search** splits the text into words; an entry matches when every word is contained in its label, key or family, without regard to case. **Mockup:** lines 108 to 112.
3. **The chosen entry is listed first** whenever it matches, so the current colours stay within reach in a long list. **Mockup:** lines 113 to 116.
4. **Rows are built in batches of 28**: the first batch on open, the next when the list is scrolled to within 80 pixels of its end or when the keyboard moves past the last built row. **Mockup:** lines 70 to 90, 99 and 177 to 180.
5. **Choosing** is by a click or tap on a row (on click, not on pointer down, so a swipe scrolls the list), or by Enter on the active row. It sets the value, closes the list and returns focus to the trigger. **Mockup:** lines 130 to 136 and 169 to 176.
6. **Closing** without a choice: Escape (focus returns to the trigger and the key goes no further), a second press of the trigger, or focus leaving the picker. The rows are removed when the list closes. **Mockup:** lines 124 to 129, 162 to 168 and 181 to 186.
7. A pointer press on a row with a mouse does not take focus from the search field. **Mockup:** lines 170 to 172.

### Keyboard

| Key | Where | Action |
| --- | --- | --- |
| Enter, Space | trigger | opens or closes |
| ArrowDown | trigger | opens; when open, moves focus to the search field |
| ArrowDown, ArrowUp | search field | moves the active row, which scrolls into view |
| Home, End | search field, with the list open | first and last row. **New** |
| Enter | search field | chooses the active row |
| Escape | anywhere inside | closes and returns focus to the trigger |

### Accessibility

The trigger is a button named "Choose palette, {label}", with `aria-haspopup="dialog"`, `aria-expanded` and `aria-controls`. The panel is a `dialog` named "Choose palette". The search field is a `combobox` with `aria-autocomplete="list"`, `aria-controls` the list and `aria-activedescendant` the active row. The list is a `listbox` named "Palettes"; rows are `option` with `aria-selected`, `aria-posinset` and `aria-setsize` (the number of matches, not of built rows). **Mockup:** lines 27 to 51 and 75 to 81. The family is given to a pointer user as the trigger's tooltip: "{label} · {family}", and to a screen reader as the trigger's description (`aria-description`): the same text, or the `hint` when the picker has one.

### Tokens and strings

Tokens: `--helios-ui-border`, `--helios-ui-hover`, `--helios-ui-accent`, `--helios-ui-muted`, `--helios-ui-touch-target`. Strings: `palette.label` "Palette", `palette.choose` "Choose palette", `palette.find` "Find a palette", `palette.list` "Palettes", `palette.empty` "No matching palettes", `palette.current` "Workspace colors".

### Example

```html
<helios-setting label="Palette">
  <helios-palette-picker kind="sequential" value="interpolateViridis"></helios-palette-picker>
</helios-setting>
```

```js
picker.addEventListener('helios-change', (event) => {
  helios.behavior.mappers.setChannelConfig('node', 'color', { ...config, colormap: event.detail.value });
});
```

### Extending

`renderStrip(entry)` and `renderItem(entry, index)` are the override points (a strip with tick marks, a row with a count). `matches(entry, words)` replaces the search rule.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| edit-palette-01 | The trigger shows the strip and the name of the value; its accessible name is "Choose palette, Viridis". | Browser test |
| edit-palette-02 | Opening lists at most 28 rows; scrolling to the end adds more; `aria-setsize` equals the number of matches throughout. | Browser test with the full catalogue |
| edit-palette-03 | Typing two words lists the entries that contain both; a text that matches nothing shows "No matching palettes". | Browser test |
| edit-palette-04 | The chosen entry is the first row of an unfiltered list. | Browser test |
| edit-palette-05 | ArrowDown from the trigger, three more ArrowDown and Enter chooses the fourth row, closes the list and focuses the trigger. | Keyboard test |
| edit-palette-06 | Escape closes the list and does not close the window or sheet that holds the picker. | Browser test inside a floating window |
| edit-palette-07 | A touch swipe over the rows scrolls and chooses nothing; a tap chooses. | Touch test |
| edit-palette-08 | With `kind="diverging"` only diverging entries are listed; with `kind="sequential"` no scheme is. | Node test over the catalogue |
| edit-palette-09 | In a 285 pixel panel and in a phone sheet the open list stays inside its container. | Bounds check |
| edit-palette-10 | `tests/colormapPreview.test.js` and `tests/mappersPanel.test.js` pass unchanged; the cases of `tests/mappers-colormap-picker.spec.js` pass against the new picker with new selectors. | Run them |

---

## 2. `HeliosDirectionGlobe`

`<helios-direction-globe>` · extends `HeliosControl` · control kind `direction` · `editors/HeliosDirectionGlobe.js`

Edits a unit vector by aiming on a globe, with sliders and fields for its components or its angles. It has two modes: the direction of a light, and a signed axis.

### Reference

- **Mockup:** `directionControl`, [`light-direction.js` 165 to 422](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/light-direction.js#L165-L422); the lit globe and its arrow, lines 22 to 163; the axis globe, [`orbit-globe.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/orbit-globe.js); styles at [`instruments.css` 87 to 113](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/instruments.css#L87-L113). Tests [`light-direction.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/light-direction.mjs), [`light-orientation.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/light-orientation.mjs), [`camera-orbit.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/camera-orbit.mjs).
- **Current:** `createLightDirectionControl(attribute, { mode })` ([`LightDirectionControl.js` 37](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/LightDirectionControl.js#L37)): a flat pad with a dot. Test `tests/shadedLightingConfig.test.js`.
- **Pictures:** [`component-direction-globe`](reference/images/component-direction-globe.png), [`component-orbit-globe`](reference/images/component-orbit-globe.png).

### Anatomy

```
 Light from                         [ XYZ | Az·El ]     head: label and the representation
 ┌─────────┐   X ━━━━━━━━━●━━━━  [ 0.577 ]
 │  globe  │   Y ━━━━━━━━━●━━━━  [ 0.577 ]              three rows (XYZ), or two rows (Az°, El°)
 │  92×92  │   Z ━━━━━━━━━●━━━━  [ 0.577 ]
 └─────────┘
```

| Part | Rule | Mockup |
| --- | --- | --- |
| head | the label at the left, a compact segmented control at the right (buttons 24 high, 11px text) | `instruments.css` 100 to 102 |
| globe | a button, 92 by 92, round, no border, `touch-action: none`, crosshair cursor; an SVG with the view box 100 by 100 | line 88 |
| component row | a grid `10px minmax(24px, 1fr) minmax(40px, 4em)` with a gap of 5: the letter, a slider from -1 to 1 in steps of 0.01, a number field | line 97 |
| angle row | a grid `20px minmax(24px, 1fr) minmax(62px, 5.3em)` with a gap of 4: "Az°" from -180 to 180 or "El°" from -90 to 90, a slider in steps of 1, a number field | line 105 |
| touch | sliders, fields and the segmented buttons are at least the touch target high, also in narrow and short windows | lines 111 to 114 |

The editor spans both columns of a setting row (`layout="bare"`, [settings 7](04_settings.md#7-the-label-column)).

### Conventions of the vector

All **Mockup**, from the globe's tooltip (lines 102 to 106) and the test `light-orientation.mjs`:

1. The vector is in **view space**: +X is to the right, +Y is up, +Z is toward the viewer.
2. In `light` mode the value is the direction **from the surface toward the light source**. The arrow on the globe starts at the source and points at the centre, since light travels the other way. **Mockup:** the comment at line 44.
3. In `axis` mode the value is a signed axis. The marked end is the positive one.
4. The value is always of unit length. An input that is not three finite numbers, or is shorter than a millionth, is replaced by the previous value (at start, by the default: the diagonal `[1, 1, 1] / √3` for a light, `[0, 1, 0]` for an axis).
5. Azimuth is measured in degrees from +Z toward +X; elevation toward +Y. `x = sin(az) cos(el)`, `y = sin(el)`, `z = cos(az) cos(el)`.

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `value` | `value` (JSON) | `[x, y, z]` | by mode | |
| `mode` | `mode` | `'light'` or `'axis'` | `'light'` | |
| `representation` | `representation` | `'xyz'` or `'angles'` | `'xyz'` | which rows are shown. Stored under `<key>.representation` in the UI's own settings, not in the engine. |
| `label` | `label` | string | "Light from" or "Orbit axis" | |
| `rate` | | number | 30 | most changes published per second while dragging |
| `basis` | | `{ toView(v), fromView(v) }` | identity | converts between the stored vector and view space (the camera's orbit axis is stored in world space) |

Methods: `setDirection(vector)` shows a vector that changed elsewhere; it is ignored while the user is dragging, and it publishes nothing. Events: `helios-input` while aiming (throttled), `helios-change` on release or commit.

### Behaviour

1. **Aiming.** A press on the globe focuses it, captures the pointer and aims: the pointer's offset from the centre, as a fraction of the radius and limited to the disc, gives x and y; z is `√(1 - x² - y²)`, on the facing hemisphere. **Mockup:** `aim`, lines 309 to 323.
2. **Axis mode picks the nearer end.** At the press, the end of the axis nearer to the pointer is the one that follows it for the whole drag, so the far end can be taken by its handle. **Mockup:** lines 317 to 321; `light-direction.mjs` lines 136 to 172; `camera-orbit.mjs` lines 61 to 66.
3. **Publishing.** While aiming, the control redraws at once and publishes at most `rate` times per second; the release publishes the final value. A cancelled pointer restores the last published value. **Mockup:** `publish` and `update`, lines 183 to 198, and lines 341 to 348.
4. **A component slider** sets that component and scales the other two to keep unit length, keeping their bearing. At a pole, where the bearing is undefined, the last bearing is used. **Mockup:** `slide`, lines 212 to 220, and line 293.
5. **A component field** accepts a number from -1 to 1 on commit (Enter or leaving the field); anything else restores the shown value. **Mockup:** lines 229 to 241.
6. **Angles.** Azimuth is undefined at the poles; the control keeps the last azimuth until the vector leaves the pole, also when the user switches between the two representations. **Mockup:** lines 297 to 301; `light-direction.mjs` lines 101 to 106.
7. **Back hemisphere.** A vector with negative z is on the far side. The globe has `data-back="true"` and its arrow is drawn at 72% opacity. **Mockup:** line 287; `instruments.css` 94.
8. **Following.** With a `basis`, the view calls `setDirection` when the camera turns, so the globe shows the same world axis from the new angle without editing it. **Mockup:** [`view-views.js` 307 to 324](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/view-views.js#L307-L324); `camera-orbit.mjs` lines 89 to 94.
9. Fields show three decimals.

### The drawing

Two drawings share the control. Both are SVG, built once; aiming changes a small number of attributes.

**Light** (`mode="light"`). **Mockup:** `makeGlobe` and `makeArrow`, lines 24 to 163.

1. A sphere of radius 42 lit by the edited direction: a radial gradient is the height map of a hemisphere, and an SVG diffuse lighting filter with a distant light gives the shading, blurred slightly and tinted with the light's colour. The lit side of the globe is therefore the side the light comes from. `light-direction.mjs` lines 36 to 50 sample it.
2. Two reference ellipses (an equator and a meridian) and a rim, drawn above the shading.
3. An arrow in three solids (a foot of radius 5, a shaft of radius 2.1, a cone of radius 6.4, 40 units long in all), each a ring of 16 facets projected orthographically, shaded per facet, drawn back to front. Its foot is at the source: `(50 + 40x, 50 - 40y)`.

**Axis** (`mode="axis"`). **Mockup:** `orbitGlobe`, `orbit-globe.js` 46 to 217.

1. A glass sphere of radius 33 with a fixed, tilted grid of three parallels and four meridians, projected once.
2. An axle through the centre with two ends. The positive end is a hexagonal arrowhead with shaded facets; the negative end is a socketed cap. Each end has `data-sign` and `data-back`.
3. The far end and the axle show through the glass at reduced opacity. The near end is drawn last. `light-direction.mjs` lines 182 to 204 check oblique, head-on and vertical views.

**Colours.** The mockup writes fixed colours. In the library every fill and stroke is a token, and the facet shades are mixes of two tokens, set as `color-mix(in srgb, var(--helios-ui-globe-solid-dark), var(--helios-ui-globe-solid-light) N%)` with N computed per facet. The drawing therefore follows the theme with no code. **New.** The tokens are added to [themes 5](02_themes_and_tokens.md#5-component-tokens): `--helios-ui-globe-fill`, `--helios-ui-globe-rim`, `--helios-ui-globe-grid`, `--helios-ui-globe-light`, `--helios-ui-globe-solid-dark`, `--helios-ui-globe-solid-light`.

### Keyboard

On the globe. **Mockup:** lines 349 to 383.

| Key | Action |
| --- | --- |
| ArrowLeft, ArrowRight | x by 0.05 down or up |
| ArrowUp, ArrowDown | y by 0.05 up or down |
| PageUp, PageDown | z by 0.05 up or down |
| Shift with any of these | steps of 0.01 |
| Space, Enter | flips z: the same place on the other hemisphere |
| Home | the default direction |

The result is normalised after every key. The sliders and fields have their own native keys.

### Accessibility

1. The globe is a button named "Set light source direction" or "Set orbit axis". Its description is the vector, "X 0.577, Y 0.577, Z 0.577", updated as it changes. The SVG is hidden.
2. The help that the mockup puts in a `title` (how to drag, the axes, the keys) is a description element referenced by `aria-describedby` and shown as the tooltip. No `title` attribute ([bars, rule 6](08_bars_and_tools.md#1-heliosbar)).
3. Sliders are named "Light X slider" and fields "Light X" ("Orbit axis X" in axis mode); angle fields "Light azimuth in degrees" and "Light elevation in degrees", sliders "Light azimuth" with `aria-valuetext` "{n}°". **Mockup:** lines 225 to 226, 255 to 256 and 306.
4. The representation control is a radio group named "Light coordinates", with the options "XYZ" (tooltip "Cartesian components (X, Y, Z)") and "Az·El" ("Azimuth and elevation in degrees").
5. Every function of the globe is available from the fields, so a user who cannot aim loses nothing.
6. **Forced colours.** The globe is a button drawn by its picture, with no border, and a picture keeps its own colours under `forced-colors: active`. Its boundary there is the outline of the sphere: the rim of the light's sphere (`__rim`) and of the axis' glass (`__edge`) are stroked in `ButtonBorder`, 1.5 units wide (1.38 pixels at the globe's 92), by a `forced-colors` rule of the globe's sheet. Nothing else of the drawing changes, and the focus ring is drawn around the button as before ([themes 6.2](02_themes_and_tokens.md#63-forced-colours)). **New**

### Example

```html
<helios-direction-globe key="behaviors.appearance.shadedLightDirection"></helios-direction-globe>
```

```js
const axis = document.createElement('helios-direction-globe');
axis.mode = 'axis';
axis.basis = { toView: (world) => viewAxis(helios, world), fromView: (view) => worldAxis(helios, view) };
axis.value = helios.cameraControls().orbitAxis;
axis.addEventListener('helios-change', (e) => helios.cameraControls({ orbitAxis: e.detail.value }));
```

### Extending

`renderGlobe(svg)` returns `{ update(vector) }` and is the override point for another drawing (a compass, a clock face). The numeric part is [`HeliosVectorField`](03_controls.md#15-heliosvectorfield) with `normalize`.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| edit-globe-01 | Home gives the diagonal; ArrowRight adds 0.05 to x and Shift with PageDown takes 0.01 from z, each followed by a rescale to unit length. A click a quarter of the globe's width right of and below the centre gives `[0.5, -0.5, 0.707]` on the front hemisphere. A drag from the centre past the upper right edge gives `[0.707, 0.707, 0]`. | Port of `light-direction.mjs` lines 51 to 78 |
| edit-globe-02 | The globe's lit side follows the direction: with the light at +X, two samples near the centre differ by less than 18 levels and a sample toward the light is more than 30 levels brighter. | Port of lines 36 to 50 (pixel samples of a screenshot) |
| edit-globe-03 | Space flips to the back hemisphere (`data-back` is `true`). The Z slider at -1 gives `[0, 0, -1]`; typing 0 into Z there keeps the previous vector; a field value of -0.5 for Y rescales the other two. | Port of lines 63 to 65 and 79 to 92 |
| edit-globe-04 | ArrowRight on the representation control chooses angles and hides the component rows. With elevation 90 the azimuth field keeps -113.243 after a switch to XYZ and back. Azimuth 135 with elevation 30 is on the back hemisphere. Hiding and showing the section keeps the representation. | Port of lines 93 to 121 |
| edit-globe-05 | The control stays inside a 322 pixel panel and a 390 pixel phone; on the phone the sliders are at least 36 high. | Port of lines 123 and 124 |
| edit-globe-06 | In axis mode, from `[0.6, 0, 0.8]`, a click at half the radius to the left moves the nearer, negative end there: the axis reads `[0.5, 0, -0.866]` and the positive end has `data-back`. A drag from there to the right keeps hold of the same end. | Port of lines 136 to 174 |
| edit-globe-07 | For five directions the near end of the axis is drawn last; head-on, the positive end shows six facets and the negative end its cap; the element count of the SVG is the same for all five. | Port of lines 182 to 204 |
| edit-globe-08 | `setDirection` shows the vector and publishes nothing: the count of published changes is the same before and after six calls. | Port of lines 175 to 181 and 205 |
| edit-globe-13 | A drag of 400 milliseconds publishes at most 13 `helios-input` events and one `helios-change` on release. | New browser test with a counter |
| edit-globe-09 | With the renderer running, a light from `[1, 1, 1]` moves the brightness centroid of a shaded node right and up by more than 2 pixels, a light from `[-1, -1, 1]` left and down, and a light from the front gives more than three times the light of one from behind. | Port of `light-orientation.mjs` lines 44 to 73, for WebGL and WebGPU |
| edit-globe-10 | With the camera turned to face world X, setting the globe's Z to 1 writes the world axis that points at the viewer; Space writes its negative. A click on the end opposite the marker stays on the back hemisphere. An orbiting camera and a camera turn redraw the globe and leave the stored axis unchanged. The axis and the chosen representation survive a save and a reload. | Port of `camera-orbit.mjs` lines 44 to 104 |
| edit-globe-11 | Bound to `behaviors.appearance.shadedLightDirection`, the globe and a vector field on the same key show the same value after either changes. | controls-vector-04 |
| edit-globe-12 | Changing the theme changes the computed fill of the sphere and of a facet. | Browser test |
| edit-globe-14 | Under forced colours the outline of the sphere, in both modes and with the direction in front or behind, is stroked in `ButtonBorder` at 1 pixel or more, is drawn over the sphere, and is a circle around the middle of the button that spans more than half of it; without forced colours its stroke is the theme's. The focused globe has the focus ring in `Highlight`. | Browser test with `forcedColors: 'active'` (the gallery walk reads the same stroke: a control drawn by an SVG is bounded by the outer shape of its picture) |

---

## 3. The channel model

`editors/mapping/channelModel.js`. Plain functions and data; no DOM. It is the part of `MappersPanel.js` that knows the engine, taken out so that the board, the editor, tests and hosts share it.

### Reference

- **Mockup:** `channels`, `values`, `types`, `defaultSource` and `unassignedSource`, [`style-views.js` 8 to 32 and 117 to 212](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/style-views.js#L117-L212). The mockup keeps what the user chooses in its own keys and does not write to the engine.
- **Current:** `MappersBehavior.getChannelConfig(mode, channel)` and `setChannelConfig(mode, channel, config)` ([lines 216 to 271](https://github.com/filipinascimento/helios-web/blob/489f14a/src/behaviors/MappersBehavior.js#L216-L271)), the event `mappers:changed` with `{ mode, channel }`, the types of [`apiValues.js` 782 to 791](https://github.com/filipinascimento/helios-web/blob/489f14a/src/apiValues.js#L782-L791), the transforms of lines 479 to 487, the endpoints of lines 803 to 807, and `resolveAllowedTypes` in [`MappersPanel.js` 1486 to 1500](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/MappersPanel.js#L1486-L1500).

### 3.1 Channels

| Scope | Channels (id and name) |
| --- | --- |
| `node` | `color` Color, `size` Size, `shape` Shape, `outline` Outline width, `outlineColor` Outline color, `position` Position |
| `edge` | `color` Color, `width` Width, `opacity` Opacity, `decoration` Decoration |
| `label` | `color` Text color, `size` Font size, `weight` Font weight, `style` Font style, `outline` Outline width, `outlineColor` Outline color |

Discrete channels have fixed choices: `shape` (Circle, Square, Diamond, Triangle, Cross, Star, Wye), `decoration` (Solid, Dashed, Arrow, Dashed arrow), `weight` (Normal, Bold, 100 to 900), `style` (Normal, Italic). **Mockup:** lines 8 to 32. The engine also has a node `opacity` channel (`MappersBehavior.js` line 43) that the mockup does not list; the library lists it after Size.

`listChannels(scope)` returns `{ id, label, kind: 'color' | 'number' | 'choice' | 'position', choices?, colorToken }[]`.

### 3.2 Sources

What a channel takes its value from:

| Source | Offered for | Engine config |
| --- | --- | --- |
| Fixed value | every channel | `type: 'constant'`, `value` (for an edge with separate ends, `{ source, target }`) |
| an attribute of the scope | when a method exists (3.3) | by method |
| Index | numeric channels | an attribute named `$index` |
| a visual of the node (`color`, `size`, `outline`, `outlineColor`, `position`) | node channels | passthrough of that visual attribute |
| Node · {attribute} | edge channels other than decoration, for Float node attributes of dimension 4 (colour) or 1 | `type: 'nodeAttribute'`, with `endpoints` `'both'`, `'source'` or `'destination'` |
| Layout | node `position` | the position comes from the layout (`layout` in the current panel) |
| Edge state flags | edge `decoration` | `type: 'passthrough'` of the edge state attribute |
| Label settings | label channels | the value of the label settings (`inherit` in the current panel) |
| Node color | label colours | the attribute `color` |
| Contrast with text | label `outlineColor` | `'auto-contrast'` |
| Custom mapping | a channel whose config has functions | shown, not editable; the editor shows the description and source the config carries |

`listSources(helios, scope, channel)` returns them in the order of the mockup (lines 224 to 245). The channel's own unassigned source is "Label settings" for labels, "Layout" for position, else "Fixed value" (`unassignedSource`, lines 210 to 212): disconnecting a cable sets it.

### 3.3 Methods

`channelMethods(scope, channel, attribute)` returns how an attribute can drive a channel, and therefore whether a cable between them is allowed. **Mockup:** `types`, lines 121 to 148.

| Attribute | Channel | Methods |
| --- | --- | --- |
| numeric, dimension 3 | `position` | Passthrough |
| anything else | `position` | none |
| String or Category, dimension 1 | any but position | Categories |
| not numeric | | none |
| numeric, dimension 1 | `shape`, `decoration` | Ranges (not for a Boolean), and Passthrough for `decoration` |
| numeric | `weight`, `style` | none |
| numeric, dimension 1 | a colour channel | Color scale |
| numeric, dimension 3 or 4 (nodes) or 4 or 8 (edges) | a colour channel | Passthrough |
| numeric, dimension 1 | a number channel | Scale, Passthrough |
| numeric, dimension 2, edges | a number channel | Passthrough (one value per end) |

Numeric means Boolean, Float, Integer, UnsignedInteger, Double, BigInteger or UnsignedBigInteger. Index counts as an Integer of dimension 1, except for `shape` and `decoration`.

| Method | Engine type | Fields |
| --- | --- | --- |
| Scale | `linear` | `attributes`, `domain`, `range`, `transformType`, `transformPower`, `defaultValue`, `rules` |
| Color scale | `colormap` | `attributes`, `colormap`, `domain`, `divergent`, `clamp` (`{ min, max }`), `alpha`, `transformType`, `transformPower`, `defaultValue`, `rules` |
| Categories | `categorical` | `attributes`, `domain` (category ids or strings), `range` (one value each), `defaultValue` |
| Ranges | `threshold` | `attributes`, `domain` (the bounds), `range` (one value more than bounds) |
| Passthrough | `passthrough` | `attributes` |

The field names are those the pipeline reads ([`Mapper.js` 343 to 384](https://github.com/filipinascimento/helios-web/blob/489f14a/src/pipeline/Mapper.js#L343-L384)).

### 3.4 The draft

```ts
interface ChannelDraft {
  scope: 'node' | 'edge' | 'label';
  channel: string;
  source: string;                 // 'fixed', 'index', 'layout', 'label-settings', 'node-color', 'contrast',
                                  // 'state-flags', 'custom', 'attribute:<name>', 'visual:<name>', 'node:<name>'
  method?: 'scale' | 'color-scale' | 'categories' | 'ranges' | 'passthrough';
  fixed?: { value: unknown; split?: { source: unknown; target: unknown }; alpha?: number; cycle?: boolean };
  scale?: {
    domain: [number, number]; range?: [number, number]; palette?: string;
    transform: 'linear' | 'log' | 'log1p' | 'logit' | 'power' | 'percentile';
    exponent: number; divergent: boolean; clampMin: boolean; clampMax: boolean; alpha: number;
    missing: unknown; overrides: { condition: '=' | '<' | '≤' | '>' | '≥' | 'NaN' | 'Null'; match: number; value: unknown }[];
  };
  categories?: {
    palette?: string; values: Record<string, unknown>; other: unknown;
    order: 'frequency' | 'alphabetical' | 'natural' | 'manual'; manual: string[]; cap: number;
    distribute?: [number, number]; direction?: 'ascending' | 'descending';
  };
  ranges?: { bounds: number[]; values: unknown[] };
  endpoints?: 'both' | 'source' | 'destination';
}
```

| Function | Purpose |
| --- | --- |
| `draftFromConfig(helios, scope, channel, config)` | reads what the engine has into a draft. A config with functions gives `source: 'custom'`. |
| `configFromDraft(helios, draft)` | builds a serializable config. Returns `{ config }` or `{ error }` (a category list with no categories, bounds out of order). |
| `sourceOf(config)` | the source id alone, for the board |
| `connectDraft(helios, scope, channel, attribute)` | the draft a new cable creates: the first method of 3.3, a domain from the attribute's extent (read as in [09, section 1](09_data_and_charts.md#1-rules-for-reading-network-data)), the default palette or the channel's default range |
| `disconnectDraft(scope, channel)` | the unassigned source, keeping the fixed value the channel had before it was connected |

Rules:

1. **The engine is the source of truth.** The draft of a channel is built from `getChannelConfig` each time the editor opens or `mappers:changed` arrives for that channel. Nothing about a mapping is stored in the UI's settings except presentation: which channel is selected, which folds are open, the board's height and scroll positions.
2. **Round trip.** `configFromDraft(draftFromConfig(c))` equals `c` for every serializable config the current panel can produce. This is the first test written in the mapping phase, one case per mapper type, against `MappersBehavior` ([master plan, phase 8](plan.md)).
3. **Remembered per source.** When the user switches a channel from one attribute to another and back, the draft of the first is restored. The editor keeps drafts per `scope.channel.source` for the life of the panel (not in storage). **Mockup:** the key `method.<source>`, line 323.
4. **Percentile and quantile** transforms need the ranks of the attribute; the engine builds them. The draft only names the transform.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| edit-model-01 | `channelMethods` equals the mockup's `types` for every pair of the fixture (each attribute type, dimensions 1 to 4 and 8, every channel of the three scopes). | Node test over the table, generated once from the mockup function |
| edit-model-02 | Round trip for each engine type: constant, linear, colormap, categorical, threshold, passthrough, nodeAttribute, and the label and position sources. | Node test with `MappersBehavior` |
| edit-model-03 | `connectDraft` of a Float attribute to node size gives a linear config whose domain is the attribute's extent. | Node test |
| edit-model-04 | A config that holds a function reads as `custom` and is never written back by the editor. | Node test |
| edit-model-05 | The model imports nothing from the DOM, and from `components/` only the two modules of `components/data/` that have no element and no DOM either: `attributes.js` (what an attribute is) and `elementIds.js` (the ids a scan goes through). | Import check |

---

## 4. `HeliosMappingBoard`

`<helios-mapping-board>` · extends `HeliosElement` · `editors/mapping/HeliosMappingBoard.js`

Two lists side by side, attributes at the left and visual channels at the right, joined by cables. A cable from an attribute to a channel means "this attribute drives this visual".

### Reference

- **Mockup:** `mappingBoard`, [`mapping-board.js` 19 to 593](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/mapping-board.js#L19-L593); [`mapping-board.css` 1 to 174 and 261 to 315](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/mapping-board.css#L1-L174). Tests [`mapping-cables.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/mapping-cables.mjs), [`mapping-connectors.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/mapping-connectors.mjs).
- **Current:** none. The Mappers panel chooses a channel from a row of icons and an attribute from a select.
- **Pictures:** [`component-mapping-board`](reference/images/component-mapping-board.png), [`panel-mapping-nodes`](reference/images/panel-mapping-nodes.png).

### Anatomy

```
 [ Find attribute                                  ]
 Attributes                        Visuals
 ┌──────────────────────┐          ┌──────────────────────┐
 │ Aa  Name           ○ │          │ ○  ◉  Color          │   a row: body button and port button
 │ #   Degree         ●━━━━━━━━━━━━━●  ◐  Size           │   a cable: one colour for the line
 │ ▦   Group          ●━━━━━━━━━━━━━●  ◉  Color          │   and for both of its connectors
 │ #   Score          ○ │   gutter │ ○  ◇  Shape          │
 └──────────────────────┘          └──────────────────────┘
                     ━━━  (height grip)
```

| Part | Class | Rule | Mockup |
| --- | --- | --- | --- |
| search | `__search` | a search field "Find attribute", named "Find mapping attribute" | lines 35 to 38 |
| grid | `__grid` | two columns with a gap of `clamp(54px, 15%, 84px)`, the cable gutter. A grid narrower than 360 pixels stacks the two lists ("Stacked" below). | css 7 to 11 |
| column head | | "Attributes" and "Visuals", group label style | lines 42 to 50 |
| list | `__sources`, `__channels` | at most 185 high (or the chosen height), scrolls on its own. **The scroll track of each list is in the gutter**: the visuals list is laid out right to left so its track is on its inner side, and both lists reach into the gutter by `clamp(16px, 7.5cqi - 11px, 31px)` so a scroll thumb never covers a connector. | css 4 to 41 |
| row | `__socket` | a body button (a type mark and the name) and a port button with the connector. Attribute rows have the port at the right, channel rows at the left (at the right too when the lists are stacked). Rows shrink with their list; a name longer than its row ends in an ellipsis. The name of every built-in channel is read in full in a board of 220 pixels or more, stacked or side by side, with one exception of a fifth of a pixel: in a board of exactly 360 pixels with ports of the touch size "Outline width" ends in an ellipsis after "Outline wid". | lines 81 to 121; css 261 to 295 |
| connector | `__connector` | a 9 pixel ring, 2 pixels of `--helios-ui-socket`. Filled when connected. The port button is 18 wide (the touch target when the pointer is coarse). | css 51 to 71 and 288 to 315 |
| cables | `__wires` | an SVG over the grid, above the lists, hidden from assistive technology | lines 47 to 50; css 79 to 118 |
| height grip | `__grip` | a `separator`, 11 high (18 for touch), with a 23 by 3 bar | lines 51 to 59; css 119 to 134 |
| status | `__status` | a visually hidden `status` that announces connections | line 60 |

**Stacked.** Side by side, a row of the visuals with ports of the touch size keeps 80 pixels for its name in a board of 360 pixels: `(360 - 54) / 2 - 12 - 61`. That is the width of the longest name of a built-in channel, "Outline width" (80.2 pixels in the system font of the reference machine; from 361 pixels it is whole). A narrower board cannot give both columns that room (in the Mapping panel of a page of 1280 pixels zoomed to 200% the board is 229 pixels wide, and its two rows keep 39 pixels for both names), so a least width for one column, with the other yielding, has nothing to take from. The lists are stacked instead, by a container query on the grid (`@container helios-mapping-board (max-width: 359.9px)`): the width of the board decides, in a dock, a window or a phone, and not the width of the page. **New**

```
 Attributes
 ┌───────────────────────────────┐
 │ Aa  Name                   ○  │
 │ #   Degree                 ●━━┿━╮      the lane: 40 pixels at the right of both lists,
 │ ▦   Group                  ●━━┿╮┃      between the connectors and the scroll tracks
 └───────────────────────────────┘┃┃
 Visuals                          ┃┃
 ┌───────────────────────────────┐┃┃
 │ ◉   Color                  ●━━┿╯┃
 │ ◐   Size                   ●━━┿━╯
 │ ◇   Shape                  ○  │
 └───────────────────────────────┘
```

1. The attributes stand above the visuals, 6 pixels apart, each list as wide as the board and as high as side by side. Both lists are laid out left to right, and the ports of both are at the right, each connector at the right end of its port.
2. The gutter is gone. Each list keeps a **lane** of 40 pixels at its right, between its connectors and its scroll track: room for the reach of a cable (30 pixels from its connector, 8.5 of them inside the row), a scroll track of 15, and 3.5 to spare. The cables run down it, bent to the right ([cords, rule 1](#5-mappingcords)).
3. A cable passes the ports of the rows between its two ends. The ports lie above the cables, so a press on a port is the port's; a cable is taken where it bends out, beside the rows. The end of a row scrolled out of view lies in the lane at the edge of its list, to the right of the connector, spread by rank as in the gutter.
4. Order of the keyboard, names, and every behaviour below are the same in both layouts: only the places change.

**Type marks.** An attribute row shows the kind of the attribute: text ("Aa"), number ("#"), category, vector. A channel row shows a mark for the channel. The mockup uses glyph characters (lines 91 to 103 and 253 to 258). The library uses icons from the registry, `type-text`, `type-number`, `type-category`, `type-vector` and `channel-<id>`, so that they render the same in every font. **New**

### Colour

All **Mockup**, lines 158 to 182, and the test `mapping-connectors.mjs`:

1. **A connector has no colour of its own.** Unconnected, it is a plain ring.
2. **A connection gives its line and both of its connectors one colour**, the colour of the channel.
3. **An attribute that feeds several visuals shows all of its lines**: its connector is a conic gradient with an equal share for each colour.
4. The channel colours are tokens, `--helios-ui-channel-color`, `-size`, `-shape`, `-decoration`, `-outline`, `-outline-color`, `-position`, `-opacity`, `-weight` and `-style` (width uses the size colour); a channel without one uses `--helios-ui-cable-color`. Dark values are those of `mapping-board.js` lines 5 to 17 and 163. **New** as tokens; they are added to [themes 5](02_themes_and_tokens.md#5-component-tokens).
5. Colour is never the only sign: the cable itself joins the two rows, and the port's name says what it is connected to.

### Properties

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `'node'`, `'edge'`, `'label'` | `'node'` | Shorthand: the board reads channels, attributes and connections from the scope's Helios instance through the channel model, and writes through it. |
| `channels` | `{ id, label, colorToken?, icon? }[]` | from the model | |
| `attributes` | `{ name, kind }[]` | from the network | |
| `connections` | `Record<channelId, attributeName or null>` | from the model | |
| `canConnect` | `(channel, attribute) => boolean` | `channelMethods(...).length > 0` | |
| `selected` | string | `'color'` | the channel whose editor is shown |
| `inspected` | string or null | `null` | the attribute whose details are shown instead |
| `listHeight` | number or null | `null` | the chosen height of the lists, 72 to 420 |
| `query` | string | `''` | the search text |

With `scope` set, the last four are bound to the UI's settings under `mapping.<scope>.board.*` (`height`, `query`, `sourcesTop`, `channelsTop`) and `mapping.<scope>.channel`. **Mockup:** `readView` and `saveView`, lines 30 to 31 and [`style-views.js` 250 to 251](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/style-views.js#L250-L251).

Used without `scope`, the board is a general patch board: a host gives the four lists and handles the events itself.

### Methods and events

| Member | Description |
| --- | --- |
| `disconnect(channel)` | removes the channel's connection and keeps its attribute armed (see behaviour 6) |
| `helios-connect` | `{ channel, attribute, from }`: a cable was made. `from` is the channel it was moved from, when an existing cable was rewired to another channel. Cancelable. |
| `helios-disconnect` | `{ channel, attribute }`. Cancelable. |
| `helios-select` | `{ channel }` or `{ attribute }`: a body button was pressed |
| `helios-preview` | `{ channel, attribute }` or `{}`: a possible connection is under the pointer or has focus, or no longer. A view may preview the mapping on the canvas. |

With `scope` set, the board performs the connection itself after the event (through `connectDraft` and `setChannelConfig`), unless the event was cancelled.

### Behaviour

Each row has two buttons, so that selecting and connecting never conflict.

1. **Body button.** Pressing a channel's body selects the channel: the view shows its editor ([section 6](#6-helioschanneleditor)). Pressing an attribute's body shows the attribute's details. The selected row is filled and its button has `aria-pressed`. Hovering a body changes nothing on the board. **Mockup:** lines 442 to 449; `mapping-cables.mjs` lines 77 to 89.
2. **Port button, click to connect.** Pressing an attribute's port arms it (`aria-pressed`). While it is armed, channel rows that can take it are marked available, the others are dimmed to 38% and their ports are disabled, and a loose cable follows the pointer. Pressing an available channel's port connects. The same works from a channel's port to an attribute. Pressing the armed port again, Escape, or a press outside the board disarms. **Mockup:** `arm`, `clicked` and `refreshInputStates`, lines 127 to 157, 281 to 287 and 433 to 440; lines 557 to 566.
3. **Port button, drag to connect.** A drag from a port, after 4 pixels of movement, pulls a cable. Over a row that can take it, the row is outlined and the cable snaps to its connector. Releasing there connects; releasing elsewhere retracts the cable. **Mockup:** `down`, `move` and `finish`, lines 337 to 421.
4. **Rewiring.** A drag from the port of a connected channel, or from the cable itself, moves that end. The end taken is the one nearer to where the cable was pressed. Dropped on another row it rewires; dropped on nothing it disconnects, and the cable retracts into the end that stayed. **Mockup:** lines 347 to 366 and 412 to 416; `mapping-cables.mjs` lines 99 to 115.
5. **One attribute per channel.** Connecting a channel that already has a cable replaces it. One attribute can feed any number of channels.
6. **Disconnecting keeps the attribute in hand.** A press on the port of a connected channel, or Delete or Backspace on the channel's row, removes the connection and arms the attribute it had, so that the next press connects it elsewhere. If the attribute was hidden by the search, the search is cleared. **Mockup:** `unpatch`, lines 300 to 315; `mapping-cables.mjs` lines 110 to 112.
7. **Search** hides attribute rows whose name does not contain the text. Cables to hidden rows are not drawn. With no match: "No matching attributes". **Mockup:** lines 326 to 336.
8. **Cables to rows scrolled out of view** end at the edge of the list with a small chevron, spread along the gutter by their rank, so the user sees that a connection continues above or below. **Mockup:** `end`, lines 203 to 218; `mapping-cords.js` 109 to 113; `mapping-cables.mjs` lines 141 to 144.
9. **Height.** The grip changes the height of both lists between 72 and 420 pixels by dragging, or with the keys of the table below; a double click returns to the automatic height. **Mockup:** lines 184 to 189 and 496 to 526.
10. **Touch.** A touch on a body scrolls the list or presses the button; only the port starts a drag (`touch-action: none` on the port alone). Tap to arm and tap to connect work as with a mouse. **Mockup:** line 343; `mapping-cables.mjs` lines 150 to 169.
11. **Announcements.** The status says "{attribute} connected to {channel}" and "{channel} disconnected". **Mockup:** lines 314 and 324, which use an arrow between the two names.
12. **Lifetime.** Window listeners, the resize observer and the cable animation exist only while the element is connected. **Mockup:** `startBoard` and `stopBoard`, lines 534 to 579.

### Keyboard

| Key | Where | Action |
| --- | --- | --- |
| Tab | | the search field, then each button of each row in order, then the grip. **New:** each list is one tab stop with arrow keys moving between rows and between the body and the port ([architecture 11](01_architecture.md#11-focus)). The mockup has one stop per button. |
| Enter, Space | body | selects |
| Enter, Space | port | arms, connects to the armed end, or disconnects, as a click does |
| Delete, Backspace | a channel row | disconnects (the row declares `aria-keyshortcuts`) |
| Escape | board | cancels a drag, disarms |
| ArrowUp, ArrowDown | grip | 12 pixels shorter or taller |
| Home, End | grip | 72 and 420 pixels |

When a port is armed and focus moves by keyboard to a port that can take it, that row is marked as the target, and the preview event fires, as on hover. **Mockup:** lines 466 to 478.

### Accessibility

1. Body buttons are named "Attribute {name}" and "{channel} channel". Port buttons are named "Attribute port, {name}" and "Visual port, {channel}", with the state in the description: "Color from Score. Drag to rewire. Press to disconnect." or "Choose or drag to an attribute". **Mockup:** lines 87 to 88 and 151 to 156.
2. **An item says what it is connected to** in the description of its body button (`aria-description`), patched in place when a connection changes: an attribute "Mapped to Color", or "Mapped to Color and Size" for more than one visual (the visuals in the order of the board, as a list in the language of the page, `Intl.ListFormat`), and no description when it is not mapped; a channel "Mapped from Score", and none when it is free. **New.** The pressed state of a body (`aria-pressed`, which the macOS accessibility interface gives as the value 1 or 0 of a toggle button) says only whose details or editor is shown (behaviour 1): it is not the connection.
3. A connection can be made, moved and removed with the keyboard alone: arm a port with Enter, move to the other port, Enter. `mapping-cables.mjs` lines 116 to 123 do exactly this.
4. The same connections can be made without the board at all: the channel editor has a "Source attribute" select, and the attribute details have "Connect to" ([section 6](#6-helioschanneleditor)). The board is a faster view of the same state, not the only way.
5. The grip is a `separator` with `aria-orientation="horizontal"`, `aria-valuemin` 72, `aria-valuemax` 420 and `aria-valuenow`, named "Mapping board height".
6. Cables respect reduced motion ([section 5](#5-mappingcords)).
7. The two lists are groups named by their headings, "Attributes" and "Visuals". The board has no other group.

### Strings

`board.find` "Find attribute", `board.attributes` "Attributes", `board.visuals` "Visuals", `board.empty` "No matching attributes", `board.height` "Mapping board height", `board.connected` "{attribute} connected to {channel}", `board.disconnected` "{channel} disconnected", `board.attributeMapped` "Mapped to {channels}", `board.channelMapped` "Mapped from {attribute}".

### Example

```html
<helios-mapping-board scope="node"></helios-mapping-board>
```

```js
const board = document.createElement('helios-mapping-board');
board.attributes = [{ name: 'Voltage', kind: 'number' }, { name: 'Zone', kind: 'category' }];
board.channels = [{ id: 'fill', label: 'Fill' }, { id: 'height', label: 'Height' }];
board.connections = { fill: 'Zone', height: null };
board.canConnect = (channel, attribute) => channel !== 'height' || attribute === 'Voltage';
board.addEventListener('helios-connect', (e) => applyToMyChart(e.detail.channel, e.detail.attribute));
```

### Extending

`renderSocket(item, side)` builds a row; `cords` is the cable drawer and can be replaced by any object with `update(specs)`, `retract(id, fromSource)` and `dispose()` (straight lines, for instance).

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| edit-board-01 | A connected channel has a cable whose path is a smooth curve, and pressing a body shows its editor without creating any target or loose cable. | Port of `mapping-cables.mjs` lines 73 to 89 |
| edit-board-02 | Arming an attribute disables the ports of channels that cannot take it (their bodies stay enabled) and marks the others available. | Port of lines 90 to 93 |
| edit-board-03 | Arm an attribute, press a channel's port: connected. Drag that channel's connector to another channel: the connection moves. | Port of lines 95 to 101 |
| edit-board-04 | Dragging the cable near its attribute end to another attribute rewires the source. | Port of lines 102 to 109 |
| edit-board-05 | Pressing a connected port disconnects and leaves the attribute armed; dragging a connector to empty space disconnects. | Port of lines 110 to 115 |
| edit-board-06 | Keyboard only: Enter on a channel port, Enter on an attribute port connects; Delete on the channel's body disconnects. | Port of lines 116 to 123 |
| edit-board-07 | With reduced motion a new cable does not move after it is drawn. Escape during a drag leaves the connections unchanged. | Port of lines 125 to 140 |
| edit-board-08 | A cable to a row scrolled above the list ends at the list's top edge. Home on the grip sets 72. | Port of lines 141 to 147 |
| edit-board-09 | Tap on a body, tap on two ports, and a touch drag from a connector all work. | Port of lines 150 to 169 (the touch drag in Chromium) |
| edit-board-10 | Each line has its own colour; both connectors of a line have its colour as ring and fill; unconnected connectors are plain rings. | Port of `mapping-connectors.mjs` lines 49 to 63 |
| edit-board-11 | An attribute that feeds two visuals has a conic gradient that contains both colours. | Port of lines 65 to 75 |
| edit-board-12 | Side by side (a board of 360 pixels or more), both scroll tracks are in the gutter: the visuals list is right to left, both lists reach at least 16 pixels into the gutter, each track is at least 24 pixels from its connectors, and the lists are at least 12 pixels apart. | Port of lines 77 to 97 |
| edit-board-13 | In a narrow panel no row is wider than its list and no connector leaves it. | Port of lines 99 to 114 |
| edit-board-14 | With `scope="node"`, a connection made on the board is in `getChannelConfig('node', channel)`, and a config set from code draws its cable. | Browser test with the engine |
| edit-board-15 | A board with a host's lists works with no Helios instance. | The second example above |
| edit-board-16 | Removing the board leaves no listener on `window` or `document` and no animation frame. | Listener and frame counts |
| edit-board-17 | A board narrower than 360 pixels stacks its lists: at 229 pixels with ports of the touch size (the Mapping panel at 200% zoom), and at 220 and 359 pixels with a pointer, each list is as wide as the board and neither scrolls sideways; every name of a row is shown in full (`scrollWidth` equals `clientWidth`), "Outline width" and "Outline color" included; every port is at the right of its body; each scroll track is 24 pixels or more from its connectors; no two buttons of the board overlap. At 360 pixels the lists stand side by side; a board resized across that width changes layout, and its cables end on their connectors in both. | Browser test with measured boxes |
| edit-board-18 | With the lists stacked a cable starts and ends at the centres of its two connectors, which stand one above the other, bends to the right between them and to the left of neither, and stays clear of the scroll tracks; cables of a higher rank bend further out. The end of a row scrolled out of view is at the edge of its list, in the lane to the right of the connectors. Every port that is shown takes a press across its whole width, where a cable passes too; a cable dragged from its bend to another visual moves there. | Browser test; unit test of `cableEnd` |
| edit-board-19 | The body of an attribute is described "Mapped to Color", or "Mapped to Size and Outline width" for two visuals, and has no description when it is not mapped; the body of a channel is described "Mapped from Score". A connection made, removed or set by the host changes the descriptions of both ends on the same buttons. | Browser test of `aria-description` and of the description the browser computes; flow 5 of `ui-a11y-flows.spec.js` for what is said |

---

## 5. `MappingCords`

`editors/mapping/MappingCords.js`. Not an element. Draws the cables of a board into an SVG and animates them as short hanging cords.

**Mockup:** `createMappingCords(svg)`, [`mapping-cords.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/mapping-cords.js) (214 lines).

```ts
interface CordSpec {
  id: string;                      // the channel id, or 'loose' for a cable being pulled
  channel: string | null;
  rank: number;                    // order among the cables, for the sag and the edge offset
  a: { x: number; y: number; side?: 'above' | 'below' };   // the attribute end
  b: { x: number; y: number; side?: 'above' | 'below' };   // the channel end
  color: string;
  tip?: { x: number; y: number };  // where a loose end is; draws a plug there
  loose?: boolean;
  sideways?: boolean;              // the lists of the board are stacked: the cord hangs to the right
}
function createMappingCords(svg: SVGSVGElement): {
  update(specs: CordSpec[]): void;
  retract(id: string, fromSource: boolean): void;
  dispose(): void;
};
```

Rules, all **Mockup**:

1. **A cord is a chain of 14 segments** pinned at both ends. Its rest shape is a parabola with a sag of `min(17, 5 + 0.1 × horizontal distance + 2 × rank)` pixels; a cord whose two ends are both below the lists hangs upward. Lines 13 to 20 and 141 to 143. **New:** a **sideways** cord (`sideways`, between the stacked lists of a narrow board, whose connectors stand one above the other) hangs to the right instead of down: its rest shape bends along x by `min(30, 10 + 4 × rank, 4 + 0.2 × vertical distance)` pixels, so that cords stand 4 pixels apart by their rank and a short one does not loop, and the pull of rule 2 acts along x. It never hangs to the left.
2. **Integration** is Verlet at 120 steps per second with a damping of 0.97, gravity, and 8 passes of a length constraint that alternate direction. Lines 22 to 51.
3. **It runs only when something changed.** A change of any end starts 180 steps (a second and a half); then the animation stops and no frame is requested. Geometry is measured by the board, only when the board moves; the animation writes path data and nothing else. Lines 76 to 90 and 166 to 173.
4. **Drawing.** One path string per cord, smoothed with quadratic segments through the midpoints, with the first and last points exactly on the connectors. Three paths share it: an underlay 5.5 wide in the panel's fill (so a cord reads over text and other cords), the strand 2.5 wide in the cord's colour, and a transparent hit path 10 wide that takes the pointer. Lines 54 to 69 and 92 to 107; `mapping-board.css` 83 to 107.
5. **A loose end** has a plug: a circle of radius 3.5 with a 2 pixel ring. While a cable is being pulled, cords take no pointer events. css 108 to 118.
6. **A continuation mark**, a small chevron 1.8 wide, is drawn at an end that is clipped by the list's edge. Lines 109 to 113.
7. **Retracting.** A removed cord scales to nothing toward the end that stayed, in 145 milliseconds. Lines 185 to 203.
8. **Reduced motion.** With `prefers-reduced-motion: reduce`, cords are drawn at rest and never animate; a retracted cord is removed at once. The setting is followed while the board is open. Lines 149, 162 and 176 to 184.

Tokens: `--helios-ui-cable-color` (set per cord), `--helios-ui-chrome` for the underlay.

| # | Check | How to verify |
| --- | --- | --- |
| edit-cords-01 | A cord's path starts and ends exactly at its two connectors' centres. | Compare the path's end points with the bounding boxes |
| edit-cords-02 | 2 seconds after the last change no animation frame is pending. | Count `requestAnimationFrame` calls |
| edit-cords-03 | With reduced motion the path data does not change after the first draw. | edit-board-07 |
| edit-cords-04 | Scrolling a list by 200 pixels with eight cords stays within the frame budget. | Performance trace: no frame over 16 ms on the reference machine |
| edit-cords-05 | `dispose` removes every group and the media query listener. | Unit test |
| edit-cords-06 | A sideways cord rests as a curve whose middle is its sag to the right of its ends (10 pixels for the first rank, 4 more for each rank, 30 at most, and no more than 4 and a fifth of the vertical distance); after 400 steps its ends have not moved, its segments keep their length, every inner point is to the right of the ends and the middle has not dropped. A spec that changes only `sideways` is drawn again. | Unit test |

---

## 6. `HeliosChannelEditor`

`<helios-channel-editor>` · extends `HeliosElement` · `editors/mapping/HeliosChannelEditor.js`

The settings of one channel's mapper: where the value comes from and how it becomes a colour, a size, a shape.

### Reference

- **Mockup:** `draw` inside `mapping`, [`style-views.js` 213 to 492](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/style-views.js#L213-L492); the attribute details, lines 185 to 208.
- **Current:** the editors of `MappersPanel.js`, with their Revert and Apply buttons ([lines 1363 to 1375](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/MappersPanel.js#L1363-L1375)) and the refresh from the engine while clean (lines 4618 to 4627). Tests `tests/mappers-panel-scale-apply.spec.js`, `tests/mappers-panel-edge-node-passthrough-endpoints.spec.js`, `tests/mappers-panel-network-replaced.spec.js`, `tests/mappers-panel-tooltips.spec.js`.
- **Pictures:** [`panel-mapping-nodes`](reference/images/panel-mapping-nodes.png), [`panel-mapping-edges`](reference/images/panel-mapping-edges.png), [`panel-mapping-labels`](reference/images/panel-mapping-labels.png).

### Anatomy

A setting group headed "{channel} mapping" ("Color mapping"). Its first row is always "Source attribute". The rows after it depend on the source and the method:

| Source and method | Rows | Mockup |
| --- | --- | --- |
| Fixed value | "Value": the value control of the channel. For an edge's width, colour and opacity, "Endpoints" (Shared, Separate) and then "Source value" and "Target value". For shape, the choices and "Cycle by node ID". For a colour, "Alpha" (0 to 1, step 0.05). | 297 to 312 |
| Node · {attribute} | "Endpoints": Both, Source, Target | 313 to 314 |
| attribute | "Map with": the methods of the model (one option is shown as text, not as a select) | 316 to 325 |
| Categories | "Create categories" when the attribute is a String (it converts the attribute to a Category); a palette picker for a colour; then the fold "Category assignments" with the [assignment table](#7-heliosassignmenttable), "Other values", "Order" (Frequency, Alphabetical, Natural, Manual), "Maximum categories" (64), and for a number channel "Distribute over" (an interval, 1 to 8) with "Direction" (Ascending, Descending) | 326 to 396 |
| Ranges | the assignment table in range mode: for each break "Upper bound {n}" and "Below bound", then "Above last bound", "Add range break", and "Remove last break" when there is more than one | 397 to 421 |
| Scale, Color scale | a palette picker (colour) or "Output range" (an interval, default 1 to 8); "Data domain" (an interval, over a histogram of the attribute); then the fold "Transform, limits & overrides": "Transform" (Linear, Log, Log1p, Logit, Power, Percentile), "Exponent", "Missing value", and for a colour "Diverging", "Clamp minimum", "Clamp maximum", "Alpha"; then the overrides | 422 to 478 |
| Passthrough | no further rows | |
| Layout, Label settings, Node color, Contrast with text | no further rows | 315 |
| Custom mapping | a fold "Custom mapping" with "Description" and "Source", read only | 480 to 487 |

The last row, when the source is an attribute, is the button "Disconnect" (line 488).

**The value control of a channel** (`valueEditor`, lines 284 to 296): a select of the choices for a discrete channel; a [colour field](03_controls.md#13-helioscolorfield) for a colour; a [vector field](03_controls.md#15-heliosvectorfield) for a position (the mockup uses a text "0, 0, 0"); a number field otherwise.

**An override** is three rows: "Override when" (`=`, `<`, `≤`, `>`, `≥`, `NaN`, `Null`), "Match value" and "Override value"; "Add override" and "Remove last override" manage the list (lines 455 to 476). They become the `rules` of the config.

**Attribute details.** When the board's `inspected` attribute is set, the editor shows a group "{name} attribute" instead: "Data type" (the caption of [09, section 5](09_data_and_charts.md#5-attribute-names-types-and-colours)); "Used by", a button per channel the attribute feeds, which selects that channel; "Connect to", a select "Choose visual…" with the channels that can take it; and "View attribute data", which shows the attribute in the Network data panel. **Mockup:** `attributeOptions`, lines 185 to 208.

### Properties

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `scope` | `'node'`, `'edge'`, `'label'` | `'node'` | |
| `channel` | string | `'color'` | |
| `attribute` | string or null | `null` | when set, the attribute details are shown |
| `apply` | `'live'` or `'manual'` | `'live'` | see behaviour 2 |
| `draft` | `ChannelDraft` | from the engine | readable; a host may set it |

Methods: `commit()` applies the draft now; `revert()` rebuilds it from the engine. Events: `helios-draft-change` `{ draft, valid }`, `helios-apply` `{ scope, channel, config }` after a write, `helios-select` `{ channel }` from "Used by".

### Behaviour

1. **Reading.** The draft is built with `draftFromConfig` when the editor is shown, when `channel` changes, and when `mappers:changed` arrives for this channel while the editor has no unapplied edit. **Current:** `refreshFromLiveIfClean`.
2. **Writing.** In `live` mode every committed edit builds a config and calls `setChannelConfig`, at most once per animation frame; while a slider is dragged the write happens on its `helios-input` at most 10 times per second and once on release. A draft that is not valid (3.4) is not written, and the row at fault shows the reason. In `manual` mode nothing is written until "Apply"; "Revert" discards the edits; both buttons are disabled while there is nothing to apply. **New:** the mockup has no apply step and writes nothing to the engine; the current panel is always manual. Open question 1.
3. **Changing the source** by the select is the same act as moving the cable: the board follows through the engine's event, and the previous draft of that source is restored if there is one ([model rule 3](#34-the-draft)).
4. **Folds keep their state** when the editor is rebuilt after a change of method or source. **Mockup:** lines 214 to 216 and 490 to 491.
5. **Data domain.** The interval's limits are the attribute's extent, read once per attribute and again on `attribute:changed`; its backdrop is the attribute's histogram ([09, section 10.2](09_data_and_charts.md#102-helioshistogram)). The domain may be reversed for an output range and may not for a data domain (`allowReverse`, line 109). Where the interval puts its track on a row of its own ([controls 11](03_controls.md#11-heliosinterval), a row narrower than 8em and 54 pixels), the histogram stands behind that row, with the box of the track. "Diverging" makes the engine use a domain symmetric about zero; the interval then shows that domain, disabled.
6. **Layout stops for a position mapping.** Applying a position channel that is not "Layout" stops a running layout, as the current panel does ([`MappersPanel.js` 4672](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/MappersPanel.js#L4672)).
7. **Network replaced.** When the network is replaced, the editor rebuilds its sources and its draft; an attribute that no longer exists reads as the unassigned source. **Current:** `tests/mappers-panel-network-replaced.spec.js`.
8. Every row has the help text of the current panel as its tooltip (`tests/mappers-panel-tooltips.spec.js`).

### Extending

A method is an entry of a small table: `registerChannelMethod({ id, label, engineType, applies(scope, channel, attribute), rows(context), toConfig(draft), fromConfig(config) })`. The built-in five are registered this way. A project adds a method that builds one of the engine's types in its own way, for example "Quantile breaks", which computes the bounds of a `threshold` config from the attribute's quantiles, and gets the select option, the rows and the round trip. A method cannot add an engine type: the config it returns must be one the mapper accepts.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| edit-channel-01 | For each row of the anatomy table the stated rows are shown, with those names. | Browser test over a fixture network with one attribute of each kind |
| edit-channel-02 | Live mode: moving the "Output range" of node size changes `getChannelConfig('node', 'size').range` and the drawn sizes, with at most one write per frame. | Spy on `setChannelConfig` |
| edit-channel-03 | Manual mode: edits change nothing until "Apply"; "Revert" restores the rows; both are disabled when clean. | Browser test |
| edit-channel-04 | Switching node size from Categories back to Scale writes a config with a two-number range. | Port of `mappers-panel-scale-apply.spec.js`, case 1 |
| edit-channel-05 | A config set from code while the editor is clean updates the rows; while it has an unapplied edit in manual mode, it does not. | Port of case 2 |
| edit-channel-06 | Mapping a category attribute to node shape assigns a shape per category. | Port of case 3 |
| edit-channel-07 | An edge colour taken from a node attribute can change its endpoints and apply. | Port of `mappers-panel-edge-node-passthrough-endpoints.spec.js` |
| edit-channel-08 | After the network is replaced the editor lists the new attributes and throws nothing. | Port of `mappers-panel-network-replaced.spec.js` |
| edit-channel-09 | A fold opened before a change of method is open after it. | Browser test |
| edit-channel-10 | "Connect to" in the attribute details connects and selects the channel; "Used by" selects. | Browser test |
| edit-channel-11 | A registered method appears in "Map with" for the attributes it applies to and round trips its config. | Unit test with a sample method |
| edit-channel-12 | The histogram of the data domain has the box of the interval's track, in one row (an editor of 340 pixels) and where the track has a row of its own (an editor of 210 pixels): the same left, top, width and height, with its bars over the line of the track, and the two fields under it. | Browser test with measured boxes |

---

## 7. `HeliosAssignmentTable`

`<helios-assignment-table>` · extends `HeliosElement` · `editors/mapping/HeliosAssignmentTable.js`

A list of discrete assignments: one value per category, or one value per numeric interval.

### Reference

- **Mockup:** the category rows, [`style-views.js` 334 to 375](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/style-views.js#L334-L375); the range rows, lines 397 to 421.
- **Current:** `createCategoryAssignments` and `createRangeAssignments` ([`DiscreteAssignmentTable.js` 32 and 114](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/DiscreteAssignmentTable.js#L32)), `suggestRangeBoundary` (line 108), and `orderCategoricalEntries` and `isSpecialNoneCategoryLabel` in `MappersPanel.js` (lines 289 to 304). Test `tests/mappersPanel.test.js`.

### Properties

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `mode` | `'categories'` or `'ranges'` | `'categories'` | |
| `entries` | `{ id, label, count? }[]` | | the categories |
| `values` | `Record<id, value>` (categories) or `value[]` (ranges) | | |
| `bounds` | number[] | `[]` | ranges: ascending upper bounds |
| `extent` | `[min, max]` | | ranges: for suggesting a new bound |
| `order` | `'frequency'`, `'alphabetical'`, `'natural'`, `'manual'` | `'alphabetical'` | |
| `manual` | id[] | `[]` | the manual order |
| `cap` | number | 64 | most rows shown |
| `renderValue` | `(value, index, onChange) => HTMLElement` | by channel kind | the value control of a row |
| `palette` | string[] | | colours given to rows that have no value yet, in order |

Events: `helios-change` `{ values, bounds?, manual? }`.

### Behaviour

1. **Categories.** One setting row per category: its label, and the value control. Rows are in the chosen order: by count (largest first), by label (the locale's comparison, numbers in natural order), by id, or manual. The list is at most 164 pixels high and scrolls. **Mockup:** lines 343 to 352.
2. **Above the cap**, the remaining categories share the "Other values" row of the editor. A category whose label is empty, `null` or "None" is listed last, or joins the others when the cap is reached. **Current:** `orderCategoricalEntries`, with its three tests in `tests/mappersPanel.test.js`; the function is kept and exported.
3. **Manual order** adds two icon buttons to each row, named "Move {label} up" and "Move {label} down", and the rows can be dragged by a grip ([architecture 10](01_architecture.md#10-pointer-sessions)). **Mockup:** the two buttons, lines 356 to 373, with arrow glyphs; the grip is **New**.
4. **Ranges.** The rows read as a sentence: "Below {bound 1}" value, "Below {bound 2}" value, "Above last bound" value. A bound is a number field limited by its neighbours, so bounds stay in order. "Add range break" appends a bound at the suggestion of `suggestRangeBoundary(last, extent max)`; "Remove last break" removes the last. **Mockup:** lines 397 to 421, where bounds are free numbers.
5. A new row takes the next colour of the palette, or the next choice of a discrete channel, cycling.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| edit-assign-01 | The four orders list a fixture of six categories in the expected sequences. | Unit test |
| edit-assign-02 | With a cap of 4 and seven categories, four rows are shown and a "None" category is not among them. | Port of `mappersPanel.test.js` (the three None cases) |
| edit-assign-03 | "Move up" on the third row makes it second and fires one change with the new manual order. | Browser test |
| edit-assign-04 | A bound cannot be set above the next bound; adding a break appends one bound and one value. | Browser test |
| edit-assign-05 | Each value control is named by its row's label. | Accessibility tree |

---

## 8. `HeliosLayoutMonitor`

`<helios-layout-monitor>` · extends `HeliosElement` · `editors/HeliosLayoutMonitor.js`

The state of a running layout, the buttons to run, pause and reheat it, and its recent temperature.

### Reference

- **Mockup:** `LayoutMonitor`, [`view-views.js` 59 to 161](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/view-views.js#L59-L161); icons, lines 45 to 56; styles at [`controls.css` 62 to 79](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css#L62-L79); test [`layout-monitor.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/layout-monitor.mjs).
- **Current:** the status line of the Layout panel with its sparkline ([`LayoutPanel.js` 635](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/LayoutPanel.js#L635)); `LayoutBehavior.runState()` ([line 611](https://github.com/filipinascimento/helios-web/blob/489f14a/src/behaviors/LayoutBehavior.js#L611)).
- **Picture:** [`component-layout-monitor`](reference/images/component-layout-monitor.png).

### Anatomy

Two lines, each on the columns of a setting row, so they stand in line with the settings below at any panel width:

```
 ● Running                                   [ ⏸ ] [ 🔥 ]     state at the label column; buttons at the control column
 Temperature     ╱╲___╱╲_____•                     0.042      name; trace over the slider's width; reading over the field's
```

| Part | Rule |
| --- | --- |
| state | a 6 pixel dot and a word: "Running" (dot `--helios-ui-status-success`), "Idle" (`--helios-ui-status-running`), "Paused" (`--helios-ui-muted`). The element has `data-state` `running`, `idle` or `stopped`. |
| run button | 29 by 25 (the touch target when coarse), an icon button: `play` named "Run layout" when stopped, else `pause` named "Pause layout" |
| reheat button | an icon button `reheat`, named "Reheat layout" |
| temperature line | shown when the layout's descriptor has a display binding `alphaCurrent`: the name "Temperature", a [`HeliosTrace`](09_data_and_charts.md#105-heliostrace) and its reading |

### Properties

| Property | Type | Default | Description |
| --- | --- | --- | --- |
| `layout` | the layout behavior | `helios.behavior.layout` | |
| `quantity` | string | `'alphaCurrent'` | the display binding to trace |
| `reason` | string | `'ui:layout'` | passed to `stop` and `reheat`, as the engine records who asked |

### Behaviour

1. **Run** reheats and starts a stopped layout, and stops a running or idle one. **Reheat** reheats, and starts the layout if it was stopped. **Mockup:** lines 64 to 69 and 107 to 110.
2. The state and the buttons update at once after a press, and otherwise follow the engine's events `layout:start`, `layout:stop` and `layout:changed`. **New:** the mockup polls every 400 milliseconds; the timer remains only for the trace.
3. The trace takes its sampling time, length, scale and bounds from the binding's `history` (defaults: one sample a second, 20 samples, linear) and its text from the binding's `format`. It takes no sample while the layout is stopped. **Mockup:** lines 136 to 149.
4. **Closing the panel stops the monitor and leaves the layout running.** **Mockup:** the comment at line 58.
5. Run and pause are also the tool `view.layout` and the command `view.layout-toggle` ([08, sections 4 and 8](08_bars_and_tools.md)); all three show the same state.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| edit-monitor-01 | The state word and the name "Temperature" start at the label column; the buttons and the trace start at the control column; the reading ends where a number field ends; at 322 and at 390 pixels and in a widened window. | Port of `layout-monitor.mjs` lines 27 to 81 |
| edit-monitor-02 | Pressing run on a stopped layout shows "Running" and the pause icon in the same frame; the canvas toolbar's layout tool shows the same. | Browser test |
| edit-monitor-03 | While stopped, the trace gains no samples. | Fake timers |
| edit-monitor-04 | A layout without `alphaCurrent` shows the first line only. | Browser test with a static layout |
| edit-monitor-05 | Removing the monitor stops its timer and observer and does not stop the layout. | Timer count; `runState()` |

---

## 9. Tests to port

| Existing test | What it covers | Becomes |
| --- | --- | --- |
| `heliosweb-dev/tests/mapping-cables.mjs` (177 lines) | selecting, arming, dragging, rewiring, keyboard, reduced motion, clipped cables, the grip, touch | edit-board-01 to 09 |
| `heliosweb-dev/tests/mapping-connectors.mjs` (120 lines) | connector colours, mixed connectors, the scroll tracks in the gutter, narrow panels | edit-board-10 to 13 |
| `heliosweb-dev/tests/mapping-layers.mjs` (109 lines) | the layer switches of the Mapping panel | [12](12_views_appearance_and_output.md) |
| `heliosweb-dev/tests/light-direction.mjs` (215 lines) | the lit globe, hemispheres, angles, the poles, the axis ends, publishing rate | edit-globe-01 to 08 |
| `heliosweb-dev/tests/light-orientation.mjs` (75 lines) | the light's direction against the renderer, WebGL and WebGPU | edit-globe-09 |
| `heliosweb-dev/tests/camera-orbit.mjs` (125 lines) | the orbit axis in world space, camera turns, a detached camera section | edit-globe-10; the rest in [12](12_views_appearance_and_output.md) |
| `heliosweb-dev/tests/layout-monitor.mjs` (81 lines) | the monitor's columns | edit-monitor-01 |
| `helios-web/tests/mappers-colormap-picker.spec.js`, `colormapPreview.test.js` | the current picker | edit-palette-10 |
| `helios-web/tests/mappersPanel.test.js` | palette groups, the default palette, the order of categories | edit-palette-10; edit-assign-02. The functions under test stay exported from `helios-web/ui`. |
| `helios-web/tests/mappers-panel-*.spec.js` (four files) | applying, external changes, shapes, edge endpoints, network replacement, tooltips | edit-channel-04 to 08 |
| `helios-web/tests/mappersBehavior.test.js`, `mapperTransforms.test.js`, `mapper-rules.test.js` | the engine | unchanged; edit-model-02 is written beside them |
| `helios-web/tests/shadedLightingConfig.test.js` | the light settings of the engine | unchanged |

---

## 10. Open questions

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | Do mapping edits apply as they are made (as every other setting does, and as the mockup suggests) or on "Apply" (as the current panel does)? | Live by default, with `mapping: { apply: 'manual' }` as a workspace option and the `apply` property on the editor. A mapping is a setting like any other, and seeing the change is how a user tunes a range. Manual stays for very large networks, where one write can take seconds, and for the deprecated `createMappersPanel`, so its tests keep passing. |
| 2 | The palette list opens in place (mockup) or as a popover (current)? | In place. It works in a narrow dock, a row and a phone sheet without positioning. A host that prefers a popover wraps the picker in [`HeliosPopover`](06_windows_and_overlays.md#6-heliospopover). |
| 3 | The current picker has groups, filter chips ("Diverging", "Scheme") and thumbnails drawn lazily. The mockup has search only, and the `kind` property filters in advance. | Search and `kind` only in the first release. The family is in each row and is searched, which covers the groups. |
| 4 | Should a cable be allowed between an attribute and a channel when only an indirect method exists (a String to a number channel through Categories and "Distribute over")? | Yes, as in the mockup: any pair with at least one method can be connected, and the first method is chosen. |
| 5 | The board lists attributes of one scope. Edge channels can also take node attributes ("Node · degree"), which the mockup offers only in the "Source attribute" select. | Keep the mockup's rule in the first release. Showing node attributes on the edge board (a second group in the attribute list) is a follow-up; the model already names the source `node:<name>`. |
| 6 | The engine's node `opacity` channel is missing from the mockup's list. | List it. It exists in the engine and in the current panel. |
| 7 | Category rows above the cap and "Other values": the mockup caps at 64 by default. Is that enough for attributes with thousands of categories? | Keep 64. The table is for assigning by hand; above that, a palette that cycles is the right tool, and the cap is a setting. |
| 8 | A host cannot add a palette: the engine's `colormaps` object is fixed, and a mapper config names a palette by key. | Add `registerColormap(key, descriptor)` to the engine as a core change (it also serves code that never opens the interface), and have `paletteCatalog()` read the engine's list each time it is called. Until then the picker offers only the engine's palettes. |
