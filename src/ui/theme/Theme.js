/**
 * Themes: the table of defined themes, the compiler that turns a theme into
 * CSS custom properties, and the `ThemeManager` that applies a theme to a scope.
 *
 * Specification: docs/ui/spec/02_themes_and_tokens.md, section 9.
 */
import { TOKENS, tokenProperty, valueMatchesKind } from './tokens.js';
import { darkTheme } from './dark.js';
import { lightTheme } from './light.js';
import { highContrastTheme } from './highContrast.js';

/**
 * @typedef {object} ThemeDefinition
 * @property {string} [extends] - Name of the theme to start from. Default `'dark'`.
 * @property {'dark' | 'light'} [scheme] - Colour scheme. Default: the parent's.
 * @property {Record<string, string>} [tokens] - Token name without the prefix, to a CSS value.
 * @property {Record<string, string>} [components] - Component tokens the theme sets directly.
 * @property {{ material?: 'glass' | 'solid' | 'auto', blur?: number, opacity?: number, minOpacity?: number }} [surface]
 * @property {'comfortable' | 'compact'} [density]
 * @property {{ background?: string }} [canvas] - Default canvas background while the theme is active.
 */

/**
 * @typedef {object} ResolvedTheme
 * @property {string} name
 * @property {'dark' | 'light'} scheme
 * @property {Record<string, string>} tokens
 * @property {Record<string, string>} components
 * @property {{ material: string, blur?: number, opacity?: number, minOpacity?: number }} surface
 * @property {string | undefined} density
 * @property {{ background?: string }} canvas
 */

const THEME_NAME = /^[a-z][a-z0-9-]*$/i;
const BUILT_IN = Object.freeze(['dark', 'light', 'high-contrast']);

// The page-wide theme table. `defineTheme` writes it; the theme sheet reads it.
const globalThemes = new Map([
  ['dark', darkTheme],
  ['light', lightTheme],
  ['high-contrast', highContrastTheme],
]);
// Themes that belong to one scope only: `${scopeId} ${name}` to a resolved theme.
const localThemes = new Map();
const liveManagers = new Set();
const sheets = new Set();
const sheetByDocument = new WeakMap();
const defaultManagers = new WeakMap();
let cssCache = null;
let scopeCounter = 0;
const warned = new Set();

function warnOnce(key, message) {
  if (warned.has(key)) return;
  warned.add(key);
  console.warn(message);
}

function validateDefinition(name, definition) {
  if (typeof name !== 'string' || !THEME_NAME.test(name)) {
    throw new TypeError(`Helios UI: "${name}" is not a valid theme name. Use letters, digits and hyphens.`);
  }
  if (name === 'auto') throw new TypeError('Helios UI: "auto" follows the system and cannot be defined.');
  if (!definition || typeof definition !== 'object') {
    throw new TypeError(`Helios UI: the definition of theme "${name}" must be an object.`);
  }
  if (definition.scheme != null && definition.scheme !== 'dark' && definition.scheme !== 'light') {
    throw new TypeError(`Helios UI: theme "${name}" has scheme "${definition.scheme}". Use "dark" or "light".`);
  }
  for (const group of ['tokens', 'components']) {
    for (const [token, value] of Object.entries(definition[group] ?? {})) {
      const known = TOKENS[token];
      if (known && !valueMatchesKind(known.kind, value)) {
        throw new TypeError(`Helios UI: theme "${name}" gives "${value}" for the ${known.kind} token "${token}".`);
      }
    }
  }
}

function globalLookup(name) {
  return globalThemes.get(name) ?? null;
}

/**
 * Resolves a theme through its `extends` chain into flat token tables.
 * @param {string} name
 * @param {(name: string) => ThemeDefinition | null} [lookup] - Where definitions come from. Default: the page-wide table.
 * @returns {ResolvedTheme}
 * @throws {RangeError} For an unknown name.
 * @throws {Error} When the chain refers back to itself.
 */
