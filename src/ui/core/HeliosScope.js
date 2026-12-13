/**
 * `<helios-scope>`: gives context to a subtree without the workspace shell.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 6.3.
 */
import { HeliosElement } from './HeliosElement.js';
import { ScopeContexts } from './scopeContexts.js';

/**
 * Provides Helios, settings, a theme, strings, a registry (with its
 * commands) and capabilities to the components inside it. It draws nothing
 * of its own.
 *
 * A scope overrides only what it is given: a scope with only `theme` set
 * leaves `settings` to the scope or workspace around it.
 *
 * @public
 * @example
 * <helios-scope id="controls" theme="light">
 *   <helios-setting key="behaviors.labels.mode"></helios-setting>
 * </helios-scope>
 * <script type="module">
 *   document.querySelector('#controls').helios = helios;
 * </script>
 */
export class HeliosScope extends HeliosElement {
  static tag = 'helios-scope';

  static properties = {
    /** The Helios instance. Provides `helios`, and `settings` over `helios.states`. */
    helios: { type: Object, attribute: false, default: null },
    /** A settings store, for use without Helios. Wins over the store made from `helios`. */
    settings: { type: Object, attribute: false, default: null },
    /** A theme name for the subtree. Empty leaves the theme to the surroundings. */
    theme: { type: String, default: '' },
    /** String keys to override for the subtree: `{ 'panel.close': 'Dismiss {name}' }`. */
    strings: { type: Object, attribute: false, default: null },
    /** A registry for the subtree. */
    registry: { type: Object, attribute: false, default: null },
    /** Capabilities to set over what the Helios instance says: `{ files: false }`. Or the capabilities of a workspace, to share them. */
    capabilities: { type: Object, attribute: false, default: null },
    /** The shortcuts of a workspace, so that buttons in the subtree show the shortcuts of their commands. */
    shortcuts: { type: Object, attribute: false, default: null },
    /** The commands of a workspace, so that tools and buttons in the subtree run them. Without it: the commands of the registry. */
    commands: { type: Object, attribute: false, default: null },
    /** The documents of a workspace (its save state, and `save()`), so that a status bar in the subtree shows whether the work is saved. */
    documents: { type: Object, attribute: false, default: null },
    /** How the subtree opens and saves files: the host's hooks (`{ open({ accept, purpose }), save(blob, name, { purpose }) }`), or the file service of a workspace. Without it: the browser's file chooser and downloads. */
    files: { type: Object, attribute: false, default: null },
  };

  #contexts = new ScopeContexts(this, { detached: true });

  connected() {
    this.#sync();
  }

  disconnected() {
    this.#contexts.release();
  }

  update() {
    this.#sync();
  }

  contextChanged(key) {
    if (key === 'registry') this.#sync();
  }

  /** The theme manager of this scope, when `theme` is set. @returns {import('../theme/Theme.js').ThemeManager | null} */
  get themeManager() { return this.#contexts.themeManager; }

  #sync() {
    if (!this.isConnected) return;
    const { helios, settings, registry, strings, theme, capabilities, shortcuts, commands, documents, files } = this;
    this.#contexts.sync({ helios, settings, registry, strings, theme, capabilities, shortcuts, commands, documents, files }, () => this.context('registry'));
  }
}
