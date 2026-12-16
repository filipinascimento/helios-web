import { activeElementOf } from '../../core/focus.js';
import { icon, setIcon } from '../../core/icons.js';
import { frameThrottle } from '../../core/timing.js';
import { HeliosMenu, isLinkList } from '../windows/HeliosMenu.js';
import { HeliosBar } from './HeliosBar.js';
import { HeliosToolbar } from './HeliosToolbar.js';
import { DEFAULT_ZOOM_FACTOR } from './builtinTools.js';
import { selectionCount } from './canvasActions.js';
import { canvasToolbarStyles } from './HeliosCanvasToolbar.styles.js';

/**
 * The corner of the canvas toolbar: a button that shows and hides a list of
 * links. With an action among its items it is the button of a menu.
 * @typedef {object} CanvasToolbarCorner
 * @property {string} [label] - The name of the button. Default: "Helios Web links".
 * @property {string} [icon] - An icon name. Default: `'helios'`, the Helios mark.
 * @property {string} [menuLabel] - The name of the list. Default: "Helios Web links" for the default links, else the name of the button.
 * @property {import('../windows/HeliosMenu.js').MenuItemSpec[]} [items] - What the list holds: links (`{ label, href }`) and actions (`{ label, run }`). Default: `CANVAS_TOOLBAR_LINKS`.
 */

/**
 * The links of the corner of the canvas toolbar unless a host gives its own:
 * the id of each, the string key of its name, and its address.
 */
export const CANVAS_TOOLBAR_LINKS = Object.freeze([
  Object.freeze({ id: 'website', label: 'links.website', href: 'https://heliosweb.io/' }),
  Object.freeze({ id: 'app', label: 'links.app', href: 'https://heliosweb.io/app/' }),
  Object.freeze({ id: 'docs', label: 'links.docs', href: 'https://heliosweb.io/docs/' }),
  Object.freeze({ id: 'report', label: 'links.report', href: 'https://github.com/filipinascimento/helios-web/issues/new' }),
]);

/** The groups of tools of the row and of the column unless a host names others. */
const ROW_TOOLS = Object.freeze(['edit', 'select']);
const COLUMN_TOOLS = Object.freeze(['view']);

/**
 * The names the 0.12 quick controls gave their buttons, by item id. For one
 * release each of these buttons also carries the name as
 * `data-helios-quick-control`, and the toolbar the class
 * `helios-quick-controls` and its theme as `data-theme`: host style sheets
 * and tests select by them.
 */
const QUICK_CONTROL_NAMES = Object.freeze({
  'edit.delete': 'delete-selection',
  'edit.add-node': 'add-node',
  'edit.add-edge': 'add-edge',
  'select.lasso': 'lasso',
  'select.rectangle': 'rectangle',
  'select.move': 'move-nodes',
  'select.pointer': 'pointer',
  'view.fit': 'auto-fit',
  'view.layout': 'layout',
  'view.zoom-in': 'zoom-in',
  'view.zoom-out': 'zoom-out',
  corner: 'helios',
});

/** The panel and the tab the selection chip opens. */
const INSPECT = Object.freeze({ id: 'inspect', tab: 'inspect' });