export function resolveTheme(name, lookup = globalLookup) {
  const chain = [];
  const seen = new Set();
  let current = name;
  while (current != null) {
    if (seen.has(current)) {
      throw new Error(`Helios UI: theme "${name}" extends itself through ${[...seen, current].join(' > ')}.`);
    }
    seen.add(current);
    const definition = lookup(current) ?? globalLookup(current);
    if (!definition) throw new RangeError(`Helios UI: no theme is named "${current}".`);
    chain.unshift(definition);
    if (definition === darkTheme) break;
    if (definition.extends != null) {
      current = definition.extends;
    } else if (current === 'dark') {
      chain.unshift(darkTheme);   // a replaced "dark" starts from the built-in one
      break;
    } else {
      current = 'dark';
    }
  }
  const resolved = { name, scheme: 'dark', tokens: {}, components: {}, surface: { material: 'auto' }, density: undefined, canvas: {} };
  for (const definition of chain) {
    const own = definition.tokens ?? {};
    const surface = definition.surface ?? {};
    if (definition.scheme) resolved.scheme = definition.scheme;
    Object.assign(resolved.tokens, own);
    Object.assign(resolved.components, definition.components ?? {});
    Object.assign(resolved.surface, surface);
    if (surface.opacity != null && !('surface-opacity' in own)) resolved.tokens['surface-opacity'] = String(surface.opacity);
    if (surface.minOpacity != null && !('surface-opacity-min' in own)) resolved.tokens['surface-opacity-min'] = String(surface.minOpacity);
    if (surface.blur != null && !('blur' in own)) resolved.tokens.blur = `${surface.blur}px`;
    if (definition.density) resolved.density = definition.density;
    Object.assign(resolved.canvas, definition.canvas ?? {});
  }
  resolved.tokens.scheme = resolved.scheme;
  return resolved;
}

// Old token names that a host may still set: new name to old name.
const ALIASES = Object.freeze({ fg: 'text' });

/**
 * The token names of 0.12 that still work as aliases and are deprecated,
 * each with what replaces it (empty when nothing public does). They are
 * removed in 1.0.
 * @public
 * @type {Readonly<Record<string, string>>}
 */
export const DEPRECATED_TOKENS = Object.freeze({
  '--helios-ui-text': '--helios-ui-fg',
  '--helios-ui-range2-thumb': '',
  '--helios-ui-range2-marker-w': '',
  '--helios-inspector-pressed-bg': '--helios-ui-selected-bg',
  '--helios-inspector-pressed-fg': '--helios-ui-selected-fg',
});

/**
 * The deprecated token names (`DEPRECATED_TOKENS`) that have a value on an
 * element: set on it or inherited from an ancestor, such as the root of the
 * page. It reads the computed style once; call it once when an interface
 * starts, never per update. The deprecated layer warns once per name it
 * returns.
 * @public
 * @param {Element | null} element - The root of an interface: a workspace.
 * @returns {Array<{ name: string, instead: string }>} One entry per name that is set; empty when none is, or where styles cannot be computed (Node).
 * @example
 * for (const { name, instead } of deprecatedTokensSet(workspace)) console.warn(`${name} is deprecated. Use ${instead}.`);
 */
export function deprecatedTokensSet(element) {
  const view = element?.ownerDocument?.defaultView;
  if (!element || typeof view?.getComputedStyle !== 'function') return [];
  const style = view.getComputedStyle(element);
  const found = [];
  for (const [name, instead] of Object.entries(DEPRECATED_TOKENS)) {
    if (style.getPropertyValue(name).trim()) found.push({ name, instead });
  }
  return found;
}

/**
 * Compiles a resolved theme to one CSS rule.
 * @param {ResolvedTheme} theme
 * @param {string} selector
 * @returns {string}
 */
export function compileTheme(theme, selector) {
  const lines = [];
  for (const [token, value] of Object.entries({ ...theme.tokens, ...theme.components })) {
    const alias = ALIASES[token];
    lines.push(`  ${tokenProperty(token)}: ${alias ? `var(${tokenProperty(alias)}, ${value})` : value};`);
  }
  return `${selector} {\n${lines.join('\n')}\n}`;
}

