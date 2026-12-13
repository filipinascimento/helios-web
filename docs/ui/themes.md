# Themes and styling

Every colour, size and font of the library is a CSS custom property, a token, named `--helios-ui-<name>`. A theme is a set of token values. Components read only tokens, so a theme changes everything at once and a host can change one token without touching a component.

## Built-in themes

| Name | Scheme | Use |
| --- | --- | --- |
| `dark` | dark | The default. |
| `light` | light | |
| `high-contrast` | dark | Strong borders and text, the selection in the colour of text. |
| `auto` | follows the system | `light` or `dark` from `prefers-color-scheme`, `high-contrast` when the system asks for more contrast. |

```js
const ui = new HeliosUI({ helios, theme: 'auto' });
ui.setTheme('light');
ui.toggleTheme();            // light and dark
ui.theme;                    // the theme in effect, never 'auto'
```

The theme of a workspace is kept in the settings key `ui.theme` once the user (or `setTheme`) chooses one, so a session carries it; while the key is at its default the workspace shows the theme it was given. `setTheme(name, { source: 'default' })` shows a theme without keeping it as a choice. The Scene panel offers Auto, Light, Dark and every other theme of the scope.

Themes are written on the scope element as `data-helios-theme` (the theme in effect) and `data-helios-scheme`. A theme change dispatches `helios-theme-change` on the scope element.

## Per-scope themes

Each `<helios-scope>` and `<helios-workspace>` has its own theme. A scope with `theme` set applies it to the elements inside it; with `theme` empty it leaves the theme to its surroundings.

```html
<helios-scope theme="light">
  <helios-setting key="behaviors.appearance.nodeSizeScale"></helios-setting>
</helios-scope>
<helios-scope theme="high-contrast">
  <helios-setting key="behaviors.labels.fontSizeScale"></helios-setting>
</helios-scope>
```

Popups (menus, dialogs, tooltips) take the theme of the scope they were opened from.

## Tokens

The catalogue is exported as data: `TOKENS` (name to kind and tier), `REQUIRED_TOKENS` (what a theme must give, after inheritance), `DERIVED_TOKENS` (computed from others), `TOKEN_PREFIX` and `tokenProperty(name)`.

| Tier | Examples |
| --- | --- |
| Semantic: colours and type with a meaning | `bg`, `bg-solid`, `bg-raised`, `fg`, `fg-strong`, `label`, `muted`, `border`, `border-strong`, `accent`, `accent-contrast`, `focus-ring`, `selected-bg`, `selected-fg`, `selected-border`, `control-bg`, `control-fg`, `track`, `fill`, `mark`, `danger`, `status-success`, `status-running`, `status-error`, `status-info`, `font`, `font-mono`, `font-size`, `line-height`, `font-weight` |
| Scale: sizes, depth, motion, stacking | `gap`, `gap-row`, `pad-panel`, `radius`, `radius-control`, `border-width`, `control-height`, `field-height`, `row-height`, `tab-height`, `tool-size`, `icon-size`, `touch-target`, `label-col`, `control-col`, `panel-width`, `rail-width`, `blur`, `surface-opacity`, `shadow`, `motion`, `ease`, `z-window`, `z-popover`, `z-tooltip` |
| Component: one part of one component | `switch-bg`, `tab-bg`, `tab-fg`, `rail-current-bg`, `scroll-hint-scrim`, `panel-header-height`, `grip`, `window-border`, `drawer-width` |

Derived tokens (`accent-hover`, `accent-soft`, `hover`, `pressed`, `surface-bg`, `surface-filter`, `chrome-bg`, …) are computed from the others; set the source token, not the derived one. Some component tokens fall back to a theme token when no theme sets them: the charts read `--helios-ui-chart-ink`, `--helios-ui-chart-ink-2` and `--helios-ui-chart-grid`, falling back to `status-info`, `status-running` and `border`.

A host changes a token with plain CSS. The rule must match the scope or the workspace itself, or an element inside it: a theme declares every token on the scope that names it, so a value set on an element around the scope is not inherited into it. The rules of a theme have no specificity, so a selector with one class or one tag wins:

```css
.my-sidebar helios-scope,
.my-app helios-workspace {
  --helios-ui-accent: #2f7de1;
  --helios-ui-radius: 6px;
  --helios-ui-label-col: 120px;
}
```

Library elements outside any scope take the tokens of the page, and there a value set on an ancestor is inherited as usual. An interface made with `isolate: true` is out of reach of the page's rules: define a theme for it.

## A custom theme

`defineTheme(name, definition)` defines a theme for the whole page; every scope that uses the name updates. It returns the function that removes it.

```js
import { defineTheme } from 'helios-web/ui';

const remove = defineTheme('lab', {
  extends: 'dark',
  tokens: { accent: '#00d4ff', 'accent-contrast': '#00131a', radius: '10px', font: 'Inter, system-ui, sans-serif' },
  components: { 'switch-bg': '#14303a' },
  surface: { material: 'solid' },
  canvas: { background: '#0b1418' },
});
ui.setTheme('lab');
```

