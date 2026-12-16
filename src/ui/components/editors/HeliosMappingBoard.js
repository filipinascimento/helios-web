/**
 * `<helios-mapping-board>`: attributes at the left, visual channels at the
 * right, joined by cables. A cable from an attribute to a channel means
 * "this attribute drives this visual".
 *
 * Specification: docs/ui/spec/10_editors.md, sections 4 and 5.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { setInternal } from '../../core/properties.js';
import { icon } from '../../core/icons.js';
import { dragSession } from '../../core/pointer.js';
import { rovingFocus } from '../../core/focus.js';
import { followReasons } from '../../core/reasons.js';
import { defaultRegistry } from '../../core/registry.js';
import { debounce, frameThrottle } from '../../core/timing.js';
import { listAttributes } from '../data/attributes.js';
import { HeliosIconButton } from '../controls/HeliosIconButton.js';
import { HeliosSearchField } from '../controls/HeliosSearchField.js';
import { HeliosSettingMark } from '../settings/HeliosSettingMark.js';
import { boardChannels, channelInfo, edgeEnd, listChannels, NODE_VISUAL_SOURCES, readChannel } from './channels.js';
import { boardSourceId, channelMethods, nodeMethods, parseSource, sourceAttribute, sourceOf } from './channelSources.js';
import { applyDraft, connectDraft, DEFAULT_CATEGORY_PALETTE, disconnectDraft, draftFromConfig } from './channelDraft.js';
import { createMappingCords } from './MappingCords.js';
import {
  ATTRIBUTE_KIND_ICONS,
  attributeKind,
  BOARD_HEIGHT_MAX,
  BOARD_HEIGHT_MIN,
  BOARD_HEIGHT_STEP,
  cableEnd,
  channelColor,
  clampBoardHeight,
  connectorColors,
  matchesQuery,
  mixedConnector,
  nearerEnd,
  rowStates,
} from './boardModel.js';
import { mappingBoardStyles } from './HeliosMappingBoard.styles.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const ROW = 'helios-mapping-board__socket';
const BODY = 'helios-mapping-board__body';
const PORT = 'helios-mapping-board__port';
const CONNECTOR = 'helios-mapping-board__connector';
const HIT = '.helios-mapping-board__cable-hit, .helios-mapping-board__cable-plug';
const SCOPES = Object.freeze(['', 'node', 'edge', 'label']);
// How many colours of the default category palette a new categorical colour mapping takes in turn.
const CATEGORY_COLOR_COUNT = 18;
// The keys of the board's state in the settings of its scope, under `mapping.<scope>.`.
const STATE_KEYS = Object.freeze({
  height: { suffix: 'board.height', type: 'number', initial: null },
  splitEnds: { suffix: 'board.splitEnds', type: 'boolean', initial: false },
  showHidden: { suffix: 'board.showHidden', type: 'boolean', initial: false },
  query: { suffix: 'board.query', type: 'string', initial: '' },
  sourcesTop: { suffix: 'board.sourcesTop', type: 'number', initial: 0 },
  channelsTop: { suffix: 'board.channelsTop', type: 'number', initial: 0 },
  channel: { suffix: 'channel', type: 'string', initial: 'color' },
});

const hiddenField = (name) => name === '$index' || name === '@node.$index' || name.startsWith('_')
  || (name.startsWith('@node.') && (name.startsWith('@node._') || Object.hasOwn(NODE_VISUAL_SOURCES, name.slice(6))));

function connectionName(config, scope, id) {
  const { kind, name } = parseSource(sourceOf(config, scope, id));
  if (kind === 'node') return `@node.${name}`;
  return kind === 'index' ? '$index' : kind === 'attribute' ? name : null;
}

const mappersOf = (helios) => helios?.behavior?.mappers ?? helios?.useBehavior?.('mappers') ?? null;

// Sets an attribute only when its value differs: a patch writes nothing that is already there.
function setAttr(element, name, value) {
  if (value === null || value === false || value === undefined) {
    if (element.hasAttribute(name)) element.removeAttribute(name);
  } else {
    const text = value === true ? '' : String(value);
    if (element.getAttribute(name) !== text) element.setAttribute(name, text);
  }
}

function setStyle(element, name, value) {
  if (value) {
    if (element.style.getPropertyValue(name) !== value) element.style.setProperty(name, value);
  } else if (element.style.getPropertyValue(name)) {
    element.style.removeProperty(name);
  }
}

/**
 * @typedef {object} BoardChannel
 * @property {string} id - The channel's id.
 * @property {string} label - Its name.
 * @property {string | null} [colorToken] - The CSS custom property of its colour; without one it takes `--helios-ui-cable-color`.
 * @property {string} [icon] - The icon of its row; `channel-<id>` by default.
 */

/**
 * @typedef {object} BoardAttribute
 * @property {string} name - The attribute's name.
 * @property {'text' | 'number' | 'category' | 'vector'} [kind] - What its row marks it as.
 * @property {string} [type] - The name of its type (`'Float'`, `'Category'`…), when it is an attribute of a network.
 * @property {number} [dimension] - Its dimension, with `type`.
 */

/**
 * Two lists side by side, attributes at the left and visual channels at the
 * right, joined by cables. Each row has two buttons, a body that selects and
 * a port that connects, so that selecting and connecting never conflict.
 *
 * Hover, focus or tap a shortened name to read it in full. On a network
 * board the eye beside search reveals the index and mappable underscore
 * attributes. The choice is stored in `mapping.<scope>.board.showHidden`.
 * In Edges the adjacent control switches between shared and per-end rows
 * (`mapping.edge.board.splitEnds`) without rewriting the mappings.
 *
 * A board narrower than 200 pixels (a panel in a page zoomed to 200%, a
 * narrow dock) stacks the two lists, the attributes above the visuals, each
 * as wide as the board, with the ports of both at the right; the cables then
 * run down a lane at the right of the connectors. The width of the board
 * decides, not the width of the page, and nothing but the places changes.
 *
 * A cable is made by pressing an attribute's port and then a channel's (or
 * the other way round), or by dragging from one port to the other; dragging
 * a connected port, or the cable itself, rewires the end that was taken;
 * pressing the port of a connected channel, or Delete on its row, removes the
 * cable and keeps the attribute in hand. A channel takes one attribute; an
 * attribute feeds any number of channels.
 *
 * With `scope` and a Helios instance in the context, the board reads the
 * channels, the attributes of the network and the connections from the
 * engine through the channel model, writes each change through it after the
 * event (unless it was cancelled), follows the network and the mappers, and
 * keeps `listHeight`, `query`, `selected` and the scroll positions in the
 * settings of the scope under `mapping.<scope>.board.*` and
 * `mapping.<scope>.channel`. Without an instance (or with `scope` empty) it is
 * a general patch board: the host gives `channels`, `sources`,
 * `connections` and `canConnect`, and an event the host does not cancel
 * changes `connections`.
 *
 * With `markKeys`, the heading of the channels ends with a setting mark
 * over those keys: the Mapping view gives it the mapper keys of the scope
 * (`mappers.node`), so a changed channel shows, and the menu of the mark
 * restores the channels to their defaults.
 *
 * Extending: `renderSocket(item, side)` builds a row; `cords` is the cable
 * drawer and can be replaced by any object with `update(specs)`,
 * `retract(id, fromSource)` and `dispose()`.
 *
 * @public
 * @fires helios-connect - `{ channel, attribute, from }`: a cable was made; `from` is the channel it was moved from when a cable was rewired to another channel, else `null`. Cancelable.
 * @fires helios-disconnect - `{ channel, attribute }`: a cable was removed. Cancelable.
 * @fires helios-select - `{ channel }` or `{ attribute }`: a row was selected, including a return from attribute details to a channel.
 * @fires helios-preview - `{ channel, attribute }` while a possible connection is under the pointer or has focus, `{}` when no longer.
 * @example
 * <helios-mapping-board scope="node"></helios-mapping-board>
 * @example
 * const board = document.createElement('helios-mapping-board');
 * board.sources = [{ name: 'Voltage', kind: 'number' }, { name: 'Zone', kind: 'category' }];
 * board.channels = [{ id: 'fill', label: 'Fill' }, { id: 'height', label: 'Height' }];
 * board.connections = { fill: 'Zone', height: null };
 * board.canConnect = (channel, attribute) => channel !== 'height' || attribute === 'Voltage';
 * board.addEventListener('helios-connect', (e) => applyToMyChart(e.detail.channel, e.detail.attribute));
 */
