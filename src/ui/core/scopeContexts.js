/**
 * What a scope gives its subtree, kept in one place for the two elements
 * that are a scope: `<helios-scope>` and the workspace.
 *
 * Specification: docs/ui/spec/01_architecture.md, sections 6.2 and 6.3.
 */
import { Capabilities } from './capabilities.js';
import { FileService } from './files.js';
import { provide, unprovide } from './context.js';
import { RegistryCollection } from './registry.js';
import { OverlayLayer } from './overlay.js';
import { HeliosStatesStore } from './settings/HeliosStatesStore.js';
import { ThemeManager } from '../theme/Theme.js';

/**
 * @typedef {object} ScopeValues
 * @property {object | null} [helios] - The Helios instance. Provides `helios`, and `settings` over `helios.states`.
 * @property {object | null} [settings] - A settings store. Wins over the store made from `helios`.
 * @property {import('./registry.js').UIRegistry | null} [registry] - A registry for the subtree.
 * @property {Record<string, string> | null} [strings] - String keys to override for the subtree.
 * @property {string} [theme] - A theme name, or `'auto'`. Empty leaves the theme and the overlay layer to the surroundings.
 * @property {Capabilities | Record<string, boolean> | null} [capabilities] - The capabilities of the subtree, or the ones to set over what `helios` says: `{ files: false }`.
 * @property {import('./shortcuts.js').Shortcuts | null} [shortcuts] - The shortcuts of the subtree: a button that runs a command shows the command's shortcut.
 * @property {import('./commands.js').CommandCollection | null} [commands] - The commands of the subtree. By default those of `registry`.
 * @property {FileService | import('./files.js').FileHooks | null} [files] - How the subtree opens and saves files: a service, or the host's hooks (`{ open, save }`). Without it a scope with a Helios instance uses the browser's file chooser and downloads, and a scope without one leaves files to the surroundings.
 * @property {object | null} [documents] - The documents of a workspace: an event target with `state` (`'saved'`, `'dirty'`, `'draft'`, `'saving'` or `'error'`), `current()` and `save()`, which dispatches `helios-save-state`.
 */

/**
 * Provides the contexts of a scope on one element: `helios`, `settings`,
 * `registry`, `strings`, `commands` (the ones it is given, or those of the registry),
 * `capabilities`, `shortcuts`, `files`, and, when the scope has a theme, `theme`,
 * `overlay` and `tooltips`. A scope overrides only what it is given.
 *
 * @public
 * @example
 * const contexts = new ScopeContexts(element, { detached: false });
 * contexts.sync({ helios, theme: 'auto' });
 * // ... and when the element leaves the page:
 * contexts.release();
 */
export class ScopeContexts {
  #element;
  #detached;
  #name;
  #store = null;
  #storeStates = null;
  #settings = null;
  #themeManager = null;
  #themeGiven = null;
  #themeStore = null;
  #followsThemeKey;
  #overlay = null;
  #stringsCollection = null;
  #stringsSource = null;
  #stringsParent = null;
  #capabilities = null;
  #overrides = null;
  #files = null;
  #filesGiven = null;
  #provided = new Set();

  /**
   * @param {HTMLElement} element - The element that provides.
   * @param {object} [options]
   * @param {boolean} [options.detached=true] - `true` when the element has no box of its own: its overlay layer then covers the viewport. `false` for an element that is positioned and has a size: the layer covers the element.
   * @param {string} [options.name] - How warnings name the element. Default: its tag.
   * @param {boolean} [options.themeKey=false] - `true`: the theme of the scope follows the settings key `ui.theme` of the store the scope provides, when the key holds a choice of the user's or of a saved session, and a theme chosen through the manager is written to it. `false`: the scope has the theme it is given, whatever the key says.
   */
  constructor(element, { detached = true, name = '', themeKey = false } = {}) {
    this.#element = element;
    this.#detached = detached;
    this.#followsThemeKey = themeKey;
    this.#name = name || `<${element.localName}>`;
  }