| Field | Meaning |
| --- | --- |
| `extends` | The theme to start from. Default `'dark'`. |
| `scheme` | `'dark'` or `'light'`. Default: the parent's. |
| `tokens` | Token name (without the prefix) to a CSS value. A known token given a value of the wrong kind throws. |
| `components` | Component tokens the theme sets. |
| `surface` | `{ material, blur, opacity, minOpacity }`: the default material of the theme. |
| `canvas` | `{ background }`: the canvas background while the theme is active. |

A theme for one interface only goes in its registry:

```js
ui.themes.register('lab-local', { extends: 'light', tokens: { accent: '#7a3cff' } });
ui.setTheme('lab-local');
```

`themeNames()`, `hasTheme(name)`, `resolveTheme(name)`, `compileTheme(theme, selector)` and `BUILT_IN_THEMES` are exported for tools; `ThemeManager` applies a theme to one element.

## Surfaces

Panels, the rail and the toolbar over the canvas are glass (translucent, blurred) or solid.

```js
ui.surface.set('solid');                     // 'glass', 'solid' or 'auto'
ui.surface.configure({ blur: 12, opacity: 0.8 });
ui.surface.resolved;                         // the material in effect
```

`auto` gives the theme's material when the theme names `solid`, solid when the system asks for reduced transparency, and glass otherwise. A browser without backdrop blur draws glass nearly opaque. The choice is the settings key `ui.surface`; the "Blur panel backgrounds" switch of the Scene panel writes it. The workspace writes `data-surface` on itself. A single surface element takes `material="glass"`, `"solid"` or `"auto"` (follow the container); a panel that `ui.mount` places in your page is solid by default.

## Styling a component of your own

The library's own components follow rules that keep themes and hosts in control. A component of yours should follow them too:

- Styles live in a separate module, written with the `css` tag, and are given to the class as `static styles`. They are adopted once per document (or shadow root), after the theme.
- Select with one class and put states inside `:where(…)`: `.lab-badge:where([data-state="on"]) { … }`. No ids, no tag selectors, no `!important`.
- Use tokens for every colour and size: `color: var(--helios-ui-fg)`. A token of your own falls back to a theme token: `var(--lab-badge-ink, var(--helios-ui-accent))`.
- No `@media` width or height queries: the workspace is a size container (`helios-workspace`), and `data-layout`, `data-narrow` and `data-touch` say the layout.

```js
import { css, HeliosElement } from 'helios-web/ui';

export const badgeStyles = css`
  .lab-badge {
    display: inline-flex;
    padding: 0 var(--helios-ui-gap-small);
    border-radius: var(--helios-ui-radius-pill);
    background: var(--lab-badge-bg, var(--helios-ui-accent-soft));
    color: var(--helios-ui-fg-strong);
  }
  .lab-badge:where([data-state="warn"]) {
    background: var(--helios-ui-danger);
  }
`;

export class LabBadge extends HeliosElement {
  static tag = 'lab-badge';
  static styles = [badgeStyles];
}
```

An element takes the tag of its class, and of every ancestor class that has one, as classes: a subclass of `HeliosButton` is also `.helios-button`, so it is styled as its parent with no CSS of its own.

## Icons

Icons are path data in a 24 by 24 box, by name. Components look a name up in the registry's `icons`, then in the built-in set (`ICON_PATHS`).

```js
ui.icons.set('lab-hub', 'M12 2a10 10 0 1 0 0 20a10 10 0 1 0 0-20Zm0 6a4 4 0 1 1 0 8a4 4 0 1 1 0-8Z');
ui.icons.set('scene', 'M4 4h16v16H4Z');      // replaces a built-in icon in this interface
```

Use the name anywhere an `icon` is taken: a panel, a tool, a button, a rail action. `icon(name, { icons })` makes an SVG element, `setIcon(svg, name)` changes one, and `iconPath`, `iconShapes` and `hasIcon` read the set. `defaultRegistry.icons` changes icons for every interface.

## Strings

Every visible text of the library is a key of a catalogue: `panel.close` is "Close {name}". Parameters are `{name}`; plurals use the keys `<key>.one` and `<key>.other` with a `count` parameter. `STRINGS_EN` is the English catalogue.

```js
const ui = new HeliosUI({ helios, strings: { 'panel.close': 'Dismiss {name}' } });
ui.strings.set({ 'command.view.fit': 'Frame graph' });
```

To translate, give a catalogue of your language: to one interface with the `strings` option or `ui.strings.set`, to one scope with its `strings` property, or to every interface with `defaultRegistry.strings.set(catalogue)`. A key that has no text shows the key itself and logs one warning, which finds the keys a translation misses. In your own components use `this.t(key, params)`; `resolveString(catalogue, key, params)`, `formatString` and `hasString` do the same outside a component.

Panels and arrangements have names as plain text (`name`, `tabs`), not keys: give translated text when you register them, or replace a built-in one with `panels.configure(id, { name, shortName })` and `arrangements.set(...)`.
