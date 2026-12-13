/**
 * The surface material: whether panels, bars and menus over the canvas are
 * glass (translucent with a backdrop blur) or solid.
 *
 * Specification: docs/ui/spec/02_themes_and_tokens.md, section 7.
 */
import { parseColor, relativeLuminance } from './contrast.js';
import { tokenProperty } from './tokens.js';

const CHOICES = Object.freeze(['glass', 'solid', 'auto']);
const CONFIG_KEYS = Object.freeze(['blur', 'opacity', 'enforceContrast']);

/**
 * Chooses and applies the surface material of one scope.
 *
 * The manager writes `data-surface` (the material in effect, `glass` or
 * `solid`) on its element, and the tokens `--helios-ui-blur` and
 * `--helios-ui-surface-opacity` when they differ from the theme's.
 * Containers copy `resolved` to `data-material` on each surface they hold.
 *
 * @public
 */
export class SurfaceManager {
  #element;
  #choice = 'auto';
  #resolved = 'glass';
  #blur = null;
  #opacity = null;
  #enforceContrast = true;
  #canvasLuminance = null;
  #theme;
  #settings = null;
  #settingsKey;
  #unsubscribe = [];
  #listeners = new Set();
  #media = null;
  #mediaListener = null;

  /**
   * @param {object} [options]
   * @param {Element | null} [options.element] - The scope element.
   * @param {'glass' | 'solid' | 'auto'} [options.choice='auto']
   * @param {import('./Theme.js').ThemeManager | null} [options.theme] - Gives the scheme and the theme's opacity floor.
   * @param {object | null} [options.settings] - A settings store; the key `ui.surface` is followed and written when present.
   * @param {string} [options.settingsKey='ui.surface']
   */
  constructor({ element = null, choice = 'auto', theme = null, settings = null, settingsKey = 'ui.surface' } = {}) {
    this.#element = element;
    this.#settingsKey = settingsKey;
    const view = element?.ownerDocument?.defaultView ?? globalThis;
    try {
      this.#media = view.matchMedia?.('(prefers-reduced-transparency: reduce)') ?? null;
    } catch {
      this.#media = null;
    }
    this.#mediaListener = () => { if (this.#choice === 'auto') this.#apply(); };
    this.#media?.addEventListener?.('change', this.#mediaListener);
    this.#choice = CHOICES.includes(choice) ? choice : 'auto';
    this.#theme = theme ?? null;
    this.#themeUnsubscribe = theme?.subscribe ? theme.subscribe(() => this.#apply()) : null;
    this.#apply({ silent: true });
    this.attachSettings(settings);
  }