  /** The theme manager of the scope, when it has a theme. @returns {ThemeManager | null} */
  get themeManager() { return this.#themeManager; }

  /** The overlay layer of the scope, when it has a theme. @returns {OverlayLayer | null} */
  get overlay() { return this.#overlay; }

  /** The settings store the scope provides, or `null`. @returns {object | null} */
  get settings() { return this.#settings; }

  /** The capabilities the scope made, when it has a Helios instance or sets capabilities. @returns {Capabilities | null} */
  get capabilities() { return this.#capabilities; }

  /** The file service the scope provides, or `null`. @returns {FileService | null} */
  get files() { return this.#files; }

  /**
   * Makes the contexts follow the values. Called again whenever one changes.
   * @param {ScopeValues} values
   * @param {() => (import('./registry.js').UIRegistry | null | undefined)} [outerRegistry] - Gives the registry of the surroundings, for a scope without one of its own. Called only when it is needed.
   */
  sync({ helios = null, settings = null, registry = null, strings = null, theme = '', capabilities = null, shortcuts = null, commands = null, documents = null, files = null } = {}, outerRegistry = () => null) {
    const element = this.#element;
    this.#set('helios', helios);
    this.#set('registry', registry);
    this.#set('commands', commands ?? registry?.commands);
    this.#set('shortcuts', shortcuts);
    this.#set('documents', documents);
    this.#syncCapabilities(helios, capabilities, Boolean(documents));
    this.#syncFiles(helios, files);

    let store = settings;
    const states = helios?.states ?? null;
    if (!store && states) {
      if (this.#storeStates !== states) {
        this.#store = new HeliosStatesStore(states);
        this.#storeStates = states;
      }
      store = this.#store;
    }
    this.#settings = store ?? null;
    this.#set('settings', store);

    if (strings) {
      const parent = (registry ?? outerRegistry())?.strings ?? null;
      if (this.#stringsSource !== strings || this.#stringsParent !== parent) {
        this.#stringsCollection = new RegistryCollection('strings', { parent, keyed: true, entries: Object.entries(strings) });
        this.#stringsSource = strings;
        this.#stringsParent = parent;
      }
      this.#set('strings', this.#stringsCollection);
    } else {
      this.#stringsCollection = null;
      this.#stringsSource = null;
      this.#set('strings', registry?.strings);
    }

    if (theme) {
      const themes = (registry ?? outerRegistry())?.themes ?? null;
      this.#themeManager ??= new ThemeManager({ element, themes });
      const known = theme === 'auto' || this.#themeManager.list().includes(theme);
      if (!known) console.warn(`Helios UI: ${this.#name} has no theme named "${theme}". Using "auto".`);
      // Only a value that changed is applied: a theme chosen through the manager stays until the scope is given another.
      if (theme !== this.#themeGiven) {
        this.#themeGiven = theme;
        this.#themeManager.set(known ? theme : 'auto', { persist: false });
      }
      // After the theme that was given: a choice the store holds is the theme of the scope.
      if (this.#followsThemeKey && this.#themeStore !== this.#settings) {
        this.#themeStore = this.#settings;
        this.#themeManager.attachSettings(this.#settings, { defaults: false });
      }
      if (!this.#overlay) {
        this.#overlay = new OverlayLayer({ host: element, detached: this.#detached });
        this.#overlay.tooltips.delegate(element);
      }
      this.#set('theme', this.#themeManager);
      this.#set('overlay', this.#overlay);
      this.#set('tooltips', this.#overlay.tooltips);
    } else {
      this.#releaseTheme();
    }
  }

  /** Ends what the scope made. The element provides nothing afterwards. */
  release() {
    this.#releaseTheme();
    for (const key of ['helios', 'registry', 'settings', 'strings', 'commands', 'shortcuts', 'documents', 'capabilities', 'files']) this.#set(key, null);
    this.#settings = null;
    if (this.#filesGiven !== this.#files) this.#files?.destroy();
    this.#files = null;
    this.#filesGiven = null;
    this.#capabilities?.destroy();
    this.#capabilities = null;
    this.#overrides = null;
  }

  // Capabilities that were made elsewhere are passed on; otherwise a scope with an instance, or with
  // capabilities to set, has its own. A scope with neither leaves them to the surroundings.
  #syncCapabilities(helios, given, documents = false) {
    if (typeof given?.allows === 'function') {
      this.#capabilities?.destroy();
      this.#capabilities = null;
      this.#overrides = null;
      this.#set('capabilities', given);
      return;
    }
    if (!helios && !given) {
      this.#capabilities?.destroy();
      this.#capabilities = null;
      this.#overrides = null;
      this.#set('capabilities', null);
      return;
    }
    if (!this.#capabilities) {
      this.#capabilities = new Capabilities({ helios, overrides: given, documents });
    } else {
      this.#capabilities.helios = helios;
      this.#capabilities.documents = documents;
      if (given !== this.#overrides) {
        for (const name of Object.keys(this.#overrides ?? {})) if (!(name in (given ?? {}))) this.#capabilities.set(name, null);
        for (const [name, value] of Object.entries(given ?? {})) if (typeof value === 'boolean') this.#capabilities.set(name, value);
      }
    }
    this.#overrides = given ?? null;
    this.#set('capabilities', this.#capabilities);
  }

  // A service that was made elsewhere is passed on. The hooks of a host get a service of their own, and a
  // scope with an instance and no hooks has the browser's chooser and downloads. A scope with neither leaves
  // files to the surroundings.
  #syncFiles(helios, given) {
    if (given === this.#filesGiven && (given || Boolean(helios) === Boolean(this.#files))) return;
    if (this.#files && this.#files !== this.#filesGiven) this.#files.destroy();
    this.#filesGiven = given ?? null;
    if (given instanceof FileService) this.#files = given;
    else if (given) this.#files = new FileService({ open: given.open ?? null, save: given.save ?? null, document: this.#element.ownerDocument });
    else this.#files = helios ? new FileService({ document: this.#element.ownerDocument }) : null;
    this.#set('files', this.#files);
  }

  #releaseTheme() {
    this.#themeManager?.destroy();
    this.#themeManager = null;
    this.#themeGiven = null;
    this.#themeStore = null;
    this.#overlay?.destroy();
    this.#overlay = null;
    for (const key of ['theme', 'overlay', 'tooltips']) this.#set(key, null);
  }

  // What the scope provides, and takes away again. What somebody else provided on the element is left alone.
  #set(key, value) {
    if (value === undefined || value === null) {
      if (this.#provided.delete(key)) unprovide(this.#element, key);
      return;
    }
    provide(this.#element, key, value);
    this.#provided.add(key);
  }
}
