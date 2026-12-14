/**
 * The token catalogue of the Helios UI.
 *
 * Every design token has a name (written without the `--helios-ui-` prefix),
 * a kind and a tier. The catalogue is data: the theme compiler, the type check
 * of `defineTheme`, the contrast test and the documentation all read it.
 *
 * Kinds: `color`, `length`, `number`, `font`, `shadow`, `time`, `keyword`,
 * `track` (a grid track), `space` (one to four lengths) and `any`.
 *
 * Tiers: `semantic` (colours and type with a meaning), `scale` (sizes, depth,
 * motion, stacking) and `component` (one part of one component that a built-in
 * theme sets directly).
 */

/** The prefix of every token. */
export const TOKEN_PREFIX = '--helios-ui-';

const semantic = {
  scheme: 'keyword',
  bg: 'color',
  'bg-solid': 'color',
  'bg-raised': 'color',
  'header-bg': 'color',
  chrome: 'color',
  scrim: 'color',
  'mix-toward': 'color',
  fg: 'color',
  'fg-strong': 'color',
  label: 'color',
  muted: 'color',
  'text-outline': 'color',
  border: 'color',
  'border-strong': 'color',
  'control-border': 'color',
  accent: 'color',
  'accent-contrast': 'color',
  active: 'color',
  'active-contrast': 'color',
  'focus-ring': 'color',
  'selected-bg': 'color',
  'selected-fg': 'color',
  'selected-border': 'color',
  'control-bg': 'color',
  'control-bg-hover': 'color',
  'control-fg': 'color',
  track: 'color',
  fill: 'color',
  'disabled-opacity': 'number',
  mark: 'color',
  danger: 'color',
  'status-success': 'color',
  'status-running': 'color',
  'status-error': 'color',
  'status-info': 'color',
  font: 'font',
  'font-mono': 'font',
  'font-size': 'length',
  'font-size-small': 'length',
  'font-size-tiny': 'length',
  'font-size-title': 'length',
  'line-height': 'number',
  'font-weight': 'number',
  'font-weight-label': 'number',
  'font-weight-title': 'number',
  'font-weight-group': 'number',
};

const scale = {
  gap: 'length',
  'gap-small': 'length',
  'gap-row': 'length',
  'pad-panel': 'space',
  'pad-header': 'space',
  'pad-group': 'space',
  'pad-control': 'space',
  radius: 'length',
  'radius-control': 'length',
  'radius-pill': 'length',
  'menu-radius': 'length',
  'border-width': 'length',
  'focus-width': 'length',
  'focus-offset': 'length',
  'control-height': 'length',
  'field-height': 'length',
  'row-height': 'length',
  'tab-height': 'length',
  'tool-size': 'length',
  'tool-corner': 'length',
  'icon-size': 'length',
  'icon-size-rail': 'length',
  'touch-target': 'length',
  'touch-field': 'length',
  'label-col': 'track',
  'control-col': 'track',
  'panel-width': 'length',
  'panel-width-wide': 'length',
  'panel-min-height': 'length',
  'rail-width': 'length',
  'rail-width-expanded': 'length',
  'strip-height': 'length',
  'column-min': 'length',
  'row-max-fraction': 'number',
  blur: 'length',
  'surface-opacity': 'number',
  'surface-opacity-min': 'number',
  shadow: 'shadow',
  'shadow-raised': 'shadow',
  'shadow-drag': 'shadow',
  'shadow-menu': 'shadow',
  'motion-fast': 'time',
  motion: 'time',
  ease: 'keyword',
  z: 'number',
  'z-dock': 'number',
  'z-toolbar': 'number',
  'z-rail': 'number',
  'z-window': 'number',
  'z-sheet': 'number',
  'z-guide': 'number',
  'z-popover': 'number',
  'z-tooltip': 'number',
  'z-notice': 'number',
};