export class HeliosMappingBoard extends HeliosElement {
  static tag = 'helios-mapping-board';

  static styles = [mappingBoardStyles];

  static properties = {
    /** `'node'`, `'edge'` or `'label'`: with a Helios instance in the context, the board works on that scope's mappers. Empty for a general patch board. */
    scope: { type: String, default: 'node', values: SCOPES },
    /** The channels, `{ id, label, colorToken?, icon? }[]`. `null`: the channels of `scope`. */
    channels: { type: Array, attribute: false, default: null },
    /** The attributes listed at the left (the sources of the cables), `{ name, kind }[]`. `null`: the attributes of the network that can drive a channel of `scope`. */
    sources: { type: Array, attribute: false, default: null },
    /** Channel id to attribute name (or `null`). Without an engine it is changed by every connection the host does not cancel; with one the engine's connections are shown. */
    connections: { type: Object, attribute: false, default: null },
    /** `(channel, attribute) => boolean`: whether a cable is allowed. `null`: the channel model decides (`channelMethods(...).length > 0`) for an attribute with a type, else every cable is. */
    canConnect: { type: Function, attribute: false, default: null },
    /** The channel whose editor is shown. */
    selected: { type: String, default: 'color' },
    /** The attribute whose details are shown instead, or `null`. */
    inspected: { type: String, default: null },
    /** The chosen height of the lists, 72 to 420 pixels, or `null` for the automatic height. */
    listHeight: { type: Number, attribute: 'list-height', default: null },
    /** The search text: attribute rows whose name does not contain it are hidden. */
    query: { type: String, default: '' },
    /** The keys or prefixes of the settings store that a mark after the heading of the channels covers, for example `['mappers.node']`. `null`: no mark. */
    markKeys: { type: Array, attribute: false, default: null },
  };

  #search;
  #visibility;
  #splitButton;
  #split = false;
  #second = {};
  #showHidden = false;
  #grid;
  #svg;
  #sourcesList;
  #channelsList;
  #sourcesHead;
  #channelsHead;
  #channelsTitle;
  #mark = null;
  #empty;
  #grip;
  #status;
  #sourceRows = new Map();
  #channelRows = new Map();
  #roving = null;             // the tab stop of each list: { attribute, channel }
  #cords = null;
  #ownCords = false;
  #armed = null;
  #awaiting = null;
  #drag = null;
  #hover = null;
  #point = null;
  #previewKey = null;
  #model = { attributes: [], hidden: [], connections: {} };
  #pending = new Map();
  #writes = new Map();
  #observer = null;
  #queueDraw = frameThrottle(() => this.#draw());
  #saveScroll = debounce(() => this.#writeScroll(), 150);
  #followed = null;
  #stopFollow = null;
  #stopMappers = null;
  #settings = null;
  #boundPrefix = '';
  #stopStore = null;
  #restoreScroll = false;
  #gripStart = 0;

