/**
 * `HeliosDocumentSwitch`: the button at the top of the navigation rail that
 * names the current document and opens the document list in a drawer.
 *
 * Specification: docs/ui/spec/13_shell_and_documents.md, section 7, "The
 * switch"; docs/ui/spec/08_bars_and_tools.md, section 6 (slot `switch`).
 * Mockup: `#document`, concepts/workspace/studio/index.html lines 34 to 36;
 * `onName`, studio.js lines 985 to 991; `renderHome`, studio.js 633 to 639.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { icon } from '../../core/icons.js';
import { HeliosDrawer } from '../../components/windows/HeliosDrawer.js';
import { createDocumentGlyph, updateDocumentGlyph } from './documentGlyph.js';
import { documentGlyphStyles } from './documentGlyph.styles.js';
import { HeliosDocumentList } from './HeliosDocumentList.js';
import { openManageDialog, showWorkspaceOverview } from './manageDialog.js';
import { documentSwitchStyles } from './HeliosDocumentSwitch.styles.js';

const isController = (value) => Boolean(value) && typeof value.list === 'function' && typeof value.current === 'function';

/**
 * The workspace switch: the glyph of the current document, its name (hidden
 * while the rail is collapsed, where the caption "Library" stands under the
 * glyph) and a small arrow. Its accessible name is "Manage workspaces ·
 * {name}", its tooltip "Workspaces · {name}".
 *
 * Pressing it opens a `HeliosDrawer` headed "Workspaces" with a
 * `HeliosDocumentList`, drawn when the drawer opens. The switch handles the
 * events of the list as the shell does: a document is opened
 * (`documents.open(id)`) after the drawer closed, "Manage" opens the dialog
 * "Manage workspace", "New workspace…" runs the command `workspace.new`,
 * "Open file…" the command `workspace.open`, and an example is opened with
 * `documents.openExample(example)`. After a document or an example was
 * opened, the overview is shown when the panel `workspace` is registered.
 *
 * A workspace with documents puts the switch in its rail by itself; it is
 * hidden while there is no controller.
 *
 * @public
 * @example
 * const rail = workspace.navigationRail;
 * const control = document.createElement('helios-document-switch');
 * control.slot = 'switch';
 * rail.append(control);
 */
export class HeliosDocumentSwitch extends HeliosElement {
  static tag = 'helios-document-switch';

  static styles = [documentGlyphStyles, documentSwitchStyles];

  static properties = {
    /** The documents: a `DocumentController`. `null`: the controller of the context `documents`. */
    documents: { type: Object, attribute: false, default: null },
  };

  #button = null;
  #glyph = null;
  #name = null;
  #caption = null;
  #drawer = null;
  #list = null;
  #followed = null;
  #stopFollowing = null;
  #releaseTooltips = null;

