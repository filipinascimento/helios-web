# Controls

A control edits one value. This file specifies the abstract class every control extends and the fifteen controls the library ships. Larger editors that also extend `HeliosControl` (palette picker, direction globe, mapping board) are in [10_editors.md](10_editors.md). The row, label and mark around a control are in [04_settings.md](04_settings.md).

Read [00_conventions.md](00_conventions.md), [01_architecture.md](01_architecture.md) and [02_themes_and_tokens.md](02_themes_and_tokens.md) first.

- **Mockup:** [`controls.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js) (one factory, 441 lines), [`controls.css`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css), [`catalog.js` 46 to 62](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/catalog.js#L46-L62).
- **Current:** [`src/ui/controls/`](https://github.com/filipinascimento/helios-web/tree/489f14a/src/ui/controls) (15 files, 2,626 lines).
- **Pictures:** [`panel-scene-canvas`](reference/images/panel-scene-canvas.png), [`panel-scene-advanced`](reference/images/panel-scene-advanced.png), [`panel-mapping-labels`](reference/images/panel-mapping-labels.png), [`panel-layout-layout`](reference/images/panel-layout-layout.png), [`component-setting-marks`](reference/images/component-setting-marks.png). Measured sizes: [`reference/README.md`](reference/README.md#measurements).
- **How often each is used in the mockup** (from [`reference/controls.json`](reference/controls.json), 200 rows): slider with number 48, switch 45, select 34, button 20, colour 15, segmented 7, text 6, number alone 5, mode switch 1.

## Contents

| # | Component | Tag | Replaces in 0.12 |
| --- | --- | --- | --- |
| 1 | [`HeliosControl`](#1-helioscontrol) (abstract) | | the binding half of `bindHeliosAccessor` |
| 2 | [`HeliosButton`](#2-heliosbutton) | `helios-button` | `.helios-ui-button` |
| 3 | [`HeliosIconButton`](#3-heliosiconbutton) | `helios-icon-button` | `.helios-ui-icon-button` |
| 4 | [`HeliosSwitch`](#4-heliosswitch) | `helios-switch` | `createToggleControl` |
| 5 | [`HeliosModeSwitch`](#5-heliosmodeswitch) | `helios-mode-switch` | `createSegmentedToggleControl` |
| 6 | [`HeliosSegmented`](#6-heliossegmented) | `helios-segmented` | none |
| 7 | [`HeliosSelect`](#7-heliosselect) | `helios-select` | `createSelectControl` |
| 8 | [`HeliosSlider`](#8-heliosslider) | `helios-slider` | `.helios-ui-slider` |
| 9 | [`HeliosNumberField`](#9-heliosnumberfield) | `helios-number-field` | `.helios-ui-number` |
| 10 | [`HeliosValueControl`](#10-heliosvaluecontrol) | `helios-value-control` | `createSliderRow`, `SuggestedSliderControls`, `LogSliderControls` |
| 11 | [`HeliosInterval`](#11-heliosinterval) | `helios-interval` | `TwoHandleRange` |
| 12 | [`HeliosTextField`](#12-heliostextfield) and `HeliosSearchField` | `helios-text-field`, `helios-search-field` | `.helios-ui-input` |
| 13 | [`HeliosColorField`](#13-helioscolorfield) | `helios-color-field` | the colour and alpha pair in `HeliosUI.js` |
| 14 | [`HeliosCheckList`](#14-helioschecklist) | `helios-check-list` | none |
| 15 | [`HeliosVectorField`](#15-heliosvectorfield) | `helios-vector-field` | none |

Sections 16 to 19 cover what all controls share: [the numeric model](#16-the-numeric-model), [checks every control passes](#17-checks-every-control-passes), [tests to port](#18-tests-to-port) and [open questions](#19-open-questions).

All files are in `src/ui/components/controls/`, one `Name.js` and one `Name.styles.js` per class.

---

## 1. `HeliosControl`

Abstract · extends `HeliosElement` · `src/ui/components/controls/HeliosControl.js`

### Reference

- **Mockup:** the functions `get`, `set`, `tracked`, `follow` and `mark` of [`controls.js` 4 to 64](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L4-L64). Every control the mockup builds is registered with `tracked(control, key, initial, restore)`, which is the contract this class makes formal.
- **Current:** `HeliosUI.bindHeliosAccessor` and `UIAttribute`, which carry `id`, `label`, `value`, `domain`, `recommendedRange`, `step` and a `set` function to a row factory ([`createSliderRow.js` 39 to 60](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/createSliderRow.js#L39-L60)).

### Members

The family members (`value`, `defaultValue`, `label`, `hint`, `disabled`, `busy`, `key`, `status`, `reset()`, `focus()`, `input`, `change`) are listed in [conventions section 4](00_conventions.md#what-the-four-families-provide). The class adds:

| Member | Kind | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `readOnly` | property, attribute `read-only` | boolean | `false` | Shows the value and allows focus and copy, but no change |
| `labelledBy` | property | string | `''` | The id of an element that names the control. A setting row sets it. When empty, `label` becomes `aria-label`. |
| `throttle` | property | `'frame'`, `'none'` or a number of milliseconds | `'frame'` | How often an uncommitted value is written to the store while the user interacts. A bound control takes a number from the entry's `ui.debounceMs`. |
| `interacting` | read-only property | boolean | | `true` between the start of a pointer or keyboard interaction and its commit |
| `commit(value, options?)` | protected method | | | The one way a control changes its value on behalf of the user. See below. |

### `commit(value, { final = true })`

1. If `disabled`, `readOnly` or `busy`, return.
2. `value = this.normalizeValue(value)`. If the result equals the current value by `this.valuesEqual`, and `final` is false, return.
3. Set `this.value` without dispatching an event.
4. If bound: write `settings.set(key, value, { source: 'ui' })`. A write that is not final is throttled as `throttle` says. A final write is immediate and cancels a pending throttled write.
5. Dispatch `input` with `{ value, key }` when not final. Dispatch `input` and then `change` with `{ value, previous, key }` when final. `previous` is the value at the start of the interaction. Both events bubble and are composed.
6. If the store's `set` returns a promise, set `busy` until it settles. If it rejects, restore `previous`, write it back, and rethrow. **Mockup:** [`controls.js` 273 to 293](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L273-L293).

A subclass never dispatches `input` or `change` itself and never writes the store itself.

### Behaviour

The nine rules of [architecture 7.2](01_architecture.md#72-what-a-bound-control-does) are implemented here once, not in each control. In summary: read the entry and value on connect; write while dragging at most once per frame; ignore echoes while interacting; follow outside changes otherwise; show `busy` during asynchronous application; mirror the status into `data-state`; `reset()` goes through the store; a missing key disables the control and warns once; an unbound control keeps its own value.

Entry metadata: when bound, `applyEntry(entry)` copies metadata from the state entry into properties the host did not set.

| Entry field | Property |
| --- | --- |
| `ui.label` | `label` |
| `description` | `hint` |
| `default` | `defaultValue` |
| `ui.min`, `ui.max`, `ui.step` | `min`, `max`, `step` (numeric controls) |
| `ui.sliderMin`, `ui.sliderMax` | `softMin`, `softMax` |
| `ui.scale` | `scale` |
| `ui.options` | `options` |
| `ui.debounceMs` | `throttle` |
| `ui.unit` | `unit` |

"The host did not set" means: the property was never assigned and the attribute is absent. `HeliosElement` records which properties were set from outside ([architecture 3.3](01_architecture.md#33-rules)).

### States

| State | Attribute on the host | Appearance |
| --- | --- | --- |
| default | `data-state="default"` | as specified per control |
| changed | `data-state="changed"` | unchanged; the mark beside the label shows it ([04_settings.md](04_settings.md)) |
| disabled | `aria-disabled="true"`; removed from the tab order | opacity `--helios-ui-disabled-opacity` (0.45), default cursor |
| read only | `aria-readonly="true"` | no hover wash; text can be selected |
| busy | `aria-busy="true"` | input ignored; no spinner (the change is usually short) |
| focused | `:focus-visible` on the focusable part | outline `2px solid var(--helios-ui-focus-ring)`, offset `--helios-ui-focus-offset` |
| invalid | `aria-invalid="true"` | border `--helios-ui-danger`; only while the text being typed cannot be parsed |

### Accessibility

1. Every control has a role and a name. The name is `labelledBy` when set, else `label`. A control with neither logs one warning in development builds.
2. `hint` becomes `aria-description` and the text of the tooltip: what the pointer and the keyboard focus show, a screen reader is given. `HeliosControl.update` writes both, in one place, and every control goes through it. The description is on the element that has the name (`descriptionTarget`, by default `nameTarget`). A control that names its parts itself says which part carries it, so that it is said once and not at every part: the first part that takes the focus (the swatch of a colour field, the trigger of a palette picker; the slider of a value control, or its field when there is no slider). A composite with a group role (segmented, interval, check list, vector field) keeps it on the group, where it is said when the focus enters. A tooltip that is shown follows a hint that changes, and closes with a hint that goes ([06_windows_and_overlays.md, section 8](06_windows_and_overlays.md#8-heliostooltip)).
3. A disabled control keeps its place in the accessibility tree and leaves the tab order.
4. The smallest pointer target is `--helios-ui-touch-target` in touch mode.

### Extending

| Override point | Kind | Called when | Typical use |
| --- | --- | --- | --- |
| `normalizeValue(value)` | method | before every commit and every external assignment | clamp, snap to a step, coerce a type |
| `valuesEqual(a, b)` | method | to decide whether a value changed | arrays, colours, tolerance for floats |
| `formatValue(value)` | method | to show the value as text | units, fixed decimals, locale |
| `parseValue(text)` | method | when the user types | accept "50%" or "1e-3"; return `undefined` for text that is not a value |
| `applyEntry(entry)` | method | when the key or the store changes | read extra metadata from the entry |
| `renderControl()` | method | once, from `render()` | build the inner DOM |
| `updateControl(changed)` | method | from `update(changed)`, after the family's own handling | patch the inner DOM |
| `descriptionTarget` | getter | from `update(changed)` | the element that carries the hint as `aria-description`. Default: `nameTarget`. A control whose parts have names of their own returns the first part that takes the focus; one whose parts are controls returns `null` and gives the hint to one part (`part.hint`, with `part.embedded` so that the part shows no tooltip of its own). |

```js
import { HeliosNumberField } from 'helios-web/ui';

export class PercentField extends HeliosNumberField {
  static tag = 'lab-percent-field';
  formatValue(value) { return Math.round(value * 100) + '%'; }
  parseValue(text) {
    const number = Number.parseFloat(text);
    return Number.isFinite(number) ? number / 100 : undefined;
  }
}
```

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| controls-base-01 | `new HeliosControl()` throws: the class is abstract. | Node test |
| controls-base-02 | A subclass that calls `commit(v)` dispatches `input` then `change` once each, with `previous` set. Assigning `value` from code dispatches neither. | Node test with a test double |
| controls-base-03 | While `interacting`, a store notice for the same key does not change `value`. After the commit the control shows the stored value. | Node test with `MemorySettings` |
| controls-base-04 | A change to the key from outside updates `value` and `data-state` within one microtask batch. | Node test |
| controls-base-05 | Ten uncommitted `commit(v, { final: false })` calls in one frame produce one store write. The final commit writes immediately. | Browser test counting `set` calls |
| controls-base-06 | A store whose `set` returns a promise: `aria-busy="true"` until it resolves; input during that time is ignored; a rejection restores the previous value. | Node test |
| controls-base-07 | A key with no entry: the control is disabled, its label is the key, and exactly one warning is logged. | Node test |
| controls-base-08 | `label`, `min`, `max` and `step` come from the entry; an attribute on the element wins over the entry. | Browser test with `behaviors.labels.fontSizeScale` |
| controls-base-09 | Unbound: `reset()` restores `defaultValue` and `status` returns to `default`. | Node test |
| controls-base-10 | `disabled` removes the control from the tab order and blocks `commit`. | Browser test with Tab |

---

## 2. `HeliosButton`

`<helios-button>` · extends `HeliosElement` · `HeliosButton.js`

A button is not a control: it has no value. It is here because every panel uses it.

### Reference

- **Mockup:** `button(text, fn, cls = 'action')`, [`catalog.js` 52 to 57](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/catalog.js#L52-L57); styles at [`studio.css` 698 to 699](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L698-L699) and [`instruments.css` 33](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/instruments.css#L33). Picture: "Run force layout" in [`panel-layout-layout`](reference/images/panel-layout-layout.png). The mockup has 20 such buttons.

### Anatomy

```
┌──────────────────────┐   min-height 25px (36 in touch mode)
│ [icon] Run layout    │   padding 3px 8px · radius 4px · border 1px
└──────────────────────┘   icon 15px, gap 5px
```

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `label` | `label` | string | `''` | The text. Light-DOM children are used instead when present. |
| `icon` | `icon` | string | `''` | An icon name, shown before the text |
| `variant` | `variant` | `'default'`, `'primary'`, `'quiet'`, `'danger'` | `'default'` | See states |
| `pressed` | `pressed` | boolean or empty | empty | When set, the button is a toggle and reflects `aria-pressed` |
| `disabled` | `disabled` | boolean | `false` | |
| `busy` | `busy` | boolean | `false` | Set by the host while an action runs; blocks activation |
| `command` | `command` | string | `''` | A command id. Activation runs `commands.run(id)` from context, and the button's enabled state follows the command's ([08_bars_and_tools.md](08_bars_and_tools.md)). |

### Events

| Event | Detail | When |
| --- | --- | --- |
| `helios-press` | `{ pressed }` | On activation by pointer, Enter or Space. A native `click` also fires, so `addEventListener('click', ...)` works. |

### States

| Variant | Background | Border | Text |
| --- | --- | --- | --- |
| `default` | `--helios-ui-control-bg-hover` | `--helios-ui-control-border` | `--helios-ui-fg` |
| `primary` | `--helios-ui-accent` | `--helios-ui-accent` | `--helios-ui-accent-contrast` |
| `quiet` | transparent; `--helios-ui-hover` when hovered | none | `--helios-ui-muted`; `--helios-ui-fg` when hovered |
| `danger` | transparent | `--helios-ui-danger` | `--helios-ui-danger` |

Hovered: mix toward `--helios-ui-fg` by 5 percent. Active or `pressed`: `--helios-ui-selected-bg`, `--helios-ui-selected-border`, `--helios-ui-selected-fg` (mockup: `#243648`, `#637c95`, `#e5f2ff`).

### Keyboard and accessibility

Role `button`. Enter and Space activate. The accessible name is the text, or `label` when the content is only an icon.

### Example

```html
<helios-button icon="play" variant="primary" label="Run force layout"></helios-button>
<helios-button command="workspace.save">Save</helios-button>
```

### Extending

| Override point | Kind | Called when | Typical use |
| --- | --- | --- | --- |
| `renderContent()` | method | once | add a badge or a shortcut hint |
| `activate(event)` | method | on activation | run before or instead of the default |

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| controls-button-01 | Height is 25 pixels on desktop and at least 36 in touch mode. | Bounding box in both modes |
| controls-button-02 | Enter and Space dispatch `helios-press` once each. A disabled or busy button dispatches nothing. | Browser test |
| controls-button-03 | With `pressed`, activation toggles `aria-pressed`. | Browser test |
| controls-button-04 | With `command`, the button is disabled while the command's `enabled` returns false. | Browser test with a registered command |

---

## 3. `HeliosIconButton`

`<helios-icon-button>` · extends `HeliosButton` · `HeliosIconButton.js`

A square button that shows only an icon or a short text such as "2D". Used in panel headers, the canvas toolbar and the navigation rail.

- **Mockup:** header buttons measure 26.9 by 27.8 pixels with an 18 pixel icon ([`instruments.css` 24](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/instruments.css#L24)); canvas tools 35 by 35 (39 in touch mode). Picture: [`component-panel-header`](reference/images/component-panel-header.png), [`component-canvas-toolbar`](reference/images/component-canvas-toolbar.png).

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `icon` | `icon` | string | `''` | Icon name |
| `text` | `text` | string | `''` | Up to three characters shown instead of an icon |
| `label` | `label` | string | required | The accessible name and the tooltip |
| `size` | `size` | `'header'`, `'tool'`, `'rail'` | `'header'` | 27, `--helios-ui-tool-size` or the rail's row |
| `expanded` | `expanded` | boolean or empty | empty | When set, reflects `aria-expanded` for a button that opens a menu |

Rules: a tooltip with `label` appears on hover and on keyboard focus ([06_windows_and_overlays.md](06_windows_and_overlays.md)). A tooltip that is shown follows the name: a button that is renamed by its own press ("Run layout" to "Pause layout") shows the new name at once. A button without `label` throws in development builds.

| # | Check | How to verify |
| --- | --- | --- |
| controls-iconbutton-01 | `getByRole('button', { name: label })` finds it; it has no visible text unless `text` is set. | Browser test |
| controls-iconbutton-02 | Sizes: 27 (header), 35 (tool), 39 (tool, touch). | Bounding box |
| controls-iconbutton-03 | Focus by keyboard shows the tooltip; Escape hides it. | Browser test |

---

## 4. `HeliosSwitch`

`<helios-switch>` · extends `HeliosControl` · `HeliosSwitch.js`

The complete source is in [architecture section 18](01_architecture.md#18-a-complete-component-start-to-finish).

### Reference

- **Mockup:** `toggle(key, initial, change)`, [`controls.js` 241 to 250](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L241-L250); styles at [`controls.css` 81 to 85](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css#L81-L85). Picture: "Blend nodes" in [`component-setting-marks`](reference/images/component-setting-marks.png).
- **Current:** [`createToggleControl.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/createToggleControl.js), a button with `role="switch"`, a thumb and an On or Off text.

### Anatomy

```
 off                      on
┌───────────────┐        ┌───────────────┐
│ ●             │        │             ● │   track 35 × 20, radius 12, border 1px
└───────────────┘        └───────────────┘   thumb 12 × 12, margin 3px; on: margin-left 18px
```

| Part | Class | Off | On |
| --- | --- | --- | --- |
| track | `.helios-switch__track` | fill `#252d30`, border `#5a6769` | fill `#29565a`, border `#78aaa9` |
| thumb | `.helios-switch__thumb` | `#95a2a3` | `#bcebe5` |
| text | `.helios-switch__text` | hidden unless `on-label` or `off-label` is set | |

The on colours are mixes of `--helios-ui-active` into the surface (`color-mix(in srgb, var(--helios-ui-active) 30%, var(--helios-ui-bg-solid))` for the fill).

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `value` | `value` | boolean | `false` | |
| `onLabel`, `offLabel` | `on-label`, `off-label` | string | `''` | Text beside the track. **Current** shows "On" and "Off" on every toggle. The mockup shows none on a switch in an ordinary row, and shows "On" or "Off" only beside the switch that enables a group; that text belongs to the group ([04_settings.md](04_settings.md#5-heliossettinggroup)). The default is none. |

### Keyboard and accessibility

Role `switch`, `aria-checked`. Space and Enter toggle. The whole host is the target.

### Tokens

`--helios-ui-switch-width` (35px), `--helios-ui-switch-height` (20px), `--helios-ui-switch-bg`, `--helios-ui-switch-border`, `--helios-ui-motion-fast`.

### Example

```html
<helios-switch label="Show labels" value></helios-switch>
<helios-switch key="behaviors.appearance.shadedEnabled"></helios-switch>
```

### Extending

| Override point | Kind | Typical use |
| --- | --- | --- |
| `renderThumb()` | method | an icon inside the thumb |

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| controls-switch-01 | Track is 35 by 20 pixels in both layout modes; the target is at least 36 pixels high in touch mode. | Bounding box |
| controls-switch-02 | Click, Space and Enter each toggle `aria-checked` and dispatch `change` once. | Browser test |
| controls-switch-03 | Bound to `behaviors.appearance.shadedEnabled`: toggling writes the key; `helios.states.set(key, false)` from outside updates the switch. | Browser test |
| controls-switch-04 | Under reduced motion the thumb has no transition. | Computed style |

---

## 5. `HeliosModeSwitch`

`<helios-mode-switch>` · extends `HeliosControl` · `HeliosModeSwitch.js`

One switch with two named states, for a choice between two modes where both names should be visible: 2D and 3D, Orbit and Pan.

### Reference

- **Mockup:** `modeSwitch(key, options, initial, change)`, [`controls.js` 251 to 312](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L251-L312); styles at [`controls.css` 96 to 112](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css#L96-L112). Picture: "Dimension" in [`panel-scene-canvas`](reference/images/panel-scene-canvas.png). It is the only mode switch in the mockup.
- **Current:** [`createSegmentedToggleControl.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/createSegmentedToggleControl.js), a two-button radio group over a boolean.

### Anatomy

```
┌───────────────────┐   72 × 27 minimum (72 × 36 in touch mode) · padding 2px · radius 20px
│ ┌───────┐         │   border 1px --helios-ui-border · fill #101a21
│ │  2D   │   3D    │   font 11px, weight 600
│ └───────┘         │   thumb: half the width, fill #36515f, inset ring 1px #698b95
└───────────────────┘   the thumb slides under the selected name (130 ms, ease-out)
```

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `options` | `options` (JSON) | array of exactly two `[value, label]` pairs or `{ value, label }` objects | required | The first is the off state, the second the on state. Any other length throws a `TypeError`. |
| `value` | `value` | the value of one option | the first option's | A value that matches neither option selects the default |

### Behaviour

1. The stored value is the option's value (`'2d'`, `'3d'`), never a boolean. **Mockup:** the comment at line 251.
2. Activation selects the other option, updates the thumb at once, and commits.
3. **Asynchronous application.** The change may take time, such as the camera transition between two and three dimensions. While it runs the control is `busy`. Further input during that time is not lost: the control remembers the last choice and applies it when the current change settles. **Mockup:** lines 273 to 293 ("Coalesce further input while it runs").
4. If the change fails, the control returns to the last applied option and writes it back.
5. A change from elsewhere (the dimension button in the canvas toolbar) moves the thumb, unless the control is busy with a change of its own. **Mockup:** `follow`, lines 36 to 42; test `tests/dimension-tool.mjs`.

Rule 3 differs from the family default (ignore input while busy). The class overrides `commit` to queue one pending value.

### Keyboard and accessibility

| Key | Action |
| --- | --- |
| Space, Enter | select the other option |
| ArrowLeft, Home | select the first option |
| ArrowRight, End | select the second option |

Role `switch`. `aria-checked` is `true` for the second option. The accessible name is the label followed by the on option's name, for example "Dimension, 3D". `aria-description` is "Off selects 2D. On selects 3D." (string `modeSwitch.description`), after the hint when the switch has one: "{hint} Off selects 2D. On selects 3D.". The two visible names are `aria-hidden`.

### Strings

`modeSwitch.description`: `Off selects {off}. On selects {on}.`

### Example

```html
<helios-mode-switch label="Dimension" options='[["2d","2D"],["3d","3D"]]' key="scene.dimension"></helios-mode-switch>
```

### Extending

| Override point | Kind | Typical use |
| --- | --- | --- |
| `apply(value)` | async method | what an unbound control does to apply a value; a bound one writes the store |

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| controls-modeswitch-01 | Three options throw a `TypeError`. | Node test |
| controls-modeswitch-02 | Size is at least 72 by 27 pixels; in touch mode at least 72 by 36. | Bounding box |
| controls-modeswitch-03 | With a store that resolves after 200 ms: press twice quickly. `aria-busy` is set once, and the final stored value is the first option again. No value is skipped or applied twice. | Browser test counting writes |
| controls-modeswitch-04 | A rejected change returns the thumb to the applied option. | Browser test |
| controls-modeswitch-05 | Changing `scene.dimension` from the canvas toolbar moves the thumb and the mark. | Port of `heliosweb-dev/tests/dimension-tool.mjs` |
| controls-modeswitch-06 | ArrowLeft, ArrowRight, Home and End select as in the table; the accessible name is "label, on name". | Browser test |

---

## 6. `HeliosSegmented`

`<helios-segmented>` · extends `HeliosControl` · `HeliosSegmented.js`

A row of exclusive choices, all visible. For two to five short options. Where the options do not fit in one row (a narrow panel, a page zoomed to 200 %) they take more rows; a word is not broken to make them fit.

### Reference

- **Mockup:** `segment(key, options, initial, change)`, [`controls.js` 313 to 385](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L313-L385); styles at [`controls.css` 113 to 130](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css#L113-L130). Pictures: "Visibility" in [`panel-mapping-labels`](reference/images/panel-mapping-labels.png), "Interface theme" and "Light coordinates" in [`panel-scene-canvas`](reference/images/panel-scene-canvas.png), "File type" in [`panel-export-figure`](reference/images/panel-export-figure.png). The mockup has seven.

### Anatomy

```
┌────────┬────────┬────────┐   height 27 (25 inside + border) · radius 5px · border 1px
│  All   │  Some  │  None  │   segment: padding 3px 6px, line-height 1.15, text may wrap
└────────┴────────┴────────┘   selected: fill #314855, text #eff9fb, inset bottom line 2px #88adb7
```

Segments share the width in proportion to their content (`flex: 1 1 auto`). The control never exceeds the width of its container; long names wrap inside their segment.

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `options` | `options` (JSON) | array of `[value, label]`, `{ value, label, icon?, hint? }` or plain strings | `[]` | |
| `value` | `value` | the value of one option | the first option's | |

### Behaviour

1. Choosing an option commits at once.
2. Choosing the current option does nothing.
3. A choice may cause the view to redraw the controls around it, including this group. Focus then moves to the selected segment of the group that replaced it, found by key. **Mockup:** lines 341 to 346. In the library the view keeps the element across redraws, so the rule becomes: a view that re-renders a tab must reuse the control with the same key ([11_views_project_and_data.md](11_views_project_and_data.md)).

### Keyboard and accessibility

| Key | Action |
| --- | --- |
| ArrowRight, ArrowDown | select and focus the next option, wrapping |
| ArrowLeft, ArrowUp | select and focus the previous option, wrapping |
| Home, End | select and focus the first or last option |

Role `radiogroup` on the host; role `radio` and `aria-checked` on each segment. One tab stop: the selected segment has `tabindex="0"`, the others `-1`, and the host has none once it has segments, whenever its options were given. The group's name is its label; with no label it is the option names joined by " / ". The `hint` of an option is the tooltip of its segment and its `aria-description`, unless it only repeats the name of the segment.

### Example

```html
<helios-segmented label="Visibility" options='["Auto labels","All labels","Hidden"]' value="Auto labels"></helios-segmented>
```

### Extending

| Override point | Kind | Typical use |
| --- | --- | --- |
| `renderOption(option, index)` | method | an icon, a count, a colour chip in a segment |

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| controls-segmented-01 | Tab reaches the group once; arrows move the selection and the focus together; the ends wrap. | Browser test |
| controls-segmented-02 | `getByRole('radiogroup', { name })` finds it and exactly one radio is checked. | Port of the query in `heliosweb-dev/tests/mapping-layers.mjs` line 26 |
| controls-segmented-03 | In a container 120 pixels wide with three long options, the control is no wider than 120 pixels. | Bounding box |
| controls-segmented-04 | After a view re-renders its tab in response to the choice, focus is on the selected segment. | Browser test in the Mapping view |
| controls-segmented-05 | In a container too narrow for the options in one row ("Off", "Auto", "Selected only" in 125 pixels), the options take more rows, each row as wide as the control, with a line between rows, and no word is broken. A word is broken only where one option alone is wider than the control. | Rectangles of each word |

---

## 7. `HeliosSelect`

`<helios-select>` · extends `HeliosControl` · `HeliosSelect.js`

### Reference

- **Mockup:** `select(key, choices, initial, change)`, [`controls.js` 226 to 240](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L226-L240). A native `<select>`, 26 pixels high (34 in touch mode), radius 4, padding `3px 6px`. Picture: "Supersampling" in [`component-setting-marks`](reference/images/component-setting-marks.png).
- **Current:** [`createSelectControl.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/createSelectControl.js) with `setOptions(options, value)` and a compact variant.

### Decision

The control wraps a native `<select>`. The native element gives the platform's own list on phones, type-ahead, and correct behaviour inside scrolling panels at no cost. A custom list is used only by the attribute picker and the palette picker, which need colour chips and search.

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `options` | `options` (JSON) | array of `[value, label]`, `{ value, label, disabled?, group? }` or plain strings | `[]` | Options with the same `group` are placed in an `<optgroup>` |
| `value` | `value` | string | first option | A value that is not among the options is kept and shown as a disabled option named by `select.unknown`, so that a saved value is never silently replaced |
| `placeholder` | `placeholder` | string | `''` | Shown when the value is empty |
| `compact` | `compact` | boolean | `false` | Sizes to its content. **Current** |

### Methods

| Method | Description |
| --- | --- |
| `setOptions(options, value?)` | Replaces the options, keeping the value when it is still present. **Current**, kept. |

### Behaviour

Values are strings in the element and are converted back to the option's original value (number, boolean) on commit, so a numeric enum stays numeric in the store.

### Keyboard and accessibility

Native. Role `combobox`, name from the label.

### Strings

`select.unknown`: `{value} (not available)`

### Example

```html
<helios-select label="Blending" options='[["alpha","Alpha"],["additive","Additive"]]'></helios-select>
```

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| controls-select-01 | Height 26 on desktop, 34 in touch mode. | Bounding box |
| controls-select-02 | Options `[1, 2, 4]` with a numeric stored value: choosing "4" writes the number 4, not the string. | Node test |
| controls-select-03 | A stored value absent from the options is shown and kept until the user chooses another. | Browser test |
| controls-select-04 | `setOptions` keeps the selection when the value is still present. | Node test |

---

## 8. `HeliosSlider`

`<helios-slider>` · extends `HeliosControl` · `HeliosSlider.js`

The track and thumb alone. Most settings use `HeliosValueControl` (section 10), which pairs this with a number field.

### Reference

- **Mockup:** `numberRange`, [`controls.js` 89 to 147](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L89-L147); styles at [`controls.css` 18 to 48](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css#L18-L48) and 88 to 93.

### Anatomy

```
   ●━━━━━━━━━━━━━━━━◉────────────────      host height 30px (the pointer target)
   └──── fill ─────┘thumb└── track ──┘     track 6px high, round ends
                                            thumb 16px circle, border 1px (22px in touch mode)
```

| Part | Class | Value |
| --- | --- | --- |
| track | `.helios-slider__track` | `--helios-ui-slider-track` (`#22262b`) |
| fill | `.helios-slider__fill` | `--helios-ui-slider-fill` (`#38bdf8`), from the start to the thumb |
| thumb | `.helios-slider__thumb` | 14% slider fill on the solid surface, with a 1px outline tinted by the fill |
| input | `.helios-slider__input` | a native `<input type="range">` that fills the host, transparent |

### Decision

The control is built on a native range input, as the mockup is. The native element supplies pointer capture, keyboard steps and the slider role in every engine. The visible track, fill and thumb sit behind the transparent input. The private property `--h-position` sets the fill and thumb position.

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `value` | `value` | number | `min` | |
| `min`, `max` | `min`, `max` | number | `0`, `1` | The ends of the track |
| `step` | `step` | number | `(max - min) / 200` | **Mockup** line 94 |
| `scale` | `scale` | `'linear'`, `'log'` | `'linear'` | `'log'` needs `min > 0`; otherwise it falls back to linear and warns once |
| `orientation` | `orientation` | `'horizontal'`, `'vertical'` | `'horizontal'` | |

### Behaviour

See [the numeric model](#16-the-numeric-model). Moving the thumb commits with `final: false`; releasing it commits finally.

### Keyboard and accessibility

| Key | Action |
| --- | --- |
| ArrowRight, ArrowUp | one step up |
| ArrowLeft, ArrowDown | one step down |
| Shift with an arrow | a fine step: one tenth of a step |
| PageUp, PageDown | ten steps |
| Home, End | `min`, `max` |

Role `slider` with `aria-valuemin`, `aria-valuemax`, `aria-valuenow`, and `aria-valuetext` set to `formatValue(value)`. The tooltip is the string `slider.hint`.

### Strings

`slider.hint`: `Use the arrow keys to adjust. Hold Shift for a fine step.`

### Extending

| Override point | Kind | Typical use |
| --- | --- | --- |
| `toPosition(value)`, `fromPosition(fraction)` | methods | a scale other than linear or logarithmic |
| `renderTrack()` | method | tick marks, a gradient, a histogram behind the track |

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| controls-slider-01 | Host is 30 pixels high; the track is 3 pixels; the thumb is 15 pixels, and 22 in touch mode. | Bounding box and computed style |
| controls-slider-02 | Dragging dispatches `input` while moving and one `change` on release. | Browser test with the mouse |
| controls-slider-03 | `aria-valuetext` equals the formatted value after every change. | Browser test |
| controls-slider-04 | The fill ends at the centre of the thumb at 0, 50 and 100 percent, within one pixel. | Bounding boxes |
| controls-slider-05 | `scale="log"` with `min="0.01"` and `max="100"`: the middle of the track gives 1. | Node test of `fromPosition(0.5)` |
| controls-slider-06 | `scale="log"` with `min="0"` behaves as linear and logs one warning. | Node test |

---

## 9. `HeliosNumberField`

`<helios-number-field>` · extends `HeliosControl` · `HeliosNumberField.js`

### Reference

- **Mockup:** `field('number', key, initial, options)`, [`controls.js` 65 to 87](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L65-L87). 53 by 29 pixels (34 high in touch mode), right aligned, tabular numbers, no spin buttons, padding `3px 4px`. Picture: "Semantic zoom exponent" in [`component-setting-marks`](reference/images/component-setting-marks.png).

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `value` | `value` | number | `0` | |
| `min`, `max` | `min`, `max` | number or empty | empty | Hard limits. A typed value outside them is clamped on commit. |
| `step` | `step` | number or `'any'` | `'any'` | The amount an arrow key changes the value. With `'any'` an arrow changes the last shown digit. |
| `integer` | `integer` | boolean | `false` | Rounds on commit. Set automatically when `step` is a whole number of 1 or more. **Mockup** line 95. |
| `unit` | `unit` | string | `''` | Shown after the number, for example `px` or `°`. Not part of the value. |
| `digits` | `digits` | number | `4` | Significant digits shown when not editing. Continuous fields use scientific notation for nonzero magnitudes below 0.001 or at least 1,000,000. Integer controls keep their digits. Focus shows the stored value. |

### Behaviour

1. Typing does not commit. Enter or leaving the field commits.
2. Text that `parseValue` cannot read restores the stored value and dispatches nothing. **Mockup** lines 74 to 79.
3. Escape while editing restores the value from before the edit.
4. While the field has focus it shows the full value; otherwise it shows `formatValue(value)`. What the field says is what it shows (see Keyboard and accessibility).
5. A committed value is rounded to 10 significant digits, which removes binary noise such as 0.30000000000000004. **Mockup** line 115.
6. The mouse wheel never changes the value. A panel scrolls under the pointer without changing a setting.

### Keyboard and accessibility

| Key | Action |
| --- | --- |
| ArrowUp, ArrowDown | one step, committed |
| Shift with ArrowUp or ArrowDown | one tenth of a step |
| PageUp, PageDown | ten steps |
| Enter | commit |
| Escape | cancel the edit |

ArrowLeft and ArrowRight move the caret and are never taken. **Mockup** line 130.

Role `spinbutton` with `aria-valuenow`, `aria-valuemin`, `aria-valuemax`. `inputmode="decimal"`, so phones show a numeric keypad.

The value a screen reader is given is the one on the screen:

1. `aria-valuetext` is exactly the text the field shows: the formatted value with its unit at rest ("0.1235", "12 px"), the full value with the focus ("0.123456789", "12"), and the text of the draft while one is typed. An empty field has none.
2. While a draft is typed, `aria-valuenow` is the number the draft parses to, and is absent while it does not parse; `aria-invalid="true"` marks a draft that is not a number, as before. After Enter, Escape or leaving the field all three are those of the committed value again.
3. The slider keeps its own text (`formatValue` with the unit, section 8): a slider shows no number of its own.

The same code serves the field of a value control and the two fields of an interval.

### Extending

`formatValue`, `parseValue` and `normalizeValue` from the family. See the `PercentField` example in section 1.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| controls-number-01 | Height 29 on desktop and 34 in touch mode; text is right aligned. | Bounding box and computed style |
| controls-number-02 | Typing "abc" then Enter restores the previous value and dispatches no `change`. | Browser test |
| controls-number-03 | Typing "0.6" then Enter commits 0.6 and the mark appears. | Port of `heliosweb-dev/tests/setting-marks.mjs` lines 52 to 53 |
| controls-number-04 | Escape during an edit restores the value. | Browser test |
| controls-number-05 | `0.1 + 0.2` committed through the field stores 0.3. | Node test of `normalizeValue` |
| controls-number-06 | A wheel event over a focused field does not change the value. | Browser test |
| controls-number-07 | A value above `max` typed and committed is clamped to `max`. | Browser test |
| controls-number-08 | `aria-valuetext` is the text the field shows: formatted at rest, in full with the focus, and after a step. | Browser test; in the platform's tree `tests/ui-a11y-platform-controls.spec.js` (`AXValueDescription`) |
| controls-number-09 | While a draft is typed the field says the draft: `aria-valuetext` is the text, `aria-valuenow` the number it parses to or absent, `aria-invalid` while it does not parse. After Enter, Escape and leaving it says its value again. | Browser test; in the platform's tree `tests/ui-a11y-platform-controls.spec.js` (`AXValueDescription`, `AXInvalid`) |

---

## 10. `HeliosValueControl`

`<helios-value-control>` · extends `HeliosControl` · `HeliosValueControl.js`

A slider and a number field for one value. This is the control behind most settings.

### Reference

- **Mockup:** `row()` pairs a number field with `numberRange`, [`controls.js` 386 to 413](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L386-L413); layout at [`controls.css` 1 to 17](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css#L1-L17). Picture: every numeric row of [`panel-scene-canvas`](reference/images/panel-scene-canvas.png).
- **Current:** [`createSliderRow.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/createSliderRow.js) (domain and recommended range), [`SuggestedSliderControls.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/SuggestedSliderControls.js) and [`LogSliderControls.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/LogSliderControls.js).

### Anatomy

```
┌──────────────────────────────────────┬─────────┐
│  ●━━━━━━━━━━━━◉─────────────────     │   1.25  │   grid: minmax(30px, 1fr) minmax(42px, 6.5em)
└──────────────────────────────────────┴─────────┘   gap 5px · tabular numbers
   .helios-value-control__slider          __field
```

The slider is a `HeliosSlider` and the field a `HeliosNumberField`. Their widths stay the same when the field switches to scientific notation. The value control owns the value; the two children are views of it and are never bound to a key themselves.

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `value` | `value` | number | `0` | |
| `min`, `max` | `min`, `max` | number or empty | empty | **Hard range.** The field cannot go outside it. |
| `softMin`, `softMax` | `soft-min`, `soft-max` | number or empty | `min`, `max` | **Soft range.** The ends of the slider. The field may go beyond them, up to the hard range. |
| `step` | `step` | number | `(softMax - softMin) / 200` | |
| `scale` | `scale` | `'linear'`, `'log'` | `'linear'` | |
| `unit`, `digits` | | | | Passed to the field |
| `slider` | `slider` | boolean | `true` | `false` hides the slider. It is also hidden when no finite soft range exists. **Mockup** line 92. |

### Behaviour

1. **Two ranges.** A setting such as node size is useful between 0.25 and 3 but valid up to 100. The slider covers the useful range and the field accepts the valid one. **Mockup:** `sliderMin`, `sliderMax` against `min`, `max`, lines 90 to 91. **Current:** `recommendedRange` against `domain`, [`createSliderRow.js` 46 to 59](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/createSliderRow.js#L46-L59).
2. When the value is outside the soft range the thumb rests at the nearer end, and the field shows the real value. Moving the thumb brings the value back into the soft range. **Mockup** line 108.
3. Dragging the slider updates the field on every `input`. Typing in the field moves the thumb on every keystroke that parses. Only the commit of either writes a final value.
4. With `integer`, a slider position is rounded to the nearest multiple of `step`. **Mockup** line 122.
5. The whole control is one setting: one `key`, one mark, one `change` per commit. The child events do not leave the control.

### Keyboard and accessibility

Two tab stops: the slider (role `slider`, name "{label} slider") and the field (role `spinbutton`, name "{label}"). Keys as in sections 8 and 9. A fine step with Shift works from either. **Mockup** lines 128 to 143.

The `hint` is one tooltip for the whole row, and the description (`aria-description`) of the part that takes the focus first: the slider, or the field when there is no slider. The other part has none, so that a screen reader that goes from the slider to the field of the same row does not hear the hint twice in a row. The host has no role and no description.

### Strings

`valueControl.sliderName`: `{label} slider`

### Example

```html
<helios-value-control label="Node size" min="0" max="100" soft-min="0.25" soft-max="3" step="0.01" value="1"></helios-value-control>
<helios-value-control key="behaviors.labels.fontSizeScale"></helios-value-control>
<helios-value-control label="Repulsion" scale="log" min="0.001" max="1000" value="1"></helios-value-control>
```

### Extending

| Override point | Kind | Typical use |
| --- | --- | --- |
| `createSlider()`, `createField()` | methods | a subclass of either child |
| `renderAccessory()` | method | a button after the field: a unit switch, a "fit to data" action |

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| controls-value-01 | In a 170 pixel wide column the field is at least 42 pixels wide and the slider at least 30. | Bounding boxes |
| controls-value-02 | `soft-max="3" max="100"`: typing 50 commits 50, the thumb is at the right end, and `aria-valuetext` of the slider is "50". | Browser test |
| controls-value-03 | One drag from 1 to 2 produces one `change` on the host and none from the children that reach a listener on the host's parent. | Browser test |
| controls-value-04 | With `step="1"` every committed value from a drag is a whole number. | Browser test |
| controls-value-05 | No finite soft range: the slider is absent and the control is a number field of full width. | DOM query |
| controls-value-06 | Shift with ArrowRight on the slider changes the value by `step / 10`; on an integer control by 1. | Browser test |
| controls-value-07 | The slider's accessible name is "{label} slider" and the field's is "{label}". | Role queries |
| controls-value-08 | The hint describes the part that takes the focus first, the slider, or the field when there is no slider, and no other part; the tooltip is one for the row. | Browser test |

---

## 11. `HeliosInterval`

`<helios-interval>` · extends `HeliosControl` · `HeliosInterval.js`

Two values that bound a range: a filter between a minimum and a maximum, or the output range of a mapping.

### Reference

- **Mockup:** `interval(key, initial, limits)`, [`controls.js` 149 to 224](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L149-L224); styles at [`controls.css` 9 and 49 to 60](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css#L49-L60). Used for a numeric filter rule ([`network-views.js` 307](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/network-views.js#L307)) and for the input domain and output range of a mapping, where the output range may be reversed ([`style-views.js` 109](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/style-views.js#L109)). Pictures: [`component-rule-builder`](reference/images/component-rule-builder.png), [`component-mapping-board`](reference/images/component-mapping-board.png).
- **Current:** [`TwoHandleRange.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/controls/TwoHandleRange.js), which also lets the user drag the span between the handles to move both.

### Anatomy

```
┌───────┬──────────────────────────────┬───────┐
│  2.0  │  ────◉━━━━━━━━━━━━━◉──────   │  12.0 │   grid: minmax(34px, 4em) minmax(20px, 1fr) minmax(34px, 4em)
└───────┴──────────────────────────────┴───────┘   gap 5px · track 30px high, line 6px, inset half a thumb at each end
 __min    __track (two thumbs, fill between)  __max
```

**Narrow.** The fields take their 4em before the track grows. A control narrower than `8em + 54px` (158 pixels at the font size of 13: two fields, two gaps of 5 pixels, and two thumbs of the touch size, 22 pixels each) would leave a track on which the two thumbs at the ends of the range touch; in a panel of a page zoomed to 200% (a control of 125 pixels) they lie on each other. Below that width the track takes a row of its own, as wide as the control, and the two fields stand in the row under it, at its two ends. **New**

```
┌──────────────────────────────────────────────┐
│  ◉━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━◉   │   __track: grid-column 1 / -1, row 1
├───────┬──────────────────────────────┬───────┤
│  2.0  │                              │  12.0 │   __min and __max: columns 1 and 3, row 2
└───────┴──────────────────────────────┴───────┘
```

1. The width that decides is the control's own, by a container query on the host (`@container helios-interval (max-width: calc(8em + 53.9px))`; `container: helios-interval / inline-size`), not the window's: a narrow column of a wide page gets the same layout. The threshold comes from the size of the fields (the `em` of the control), the gap and the thumb of the touch size; a query cannot read a custom property, so the 44 pixels of the two thumbs are written out.
2. A container takes no width from its content. The host therefore names the width it brings to a place that is sized by its content, `contain-intrinsic-inline-size: calc(8em + 30px)`: the width it had there before, two fields, the gaps and the least track of 20 pixels. That width is under the threshold, so there the track has its own row, 8em and 30 pixels wide, where it was 20 pixels wide between the fields.
3. Only the places change. The order of the parts in the document, which is the order of the Tab key (field "Minimum", the two thumbs, field "Maximum"), and every name are the same in both layouts, and so are the height of the track and the sizes of the thumbs.
4. A [compact histogram](09_data_and_charts.md#102-helioshistogram) uses the same axis as the rail. The highlighted range runs between vertical guides that meet the triangular thumbs. The fields align to opposite ends below the track and each takes at most 7.5em.
5. Drag across the histogram in either direction to set both ends. Drag close to a guide to adjust that end, or drag the filled rail to move the range. A tap moves the closer end. Escape cancels a drag. The thumbs and numeric fields remain keyboard accessible.

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `value` | `value` (JSON) | `[number, number]` | `[min, max]` | |
| `min`, `max`, `softMin`, `softMax`, `step`, `scale`, `unit`, `digits` | | | | As in the value control, for both ends. The interval also accepts signed square root (`sqrt`), signed square (`square`) and symmetric log (`symlog`) scales. |
| `histogram` | property only | `HeliosHistogram` | `null` | A compact chart with bins in the interval's scale. The chart occupies the portion of the track corresponding to its data extent. |
| `allowReverse` | `allow-reverse` | boolean | `false` | Lets the first value exceed the second. Needed for an inverted output range, such as large values drawn small. **Mockup** line 149. |
| `rangeDrag` | `range-drag` | boolean | `true` | Dragging the fill between the thumbs moves both. **Current** (`allowRangeDrag`). |
| `minKey`, `maxKey` | `min-key`, `max-key` | string | `''` | Two state keys, one per end. Used instead of `key` when the store keeps the ends apart. |

### Behaviour

1. **Order.** Without `allowReverse`, an end stops at the other end: the minimum cannot pass the maximum. The moving end is clamped; the other never moves. **Mockup** lines 159 to 162 and 174 to 179.
2. **Pointer on the track.** A press on the track, away from a thumb, takes the nearer thumb. When both thumbs are at the same place, a press at or to the left of them takes the first and a press to the right takes the second. The thumb follows the pointer until release. **Mockup** lines 186 to 215.
3. **Scrolling.** The track sets `touch-action: pan-y`, so a vertical swipe that starts on it scrolls the panel. **Mockup** `controls.css` 74.
4. **Cancel.** If the pointer is cancelled (the system takes the gesture), the value at that moment is committed. **Mockup** lines 216 to 219.
5. **One setting.** The control commits `[a, b]` as one value and has one mark. With `minKey` and `maxKey` it writes both keys in one `settings.transaction`, and its status is `changed` when either is.
6. The fill is drawn between the two positions whichever is larger.

### Keyboard and accessibility

Role `group` on the host, named by the label. Inside: field "Minimum", slider "Minimum slider", slider "Maximum slider", field "Maximum" (strings `interval.minimum`, `interval.maximum`). Each thumb is its own tab stop and takes the keys of section 8.

### Example

```html
<helios-interval label="Degree" min="0" max="120" step="1" value="[5, 40]"></helios-interval>
<helios-interval label="Size range" min="0" max="50" allow-reverse value="[12, 2]"></helios-interval>
```

### Extending

| Override point | Kind | Typical use |
| --- | --- | --- |
| `renderBackdrop()` | method | additional noninteractive decoration behind the track |
| `pickThumb(fraction)` | method | a different rule for which thumb a press takes |

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| controls-interval-01 | Dragging the minimum past the maximum stops it at the maximum; the maximum does not move. | Browser test |
| controls-interval-02 | With `allow-reverse`, the minimum passes the maximum and the committed value is `[12, 2]`. | Browser test |
| controls-interval-03 | A press on the track at 10 percent takes the first thumb; at 90 percent the second. With both thumbs at 50 percent, a press at 60 percent takes the second. | Browser test |
| controls-interval-04 | A vertical touch drag that starts on the track scrolls the panel body. | Browser test with touch emulation |
| controls-interval-05 | One drag commits one `change` with both values. With `min-key` and `max-key` both keys change in one store transaction (one notice to a prefix subscriber). | Browser test |
| controls-interval-06 | Dragging the fill moves both thumbs by the same amount and stops at the range ends without changing the span. | Browser test |
| controls-interval-07 | The four inner parts have the names in the table. | Role queries |
| controls-interval-08 | With the touch sizes, a control of 157 pixels at a font size of 13 has its track on a row of its own, as wide as the control, and the two fields under its two ends; at 158 pixels the three stand in one row. At 125 pixels (a panel at 200% zoom) the two thumbs at the ends of the range are 22 pixels wide and 81 pixels apart, where in one row they would overlap. The Tab key visits "Minimum", "Minimum slider", "Maximum slider", "Maximum" in both layouts; a press on the wide track and the arrow keys set the value. A control in a place sized by its content is `8em + 30px` wide, with its track on a row of its own. | Browser test with measured boxes |

---

## 12. `HeliosTextField`

`<helios-text-field>` and `<helios-search-field>` · extend `HeliosControl` · `HeliosTextField.js`, `HeliosSearchField.js`

### Reference

- **Mockup:** `field('text', ...)`, [`controls.js` 65 to 87](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.js#L65-L87); search inputs in [`data-table.js` 54](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/data-table.js#L54), [`mapping-board.js` 36](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/mapping-board.js#L36) and [`palette-picker.js` 39](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/palette-picker.js#L39). Base style at [`studio.css` 682 to 684](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L682-L684): full width, padding `3px 6px`, radius 4, minimum height 24 (34 in touch mode).

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `value` | `value` | string | `''` | |
| `placeholder` | `placeholder` | string | `''` | |
| `commitOn` | `commit-on` | `'change'`, `'input'` | `'change'` for a text field, `'input'` for a search field | Whether typing commits on each keystroke or on Enter and blur |
| `multiline` | `multiline` | boolean | `false` | Uses a `<textarea>` that grows to four lines |
| `pattern` | `pattern` | string | `''` | A regular expression the value must match; a value that does not match sets `aria-invalid` and is not committed |
| `spellcheck` | `spellcheck` | boolean | `false` | Names and expressions are not prose |

`HeliosSearchField` adds:

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `delay` | `delay` | number | `120` | Milliseconds to wait after the last keystroke before committing |
| `count` | `count` | string | `''` | A result count shown at the end of the field, for example "12 of 340" |

A search field has role `searchbox`, a search icon at the start, and a clear button (label `search.clear`) at the end when it is not empty. Escape clears a non-empty field; a second Escape is left for the surrounding surface.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| controls-text-01 | Typing does not dispatch `change` until Enter or blur. | Browser test |
| controls-text-02 | Search: typing "abc" quickly dispatches one `change` after the delay. | Browser test with a clock |
| controls-text-03 | Search: Escape clears the text and does not close an enclosing popover; a second Escape closes it. | Browser test inside a popover |
| controls-text-04 | A value that fails `pattern` sets `aria-invalid="true"` and is not written to the store. | Browser test |

---

## 13. `HeliosColorField`

`<helios-color-field>` · extends `HeliosControl` · `HeliosColorField.js`

### Reference

- **Mockup:** `field('color', key, initial)`: a native colour input, 42 by 21 pixels, border 1, radius 4, padding 1 ([`studio.css` 685](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L685)). Picture: "Background" in [`panel-scene-canvas`](reference/images/panel-scene-canvas.png).
- **Current:** a colour input beside an alpha number field, converting between hexadecimal text and arrays of four numbers from 0 to 1 ([`HeliosUI.js` 3632 to 3700](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/HeliosUI.js#L3632-L3700)).

### Anatomy

```
┌────────┐ ┌───────┐
│ ██████ │ │  0.80 │    swatch 42 × 21 · alpha field shown only with alpha
└────────┘ └───────┘    the swatch shows the colour over a checkerboard when alpha is below 1
```

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `value` | `value` | string or array | `'#000000'` | In the form `format` names |
| `format` | `format` | `'hex'`, `'rgb01'`, `'rgb255'` | `'hex'`, or `'rgb01'` when the bound entry's type is `array` | `'hex'` is `#rrggbb` or `#rrggbbaa`. `'rgb01'` is `[r, g, b]` or `[r, g, b, a]` with numbers from 0 to 1, which is what the engine's colour states hold. `'rgb255'` uses 0 to 255. |
| `alpha` | `alpha` | boolean | `false`, or `true` when the stored value has four components | Shows the alpha field |
| `swatches` | `swatches` (JSON) | array of colours | `[]` | Recent or suggested colours, shown in the popover |

### Behaviour

1. Pressing the swatch opens the platform's colour picker (a hidden native `<input type="color">`). The library does not draw a picker of its own.
2. While the picker is open, each change commits with `final: false`; closing it commits finally. The graph therefore previews the colour live.
3. The alpha field is a `HeliosNumberField` from 0 to 1 with step 0.01.
4. A value is compared with a tolerance of half a step of an 8-bit channel, so converting to hexadecimal and back does not mark a setting as changed.
5. Arrays are never shared: the control copies on read and on write.

### Keyboard and accessibility

The swatch is a button named "{label}, {hex}". Enter and Space open the picker. The `hint` is the description of the swatch (`descriptionTarget`); the opacity field after it does not repeat it.

### Extending

| Override point | Kind | Typical use |
| --- | --- | --- |
| `openPicker()` | method | a custom picker with an eyedropper or palettes |
| `toHex(value)`, `fromHex(text, alpha)` | methods | another colour model |

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| controls-color-01 | Swatch is 42 by 21 pixels. | Bounding box |
| controls-color-02 | Bound to an array entry (`behaviors.appearance.background`): the stored value stays an array of four numbers from 0 to 1 after a change. | Browser test |
| controls-color-03 | Reading a stored colour and writing it back unchanged leaves the status `default`. | Node test of `valuesEqual` |
| controls-color-04 | With alpha 0.5 the swatch shows a checkerboard under the colour. | Computed background |
| controls-color-05 | The stored array is not the same object as the control's `value`. | Node test |

---

## 14. `HeliosCheckList`

`<helios-check-list>` · extends `HeliosControl` · `HeliosCheckList.js`

Several independent choices: which columns a table shows, which attributes an export includes.

### Reference

- **Mockup:** check boxes are built by hand where needed: [`studio.js` 760](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L760), [`row-ends.js` 110](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/row-ends.js#L110), [`data-table.js` 55](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/data-table.js#L55). The library makes one control of them.

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `options` | `options` (JSON) | array of `{ value, label, hint?, disabled? }` | `[]` | |
| `value` | `value` (JSON) | array of the checked values, in option order | `[]` | |
| `min`, `max` | `min`, `max` | number | `0`, none | Fewest and most that may be checked. At the limit, the boxes that would break it are disabled. |
| `allLabel` | `all-label` | string | `''` | When set, a first row with that label checks or clears all. It shows a mixed state when some are checked. |

### Keyboard and accessibility

Role `group` named by the label. Each item is a native check box (role `checkbox`). The "all" box uses `aria-checked="mixed"`. Tab moves between items; Space toggles.

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| controls-checklist-01 | The value lists the checked values in option order, whatever order they were pressed in. | Node test |
| controls-checklist-02 | With `min="1"`, the last checked box is disabled. | Browser test |
| controls-checklist-03 | The "all" box is mixed with some checked, and pressing it checks all. | Browser test |

---

## 15. `HeliosVectorField`

`<helios-vector-field>` · extends `HeliosControl` · `HeliosVectorField.js`

Two to four numbers edited together: a position, a direction given by its components, an offset.

### Reference

- **Mockup:** the `x`, `y`, `z` fields under the light direction globe (`.light-axes`, [`controls.css` 90](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css#L90)), and the text "0, 0, 0" used for a position channel ([`style-views.js` 294](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/style-views.js#L294)). Picture: [`component-direction-globe`](reference/images/component-direction-globe.png).

### Anatomy

```
 x ┌──────┐  y ┌──────┐  z ┌──────┐
   │ 0.30 │    │ 0.65 │    │-0.70 │     each a HeliosNumberField with a one-letter caption
   └──────┘    └──────┘    └──────┘     equal widths, gap 5px
```

### Properties

| Property | Attribute | Type | Default | Description |
| --- | --- | --- | --- | --- |
| `value` | `value` (JSON) | array of numbers | zeros | |
| `size` | `size` | 2, 3 or 4 | the length of the value | |
| `labels` | `labels` (JSON) | array of strings | `['x','y','z','w']` | Captions |
| `min`, `max`, `step`, `digits` | | | | Applied to each component |
| `normalize` | `normalize` | boolean | `false` | Rescales to unit length on commit. A zero vector is replaced by the default. |

### Behaviour

1. Committing any component commits the whole array as one value.
2. Pasting text such as `0.3, 0.65, -0.7` or `0.3 0.65 -0.7` into any component fills all of them.
3. The array is copied on read and on write.

### Keyboard and accessibility

Role `group` named by the label. Each component is a spin button named "{label} {caption}".

### Checks

| # | Check | How to verify |
| --- | --- | --- |
| controls-vector-01 | Changing `y` dispatches one `change` whose value is the whole array. | Browser test |
| controls-vector-02 | Pasting "1, 2, 3" into the first field sets all three. | Browser test |
| controls-vector-03 | With `normalize`, committing `[3, 0, 4]` stores `[0.6, 0, 0.8]`. | Node test |
| controls-vector-04 | Bound to `behaviors.appearance.shadedLightDirection`, the direction globe and the vector field show the same value after either changes. | Browser test in the Scene view |

---

## 16. The numeric model

`src/ui/components/controls/numeric.js` holds the arithmetic that the slider, number field, value control, interval and vector field share. It has no DOM and is tested in Node.

| Function | Rule | Mockup lines |
| --- | --- | --- |
| `resolveRange({ min, max, softMin, softMax })` | soft range defaults to the hard range; a soft range with `max <= min` or a non-finite end means "no slider" | 90 to 92 |
| `defaultStep(softMin, softMax)` | `(softMax - softMin) / 200` | 94 |
| `isInteger(step)` | `Number.isInteger(step) && step >= 1` | 95 |
| `toPosition(value, range, scale)` | linear: `(v - min) / (max - min)`; log: `ln(v / min) / ln(max / min)`; clamped to 0 and 1 | 108 to 109 |
| `fromPosition(fraction, range, scale)` | the inverse; log: `min * (max / min) ^ fraction` | 120 to 121 |
| `snap(value, step, integer)` | integer: round to the nearest multiple of `step`; otherwise unchanged | 122 |
| `clean(value)` | `Number(value.toPrecision(10))` | 115 |
| `fineStep(value, sign, range, step, scale, integer)` | integer: 1; linear: `step / 10`; log: `max(abs(v), min) * expm1(ln(max / min) / 1000) / 10`; then clamp to the hard range | 128 to 141 |
| `clamp(value, min, max)` | either bound may be absent | 138 to 140 |

The logarithmic slider has 1000 positions (**Mockup** line 99). The library keeps that resolution, so one arrow key press moves by a factor of `(max / min) ^ (1 / 1000)`.

**Current** behaviour kept: `LogSliderControls` takes its range as exponents (`minExp`, `maxExp`, `stepExp`). The deprecated layer converts them: `min = 10 ^ minExp`, `max = 10 ^ maxExp` ([14_compatibility.md](14_compatibility.md)).

| # | Check | How to verify |
| --- | --- | --- |
| controls-numeric-01 | `fromPosition(toPosition(v))` returns `v` within `1e-9` relative error for linear and log ranges, over 1000 random values. | Node test |
| controls-numeric-02 | `fineStep` never leaves the hard range. | Node test at both ends |
| controls-numeric-03 | `snap(7.4, 5, true)` is 5 and `snap(7.6, 5, true)` is 10. | Node test |
| controls-numeric-04 | `resolveRange({ min: 0 })` reports no slider. | Node test |

---

## 17. Checks every control passes

One test file, `tests/ui-controls-contract.spec.js`, runs these against every class that extends `HeliosControl`, including the editors of [10_editors.md](10_editors.md) and any control a plugin registers in the gallery. A new control passes them before it is reviewed.

| # | Check |
| --- | --- |
| controls-all-01 | It has a role and an accessible name when `label` is set. |
| controls-all-02 | Assigning `value` from code dispatches neither `input` nor `change`. |
| controls-all-03 | A user change dispatches `change` exactly once per commit, with `detail.value` equal to `element.value`. |
| controls-all-04 | `disabled` blocks pointer and keyboard changes and removes every part from the tab order. |
| controls-all-05 | Bound to a `MemorySettings` key: a user change writes the key; a store change updates the control; `reset()` restores the default; `data-state` follows. |
| controls-all-06 | It can be operated with the keyboard alone (each control's gallery entry declares the keys to try). |
| controls-all-07 | Its style sheet passes the source rules: tokens only, class selectors only. |
| controls-all-08 | Removing it from the document and adding it again leaves it working, with no duplicate listeners (one `change` per commit). |
| controls-all-09 | It works inside a shadow root. |
| controls-all-10 | In touch mode its pointer target is at least 36 pixels in the direction of the layout. |
| controls-all-11 | The stored value is never the same object as the control's `value` when the value is an array or object. |
| controls-all-12 | The hint a control shows as its tooltip is its description too. In every state of its gallery entry, with a hint set: at each tab stop where the tooltip shows the hint, the hint is in the description of that stop, of a group around it, or of an earlier stop of the same control; two stops in a row do not both carry it; and one stop at least does. |

---

## 18. Tests to port

| Existing test | What it covers | Becomes |
| --- | --- | --- |
| `heliosweb-dev/tests/setting-marks.mjs` | select, switch and number field changing a value; marks | controls-number-03, and the mark checks in [04_settings.md](04_settings.md) |
| `heliosweb-dev/tests/dimension-tool.mjs` | a control following a change made in the toolbar; `aria-busy` | controls-modeswitch-05 |
| `heliosweb-dev/tests/mapping-layers.mjs` (lines 20 to 100) | radio group by name; mode switch settling | controls-segmented-02, controls-modeswitch-03 |
| `heliosweb-dev/tests/light-direction.mjs` (lines 27 and 156: the spin buttons "Light X", "Light Y", "Light Z" and "Orbit axis X" to "Z") | vector components following the globe | controls-vector-04 |
| `helios-web/tests/logSliderControls.test.js`, `toggleControl.test.js`, `segmentedToggleControl.test.js`, `attribute-ranges.test.js`, `ui-attributes.test.js`, `ui-binding-events.test.js` | exponent ranges, toggle and two-option group behaviour, domain against recommended range, binding events | controls-numeric-*, controls-switch-02, controls-modeswitch-06, controls-value-02, controls-base-02 to 05. The old factories keep these tests unchanged through the deprecated layer. |

---

## 19. Open questions

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | The mockup's switch has no On or Off text; the current one has. | No text by default; `on-label` and `off-label` bring it back. The deprecated `createToggleControl` keeps its text. |
| 2 | The current slider row formats numbers with a precision that depends on magnitude (`formatNumber`). The mockup shows what was typed. | Use `digits` (4 significant digits when not editing) and show the full value while editing. |
| 3 | Should the mouse wheel change a focused number field, as native inputs do in some browsers? | No. It causes accidental changes while scrolling a panel. |