function buildCss() {
  // The root of the tree: the document's root element, or the host of a shadow root the sheet is adopted into
  // (an interface made with `isolate: true`), where `:root` matches nothing. `:host` is not put inside `:where`:
  // not every browser matches the host through it.
  const root = ':where(:root), :host';
  const parts = [
    compileTheme(resolveTheme('dark'), root),
    `@media (prefers-color-scheme: light) {\n${compileTheme(resolveTheme('light'), root)}\n}`,
    `@media (prefers-contrast: more) {\n${compileTheme(resolveTheme('high-contrast'), root)}\n}`,
  ];
  // The 0.12 root a host writes itself, `<div class="helios-ui" data-theme="light">`: what the library draws
  // inside it, outside any scope, takes that theme (14, section 7 and 10). Before the scopes' rules, which win
  // at the same specificity; the workspace and the scope, which carry both names, are themed by their manager.
  for (const name of globalThemes.keys()) {
    parts.push(compileTheme(resolveTheme(name), `:where(.helios-ui[data-theme="${name}"]:not(.helios-workspace, .helios-scope))`));
  }
  for (const name of globalThemes.keys()) {
    parts.push(compileTheme(resolveTheme(name), `:where([data-helios-theme="${name}"])`));
  }
  for (const [key, theme] of localThemes) {
    const [scopeId, name] = key.split(' ');
    parts.push(compileTheme(theme, `:where([data-helios-theme="${name}"][data-helios-theme-scope="${scopeId}"])`));
  }
  return parts.join('\n');
}

/**
 * The CSS of every defined theme.
 * @returns {string}
 */
export function themeCss() {
  cssCache ??= buildCss();
  return cssCache;
}

/**
 * The constructable style sheet that holds every theme, for one document.
 * Returns `null` where constructable sheets do not exist (Node).
 * @param {Document} doc
 * @returns {CSSStyleSheet | null}
 */
export function themeSheetFor(doc) {
  const Sheet = doc?.defaultView?.CSSStyleSheet ?? globalThis.CSSStyleSheet;
  if (!doc || typeof Sheet !== 'function') return null;
  let sheet = sheetByDocument.get(doc);
  if (!sheet) {
    sheet = new Sheet();
    sheet.replaceSync(themeCss());
    sheetByDocument.set(doc, sheet);
    sheets.add(new WeakRef(sheet));
  }
  return sheet;
}

function refreshSheets() {
  cssCache = null;
  for (const ref of sheets) {
    const sheet = ref.deref();
    if (!sheet) sheets.delete(ref);
    else sheet.replaceSync(themeCss());
  }
  for (const manager of liveManagers) manager.refresh();
}

/**
 * Defines a theme for the whole page, or replaces one of the same name. Every
 * scope that uses the name is updated.
 *
 * @public
 * @param {string} name - Letters, digits and hyphens. Not `'auto'`.
 * @param {ThemeDefinition} definition
 * @returns {() => void} Removes the theme. Removing a built-in name restores the built-in.
 * @throws {TypeError} For an invalid name, or a known token given a value of the wrong kind.
 * @throws {Error} When `extends` forms a cycle.
 * @example
 * defineTheme('lab', { extends: 'dark', tokens: { accent: '#00d4ff', radius: '10px' } });
 */
export function defineTheme(name, definition) {
  validateDefinition(name, definition);
  const previous = globalThemes.get(name);
  const stored = Object.freeze({ ...definition });
  globalThemes.set(name, stored);
  try {
    resolveTheme(name);
  } catch (error) {
    if (previous) globalThemes.set(name, previous);
    else globalThemes.delete(name);
    throw error;
  }
  refreshSheets();
  return () => {
    if (globalThemes.get(name) !== stored) return;
    const builtIn = { dark: darkTheme, light: lightTheme, 'high-contrast': highContrastTheme }[name];
    if (builtIn) globalThemes.set(name, builtIn);
    else globalThemes.delete(name);
    refreshSheets();
  };
}