  /**
   * Follows a theme manager: its scheme, its material and its opacity floor.
   * A workspace gives the manager of its scope, which is made when the
   * workspace enters the page.
   * @param {import('./Theme.js').ThemeManager | null} theme - `null`: no theme is followed.
   */
  attachTheme(theme) {
    if ((theme ?? null) === this.#theme) return;
    this.#themeUnsubscribe?.();
    this.#theme = theme ?? null;
    this.#themeUnsubscribe = theme?.subscribe ? theme.subscribe(() => this.#apply()) : null;
    this.#apply();
  }

  #themeUnsubscribe = null;

  /** The chosen material: `'glass'`, `'solid'` or `'auto'`. @returns {string} */
  get choice() { return this.#choice; }

  /** The material in effect. @returns {'glass' | 'solid'} */
  get resolved() { return this.#resolved; }

  /** The configured blur in pixels, or `null` for the theme's. @returns {number | null} */
  get blur() { return this.#blur; }

  /** The opacity in effect, after the contrast rule. @returns {number | null} */
  get opacity() { return this.#effectiveOpacity(); }

  /**
   * Follows a settings store: reads the surface key, follows changes and writes it from `set`.
   * @param {object | null} settings
   */
  attachSettings(settings) {
    this.#settingsUnsubscribe?.();
    this.#settingsUnsubscribe = null;
    this.#settings = settings ?? null;
    if (!settings || !settings.entry?.(this.#settingsKey)) return;
    const follow = (value) => {
      const next = CHOICES.includes(value) ? value : 'auto';
      if (next === this.#choice) return;
      this.#choice = next;
      this.#apply();
    };
    this.#settingsUnsubscribe = settings.subscribe(this.#settingsKey, (change) => follow(change?.value));
    follow(settings.get(this.#settingsKey));
  }

  #settingsUnsubscribe = null;

  /**
   * Chooses the material.
   * @param {'glass' | 'solid' | 'auto'} choice
   * @param {{ source?: string }} [options]
   * @throws {TypeError} For any other value.
   */
  set(choice, { source = 'ui' } = {}) {
    if (!CHOICES.includes(choice)) {
      throw new TypeError(`Helios UI: the surface material is "glass", "solid" or "auto", not "${choice}".`);
    }
    const changed = choice !== this.#choice;
    this.#choice = choice;
    this.#apply();
    if (changed && this.#settings?.entry?.(this.#settingsKey)) {
      this.#settings.set(this.#settingsKey, choice, { source, reason: 'surface' });
    }
  }

  /**
   * Sets the blur and tint of glass.
   * @param {{ blur?: number, opacity?: number, enforceContrast?: boolean }} options - `blur` in pixels, zero or more. `opacity` from 0 to 1. `enforceContrast: false` turns off the rule that keeps glass readable over a canvas of the opposite scheme.
   * @throws {TypeError} For an unknown option or a value of the wrong type.
   * @throws {RangeError} For a number out of range.
   */
  configure(options = {}) {
    if (!options || typeof options !== 'object') throw new TypeError('Helios UI: surface.configure takes an object.');
    for (const key of Object.keys(options)) {
      if (!CONFIG_KEYS.includes(key)) throw new TypeError(`Helios UI: surface.configure has no option "${key}".`);
    }
    const { blur, opacity, enforceContrast } = options;
    if (blur !== undefined && blur !== null) {
      if (typeof blur !== 'number' || Number.isNaN(blur)) throw new TypeError('Helios UI: surface blur must be a number of pixels.');
      if (blur < 0 || !Number.isFinite(blur)) throw new RangeError('Helios UI: surface blur must be zero or more.');
    }
    if (opacity !== undefined && opacity !== null) {
      if (typeof opacity !== 'number' || Number.isNaN(opacity)) throw new TypeError('Helios UI: surface opacity must be a number.');
      if (opacity < 0 || opacity > 1) throw new RangeError('Helios UI: surface opacity must be between 0 and 1.');
    }
    if (enforceContrast !== undefined && typeof enforceContrast !== 'boolean') {
      throw new TypeError('Helios UI: enforceContrast must be true or false.');
    }
    if (blur !== undefined) this.#blur = blur;
    if (opacity !== undefined) this.#opacity = opacity;
    if (enforceContrast !== undefined) this.#enforceContrast = enforceContrast;
    this.#apply();
  }

  /**
   * Tells the manager the colour of the canvas behind the glass.
   * @param {string | number[] | null} color - A CSS colour or channel array; `null` when unknown.
   */
  setCanvasBackground(color) {
    const rgba = color == null ? null : parseColor(color);
    const luminance = rgba ? relativeLuminance(rgba) : null;
    if (luminance === this.#canvasLuminance) return;
    this.#canvasLuminance = luminance;
    this.#apply();
  }

  /**
   * Calls `listener({ choice, resolved })` after each change.
   * @param {(state: { choice: string, resolved: 'glass' | 'solid' }) => void} listener
   * @returns {() => void}
   */
  subscribe(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** Stops following the system, the theme and the settings store. */
  destroy() {
    this.#media?.removeEventListener?.('change', this.#mediaListener);
    this.#settingsUnsubscribe?.();
    this.#themeUnsubscribe?.();
    this.#themeUnsubscribe = null;
    for (const stop of this.#unsubscribe) stop();
    this.#unsubscribe = [];
    this.#listeners.clear();
    const element = this.#element;
    element?.removeAttribute?.('data-surface');
    element?.style?.removeProperty?.(tokenProperty('blur'));
    element?.style?.removeProperty?.(tokenProperty('surface-opacity'));
  }

  #themeNumber(token) {
    const value = Number.parseFloat(this.#theme?.definition?.tokens?.[token]);
    return Number.isFinite(value) ? value : null;
  }

  #effectiveOpacity() {
    const base = this.#opacity ?? this.#themeNumber('surface-opacity');
    if (base == null) return null;
    if (!this.#enforceContrast || this.#canvasLuminance == null) return base;
    const dark = (this.#theme?.scheme ?? 'dark') === 'dark';
    const opposite = dark ? this.#canvasLuminance > 0.4 : this.#canvasLuminance < 0.4;
    if (!opposite) return base;
    return Math.max(base, this.#themeNumber('surface-opacity-min') ?? base);
  }

  #apply({ silent = false } = {}) {
    const themeMaterial = this.#theme?.definition?.surface?.material;
    let resolved = this.#choice;
    if (resolved === 'auto') {
      resolved = themeMaterial === 'solid' ? 'solid' : (this.#media?.matches ? 'solid' : 'glass');
    }
    const previous = this.#resolved;
    this.#resolved = resolved;
    const element = this.#element;
    if (element?.setAttribute) {
      element.setAttribute('data-surface', resolved);
      const style = element.style;
      if (style?.setProperty) {
        if (this.#blur == null) style.removeProperty(tokenProperty('blur'));
        else style.setProperty(tokenProperty('blur'), `${this.#blur}px`);
        const opacity = this.#effectiveOpacity();
        const themeOpacity = this.#themeNumber('surface-opacity');
        if (opacity == null || opacity === themeOpacity) style.removeProperty(tokenProperty('surface-opacity'));
        else style.setProperty(tokenProperty('surface-opacity'), String(opacity));
      }
    }
    if (silent) return;
    const state = { choice: this.#choice, resolved };
    for (const listener of [...this.#listeners]) listener(state);
    if (previous !== resolved && element?.dispatchEvent) {
      const Event = element.ownerDocument?.defaultView?.CustomEvent ?? globalThis.CustomEvent;
      if (typeof Event === 'function') {
        element.dispatchEvent(new Event('helios-surface-change', { detail: state, bubbles: true, composed: true }));
      }
    }
  }
}