const ARROWS = Object.freeze(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']);

/**
 * The toolbar over the graph: a row of tools and a column of tools that meet
 * in a corner at the top right of the canvas area. The row holds the edit
 * and select tools, the column the view tools, the corner a button that
 * shows a list of links. An optional chip under the row shows the selection
 * count and opens the Inspector.
 *
 * The tools are those of the registry: registering a tool in a group the
 * row or the column shows adds a button. The whole toolbar is one stop in
 * the Tab order; the arrow keys move along each arm and around the corner.
 * Home and End lead to the ends of the arm that has focus; from the corner,
 * which ends the row and begins the column, Home leads to the first tool of
 * the row and End to the last of the column.
 *
 * It places itself at the top of the positioned element it stands in, with
 * its corner at the right, beside the right dock of a workspace. Its own box
 * is the room the row may take, and takes no presses: the graph between the
 * arms stays within reach.
 *
 * @public
 * @fires helios-inspect - `{ nodes, edges }` when the selection chip is pressed. Cancel it to do something else than open the Inspector.
 * @example
 * <helios-scope id="scope">
 *   <helios-canvas-toolbar zoom-factor="1.5"></helios-canvas-toolbar>
 * </helios-scope>
 * @example
 * const toolbar = document.createElement('helios-canvas-toolbar');
 * toolbar.corner = { label: 'Lab links', icon: 'lab-flask', items: [{ label: 'Lab handbook', href: 'https://example.org/handbook' }] };
 * toolbar.columnTools = ['view', 'lab'];
 */
export class HeliosCanvasToolbar extends HeliosBar {
  static tag = 'helios-canvas-toolbar';

  static styles = [canvasToolbarStyles];

  static role = 'toolbar';

  static composite = true;

  static properties = {
    /** The groups of tools of the row, in order: an array, or `'edit select'`. Default: `['edit', 'select']`. */
    rowTools: { type: Object, attribute: 'row-tools', default: null },
    /** The groups of tools of the column, in order: an array, or `'view'`. Default: `['view']`. */
    columnTools: { type: Object, attribute: 'column-tools', default: null },
    /** The corner: `null` for the Helios mark with the default links, a `CanvasToolbarCorner` for another button or other items, `false` for none. */
    corner: { type: Object, attribute: false, default: null },
    /** Opt in to a count button while something is selected. */
    chip: { type: Boolean, default: false },
    /** By how much one press of a zoom tool zooms: the tools read it as `context.options.zoomFactor`. */
    zoomFactor: { type: Number, attribute: 'zoom-factor', default: DEFAULT_ZOOM_FACTOR },
    /** Whether a workspace keeps legends and labels out from under the column: its width is then part of the right inset the engine is given. */
    reserveLegendSpace: { type: Boolean, attribute: 'reserve-legend-space', default: true },
  };

  #actions = null;
  #joint = null;           // where the two arms meet: the corner button stands in it
  #row = null;
  #column = null;
  #cornerButton = null;
  #cornerIcon = null;
  #chip = null;
  #menu = null;
  #releaseTooltip = null;
  #stops = [];
  #followed = null;        // the instance and the capabilities the chip follows
  #count = -1;             // what the chip says
  #entered = false;        // whether focus was in the toolbar: from then on Tab enters where it was last
  #stopTheme = null;
  #readSoon = frameThrottle(() => this.#readSelection());

  /**
   * Builds the items of the bar. Called once, by `render()`.
   * @protected
   * @returns {Node[]}
   */
  renderItems() {
    this.#row = this.el(HeliosToolbar, { class: 'helios-canvas-toolbar__row', overflow: 'wrap', material: 'auto' });
    this.#chip = this.el('button', { class: 'helios-canvas-toolbar__chip', type: 'button', hidden: true, dataset: { barItem: '', itemId: 'chip' } });
    this.#actions = this.el('div', { class: 'helios-canvas-toolbar__actions' }, this.#row, this.#chip);
    this.#joint = this.el('div', { class: 'helios-canvas-toolbar__joint' });
    this.#column = this.el(HeliosToolbar, { class: 'helios-canvas-toolbar__column', orientation: 'vertical', overflow: 'scroll', material: 'auto' });
    return [this.#actions, this.#joint, this.#column];
  }

  connected() {
    this.listen(this.#chip, 'click', () => this.#inspect());
    this.listen(this, 'focusin', () => { this.#entered = true; });
    this.classList.add('helios-quick-controls');
    this.#follow();
    this.#followTheme();
  }

  disconnected() {
    this.#unfollow();
    this.#stopTheme?.();
    this.#stopTheme = null;
    this.#readSoon.cancel();
    this.#menu?.dismiss?.('removed');
    this.#menu = null;
    this.#releaseTooltip?.();
    this.#releaseTooltip = null;
  }

  contextChanged(key) {
    super.contextChanged(key);
    if (!this.isConnected) return;
    if (key === 'helios' || key === 'capabilities') this.#follow();
    if (key === 'strings') this.requestUpdate();
    if (key === 'layout') this.#place();
    if (key === 'tooltips' || key === 'registry') this.#syncCorner();
    if (key === 'theme') this.#followTheme();
  }

  update(changed) {
    this.trackElement.classList.add('helios-canvas-toolbar__grid');
    this.#row.tools = this.rowTools ?? ROW_TOOLS;
    this.#row.label = this.t('toolbar.canvas.row');
    this.#column.tools = this.columnTools ?? COLUMN_TOOLS;
    this.#column.label = this.t('toolbar.canvas.column');
    // A part that was given no group has no box: a row or a column without a tool would be a stub beside the corner.
    const noRow = Array.isArray(this.rowTools) && !this.rowTools.length;
    const noColumn = Array.isArray(this.columnTools) && !this.columnTools.length;
    if (this.#row.hidden !== noRow) this.#row.hidden = noRow;
    if (this.#column.hidden !== noColumn) this.#column.hidden = noColumn;
    if (changed.has('zoomFactor') || !this.#column.options) {
      // Every tool of the toolbar reads the same options, in the row as in the column.
      const options = Object.freeze({ zoomFactor: this.zoomFactor });
      this.#row.options = options;
      this.#column.options = options;
    }
    this.#syncCorner();
    this.#place();
    super.update(changed);
    if (!this.label) this.setAttribute('aria-label', this.t('toolbar.canvas'));
    if (changed.has('chip')) this.#count = -1;
    this.#readSelection();
  }

  /** The row: the toolbar of the edit and select tools. @returns {HeliosToolbar} */
  get rowElement() {
    this.prepare();
    return this.#row;
  }

  /** The column: the toolbar of the view tools. @returns {HeliosToolbar} */
  get columnElement() {
    this.prepare();
    return this.#column;
  }

  /** The button of the corner, or `null` when the toolbar has none. @returns {HTMLButtonElement | null} */
  get cornerElement() {
    this.prepare();
    return this.#cornerButton?.isConnected ? this.#cornerButton : null;
  }

  /** The selection chip. It is hidden while nothing is selected. @returns {HTMLButtonElement} */
  get chipElement() {
    this.prepare();
    return this.#chip;
  }

  /**
   * The width a workspace keeps free of legends and labels beside the right
   * dock: the width of the column, or 0 when the toolbar is not shown or
   * `reserveLegendSpace` is off.
   * @returns {number} CSS pixels.
   */
  get reservedWidth() {
    if (!this.reserveLegendSpace || !this.isConnected || this.hasAttribute('data-empty')) return 0;
    return Math.round(this.#column.getBoundingClientRect().width);
  }

  /**
   * Where the toolbar stands in the positioned element around it: the
   * corner with the column under it, and the row with the chip while it is
   * shown. The numbers are layout pixels, which a transform does not scale.
   * A host keeps legends and labels out of these boxes.
   * @returns {{ column: { left: number, top: number, width: number, height: number }, rows: Array<{ left: number, top: number, width: number, height: number }> } | null} `null` while the toolbar is not shown.
   */
  occupied() {
    if (!this.isConnected || this.hasAttribute('data-empty')) return null;
    this.prepare();
    const place = this.offsetParent;
    if (!place) return null;
    const boxOf = (element) => {
      let left = 0;
      let top = 0;
      for (let node = element; node && node !== place; node = node.offsetParent) {
        left += node.offsetLeft;
        top += node.offsetTop;
      }
      return { left, top, width: element.offsetWidth, height: element.offsetHeight };
    };
    const joint = boxOf(this.#joint);
    const column = { ...joint, height: joint.height + this.#column.offsetHeight };
    const rows = [this.#row, this.#chip].filter((part) => part.offsetWidth > 0 && part.offsetHeight > 0).map(boxOf);
    return { column, rows };
  }

  /**
   * The button of a tool, in the row or in the column.
   * @param {string} id - A tool id.
   * @returns {HTMLElement | null}
   */
  toolElement(id) {
    this.prepare();
    return this.#row.toolElement(id) ?? this.#column.toolElement(id);
  }

  refreshItems() {
    super.refreshItems();
    if (!this.rendered) return;
    const items = this.items;
    // Every button has its 0.12 name, also one that is hidden or disabled now: `items` lists the ones focus can
    // reach, and a tool that shows itself later (Delete selection, with the selection) is selected by its name too.
    for (const item of this.querySelectorAll('[data-item-id]')) {
      const name = QUICK_CONTROL_NAMES[item.dataset.itemId];
      if (name && item.dataset.heliosQuickControl !== name) item.dataset.heliosQuickControl = name;
    }
    // Until focus was in the toolbar, Tab enters at its first tool: not at the chip, which comes and goes.
    if (!this.#entered) this.setTabStop(items.find((item) => item !== this.#chip) ?? null);
  }

  // Around the corner: the row lies along, the column down, and the corner joins them. The chip comes after
  // the tools of the row.
  moveFocus(event, item, items) {
    const row = items.filter((entry) => this.#row.contains(entry));
    if (items.includes(this.#chip)) row.push(this.#chip);
    const column = items.filter((entry) => this.#column.contains(entry));
    const corner = items.includes(this.#cornerButton) ? this.#cornerButton : null;
    const { key } = event;
    if (item === corner) {
      if (key === 'ArrowLeft') return row.at(-1) ?? item;
      if (key === 'ArrowDown') return column[0] ?? item;
      // The corner is the last stop of the row's line and the first of the column's: Home leads to where
      // ArrowLeft ends, End to where ArrowDown ends. Without that arm the corner is the end itself.
      if (key === 'Home') return row[0] ?? item;
      if (key === 'End') return column.at(-1) ?? item;
      return item;
    }
    const inRow = row.indexOf(item);
    if (inRow >= 0) {
      if (key === 'Home') return row[0];
      if (key === 'End') return row.at(-1);
      if (key === 'ArrowLeft') return row[Math.max(0, inRow - 1)];
      if (key === 'ArrowRight') return row[inRow + 1] ?? corner ?? column[0] ?? item;
      // The chip lies under the row.
      if (key === 'ArrowDown' && item !== this.#chip && row.at(-1) === this.#chip) return this.#chip;
      if (key === 'ArrowUp' && item === this.#chip) return row[inRow - 1] ?? item;
      return item;
    }
    const inColumn = column.indexOf(item);
    if (inColumn >= 0) {
      if (key === 'Home') return column[0];
      if (key === 'End') return column.at(-1);
      if (key === 'ArrowUp') return column[inColumn - 1] ?? corner ?? row.at(-1) ?? item;
      if (key === 'ArrowDown') return column[Math.min(column.length - 1, inColumn + 1)];
      return ARROWS.includes(key) ? item : undefined;
    }
    return undefined;
  }

  // --- the corner ---------------------------------------------------------------

  #cornerSpec() {
    if (this.corner === false) return null;
    const given = this.corner && typeof this.corner === 'object' ? this.corner : {};
    const own = Array.isArray(given.items);
    return {
      label: given.label || this.t('toolbar.corner'),
      icon: given.icon || 'helios',
      menuLabel: given.menuLabel || (own ? given.label || this.t('toolbar.corner') : this.t('toolbar.links')),
      items: own ? given.items : CANVAS_TOOLBAR_LINKS.map((link) => ({ ...link, label: this.t(link.label) })),
    };
  }

  #syncCorner() {
    const spec = this.#cornerSpec();
    if (!spec) {
      this.#menu?.close?.('removed');
      this.#releaseTooltip?.();
      this.#releaseTooltip = null;
      if (this.#cornerButton?.isConnected) {
        this.#cornerButton.remove();
        this.refreshItems();
      }
      return;
    }
    const icons = this.context('registry')?.icons ?? null;
    if (!this.#cornerButton) {
      this.#cornerIcon = icon(spec.icon, { icons, document: this.ownerDocument });
      this.#cornerButton = this.el('button', {
        class: 'helios-canvas-toolbar__corner', type: 'button', 'aria-expanded': 'false', dataset: { barItem: '', itemId: 'corner' },
      }, this.#cornerIcon);
      this.listen(this.#cornerButton, 'click', () => this.#toggleMenu());
    } else {
      setIcon(this.#cornerIcon, spec.icon, { icons });
    }
    // A list of links is shown and hidden by its button (`aria-expanded`; `aria-controls` while it is shown). Only
    // items with an action among them are a menu, and only then does the button announce one.
    if (isLinkList(spec.items)) this.#cornerButton.removeAttribute('aria-haspopup');
    else this.#cornerButton.setAttribute('aria-haspopup', 'menu');
    if (this.#cornerButton.getAttribute('aria-label') !== spec.label) this.#cornerButton.setAttribute('aria-label', spec.label);
    if (!this.#cornerButton.isConnected) {
      this.#joint.append(this.#cornerButton);
      this.refreshItems();
    }
    if (this.isConnected && !this.#releaseTooltip) {
      this.#releaseTooltip = this.context('tooltips')?.attach(this.#cornerButton, { text: () => this.#cornerButton.getAttribute('aria-label') ?? '', kind: 'name', attributes: ['aria-label'] }) ?? null;
    }
  }

  #toggleMenu() {
    if (this.#menu) {
      this.#menu.close('trigger');
      return;
    }
    const spec = this.#cornerSpec();
    if (!spec) return;
    // Below the corner, at its right edge.
    const menu = HeliosMenu.open(this.#cornerButton, spec.items, { label: spec.menuLabel, placement: 'bottom-end', offset: 4 });
    this.#menu = menu;
    menu.addEventListener('helios-close', (event) => {
      if (event.target === menu && this.#menu === menu) this.#menu = null;
    });
  }

  // --- the chip, and whether there is a network ----------------------------------------

  #follow() {
    const helios = this.context('helios') ?? null;
    const capabilities = this.context('capabilities') ?? null;
    if (this.#followed && this.#followed.helios === helios && this.#followed.capabilities === capabilities) return;
    this.#unfollow();
    this.#followed = { helios, capabilities };
    const read = () => this.#readSoon();
    this.#stops = [
      capabilities?.subscribe?.(read),
      typeof helios?.on === 'function' ? helios.on('selection:changed', read) : null,
      typeof helios?.on === 'function' ? helios.on('network:replaced', read) : null,
    ].filter((stop) => typeof stop === 'function');
    this.#count = -1;
    if (this.rendered) this.#readSelection();
  }

  #unfollow() {
    for (const stop of this.#stops) stop();
    this.#stops = [];
    this.#followed = null;
  }

  // The chip says how much is selected; the toolbar is not shown while there is no network.
  #readSelection() {
    const capabilities = this.context('capabilities') ?? null;
    const empty = Boolean(capabilities) && !capabilities.has('network');
    if (empty !== this.hasAttribute('data-empty')) this.toggleAttribute('data-empty', empty);
    const shown = this.chip && capabilities?.has?.('selection') === true;
    const count = shown ? selectionCount(this.context('helios')).total : 0;
    if (count === this.#count) return;
    this.#count = count;
    if (count > 0) this.#chip.textContent = this.t('chip.inspect', { count, number: count.toLocaleString() });
    if (this.#chip.hidden !== (count === 0)) {
      // The chip leaves: focus goes to the tool beside it.
      const focused = count === 0 && activeElementOf(this) === this.#chip;
      this.#chip.hidden = count === 0;
      this.refreshItems();
      if (focused) this.focusItem();
    }
  }

  #inspect() {
    const { nodes, edges } = selectionCount(this.context('helios'));
    if (!this.emit('helios-inspect', { nodes, edges }, { cancelable: true })) return;
    const commands = this.context('commands');
    // A command that fails is reported where the commands are.
    if (commands?.has?.('panel.open')) commands.run('panel.open', { ...INSPECT, keep: true, source: this }).catch(() => {});
  }

  // The name of the theme in effect, as the 0.12 quick controls reflected it.
  #followTheme() {
    this.#stopTheme?.();
    const theme = this.context('theme') ?? null;
    const reflect = () => {
      const name = theme?.resolved ?? '';
      if (name) this.dataset.theme = name;
      else delete this.dataset.theme;
    };
    this.#stopTheme = theme?.subscribe?.(reflect) ?? null;
    reflect();
  }

  // The phone layout has no docks beside the toolbar, and a shallow one less room around it.
  #place() {
    const layout = this.context('layout') ?? null;
    if (layout?.mode === 'phone') this.setAttribute('data-layout', layout.landscape ? 'phone-landscape' : 'phone');
    else this.removeAttribute('data-layout');
  }
}