/**
 * Names of the themes defined for the whole page, built-ins first.
 * @public
 * @returns {string[]}
 */
export function themeNames() {
  return [...globalThemes.keys()];
}

/**
 * Whether a theme of this name is defined for the whole page.
 * @param {string} name
 * @returns {boolean}
 */
export function hasTheme(name) {
  return globalThemes.has(name);
}

function mediaQuery(view, query) {
  try {
    return view?.matchMedia?.(query) ?? null;
  } catch {
    return null;
  }
}

/**
 * Applies a theme to one scope: a workspace, a `<helios-scope>` or the document.
 *
 * It writes `data-helios-theme` (the theme in effect) and `data-helios-scheme`
 * on its element, follows the system when the theme is `'auto'`, keeps the
 * settings key `ui.theme` in step when a settings store is given, and dispatches
 * `helios-theme-change` on the element when the theme in effect changes.
 *
 * @public
 */
export class ThemeManager {
  #element;
  #name = 'auto';
  #resolved = 'dark';
  #scheme = 'dark';
  #definition = null;
  #listeners = new Set();
  #themes;
  #settings;
  #settingsKey;
  #unsubscribeSettings = null;
  #unsubscribeThemes = null;
  #media = [];
  #scopeId = null;
  #localKey = null;
  #destroyed = false;

