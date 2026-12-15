# Settings: rows, marks, groups and the builder

A panel body is made of groups of settings. This file specifies the parts between a panel and a control: the row that pairs a label with a control, the mark that shows a changed setting, the group, the disclosure, the view that draws a whole schema, and the builder that panel authors call.

Read [00_conventions.md](00_conventions.md), [01_architecture.md](01_architecture.md) and [03_controls.md](03_controls.md) first.

- **Mockup:** `row`, `group`, `part` and `mark` in [`controls.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L386-L441); `fold` in [`catalog.js` 58 to 62](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/catalog.js#L58-L62); styles in [`studio.css` 671 to 681](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L671-L681) and [`controls.css` 135 to 205](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css#L135-L205).
- **Current:** [`createAlignedRowEl.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/createAlignedRowEl.js), [`createDirtyIndicator.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/createDirtyIndicator.js), [`PanelStack.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/PanelStack.js), [`panelSchema.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/panelSchema.js).
- **Pictures:** [`component-setting-marks`](reference/images/component-setting-marks.png), [`panel-scene-canvas`](reference/images/panel-scene-canvas.png), [`panel-scene-canvas-full`](reference/images/panel-scene-canvas-full.png), [`component-detached-section`](reference/images/component-detached-section.png).

## Contents

| # | Component | Tag | Replaces in 0.12 |
| --- | --- | --- | --- |
| 1 | [Anatomy of a panel body](#1-anatomy-of-a-panel-body) | | |
| 2 | [`HeliosSettingRow`](#2-heliossettingrow) | `helios-setting-row` | `createAlignedRowEl` |
| 3 | [`HeliosSetting`](#3-heliossetting) | `helios-setting` | `bindHeliosAccessor` with a row factory |
| 4 | [`HeliosSettingMark`](#4-heliossettingmark) | `helios-setting-mark` | `createDirtyIndicator` |
| 5 | [`HeliosSettingGroup`](#5-heliossettinggroup) | `helios-setting-group` | sections of a panel |
| 6 | [`HeliosDisclosure`](#6-heliosdisclosure) | `helios-disclosure` | `PanelStack` |
| 7 | [The label column](#7-the-label-column) | | `--helios-ui-label-col` |
| 8 | [`HeliosSettingsView` and the schema](#8-heliossettingsview-and-the-schema) | `helios-settings-view` | `panelSchema.js` |
| 9 | [`SettingsBuilder`](#9-settingsbuilder) | | the mockup's `ui` object |
| 10 | [Tests to port](#10-tests-to-port) | | |
| 11 | [Open questions](#11-open-questions) | | |

All files are in `src/ui/components/settings/`.

---

## 1. Anatomy of a panel body

From [`component-setting-marks`](reference/images/component-setting-marks.png), the Scene tab at a width of 322 pixels:

```
 ┌──────────────────────────────────────────────────┐  panel body, padding 5 11 8 13
 │ ┌──────────────────────────────────────────────┐ │
 │ │ Canvas                                       │ │  group label: bar 25px high, 12px, weight 670
 │ └──────────────────────────────────────────────┘ │
 │        Dimension  ( 2D | 3D )                    │  row 32px: label right aligned, gap 14, control left aligned
 │       Background  [████]                         │
 │         Blending  [ Smooth                   ▾ ] │
 │ [+] Background & theme                           │  disclosure, closed
 │ ──────────────────────────────────────────────── │  rule between groups (hidden before a group with a label bar)
 │ ┌──────────────────────────────────────────────┐ │
 │ │ Shading                                   ⧉  │ │  group that can open as its own panel (detach button)
 │ └──────────────────────────────────────────────┘ │
 │ Enable shading                         On  (━●)  │  group switch: label left, state text and switch right
 │ Light from                        [ XYZ | Az·El ]│  spread row
 │  (globe)   X ━━━━━━━●──  [ 0.577 ]               │  an editor that spans both columns
 │      Light color  [████]                         │
 │ Diffuse intensity ━━●──────────  [   0.5 ]       │
 │ [+] Material & targets                           │
 └──────────────────────────────────────────────────┘
```

Measured (desktop, 322 pixel panel; [`reference/metrics.json`](reference/metrics.json)):

| Part | Width | Height | Other |
| --- | --- | --- | --- |
| panel body | 321 | | padding `5px 11px 8px 13px` |
| group | 297 | | padding `8px 1px`; rule below, 1 pixel |
| group label | 295 | 25 | font 12px, line height 16.2, weight 670; padding `3px 6px 3px 8px`; radius 3 |
| row | 295 | 32 (36 in touch mode) | column gap 14 |
| label | 113.4 | 18.8 | font 13px, weight 440; right aligned |
| mark | 7 | 7 | circle |

---

## 2. `HeliosSettingRow`

`<helios-setting-row>` · extends `HeliosElement` · `HeliosSettingRow.js`

The layout of one row: a label, a place for the mark, and a control. It binds nothing. Use it for a control the view manages itself; use `HeliosSetting` for a state key.

### Reference

- **Mockup:** `row(label, control)`, [`controls.js` 386 to 413](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L386-L413); grid at [`studio.css` 680 to 681](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L680-L681); gap at [`controls.css` 179 to 181](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css#L179-L181); height at [`instruments.css` 31 and 72](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/instruments.css#L31).
- **Current:** `createAlignedRowEl({ title, hint, controls, dirtyIndicator, attachTooltip, rowClass })`: a label cell with a title row and an indicator, and a controls cell.

### Anatomy

```
 ┌───────────────────────┬──────────────────────────────────┐
 │        Diffuse intensity● │ ━━●──────────  [  0.5 ]       │   min-height 32 (36 touch)
 └───────────────────────┴──────────────────────────────────┘
   __label (text, then the mark)   __control
   grid-template-columns: var(--helios-ui-label-col) var(--helios-ui-control-col)
                          minmax(90px, 0.88fr)        minmax(0, 1.3fr)        column gap 14px
```

| Part | Class | Notes |
| --- | --- | --- |
| label | `.helios-setting-row__label` | `text-align: end`; colour `--helios-ui-label`; weight `--helios-ui-font-weight-label`; wraps to more lines when long |
| mark | the `HeliosSettingMark` inside the label, after the text | section 4 |
| control | `.helios-setting-row__control` | the control is the row's light-DOM child; `min-width: 0` so that it shrinks |

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `label` | `label` | string | `''` | The label text |
| `hint` | `hint` | string | `''` | Tooltip of the label |
| `layout` | `layout` | `'columns'`, `'spread'`, `'stacked'`, `'bare'` | `'columns'` | See below |
| `for` | `for` | element or id | the first child control | The control the label names |

| Layout | Appearance | Used for |
| --- | --- | --- |
| `columns` | label column and control column, as drawn | most settings |
| `spread` | label at the start, control at the end of the row, no column grid | a switch that enables a group ("Enable shading"), a choice that heads a block ("Light from") |
| `stacked` | label on its own line above a full-width control | text areas, a control that needs the whole width |
| `bare` | control only, full width; the label is only the accessible name | tables, boards, charts |

### Behaviour

1. **Naming.** The label element has an id and the control receives it as `labelledBy`. No `<label>` element wraps the control: custom elements are not labelable, and a wrapping label would forward a press on the mark to the control. **Mockup** handles the same problem by stopping the event ([`controls.js` 52 to 57](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L52-L57)).
2. **Pressing the label.** A press on the label text focuses the control. For a switch it also toggles it, as a native label does. **Mockup:** inputs are wrapped in a label (lines 399 to 405), and a row with a switch shows a pointer cursor in touch mode ([`instruments.css` 127](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/instruments.css#L127)).
3. **Height.** The row is at least `--helios-ui-row-height` high and grows with its control. Label and control are centred on the cross axis; with a control taller than 48 pixels the label aligns to the top with a padding that centres it on the first 32 pixels.
4. **Disabled.** When the control is disabled the label takes `--helios-ui-disabled-opacity` too.

### Extending

| Override point | Kind | Typical use |
| --- | --- | --- |
| `renderLabel()` | method | an icon before the text, a unit after it |
| `renderAccessory()` | method | a button at the end of the row: lock, link, keyframe |

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| settings-row-01 | In a 295 pixel row the label cell is 113 pixels wide (within 1) and the gap is 14. | Bounding boxes |
| settings-row-02 | Row height is 32 on desktop and 36 in touch mode. | Bounding box |
| settings-row-03 | The label text is right aligned and ends 14 pixels before the control. | Range rectangle of the text |
| settings-row-04 | Pressing the label focuses the control; for a switch it toggles it once. | Browser test |
| settings-row-05 | `getByRole('slider', { name: 'Diffuse intensity slider' })` and `getByRole('spinbutton', { name: 'Diffuse intensity' })` find the parts of a value control in a row. | Role queries |
| settings-row-06 | A label of 60 characters wraps and the row grows; the control stays in its column. | Bounding boxes |

---

## 3. `HeliosSetting`

`<helios-setting>` · extends `HeliosSettingRow` · `HeliosSetting.js`

One state key, shown as a row: it reads the entry, chooses the control, binds it, and shows the mark. This is the element a host writes most often.

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `key` | `key` | string | required | A key of the nearest settings store. Aliases are accepted and resolved. |
| `control` | `control` | string | chosen by the resolver | A control kind ([architecture 7.5](01_architecture.md#75-choosing-a-control-for-a-key)): `value`, `switch`, `select`, and so on. Overrides the entry's controller. |
| `label` | `label` | string | the entry's `ui.label`, else a humanized key | |
| `when` | `when` | a key, `'!key'`, or a function `(get) => boolean` | none | The row is shown only while the condition holds |
| `props` | `props` (JSON) | object | `{}` | Properties passed to the control |
| any other attribute the control declares | | | | Forwarded to the control: `min`, `max`, `step`, `soft-min`, `soft-max`, `scale`, `options`, `unit`, `digits`, `allow-reverse` |

### Behaviour

1. **Choosing the control.** `controllerResolver(entry)` gives a kind; `registry.controls.get(kind)` gives the class. A kind of `none` (entries with `controller: 'custom'` or `'object'`) renders nothing and logs one warning that names the key and says a view must draw it.
2. **Label.** Without a `label` attribute or an entry label, the label is `humanizeControlLabel(key)`: the last part of the key, split at capitals, with known acronyms kept (`nodeSizeScale` gives "Node Size Scale", `ssaoRadius` gives "SSAO Radius"). **Current:** [`panelSchema.js` 35 to 60](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/panelSchema.js#L35-L60), kept and exported.
3. **Mark.** The row creates one `HeliosSettingMark` for the key.
4. **Conditions.** `when="behaviors.appearance.shadedEnabled"` shows the row while that key is truthy; a leading `!` inverts. The row subscribes to the keys it reads. A hidden row has the `hidden` attribute and takes no space. Its value is kept.
5. **One element per key.** A view that redraws a tab reuses the `HeliosSetting` with the same key when it exists, so focus, an open picker and an edit in progress survive a redraw. `SettingsBuilder.setting(key)` does this (section 9).

### Example

```html
<helios-scope id="scope">
  <helios-setting key="behaviors.labels.fontSizeScale"></helios-setting>
  <helios-setting key="behaviors.appearance.nodeSizeScale" min="0" max="100" soft-min="0.25" soft-max="3" step="0.01"></helios-setting>
  <helios-setting key="behaviors.appearance.shadedLightColor" control="color"
                  when="behaviors.appearance.shadedEnabled"></helios-setting>
</helios-scope>
```

### Extending

| Override point | Kind | Typical use |
| --- | --- | --- |
| `createControl(kind, entry)` | method | wrap or replace the control for some keys |
| `resolveLabel(entry)` | method | translate or shorten labels |

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| settings-setting-01 | `key="behaviors.labels.fontSizeScale"` renders a value control with range 0.25 to 8 and step 0.05, labelled "Font Size". | Browser test |
| settings-setting-02 | The alias `labels.fontSizeScale` renders the same row and writes the canonical key. | Browser test |
| settings-setting-03 | `control="number"` on the same key renders a number field. | DOM query |
| settings-setting-04 | A key with `controller: 'custom'` renders nothing and logs one warning. | Node test |
| settings-setting-05 | `when` hides the row while the condition is false and shows it within one frame of the key changing. | Browser test |
| settings-setting-06 | A key with no label gives the humanized label; `ssaoRadius` gives "SSAO Radius". | Node test of `humanizeControlLabel` |

---

## 4. `HeliosSettingMark`

`<helios-setting-mark>` · extends `HeliosElement` · `HeliosSettingMark.js`

A small dot after a label. It shows that the setting has been changed. Pressed, it opens a menu whose item restores the default.

### Reference

- **Mockup:** `mark(control)`, [`controls.js` 43 to 64](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L43-L64); styles at [`controls.css` 176 to 205](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css#L176-L205); test [`tests/setting-marks.mjs`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/tests/setting-marks.mjs). Picture: [`component-setting-marks`](reference/images/component-setting-marks.png).
- **Current:** `createDirtyIndicator({ helios, path, scope, mode })`: a dot that opens a menu with one item, "Reset to default", for a key or for a whole scope ([`createDirtyIndicator.js` 35 to 110](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/createDirtyIndicator.js#L35-L110)).

### Anatomy

```
  Blend nodes ●   (━●)        the dot is 7 × 7, a circle, 3.5px after the label text
              └ margin-inline: 3.5px -10.5px
```

The margins cancel the width (3.5 + 7 − 10.5 = 0), so the mark takes no room in the label and sits in the 14 pixel gap, 3.5 pixels from the text and 3.5 from the control. A label therefore keeps its lines and its place when the mark appears.

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `key` | `key` | string | `''` | A key, or a prefix when `scope` is set |
| `scope` | `scope` | boolean | `false` | Treat `key` as a prefix: the mark covers every key under it |
| `keys` | `keys` | string[] | `null` | Several keys or prefixes to cover, instead of `key` |
| `name` | `name` | string | `''` | What the mark covers, for its name and its menu: a row gives its label ("Node size"), a group its heading ("Shading") |
| `state` | `data-state` (reflected) | `'default'`, `'changed'`, `'partial'` | from the store | Can be set by hand when there is no store |

### States

| State | Appearance | Tab order |
| --- | --- | --- |
| `default` | `visibility: hidden` | not focusable |
| `changed` | fill `--helios-ui-mark` (`#c3d2db`), border one step lighter (`#d6e3ea`) | focusable |
| `partial` | a ring: border `--helios-ui-mark`, no fill. Only with `scope`: some keys under the prefix are changed. | focusable |
| hovered or focused | fill and border `--helios-ui-active`, halo `0 0 0 3px var(--helios-ui-active-soft)`, no outline | |

### Behaviour

1. **What the mark means.** It follows `settings.status(key).state`: the key has an override. This is decision D7. The mockup compares the value with the first value it showed ([`controls.js` 24 to 25](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L24-L25)); the two agree except when the user types the default back by hand, where the library keeps the mark until reset.
2. **Pressing.** A press on a shown mark, and Enter or Space on a focused one, call `activate()`, which opens a menu anchored to the mark (a `HeliosMenu`, [06_windows_and_overlays.md](06_windows_and_overlays.md)). The press itself changes nothing. The menu has one item, "Reset to default" (`mark.reset`); choosing it calls `restore()`, which calls `settings.reset(key)`: the control follows through its subscription, and the mark hides. Escape or a press outside closes the menu and changes nothing; focus returns to the mark. A press on the mark while its menu is open closes it. **Mockup** lines 52 to 60 reset at the press. **Current** opens a menu with one item, "Reset to default", as the library does again: the menu is the confirmation, and a press that resets at once was found too easy to make by mistake.
3. **A scope.** The item of a mark over several settings (`scope` or `keys`) names what it covers and how many settings would change: "Reset 3 settings of Shading to defaults" (`mark.resetScope`), "Reset 1 setting of Shading to its default" with one, "Reset 3 settings to defaults" (`mark.resetScopeUnnamed`) without a name. Choosing it resets every covered key in one transaction of the store. No dialog follows: the menu was the question.
4. **Where the menu comes from.** The mark does not import the menu: it asks the context `menus` ([01_architecture.md](01_architecture.md), section 6), whose fallback is the component registered as `menu` (`registerBuiltins()` or `defineHeliosUI()`). Without one, a press throws an error that says so. Nothing is built before the press, and the menu leaves the page when it closes.
5. **The press stays in the mark.** `preventDefault` and `stopPropagation`, so that the row does not treat it as a press on the label.
6. **No layout change.** Showing or hiding the mark moves nothing.
7. **Unbound.** Without a store the mark shows `state` as set, and its menu item dispatches `helios-reset` (a row then resets its control). The item of an unbound mark over several settings is "Reset to defaults" (`mark.resetAll`).
8. **Focus after the reset.** The menu gives focus back to the mark when it closes, and the mark hides with the reset: focus goes to `returnFocusTo` (a row sets its control).

### Events

| Event | Detail | When |
| --- | --- | --- |
| `helios-before-reset` | `{ key, scope, keys }` | Before the reset, after the item was chosen (or `restore()` was called). Cancelable: cancelling prevents the reset. |
| `helios-reset` | `{ key, scope, keys }` | After the reset, or instead of it when unbound. |

### Keyboard and accessibility

Role `button`, with `aria-haspopup="menu"` and `aria-expanded` while it is shown (the menu sets `aria-expanded="true"` while it is open). The name says what the control is, not what a press does: "{name}: changed from the default" (string `mark.changedNamed`), where a row gives its label as `name`, so that the marks of one panel have different names; "Changed from the default" (`mark.changed`) for a mark without a name; for a scope, "{name}: changed from the defaults" (`mark.changedScope`), or "Changed from the defaults" (`mark.changedAll`). Tooltip "Changed from the default" (`mark.changed`) for a row's mark, the name for a scope. Enter and Space open the menu, with focus on its item; Enter chooses it, Escape closes the menu. A hidden mark is `aria-hidden`, has neither `aria-haspopup` nor `aria-expanded`, and is out of the tab order.

The pointer target is the 7 pixel dot plus the halo on desktop. In touch mode the target is widened to 36 pixels with a transparent pseudo-element that overlaps the gap and the end of the label, never the control.

### Tokens

`--helios-ui-mark`, `--helios-ui-mark-size` (7px), `--helios-ui-active`, `--helios-ui-active-soft`.

### Extending

| Override point | Kind | Typical use |
| --- | --- | --- |
| `menuItems()` | protected method | the `MenuItemSpec[]` of the menu: add actions beside the reset (copy, paste, set a keyframe). The mockup's comment anticipates this: "Later a mark can hold a keyframe." |
| `activate()` | method | what a press does: opens the menu and returns it (`null` at the default) |
| `restore()` | method | the reset without the menu, for code and tests: `helios-before-reset`, the reset, `helios-reset`; returns whether it was made |
| `renderGlyph(state)` | method | a different shape per state |

```js
class KeyframeMark extends HeliosSettingMark {
  menuItems() {
    return [...super.menuItems(), { type: 'separator' }, { id: 'keyframe', label: 'Set a keyframe', run: () => addKeyframe(this.key) }];
  }
}
```

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| settings-mark-01 | A panel of unchanged settings has more than five marks and none is visible. | Port of `setting-marks.mjs` lines 34 to 37 |
| settings-mark-02 | Changing a select, a switch and a number field shows exactly those three marks. | Port of lines 49 to 55 |
| settings-mark-03 | The position and size of every label is identical before and after its mark appears. | Port of lines 38 to 46 and 56 |
| settings-mark-04 | Each visible mark starts at least 2 pixels after the label text, ends at least 2 pixels before the control, and lies within the row's height. | Port of lines 57 to 74 |
| settings-mark-05 | Marks persist when the tab is left and shown again. | Port of lines 75 to 79 |
| settings-mark-06 | A press, and Enter with the mark focused, each open a menu and change nothing; its item "Reset to default", chosen with the pointer and with Enter, restores the default; afterwards no mark is visible, and after the keyboard focus is on the control. | Port of lines 80 to 88, with the menu between |
| settings-mark-07 | Neither the press on the mark of a switch nor the choice of its item toggles the switch: after the reset the value equals the default, not its opposite. | Browser test |
| settings-mark-08 | A scope mark over three keys of which one is changed shows `partial`; with all changed, `changed`; its menu item names the scope and the count ("Reset 2 settings of Shading to defaults", the singular for one), and choosing it resets them with no further question. | Browser test |
| settings-mark-09 | Typing the default value back by hand leaves the mark shown (D7); resetting it through its menu hides it. | Browser test |
| settings-mark-10 | In touch mode the mark's target is at least 36 pixels wide and does not overlap the control. | Elements from point across the gap |
| settings-mark-11 | The checks above pass in Chromium, Firefox and WebKit. | The mockup's test runs with `ENGINE` set to each |
| settings-mark-12 | Escape, and a press outside, close the menu of a mark and change nothing: the value and the mark stay, and after Escape focus is on the mark, with `aria-expanded="false"`. | Browser test |

---

## 5. `HeliosSettingGroup`

`<helios-setting-group>` · extends `HeliosElement` · `HeliosSettingGroup.js`

A titled set of rows.

### Reference

- **Mockup:** `group(title, ...children)` and `part(id, title, ...children)`, [`controls.js` 414 to 432](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L414-L432); the group with a switch is `effect(...)` in [`style-views.js` 730 to 752](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/style-views.js#L730-L752); styles at [`studio.css` 673 to 677](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L673-L677), [`controls.css` 137 to 145](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css#L137-L145) and [`instruments.css` 83 to 86](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/instruments.css#L83-L86).

### Anatomy

```
 ┌──────────────────────────────────────────────┐
 │ Shading                               ●   ⧉  │  __heading: min-height 25, padding 3 6 3 8, radius 3,
 └──────────────────────────────────────────────┘  background: gradient of --helios-ui-fg at 14% to 5%
 Enable shading                      On   (━●)     __power: only with toggle-key; min-height 34
 ...rows, disclosures...                           __body: hidden while the group is switched off
 ─────────────────────────────────────────────── 
```

| Part | Class | Notes |
| --- | --- | --- |
| host | `.helios-setting-group` | padding `8px 1px`; `border-block-end: 1px solid var(--helios-ui-border)`; no rule on the last group, and none when the next group has a heading bar |
| heading bar | `.helios-setting-group__heading` | a `<div>`, the row of the title, the mark and the detach button; font `--helios-ui-font-size-small`, weight `--helios-ui-font-weight-group`, colour `--helios-ui-fg-strong`, letter spacing 0.015em |
| title | `.helios-setting-group__title` | the heading itself, an `<h3>` that holds the text of the title and nothing else; it takes the font of the bar |
| mark | a scope `HeliosSettingMark` in the heading bar, after the title | shown when a key of the group is changed (section 11, question 1) |
| detach | `.helios-setting-group__detach` | an icon button, 14 pixel icon, at the end of the heading bar; only with `section` |
| power | `.helios-setting-group__power` | label, state text and switch; only with `toggle-key` |
| body | `.helios-setting-group__body` | the rows |

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `heading` | `heading` | string | `''` | Empty draws no heading bar |
| `label` | `aria-label` | string | `''` | The name of a group without a heading, for a reader; it is not drawn. A heading names the group before it. |
| `groupId` | `group-id` | string | the `section`, else the heading in kebab case | The group's id within its tab: what `ui.panels.extend` places content beside and what `hiddenGroups` names ([11, section 1](11_views_project_and_data.md#1-heliosview)) |
| `section` | `section` | string | `''` | A section id of the view. When set, the group can open as its own panel and shows the detach button ([05_panels.md](05_panels.md)). |
| `toggleKey` | `toggle-key` | string | `''` | A boolean key that enables the group |
| `toggleLabel` | `toggle-label` | string | "Enable {heading in lower case}" | Label of the power row |
| `keys` | `keys` (JSON) | array of keys or prefixes | the keys of the settings inside | What the group's mark covers |
| `headingHidden` | `heading-hidden` | boolean | `false` | Set by a panel that shows this section alone, because the panel title already names it. **Mockup:** [`studio.css` 679](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L679). |

### Behaviour

1. **A group with a switch.** With `toggleKey`, the first row is the power row: the label at the start, then the state text "On" or "Off" (12 pixels; `--helios-ui-muted` when off, `--helios-ui-active` when on) and a `HeliosSwitch` at the end. The body is hidden while the key is false. The switch has `aria-controls` naming the body. **Mockup:** "Enable shading" and "Enable ambient occlusion" in the picture.
2. **Detach.** The detach button's name and tooltip are "Open {heading} as a separate panel" (string `group.detach`). Pressing it dispatches `helios-section-detach` with `{ section }`; the panel that holds the view handles it. When the section is shown in its own panel, the button is hidden.
3. **Rule.** The line under a group is hidden when the next sibling is a group with a heading bar, because the bar already separates them. **Mockup:** [`controls.css` 145](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css#L145).
4. **Columns.** In a row dock the groups of a body flow into columns ([05_panels.md](05_panels.md), `HeliosColumns`). A group never breaks across columns.

### Events

| Event | Detail | When |
| --- | --- | --- |
| `helios-section-detach` | `{ section }` | The detach button was pressed. Bubbles. |

### Accessibility

With a heading the host has role `group` and is named by it (`aria-labelledby`). Without a heading it is a group only when it has a `label` (`aria-label`), as the summary of the Data view has ("Network summary"). Otherwise nothing names the rows, and the host has no role: a group has a name. Headings are `<h3>`; the panel title is the `<h2>` of its region ([05_panels.md](05_panels.md)).

**The heading is its title alone.** The mark and the detach button are siblings of the `<h3>` in the heading bar, not its children: a reader takes what stands inside a heading as the text of the heading, and "Shading" would read "Shading Shading: changed from the defaults Open Shading as a separate panel". An override of `renderHeading()` keeps to this: what it adds stands beside the title.

### Example

```html
<helios-setting-group heading="Shading" section="shading" toggle-key="behaviors.appearance.shadedEnabled">
  <helios-setting key="behaviors.appearance.shadedLightColor" control="color"></helios-setting>
  <helios-setting key="behaviors.appearance.shadedDiffuseStrength" min="0" max="2" step="0.01"></helios-setting>
</helios-setting-group>
```

### Extending

| Override point | Kind | Typical use |
| --- | --- | --- |
| `renderHeading()` | method | a count, a help link, a preset menu in the heading bar, beside the title |
| `renderPower()` | method | a different enabling control |

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| settings-group-01 | The heading bar is 25 pixels high with 12 pixel text; the group has padding `8px 1px`. | Bounding box and computed style |
| settings-group-02 | With `toggle-key`, turning the switch off hides the body and sets the state text to "Off"; the switch's `aria-controls` names the body. | Browser test |
| settings-group-03 | The detach button's accessible name is "Open Shading as a separate panel"; pressing it dispatches `helios-section-detach`. | Browser test |
| settings-group-04 | A group shown alone in its own panel has no visible heading and no detach button. | Open the section as a panel |
| settings-group-05 | A group followed by a group with a heading has a transparent bottom rule; the last group has none. | Computed style |
| settings-group-06 | `getByRole('group', { name: 'Shading' })` finds it; its heading is an `<h3>` whose text is "Shading" alone, with the mark and the detach button beside it; a group without a heading has no role, unless a `label` names it. | Role query |

---

## 6. `HeliosDisclosure`

`<helios-disclosure>` · extends `HeliosElement` · `HeliosDisclosure.js`

A line that opens to show less-used settings, one level below a group.

### Reference

- **Mockup:** `fold(label, ...children)`, a `<details class="fold">` ([`catalog.js` 58 to 62](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/catalog.js#L58-L62)); used 29 times as `ui.more(...)`; styles at [`controls.css` 146 to 175](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css#L146-L175). Picture: "Background & theme" and "Material & targets" in [`component-setting-marks`](reference/images/component-setting-marks.png).
- **Current:** `PanelStack`, a stack of collapsible subpanels, each with a title, a status and a body ([`PanelStack.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/PanelStack.js)).

### Anatomy

```
 [+] Background & theme            closed: line min-height 27 (36 touch), gap 7, padding 3 5 3 2
 [−] Material & targets        ●   open: the box shows a minus; a mark when a setting inside is changed
     ┌────────────────────────┐    content: margin-inline-start 8, padding 3 6 5,
     │ rows                   │    background --helios-ui-fg at 6%, radius 3
     └────────────────────────┘
```

| Part | Class | Notes |
| --- | --- | --- |
| line | `.helios-disclosure__line` | the row of the button and the mark; font 12px, weight 560, colour `--helios-ui-muted` (closed) or `--helios-ui-fg` (open); hover wash; a press anywhere on it is a press on its button |
| summary | `.helios-disclosure__summary` | a `<button>` with the box and the title, as high as the line; `aria-expanded`, and `aria-controls` naming the content |
| box | `.helios-disclosure__box` | 16 by 16, border 1, radius 4; plus sign 7 by 1.5 pixels; open: minus sign in `--helios-ui-active`, filled |
| mark | a scope `HeliosSettingMark` in the line, after the button | shown when a setting inside is changed |
| details | `.helios-disclosure__details` | the native `<details>` that holds the content; its own `<summary>` is hidden |
| content | `.helios-disclosure__content` | |

### Decision

The content stands in a native `<details>` element, as the mockup's does. The browser then provides find-in-page opening and the toggle event.

The line is not the `<summary>` of that element. A `<summary>` is a button, and the mark is one too: a mark inside it is a button in a button, and a reader gets the name of the mark as part of the name of the line. A mark outside the `<summary>` cannot stand between the line and the content in the Tab order either: all that follows a `<summary>` in a `<details>` is hidden while it is closed. So the line is a `<button>` with `aria-expanded` and `aria-controls`, the mark is its sibling, and the `<summary>` of the `<details>` is hidden. The layout, the Tab order (line, mark, content) and the look are those of a `<summary>` that holds the mark.

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `heading` | `heading` | string | `''` | |
| `open` | `open` | boolean | `false` | |
| `name` | `name` | string | `''` | An id unique within the view. With it, the open state is remembered for the session under `ui.disclosures` (scope `session`), so a tab shows the same disclosures open when the user returns. |
| `keys` | `keys` (JSON) | array | the keys of the settings inside | What the line's mark covers |

### Behaviour

1. **A changed setting inside is never hidden without a sign.** While closed, the line shows a scope mark when any setting inside is changed. **New.** Without it a user cannot tell why the graph looks different from the defaults.
2. Opening and closing are immediate under reduced motion and take `--helios-ui-motion` otherwise.
3. The left edge of the line stays where it is when the content opens; the content is indented by 8 pixels. **Mockup:** the comment at `controls.css` 135 to 136.

### Events

`helios-toggle` with `{ open }`.

### Keyboard and accessibility

The button of the line is focusable; Enter and Space toggle. It says whether the content is shown (`aria-expanded`), and names the content with `aria-controls`. Its name is the title alone. The mark follows it in the Tab order, before the content. Focus outline `2px solid var(--helios-ui-focus-ring)` with offset 0, drawn around the line.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| settings-disclosure-01 | Summary height 27 on desktop, 36 in touch mode; the box is 16 by 16. | Bounding box |
| settings-disclosure-02 | Opening does not move the summary's left edge; the content starts 8 pixels further in. | Bounding boxes |
| settings-disclosure-03 | A closed disclosure with a changed setting inside shows a mark; pressing it restores the settings inside. The mark is a sibling of the line's button, not inside it, and follows it in the Tab order. | Browser test |
| settings-disclosure-04 | With `name`, the open state survives leaving and returning to the tab, and is not written to a saved session file. | Browser test |
| settings-disclosure-05 | The browser's find-in-page opens a closed disclosure that contains the match (Chromium). | Manual check, listed in the release checklist |

---

## 7. The label column

**Mockup:** `grid-template-columns: minmax(90px, .88fr) minmax(0, 1.3fr)` on every row ([`studio.css` 680](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L680)). Each row is its own grid. Because every row of a body has the same width, the label column has the same width in all of them: 113 pixels in a 322 pixel panel, 141 in the 390 pixel Mapping panel.

**Current:** a fixed column, `--helios-ui-label-col: 140px`.

**New.** Two tokens hold the two tracks:

| Token | Default | Meaning |
| --- | --- | --- |
| `--helios-ui-label-col` | `minmax(90px, 0.88fr)` | the label track |
| `--helios-ui-control-col` | `minmax(0, 1.3fr)` | the control track |

Rules:

1. A host that already sets `--helios-ui-label-col: 160px` gets a fixed column of 160 pixels, as before.
2. The label never becomes narrower than 90 pixels. Below a row width of 237 pixels the label stays at 90 and the control track shrinks. **New:** below 150 the row switches to the `stacked` layout through a container query on the group, because a control narrower than 46 pixels cannot be used.
3. In a row dock, where a body is split into columns, each column is a grid context of its own, so labels align within a column ([05_panels.md](05_panels.md)).
4. Editors that span both tracks (the direction globe, a table, the mapping board) set `layout="bare"` and may align their own inner labels to the same track by reading the token.

| # | Check | How to verify |
| --- | --- | --- |
| settings-labelcol-01 | All labels of a body end at the same x coordinate, within 0.5 pixels. | Bounding boxes of every label in the Scene tab |
| settings-labelcol-02 | Label width is 113 (within 1) at a panel width of 322 and 141 (within 1) at 390. | Bounding boxes |
| settings-labelcol-03 | With `--helios-ui-label-col: 160px` on an ancestor every label cell is 160 pixels. | Computed style |
| settings-labelcol-04 | In a 140 pixel wide group rows are stacked: the control starts below the label. | Bounding boxes |

---

## 8. `HeliosSettingsView` and the schema

`<helios-settings-view>` · extends `HeliosElement` · `HeliosSettingsView.js`

Draws groups and rows from data. It is how a panel with nothing but settings is written without code, and how the old panel schemas keep working.

### Reference

- **Current:** [`panelSchema.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/panels/panelSchema.js) defines a schema shape, helpers, and seven built-in schemas: `SCENE_PANEL_SCHEMA`, `LABELS_PANEL_SCHEMA`, `LEGENDS_PANEL_SCHEMA`, `MAPPERS_PANEL_SCHEMA`, `FILTERS_PANEL_SCHEMA`, `LAYOUT_PANEL_SCHEMA`, `SELECTION_PANEL_SCHEMA`.

### The schema

```ts
interface SettingsSchema {
  id: string;
  title?: string;
  dock?: 'left' | 'right' | 'top' | 'bottom' | null;     // Current field, kept: where the panel opens by default
  sections: SettingsSection[];
}

interface SettingsSection {
  id: string;
  title?: string;                 // empty: no heading bar
  tab?: string;                   // New: which tab of the panel the section belongs to
  detachable?: boolean;           // New: the group gets a detach button
  toggleKey?: string;             // New: a group with a switch
  items: SettingsItem[];
}

type SettingsItem =
  | string                                                    // a state key (Current)
  | { key: string; label?: string;                            // Current
      control?: string; when?: string; props?: object;        // New
      layout?: 'columns' | 'spread' | 'stacked' | 'bare' }
  | { type: 'custom'; id: string; keyPrefix?: string }        // Current: drawn by a registered renderer
  | { type: 'disclosure'; title: string; name?: string; items: SettingsItem[] }   // New
  | { type: 'action'; label: string; command: string; variant?: string }          // New
  | { type: 'note'; text: string };                                               // New
```

Everything marked Current is the shape `normalizePanelSchema` accepts today, so the seven built-in schemas and any host schema render unchanged. Keys may be aliases (`'appearance.nodeStyle.sizeScale'`); the view resolves them.

### Properties

| Property | Type | Description |
| --- | --- | --- |
| `schema` | `SettingsSchema` | What to draw |
| `tab` | string | Draw only the sections of this tab. Empty draws all. |
| `renderers` | `Map<string, (item, context) => Node>` | Renderers for `custom` items, in addition to those in `registry.settingRenderers` |

### Behaviour

1. Each section becomes a `HeliosSettingGroup`; each key a `HeliosSetting`; each disclosure a `HeliosDisclosure`.
2. A key whose resolver kind is `none` and that has no renderer is skipped, and listed once in a development warning. The seven built-in schemas contain such items on purpose (`{ type: 'custom', id: 'node-mappers', keyPrefix: 'mappers.node' }`); the built-in views register their renderers.
3. A key that is not registered is skipped with one warning. A schema can therefore be shared between builds with different features.
4. Changing `schema` or `tab` reuses the rows whose keys are still present.

### Helpers kept from `panelSchema.js`

These stay exported from `helios-web/ui` with the same signatures. They move to `src/ui/settings/schema.js`.

| Export | Use |
| --- | --- |
| `humanizeControlLabel(value)` | label from a key |
| `resolvePanelItemLabel(item, stateManager)` | label of a schema item |
| `normalizePanelSchema(schema)` | fills defaults |
| `panelSchemaKeys(schema)` | every key a schema names |
| `panelSchemaStatus(schema, stateManager)` | `default`, `changed` or `partial` for the panel |
| `panelSchemaSectionKeys(schema, sectionId)`, `panelSchemaSectionStatus(...)` | the same for one section |
| `createPanelSchemaIndicator(...)` | deprecated; returns a `HeliosSettingMark` with `scope` |
| the seven `*_PANEL_SCHEMA` constants | kept as data. The built-in views are classes and do not lay themselves out from these, but the parity test asserts that every key of each constant is shown by the matching view ([16_testing.md](16_testing.md)). |

### Example

```js
ui.panels.register({
  id: 'lab.hubs',
  name: 'Hubs',
  group: 'View',
  schema: {
    id: 'lab.hubs',
    sections: [
      { id: 'highlight', title: 'Highlight', toggleKey: 'lab.highlight.enabled',
        items: ['lab.highlight.threshold',
                { type: 'disclosure', title: 'Colours', items: ['lab.highlight.color'] }] },
    ],
  },
});
```

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| settings-view-01 | `LAYOUT_PANEL_SCHEMA` renders two groups, "Runtime" and "Parameters", with three bound rows in the first. | Browser test |
| settings-view-02 | Each of the seven built-in schemas renders without an error, and every key with a resolvable control has a row. | Browser test over the seven |
| settings-view-03 | A `custom` item with a registered renderer shows the renderer's node; without one it is skipped with one warning. | Node test |
| settings-view-04 | Setting `tab` shows only that tab's sections and keeps the elements of rows present in both. | Element identity before and after |
| settings-view-05 | `panelSchemaStatus` and the panel's scope mark agree for default, partial and changed states. | Node test |

---

## 9. `SettingsBuilder`

`src/ui/components/settings/SettingsBuilder.js`. Not an element. A view's render function receives one as `ui`.

The mockup's views are written against an object of small factory functions ([`controls.js` 433 to 440](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L433-L440)). The mockup calls them 330 times: `row` 90, `action` 36, `more` 29, `get` 27, `set` 25, `group` 23, `toggle` 21, `select` 21, `text` 8, `number` 8, `segment` 6, `part` 5, `color` 4, `interval` 2, `modeSwitch` 1. The builder keeps those names and argument orders, so a view ported from the mockup changes little, and returns library components instead of raw elements.

### 9.1 Mockup functions, kept

| Call | Returns | Notes |
| --- | --- | --- |
| `row(label, control, options?)` | `HeliosSettingRow` | `options.layout`, `options.hint`. A number control with a finite range becomes a value control, as in the mockup. |
| `group(title, ...children)` | `HeliosSettingGroup` | children are flattened; `null` and `false` are skipped. `title` may be an object `{ id, title }` that also gives the group's id. |
| `part(id, title, ...children)` | `HeliosSettingGroup` with `section=id` | A section that can open as its own panel |
| `more(label, ...children)` | `HeliosDisclosure` | |
| `number(key, initial, limits?)` | `HeliosValueControl` or `HeliosNumberField` | `limits`: `min`, `max`, `sliderMin`, `sliderMax`, `step`, `scale` |
| `interval(key, initial, limits?)` | `HeliosInterval` | `limits.allowReverse` |
| `toggle(key, initial, change?)` | `HeliosSwitch` | |
| `select(key, choices, initial, change?)` | `HeliosSelect` | `choices`: values or `[value, label]` pairs |
| `segment(key, options, initial, change?)` | `HeliosSegmented` | |
| `modeSwitch(key, options, initial, change?)` | `HeliosModeSwitch` | exactly two options |
| `color(key, initial)` | `HeliosColorField` | |
| `text(key, initial)` | `HeliosTextField` | |
| `action(label, run, variant?)` | `HeliosButton` | |
| `get(key, fallback)` | value | reads the store |
| `set(key, value)` | | writes the store with `source: 'ui'` |
| `follow(key, value, previous?)` | | tells the store about a value that changed elsewhere. With a bound key this is not needed, because the control subscribes; it is kept so that ported code runs. |

`change` callbacks receive the new value after it is written. They exist for code ported from the mockup. New code binds the key to the engine through its state entry and needs no callback.

### 9.2 New functions

| Call | Returns | Notes |
| --- | --- | --- |
| `setting(key, options?)` | `HeliosSetting` | The preferred call for a registered key. `options`: `label`, `control`, `when`, `props`, `layout`. Reuses the element for the same key across renders of the view. |
| `effect(id, title, toggleKey, ...children)` | `HeliosSettingGroup` | A detachable group with a switch |
| `columns(...children)` | `HeliosColumns` | [05_panels.md](05_panels.md) |
| `note(text)` | element | muted explanatory text |
| `table(rows, columns)` | `HeliosDataTable` | [09_data_and_charts.md](09_data_and_charts.md) |
| `el(tag, props, ...children)` | element | the same helper `HeliosElement` has |
| `control(kind, props)` | a control of that kind | for kinds a plugin registers |

Navigation calls that the mockup keeps on the same object (`show`, `openNetwork`) are on the render context, not on the builder: `context.open(panelId, { tab })` ([architecture 8.2](01_architecture.md#82-collections-and-their-entries)).

### 9.3 Keys

The first argument of a control factory is a key, and it decides how the control is bound.

| Key | Binding | Initial value |
| --- | --- | --- |
| `null` or `undefined` | none: the control is standalone | the `initial` argument |
| a registered key or alias | bound to that entry | the store's value; `initial` is ignored |
| any other string | **implicit entry.** The builder registers the key for the panel with `default: initial`, a type inferred from the initial value, `scope: 'workspace'` and `persist: true`. | the store's value if a session already holds one, else `initial` |

Implicit entries are what make the mockup's convention work in the library: a panel author writes `ui.number('lab.threshold', 3)` and the value is saved with the session, has a mark, and resets, with no registration code. They rely on behaviour the state manager already has: a value restored for a key that is not yet registered is kept and applied when the key is registered ([`HeliosStateManager.js` 307 to 320](https://github.com/filipinascimento/helios-web/blob/489f14a/src/state/HeliosStateManager.js#L307-L320), and `_setOne` at 603 to 611, which keeps a value for a key that has no entry yet).

Rules for implicit entries:

1. The entry is owned by the panel. It is removed when the panel is unregistered, not when it closes.
2. The default is the first `initial` the builder sees for the key. A later render with a different `initial` does not move the default, and logs one warning. **Mockup:** `baselines` keeps the first value the same way ([`controls.js` 18 to 21 and 26 to 31](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L18-L31)).
3. A key outside the panel's own prefix is allowed but logs one warning in development builds, to catch typing errors in built-in keys. The panel's prefix is its id, or `spec.keys`.
4. An implicit entry has no engine binding. A panel that needs the engine to react registers a real entry with a `setter` ([15_extending_and_reuse.md](15_extending_and_reuse.md#62-with-its-own-settings)), or passes a `change` callback.

### 9.4 Example: a view ported from the mockup

The mockup's helper for a row, [`style-views.js` 50 to 60](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/style-views.js#L50-L60):

```js
n: (label, name, initial, opts = {}) => ui.row(label, ui.number(key(name), initial, opts)),
t: (label, name, initial) => ui.row(label, ui.toggle(key(name), initial)),
```

runs unchanged against the builder. The same two rows written for the library, bound to engine state:

```js
ui.setting('behaviors.appearance.nodeSizeScale'),
ui.setting('behaviors.appearance.shadedEnabled'),
```

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| settings-builder-01 | Every name in the mockup's return statement ([`controls.js` 433 to 440](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L433-L440)) except `parts`, `show`, `openNetwork`, `snapshot` and `restore` exists on the builder. | Node test over the list |
| settings-builder-02 | `ui.row('Size', ui.number('lab.size', 2, { min: 0, max: 10 }))` renders a value control; with no limits, a number field. | Browser test |
| settings-builder-03 | An implicit key: changing the control shows the mark, the value is in `helios.states.snapshot().overrides`, and after `restore` of that snapshot in a fresh page the control shows the value once the panel renders. | Browser test with two pages |
| settings-builder-04 | An implicit key's default stays the first initial value when a later render passes another, and one warning is logged. | Node test |
| settings-builder-05 | `ui.setting(key)` returns the same element on two renders of the same view. | Element identity |
| settings-builder-06 | A registered key ignores `initial`: `ui.toggle('behaviors.appearance.shadedEnabled', true)` shows the engine's value. | Browser test |
| settings-builder-07 | Unregistering the panel removes its implicit entries. | `helios.states.entry(key)` is undefined |

---

## 10. Tests to port

| Existing test | What it covers | Becomes |
| --- | --- | --- |
| `heliosweb-dev/tests/setting-marks.mjs` (whole file, three engines) | marks: hidden by default, shown on change, label not moving, position between label and control, persistence across a redraw, reset by pointer and keyboard | settings-mark-01 to 06, 11 |
| `heliosweb-dev/tests/selection-filters.mjs` lines 56 to 61, `camera-orbit.mjs` lines 107 to 113 | "Open Filters as a separate panel" and "Open Camera as a separate panel": the section opens as its own panel and its controls work there | settings-group-03, 04; the panel side is in [05_panels.md](05_panels.md) |
| `heliosweb-dev/tests/layout-monitor.mjs` lines 30 to 55 | the layout monitor's state and "Temperature" stand in the label column of the rows around them | settings-labelcol-01, and the monitor's own checks in [10_editors.md](10_editors.md) |
| `heliosweb-dev/tests/adaptive-tabs.mjs` lines 125 to 140 | a caption in a panel registered by a host keeps to the label column | settings-row-01 |
| `helios-web/tests/ui-binding-events.test.js`, `ui-attributes.test.js` | a bound row following the engine and the reverse | settings-setting-01, 02 |
| `helios-web/tests/interface-persistence.spec.js` lines 918 to 960, `controls-appearance.spec.js` (the `data-path` indicator helper at line 22) | after a restore: the indicator of a changed key is `changed`, of an untouched key `default`; each panel's header indicator is not `default`; tabs carry no indicator; labels are humanized ("Slow Frame Threshold", "Ambient Top") | settings-mark-08, settings-setting-06, and panel-header marks in [05_panels.md](05_panels.md). The selectors change from `.helios-ui-dirty-indicator[data-path]` to `helios-setting-mark[key]`. |

---

## 11. Open questions

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | Where do scope marks appear? The current library shows an indicator on each control and one in each panel header, and none on tabs (`interface-persistence.spec.js` 928 to 934). The mockup marks single settings only. Marks at the level of a section or panel were offered earlier and not yet decided. | Controls, group headings, closed disclosures, and the panel header after the title (the current behaviour, kept). None on tabs, as today. The reason for groups and disclosures is that a changed setting inside a closed disclosure is otherwise invisible. |
| 2 | The current mark opens a menu with one item; the mockup resets at once. | Decided by the owner after testing the app: a menu with one item, "Reset to default", which is also the confirmation of a mark over several settings (section 4, rules 2 and 3). A subclass adds items with `menuItems()`; `restore()` resets without the menu. |
| 3 | After a reset, should a notice offer "Undo"? Neither source has it. | Not in the first release. `settings.reset` goes through the state journal, so it can be added without a design change. |