  render() {
    const doc = this.ownerDocument;
    this.#glyph = createDocumentGlyph(doc, { icon: 'network' });
    this.#glyph.classList.add('helios-document-switch__glyph');
    this.#name = this.el('span', { class: 'helios-document-switch__name' });
    this.#caption = this.el('span', { class: 'helios-document-switch__caption', 'aria-hidden': 'true' });
    const arrow = this.el('span', { class: 'helios-document-switch__arrow', 'aria-hidden': 'true' }, icon('chevron-down', { document: doc }));
    this.#button = this.el('button', { class: 'helios-document-switch__button', type: 'button', 'aria-expanded': 'false' },
      this.#glyph, this.#name, this.#caption, arrow);
    this.#list = this.el(HeliosDocumentList);
    this.#drawer = this.el(HeliosDrawer, { class: 'helios-document-switch__drawer', trigger: this.#button });
    this.append(this.#button, this.#drawer);
  }

  connected() {
    // The list is drawn when the drawer opens, and is not kept up to date while it is closed.
    this.listen(this.#drawer, 'helios-before-open', () => {
      this.#list.documents = this.controller;
      if (this.#list.parentNode !== this.#drawer.contentRoot) this.#drawer.contentRoot.append(this.#list);
      else this.#list.refresh();
    });
    this.listen(this.#drawer, 'helios-close', () => this.#list.remove());
    this.listen(this.#list, 'helios-document-open', (event) => this.#open(event.detail?.id));
    this.listen(this.#list, 'helios-document-manage', (event) => this.#manage(event.detail?.id));
    this.listen(this.#list, 'helios-document-new', () => this.#command('workspace.new'));
    this.listen(this.#list, 'helios-document-import', () => this.#command('workspace.open'));
    this.listen(this.#list, 'helios-example-open', (event) => this.#openExample(event.detail?.example));
    this.#releaseTooltips = this.context('tooltips')?.delegate(this) ?? null;
    this.#follow();
  }

  disconnected() {
    this.#unfollow();
    this.#releaseTooltips?.();
    this.#releaseTooltips = null;
  }

  contextChanged(key) {
    if (!this.isConnected) return;
    if (key === 'tooltips') {
      this.#releaseTooltips?.();
      this.#releaseTooltips = this.context('tooltips')?.delegate(this) ?? null;
    }
    if (key === 'documents' || key === 'strings' || key === 'registry') {
      this.#follow();
      this.requestUpdate();
    }
  }

  update(changed) {
    if (changed.has('documents') && changed.get('documents') !== undefined) this.#follow();
    this.#drawer.heading = this.t('documentSwitch.heading');
    this.#caption.textContent = this.t('documentSwitch.caption');
    this.#syncFace();
  }

  /**
   * The controller the switch shows: the `documents` property, else the
   * context `documents`.
   * @returns {object | null} `null` when there is none.
   */
  get controller() {
    const given = this.documents ?? this.context('documents') ?? null;
    return isController(given) ? given : null;
  }

  /** The button that opens the drawer. @returns {HTMLButtonElement | null} `null` before the switch was built. */
  get buttonElement() {
    return this.#button;
  }

  /** The drawer of the document list. @returns {HeliosDrawer | null} `null` before the switch was built. */
  get drawerElement() {
    return this.#drawer;
  }

  /** The document list of the drawer. It is in the page only while the drawer is open. @returns {HeliosDocumentList | null} */
  get listElement() {
    return this.#list;
  }

  // --- the face ------------------------------------------------------------------

  #follow() {
    const controller = this.isConnected ? this.controller : null;
    if (controller === this.#followed) return;
    this.#unfollow();
    this.#followed = controller;
    if (!controller) return;
    const stop = new AbortController();
    controller.addEventListener?.('helios-document-change', () => this.requestUpdate(), { signal: stop.signal });
    this.#stopFollowing = stop;
  }

  #unfollow() {
    this.#stopFollowing?.abort();
    this.#stopFollowing = null;
    this.#followed = null;
  }

  #syncFace() {
    const controller = this.controller;
    this.hidden = !controller;
    const current = controller?.current?.() ?? null;
    const name = String(current?.name ?? '');
    if (this.#name.textContent !== name) this.#name.textContent = name;
    this.#button.setAttribute('aria-label', this.t('documentSwitch.name', { name }));
    this.#button.setAttribute('data-helios-tooltip', this.t('documentSwitch.tooltip', { name }));
    updateDocumentGlyph(this.#glyph, { icon: current?.icon ?? 'network', icons: this.context('registry')?.icons ?? null });
    if (!controller && (this.#drawer.opened || this.#drawer.opening)) this.#drawer.close('api');
  }

  // --- what the list asks for ------------------------------------------------------

  #leave() {
    if (this.#drawer.opened || this.#drawer.opening) this.#drawer.close('api');
  }

  #report(error) {
    const notices = this.context('notices');
    if (notices?.show) notices.show(String(error?.message ?? error), { kind: 'error' });
  }

  async #open(id) {
    const controller = this.controller;
    this.#leave();
    if (!controller || id == null) return;
    try {
      await controller.open(id);
      showWorkspaceOverview(this);
    } catch (error) {
      this.#report(error);
    }
  }

  async #openExample(example) {
    const controller = this.controller;
    this.#leave();
    if (!controller || !example) return;
    try {
      await controller.openExample(example);
      showWorkspaceOverview(this);
    } catch (error) {
      this.#report(error);
    }
  }

  async #manage(id) {
    this.#leave();
    if (id == null) return;
    try {
      await openManageDialog(this, id);
    } catch (error) {
      this.#report(error);
    }
  }

  #command(id) {
    this.#leave();
    const commands = this.context('commands');
    if (typeof commands?.has !== 'function' || !commands.has(id)) return;
    // The command reports its own errors to the listeners of its collection.
    Promise.resolve(commands.run(id)).catch(() => {});
  }
}