  /**
   * @param {object} [options]
   * @param {Element | null} [options.element] - The scope element. `null` applies to the document's root element.
   * @param {Document} [options.document] - The document, when there is no element.
   * @param {string} [options.name='auto'] - The theme to start with.
   * @param {{ get(name: string): ThemeDefinition | undefined, list(): Array<[string, ThemeDefinition]> | string[], subscribe?(callback: () => void): () => void } | null} [options.themes] - Themes of this scope only (a registry collection).
   * @param {object | null} [options.settings] - A settings store. When it has the key, the manager follows and writes it.
   * @param {string} [options.settingsKey='ui.theme']
   */
  constructor({ element = null, document: doc = null, name = 'auto', themes = null, settings = null, settingsKey = 'ui.theme' } = {}) {
    this.#element = element;
    this.document = doc ?? element?.ownerDocument ?? globalThis.document ?? null;
    this.#themes = themes;
    this.#settingsKey = settingsKey;
    liveManagers.add(this);
    const view = this.document?.defaultView ?? globalThis;
    for (const query of ['(prefers-color-scheme: light)', '(prefers-contrast: more)']) {
      const media = mediaQuery(view, query);
      if (!media) continue;
      const listener = () => { if (this.#name === 'auto') this.#apply(); };
      media.addEventListener?.('change', listener);
      this.#media.push({ media, listener });
    }
    this.#unsubscribeThemes = themes?.subscribe?.(() => this.refresh()) ?? null;
    this.#name = this.#known(name) ? name : 'auto';
    this.#apply({ silent: true });
    this.attachSettings(settings);
  }

  /** The chosen theme, which may be `'auto'`. @returns {string} */
  get name() { return this.#name; }

  /** The theme in effect: never `'auto'`. @returns {string} */
  get resolved() { return this.#resolved; }

  /** The colour scheme of the theme in effect. @returns {'dark' | 'light'} */
  get scheme() { return this.#scheme; }

  /** The resolved definition of the theme in effect. @returns {ResolvedTheme | null} */
  get definition() { return this.#definition; }

  /** The element the theme is applied to. @returns {Element | null} */
  get element() { return this.#element ?? this.document?.documentElement ?? null; }

  /**
   * Follows a settings store: reads the theme key now, follows later changes
   * and writes the key from `set`. Pass `null` to stop.
   * @param {object | null} settings
   * @param {object} [options]
   * @param {boolean} [options.defaults=true] - `false`: only a choice is followed. A key that is at its default is not read now, so the manager keeps the theme it has, and a change of the default itself (a change with the source `'default'`) is not followed. For a scope whose host gave it a theme to start with.
   */
  attachSettings(settings, { defaults = true } = {}) {
    this.#unsubscribeSettings?.();
    this.#unsubscribeSettings = null;
    this.#settings = settings ?? null;
    if (!settings || !settings.entry?.(this.#settingsKey)) return;
    const follow = (value) => {
      const next = typeof value === 'string' && value ? value : 'auto';
      if (next === this.#name) return;
      if (!this.#known(next)) {
        warnOnce(`theme:${next}`, `Helios UI: the saved theme "${next}" is not defined here. Using "auto".`);
        this.#name = 'auto';
      } else {
        this.#name = next;
      }
      this.#apply();
    };
    this.#unsubscribeSettings = settings.subscribe(this.#settingsKey, (change) => {
      if (!defaults && change?.source === 'default') return;
      follow(change?.value);
    });
    if (defaults || settings.status?.(this.#settingsKey)?.state !== 'default') follow(settings.get(this.#settingsKey));
  }

  /**
   * Chooses a theme.
   * @param {string} name - A defined theme name or `'auto'`.
   * @param {{ source?: string, persist?: boolean }} [options] - `source` is passed to the settings store (default `'ui'`). `persist: false` leaves the settings key alone. Otherwise the key is written when the name changes, and also when the name is the one shown but the key is at its default: a theme that was only shown (the one read from the page) becomes a choice. The write is marked as a choice (`trackOverride: true`) whatever the source, so a store that does not count a `'restore'` as one (the state registry of Helios) keeps it.
   * @throws {RangeError} For an unknown name.
   */
  set(name, { source = 'ui', persist = true } = {}) {
    if (!this.#known(name)) throw new RangeError(`Helios UI: no theme is named "${name}".`);
    const changed = name !== this.#name;
    this.#name = name;
    this.#apply();
    const settings = persist && this.#settings?.entry?.(this.#settingsKey) ? this.#settings : null;
    if (settings && (changed || settings.status?.(this.#settingsKey)?.state === 'default')) {
      settings.set(this.#settingsKey, name, { source, reason: 'theme', trackOverride: true });
    }
  }

  /**
   * Switches between `dark` and `light`. From `auto` or any other theme it
   * switches to the opposite of the scheme in effect.
   * @returns {string} The new theme name.
   */
  toggle() {
    const next = this.#scheme === 'dark' ? 'light' : 'dark';
    this.set(next);
    return next;
  }

  /**
   * Names of the themes available to this scope: the page-wide ones, then the scope's own.
   * @returns {string[]}
   */
  list() {
    const names = new Set(themeNames());
    for (const item of this.#themes?.list?.() ?? []) names.add(Array.isArray(item) ? item[0] : (item?.id ?? item));
    return [...names];
  }

  /**
   * The computed value of a token on the scope's element, for drawing on a canvas.
   * @param {string} name - Token name with or without the prefix.
   * @returns {string}
   */
  token(name) {
    const element = this.element;
    const view = element?.ownerDocument?.defaultView;
    if (!element || !view?.getComputedStyle) {
      return this.#definition?.tokens[name] ?? this.#definition?.components[name] ?? '';
    }
    return view.getComputedStyle(element).getPropertyValue(tokenProperty(name)).trim();
  }

  /**
   * Calls `listener({ name, resolved, scheme })` after each change.
   * @param {(state: { name: string, resolved: string, scheme: 'dark' | 'light' }) => void} listener
   * @returns {() => void} Stops the calls.
   */
  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Applies the theme again, after a definition changed. */
  refresh() {
    if (!this.#destroyed) this.#apply({ force: true });
  }

  /** Stops following the system and the settings store, and clears the element's theme attributes. */
  destroy() {
    this.#destroyed = true;
    liveManagers.delete(this);
    this.#unsubscribeSettings?.();
    this.#unsubscribeThemes?.();
    for (const { media, listener } of this.#media) media.removeEventListener?.('change', listener);
    this.#media = [];
    this.#listeners.clear();
    this.#dropLocal();
    const element = this.#element;
    if (element) {
      element.removeAttribute?.('data-helios-theme');
      element.removeAttribute?.('data-helios-scheme');
      element.removeAttribute?.('data-helios-theme-scope');
    }
  }

  #lookup = (name) => this.#themes?.get?.(name) ?? globalLookup(name);

  #known(name) {
    return name === 'auto' || Boolean(this.#lookup(name));
  }

  #resolveAuto() {
    const [light, contrast] = this.#media.map((entry) => entry.media.matches);
    if (this.#media.length === 2 && contrast) return 'high-contrast';
    return light ? 'light' : 'dark';
  }

  #dropLocal() {
    if (this.#localKey && localThemes.delete(this.#localKey)) {
      this.#localKey = null;
      refreshSheets();
    }
    this.#localKey = null;
  }

  #apply({ silent = false, force = false } = {}) {
    let resolvedName = this.#name === 'auto' ? this.#resolveAuto() : this.#name;
    if (!this.#lookup(resolvedName)) resolvedName = 'dark';
    const definition = resolveTheme(resolvedName, this.#lookup);
    const isLocal = Boolean(this.#themes?.get?.(resolvedName)) && this.#themes.get(resolvedName) !== globalLookup(resolvedName);
    const previous = this.#resolved;
    const previousScheme = this.#scheme;
    this.#resolved = resolvedName;
    this.#scheme = definition.scheme;
    this.#definition = definition;

    const element = this.#element;
    const root = element ?? (this.#name === 'auto' ? null : this.document?.documentElement ?? null);
    if (!element && this.#name === 'auto') {
      this.document?.documentElement?.removeAttribute?.('data-helios-theme');
    }
    if (isLocal && element) {
      this.#scopeId ??= `s${(scopeCounter += 1)}`;
      const key = `${this.#scopeId} ${resolvedName}`;
      if (this.#localKey !== key || force) {
        if (this.#localKey && this.#localKey !== key) localThemes.delete(this.#localKey);
        this.#localKey = key;
        localThemes.set(key, definition);
        cssCache = null;
        for (const ref of sheets) ref.deref()?.replaceSync(themeCss());
      }
      element.setAttribute('data-helios-theme-scope', this.#scopeId);
    } else if (this.#localKey) {
      localThemes.delete(this.#localKey);
      this.#localKey = null;
      cssCache = null;
      for (const ref of sheets) ref.deref()?.replaceSync(themeCss());
      element?.removeAttribute?.('data-helios-theme-scope');
    }
    if (root?.setAttribute) {
      root.setAttribute('data-helios-theme', resolvedName);
      if (element) element.setAttribute('data-helios-scheme', definition.scheme);
    }

    const changed = force || previous !== resolvedName || previousScheme !== definition.scheme;
    if (silent || !changed) return;
    const state = { name: this.#name, resolved: resolvedName, scheme: definition.scheme };
    for (const listener of [...this.#listeners]) listener(state);
    const Event = this.document?.defaultView?.CustomEvent ?? globalThis.CustomEvent;
    if (element?.dispatchEvent && typeof Event === 'function') {
      element.dispatchEvent(new Event('helios-theme-change', { detail: state, bubbles: true, composed: true }));
    }
  }
}

/**
 * The theme manager of a document: what a component outside any scope gets.
 * @param {Document} [doc]
 * @returns {ThemeManager}
 */
export function defaultThemeManager(doc = globalThis.document) {
  const key = doc ?? globalThis;
  let manager = defaultManagers.get(key);
  if (!manager) {
    manager = new ThemeManager({ document: doc ?? null });
    defaultManagers.set(key, manager);
  }
  return manager;
}

/** Names of the built-in themes. */
export const BUILT_IN_THEMES = BUILT_IN;
