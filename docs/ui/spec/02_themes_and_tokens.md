# Themes and tokens

This file defines every design token of the Helios UI, the values of the built-in themes, and the API a host uses to change or add a theme. Components never contain a colour, a font or a size that is not a token ([architecture 5.3](01_architecture.md#53-selector-rules)), so this file is the single place where the look of the interface is decided.

Read [00_conventions.md](00_conventions.md) and [01_architecture.md](01_architecture.md) first.

- **Mockup:** values come from `heliosweb-dev` at `f7f29cd`, files [`studio.css`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.css#L1-L52), [`instruments.css`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/instruments.css#L1-L30), [`dock-surfaces.css`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/dock-surfaces.css#L28-L70), [`controls.css`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css) and [`panel-surface.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/panel-surface.js). Measured values are in [`reference/metrics.json`](reference/metrics.json) and [`reference/tokens.json`](reference/tokens.json).
- **Current:** [`src/ui/style/defaultStyles.js`](https://github.com/filipinascimento/helios-web/blob/489f14a/src/ui/style/defaultStyles.js#L16-L87) declares 38 `--helios-ui-*` tokens and two themes, `dark` and `light`.
- **Pictures:** [`shell-default`](reference/images/shell-default.png) (glass), [`shell-solid-surface`](reference/images/shell-solid-surface.png) (solid), [`component-setting-marks`](reference/images/component-setting-marks.png).

## Contents

1. [What the mockup tells us](#1-what-the-mockup-tells-us)
2. [How tokens are organised](#2-how-tokens-are-organised)
3. [Semantic tokens](#3-semantic-tokens)
4. [Scale tokens](#4-scale-tokens)
5. [Component tokens](#5-component-tokens)
6. [Built-in themes](#6-built-in-themes)
7. [Surface material](#7-surface-material)
8. [Density and touch](#8-density-and-touch)
9. [Theme API](#9-theme-api)
10. [The theme and the canvas](#10-the-theme-and-the-canvas)
11. [Old names](#11-old-names)
12. [Folding the mockup's colours into tokens](#12-folding-the-mockups-colours-into-tokens)
13. [Files](#13-files)
14. [Checks](#14-checks)
15. [Open questions](#15-open-questions)

---

## 1. What the mockup tells us

| Fact | Value | Source |
| --- | --- | --- |
| Custom properties declared | 25, of which 8 are colours and 17 are sizes or layout values | `reference/tokens.json` |
| Distinct colour expressions written in CSS | 246, used 277 times | counted over the mockup's `*.css` |
| Theme | one, dark | `color-scheme: dark` at `studio.css` line 2 |
| Font | `13px/1.45 -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif`; headings `system-ui, sans-serif` | `studio.css` lines 6 to 10 and 769 |
| Panel material | `rgb(12 14 18 / 0.72)` with `blur(14px)`, or solid `#151b23` | `dock-surfaces.css` lines 30 to 40 |
| Focus | `2px solid` in the active colour, offset 2 pixels | `studio.css` lines 34 to 37 |
| Disabled | opacity 0.45 | `studio.css` lines 46 to 48 |
| Motion | one transition, 130 ms, only under `prefers-reduced-motion: no-preference` | `controls.css` lines 110 to 111 |
| Touch sizes | target 36 pixels, field 34 pixels | `instruments.css` line 7 |

The glass material of the mockup is the same value as the current library's dark panel (`--helios-ui-bg: rgba(12, 14, 18, 0.72)` and `--helios-ui-blur: 14px`). The mockup was built to match it, so the dark theme changes little at the level of surfaces.

The 246 colour literals are the main work. Almost every one is used once. The library does not carry them over. Section 12 gives the rule that folds them into the tokens of sections 3 to 5.

---

## 2. How tokens are organised

Three tiers. A lower tier never refers to a higher one.

| Tier | Purpose | Set by | Listed in |
| --- | --- | --- | --- |
| Semantic | Colours and type with a meaning: background, text, accent | the theme | section 3 |
| Scale | Sizes, spacing, radius, shadow, motion, stacking | the theme, the density and the layout mode | section 4 |
| Component | One part of one component. Each defaults to a semantic or scale token. | nobody by default; a host overrides one to change one component | section 5 and each component's specification |

Rules:

1. Every token starts with `--helios-ui-`.
2. A component's style sheet reads component tokens and scale tokens. It reads a semantic token directly only when no component token exists for that part.
3. A component token is declared with a fallback at the point of use, not in the theme: `background: var(--helios-ui-slider-track, var(--helios-ui-control-border))`. A theme therefore needs only tiers one and two, and a host that sets `--helios-ui-slider-track` on any ancestor wins.
4. Tokens are declared on the theme scope: the workspace root, a `<helios-scope>`, or any element with `data-helios-theme`. They inherit, so a component inside a shadow root receives them.
5. No token holds a shorthand that mixes kinds. `--helios-ui-border` is a colour. A border is written `1px solid var(--helios-ui-border)`.
6. A derived colour is computed in the theme sheet with `color-mix(in srgb, ...)`, never in a component. A host that changes `--helios-ui-accent` gets hover, active and soft variants for free.

```css
/* theme/base.styles.js: the same for every theme */
:where(.helios-ui, [data-helios-theme]) {
  --helios-ui-accent-hover: color-mix(in srgb, var(--helios-ui-accent) 88%, var(--helios-ui-mix-toward));
  --helios-ui-accent-active: color-mix(in srgb, var(--helios-ui-accent) 78%, var(--helios-ui-mix-toward));
  --helios-ui-accent-soft: color-mix(in srgb, var(--helios-ui-accent) 18%, transparent);
  --helios-ui-active-soft: color-mix(in srgb, var(--helios-ui-active) 25%, transparent);
  --helios-ui-hover: color-mix(in srgb, var(--helios-ui-fg) 5%, transparent);
  --helios-ui-pressed: color-mix(in srgb, var(--helios-ui-fg) 10%, transparent);
  font: var(--helios-ui-font-weight) var(--helios-ui-font-size) / var(--helios-ui-line-height) var(--helios-ui-font);
  color: var(--helios-ui-fg);
  color-scheme: var(--helios-ui-scheme);
}
```

`--helios-ui-mix-toward` is `black` in a dark theme and `white` in a light one, so that hover always moves away from the surface.

---

## 3. Semantic tokens

"Dark" is the mockup's value. "Light" is the first draft that decision D9 asks for. "High contrast" is a dark theme whose pairs all meet the stricter ratios of section 14. A dash means the value is derived by the base sheet of section 2.

### 3.1 Surfaces

| Token | Meaning | Dark | Light | High contrast | Mockup source |
| --- | --- | --- | --- | --- | --- |
| `--helios-ui-scheme` | value of `color-scheme` | `dark` | `light` | `dark` | `studio.css` 2 |
| `--helios-ui-bg` | glass surface: panels, toolbar, rail, menus | `rgb(12 14 18 / 0.72)` | `rgb(247 247 249 / 0.94)` | `#000000` | `dock-surfaces.css` 31 |
| `--helios-ui-bg-solid` | solid surface | `#151b23` | `#f7f7f9` | `#000000` | `--surface`, `instruments.css` 3 |
| `--helios-ui-bg-raised` | a surface above a surface: menu, popover, tooltip | `#1d2631` | `#ffffff` | `#0d0d0d` | `.module-head`, `instruments.css` 21 |
| `--helios-ui-header-bg` | tint over the panel surface in its header | `rgb(151 170 186 / 0.08)` | `rgb(31 35 40 / 0.04)` | `#1a1a1a` | measured, panel header |
| `--helios-ui-chrome` | frame around the canvas: canvas toolbar corner, workspace switch | `#151d27` | `#eef0f4` | `#000000` | `--chrome` |
| `--helios-ui-scrim` | behind a dialog or drawer | `rgb(13 18 23 / 0.56)` | `rgb(31 35 40 / 0.32)` | `rgb(0 0 0 / 0.8)` | `studio.css` 377 (`#0d12178f`) |
| `--helios-ui-mix-toward` | direction of hover and pressed mixes | `black` | `white` | `black` | new |

### 3.2 Text

| Token | Meaning | Dark | Light | High contrast | Mockup source |
| --- | --- | --- | --- | --- | --- |
| `--helios-ui-fg` | text | `#e4e9e9` | `#1f2328` | `#ffffff` | `studio.css` 11 |
| `--helios-ui-fg-strong` | headings, selected items, values being edited | `#eaf6ff` | `#0d1117` | `#ffffff` | `--bright` |
| `--helios-ui-label` | setting labels | `#c5cfcf` | `#30363d` | `#ffffff` | measured, setting label |
| `--helios-ui-muted` | secondary text, idle icons | `#a6b3be` | `#5b6471` | `#d0d7de` | `--muted` |
| `--helios-ui-text-outline` | halo of text drawn over the graph | `rgb(5 7 10 / 0.8)` | `rgb(255 255 255 / 0.88)` | `#000000` | current token |

### 3.3 Lines

| Token | Meaning | Dark | Light | High contrast | Mockup source |
| --- | --- | --- | --- | --- | --- |
| `--helios-ui-border` | separators, dock seams, group rules | `#303b48` | `#d5d9e0` | `#8b949e` | `--rule` |
| `--helios-ui-border-strong` | frame of a floating window, a focused panel, chrome | `#425365` | `#b4bbc6` | `#c9d1d9` | `--chrome-line` |
| `--helios-ui-control-border` | outline of an input | `#374452` | `#768090` | `#c9d1d9` | measured, number field |

### 3.4 Emphasis

The mockup uses two emphasis colours with different jobs. The library keeps both.

| Token | Meaning | Dark | Light | High contrast | Mockup source |
| --- | --- | --- | --- | --- | --- |
| `--helios-ui-accent` | things the user can choose: links, the primary button, the slider thumb | `#a7baff` | `#3f5fa8` | `#9db4ff` | `--accent`, `instruments.css` 4 |
| `--helios-ui-accent-contrast` | text on the accent | `#0b1020` | `#ffffff` | `#000000` | new for dark; see note |
| `--helios-ui-accent-hover`, `-active`, `-soft` | derived | | | | section 2 |
| `--helios-ui-active` | things that are on now: selected tab, current panel, a switch that is on, the focus ring, a running layout | `#7de6dc` | `#0d6b64` | `#7df9ec` | `--cyan` |
| `--helios-ui-active-contrast` | text on the active colour | `#04211e` | `#ffffff` | `#000000` | new |
| `--helios-ui-active-soft` | derived: halo of the mark, a drop target fill | | | | `controls.css` 203 |
| `--helios-ui-focus-ring` | colour of the focus outline | `var(--helios-ui-active)` | `var(--helios-ui-accent)` | `#ffffff` | `studio.css` 36 |
| `--helios-ui-selected-bg` | fill of a selected tab or segment | `#30434f` | `#dfe6f3` | `#ffffff` | measured, selected tab |
| `--helios-ui-selected-fg` | text of a selected tab or segment | `#effcfa` | `#16233f` | `#000000` | measured |
| `--helios-ui-selected-border` | outline of a selected tab or segment | `#607d87` | `#3f5fa8` | `#ffffff` | measured |

Note on `accent-contrast`: the current dark theme sets it to white, which was readable on the old accent `#38bdf8` only for large text. On the mockup's lighter accent `#a7baff` white has a ratio of 1.9. The dark value therefore becomes a dark ink (ratio 10.0).

### 3.5 Controls

| Token | Meaning | Dark | Light | High contrast | Mockup source |
| --- | --- | --- | --- | --- | --- |
| `--helios-ui-control-bg` | fill of a field, select or segmented control | `#101720` | `#ffffff` | `#000000` | measured, number field |
| `--helios-ui-control-bg-hover` | the same, hovered | `#16202b` | `#f1f3f6` | `#1a1a1a` | derived from the mockup's hover |
| `--helios-ui-control-fg` | text inside a field | `#edf5fb` | `#1f2328` | `#ffffff` | measured |
| `--helios-ui-track` | empty part of a slider or switch track | `#364451` | `#c4cad4` | `#8b949e` | `--slider-track`, `instruments.css` |
| `--helios-ui-fill` | filled part of a slider | `#83eee1` | `#3f5fa8` | `#7df9ec` | `--slider-fill`, `instruments.css` |
| `--helios-ui-hover`, `--helios-ui-pressed` | derived: wash over a transparent button | | | | `studio.css` 43 to 45 (`#ffffff0b`) |
| `--helios-ui-disabled-opacity` | opacity of a disabled control | `0.45` | `0.45` | `0.6` | `studio.css` 46 to 48 |

### 3.6 Status

| Token | Meaning | Dark | Light | High contrast | Source |
| --- | --- | --- | --- | --- | --- |
| `--helios-ui-mark` | the dot of a changed setting | `#c3d2db` | `#5b6471` | `#ffffff` | `controls.css` 193 to 197 |
| `--helios-ui-danger` | destructive actions, errors | `#ff7b72` | `#b42318` | `#ff8a80` | current token, lightened for dark |
| `--helios-ui-status-success` | done, running layout | `#87c3aa` | `#116d33` | `#6ee7a0` | `controls.css` 68 |
| `--helios-ui-status-running` | in progress, idle layout that can continue | `#d7b67e` | `#9a4607` | `#ffd27a` | `controls.css` 69 |
| `--helios-ui-status-error` | failed | `var(--helios-ui-danger)` | same | same | current token |
| `--helios-ui-status-info` | neutral notice | `#66b9e3` | `#0b6a85` | `#9bd8ff` | mockup's most used blue |

### 3.7 Type

| Token | Meaning | All themes | Mockup source |
| --- | --- | --- | --- |
| `--helios-ui-font` | family | `-apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif` | `studio.css` 6 to 10 |
| `--helios-ui-font-mono` | family for numbers in tables and code | `ui-monospace, 'SF Mono', Menlo, Consolas, monospace` | new |
| `--helios-ui-font-size` | body | `13px` | `studio.css` 7 |
| `--helios-ui-font-size-small` | tabs, group labels, tool letters | `12px` | measured |
| `--helios-ui-font-size-tiny` | mode switch, tool letters | `11px` | measured |
| `--helios-ui-font-size-title` | panel title | `14px` | `instruments.css` 23 |
| `--helios-ui-line-height` | body | `1.45` | `studio.css` 7 |
| `--helios-ui-font-weight` | body | `400` | |
| `--helios-ui-font-weight-label` | setting labels | `440` | measured |
| `--helios-ui-font-weight-title` | panel title | `580` | `instruments.css` 23 |
| `--helios-ui-font-weight-group` | group labels | `670` | measured |

The mockup's body size is 13 pixels; the current library's is 12. The new default is 13. The in-between weights (440, 580, 670) apply where the system font is variable and round to the nearest available weight elsewhere.

---

## 4. Scale tokens

### 4.1 Space and shape

| Token | Value | Use | Mockup source |
| --- | --- | --- | --- |
| `--helios-ui-gap` | `8px` | default gap between siblings | current token |
| `--helios-ui-gap-small` | `4px` | inside a control | measured, tab gap |
| `--helios-ui-gap-row` | `14px` | between a label and its control | `controls.css` 180 |
| `--helios-ui-pad-panel` | `5px 11px 8px 13px` | panel body | measured; `dock-surfaces.css` 13 to 16 |
| `--helios-ui-pad-header` | `3px 5px 3px 7px` | panel header | measured |
| `--helios-ui-pad-group` | `8px 1px` | setting group | measured |
| `--helios-ui-pad-control` | `3px 6px` | field, select, tab | measured |
| `--helios-ui-radius` | `6px` | windows, menus, dialogs | `instruments.css` 19 |
| `--helios-ui-radius-control` | `4px` | fields, buttons, tabs | measured |
| `--helios-ui-radius-pill` | `999px` | switch, mode switch | measured (12 and 20 pixels on 20 and 27 pixel tracks) |
| `--helios-ui-border-width` | `1px` | every border | |
| `--helios-ui-focus-width` | `2px` | focus outline | `studio.css` 36 |
| `--helios-ui-focus-offset` | `2px` | focus outline offset; `-3px` inside a tab bar | `studio.css` 37, `adaptive-tabs.css` 6 |

The current library's `--helios-ui-radius` is 12 pixels. The mockup uses 6 for frames and 4 for controls, and docked panels have no radius at all. The new values follow the mockup.

### 4.2 Sizes

"Desktop" applies with a fine pointer. "Touch" applies when the layout mode sets `data-touch`, or under `(pointer: coarse)` when no workspace is present ([architecture 12](01_architecture.md#12-layout-mode)).

| Token | Desktop | Touch | Use | Mockup source |
| --- | --- | --- | --- | --- |
| `--helios-ui-control-height` | `26px` | `34px` | select, text field | measured: 26 and 34 |
| `--helios-ui-field-height` | `29px` | `34px` | number field | measured: 29 and 34 |
| `--helios-ui-row-height` | `32px` | `36px` | setting row | measured: 32 and 36 |
| `--helios-ui-tab-height` | `29px` | `36px` | panel tab | measured: 29 and 36 |
| `--helios-ui-tool-size` | `35px` | `39px` | canvas tool button | measured: 35 and 39 |
| `--helios-ui-tool-corner` | `40px` | `43px` | canvas toolbar corner; the thickness of the two bars | `--tool-size`: 40 and 43 |
| `--helios-ui-icon-size` | `18px` | `18px` | icon in a button | `studio.css` 49 to 51 |
| `--helios-ui-icon-size-rail` | `21px` | `21px` | icon in the rail | `instruments.css` 15 |
| `--helios-ui-touch-target` | `36px` | `36px` | smallest touch target | `--touch-target` |
| `--helios-ui-touch-field` | `34px` | `34px` | smallest touch field | `--touch-field` |
| `--helios-ui-label-col` | `minmax(90px, 0.88fr)` | same | the label track of a setting row; 113 pixels in a 322 pixel panel ([04_settings.md](04_settings.md#7-the-label-column)) | `studio.css` 680 (current token is a fixed 140 pixels) |
| `--helios-ui-control-col` | `minmax(0, 1.3fr)` | same | the control track of a setting row | `studio.css` 680 |
| `--helios-ui-panel-width` | `322px` | full width | side dock panel | measured |
| `--helios-ui-panel-width-wide` | `390px` | full width | Mapping panel | mockup panel table |
| `--helios-ui-panel-min-height` | `86px` | | docked panel | `dock-surfaces.css` 84 |
| `--helios-ui-rail-width` | `68px` | | collapsed rail | measured |
| `--helios-ui-rail-width-expanded` | `173px` | | expanded rail | measured |
| `--helios-ui-strip-height` | | `47px` | phone navigation strip | measured |
| `--helios-ui-column-min` | `285px` | | narrowest column in a row dock | `--column-min`, `horizontal-panels.css` |
| `--helios-ui-row-max-fraction` | `0.5` | | largest share of the height a row dock may take; `0.36` when both row docks are in use | `studio.css`, `--row-max-fraction` |

### 4.3 Depth

| Token | Dark | Light | Use | Mockup source |
| --- | --- | --- | --- | --- |
| `--helios-ui-blur` | `14px` | `14px` | backdrop blur of glass | `dock-surfaces.css` 32 |
| `--helios-ui-surface-opacity` | `0.72` | `0.94` | opacity of glass; `--helios-ui-bg` is built from it | `dock-surfaces.css` 31 |
| `--helios-ui-surface-opacity-min` | `0.9` | `0.94` | lowest opacity of glass over a canvas of the opposite scheme (section 7, rule 9) | new |
| `--helios-ui-shadow` | `0 10px 48px rgb(0 0 0 / 0.4)` | `0 12px 30px rgb(31 35 40 / 0.12)` | floating window | `studio.css` 334 |
| `--helios-ui-shadow-raised` | `0 20px 75px rgb(0 0 0 / 0.47)` | `0 20px 60px rgb(31 35 40 / 0.18)` | dialog | `studio.css` 374 |
| `--helios-ui-shadow-drag` | `0 14px 40px rgb(0 0 0 / 0.6)` | `0 14px 40px rgb(31 35 40 / 0.25)` | panel being dragged | `instruments.css` 64 |
| `--helios-ui-shadow-menu` | `0 6px 18px rgb(0 0 0 / 0.53)` | `0 6px 18px rgb(31 35 40 / 0.16)` | menu, popover | `studio.css` 548 (the rail when it floats in the narrow layout) |

The high-contrast theme sets every shadow to `none` and draws a `--helios-ui-border-strong` frame instead.

### 4.4 Motion

| Token | Value | Use |
| --- | --- | --- |
| `--helios-ui-motion-fast` | `130ms` | thumb of a switch, hover washes |
| `--helios-ui-motion` | `180ms` | opening a menu, a disclosure, the sheet settling |
| `--helios-ui-ease` | `ease-out` | all transitions |

A transition is written only inside `@media (prefers-reduced-motion: no-preference)`. With reduced motion every change is immediate. The mockup has one transition (the mode switch, [`controls.css` 110 to 111](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/controls.css#L110-L111)); the library adds no animation beyond the uses in this table.

### 4.5 Stacking

The mockup's `z-index` values run from -1 to 100 with no scheme. The library uses named layers inside the workspace's own stacking context, so a host page is never affected ([architecture 9](01_architecture.md#9-overlay-layer)).

| Token | Value | Layer |
| --- | --- | --- |
| `--helios-ui-z` | `50` | the workspace root over the canvas (current token, kept) |
| `--helios-ui-z-dock` | `1` | docked panels |
| `--helios-ui-z-toolbar` | `2` | canvas toolbar |
| `--helios-ui-z-rail` | `3` | navigation rail and strip |
| `--helios-ui-z-window` | `4` | floating windows; the window manager orders windows inside this layer |
| `--helios-ui-z-sheet` | `5` | phone sheet |
| `--helios-ui-z-guide` | `6` | drag guides and the panel being dragged |
| `--helios-ui-z-popover` | `7` | menus, popovers, drawers |
| `--helios-ui-z-tooltip` | `8` | tooltips |
| `--helios-ui-z-notice` | `9` | notices |

The order follows the mockup: the canvas toolbar is at 2, the rail at 3, floating windows at 50, a panel being dragged at 70, the dock guide at 80 and the tab tooltip at 90 (`studio.css` 331, 507 and 719; `instruments.css` 50 and 64; `adaptive-tabs.css` 8).

Dialogs use the browser's top layer and need no token.

---

## 5. Component tokens

Each component's specification lists its own tokens under "Tokens". This table is the index, with the default each falls back to, so that the names are fixed in one place.

| Token | Default | Component | Specification |
| --- | --- | --- | --- |
| `--helios-ui-slider-track` | `--helios-ui-track` | slider, value control, interval | [03](03_controls.md) |
| `--helios-ui-slider-fill` | `--helios-ui-fill` | same | 03 |
| `--helios-ui-slider-thumb` | `--helios-ui-fg-strong` | same | 03 |
| `--helios-ui-slider-track-h` | `4px` | same | 03 |
| `--helios-ui-range2-thumb`, `--helios-ui-range2-marker-w` | kept as aliases of the interval's tokens | interval | 03 |
| `--helios-ui-switch-width`, `--helios-ui-switch-height` | `35px`, `20px` | switch | 03 |
| `--helios-ui-switch-bg` | `#252d30` in dark; `--helios-ui-track` elsewhere | switch | 03 |
| `--helios-ui-switch-border` | `#5a6769` in dark; `--helios-ui-control-border` elsewhere | switch | 03 |
| `--helios-ui-mode-switch-width`, `-height` | `72px`, `27px` | mode switch | 03 |
| `--helios-ui-swatch-width`, `-height` | `42px`, `21px` | colour field | 03 |
| `--helios-ui-mark-size` | `7px` | setting mark | [04](04_settings.md) |
| `--helios-ui-rule-keyword-width` | `56px` | rule builder (current token, kept) | [09](09_data_and_charts.md) |
| `--helios-ui-panel-header-height` | `36px` | panel header with one line | [05](05_panels.md) |
| `--helios-ui-tab-bg`, `-fg`, `-border` | `--helios-ui-selected-*` for the selected tab; transparent otherwise | tab bar | 05 |
| `--helios-ui-scroll-hint-scrim`, `-chip`, `-ink` | mixes of `--helios-ui-bg-solid` and `--helios-ui-fg` | scroll area | 05 |
| `--helios-ui-window-border` | `--helios-ui-border-strong` | window | [06](06_windows_and_overlays.md) |
| `--helios-ui-window-min-height`, `--helios-ui-window-edge-gap` | `160px`, `8px` | window: least height kept in view, and the gap to the bottom edge | 06 |
| `--helios-ui-sheet-grip` | `--helios-ui-muted`; `--helios-ui-active` when hovered or dragged | sheet | 06 |
| `--helios-ui-sheet-half`, `--helios-ui-sheet-tall` | `46dvh`, `76dvh` | sheet: the fitted limit and the tall height | 06 |
| `--helios-ui-dialog-radius`, `--helios-ui-dialog-width` | `12px`, `min(390px, 94vw)` | dialog | 06 |
| `--helios-ui-backdrop` | `rgb(13 18 23 / 0.56)` in dark; `rgb(31 35 40 / 0.35)` in light | dialog backdrop | 06 |
| `--helios-ui-menu-radius` | `7px` | menu, popover, drawer | 06 |
| `--helios-ui-tooltip-bg`, `--helios-ui-tooltip-delay` | `#202d3a` in dark and `--helios-ui-chrome` elsewhere; `500ms` | tooltip | 06 |
| `--helios-ui-dock-fill` | `--helios-ui-bg-solid` (current token, kept) | dock | [07](07_docks_and_arrangement.md) |
| `--helios-ui-left-dock-width`, `--helios-ui-right-dock-width` | set by the dock as it is resized (current tokens, kept) | dock | 07 |
| `--helios-ui-guide-border`, `--helios-ui-guide-fill` | `--helios-ui-active`, `--helios-ui-active-soft` | dock guide | 07 |
| `--helios-ui-rail-current-bg` | `#202c38` in dark; `--helios-ui-selected-bg` elsewhere | navigation rail | [08](08_bars_and_tools.md) |
| `--helios-ui-rail-font-size` | `10px` collapsed; `--helios-ui-font-size` expanded | navigation rail | 08 |
| `--helios-ui-table-row-height`, `--helios-ui-table-head-height` | `28px`, `31px` (`data-table.js` 5 to 6; the virtual scroll reads these two as numbers) | data table | 09 |
| `--helios-ui-table-head-bg`, `--helios-ui-table-selected-bg`, `--helios-ui-table-hover` | `--helios-ui-header-bg`, `--helios-ui-selected-bg`, `--helios-ui-hover` | data table | 09 |
| `--helios-ui-chart-ink`, `--helios-ui-chart-ink-2`, `--helios-ui-chart-grid` | `--helios-ui-status-info`, `--helios-ui-status-running`, `--helios-ui-border` | charts: first series, second series (dashed), axes | 09 |
| `--helios-ui-trace` | `#e2ac80` in dark; `--helios-ui-status-running` elsewhere | the line of a trace (the layout temperature) | 09 |
| `--helios-ui-field-1` to `--helios-ui-field-7` | `#78b7df`, `#eba67d`, `#82c7aa`, `#b1a0d1`, `#df91a4`, `#cabf76`, `#85b9ae` in dark; darker counterparts in light, listed with the theme | the palette that gives each attribute name its colour (`fields.js` line 1) | 09 |
| `--helios-ui-socket`, `--helios-ui-cable-color` | `#74828d`; set per cable by the board (`#ba9d84` for a channel without a colour) | mapping board | [10](10_editors.md) |
| `--helios-ui-channel-color`, `-size`, `-shape`, `-decoration`, `-outline`, `-outline-color`, `-position`, `-opacity`, `-weight`, `-style` | `#79bbdd`, `#dcab78`, `#a8bd88`, `#acb38c`, `#e08fb4`, `#b196d0`, `#5fc9bd`, `#99b5b1`, `#d4ab90`, `#b6b189` in dark (`mapping-board.js` 5 to 17); darker counterparts in light, listed with the theme | the colour of a visual channel: its cable and both connectors | [10](10_editors.md#4-heliosmappingboard) |
| `--helios-ui-globe-fill`, `--helios-ui-globe-rim`, `--helios-ui-globe-grid`, `--helios-ui-globe-light` | `#27384c` at 62%, `#8395a5`, `#a4b9bb` at 23%, `#f5dfb0` in dark (`instruments.css` 90 to 92; `light-direction.js` 130) | direction globe: sphere, rim, reference lines, the tint of the lit side | [10](10_editors.md#2-heliosdirectionglobe) |
| `--helios-ui-globe-solid-dark`, `--helios-ui-globe-solid-light` | `#6e6c59`, `#fae4bd` in dark (the ends of the facet ramp, `light-direction.js` 82) | direction globe: the arrow and the axis ends, mixed per facet | 10 |
| `--helios-ui-field-color` | set per attribute by the picker | attribute picker | 09 |
| `--helios-ui-document-color` | set per document by the library | document library | [13](13_shell_and_documents.md) |

Eight entries above name a dark value that is not a semantic token (the switch fill, the switch outline, the rail's current item, the trace, the field palette, the channel colours and the two globe rows). They are the only component values that a built-in theme sets directly, and the built-in themes list them in their own "components" block (section 9.2).

---

## 6. Built-in themes

| Name | Scheme | Base | Notes |
| --- | --- | --- | --- |
| `dark` | dark | the mockup | The reference. Every picture in `reference/images` shows it. |
| `light` | light | the current library's light theme, extended to the new token set | First draft (D9). Reviewed in the gallery before phase 1 closes. |
| `high-contrast` | dark | `dark` | Solid surfaces, no shadows, borders at 3 to 1 or more, text at 7 to 1 or more. Chosen automatically under `(prefers-contrast: more)` when the theme is `auto`. |
| `auto` | follows the system | | Resolves to `dark` or `light` from `prefers-color-scheme`, and to `high-contrast` when the system asks for more contrast. Not a set of values. |

Forced colours: under `(forced-colors: active)` the base sheet maps borders and the focus ring to system colours (`CanvasText`, `Highlight`) and removes the glass material. No theme is needed for it. What bounds a control there is in [section 6.3](#63-forced-colours).

### 6.1 What the light draft changes from the current light theme

| Token | Current light | New light | Reason |
| --- | --- | --- | --- |
| `accent` | `#5e7cb9` (3.9 to 1 on the surface) | `#3f5fa8` (5.7 to 1) | The accent is used for link text and thin slider fills |
| `muted` | `#6b7280` (4.5 to 1) | `#5b6471` (5.6 to 1) | Margin over the 4.5 limit on glass |
| `control-border` | `#d8dce3` (1.3 to 1) | `#768090` (3.7 to 1) | An input must be visible as an input |
| `border` | `#e6e6ea` | `#d5d9e0` | Dock seams were hard to see |
| `active` | none | `#0d6b64` | New token |
| `status-success`, `status-running`, `status-info` | `#22c55e`, `#f59e0b`, `#06b6d4` (2.2, 2.0 and 2.3 to 1) | `#116d33`, `#9a4607`, `#0b6a85` | The current values are shared with the dark theme and are too pale for text on a light surface |
| `bg` | `rgba(247, 247, 249, 0.94)` | unchanged | A light surface loses contrast quickly over a dark graph, so the light glass stays nearly opaque |

### 6.2 Measured contrast of the built-in themes

Ratios follow the WCAG definition. "Dark, glass" is the glass surface over the default dark canvas `#101619`. "Worst case" is the glass surface over a canvas of the opposite scheme, at the opacity that rule 9 of section 7 guarantees: dark glass at 0.9 over white, light glass at 0.94 over `#101619`. The test of section 14 recomputes this table from the theme files.

| Pair | Dark, glass | Dark, solid | Dark, worst case | Light, solid | Light, worst case | High contrast | Required |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `fg` on surface | 15.6 | 14.1 | 12.4 | 14.8 | 13.0 | 21.0 | 4.5; 7 in high contrast |
| `label` on surface | 12.0 | 10.9 | 9.5 | 11.4 | 10.1 | 21.0 | 4.5 |
| `muted` on surface | 8.9 | 8.1 | 7.1 | 5.6 | 4.9 | 14.5 | 4.5 |
| `accent` on surface | 10.1 | 9.2 | 8.0 | 5.7 | 5.1 | 10.4 | 4.5 |
| `active` on surface | 12.9 | 11.7 | 10.3 | 5.9 | 5.2 | 16.6 | 4.5 |
| `danger` on surface | 7.6 | 6.9 | 6.0 | 6.1 | 5.4 | 9.2 | 4.5 |
| `status-success` on surface | 9.5 | 8.6 | 7.5 | 6.0 | 5.3 | 13.6 | 4.5 |
| `status-running` on surface | 9.9 | 9.0 | 7.9 | 6.0 | 5.3 | 14.8 | 4.5 |
| `status-info` on surface | 8.7 | 7.9 | 6.9 | 5.7 | 5.1 | 13.7 | 4.5 |
| `control-fg` on `control-bg` | 16.3 | 16.3 | 16.3 | 15.8 | 15.8 | 21.0 | 4.5 |
| `selected-fg` on `selected-bg` | 9.8 | 9.8 | 9.8 | 12.4 | 12.4 | 21.0 | 4.5 |
| `accent-contrast` on `accent` | 10.0 | 10.0 | 10.0 | 6.2 | 6.2 | 10.4 | 4.5 |
| `active-contrast` on `active` | 11.5 | 11.5 | 11.5 | 5.9 | 5.9 | 16.6 | 4.5 |
| `mark` on surface | 12.3 | 11.2 | | 5.6 | 4.9 | 21.0 | 3 |
| `control-border` on surface | 1.9 | 1.7 | | 3.7 | 3.3 | 13.6 | 3 (see section 15, question 1) |
| `border-strong` on surface | 2.4 | 2.2 | | 1.8 | | 13.6 | 3 in high contrast only |
| `border` on surface | 1.7 | 1.5 | | 1.3 | | 6.8 | none: a separator is decoration |

Without rule 9 the dark glass at its normal opacity of 0.72 over a white canvas gives 3.7 for `muted`, 4.2 for `accent` and 3.1 for `danger`. That combination is common: a user in the dark theme who sets a white background to prepare a figure.

### 6.3 Forced colours

Under `(forced-colors: active)` the browser draws text, borders and outlines in the colours of the system and removes shadows; the base sheet maps the tokens of the borders and of the focus ring to system colours (`CanvasText`, `Highlight`), fills the surfaces with `Canvas` and removes the glass. The fills, washes and shadows that set a control apart in a theme are gone there, so **every control keeps a boundary**: a line in a system colour around it (theme-14, with no exemption). A state that a theme shows with a fill or a shadow is shown there with `Highlight`: the chosen option of a segmented control, the pressed button, and in the navigation rail the panel in focus (filled, text in `HighlightText`) and a panel that is open too (a bar of 3 pixels along the edge the rail stands at, inside the boundary, which takes no room). The colour of an attribute is data, as the colour of its cable is: the dot before an attribute's name keeps it (`forced-color-adjust: none`), and a name without a colour has a dot in `CanvasText`.

A control that draws a box of its own has it already: its border, the border of a part inside it (the track of a switch), or of the box it sits in (a field around its input and its clear button). A button that a theme draws without a box gets its boundary from a `forced-colors: active` rule in the sheet of its component:

1. **An outline, not a border.** The boundary is an outline of 1 pixel in `ButtonBorder`, at the edge of the button or inside it (`outline-offset` of 0 or less). An outline takes no room, so no size changes; and the rule exists only under forced colours, so nothing at all changes outside them.
2. **The focus ring wins.** The rule is written for the button that is not in focus (`:where(:not(:focus-visible))`). The button in focus has the focus ring instead, `--helios-ui-focus-width` in `Highlight`, as everywhere.
3. **No two lines run side by side.** The boundaries of two buttons stand 4 pixels apart or more (where two buttons touch, each outline is 2 pixels inside its button), or one line serves both (the outline falls on a border that is already there). A boundary is 3 pixels or more from every other line of the layout: the lines of a row, the border of a table, of a panel or of the rail. A rule that would run between two boxes, 2 pixels from each, is drawn in `Canvas`, with its width kept. One distance is smaller, and kept: the frame of the rail's strip is 2 pixels from the boxes of its buttons, because a box one pixel smaller would leave a pixel under the descenders of the names.
4. **The text is clear of the line.** The text of a button is 2 pixels or more from its line (3 or more at the two ends of a name). Where it would be closer, the button is wider under forced colours by a padding and the same negative margin: its box grows into the room around it, and its text is where it was. Only the buttons of the rail's strip, which touch each other, get the padding alone: one with a long name ("Open network", "Arrange") is 3 or 4 pixels wider there.
5. **A picture is bounded by its own shape.** A browser does not force the colours of an SVG, so a control that is drawn by a picture keeps the colours of the picture. Its boundary is the outer shape of the picture, stroked in `ButtonBorder` at 1 pixel or more.

| Control | Boundary under forced colours | Sheet |
| --- | --- | --- |
| Navigation rail: the panel buttons, the actions and "Arrange" | an outline with the corners of `radius-control`. In the column it is one pixel inside the button (`outline-offset: -2px`): the boxes are 5 pixels apart, 4 from the border of the rail, and a name is 2 pixels above its line. In the strip, where the buttons touch, it is 2 pixels inside (`-3px`): the boxes are 4 apart; a button has 6 pixels of padding at its two ends; and the rules at the start of "Arrange" and of the status are drawn in `Canvas`. | `HeliosNavigationRail.styles.js` |
| Navigation rail: the button that folds it | an outline at its edge | the same |
| Status bar: the save state | its own border, as in every theme. In the strip of the rail, which draws it without one, the outline of the strip's buttons. | the rail's, which removes the border |
| Data table: the id of a row | an outline at its edge (`-1px`); the button is 3 pixels wider at each side (rule 4), so the line is 2 pixels from the number and 3 from the border of the table and from the lines of the row. In focus the row has the ring, as in every theme. | `HeliosDataTable.styles.js` |
| Attribute list: the name of an attribute | an outline one pixel inside its edge (`-2px`), 3 pixels from the lines of its row; the button is 3 pixels longer at its end (rule 4), and a long name is cut where it was | `HeliosAttributeList.styles.js` |
| Inspector grid: the name of an attribute | an outline at its edge (`-1px`), 3 pixels from the lines of its row; the button is 2 pixels longer at its end (rule 4), and a long name is cut where it was | `HeliosInspectorGrid.styles.js` |
| Document list: the button that opens a document, and the one that manages it | an outline 2 pixels inside the button. The boxes of two rows are 5 pixels apart, and the line between two rows is drawn in `Canvas`. The button that opens has 6 pixels of padding at its two ends, so that its picture is clear of the line. | `HeliosDocumentList.styles.js` |
| Window: the grip of its corner | an outline around its edge. Its two outer sides fall on the border of the window, which the frame cuts them to: the corner has one line, and the grip adds the two inside. | `HeliosWindow.styles.js` |
| Dock row: the grips at its ends | an outline 3 pixels inside the grip, where its two lines are, and in their colour: it joins them into one closed shape, 5 pixels wide. | `HeliosRowEnds.styles.js` |
| Stat list: a value that opens | an outline at its edge; the button is 5 pixels wider at each side (rule 4) | `HeliosStatList.styles.js` |
| Direction globe: the globe | the outline of the sphere, stroked in `ButtonBorder`, 1.5 units of the picture (1.38 pixels) wide (rule 5; [editors 2](10_editors.md#2-heliosdirectionglobe), edit-globe-14) | `HeliosDirectionGlobe.styles.js` |

The accessibility walk ([16, section 7](16_testing.md)) reads the boundary of every control of the roles that draw a box, over every state of the gallery and every tab of the built-in views: a border on four sides or an outline, of the control, of a part inside it or of the box around it, or, for a control drawn by a picture, a circle, ellipse or rectangle at least half as wide and as high as the control, stroked at 1 pixel or more in a system colour that stands out from the page. Its list of known gaps for forced colours is empty.

---

## 7. Surface material

**Mockup:** [`panel-surface.js`](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/panel-surface.js) and [`dock-surfaces.css` 28 to 70](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/dock-surfaces.css#L28-L70). Pictures: [`shell-default`](reference/images/shell-default.png), [`shell-solid-surface`](reference/images/shell-solid-surface.png).

| Material | Background | Backdrop filter |
| --- | --- | --- |
| `glass` | `--helios-ui-bg` | `blur(var(--helios-ui-blur))` |
| `solid` | `--helios-ui-bg-solid` | none |

Rules, each taken from the mockup:

1. The choice is `glass`, `solid` or `auto`. `auto` is `solid` when `(prefers-reduced-transparency: reduce)` matches and `glass` otherwise. It follows the system setting while the page is open.
2. The choice is the state key `ui.surface` (scope `user`). The mockup's key in `localStorage` is `helios-studio.panel-surface`; it is not read by the library.
3. The resolved material is the attribute `data-material` on each surface. A surface never reads the choice itself: its parent sets the attribute.
4. Every surface over the canvas uses the material: panels, floating windows, the navigation rail, the three parts of the canvas toolbar, menus, drawers and dialogs.
5. A surface applies the filter once. The panel header is transparent on glass, so that the graph under a title is blurred once and not twice (`dock-surfaces.css` 28 to 35).
6. A panel that is being dragged is solid, because a moving backdrop filter is costly (`instruments.css` 64).
7. A panel mounted outside the canvas ([15_extending_and_reuse.md](15_extending_and_reuse.md#4-recipe-panels-in-your-own-layout)) is solid by default: there is nothing behind it to blur.
8. Where `backdrop-filter` is not supported, glass falls back to `--helios-ui-bg-solid` with the opacity `0.94`. The check is `CSS.supports('backdrop-filter', 'blur(1px)')`, done once.
9. **New.** Glass keeps text readable over any canvas. The surface module subscribes to the canvas background (`behaviors.appearance.background`) and computes its relative luminance. When the canvas is on the opposite side of the theme's scheme (luminance above 0.4 under a dark scheme, or below 0.4 under a light one), the effective opacity is the larger of `--helios-ui-surface-opacity` and `--helios-ui-surface-opacity-min`. The mockup never meets this case because its canvas is always dark. A host that calls `configure({ opacity })` with a lower value still gets the floor; `configure({ opacity, enforceContrast: false })` turns the rule off.

```js
ui.surface.set('solid');                       // 'glass', 'solid' or 'auto'
ui.surface.configure({ blur: 20, opacity: 0.6 });
ui.surface.resolved;                           // 'glass' or 'solid'
```

`configure` validates as the mockup does: `blur` is a number of pixels that is zero or more; `opacity` is between 0 and 1; anything else throws a `RangeError` or `TypeError`.

The Arrange menu shows the setting as a switch labelled "Blur panel backgrounds", as the mockup does ([`component-arrangements-menu`](reference/images/component-arrangements-menu.png); [`panel-surface.js` 48 to 62](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/panel-surface.js#L48-L62); [`studio.js` 673 to 675](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/studio.js#L673-L675)). The switch is on for glass and off for solid. Using it replaces `auto` with an explicit choice.

---

## 8. Density and touch

Two independent things change sizes.

| What | Values | Set by | Changes |
| --- | --- | --- | --- |
| Density | `comfortable` (default), `compact` | the host or the user, state key `ui.density` | row height, paddings, gaps |
| Touch | on or off | the layout mode ([architecture 12](01_architecture.md#12-layout-mode)), never the user | control, field, tab and tool sizes (section 4.2) |

`compact` values: row height 28 pixels, control height 24, field height 26, tab height 26, group padding `5px 1px`, row gap 10. `comfortable` is the mockup. Touch overrides density: a touch layout always uses the touch sizes.

The attribute is `data-density` on the theme scope. Components read only the tokens.

---

## 9. Theme API

### 9.1 `defineTheme(name, definition)`

```ts
function defineTheme(name: string, definition: ThemeDefinition): () => void;   // returns a function that removes it

interface ThemeDefinition {
  extends?: string;                       // name of a theme to start from; default 'dark'
  scheme?: 'dark' | 'light';              // default: the parent's
  tokens?: Record<string, string>;        // token name without the prefix, to a CSS value
  components?: Record<string, string>;    // component tokens the theme sets directly
  surface?: { material?: 'glass' | 'solid' | 'auto'; blur?: number; opacity?: number; minOpacity?: number };
  density?: 'comfortable' | 'compact';
  canvas?: { background?: string };       // see section 10
}
```

1. A token name is written without the prefix: `accent`, `control-bg`, `panel-width`.
2. An unknown token name is allowed and passes through, so a plugin's components can have their own tokens. A known name with a value of the wrong kind (a length where a colour is expected) throws.
3. `extends` chains to any depth. A cycle throws.
4. Defining a name that exists replaces it and updates every scope that uses it.
5. `defineTheme` is global by default. `ui.themes.set(name, definition)` defines a theme for one workspace's registry only.

### 9.2 How a theme becomes CSS

Each theme compiles to one rule in one constructable style sheet:

```css
:where([data-helios-theme="lab"]) {
  --helios-ui-scheme: dark;
  --helios-ui-accent: #00d4ff;
  --helios-ui-radius: 10px;
  /* every token of the resolved chain */
}
```

The sheet is adopted into the document, and into each shadow root that contains a theme scope, by the same `adoptStyles` path as component sheets ([architecture 5.2](01_architecture.md#52-adoption)). Because the selector is inside `:where()`, a host rule with one class overrides any token.

### 9.3 `ThemeManager`

One per workspace or scope, reached as `ui.theme` or through the `theme` context key.

| Member | Type | Description |
| --- | --- | --- |
| `name` | string, read only | The chosen theme, which may be `'auto'` |
| `resolved` | string, read only | The theme in effect: never `'auto'` |
| `scheme` | `'dark'` or `'light'`, read only | Scheme of the resolved theme |
| `set(name, options?)` | | Chooses a theme. Writes `ui.theme` with `source: 'ui'` unless `options.source` says otherwise. Throws for an unknown name. |
| `toggle()` | | Switches between `dark` and `light`. From `auto`, switches to the opposite of the resolved scheme. |
| `list()` | string array | Names of the themes available to this scope |
| `token(name)` | string | Computed value of a token on the scope's element, for canvas drawing |
| `subscribe(listener)` | returns an unsubscribe function | Called with `{ name, resolved, scheme }` after a change |

The charts, the direction globe and the mapping cords are SVG and take their colours from tokens in their style sheets, so they follow a theme change with no code. A component that draws on a canvas (a host's own chart, for instance) reads colours through `token(name)` and redraws on `subscribe`. It never reads computed styles on its own.

### 9.4 Where the user chooses

**Mockup:** the Scene panel's Canvas group has a segmented control "Interface theme" with the options Light and Dark, default Dark ([`style-views.js` 836](https://github.com/filipinascimento/heliosweb-dev/blob/f7f29cd/concepts/workspace/studio/style-views.js#L836); picture [`panel-scene-canvas`](reference/images/panel-scene-canvas.png)). In the mockup it only stores a value, because no light theme exists there.

**New.** The same row is bound to `ui.theme`. Its options are `ui.themes.list()` with Auto first. With up to four themes it is a `HeliosSegmented`; with more it is a `HeliosSelect`. A host that wants a button for it registers a tool that calls `ui.theme.toggle()` ([15_extending_and_reuse.md](15_extending_and_reuse.md#10-recipe-a-tool-a-command-an-analysis-method)).

### 9.5 Applying a theme to a subtree

```html
<helios-scope theme="light"> ... </helios-scope>
<div data-helios-theme="lab"> <helios-panel view="scene"></helios-panel> </div>
```

The nearest ancestor with `data-helios-theme` wins. A menu or tooltip opened from inside the subtree appears in the overlay layer of the nearest scope and carries the same attribute ([architecture 9](01_architecture.md#9-overlay-layer)).

### 9.6 Overriding without a theme

```css
.my-sidebar { --helios-ui-accent: #00d4ff; --helios-ui-radius: 10px; }
.my-sidebar .helios-panel__header { text-transform: uppercase; }
```

Both forms are supported: tokens on any ancestor, and one-class rules on the documented part classes.

---

## 10. The theme and the canvas

**Current.** The engine links the interface theme and the graph's background. With no explicit `theme` or `background` option, it follows the system scheme, sets the default of `appearance.background` to the scheme's clear colour, and sets the default of `ui.theme` ([`Helios.js` 3782 to 3824](https://github.com/filipinascimento/helios-web/blob/489f14a/src/Helios.js#L3782-L3824)). A value the user chose is never overwritten, because only defaults are moved.

**New.** The behaviour is kept and moves behind one small contract, so that the engine no longer reaches into the interface:

| Step | Who | What |
| --- | --- | --- |
| 1 | engine | Keeps `_applyAutoThemeDefaults`. It moves the defaults of `appearance.background` and `ui.theme`. |
| 2 | `ThemeManager` | Subscribes to `ui.theme` and applies the theme. It no longer calls back into the engine. The calls `_handleAutoThemeBindingChange` and `_syncQuickControlsTheme` are removed with core change C1. |
| 3 | `ThemeManager` | When the resolved scheme changes, emits `helios-theme-change` on the scope with `{ name, resolved, scheme }`. |
| 4 | engine | Listens once and passes the scheme to step 1. A scheme is all it needs: a host theme named `lab` with `scheme: 'dark'` gets the dark clear colour. |
| 5 | theme | A theme may name its own canvas background (`canvas.background`). It becomes the default of `appearance.background` while the theme is active. |

`ui.theme` keeps its type and scope. Its allowed values grow from `'dark' | 'light'` to any defined theme name and `'auto'`. A session saved with a theme that is not defined on load falls back to `auto` and logs one warning.

---

## 11. Old names

All 38 current tokens keep working. Most keep their name, meaning and value. The ones whose value or standing changes are listed here.

| Current token | Status | New meaning or replacement |
| --- | --- | --- |
| `--helios-ui-border` | kept | It was a colour and stays a colour |
| `--helios-ui-focus-ring` | kept | It was a colour and stays a colour. The default changes from an accent mix to the active colour. |
| `--helios-ui-radius` | kept, value changes | 12 pixels becomes 6. A host that set it keeps its own value. |
| `--helios-ui-font-size` | kept, value changes | 12 pixels becomes 13 |
| `--helios-ui-label-col` | kept, value changes | A fixed 140 pixels becomes the track `minmax(90px, 0.88fr)`; a host value such as `160px` still gives a fixed column |
| `--helios-ui-text` | alias | Same as `--helios-ui-fg`. Deprecated. |
| `--helios-ui-range2-thumb`, `--helios-ui-range2-marker-w` | alias | Read by the interval as fallbacks of its own tokens. Deprecated. |
| `--helios-inspector-pressed-bg`, `--helios-inspector-pressed-fg` | alias | Read as fallbacks of `--helios-ui-selected-bg` and `-fg` in the inspector. Deprecated. |
| `--helios-quick-*` (15 variables) | removed with C1 | The quick controls become the canvas toolbar. The table below gives the replacement. |

| Removed | Replacement |
| --- | --- |
| `--helios-quick-size` | `--helios-ui-tool-size` |
| `--helios-quick-gap` | `--helios-ui-gap-small` |
| `--helios-quick-bg`, `--helios-quick-bg-solid` | `--helios-ui-bg`, `--helios-ui-bg-solid` |
| `--helios-quick-fg`, `--helios-quick-accent`, `--helios-quick-border` | `--helios-ui-fg`, `--helios-ui-accent`, `--helios-ui-border` |
| `--helios-quick-shadow`, `--helios-quick-blur` | `--helios-ui-shadow-menu`, `--helios-ui-blur` |
| `--helios-quick-pressed-bg`, `-fg`, `-border` | `--helios-ui-selected-bg`, `-fg`, `-border` |
| `--helios-quick-menu-width`, `--helios-quick-tools-width`, `--helios-quick-tools-bottom` | no replacement: the toolbar sizes itself |

An alias is declared in the base sheet, in the direction old to new: `--helios-ui-fg: var(--helios-ui-text, <theme value>)`. A host that still sets the old name on an ancestor is therefore honoured, and a host that sets the new name wins over both. The deprecated layer logs one warning when it finds an old name set on the workspace root.

Mockup variables and their library names:

| Mockup | Library |
| --- | --- |
| `--surface` | `--helios-ui-bg-solid` |
| `--rule` | `--helios-ui-border` |
| `--muted`, `--accent` | `--helios-ui-muted`, `--helios-ui-accent` |
| `--cyan` | `--helios-ui-active` |
| `--bright` | `--helios-ui-fg-strong` |
| `--chrome`, `--chrome-line` | `--helios-ui-chrome`, `--helios-ui-border-strong` |
| `--touch-target`, `--touch-field` | `--helios-ui-touch-target`, `--helios-ui-touch-field` |
| `--tool-size` | `--helios-ui-tool-corner` (the bar thickness); the button is `--helios-ui-tool-size` |
| `--studio-panel-blur`, `--studio-panel-opacity` | `--helios-ui-blur`, `--helios-ui-surface-opacity` |
| `--slider-track`, `--slider-fill` | `--helios-ui-slider-track`, `--helios-ui-slider-fill` |
| `--scroll-hint-scrim`, `-chip`, `-ink` | `--helios-ui-scroll-hint-scrim`, `-chip`, `-ink` |
| `--column-min`, `--row-max-fraction` | `--helios-ui-column-min`, `--helios-ui-row-max-fraction` |
| `--socket`, `--wire` | `--helios-ui-socket`, `--helios-ui-cable-color` |
| `--field-color`, `--document-color` | `--helios-ui-field-color`, `--helios-ui-document-color` |
| `--left-width`, `--right-width`, `--top-height`, `--bottom-height` and the eight `--top-*`, `--bottom-*`, `--row-*` layout variables | not tokens: private values the dock components set on themselves ([07](07_docks_and_arrangement.md)) |

---

## 12. Folding the mockup's colours into tokens

The mockup writes 246 colour literals. An implementer porting a component will meet values that are in no table of this file. The rule:

1. Find the role of the value in the tables of sections 3 and 5: surface, raised surface, text, label, muted text, separator, frame, control fill, control outline, selected fill, emphasis.
2. Use the token for that role. Do not add a token to keep a literal.
3. A difference of a few points per channel from the mockup is accepted. Example: the mockup's fields are `#101720`, `#13191c` and `#111b23` in different files; all three are `--helios-ui-control-bg`.
4. Where a value is a translucent white or black over a surface (`#ffffff0b`, `#0006`), use `--helios-ui-hover`, `--helios-ui-pressed` or a shadow token.
5. Where a value carries meaning that no token has, propose a token in the component's specification under "Tokens" and add it to section 5 of this file in the same change.
6. The orange accent of `studio.css` line 16 (`#efb17c`) and its family (`#dfa77d`, `#a87c5b`, `#ffe1c6`, `#42372f`, `#dbac84`, `#f8e5d3`) are from the first skin of the mockup, which `instruments.css` overrides. They are not carried over, with one exception: the temperature readout of the layout monitor keeps a warm ink, as the component token `--helios-ui-trace-warm` ([10_editors.md](10_editors.md)).

The pictures in `reference/images` are the check for this folding: a ported component beside its picture must read as the same component. Checks never compare pixels ([`reference/README.md`](reference/README.md)).

---

## 13. Files

```
src/ui/theme/
  tokens.js            the token catalogue: name, kind (colour, length, number, font, shadow, time), tier
  base.styles.js       derived tokens, font, colour scheme, forced colours, density, touch sizes
  dark.js              the dark theme's values
  light.js             the light theme's values
  highContrast.js      the high-contrast theme's values
  Theme.js             defineTheme, compile to a style sheet, ThemeManager
  surface.js           the material: resolve, configure
  contrast.js          relative luminance and contrast ratio, used by the test and by the gallery
```

The base sheet also holds the three rules that are the same for every component and every theme: `.helios-scope` renders nothing of its own (`display: contents`); the attribute `hidden` hides any part of the library whatever `display` its own sheet gives it (`[hidden][class*="helios-"]`); and **`.helios-visually-hidden`** takes a text out of the picture and leaves it in the page for a screen reader (one pixel, clipped, out of the flow, no wrapping). A component that has text for a screen reader alone, such as a live region nobody sees (the facts of a compact status bar, the status of the mapping board), gives it that class and writes no rule of its own; the base sheet is in every document and shadow root a component's sheet is in. `display: none` and `hidden` are not used for such text: both take it from the screen reader too.

`tokens.js` is data, so that the documentation table, the type check of `defineTheme` and the contrast test all read one list. The token tables of this file are generated from it into `docs/ui/theming.md`.

---

## 14. Checks

| # | Check | How to verify |
| --- | --- | --- |
| theme-01 | Every token in sections 3 and 4 has a value in each built-in theme. | Node test over `tokens.js` and the three theme files |
| theme-02 | Each text pair of section 6.2 meets its required ratio in each built-in theme. | Node test with `contrast.js`. Translucent values are composited over `#101619` for dark and `#ffffff` for light. |
| theme-03 | In `high-contrast`, `control-border` and `border-strong` reach 3 to 1 and text reaches 7 to 1. | Node test |
| theme-04 | `defineTheme('lab', { extends: 'dark', tokens: { accent: '#00d4ff' } })` then `ui.setTheme('lab')` changes the computed `--helios-ui-accent` inside the scope and nowhere else. | Browser test, computed style inside and outside |
| theme-05 | A theme that extends itself, directly or through a chain, throws. An unknown theme name in `set` throws. | Node test |
| theme-06 | A length given for a colour token throws; an unknown token name passes through. | Node test |
| theme-07 | With `ui.theme` set to `auto`, emulating `prefers-color-scheme: light` resolves to `light`, and the change is applied without a reload. | Browser test with media emulation |
| theme-08 | With `ui.surface` set to `auto`, emulating `prefers-reduced-transparency: reduce` gives `data-material="solid"` on every surface and a computed `backdrop-filter` of `none`. `configure({ blur: 8, opacity: 0.54 })` changes the computed blur and tint. | Browser test. Port of `heliosweb-dev/tests/dock-geometry.mjs` lines 129 to 143. |
| theme-09 | On glass, the panel header's computed background is transparent and the panel has exactly one element with a backdrop filter. | Computed style over the panel's subtree |
| theme-10 | A panel being dragged has `data-material="solid"` for the duration of the drag. | Browser test |
| theme-11 | `ui.surface.configure({ opacity: 2 })` throws a `RangeError`; `{ mode: 'x' }` throws a `TypeError`. | Node test |
| theme-12 | In touch mode the computed heights are 34 (select), 34 (number field), 36 (row), 36 (tab), 39 (tool). On desktop they are 26, 29, 32, 29, 35. | Browser test in both modes against the gallery |
| theme-13 | Under `prefers-reduced-motion: reduce` no element of the gallery has a computed transition duration above zero. | Browser test |
| theme-14 | Under `forced-colors: active` the focus outline and control borders use system colours, and every control that draws a box, or is a button drawn without one, has a boundary in a system colour, with no exemption (section 6.3): a border or an outline, or the stroke of its outer shape for a control drawn by a picture. A button drawn without a box has an outline of 1 pixel in `ButtonBorder` that changes no size, and has no outline outside forced colours; in focus it has the focus ring in `Highlight` instead. No two of those lines run side by side. | Browser tests with forced colours emulation: the walk over the gallery and over the views (`tests/ui-a11y-gallery.spec.js`, `tests/ui-a11y-views.spec.js`), and a test for each control of the table of section 6.3, in the test file of its component |
| theme-15 | A host rule `.x { --helios-ui-accent: red }` on an ancestor changes the accent, and a host that sets the old `--helios-ui-text` changes text colour. | Computed style |
| theme-16 | With no explicit theme, switching the system scheme changes both the interface theme and the default of `appearance.background`; a background the user set is kept. | Port of the current auto-theme tests |
| theme-17 | A session saved with `ui.theme: 'lab'` and loaded where `lab` is not defined uses `auto` and logs one warning. | Browser test |
| theme-18 | Charts and the direction globe show the new ink after a theme change. | Computed fill of a bar, a trace and a globe facet before and after (data-chart-10, edit-globe-12) |
| theme-19 | The gallery shows every component in `dark`, `light` and `high-contrast`, on glass and solid. | Gallery page exists for each; reviewed by eye against `reference/images` |
| theme-20 | In the dark theme on glass, setting the canvas background to white raises the panel's computed background opacity to 0.9; setting it back to the default restores 0.72. With `enforceContrast: false` it stays at 0.72. | Browser test, computed background of a panel |
| theme-21 | Each text pair of section 6.2 meets its ratio in the two worst-case columns. | Node test with `contrast.js` |

### Tests to port

| Existing test | What it covers | Where it goes |
| --- | --- | --- |
| `heliosweb-dev/tests/dock-geometry.mjs` lines 129 to 143 | glass and solid, `configurePanelSurface`, the URL parameter | theme-08, theme-11 |
| `heliosweb-dev/tests/dock-stability.mjs` (surface probe) | a panel that opens and closes on glass leaves no stale filter | theme-09 |
| `helios-web/tests/rendering-options.spec.js`, block "theme defaults" (lines 178 to 300) | scheme following the system, background default, explicit background kept | theme-07, theme-16. The assertions on `.helios-quick-controls` move to the canvas toolbar. |
| `helios-web/tests/interface-persistence.spec.js` (theme cases) | `ui.theme` saved and restored | theme-17 |

---

## 15. Open questions

| # | Question | Recommendation |
| --- | --- | --- |
| 1 | The dark theme's input outline (`#374452`) has a ratio of 1.9 against the panel, below the 3 to 1 that accessibility guidance asks of a control's boundary. The mockup looks as intended with it. | Keep the mockup's value in `dark`, since that look was approved, and meet 3 to 1 in `high-contrast`. If a stricter default is wanted, `#66788a` reaches 4.2 and stays in the same hue. |
| 2 | The light theme is a draft made from the current light theme and the new token list. No light mockup exists. | Review it in the gallery at the end of phase 1, with the same pictures as `reference/images` taken in light. |
| 3 | Body text goes from 12 to 13 pixels and the radius from 12 to 6. Hosts that embed the old interface will see both. | Accept: both come from the approved mockup. The migration guide names the two tokens to set to get the old values back. |
| 4 | Rule 9 of section 7 changes how translucent a panel is when the canvas is light under the dark theme. It is not in the mockup. | Adopt it. The alternative is text at 3.1 to 4.2 to 1 in a common situation. |