  /**
   * The cable drawer. Any object with `update(specs)`, `retract(id, fromSource)`
   * and `dispose()`; by default a `MappingCords` made when the board is
   * attached and disposed when it is detached. A drawer given here is
   * disposed when it is replaced, not when the board is detached.
   * @returns {{ update(specs: object[]): void, retract(id: string, fromSource: boolean): void, dispose(): void } | null}
   */
  get cords() { return this.#cords; }

  set cords(value) {
    if (value === this.#cords) return;
    this.#cords?.dispose();
    this.#cords = value ?? null;
    this.#ownCords = false;
    if (!this.#cords && this.isConnected) this.#makeCords();
    this.#queueDraw();
  }

  /** The search field. @returns {HeliosSearchField} */
  get searchElement() { return this.#search; }

  /** The mark after the heading of the channels, or `null` without `markKeys`. @returns {HeliosSettingMark | null} */
  get markElement() { return this.#mark; }

  /** The SVG the cables are drawn into. @returns {SVGSVGElement} */
  get wiresElement() { return this.#svg; }

  /** The attribute whose port is armed, or `null`. @returns {string | null} */
  get armedAttribute() { return this.#armed; }

  /** The channel whose port is armed, or `null`. @returns {string | null} */
  get armedChannel() { return this.#awaiting; }

  /**
   * The connections the board shows: channel id to attribute name, `null`
   * for a channel without a cable.
   * @returns {Record<string, string | null>}
   */
  get shownConnections() {
    return { ...this.#connectionMap() };
  }

  render() {
    this.#search = this.el(HeliosSearchField, { class: 'helios-mapping-board__search', delay: 0 });
    this.#visibility = this.el(HeliosIconButton, {
      class: 'helios-mapping-board__visibility', icon: 'eye', size: 'control',
      label: this.t('board.showHidden'), pressed: false,
    });
    this.#splitButton = this.el(HeliosIconButton, {
      class: 'helios-mapping-board__split', icon: 'split-ends', size: 'control',
      label: this.t('board.splitEnds'), pressed: false,
    });
    const tools = this.el('div', { class: 'helios-mapping-board__tools' }, this.#search, this.#splitButton, this.#visibility);
    this.#svg = this.ownerDocument.createElementNS(SVG_NS, 'svg');
    this.#svg.setAttribute('class', 'helios-mapping-board__wires');
    this.#svg.setAttribute('aria-hidden', 'true');
    this.#sourcesHead = this.el('div', { class: 'helios-mapping-board__head', id: this.uid('sources') });
    // The title names the list; the mark beside it is not part of that name.
    this.#channelsTitle = this.el('span', { id: this.uid('channels') });
    this.#channelsHead = this.el('div', { class: 'helios-mapping-board__head' }, this.#channelsTitle);
    this.#empty = this.el('span', { class: 'helios-mapping-board__empty' });
    this.#sourcesList = this.el('div', {
      class: 'helios-mapping-board__list helios-mapping-board__sources',
      role: 'group',
      'aria-labelledby': this.uid('sources'),
    }, this.#empty);
    this.#channelsList = this.el('div', {
      class: 'helios-mapping-board__list helios-mapping-board__channels',
      role: 'group',
      'aria-labelledby': this.uid('channels'),
    });
    this.#grid = this.el('div', { class: 'helios-mapping-board__grid' },
      this.#svg,
      this.el('div', { class: 'helios-mapping-board__column' }, this.#sourcesHead, this.#sourcesList),
      this.el('div', { class: 'helios-mapping-board__column' }, this.#channelsHead, this.#channelsList));
    this.#grip = this.el('div', {
      class: 'helios-mapping-board__grip',
      role: 'separator',
      tabIndex: 0,
      'aria-orientation': 'horizontal',
      'aria-valuemin': String(BOARD_HEIGHT_MIN),
      'aria-valuemax': String(BOARD_HEIGHT_MAX),
    }, this.el('span', { class: 'helios-mapping-board__grip-bar' }));
    this.#status = this.el('span', { class: 'helios-mapping-board__status helios-visually-hidden', role: 'status' });
    this.append(tools, this.#grid, this.#grip, this.#status);
  }

  connected() {
    if (!this.#cords) this.#makeCords();
    const view = this.ownerDocument.defaultView;
    this.#observer = new view.ResizeObserver(() => this.#queueDraw());
    this.#observer.observe(this.#grid);

    this.listen(this.#splitButton, 'helios-press', ({ detail }) => {
      this.#clearArming();
      const { base } = edgeEnd(this.selected || 'color');
      this.#setSplit(detail.pressed);
      this.#write('splitEnds', this.#split);
      this.#select(this.#split && base !== 'decoration' ? base + 'From' : base, { notify: true });
      this.#patch();
    });
    this.listen(this.#visibility, 'helios-press', ({ detail }) => {
      this.#clearArming();
      this.#setVisibility(detail.pressed);
      this.#write('showHidden', detail.pressed);
    });
    this.listen(this.#search, 'change', (event) => {
      if (event.target !== this.#search || typeof event.detail?.value !== 'string') return;
      this.#setQuery(event.detail.value, { user: true });
    });
    this.listen(this.#grid, 'click', (event) => this.#onClick(event));
    this.listen(this.#grid, 'keydown', (event) => this.#onKeydown(event));
    this.listen(this.#grid, 'pointermove', (event) => this.#onHover(event));
    this.listen(this.#grid, 'pointerleave', () => {
      if (this.#drag) return;
      this.#point = null;
      this.#markTarget(null);
      this.#queueDraw();
    });
    this.listen(this.#grid, 'focusin', (event) => this.#onFocus(event));
    this.listen(this.#grid, 'focusout', () => this.#queueDraw());
    for (const [list, key] of [[this.#sourcesList, 'sourcesTop'], [this.#channelsList, 'channelsTop']]) {
      this.listen(list, 'scroll', () => {
        this.#queueDraw();
        if (this.#boundPrefix) this.#saveScroll(key);
      }, { passive: true });
    }
    this.listen(view, 'keydown', (event) => {
      if (event.key !== 'Escape' || event.defaultPrevented || (!this.#armed && !this.#awaiting)) return;
      this.#clearArming();
    });
    this.listen(this.ownerDocument, 'pointerdown', (event) => {
      // In a shadow root the document sees the press at the host: the first element of the path is the pressed one.
      if (this.#drag || this.contains(event.composedPath()[0] ?? event.target)) return;
      if (this.#armed || this.#awaiting) this.#clearArming();
    }, { capture: true });

    dragSession(this, this.#grid, {
      threshold: 4,
      start: (info) => this.#startDrag(info),
      move: (info) => this.#moveDrag(info),
      end: (info) => this.#endDrag(info),
    });
    dragSession(this, this.#grip, {
      threshold: 1,
      touchAction: 'none',
      start: () => { this.#gripStart = this.#measuredHeight(); },
      move: ({ dy }) => this.#resize(this.#gripStart + dy, { save: false }),
      end: ({ dy, cancelled }) => {
        if (cancelled) this.#resize(this.#gripStart, { save: false });
        else this.#resize(this.#gripStart + dy);
      },
    });
    this.listen(this.#grip, 'keydown', (event) => this.#onGripKey(event));
    this.listen(this.#grip, 'dblclick', () => {
      setInternal(this, 'listHeight', null);
      this.#write('height', null);
    });

    const move = (event, item) => this.#rovingMove(event, item);
    this.#roving = {
      attribute: rovingFocus(this.#sourcesList, { selector: 'button', orientation: 'both', wrap: false, move, signal: this.signal }),
      channel: rovingFocus(this.#channelsList, { selector: 'button', orientation: 'both', wrap: false, move, signal: this.signal }),
    };

    this.#follow();
    this.#bindStore();
  }

  disconnected() {
    this.#observer?.disconnect();
    this.#observer = null;
    this.#queueDraw.cancel();
    this.#saveScroll.cancel();
    this.#stopFollowing();
    this.#stopStore?.();
    this.#stopStore = null;
    this.#settings = null;
    this.#boundPrefix = '';
    for (const controller of this.#writes.values()) controller.abort();
    this.#writes.clear();
    this.#pending.clear();
    if (this.#ownCords) {
      this.#cords?.dispose();
      this.#cords = null;
      this.#ownCords = false;
    }
    this.#drag = null;
    this.#armed = null;
    this.#awaiting = null;
    this.#hover = null;
    this.#point = null;
    this.#previewKey = null;
    delete this.#grid.dataset.patching;
  }

  contextChanged(key) {
    if (key === 'helios') {
      this.#follow();
      this.#readModel();
      this.#patch();
    } else if (key === 'settings') {
      this.#bindStore();
    } else if (key === 'strings') {
      this.requestUpdate();
    }
  }

  update(changed) {
    if (changed.has('scope') && this.isConnected) {
      this.#follow(true);
      this.#bindStore();
    }
    if (changed.has('listHeight')) this.#applyHeight();
    if (changed.has('markKeys')) this.#syncMark();
    this.#patch();
  }

  // The mark after the heading of the channels: made when `markKeys` is given, removed when it is taken away.
  #syncMark() {
    const keys = Array.isArray(this.markKeys) ? this.markKeys.filter((key) => typeof key === 'string' && key) : [];
    if (!keys.length) {
      this.#mark?.remove();
      this.#mark = null;
      return;
    }
    if (!this.#mark) {
      this.#mark = this.el(HeliosSettingMark, { class: 'helios-mapping-board__mark', keys });
      this.#channelsHead.append(this.#mark);
    } else if (this.#mark.keys?.join('\n') !== keys.join('\n')) {
      this.#mark.keys = keys;
    }
  }

  /**
   * Removes a channel's connection and keeps its attribute armed, so that
   * the next press of a port connects it elsewhere.
   * @param {string} channel - The channel's id.
   */
  disconnect(channel) {
    this.#unpatch(channel, true);
  }

  /**
   * Builds a row. Override to change what a row shows; the row must keep a
   * body button (`helios-mapping-board__body`), a port button
   * (`helios-mapping-board__port`) holding a connector
   * (`helios-mapping-board__connector`), and the name in
   * `helios-mapping-board__name`.
   * @param {BoardAttribute | BoardChannel} item - The attribute or the channel.
   * @param {'attribute' | 'channel'} side - Which list the row is for.
   * @returns {HTMLElement} The row, with `data-attribute` or `data-channel`.
   */
  renderSocket(item, side) {
    const attribute = side === 'attribute';
    const row = this.el('div', { class: ROW, dataset: attribute ? { attribute: item.name } : { channel: item.id } });
    const iconName = attribute ? ATTRIBUTE_KIND_ICONS[attributeKind(item)] : (item.icon ?? `channel-${item.id}`);
    const mark = icon(iconName, { icons: this.context('registry')?.icons, document: this.ownerDocument });
    mark.classList.add('helios-mapping-board__type');
    const name = this.el('span', { class: 'helios-mapping-board__name' });
    name.textContent = attribute ? item.name : (item.label ?? item.id);
    const body = this.el('button', { class: BODY, attrs: { type: 'button' } }, mark, name);
    const port = this.el('button', { class: PORT, attrs: { type: 'button' } }, this.el('i', { class: CONNECTOR }));
    row.append(...(attribute ? [body, port] : [port, body]));
    return row;
  }

  // --- the data --------------------------------------------------------------

  #helios() {
    return this.isConnected ? (this.context('helios') ?? null) : null;
  }

  #bound() {
    return Boolean(this.scope) && Boolean(this.#helios());
  }

  #channelList() {
    if (Array.isArray(this.channels)) return this.channels;
    return boardChannels(this.scope, this.#split).map((channel) => ({
      id: channel.id,
      label: this.t(channel.labelKey),
      colorToken: channel.colorToken,
      icon: `channel-${edgeEnd(channel.id).base}`,
    }));
  }

  #attributeList() {
    if (Array.isArray(this.sources)) return this.sources;
    return this.#bound() ? this.#model.attributes : [];
  }

  #connectionMap() {
    if (!this.#bound()) return this.connections ?? {};
    const out = { ...this.#model.connections };
    for (const [channel, attribute] of this.#pending) out[channel] = attribute;
    return out;
  }

  #canConnect(channel, attribute) {
    if (!channel || !attribute) return false;
    if (typeof this.canConnect === 'function') return Boolean(this.canConnect(channel, attribute));
    const known = this.#attributeList().find((entry) => entry.name === attribute);
    if (!known?.type || !this.scope || !channelInfo(this.scope, channel)) return true;
    if (this.scope === 'edge' && attribute.startsWith('@node.')) return nodeMethods(channel, known).length > 0;
    return channelMethods(this.scope, channel, known).length > 0;
  }

  #channelLabel(id) {
    return this.#channelList().find((channel) => channel.id === id)?.label ?? id;
  }

  #connectedTo(channel) {
    const name = this.#connectionMap()[channel];
    return name && this.#sourceRows.has(name) ? name : null;
  }

  #setSplit(split) {
    if (this.#split === split) return;
    this.#split = split;
    this.#readConnections();
    this.#patch();
  }

  #setVisibility(show) {
    if (this.#showHidden === show) return;
    this.#showHidden = show;
    this.#readModel();
    this.#patch();
  }

  // The attributes and connections of the engine.
  #readModel() {
    if (!this.#bound()) {
      this.#model = { attributes: [], hidden: [], connections: {} };
      return;
    }
    const helios = this.#helios();
    const scope = this.scope;
    const channels = listChannels(scope);
    const fields = listAttributes(helios.network, scope === 'label' ? 'node' : scope, { internal: true });
    const attributes = [];
    const hidden = [sourceAttribute(helios.network, scope, 'index')];
    for (const field of fields) {
      if (field.name === '$index' || !channels.some((channel) => channelMethods(scope, channel.id, field).length)) continue;
      (field.name.startsWith('_') ? hidden : attributes).push(field);
    }
    if (scope === 'edge') {
      const names = new Set(listAttributes(helios.network, 'node', { internal: true }).map((entry) => entry.name));
      names.add('$index');
      for (const alias of Object.keys(NODE_VISUAL_SOURCES)) names.add(alias);
      for (const name of names) {
        const field = sourceAttribute(helios.network, scope, `node:${name}`);
        if (!channels.some((channel) => nodeMethods(channel.id, field).length)) continue;
        const key = `@node.${name}`;
        const label = this.t('channel.source.node', { name: field.index ? this.t('channel.source.index') : name });
        (hiddenField(key) ? hidden : attributes).push({ ...field, name: key, label });
      }
    }
    // Keep ordinary fields in place when the extra rows appear.
    this.#model = { attributes: attributes.concat(hidden), hidden, connections: this.#model.connections };
    this.#readConnections();
  }

  #readConnections() {
    if (!this.#bound()) return;
    const helios = this.#helios();
    const mappers = mappersOf(helios);
    const scope = this.scope;
    const connections = {};
    this.#second = {};
    for (const { id } of boardChannels(scope, this.#split)) {
      const config = readChannel(mappers, scope, id);
      if (config?.type === 'edgeEndpoints') {
        const from = connectionName(config.value.source, scope, id);
        const to = connectionName(config.value.target, scope, id);
        connections[id] = from ?? to;
        if (from && to && from !== to) this.#second[id] = to;
      } else connections[id] = connectionName(config, scope, id);
    }
    this.#model.connections = connections;
  }

  #follow(force = false) {
    const helios = this.#helios();
    if (!force && helios === this.#followed) return;
    this.#stopFollowing();
    this.#followed = helios;
    this.#readModel();
    if (!helios) return;
    this.#stopFollow = followReasons(helios, (reason) => {
      if (reason !== 'network' && reason !== 'attributes') return;
      this.#readModel();
      this.#patch();
    }, this.signal);
    const onChange = () => {
      this.#readConnections();
      this.#refreshStates();
      this.#queueDraw();
    };
    const mappers = mappersOf(helios);
    if (typeof mappers?.on === 'function') {
      this.#stopMappers = mappers.on('change', onChange);
    } else if (typeof helios.on === 'function') {
      const stop = helios.on('mappers:changed', onChange);
      this.#stopMappers = typeof stop === 'function' ? stop : () => helios.off?.('mappers:changed', onChange);
    }
  }

  #stopFollowing() {
    this.#stopFollow?.();
    this.#stopFollow = null;
    this.#stopMappers?.();
    this.#stopMappers = null;
    this.#followed = null;
  }

  // --- the settings of the scope ---------------------------------------------

  #bindStore() {
    const settings = this.isConnected && this.scope ? (this.context('settings') ?? null) : null;
    const prefix = settings ? `mapping.${this.scope}` : '';
    if (settings === this.#settings && prefix === this.#boundPrefix) return;
    this.#stopStore?.();
    this.#stopStore = null;
    this.#settings = settings;
    this.#boundPrefix = prefix;
    if (!settings) return;
    for (const { suffix, type, initial } of Object.values(STATE_KEYS)) {
      if (suffix === STATE_KEYS.splitEnds.suffix && this.scope !== 'edge') continue;
      const key = `${prefix}.${suffix}`;
      const entry = settings.entry?.(key);
      if ((!entry || entry.inferred === true) && typeof settings.register === 'function') {
        settings.register(key, { type, default: initial, scope: 'workspace', description: 'Presentation of the mapping board.' });
      }
    }
    this.#readStore();
    this.#restoreScroll = true;
    this.#stopStore = settings.subscribe?.(prefix, (change) => {
      if (change?.source === 'ui-board') return;
      this.#readStore();
    }) ?? null;
  }

  #readStore() {
    const settings = this.#settings;
    if (!settings) return;
    const get = (name) => settings.get(`${this.#boundPrefix}.${STATE_KEYS[name].suffix}`);
    this.#setSplit(this.scope === 'edge' && get('splitEnds') === true);
    this.#setVisibility(get('showHidden') === true);
    const height = get('height');
    setInternal(this, 'listHeight', Number.isFinite(height) ? clampBoardHeight(height) : null);
    const query = get('query');
    setInternal(this, 'query', typeof query === 'string' ? query : '');
    const channel = get('channel');
    if (typeof channel === 'string' && channel) setInternal(this, 'selected', channel);
  }

  #write(name, value) {
    const settings = this.#settings;
    if (!settings) return;
    const key = `${this.#boundPrefix}.${STATE_KEYS[name].suffix}`;
    if (!settings.entry?.(key) || settings.get(key) === value) return;
    // Channel and display choices are intentional workspace edits. Transient
    // search and scroll changes still use the board's ordinary origin.
    const choice = name === 'channel' || name === 'splitEnds' || name === 'showHidden';
    settings.set(key, value, { source: 'ui-board', trackOverride: choice });
  }

  #writeScroll() {
    this.#write('sourcesTop', Math.round(this.#sourcesList.scrollTop));
    this.#write('channelsTop', Math.round(this.#channelsList.scrollTop));
  }

  // --- patching the rows -----------------------------------------------------

  // Brings the rows, the labels and the states up to date, keeping every row that stays.
  #patch() {
    if (!this.rendered) return;
    this.#syncRows(this.#channelList(), this.#channelRows, this.#channelsList, 'channel');
    this.#sourcesHead.textContent = this.t('board.attributes');
    const visuals = this.t('board.visuals');
    if (this.#channelsTitle.textContent !== visuals) this.#channelsTitle.textContent = visuals;
    if (this.#mark && this.#mark.name !== visuals) this.#mark.name = visuals;
    this.#empty.textContent = this.t('board.empty');
    this.#visibility.hidden = !this.#bound() || Array.isArray(this.sources);
    this.#splitButton.hidden = this.scope !== 'edge' || this.#visibility.hidden || Array.isArray(this.channels);
    this.#splitButton.pressed = this.#split;
    this.#splitButton.label = this.t('board.splitEnds');
    this.#visibility.pressed = this.#showHidden;
    this.#visibility.label = this.t('board.showHidden');
    this.#search.label = this.t('board.findName');
    this.#search.placeholder = this.t('board.find');
    if (this.#search.value !== this.query && !this.#search.editing) this.#search.value = this.query;
    setAttr(this.#grip, 'aria-label', this.t('board.height'));
    setAttr(this.#grip, 'aria-description', this.t('board.heightHint'));
    this.#applyHeight();
    this.#refreshStates({ syncSources: true });
    if (this.#restoreScroll && this.#settings) {
      this.#restoreScroll = false;
      const get = (name) => Number(this.#settings.get(`${this.#boundPrefix}.${STATE_KEYS[name].suffix}`)) || 0;
      this.#sourcesList.scrollTop = get('sourcesTop');
      this.#channelsList.scrollTop = get('channelsTop');
    }
    this.#queueDraw();
  }

  #syncRows(items, rows, container, side) {
    const keyOf = (item) => (side === 'attribute' ? item.name : item.id);
    const networkFields = side === 'attribute' && !this.sources && this.#bound();
    const wanted = new Set(items.map(keyOf));
    let changed = false;
    for (const [key, record] of rows) {
      if (wanted.has(key)) continue;
      record.row.remove();
      rows.delete(key);
      changed = true;
      if (side === 'attribute' && this.#armed === key) this.#armed = null;
      if (side === 'channel' && this.#awaiting === key) this.#awaiting = null;
    }
    let reference = container.firstElementChild;
    for (const item of items) {
      const key = keyOf(item);
      let record = rows.get(key);
      const label = item.label ?? (side === 'attribute' ? item.name : item.id);
      const kind = side === 'attribute' ? attributeKind(item) : null;
      if (!record || record.kind !== kind) {
        record?.row.remove();
        const row = this.renderSocket(item, side);
        record = {
          row,
          body: row.querySelector(`.${BODY}`),
          port: row.querySelector(`.${PORT}`),
          connector: row.querySelector(`.${CONNECTOR}`),
          name: row.querySelector('.helios-mapping-board__name'),
          kind,
        };
        rows.set(key, record);
        changed = true;
      }
      setAttr(record.body, 'data-helios-tooltip', label);
      const internal = networkFields && hiddenField(key);
      setAttr(record.row, 'data-internal', internal);
      // Preserve the distinguishing end of the engine's visual names in a narrow column.
      const display = !internal || key.startsWith('@node.') ? label : key === '$index' ? this.t('channel.source.index') : key.replace(/^_helios_visuals_(?=.)/, '');
      if (record.name && record.name.textContent !== display) record.name.textContent = display;
      if (record.row !== reference) container.insertBefore(record.row, reference);
      else reference = reference.nextElementSibling;
    }
    // The empty note stays after the rows.
    if (side === 'attribute' && this.#empty.nextElementSibling) container.append(this.#empty);
    // A new row's buttons are tab stops until the list is told: the list stays one stop.
    if (changed) this.#roving?.[side]?.update();
  }

  #applyQuery() {
    let any = false;
    for (const [name, record] of this.#sourceRows) {
      const hidden = !matchesQuery(name, this.query) && !matchesQuery(record.body.dataset.heliosTooltip, this.query);
      if (record.row.hidden !== hidden) record.row.hidden = hidden;
      if (!hidden) any = true;
    }
    if (this.#empty.hidden !== any) this.#empty.hidden = any;
  }

  #applyHeight() {
    if (!this.rendered) return;
    const height = Number.isFinite(this.listHeight) ? clampBoardHeight(this.listHeight) : null;
    setStyle(this.#grid, '--helios-mapping-board-height', height == null ? '' : `${height}px`);
    if (height != null) setAttr(this.#grip, 'aria-valuenow', String(Math.round(height)));
    this.#queueDraw();
  }

  // Use the same connections as the cables, including a move still being written.
  // Between full patches, only a hidden field's first or last cable changes the list.
  #syncSources(connections, force) {
    const filter = !this.#showHidden && !Array.isArray(this.sources) && this.#bound();
    const connected = [...Object.values(connections), ...Object.values(this.#second)];
    const changed = ({ name }) => this.#sourceRows.has(name) !== connected.includes(name);
    if (!force && !(filter && this.#model.hidden.some(changed))) return;

    const attributes = this.#attributeList();
    const visible = filter ? attributes.filter(({ name }) => !hiddenField(name) || connected.includes(name)) : attributes;
    this.#syncRows(visible, this.#sourceRows, this.#sourcesList, 'attribute');
    this.#applyQuery();
    if (filter && this.inspected && !this.#sourceRows.has(this.inspected)) this.#select(this.selected);
  }

  // The states of the rows: what is selected, armed, available, connected, and the colours of the connectors.
  #refreshStates({ syncSources = false } = {}) {
    if (!this.rendered) return;
    const channels = this.#channelList();
    const connections = this.#connectionMap();
    this.#syncSources(connections, syncSources);
    const drag = this.#drag;
    const held = drag
      ? (drag.fromSource ? { attribute: drag.attr } : { channel: drag.channel })
      : { attribute: this.#armed, channel: this.#awaiting };
    const can = (channel, attribute) => this.#canConnect(channel, attribute);
    const states = rowStates(held, [...this.#sourceRows.keys()], [...this.#channelRows.keys()], can);
    const colors = connectorColors(channels, connections, (name) => this.#sourceRows.has(name));
    const feeds = new Map();
    for (const [id, name] of Object.entries(this.#second)) {
      if (!this.#sourceRows.has(name)) continue;
      colors.attributes.set(name, [...(colors.attributes.get(name) ?? []), colors.channels.get(id)]);
      feeds.set(name, [...(feeds.get(name) ?? []), this.#channelLabel(id)]);
    }
    for (const channel of channels) {
      const name = connections[channel.id];
      if (name && this.#sourceRows.has(name)) feeds.set(name, [...(feeds.get(name) ?? []), channel.label ?? channel.id]);
    }
    // "Color and Size": the visuals of an attribute, as a list in the language of the page.
    const listed = feeds.size ? new Intl.ListFormat(this.ownerDocument.documentElement?.lang || undefined, { type: 'conjunction' }) : null;
    for (const [name, record] of this.#sourceRows) {
      const { row, body, port } = record;
      const list = colors.attributes.get(name) ?? [];
      setAttr(row, 'data-state', states.attributes.get(name) ?? null);
      setAttr(row, 'data-current', name === this.inspected);
      setAttr(row, 'data-mapped', list.length > 0);
      setAttr(row, 'data-mixed', list.length > 1);
      setStyle(row, '--helios-mapping-socket', list[0] ?? '');
      setStyle(row, '--helios-mapping-socket-mix', list.length > 1 ? mixedConnector(list) : '');
      setAttr(body, 'aria-pressed', String(name === this.inspected));
      setAttr(body, 'aria-label', this.t('board.attribute', { name: body.dataset.heliosTooltip }));
      // What it is connected to is the description of the item: the pressed state says only whose details are shown.
      setAttr(body, 'aria-description', feeds.has(name) ? this.t('board.attributeMapped', { channels: listed.format(feeds.get(name)) }) : null);
      setAttr(port, 'aria-pressed', String(name === this.#armed));
      setAttr(port, 'aria-label', this.t('board.attributePort', { name: body.dataset.heliosTooltip }));
      setAttr(port, 'aria-description', feeds.has(name) ? this.t('board.attributeTo', { channels: feeds.get(name).join(', ') }) : this.t('board.attributeFree'));
      const disabled = Boolean(this.#awaiting) && !this.#canConnect(this.#awaiting, name);
      if (port.disabled !== disabled) port.disabled = disabled;
    }
    for (const channel of channels) {
      const record = this.#channelRows.get(channel.id);
      if (!record) continue;
      const { row, body, port } = record;
      const label = channel.label ?? channel.id;
      const source = this.#connectedTo(channel.id);
      const attribute = [source, this.#second[channel.id]].filter(Boolean)
        .map((key) => this.#sourceRows.get(key)?.body.dataset.heliosTooltip ?? key).join(', ');
      const current = !this.inspected && channel.id === this.selected;
      setAttr(row, 'data-state', states.channels.get(channel.id) ?? null);
      setAttr(row, 'data-current', current);
      setAttr(row, 'data-mapped', Boolean(attribute));
      setStyle(row, '--helios-mapping-socket', colors.channels.get(channel.id) ?? '');
      setAttr(body, 'aria-pressed', String(current));
      setAttr(body, 'aria-label', this.t('board.channel', { channel: label }));
      setAttr(body, 'aria-description', attribute ? this.t('board.channelMapped', { attribute }) : null);
      setAttr(body, 'aria-keyshortcuts', 'Delete Backspace');
      setAttr(port, 'aria-pressed', String(channel.id === this.#awaiting));
      setAttr(port, 'aria-label', this.t('board.channelPort', { channel: label }));
      setAttr(port, 'aria-keyshortcuts', 'Delete Backspace');
      setAttr(port, 'aria-description', attribute ? this.t('board.channelFrom', { channel: label, attribute }) : this.t('board.channelFree'));
      const disabled = Boolean(this.#armed) && !this.#canConnect(channel.id, this.#armed);
      if (port.disabled !== disabled) port.disabled = disabled;
    }
  }

  // --- the cables ------------------------------------------------------------

  #makeCords() {
    this.#cords = createMappingCords(this.#svg);
    this.#ownCords = true;
  }

  // Measures where the ends are and gives the cables to the drawer. Called at most once per frame, and only when something moved.
  #draw() {
    const cords = this.#cords;
    if (!cords || !this.isConnected || !this.#grid.getClientRects().length) return;
    const grid = this.#grid.getBoundingClientRect();
    const left = this.#sourcesList.getBoundingClientRect();
    const right = this.#channelsList.getBoundingClientRect();
    const top = left.top - grid.top;
    const bottom = Math.max(left.bottom, right.bottom) - grid.top;
    this.#svg.style.clipPath = `inset(${Math.max(0, top - 4)}px 0 ${Math.max(0, grid.height - bottom - 12)}px 0)`;
    setAttr(this.#grip, 'aria-valuenow', String(Math.round(Number.isFinite(this.listHeight) ? clampBoardHeight(this.listHeight) : this.#measuredHeight())));
    // A narrow board stacks its lists (the style sheet decides): the cables then run down the lane at the right of the connectors.
    const stacked = right.top >= left.bottom;
    const gutter = right.left - left.right;
    const count = this.#channelRows.size;
    const end = (key, fromAttributes, rank) => {
      const record = (fromAttributes ? this.#sourceRows : this.#channelRows).get(key);
      if (!record || record.row.hidden || !record.connector) return null;
      const box = record.connector.getBoundingClientRect();
      const list = fromAttributes ? left : right;
      const centre = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      const point = cableEnd(centre, list, { fromAttributes, gutter: stacked ? list.right - centre.x : gutter, rank, count, stacked });
      return { ...point, x: point.x - grid.left, y: point.y - grid.top };
    };
    const channels = this.#channelList();
    const connections = this.#connectionMap();
    const moving = this.#drag;
    const target = moving?.target ?? this.#hover;
    const pendingAttribute = moving ? moving.attr : this.#armed;
    const pendingChannel = moving ? moving.channel : this.#awaiting;
    const targetId = target?.dataset.channel || (target?.dataset.attribute ? pendingChannel : null);
    const specs = [];
    for (const channel of channels) {
      const name = connections[channel.id];
      if (!name || channel.id === moving?.original || channel.id === targetId) continue;
      const rank = specs.length;
      const a = end(name, true, rank);
      const b = end(channel.id, false, rank);
      const second = this.#second[channel.id];
      if (second) {
        const other = end(second, true, rank);
        if (other && b) specs.push({ id: channel.id + 'To', channel: channel.id, rank, a: other, b, color: channelColor(channel), sideways: stacked });
      }
      if (a && b) specs.push({ id: channel.id, channel: channel.id, rank, a, b, color: channelColor(channel), sideways: stacked });
    }
    if (moving || this.#armed || this.#awaiting) {
      const fromSource = moving ? moving.fromSource : Boolean(this.#armed);
      const anchor = end(fromSource ? pendingAttribute : pendingChannel, fromSource, 0);
      if (anchor) {
        const snapped = target ? end(fromSource ? target.dataset.channel : target.dataset.attribute, !fromSource, 0) : null;
        const cursor = moving ?? this.#point;
        // With nothing to follow the loose end waits in the middle of the gutter, or beside its connector in the lane of stacked lists.
        const waiting = stacked ? anchor.x + 12 : (left.right + right.left) / 2 - grid.left;
        const tip = snapped
          ?? (cursor ? { x: cursor.x - grid.left, y: cursor.y - grid.top } : { x: waiting, y: anchor.y + 12 });
        const colored = channels.find((channel) => channel.id === (targetId || pendingChannel));
        specs.push({
          id: moving?.original || 'loose',
          channel: null,
          rank: 0,
          a: fromSource ? anchor : tip,
          b: fromSource ? tip : anchor,
          color: colored ? channelColor(colored) : 'var(--helios-ui-accent)',
          tip: snapped ? null : tip,
          loose: true,
          sideways: stacked,
        });
      }
    }
    cords.update(specs);
  }

  // --- connecting ------------------------------------------------------------

  #arm(attribute, channel) {
    this.#clearArming();
    this.#armed = attribute ?? null;
    this.#awaiting = channel ?? null;
    this.#refreshStates();
    this.#queueDraw();
  }

  #clearArming() {
    this.#hover?.removeAttribute('data-target');
    this.#armed = null;
    this.#awaiting = null;
    this.#hover = null;
    this.#point = null;
    this.#refreshStates();
    this.#preview(null, null);
    this.#queueDraw();
  }

  #preview(channel, attribute) {
    const key = channel && attribute ? `${channel}\u0000${attribute}` : null;
    if (key === this.#previewKey) return;
    this.#previewKey = key;
    if (this.isConnected) this.emit('helios-preview', key ? { channel, attribute } : {});
  }

  #markTarget(row) {
    if (this.#hover !== row) {
      this.#hover?.removeAttribute('data-target');
      this.#hover = row;
      row?.setAttribute('data-target', '');
    }
    if (!row) {
      this.#preview(null, null);
      return;
    }
    const drag = this.#drag;
    this.#preview(row.dataset.channel || drag?.channel || this.#awaiting, row.dataset.attribute || drag?.attr || this.#armed);
  }

  // The row under a point that can take the end being held, or `null`.
  #targetAt(x, y, fromSource, attribute, channel) {
    // The board's own root: in a shadow root the document's answer is the host.
    const row = this.getRootNode().elementFromPoint(x, y)?.closest?.(`.${ROW}`);
    if (!row || !this.#grid.contains(row) || row.hidden) return null;
    if (fromSource ? !row.dataset.channel : !row.dataset.attribute) return null;
    return this.#canConnect(row.dataset.channel || channel, row.dataset.attribute || attribute) ? row : null;
  }

  #connect(channel, attribute, original = null) {
    if (!this.#canConnect(channel, attribute)) return;
    this.#clearArming();
    const from = original && original !== channel ? original : null;
    if (!this.emit('helios-connect', { channel, attribute, from }, { cancelable: true })) {
      this.#queueDraw();
      return;
    }
    if (this.#bound()) {
      this.#pending.set(channel, attribute);
      if (from) this.#pending.set(from, null);
      this.#engineConnect(channel, attribute, from);
    } else {
      const next = { ...(this.connections ?? {}) };
      if (from) next[from] = null;
      next[channel] = attribute;
      this.connections = next;
    }
    this.#select(channel);
    this.#refreshStates();
    this.#queueDraw();
    this.#channelRows.get(channel)?.body?.focus({ preventScroll: true });
    this.#status.textContent = this.t('board.connected', { attribute, channel: this.#channelLabel(channel) });
  }

  #unpatch(channel, keep) {
    const attribute = this.#connectionMap()[channel];
    if (!attribute) return;
    this.#clearArming();
    if (!this.emit('helios-disconnect', { channel, attribute }, { cancelable: true })) {
      this.#queueDraw();
      return;
    }
    if (keep && this.#sourceRows.get(attribute)?.row.hidden) this.#setQuery('', { user: true });
    if (this.#bound()) {
      this.#engineDisconnect(channel);
    } else {
      this.connections = { ...(this.connections ?? {}), [channel]: null };
    }
    this.#select(channel);
    if (keep && this.#sourceRows.has(attribute)) {
      this.#arm(attribute, null);
      this.#sourceRows.get(attribute).port.focus({ preventScroll: true });
    }
    this.#refreshStates();
    this.#queueDraw();
    this.#status.textContent = this.t('board.disconnected', { channel: this.#channelLabel(channel) });
  }

  #select(channel, { notify = Boolean(this.inspected) } = {}) {
    setInternal(this, 'selected', channel);
    setInternal(this, 'inspected', null);
    this.#write('channel', channel);
    // Reconnecting the selected channel leaves the setting unchanged, but closes attribute details.
    if (notify) this.emit('helios-select', { channel });
  }

  // The colours of the default category palette, as the engine reads them (`values()` of the palette entry).
  #paletteColors() {
    const registry = this.context('registry') ?? defaultRegistry;
    const colors = registry?.palettes?.get?.(DEFAULT_CATEGORY_PALETTE)?.values?.(CATEGORY_COLOR_COUNT);
    return colors?.length ? colors : undefined;
  }

  // Writes a cable through the channel model: the moved cable's old channel first, then the draft of the new one.
  async #engineConnect(channel, attribute, from) {
    const helios = this.#helios();
    const scope = this.scope;
    const mappers = mappersOf(helios);
    this.#writes.get(channel)?.abort();
    const controller = new AbortController();
    this.#writes.set(channel, controller);
    try {
      if (from) {
        this.#writes.get(from)?.abort();
        const before = draftFromConfig(helios, scope, from, readChannel(mappers, scope, from));
        applyDraft(helios, disconnectDraft(scope, from, before));
        if (this.#pending.get(from) === null) this.#pending.delete(from);
      }
      const previous = draftFromConfig(helios, scope, channel, readChannel(mappers, scope, channel));
      const draft = await connectDraft(helios, scope, channel, boardSourceId(attribute), { signal: controller.signal, from: previous, colors: this.#paletteColors() });
      if (controller.signal.aborted) return;
      if (draft) applyDraft(helios, draft);
    } finally {
      if (this.#writes.get(channel) === controller) {
        this.#writes.delete(channel);
        if (this.#pending.get(channel) === attribute) this.#pending.delete(channel);
        if (this.isConnected) {
          this.#readConnections();
          this.#refreshStates();
          this.#queueDraw();
        }
      }
    }
  }

  #engineDisconnect(channel) {
    const helios = this.#helios();
    const scope = this.scope;
    this.#writes.get(channel)?.abort();
    this.#writes.delete(channel);
    this.#pending.set(channel, null);
    try {
      const before = draftFromConfig(helios, scope, channel, readChannel(mappersOf(helios), scope, channel));
      applyDraft(helios, disconnectDraft(scope, channel, before));
    } finally {
      this.#pending.delete(channel);
      this.#readConnections();
    }
  }

  // --- the user ----------------------------------------------------------------

  #setQuery(value, { user = false } = {}) {
    const text = String(value ?? '');
    if (text === this.query) return;
    setInternal(this, 'query', text);
    if (user) {
      this.#clearArming();
      this.#write('query', text);
    }
    if (this.#search.value !== text) this.#search.value = text;
    this.#applyQuery();
    this.#refreshStates();
    this.#queueDraw();
  }

  #onClick(event) {
    const row = event.target.closest?.(`.${ROW}`);
    if (!row || !this.#grid.contains(row)) return;
    const attribute = row.dataset.attribute;
    const channel = row.dataset.channel;
    if (event.target.closest(`.${PORT}`)) {
      if (attribute) {
        if (this.#awaiting) this.#connect(this.#awaiting, attribute);
        else this.#arm(this.#armed === attribute ? null : attribute, null);
      } else if (this.#armed) {
        this.#connect(channel, this.#armed);
      } else if (this.#connectionMap()[channel]) {
        this.#unpatch(channel, true);
      } else {
        this.#arm(null, this.#awaiting === channel ? null : channel);
      }
      return;
    }
    const body = event.target.closest(`.${BODY}`);
    if (!body) return;
    const name = body.querySelector('.helios-mapping-board__name');
    if (name && (name.scrollWidth > name.clientWidth || name.textContent !== body.dataset.heliosTooltip)) {
      this.context('tooltips')?.show(body, { text: body.dataset.heliosTooltip, kind: 'name' });
    }
    this.#clearArming();
    if (attribute) {
      setInternal(this, 'inspected', attribute);
      this.#refreshStates();
      this.emit('helios-select', { attribute });
    } else {
      this.#select(channel, { notify: true });
      this.#refreshStates();
    }
  }

  #onKeydown(event) {
    if (event.key !== 'Delete' && event.key !== 'Backspace') return;
    const channel = event.target.closest?.(`.${ROW}`)?.dataset.channel;
    if (!channel) return;
    event.preventDefault();
    this.#unpatch(channel, true);
  }

  #onHover(event) {
    if (this.#drag || event.pointerType === 'touch' || (!this.#armed && !this.#awaiting)) return;
    this.#point = { x: event.clientX, y: event.clientY };
    this.#markTarget(this.#targetAt(event.clientX, event.clientY, Boolean(this.#armed), this.#armed, this.#awaiting));
    this.#queueDraw();
  }

  #onFocus(event) {
    this.#queueDraw();
    if ((!this.#armed && !this.#awaiting) || this.#drag) return;
    const port = event.target.closest?.(`.${PORT}`);
    if (!port || !port.matches(':focus-visible')) return;
    const row = port.closest(`.${ROW}`);
    const fits = (this.#armed && row.dataset.channel && this.#canConnect(row.dataset.channel, this.#armed))
      || (this.#awaiting && row.dataset.attribute && this.#canConnect(this.#awaiting, row.dataset.attribute));
    if (fits) this.#markTarget(row);
  }

  // Arrow keys in a list: up and down to the same button of the next row, left and right between the body and the port.
  #rovingMove(event, item) {
    const row = item.closest(`.${ROW}`);
    if (!row) return undefined;
    const isPort = item.classList.contains(PORT);
    const usable = (button) => button && !button.disabled && !button.closest(`.${ROW}`)?.hidden;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const other = row.querySelector(`.${isPort ? BODY : PORT}`);
      return usable(other) ? other : item;
    }
    const rows = [...row.parentElement.children].filter((child) => child.classList.contains(ROW) && !child.hidden);
    const pick = (candidate) => {
      if (!candidate) return null;
      const same = candidate.querySelector(`.${isPort ? PORT : BODY}`);
      return usable(same) ? same : candidate.querySelector(`.${BODY}`);
    };
    const index = rows.indexOf(row);
    if (event.key === 'ArrowDown') return pick(rows[index + 1]) ?? item;
    if (event.key === 'ArrowUp') return pick(rows[index - 1]) ?? item;
    if (event.key === 'Home') return pick(rows[0]) ?? item;
    if (event.key === 'End') return pick(rows.at(-1)) ?? item;
    return undefined;
  }

  // --- dragging a cable --------------------------------------------------------

  #startDrag({ x, y, target }) {
    if (this.#drag) return false;
    const row = target.closest?.(`.${ROW}`) ?? null;
    const hit = target.closest?.(HIT) ?? null;
    if ((!row || !this.#grid.contains(row)) && !hit) return false;
    const onPort = Boolean(target.closest(`.${PORT}`));
    // On a touch screen a body scrolls its list; only a port pulls a cable.
    if (row && event.pointerType === 'touch' && !onPort) return false;
    if (row && onPort && row.querySelector(`.${PORT}`)?.disabled) return false;
    let attribute = row?.dataset.attribute ?? null;
    let channel = row?.dataset.channel ?? null;
    let fromSource = Boolean(attribute);
    if (hit && !row) {
      const group = hit.closest('g');
      channel = group?.dataset.channel || null;
      if (!channel) {
        attribute = this.#armed;
        if (!attribute) return false;
        fromSource = true;
      } else {
        const path = group.querySelector('.helios-mapping-board__cable-hit');
        const matrix = path.getScreenCTM();
        const a = path.getPointAtLength(0).matrixTransform(matrix);
        const b = path.getPointAtLength(path.getTotalLength()).matrixTransform(matrix);
        fromSource = nearerEnd({ x, y }, a, b) === 'channel';
      }
    }
    const connected = channel ? (this.#connectionMap()[channel] ?? null) : null;
    if (connected) {
      attribute = connected;
      if (row) fromSource = true;
    }
    this.#clearArming();
    this.#drag = { attr: attribute, channel, fromSource, original: connected ? channel : null, x, y, target: null };
    this.#grid.dataset.patching = '';
    this.#refreshStates();
    return true;
  }

  #moveDrag({ x, y }) {
    const drag = this.#drag;
    if (!drag) return;
    drag.x = x;
    drag.y = y;
    drag.target = this.#targetAt(x, y, drag.fromSource, drag.attr, drag.channel);
    this.#markTarget(drag.target);
    this.#draw();
  }

  #endDrag({ x, y, cancelled }) {
    const drag = this.#drag;
    this.#drag = null;
    delete this.#grid.dataset.patching;
    if (!drag) return;
    const row = cancelled ? null : this.#targetAt(x, y, drag.fromSource, drag.attr, drag.channel);
    this.#markTarget(null);
    if (!this.isConnected) return;
    if (row) {
      this.#connect(row.dataset.channel || drag.channel, row.dataset.attribute || drag.attr, drag.original);
    } else if (!cancelled && drag.original) {
      this.#cords?.retract(drag.original, drag.fromSource);
      this.#unpatch(drag.original, false);
    } else {
      if (!drag.original) this.#cords?.retract('loose', drag.fromSource);
      this.#clearArming();
      this.#draw();
    }
  }

  // --- the height --------------------------------------------------------------

  #measuredHeight() {
    return Math.max(this.#sourcesList.offsetHeight, this.#channelsList.offsetHeight);
  }

  #resize(value, { save = true } = {}) {
    const height = clampBoardHeight(value);
    setInternal(this, 'listHeight', height);
    this.#applyHeight();
    if (save) this.#write('height', height);
  }

  #onGripKey(event) {
    const steps = { ArrowUp: -BOARD_HEIGHT_STEP, ArrowDown: BOARD_HEIGHT_STEP };
    let next = null;
    if (event.key in steps) next = (Number.isFinite(this.listHeight) ? this.listHeight : this.#measuredHeight()) + steps[event.key];
    else if (event.key === 'Home') next = BOARD_HEIGHT_MIN;
    else if (event.key === 'End') next = BOARD_HEIGHT_MAX;
    if (next == null) return;
    event.preventDefault();
    this.#resize(next);
  }
}