/** Component tokens that a built-in theme sets directly (specification 02, section 5). */
const component = {
  'switch-bg': 'color',
  'switch-border': 'color',
  'rail-current-bg': 'color',
  'tab-bg': 'color',
  'tab-fg': 'color',
  'tab-border': 'color',
  'scroll-hint-scrim': 'color',
  'scroll-hint-chip': 'color',
  'scroll-hint-ink': 'color',
  'panel-header-height': 'length',
  'grip': 'color',
  'window-border': 'color',
  'drawer-width': 'length',
  'sheet-half': 'length',
  'sheet-tall': 'length',
  'sheet-grip': 'color',
  'tooltip-bg': 'color',
  backdrop: 'color',
  trace: 'color',
  'trace-warm': 'color',
  'dock-fill': 'color',
  socket: 'color',
  'cable-color': 'color',
  'field-1': 'color',
  'field-2': 'color',
  'field-3': 'color',
  'field-4': 'color',
  'field-5': 'color',
  'field-6': 'color',
  'field-7': 'color',
  'channel-color': 'color',
  'channel-size': 'color',
  'channel-shape': 'color',
  'channel-decoration': 'color',
  'channel-outline': 'color',
  'channel-outline-color': 'color',
  'channel-position': 'color',
  'channel-opacity': 'color',
  'channel-weight': 'color',
  'channel-style': 'color',
  'globe-fill': 'color',
  'globe-rim': 'color',
  'globe-grid': 'color',
  'globe-light': 'color',
  'globe-solid-dark': 'color',
  'globe-solid-light': 'color',
  // The glyphs of the document list: docs/ui/spec/13_shell_and_documents.md, section 7, rule 3.
  'document-topics': 'color',
  'document-club': 'color',
  'document-cast': 'color',
  'document-network': 'color',
};

/**
 * Every catalogued token: name without the prefix, to `{ kind, tier }`.
 * @type {Readonly<Record<string, { kind: string, tier: 'semantic' | 'scale' | 'component' }>>}
 */
export const TOKENS = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ Object.fromEntries(/* @__PURE__ */ tokensOf(semantic, 'semantic').concat(
  /* @__PURE__ */ tokensOf(scale, 'scale'),
  /* @__PURE__ */ tokensOf(component, 'component'),
)));

// The entries of one tier. It builds them and does nothing else.
function tokensOf(kinds, tier) {
  return Object.entries(kinds).map(([name, kind]) => [name, Object.freeze({ kind, tier })]);
}

/** Names of the tokens every built-in theme must give a value (tiers one and two). */
export const REQUIRED_TOKENS = /* @__PURE__ */ Object.freeze(/* @__PURE__ */ Object.keys(semantic).concat(/* @__PURE__ */ Object.keys(scale)));

/** Tokens the base sheet derives from others; a theme does not set them. */
export const DERIVED_TOKENS = Object.freeze([
  'accent-hover', 'accent-active', 'accent-soft', 'active-soft', 'hover', 'pressed',
  // The least height of a pressable target: nothing with a pointer, the touch target in touch mode.
  'target-min',
  // The fill of the tools over the graph: the chrome colour with the solid material, the glass of a panel otherwise.
  'chrome-bg',
]);

const LENGTH = /^(?:0|-?\d*\.?\d+(?:px|rem|em|ch|ex|vh|vw|dvh|dvw|svh|lvh|vmin|vmax|%|fr|pt)|calc\(.+\)|min\(.+\)|max\(.+\)|clamp\(.+\)|minmax\(.+\)|var\(.+\))$/i;
const NUMBER = /^(?:-?\d*\.?\d+|calc\(.+\)|var\(.+\))$/;
const TIME = /^(?:-?\d*\.?\d+m?s|var\(.+\))$/i;
const COLOR_FUNCTION = /^(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark|var)\(/i;
const HEX = /^#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/**
 * Whether `value` is plausible for a token kind. The check is a guard against
 * mistakes such as a length for a colour, not a CSS parser.
 * @param {string} kind
 * @param {string} value
 * @returns {boolean}
 */
export function valueMatchesKind(kind, value) {
  const text = String(value ?? '').trim();
  if (!text) return false;
  switch (kind) {
    case 'color':
      if (HEX.test(text) || COLOR_FUNCTION.test(text)) return true;
      if (LENGTH.test(text) || NUMBER.test(text) || TIME.test(text)) return false;
      return /^[a-z]+$/i.test(text);
    case 'length':
      return LENGTH.test(text);
    case 'number':
      return NUMBER.test(text);
    case 'time':
      return TIME.test(text);
    case 'space':
      return text.split(/\s+/).every((part) => LENGTH.test(part));
    default:
      return true;
  }
}

/**
 * The CSS custom property name of a token.
 * @param {string} name - Token name with or without the prefix.
 * @returns {string}
 */
export function tokenProperty(name) {
  const text = String(name);
  return text.startsWith('--') ? text : `${TOKEN_PREFIX}${text}`;
}
