/**
 * `HeliosChannelEditor`: the settings of one channel's mapper.
 *
 * Specification: docs/ui/spec/10_editors.md, section 6.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { setInternal } from '../../core/properties.js';
import { followReasons } from '../../core/reasons.js';
import { hasString } from '../../core/strings.js';
import { createFpsThrottle, frameThrottle } from '../../core/timing.js';
import { rangeHistogram } from '../charts/rangeHistogram.js';
import { HeliosButton } from '../controls/HeliosButton.js';
import { HeliosColorField } from '../controls/HeliosColorField.js';
import { HeliosIconButton } from '../controls/HeliosIconButton.js';
import { HeliosInterval } from '../controls/HeliosInterval.js';
import { HeliosNumberField } from '../controls/HeliosNumberField.js';
import { HeliosSegmented } from '../controls/HeliosSegmented.js';
import { HeliosSelect } from '../controls/HeliosSelect.js';
import { HeliosSwitch } from '../controls/HeliosSwitch.js';
import { HeliosTextField } from '../controls/HeliosTextField.js';
import { HeliosValueControl } from '../controls/HeliosValueControl.js';
import { HeliosVectorField } from '../controls/HeliosVectorField.js';
import { attributeTypeLabel, describeAttribute, isNumericType } from '../data/attributes.js';
import { elementIds } from '../data/elementIds.js';
import { extentLimits, scanExtent } from '../data/extent.js';
import { HeliosDisclosure } from '../settings/HeliosDisclosure.js';
import { HeliosSettingGroup } from '../settings/HeliosSettingGroup.js';
import { HeliosSettingNote } from '../settings/HeliosSettingNote.js';
import { HeliosSettingRow } from '../settings/HeliosSettingRow.js';
import { DEFAULT_CATEGORY_CAP, orderCategoricalEntries, spreadOver } from './assignments.js';
import { HeliosAssignmentTable } from './HeliosAssignmentTable.js';
import { channelEditorStyles } from './HeliosChannelEditor.styles.js';
import { boardChannels, channelInfo, edgeEnd, readChannel, NODE_VISUAL_SOURCES, SHAPE_CYCLE } from './channels.js';
import { boardSourceId, listSources, nodeMethods, parseSource, sourceAttribute, sourceOf } from './channelSources.js';
import {
  CATEGORY_ORDERS,
  CATEGORY_STRING_LIMIT,
  CHANNEL_SCAN_BUDGET_MS,
  CHANNEL_SCAN_CHUNK,
  DEFAULT_CATEGORY_COLOR,
  DEFAULT_CATEGORY_PALETTE,
  DEFAULT_SCALE_PALETTE,
  DRAFT_TRANSFORMS,
  OVERRIDE_CONDITIONS,
  applyDraft,
  attributeExtent,
  configFromDraft,
  disconnectDraft,
} from './channelDraft.js';
import { applicableChannelMethods, draftOfConfig, engineDraftOf, listChannelMethods } from './channelMethodRegistry.js';
import { HeliosPalettePicker } from './HeliosPalettePicker.js';
import { paletteCatalog, paletteColorToValue, paletteKeyIn } from './palettes.js';

/** The edge channels whose fixed value can differ at the two ends. */
const SPLIT_CHANNELS = Object.freeze(['color', 'width', 'opacity']);
/** The sources that have no rows of their own. */
const PLAIN_SOURCES = Object.freeze(['layout', 'label-settings', 'node-color', 'contrast', 'state-flags']);
/** The ends of an edge a node attribute is read at. */
const ENDPOINTS = Object.freeze(['both', 'source', 'destination']);
/** At most this many writes a second while a slider is dragged. */
export const CHANNEL_DRAG_WRITES_PER_SECOND = 10;

const clone = (value) => (value === undefined ? undefined : structuredClone(value));
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const finitePair = (value) => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);

/**
 * The settings of one channel's mapper: where the value comes from, and how
 * it becomes a colour, a size, a shape. A setting group headed "{channel}
 * mapping" whose first row is "Source"; the rows after it depend
 * on the source and the method.
 *
 * The engine is the source of truth. The draft is read from
 * `helios.behavior.mappers.getChannelConfig(scope, channel)` when the editor
 * is shown, when `channel` changes, when the engine says that this channel
 * changed while the editor has no unapplied edit, and when the network is
 * replaced (a source attribute that the new network lacks reads as the
 * channel's unassigned source).
 *
 * An automatic domain follows a replaced network. A scale's domain is
 * automatic when, at the moment the network is replaced, it still equals the
 * extent the editor read for its source from the network before (for the
 * index, also `[0, count]`, the engine's own default fit of an index), and the
 * editor has no unapplied edit. Such a domain is refitted to the extent of the
 * new network and written to the engine as soon as that extent is read. A
 * domain the person typed (one that differs from the extent) is left as it
 * is. This holds while the editor is in the page: the channel it shows, as the
 * 0.12 panel did for the channel of its editor.
 *
 * With `apply="live"` every committed edit is written at most once per
 * animation frame, and while a slider is dragged at most ten times a second
 * and once on release. The category limit follows each valid input on the
 * next frame, including typed values. With `apply="manual"` nothing is written until
 * "Apply"; "Revert" reads the engine again. A draft the engine would refuse
 * is not written: the row at fault shows the reason.
 *
 * The group and its "Source" row are built once. The rows of a
 * method are built when the source kind or the method changes and kept while
 * only values change; folds keep their open state when the rows are built
 * again. The attribute's extent and histogram are read in slices and never
 * kept as values. The histogram is drawn above the interval of a scale;
 * `distributions = false` leaves it out (it is then not read).
 *
 * With `attribute` set it shows the attribute's details instead: its type,
 * the channels it drives ("Used by"), the channels it can drive ("Connect
 * to") and "View attribute data", which runs the command `panel.open`.
 *
 * Methods: `methods` (or the `channelMethods` collection of the scope's
 * registry) adds methods to "Map with" (`registerChannelMethod`).
 *
 * @public
 * @fires helios-draft-change - `{ draft, valid }` after every edit: a copy of the draft and whether the engine would take it.
 * @fires helios-apply - `{ scope, channel, config }` after the draft was written to the engine: the serializable config (`null` for the node position from the layout).
 * @fires helios-select - `{ channel }` when "Used by" or "Connect to" chose a channel. Cancelable: unless cancelled, the editor shows that channel.
 * @example
 * <helios-scope id="scope">
 *   <helios-channel-editor scope="node" channel="size"></helios-channel-editor>
 * </helios-scope>
 * <script type="module">
 *   document.getElementById('scope').helios = helios;
 * </script>
 * @example
 * const editor = document.createElement('helios-channel-editor');
 * editor.apply = 'manual';
 * editor.addEventListener('helios-apply', (event) => console.log(event.detail.config));
 */
export class HeliosChannelEditor extends HeliosElement {
  static tag = 'helios-channel-editor';

  static styles = [channelEditorStyles];

  static properties = {
    /** `'node'`, `'edge'` or `'label'`: whose channel. */
    scope: { type: String, default: 'node', values: ['node', 'edge', 'label'] },
    /** The channel's id: `'color'`, `'size'`, `'shape'`… (`listChannels(scope)`). */
    channel: { type: String, default: 'color' },
    /** Include compatible underscore-prefixed attributes in Source. Defaults to false. */
    internal: { type: Boolean, default: false },
    /** An attribute's name. When set, the attribute's details are shown instead of the channel. */
    attribute: { type: String, default: null },
    /** `'live'` writes each edit; `'manual'` writes on "Apply". */
    apply: { type: String, default: 'live', values: ['live', 'manual'] },
    /** A collection of channel methods (`createChannelMethods`). Default: the `channelMethods` collection of the scope's registry (`registry.channelMethods.register(method)` adds one for a workspace); the built-in methods when that collection is empty. */
    methods: { type: Object, attribute: false, default: null },
    /**
     * Whether the distribution of the source attribute (a histogram) is drawn
     * above the interval of a scale. With `false` the histogram is not read
     * and the backdrop stays hidden; a change is applied in place, the rows
     * are not built again. Turned on again, the histogram of the attribute
     * shown is read then.
     * @example
     * editor.distributions = false; // no histogram above "Data domain"
     */
    distributions: { type: Boolean, default: true },
  };

  // The parts built once.
  #group = null;
  #sourceRow = null;
  #sourceSelect = null;
  #rows = null;
  #note = null;
  #disconnect = null;
  #applyBar = null;
  #applyButton = null;
  #revertButton = null;
  #details = null;
  #typeRow = null;
  #typeText = null;
  #usedRow = null;
  #usedBox = null;
  #usedButtons = new Map();
  #connectRow = null;
  #connectSelect = null;
  #viewBar = null;
  #viewButton = null;

  // What is shown.
  #draft = null;
  #given = null;              // a draft a host set before the editor read the engine
  #dirty = false;
  #layout = '';               // the shape of the rows of the method: rebuilt when it changes
  #binOptions = { count: 0, scale: 'linear' };
  #section = null;            // { patch(draft), faults, release }
  #generation = 0;            // counts reads, so that a registered method's rows follow a read
  #invalid = null;            // the control that shows a reason
  #folds = new Map();         // fold id to whether it is open
  #remembered = new Map();    // `scope.channel.source` to the last draft of that source (model rule 3)
  #showing = '';              // `scope.channel` the draft is of

  // What is followed.
  #helios = null;
  #mappers = null;
  #network = null;
  #stops = [];
  #networkStops = [];
  #stopReasons = null;
  #writing = false;
  #creating = null;           // the AbortController of a draft being made for a new source or method
  #extent = null;             // { key, controller, extent, summary }
  #categories = null;         // { key, controller, list }
  #refit = null;              // { key, domain }: an automatic domain to refit once the new network's extent is read

  #writer = frameThrottle(() => this.#write());
  #dragWriter = createFpsThrottle(() => this.#writer(), CHANNEL_DRAG_WRITES_PER_SECOND);

  render() {
    this.#sourceSelect = this.el(HeliosSelect, { class: 'helios-channel-editor__source' });
    this.#sourceSelect.addEventListener('change', (event) => this.#changeSource(String(event.detail?.value ?? '')));
    this.#rows = this.el('div', { class: 'helios-channel-editor__rows' });
    this.#note = this.el(HeliosSettingNote, { class: 'helios-channel-editor__note', role: 'alert', hidden: true });
    this.#disconnect = this.el(HeliosIconButton, {
      class: 'helios-channel-editor__button', icon: 'close', label: this.t('channelEditor.disconnect'), hidden: true,
    });
    this.#disconnect.addEventListener('helios-press', () => this.#disconnectSource());
    this.#sourceRow = this.el(HeliosSettingRow, { class: 'helios-channel-editor__row', for: this.#sourceSelect },
      this.el('div', { class: 'helios-channel-editor__source-controls' }, this.#sourceSelect, this.#disconnect));
    this.#revertButton = this.el(HeliosButton, { class: 'helios-channel-editor__button' });
    this.#applyButton = this.el(HeliosButton, { class: 'helios-channel-editor__button', variant: 'primary' });
    this.#revertButton.addEventListener('helios-press', () => this.revert());
    this.#applyButton.addEventListener('helios-press', () => this.commit());
    this.#applyBar = this.el('div', { class: 'helios-channel-editor__actions helios-channel-editor__apply' }, this.#revertButton, this.#applyButton);
    this.#group = this.el(HeliosSettingGroup, { class: 'helios-channel-editor__group', groupId: 'channel' },
      this.#sourceRow, this.#rows, this.#note, this.#applyBar);

    this.#typeText = this.el('span', { class: 'helios-channel-editor__text' });
    this.#typeRow = this.el(HeliosSettingRow, { class: 'helios-channel-editor__row' }, this.#typeText);
    this.#usedBox = this.el('div', { class: 'helios-channel-editor__used' });
    this.#usedRow = this.el(HeliosSettingRow, { class: 'helios-channel-editor__row' }, this.#usedBox);
    this.#connectSelect = this.el(HeliosSelect, { class: 'helios-channel-editor__connect', value: '' });
    this.#connectSelect.addEventListener('change', (event) => {
      const channel = String(event.detail?.value ?? '');
      if (channel) this.#connectTo(channel);
    });
    this.#connectRow = this.el(HeliosSettingRow, { class: 'helios-channel-editor__row' }, this.#connectSelect);
    this.#viewButton = this.el(HeliosButton, { class: 'helios-channel-editor__button' });
    this.#viewButton.addEventListener('helios-press', () => this.#viewData());
    this.#viewBar = this.el('div', { class: 'helios-channel-editor__actions' }, this.#viewButton);
    this.#details = this.el(HeliosSettingGroup, { class: 'helios-channel-editor__details', groupId: 'attribute', hidden: true },
      this.#typeRow, this.#usedRow, this.#connectRow, this.#viewBar);
    this.append(this.#group, this.#details);
  }

  connected() {
    // The controls inside report through the editor's own events.
    for (const type of ['input', 'change']) this.listen(this, type, (event) => { if (event.target !== this) event.stopPropagation(); });
    this.#follow();
  }

  disconnected() {
    this.#writer.cancel();
    this.#dragWriter.cancel();
    this.#creating?.abort();
    this.#creating = null;
    this.#extent?.controller.abort();
    this.#extent = null;
    this.#categories?.controller.abort();
    this.#categories = null;
    this.#section?.release();
    this.#unfollow();
  }

  contextChanged(key) {
    if (key === 'helios') {
      this.#follow();
      this.#read();
    }
    if (key === 'strings') {
      this.#layout = '';
      this.requestUpdate();
    }
    if (key === 'registry' && !this.methods) this.#read();
  }

  update(changed) {
    if (changed.has('scope') || changed.has('channel') || changed.has('methods') || this.#showing !== `${this.scope}.${this.channel}`) this.#read();
    else this.#sync();
  }

  /**
   * A copy of the draft the editor shows. Setting it shows that draft as an
   * unapplied edit; in `live` mode it is written.
   * @type {object | null}
   */
  get draft() {
    return clone(this.#draft) ?? null;
  }

  set draft(value) {
    if (!value || typeof value !== 'object') return;
    const draft = { ...clone(value), scope: value.scope ?? this.scope, channel: value.channel ?? this.channel };
    if (!this.rendered || !this.isConnected) {
      this.#given = draft;
      return;
    }
    this.#replace(draft);
  }

  /** Whether the draft has an edit that is not written to the engine. @returns {boolean} */
  get dirty() {
    return this.#dirty;
  }

  /** The setting group of the channel. @returns {HeliosSettingGroup} */
  get groupElement() {
    this.prepare();
    return this.#group;
  }

  /**
   * Writes the draft to the engine now.
   * @returns {boolean} Whether it was written: `false` for a draft the engine would refuse (the row at fault shows why), or without an engine.
   */
  commit() {
    this.#writer.cancel();
    this.#dragWriter.cancel();
    return this.#write();
  }

  /** Discards the edits: reads the draft from the engine again. */
  revert() {
    this.#writer.cancel();
    this.#dragWriter.cancel();
    this.#given = null;
    this.#read();
  }

  // --- following the engine -------------------------------------------------------

  #follow() {
    if (!this.isConnected) return;
    const helios = this.context('helios') ?? null;
    if (helios === this.#helios && (this.#stopReasons || !helios)) return;
    this.#unfollow();
    this.#helios = helios;
    const mappers = helios?.behavior?.mappers ?? null;
    this.#mappers = mappers;
    if (typeof mappers?.on === 'function') {
      const stop = mappers.on('change', (event) => this.#onMappers(event?.detail ?? {}));
      if (typeof stop === 'function') this.#stops.push(stop);
    }
    this.#stopReasons = followReasons(helios, (reason) => this.#onReason(reason), this.signal);
    this.#followNetwork();
  }

  #unfollow() {
    for (const stop of this.#stops) stop();
    this.#stops = [];
    this.#stopReasons?.();
    this.#stopReasons = null;
    this.#unfollowNetwork();
    this.#helios = null;
    this.#mappers = null;
  }

  #followNetwork() {
    const network = this.#helios?.network ?? null;
    if (network === this.#network) return;
    this.#unfollowNetwork();
    this.#network = network;
    if (typeof network?.on !== 'function') return;
    for (const type of ['attribute:changed', 'category:changed']) {
      const stop = network.on(type, (event) => this.#onAttribute(event?.detail ?? event));
      if (typeof stop === 'function') this.#networkStops.push(stop);
    }
  }

  #unfollowNetwork() {
    for (const stop of this.#networkStops) stop();
    this.#networkStops = [];
    this.#network = null;
  }

  #onMappers(detail) {
    if (this.#writing || !this.rendered) return;
    if (this.attribute) this.#drawDetails();
    const { mode, channel } = detail ?? {};
    if (mode && mode !== this.scope) return;
    if (channel && channel !== edgeEnd(this.channel).base) return;
    if (this.#dirty) return;
    this.#read();
  }

  #onReason(reason) {
    if (!this.rendered) return;
    if (reason === 'network') {
      // Whether the domain is automatic is decided with the extent of the network shown until now.
      const fitted = this.#fittedDomain();
      this.#followNetwork();
      this.#dropData();
      this.#remembered.clear();
      this.#read();
      const draft = this.#draft;
      this.#refit = fitted && draft && !this.#dirty && this.#dataKey(draft) === fitted.key && same(draft.scale?.domain, fitted.domain)
        ? fitted
        : null;
    } else if (reason === 'attributes' || reason === 'topology') {
      this.#dropData();
      if (this.#draft && this.#missingSource(this.#draft) && !this.#dirty) this.#read();
      else this.#sync();
    }
  }

  // A value of the attribute the rows read changed: its extent, histogram and categories are read again.
  #onAttribute(detail) {
    const name = typeof detail?.name === 'string' ? detail.name : null;
    if (!name || name.startsWith('_') || !this.#draft) return;
    const source = parseSource(this.#draft.source);
    if (source.name !== name) return;
    this.#dropData();
    this.#sync();
  }

  // The domain of the draft when it is automatic (see the class documentation), with the key of its source; else null.
  #fittedDomain() {
    const draft = this.#draft;
    if (!draft || this.#dirty || (draft.method !== 'scale' && draft.method !== 'color-scale')) return null;
    const extent = this.#extentOf(draft)?.extent;
    const domain = draft.scale?.domain;
    if (!finitePair(extent) || !finitePair(domain)) return null;
    const index = parseSource(draft.source).kind === 'index';
    const fits = same(domain, extent) || (index && domain[0] === extent[0] && domain[1] === extent[1] + 1);
    return fits ? { key: this.#dataKey(draft), domain: [...domain] } : null;
  }

  // Refits an automatic domain to the extent read from the new network, and writes it.
  #refitDomain(refit, extent) {
    const draft = this.#draft;
    if (!draft || this.#dirty || this.#dataKey(draft) !== refit.key || !same(draft.scale?.domain, refit.domain)) return;
    if (!finitePair(extent) || same(extent, refit.domain)) return;
    this.#draft = { ...clone(draft), scale: { ...(draft.scale ?? {}), domain: [...extent] } };
    this.#remember();
    this.#write();
  }

  #dropData() {
    this.#extent?.controller.abort();
    this.#extent = null;
    this.#categories?.controller.abort();
    this.#categories = null;
  }

  // --- the draft -------------------------------------------------------------------

  // The methods the editor is given, else those of the registry. A registry nobody registered the built-ins in
  // (a page that defines single classes) holds none: the built-in methods are used then.
  #collection() {
    if (this.methods) return this.methods;
    const registered = this.context('registry')?.channelMethods ?? null;
    return registered && registered.ids().length ? registered : null;
  }

  #info() {
    return channelInfo(this.scope, this.channel);
  }

  #read() {
    if (!this.rendered || !this.isConnected) return;
    this.#refit = null;
    this.#writer.cancel();
    this.#dragWriter.cancel();
    this.#creating?.abort();
    this.#creating = null;
    const { scope, channel } = this;
    this.#showing = `${scope}.${channel}`;
    this.#generation += 1;
    const given = this.#given;
    this.#given = null;
    if (given && given.scope === scope && given.channel === channel) {
      this.#replace(given);
      return;
    }
    const config = readChannel(this.#mappers, scope, channel);
    let draft = draftOfConfig(this.#collection(), { helios: this.#helios, scope, channel }, config);
    if (draft && this.#missingSource(draft)) draft = disconnectDraft(scope, channel, draft);
    this.#draft = draft;
    this.#dirty = false;
    this.#remember();
    this.#sync();
  }

  // Whether the draft reads an attribute the network does not have.
  #missingSource(draft) {
    const network = this.#helios?.network ?? null;
    if (!network) return false;
    const { kind } = parseSource(draft.source);
    return (kind === 'attribute' || kind === 'node') && !sourceAttribute(network, this.scope, draft.source);
  }

  #remember() {
    const draft = this.#draft;
    if (draft?.source) this.#remembered.set(`${draft.scope}.${draft.channel}.${draft.source}`, clone(draft));
  }

  /**
   * Changes the draft on behalf of the user.
   * @param {(draft: object) => (object | void)} change - Changes a copy of the draft, or returns another.
   * @param {{ final?: boolean }} [options] - `final: false` while a slider is dragged.
   */
  #edit(change, { final = true } = {}) {
    if (!this.#draft) return;
    const copy = clone(this.#draft);
    const next = change(copy) ?? copy;
    this.#commitDraft(next, final);
  }

  #replace(draft) {
    this.#creating?.abort();
    this.#creating = null;
    this.#commitDraft(clone(draft), true);
  }

  #commitDraft(draft, final) {
    this.#draft = draft;
    this.#dirty = true;
    this.#remember();
    this.#sync();
    this.emit('helios-draft-change', { draft: clone(draft), valid: !this.#validate() });
    if (this.apply !== 'live') return;
    if (final) {
      this.#dragWriter.cancel();
      this.#writer();
    } else {
      this.#dragWriter();
    }
  }

  // Why the engine would refuse the draft, or null.
  #validate() {
    const draft = this.#draft;
    if (!draft) return 'channel';
    if (draft.source === 'separate') return 'custom';
    const engine = engineDraftOf(this.#collection(), this.#helios, draft);
    if (engine.error) return engine.error;
    return configFromDraft(this.#helios, engine.draft).error ?? null;
  }

  #write() {
    const draft = this.#draft;
    const helios = this.#helios;
    if (!draft || !helios || !this.isConnected) return false;
    const engine = engineDraftOf(this.#collection(), helios, draft);
    const result = engine.error ? { error: engine.error } : configFromDraft(helios, engine.draft);
    if (result.error) {
      this.#showValidity();
      return false;
    }
    let applied;
    this.#writing = true;
    try {
      applied = applyDraft(helios, engine.draft);
    } finally {
      this.#writing = false;
    }
    if (!applied.applied) {
      this.#showValidity();
      return false;
    }
    if (this.#draft === draft) this.#dirty = false;
    this.#syncButtons();
    if (this.attribute) this.#drawDetails();
    this.emit('helios-apply', { scope: draft.scope, channel: draft.channel, config: clone(engine.config ?? result.config ?? null) ?? null });
    return true;
  }

  // --- drawing ---------------------------------------------------------------------

  #sync() {
    if (!this.rendered || !this.isConnected) return;
    const info = this.#info();
    const label = info ? this.t(info.labelKey) : this.channel;
    this.#group.heading = this.t('channelEditor.heading', { channel: label });
    this.#sourceRow.label = this.t('channelEditor.source');
    this.#sourceRow.hint = this.t('channelEditor.hint.source');
    this.#disconnect.label = this.t('channelEditor.disconnect');
    this.#applyButton.label = this.t('channelEditor.apply');
    this.#revertButton.label = this.t('channelEditor.revert');
    const details = Boolean(this.attribute);
    this.#group.hidden = details;
    this.#details.hidden = !details;
    if (details) this.#drawDetails();
    const draft = this.#draft;
    if (!draft || !info) {
      this.#noteFolds();
      this.#rows.replaceChildren();
      this.#section?.release();
      this.#section = null;
      this.#layout = '';
      this.#syncButtons();
      return;
    }
    this.#syncSources(draft);
    const layout = this.#layoutOf(draft);
    if (layout !== this.#layout) {
      this.#layout = layout;
      this.#build(draft);
    }
    this.#section?.patch(draft);
    this.#disconnect.hidden = !['attribute', 'index', 'visual', 'node', 'separate'].includes(parseSource(draft.source).kind);
    this.#syncButtons();
    this.#showValidity();
    this.#loadData(draft);
  }

  #syncButtons() {
    const manual = this.apply === 'manual';
    this.#applyBar.hidden = !manual;
    this.#revertButton.disabled = !this.#dirty;
    this.#applyButton.disabled = !this.#dirty || Boolean(this.#validate());
  }

  #syncSources(draft) {
    const options = listSources(this.#helios, this.scope, this.channel, { internal: this.internal }).map((source) => ({
      value: source.id,
      label: this.#sourceLabel(source),
    }));
    if (!options.some((option) => option.value === draft.source)) {
      options.push({ value: draft.source, label: this.#sourceLabel({ id: draft.source }), disabled: true });
    }
    if (!same(this.#sourceSelect.options, options)) this.#sourceSelect.options = options;
    const label = this.#sourceLabel({ id: draft.source });
    if (this.#sourceSelect.dataset.heliosTooltip !== label) this.#sourceSelect.dataset.heliosTooltip = label;
    this.#show(this.#sourceSelect, draft.source);
  }

  #sourceLabel(source) {
    const { kind, name } = parseSource(source.id);
    if (kind === 'node') return this.t('channel.source.node', { name: name === '$index' ? this.t('channel.source.index') : name });
    if (kind === 'attribute' || kind === 'visual') return name;
    return hasString(this.context('strings'), `channel.source.${source.id}`) ? this.t(`channel.source.${source.id}`) : source.id;
  }

  // The attribute behind the draft's source, as channelMethods takes it.
  #attributeOf(draft) {
    return sourceAttribute(this.#helios?.network ?? null, this.scope, draft.source);
  }

  #methodsOf(draft) {
    const { kind } = parseSource(draft.source);
    if (!['attribute', 'visual', 'index', 'node'].includes(kind)) return [];
    const attribute = kind === 'index' ? 'index' : this.#attributeOf(draft);
    return this.#sourceMethods(this.channel, draft.source, attribute);
  }

  #sourceMethods(channel, source, attribute) {
    const available = applicableChannelMethods(this.#collection(), this.scope, channel, attribute);
    if (parseSource(source).kind !== 'node') return available;
    return nodeMethods(channel, attribute).map((id) => available.find((method) => method.id === id)).filter(Boolean);
  }

  #methodSpec(id) {
    return listChannelMethods(this.#collection()).find((method) => method.id === id) ?? null;
  }

  #layoutOf(draft) {
    const { kind } = parseSource(draft.source);
    const group = ['attribute', 'visual', 'index'].includes(kind) ? 'attribute' : kind;
    const attribute = group === 'attribute' || kind === 'node' ? this.#attributeOf(draft) : null;
    const methods = this.#methodsOf(draft).map((method) => method.id);
    const spec = draft.method ? this.#methodSpec(draft.method) : null;
    return JSON.stringify([
      this.scope, this.channel, group, draft.method ?? '', Boolean(draft.fixed?.split), methods,
      attribute?.type === 'String' && this.scope !== 'label', spec && !spec.builtin ? this.#generation : 0,
    ]);
  }

  #build(draft) {
    this.#section?.release();
    this.#noteFolds();
    const nodes = [];
    const patches = [];
    const releases = [];
    const faults = {};
    const add = (...items) => nodes.push(...items);
    const patch = (fn) => patches.push(fn);
    const { kind } = parseSource(draft.source);
    if (kind === 'fixed') this.#buildFixed(draft, add, patch, faults);
    else if (kind === 'node') {
      if (!edgeEnd(this.channel).end) this.#buildEndpoints(add, patch);
      if (draft.method !== 'passthrough' || this.#methodsOf(draft).length > 1) this.#buildMethod(draft, add, patch, faults, releases);
    } else if (kind === 'custom') this.#buildCustom(add, patch);
    else if (['attribute', 'visual', 'index'].includes(kind)) this.#buildMethod(draft, add, patch, faults, releases);
    this.#rows.replaceChildren(...nodes);
    this.#section = {
      faults,
      patch: (next) => { for (const fn of patches) fn(next); },
      release: () => { for (const release of releases) release(); },
    };
  }

  // A settings row with a label and a tooltip.
  #row(labelKey, control, hintKey = '', props = {}) {
    return this.el(HeliosSettingRow, {
      class: 'helios-channel-editor__row',
      label: this.t(labelKey),
      hint: hintKey ? this.t(hintKey) : '',
      ...(control && typeof control === 'object' && 'labelledBy' in control ? { for: control } : {}),
      ...props,
    }, control);
  }

  // What the folds of the rows show now. A fold reports a press a moment after it opened (the browser's `toggle`
  // event), and rows that are built again before that report would open it closed.
  #noteFolds() {
    for (const fold of this.#rows.querySelectorAll(':scope .helios-channel-editor__fold[data-fold]')) {
      this.#folds.set(fold.dataset.fold, fold.isOpen === true);
    }
  }

  // A fold that keeps its open state when the rows are built again.
  #fold(id, headingKey, ...children) {
    const fold = this.el(HeliosDisclosure, { class: 'helios-channel-editor__fold', heading: this.t(headingKey), open: this.#folds.get(id) ?? false, dataset: { fold: id } }, ...children);
    fold.addEventListener('helios-toggle', (event) => {
      if (event.target === fold) this.#folds.set(id, Boolean(event.detail?.open));
    });
    return fold;
  }

  #button(labelKey, onPress, hintKey, releases) {
    const button = this.el(HeliosButton, { class: 'helios-channel-editor__button', label: this.t(labelKey) });
    button.addEventListener('helios-press', onPress);
    const release = hintKey ? this.context('tooltips')?.attach?.(button, { text: () => this.t(hintKey), kind: 'hint' }) : null;
    if (typeof release === 'function') releases?.push(release);
    return button;
  }

  #actionsOf(...buttons) {
    return this.el('div', { class: 'helios-channel-editor__actions' }, ...buttons);
  }

  // Calls `apply(value, final)` on each commit of a control, and on its input while it is dragged.
  #wire(control, apply, { live = false } = {}) {
    control.addEventListener('change', (event) => apply(clone(event.detail?.value), true));
    if (live) control.addEventListener('input', (event) => apply(clone(event.detail?.value), false));
    return control;
  }

  #show(control, value) {
    if (!control || control.interacting || value === undefined) return;
    if (!same(control.value, value)) control.value = value;
  }

  #choiceOptions() {
    const info = this.#info();
    return (info?.choices ?? []).map((choice) => [choice.value, this.#choiceLabel(choice)]);
  }

  #choiceLabel(choice) {
    const key = `channel.${this.channel}.${choice.value}`;
    return hasString(this.context('strings'), key) ? this.t(key) : choice.label;
  }

  /**
   * The value control of the channel: a select of the choices, a colour
   * field, a vector field for a position, a slider and field for numbers.
   */
  #valueControl(value, onChange, { hideAlpha = false } = {}) {
    const info = this.#info();
    let control;
    if (info.kind === 'choice') control = this.el(HeliosSelect, { options: this.#choiceOptions(), value: value ?? info.fallback });
    else if (info.kind === 'color') control = this.el(HeliosColorField, { value: value ?? info.fallback, hideAlpha });
    else if (info.kind === 'position') control = this.el(HeliosVectorField, { size: 3, value: Array.isArray(value) ? value : [0, 0, 0] });
    else control = this.el(HeliosValueControl, {
      value: Number.isFinite(value) ? value : info.fallback,
      softMin: 0, softMax: info.range[1], step: edgeEnd(this.channel).base === 'opacity' ? 0.01 : 0.05,
    });
    return this.#wire(control, (next, final) => onChange(next, final), { live: info.kind === 'color' || info.kind === 'number' });
  }

  #valueOrFallback(value) {
    const info = this.#info();
    if (value !== undefined && value !== null) return value;
    return info.kind === 'color' && this.scope !== 'label' ? DEFAULT_CATEGORY_COLOR : clone(info.fallback);
  }

  // --- rows of a fixed value ---------------------------------------------------------

  #buildFixed(draft, add, patch, faults) {
    const info = this.#info();
    const splittable = this.scope === 'edge' && SPLIT_CHANNELS.includes(this.channel);
    if (splittable) {
      const ends = this.#wire(this.el(HeliosSegmented, {
        options: [['shared', this.t('channelEditor.shared')], ['separate', this.t('channelEditor.separate')]],
        value: draft.fixed?.split ? 'separate' : 'shared',
      }), (value) => this.#edit((next) => {
        const fixed = next.fixed ?? {};
        if (value === 'separate' && !fixed.split) {
          const shared = fixed.value ?? info.fallback;
          next.fixed = { split: { source: clone(shared), target: clone(shared) } };
        } else if (value === 'shared' && fixed.split) {
          next.fixed = { value: clone(fixed.split.source ?? info.fallback) };
        }
      }));
      add(this.#row('channelEditor.endpoints', ends, 'channelEditor.hint.split'));
      patch((next) => this.#show(ends, next.fixed?.split ? 'separate' : 'shared'));
    }
    const color = info.kind === 'color';
    if (draft.fixed?.split) {
      for (const end of ['source', 'target']) {
        const control = this.#valueControl(draft.fixed.split[end], (value, final) => this.#edit((next) => {
          next.fixed.split[end] = value;
        }, { final }), { hideAlpha: color });
        const row = this.#row(end === 'source' ? 'channelEditor.sourceValue' : 'channelEditor.targetValue', control, 'channelEditor.hint.value');
        add(row);
        faults.value ??= row;
        patch((next) => this.#show(control, next.fixed?.split?.[end]));
      }
    } else if (this.scope === 'node' && this.channel === 'shape') {
      const select = this.#wire(this.el(HeliosSelect, {
        options: [...this.#choiceOptions(), [SHAPE_CYCLE, this.t('channelEditor.cycle')]],
        value: draft.fixed?.cycle ? SHAPE_CYCLE : (draft.fixed?.value ?? info.fallback),
      }), (value) => this.#edit((next) => {
        next.fixed = value === SHAPE_CYCLE ? { cycle: true } : { value };
      }));
      const row = this.#row('channelEditor.value', select, 'channelEditor.hint.value');
      add(row);
      faults.value = row;
      patch((next) => this.#show(select, next.fixed?.cycle ? SHAPE_CYCLE : (next.fixed?.value ?? info.fallback)));
    } else {
      const control = this.#valueControl(draft.fixed?.value, (value, final) => this.#edit((next) => {
        next.fixed = { value };
      }, { final }), { hideAlpha: color });
      const row = this.#row('channelEditor.value', control, color ? 'channelEditor.hint.color' : 'channelEditor.hint.value');
      add(row);
      faults.value = row;
      patch((next) => this.#show(control, next.fixed?.value ?? info.fallback));
    }
    if (color) {
      const alphaOf = (next) => colorAlpha(next.fixed?.split ? next.fixed.split.source : (next.fixed?.value ?? info.fallback));
      const alpha = this.#wire(this.el(HeliosValueControl, { min: 0, max: 1, softMin: 0, softMax: 1, step: 0.05, value: alphaOf(draft) }),
        (value, final) => this.#edit((next) => {
          const fixed = next.fixed ?? {};
          if (fixed.split) {
            fixed.split.source = withAlpha(fixed.split.source ?? info.fallback, value);
            fixed.split.target = withAlpha(fixed.split.target ?? info.fallback, value);
            next.fixed = { split: fixed.split };
          } else {
            next.fixed = { value: withAlpha(fixed.value ?? info.fallback, value) };
          }
        }, { final }), { live: true });
      add(this.#row('channelEditor.alpha', alpha, 'channelEditor.hint.alpha'));
      patch((next) => this.#show(alpha, alphaOf(next)));
    }
  }

  #buildEndpoints(add, patch) {
    const labels = { both: 'channelEditor.both', source: 'channelEditor.endSource', destination: 'channelEditor.endTarget' };
    const ends = this.#wire(this.el(HeliosSegmented, {
      options: ENDPOINTS.map((end) => [end, this.t(labels[end])]),
      value: this.#draft.endpoints ?? 'both',
    }), (value) => this.#edit((next) => { next.endpoints = value; }));
    add(this.#row('channelEditor.endpoints', ends, 'channelEditor.hint.endpoints'));
    patch((next) => this.#show(ends, next.endpoints ?? 'both'));
  }

  #buildCustom(add, patch) {
    const description = this.el(HeliosTextField, { readOnly: true, multiline: true });
    const source = this.el(HeliosTextField, { readOnly: true });
    add(this.#fold('custom', 'channelEditor.custom',
      this.#row('channelEditor.description', description, 'channelEditor.hint.description'),
      this.#row('channelEditor.customSource', source, 'channelEditor.hint.customSource')));
    patch((next) => {
      this.#show(description, next.custom?.description ?? '');
      this.#show(source, next.custom?.source ?? next.custom?.name ?? '');
    });
  }

  // --- rows of an attribute ----------------------------------------------------------

  #buildMethod(draft, add, patch, faults, releases) {
    const methods = this.#methodsOf(draft);
    const methodLabel = (method) => (method.labelKey ? this.t(method.labelKey) : method.label);
    let mapWith;
    if (methods.length > 1 || !methods.some((method) => method.id === draft.method)) {
      mapWith = this.#wire(this.el(HeliosSelect, {
        options: methods.map((method) => [method.id, methodLabel(method)]),
        value: draft.method ?? '',
      }), (value) => this.#changeMethod(String(value)));
      patch((next) => this.#show(mapWith, next.method ?? ''));
    } else {
      mapWith = this.el('span', { class: 'helios-channel-editor__text', text: methodLabel(methods[0]) });
    }
    const mapRow = this.#row('channelEditor.mapWith', mapWith, 'channelEditor.hint.mapWith');
    add(mapRow);
    faults.method = mapRow;
    const spec = this.#methodSpec(draft.method);
    if (!spec) return;
    if (!spec.builtin) {
      const rows = spec.rows?.(this.#methodContext(draft)) ?? [];
      add(...rows.filter(Boolean));
      return;
    }
    if (spec.id === 'categories') this.#buildCategories(draft, add, patch, faults, releases);
    else if (spec.id === 'ranges') this.#buildRanges(draft, add, patch, faults);
    else if (spec.id === 'scale' || spec.id === 'color-scale') this.#buildScale(draft, add, patch, faults, releases);
  }

  // What a registered method's rows are given.
  #methodContext(draft) {
    return {
      draft: clone(draft),
      helios: this.#helios,
      scope: this.scope,
      channel: this.channel,
      attribute: this.#attributeOf(draft),
      t: (key, params) => this.t(key, params),
      el: (tag, props, ...children) => this.el(tag, props, ...children),
      update: (change, options) => this.#edit(change, options),
      valueControl: (value, onChange) => this.#valueControl(value, (next, final) => onChange(next, final)),
      row: (label, control) => this.el(HeliosSettingRow, { class: 'helios-channel-editor__row', label, ...(control && 'labelledBy' in control ? { for: control } : {}) }, control),
      standardRows: () => [],
    };
  }

  #buildCategories(draft, add, patch, faults, releases) {
    const info = this.#info();
    const color = info.kind === 'color';
    const attribute = this.#attributeOf(draft);
    if (attribute?.type === 'String' && this.scope !== 'label') {
      const actions = this.#actionsOf(this.#button('channelEditor.createCategories', () => this.#categorize(), 'channelEditor.hint.createCategories', releases));
      add(actions);
      faults.categorize = actions;
    }
    if (color) {
      const palette = this.#wire(this.el(HeliosPalettePicker, { kind: 'categorical', value: draft.categories?.palette ?? DEFAULT_CATEGORY_PALETTE }),
        (value) => this.#edit((next) => {
          const categories = next.categories ?? (next.categories = { entries: [] });
          categories.palette = value;
          const colors = this.#paletteValues(value, Math.max(1, (categories.entries ?? []).length, this.#categoryList(next).length));
          this.#relist(next, { fresh: (index) => colors[index % colors.length] });
        }));
      add(this.#row('channelEditor.palette', palette, 'channelEditor.hint.palette'));
      patch((next) => this.#show(palette, next.categories?.palette ?? DEFAULT_CATEGORY_PALETTE));
    }
    const kind = info.kind === 'choice' ? 'choice' : info.kind;
    const table = this.el(HeliosAssignmentTable, {
      class: 'helios-channel-editor__table',
      mode: 'categories',
      kind,
      choices: (info.choices ?? []).map((choice) => ({ value: choice.value, label: this.#choiceLabel(choice) })),
    });
    table.addEventListener('helios-change', (event) => {
      const { values, manual } = event.detail ?? {};
      this.#edit((next) => {
        const categories = next.categories ?? (next.categories = { entries: [] });
        if (manual) categories.order = 'manual';
        this.#relist(next, { values, manual });
      });
    });
    faults.categories = table;
    const other = this.#valueControl(this.#valueOrFallback(draft.categories?.other), (value, final) => this.#edit((next) => {
      (next.categories ?? (next.categories = { entries: [] })).other = value;
    }, { final }), { hideAlpha: true });
    const otherRow = this.#row('channelEditor.other', other, 'channelEditor.hint.other');
    otherRow.classList.add('helios-assignment-table__other');
    table.prepare();
    table.listElement.append(otherRow);
    faults.value = otherRow;
    const order = this.#wire(this.el(HeliosSelect, {
      options: CATEGORY_ORDERS.map((id) => [id, this.t(`channelEditor.order.${id}`)]),
      value: draft.categories?.order ?? 'frequency',
    }), (value) => this.#edit((next) => {
      const categories = next.categories ?? (next.categories = { entries: [] });
      categories.order = value;
      this.#relist(next);
    }));
    const cap = this.el(HeliosValueControl, {
      min: 1, softMax: DEFAULT_CATEGORY_CAP, step: 1, value: draft.categories?.cap ?? DEFAULT_CATEGORY_CAP,
    });
    // Start each preview from the assignments before the gesture. Passing through a smaller
    // limit (including the first digit of a typed number) must not discard custom colours.
    let original = null;
    const previewLimit = (value) => {
      if (value === undefined && !original) return;
      original ??= this.#draft.categories ?? { entries: [] };
      this.#edit((next) => {
        next.categories = clone(original);
        if (value === undefined) return;
        next.categories.cap = Math.max(1, Math.round(value));
        this.#relist(next);
      });
    };
    cap.prepare();
    cap.fieldElement.addEventListener('helios-draft', (event) => previewLimit(event.detail.value));
    cap.addEventListener('helios-commit', ({ detail }) => {
      if (detail.value !== this.#draft.categories?.cap) previewLimit(detail.value);
      if (detail.final) original = null;
    });
    // Pressing the track can start a drag before the text field loses focus.
    cap.addEventListener('focusout', () => { if (!cap.interacting) original = null; });
    const fold = [
      this.#row('channelEditor.order', order, 'channelEditor.hint.order'),
      this.#row('channelEditor.cap', cap, 'channelEditor.hint.cap'),
      table,
    ];
    let distribute = null;
    let direction = null;
    if (info.kind === 'number') {
      const spread = (next) => {
        const categories = next.categories;
        const count = this.#listed(next).length;
        const values = spreadOver(count, categories.distribute ?? [...(info.range ?? [1, 8])], categories.direction ?? 'ascending');
        this.#relist(next, { fresh: (index) => values[index] });
      };
      distribute = this.#wire(this.el(HeliosInterval, { value: draft.categories?.distribute ?? [...(info.range ?? [1, 8])], softMin: 0, softMax: Math.max(8, info.range?.[1] ?? 8) }),
        (value, final) => this.#edit((next) => {
          (next.categories ?? (next.categories = { entries: [] })).distribute = value;
          spread(next);
        }, { final }), { live: true });
      direction = this.#wire(this.el(HeliosSegmented, {
        options: [['ascending', this.t('channelEditor.ascending')], ['descending', this.t('channelEditor.descending')]],
        value: draft.categories?.direction ?? 'ascending',
      }), (value) => this.#edit((next) => {
        (next.categories ?? (next.categories = { entries: [] })).direction = value;
        spread(next);
      }));
      fold.push(this.#row('channelEditor.distribute', distribute, 'channelEditor.hint.distribute'), this.#row('channelEditor.direction', direction, 'channelEditor.hint.direction'));
    }
    add(this.#fold('categories', 'channelEditor.categories', ...fold));
    patch((next) => {
      const categories = next.categories ?? {};
      const entries = categories.entries ?? [];
      const list = this.#categoryList(next);
      if (!same(table.entries, list)) table.entries = list;
      const values = Object.fromEntries(entries.map((entry) => [String(entry.category), entry.value]));
      if (!same(table.values, values)) table.values = values;
      const manual = entries.map((entry) => entry.category);
      if (!same(table.manual, manual)) table.manual = manual;
      if (table.order !== (categories.order ?? 'frequency')) table.order = categories.order ?? 'frequency';
      const limit = Math.min(DEFAULT_CATEGORY_CAP, list.length || DEFAULT_CATEGORY_CAP);
      const capValue = categories.cap ?? limit;
      cap.softMax = Math.max(2, limit);
      cap.slider = list.length > 1;
      if (table.cap !== capValue) table.cap = capValue;
      const palette = color ? this.#paletteValues(categories.palette ?? DEFAULT_CATEGORY_PALETTE, Math.max(1, list.length)) : null;
      if (!same(table.palette, palette)) table.palette = palette;
      this.#show(other, this.#valueOrFallback(categories.other));
      this.#show(order, categories.order ?? 'frequency');
      if (cap.fieldElement.draftValue === undefined) this.#show(cap, capValue);
      if (distribute) this.#show(distribute, categories.distribute ?? [...(info.range ?? [1, 8])]);
      if (direction) this.#show(direction, categories.direction ?? 'ascending');
    });
  }

  #buildRanges(draft, add, patch, faults) {
    const info = this.#info();
    const table = this.el(HeliosAssignmentTable, {
      class: 'helios-channel-editor__table',
      mode: 'ranges',
      kind: info.kind,
      choices: (info.choices ?? []).map((choice) => ({ value: choice.value, label: this.#choiceLabel(choice) })),
      bounds: [...(draft.ranges?.bounds ?? [])],
      values: clone(draft.ranges?.values ?? []),
    });
    table.addEventListener('helios-change', (event) => {
      const { values, bounds } = event.detail ?? {};
      this.#edit((next) => {
        next.ranges = { ...(next.ranges ?? {}), bounds: [...(bounds ?? [])], values: clone(values ?? []) };
      });
    });
    const row = table;
    add(row);
    faults.ranges = row;
    faults.value = row;
    patch((next) => {
      const bounds = next.ranges?.bounds ?? [];
      const values = next.ranges?.values ?? [];
      if (!same(table.bounds, bounds)) table.bounds = [...bounds];
      if (!same(table.values, values)) table.values = clone(values);
      const extent = this.#extentOf(next)?.extent ?? null;
      if (!same(table.extent, extent)) table.extent = extent;
    });
  }

  #buildScale(draft, add, patch, faults, releases) {
    const info = this.#info();
    const color = draft.method === 'color-scale';
    if (color) {
      const palette = this.#wire(this.el(HeliosPalettePicker, { kind: 'sequential', value: draft.scale?.palette ?? DEFAULT_SCALE_PALETTE }),
        (value) => this.#edit((next) => { next.scale = { ...(next.scale ?? {}), palette: value }; }));
      add(this.#row('channelEditor.palette', palette, 'channelEditor.hint.colormap'));
      patch((next) => this.#show(palette, next.scale?.palette ?? DEFAULT_SCALE_PALETTE));
    } else {
      const range = this.#wire(this.el(HeliosInterval, { allowReverse: true, value: draft.scale?.range ?? [...(info.range ?? [1, 8])] }),
        (value, final) => this.#edit((next) => { next.scale = { ...(next.scale ?? {}), range: value }; }, { final }), { live: true });
      add(this.#row('channelEditor.outputRange', range, 'channelEditor.hint.outputRange'));
      patch((next) => {
        const value = next.scale?.range ?? [...(info.range ?? [1, 8])];
        const low = Math.min(0, info.range?.[0] ?? 0, ...value.filter(Number.isFinite));
        const high = Math.max(info.range?.[1] ?? 1, ...value.filter(Number.isFinite));
        if (range.softMin !== low) range.softMin = low;
        if (range.softMax !== high) range.softMax = high;
        this.#show(range, value);
      });
    }

    const plot = rangeHistogram(this, this.#binOptions, () => {
      this.#extent?.controller.abort();
      this.#extent = null;
      if (this.#draft) this.#loadData(this.#draft);
    });
    const domain = this.#wire(this.el(HeliosInterval, { class: 'helios-channel-editor__interval', value: draft.scale?.domain ?? [0, 1] }),
      (value, final) => this.#edit((next) => { next.scale = { ...(next.scale ?? {}), domain: value }; }, { final }), { live: true });
    const domainRow = this.el(HeliosSettingRow, {
      class: 'helios-channel-editor__row helios-channel-editor__domain', label: this.t('channelEditor.domain'), hint: this.t('channelEditor.hint.domain'), for: domain,
    }, domain);
    domainRow.labelElement.append(plot.button);
    add(domainRow);
    faults.domain = domainRow;
    patch((next) => {
      const scale = next.scale ?? {};
      const given = finitePair(scale.domain) ? scale.domain : [0, 1];
      const divergent = color && scale.divergent === true;
      const half = Math.max(Math.abs(given[0]), Math.abs(given[1]));
      const shown = divergent ? [-half, half] : given;
      const read = this.#extentOf(next);
      const extent = read?.extent ?? null;
      const low = Math.min(...shown, ...(extent ?? []));
      const high = Math.max(...shown, ...(extent ?? []));
      if (Number.isFinite(low) && domain.softMin !== low) domain.softMin = low;
      if (Number.isFinite(high) && domain.softMax !== (high > low ? high : low + 1)) domain.softMax = high > low ? high : low + 1;
      if (domain.disabled !== divergent) domain.disabled = divergent;
      this.#show(domain, shown);
      const summary = this.distributions ? read?.summary : null;
      plot.show(domain, summary);
      domainRow.layout = summary?.count ? 'stacked' : 'columns';
    });

    // The fold: transform, limits and overrides.
    const label = this.scope === 'label';
    const index = parseSource(draft.source).kind === 'index';
    const transforms = DRAFT_TRANSFORMS.filter((id) => id !== 'percentile' || !label || index);
    const transform = this.#wire(this.el(HeliosSelect, {
      options: transforms.map((id) => [id, this.t(`channelEditor.transform.${id}`)]),
      value: draft.scale?.transform ?? 'linear',
    }), (value) => this.#edit((next) => { next.scale = { ...(next.scale ?? {}), transform: value }; }));
    const exponent = this.#wire(this.el(HeliosValueControl, { softMin: 0.1, softMax: 4, step: 0.05, value: draft.scale?.exponent ?? 1 }),
      (value, final) => this.#edit((next) => { next.scale = { ...(next.scale ?? {}), exponent: Number(value) }; }, { final }), { live: true });
    const missing = this.#valueControl(this.#valueOrFallback(draft.scale?.missing), (value, final) => this.#edit((next) => {
      next.scale = { ...(next.scale ?? {}), missing: value };
    }, { final }));
    const transformRow = this.#row('channelEditor.transform', transform, 'channelEditor.hint.transform');
    const missingRow = this.#row('channelEditor.missing', missing, 'channelEditor.hint.missing');
    faults.percentile = transformRow;
    faults.value = missingRow;
    const fine = [transformRow, this.#row('channelEditor.exponent', exponent, 'channelEditor.hint.exponent'), missingRow];
    patch((next) => {
      this.#show(transform, next.scale?.transform ?? 'linear');
      this.#show(exponent, next.scale?.exponent ?? 1);
      this.#show(missing, this.#valueOrFallback(next.scale?.missing));
    });
    if (color) {
      const toggle = (key, fallback, hintKey, labelKey) => {
        const control = this.#wire(this.el(HeliosSwitch, { value: draft.scale?.[key] ?? fallback }),
          (value) => this.#edit((next) => { next.scale = { ...(next.scale ?? {}), [key]: Boolean(value) }; }));
        fine.push(this.#row(labelKey, control, hintKey));
        patch((next) => this.#show(control, next.scale?.[key] ?? fallback));
      };
      toggle('divergent', false, 'channelEditor.hint.diverging', 'channelEditor.diverging');
      toggle('clampMin', true, 'channelEditor.hint.clampMin', 'channelEditor.clampMin');
      toggle('clampMax', true, 'channelEditor.hint.clampMax', 'channelEditor.clampMax');
      const alpha = this.#wire(this.el(HeliosValueControl, { min: 0, max: 1, softMin: 0, softMax: 1, step: 0.05, value: draft.scale?.alpha ?? 1 }),
        (value, final) => this.#edit((next) => { next.scale = { ...(next.scale ?? {}), alpha: Number(value) }; }, { final }), { live: true });
      fine.push(this.#row('channelEditor.alpha', alpha, 'channelEditor.hint.colorAlpha'));
      patch((next) => this.#show(alpha, next.scale?.alpha ?? 1));
    }
    const overrides = this.el('div', { class: 'helios-channel-editor__overrides' });
    const groups = [];
    const remove = this.#button('channelEditor.removeOverride', () => this.#edit((next) => {
      next.scale = { ...(next.scale ?? {}), overrides: (next.scale?.overrides ?? []).slice(0, -1) };
    }), null, releases);
    const addButton = this.#button('channelEditor.addOverride', () => this.#edit((next) => {
      const list = [...(next.scale?.overrides ?? [])];
      list.push({ condition: '=', match: 0, value: this.#valueOrFallback(next.scale?.missing) });
      next.scale = { ...(next.scale ?? {}), overrides: list };
    }), null, releases);
    fine.push(overrides, this.#actionsOf(addButton, remove));
    add(this.#fold('transform', 'channelEditor.fine', ...fine));
    patch((next) => {
      const list = next.scale?.overrides ?? [];
      while (groups.length > list.length) groups.pop().rows.forEach((row) => row.remove());
      while (groups.length < list.length) groups.push(this.#overrideGroup(groups.length, overrides));
      list.forEach((override, position) => {
        const group = groups[position];
        this.#show(group.condition, override.condition ?? '=');
        this.#show(group.match, Number.isFinite(override.match) ? override.match : 0);
        group.match.disabled = override.condition === 'NaN' || override.condition === 'Null';
        this.#show(group.value, this.#valueOrFallback(override.value));
      });
      remove.hidden = list.length === 0;
    });
  }

  // The three rows of one override.
  #overrideGroup(position, container) {
    const change = (apply) => this.#edit((next) => {
      const list = clone(next.scale?.overrides ?? []);
      if (!list[position]) return;
      apply(list[position]);
      next.scale = { ...(next.scale ?? {}), overrides: list };
    });
    const condition = this.#wire(this.el(HeliosSelect, { options: OVERRIDE_CONDITIONS.map((entry) => [entry.condition, entry.condition]), value: '=' }),
      (value) => change((override) => { override.condition = value; }));
    const match = this.#wire(this.el(HeliosNumberField, { value: 0 }), (value) => change((override) => { override.match = Number(value); }));
    const value = this.#valueControl(undefined, (next) => change((override) => { override.value = next; }));
    const rows = [
      this.#row('channelEditor.overrideWhen', condition, 'channelEditor.hint.overrideWhen'),
      this.#row('channelEditor.match', match, 'channelEditor.hint.match'),
      this.#row('channelEditor.overrideValue', value, 'channelEditor.hint.overrideValue'),
    ];
    container.append(...rows);
    return { rows, condition, match, value };
  }

  // --- categories -----------------------------------------------------------------

  // Every category of the draft's attribute: read from the network, or, until then, the draft's own.
  #categoryList(draft) {
    const key = this.#dataKey(draft);
    const read = this.#categories?.key === key ? this.#categories.list : null;
    const entries = draft.categories?.entries ?? [];
    if (read) {
      const known = new Set(read.map((entry) => String(entry.id)));
      return [...read, ...entries.filter((entry) => !known.has(String(entry.category))).map((entry) => ({ id: entry.category, label: String(entry.category), count: 0 }))];
    }
    return entries.map((entry) => ({ id: entry.category, label: String(entry.category), count: 0 }));
  }

  // The categories that have a value of their own, in their order.
  #listed(draft, manual = null) {
    const categories = draft.categories ?? {};
    return orderCategoricalEntries(this.#categoryList(draft), {
      sortOrder: categories.order ?? 'frequency',
      manualOrder: manual ?? (categories.entries ?? []).map((entry) => entry.category),
      maxCategories: categories.cap ?? DEFAULT_CATEGORY_CAP,
    });
  }

  /**
   * Makes the draft's entries the listed categories, in their order: each
   * keeps its value, takes the one given, or a fresh one.
   */
  #relist(draft, { values = null, manual = null, fresh = null } = {}) {
    const categories = draft.categories ?? (draft.categories = { entries: [] });
    const current = new Map((categories.entries ?? []).map((entry) => [String(entry.category), entry.value]));
    categories.entries = this.#listed(draft, manual).map((entry, index) => {
      const key = String(entry.id);
      let value;
      if (values && key in values) value = values[key];
      else if (fresh) value = fresh(index);
      else if (current.has(key)) value = current.get(key);
      else value = this.#freshValue(categories, index);
      return { category: entry.id, value: clone(value) };
    });
  }

  #freshValue(categories, index) {
    const info = this.#info();
    if (info.kind === 'color') {
      const colors = this.#paletteValues(categories.palette ?? DEFAULT_CATEGORY_PALETTE, index + 1);
      return colors.length ? colors[index % colors.length] : this.#valueOrFallback(categories.other);
    }
    if (info.choices) return info.choices[index % info.choices.length].value;
    return this.#valueOrFallback(categories.other);
  }

  // The colours of a palette as the engine reads them. A nickname of the engine finds the palette it names.
  #paletteValues(key, count) {
    const catalog = paletteCatalog(this.context('registry') ?? undefined);
    const found = paletteKeyIn(key, catalog);
    const entry = found ? catalog.find((item) => item.key === found) : null;
    if (!entry) return [];
    if (typeof entry.values === 'function') return entry.values(count);
    return entry.colors(count).map(paletteColorToValue);
  }

  // "Create categories": the String attribute becomes a Category attribute, and the draft its categories.
  async #categorize() {
    const draft = this.#draft;
    const network = this.#helios?.network ?? null;
    const { name, kind } = parseSource(draft?.source);
    if (!network || !name) return;
    const api = this.scope === 'edge' && kind !== 'node' ? 'Edge' : 'Node';
    network[`categorize${api}Attribute`]?.(name, { sortOrder: 'frequency' });
    this.#dropData();
    this.#remembered.delete(`${this.scope}.${this.channel}.${draft.source}`);
    const spec = this.#methodSpec('categories');
    const next = await this.#create(spec, draft.source, draft);
    if (next) this.#replace(next);
  }

  // --- sources and methods ----------------------------------------------------------

  async #changeSource(id) {
    const draft = this.#draft;
    if (!draft || !id || id === draft.source) return;
    const { scope, channel } = this;
    const remembered = this.#remembered.get(`${scope}.${channel}.${id}`);
    if (remembered) {
      this.#replace(remembered);
      return;
    }
    const { kind } = parseSource(id);
    const info = this.#info();
    const keep = draft.fixed ? { fixed: clone(draft.fixed) } : {};
    if (kind === 'fixed') {
      this.#replace({ scope, channel, source: 'fixed', fixed: clone(draft.fixed) ?? { value: clone(info.fallback) } });
      return;
    }
    if (PLAIN_SOURCES.includes(kind)) {
      this.#replace({ scope, channel, source: id, ...keep });
      return;
    }
    if (kind === 'custom' || kind === 'unknown') return;
    const attribute = sourceAttribute(this.#helios?.network ?? null, scope, id);
    const methods = this.#sourceMethods(channel, id, attribute);
    if (!methods.length) return;
    const next = await this.#create(methods[0], id, draft);
    if (next) this.#replace(next);
  }

  async #changeMethod(id) {
    const draft = this.#draft;
    if (!draft || id === draft.method) return;
    const spec = this.#methodSpec(id);
    if (!spec) return;
    const remembered = this.#remembered.get(`${this.scope}.${this.channel}.${draft.source}#${id}`);
    this.#remembered.set(`${this.scope}.${this.channel}.${draft.source}#${draft.method}`, clone(draft));
    if (remembered) {
      this.#replace(remembered);
      return;
    }
    const next = await this.#create(spec, draft.source, draft);
    if (next) this.#replace(next);
  }

  // The draft a method starts with for a source; null when it was replaced by a newer request or the editor went away.
  async #create(spec, source, from) {
    if (!spec) return null;
    this.#creating?.abort();
    const controller = new AbortController();
    this.#creating = controller;
    const info = this.#info();
    const colors = info.kind === 'color' ? this.#paletteValues(DEFAULT_CATEGORY_PALETTE, CATEGORY_STRING_LIMIT) : undefined;
    let next = null;
    try {
      next = await spec.create({ helios: this.#helios, scope: this.scope, channel: this.channel, source, from, signal: controller.signal, colors });
    } catch {
      next = null;
    }
    if (controller.signal.aborted || this.#creating !== controller || !this.isConnected) return null;
    this.#creating = null;
    return next ? { ...next, scope: this.scope, channel: this.channel } : null;
  }

  #disconnectSource() {
    if (!this.#draft) return;
    this.#replace(disconnectDraft(this.scope, this.channel, this.#draft));
    this.#sourceSelect.focus({ preventScroll: true });
  }

  // --- the network's values ---------------------------------------------------------

  #dataKey(draft) {
    return `${this.scope}|${draft?.source ?? ''}`;
  }

  #extentOf(draft) {
    return this.#extent?.key === this.#dataKey(draft) ? this.#extent : null;
  }

  // Starts the reads the rows need: the extent and histogram of a scale or ranges, the categories of a category list.
  #loadData(draft) {
    const network = this.#helios?.network ?? null;
    if (!network) return;
    const key = this.#dataKey(draft);
    const { kind } = parseSource(draft.source);
    if (!['attribute', 'visual', 'index', 'node'].includes(kind)) return;
    const method = draft.method;
    // The histogram is read only for a scale, and only while the distributions are drawn.
    const bins = method !== 'ranges' && this.distributions !== false;
    const scaled = method === 'scale' || method === 'color-scale' || method === 'ranges';
    const read = this.#extent;
    if (scaled && read?.key === key && bins && !read.binned) {
      // The distributions were turned on: only the histogram is read, the extent is kept.
      read.binned = true;
      this.#histogram(network, draft.source, read.controller.signal).then((summary) => {
        if (this.#extent !== read || read.controller.signal.aborted || !this.isConnected) return;
        read.summary = summary;
        if (this.#draft) this.#section?.patch(this.#draft);
      }, () => {});
    }
    if (scaled && read?.key !== key) {
      this.#extent?.controller.abort();
      const controller = new AbortController();
      const record = { key, controller, extent: null, summary: null, binned: bins };
      this.#extent = record;
      // Counting the bins already requires a pass over the extent.
      const data = bins
        ? this.#histogram(network, draft.source, controller.signal).then((summary) => ({
          extent: summary?.count ? extentLimits([summary.min, summary.max]) : null, summary,
        }))
        : attributeExtent(network, this.scope, draft.source, { signal: controller.signal }).then((extent) => ({ extent, summary: null }));
      data.then(({ extent, summary }) => {
        if (this.#extent !== record || controller.signal.aborted || !this.isConnected) return;
        record.extent = extent;
        // A histogram read since (the distributions turned on meanwhile) is kept.
        record.summary = summary ?? record.summary;
        const refit = this.#refit;
        if (refit?.key === key) {
          this.#refit = null;
          this.#refitDomain(refit, extent);
        }
        if (this.#draft) this.#section?.patch(this.#draft);
      }, () => {});
    }
    if (method === 'categories' && this.#categories?.key !== key) {
      this.#categories?.controller.abort();
      const controller = new AbortController();
      const record = { key, controller, list: null };
      this.#categories = record;
      this.#readCategories(network, draft.source, controller.signal).then((list) => {
        if (this.#categories !== record || controller.signal.aborted || !this.isConnected || !list) return;
        record.list = list;
        if (this.#draft) this.#section?.patch(this.#draft);
      }, () => {});
    }
  }

  // Read active ids for Index and scalar values for numeric attributes.
  async #histogram(network, source, signal) {
    const { kind, name } = parseSource(source);
    const elements = this.scope === 'edge' && kind !== 'node' ? 'edge' : 'node';
    let internal = null;
    if (kind !== 'index' && name !== '$index') {
      const attribute = sourceAttribute(network, this.scope, source);
      if (!attribute || attribute.dimension !== 1 || !isNumericType(attribute.type)) return null;
      internal = elements === 'node' && NODE_VISUAL_SOURCES[name] ? NODE_VISUAL_SOURCES[name].internal : name;
    }
    const result = await scanExtent(network, elements, internal, { bins: { ...this.#binOptions }, signal });
    return result?.summary ?? null;
  }

  /**
   * The categories of a Category attribute (ids, labels from its dictionary)
   * or of a String attribute (its texts, at most `CATEGORY_STRING_LIMIT`),
   * each with its count, read in slices of `CHANNEL_SCAN_CHUNK` elements in
   * one buffer session each. The dictionary, which allocates, is read first.
   */
  async #readCategories(network, source, signal) {
    const { kind, name } = parseSource(source);
    const elements = this.scope === 'edge' && kind !== 'node' ? 'edge' : 'node';
    const attribute = describeAttribute(network, elements, name);
    if (!attribute || (attribute.type !== 'Category' && attribute.type !== 'String')) return null;
    const api = elements === 'edge' ? 'Edge' : 'Node';
    const strings = attribute.type === 'String';
    const counts = new Map();
    const labels = new Map();
    if (!strings) {
      for (const entry of network[`get${api}AttributeCategoryDictionary`]?.(name)?.entries ?? []) {
        labels.set(entry.id, String(entry.label));
        counts.set(entry.id, 0);
      }
    }
    // In the order of the ids: the order the network is drawn in changes between two turns when an element is
    // selected or hovered (elementIds.js).
    const ids = elementIds(network, elements);
    const total = ids.end;
    let from = ids.start;
    while (from < total) {
      if (signal.aborted) return null;
      const deadline = performance.now() + CHANNEL_SCAN_BUDGET_MS;
      do {
        const stop = Math.min(total, from + CHANNEL_SCAN_CHUNK);
        network.withBufferAccess(() => {
          const buffer = network[`get${api}AttributeBuffer`](name);
          for (; from < stop; from += 1) {
            if (!ids.has(from)) continue;
            const value = strings ? buffer.getString(from) : buffer.view[from];
            if (strings && (typeof value !== 'string' || !value || value === '__NA__')) continue;
            if (strings && !counts.has(value) && counts.size >= CATEGORY_STRING_LIMIT) continue;
            counts.set(value, (counts.get(value) ?? 0) + 1);
          }
        });
      } while (from < total && performance.now() < deadline);
      if (from < total) await new Promise((resolve) => { setTimeout(resolve, 0); });
    }
    if (signal.aborted) return null;
    return [...counts.keys()].map((id) => ({ id, label: labels.get(id) ?? String(id), count: counts.get(id) }));
  }

  // --- validity ---------------------------------------------------------------------

  // The row at fault shows why the engine would refuse the draft.
  #showValidity() {
    const found = this.#draft ? this.#validate() : null;
    // A custom mapping is shown, not edited: that it cannot be written is no fault of a row.
    const error = found === 'custom' ? null : found;
    if (this.#invalid) {
      this.#invalid.removeAttribute('aria-invalid');
      this.#invalid.setCustomValidity?.('');
      this.#invalid = null;
    }
    if (!error) {
      this.#note.hidden = true;
      this.#note.text = '';
      return;
    }
    const message = hasString(this.context('strings'), `channel.error.${error}`) ? this.t(`channel.error.${error}`) : this.t('channelEditor.invalid');
    const row = this.#section?.faults?.[error] ?? null;
    const anchor = row ?? this.#sourceRow;
    if (this.#note.previousElementSibling !== anchor) anchor.after(this.#note);
    this.#note.text = message;
    this.#note.hidden = false;
    const control = anchor.controlElement ?? null;
    const target = control?.focusTarget ?? control;
    if (target && typeof target.setAttribute === 'function') {
      target.setAttribute('aria-invalid', 'true');
      target.setCustomValidity?.(message);
      this.#invalid = target;
    }
  }

  // --- the attribute's details ------------------------------------------------------

  #drawDetails() {
    const name = this.attribute;
    if (!name || !this.rendered) return;
    const network = this.#helios?.network ?? null;
    const source = boardSourceId(name);
    const attribute = sourceAttribute(network, this.scope, source);
    this.#details.heading = this.t('channelEditor.attributeHeading', { name: this.#sourceLabel({ id: source }) });
    this.#typeRow.label = this.t('channelEditor.dataType');
    this.#typeRow.hint = this.t('channelEditor.hint.dataType');
    const type = attribute ? attributeTypeLabel(attribute.type, attribute.dimension) : '';
    if (this.#typeText.textContent !== type) this.#typeText.textContent = type;
    const used = [];
    const free = [];
    for (const channel of boardChannels(this.scope, edgeEnd(this.channel).end || this.context('settings')?.get('mapping.edge.board.splitEnds'))) {
      const config = readChannel(this.#mappers, this.scope, channel.id);
      const configs = config?.type === 'edgeEndpoints' ? Object.values(config.value) : [config];
      if (configs.some((part) => sourceOf(part, this.scope, channel.id) === source)) used.push(channel);
      else if (this.#sourceMethods(channel.id, source, attribute).length) free.push(channel);
    }
    this.#usedRow.label = this.t('channelEditor.usedBy');
    this.#usedRow.hint = this.t('channelEditor.hint.usedBy');
    this.#usedRow.hidden = used.length === 0;
    const keys = new Set(used.map((channel) => channel.id));
    for (const [id, button] of this.#usedButtons) {
      if (keys.has(id)) continue;
      button.remove();
      this.#usedButtons.delete(id);
    }
    for (const channel of used) {
      let button = this.#usedButtons.get(channel.id);
      if (!button) {
        button = this.el(HeliosButton, { class: 'helios-channel-editor__button', dataset: { channel: channel.id } });
        button.addEventListener('helios-press', () => this.#select(channel.id));
        this.#usedButtons.set(channel.id, button);
      }
      button.label = this.t(channel.labelKey);
      this.#usedBox.append(button);
    }
    this.#connectRow.label = this.t('channelEditor.connectTo');
    this.#connectRow.hint = this.t('channelEditor.hint.connectTo');
    this.#connectRow.hidden = free.length === 0;
    const options = [['', this.t('channelEditor.chooseVisual')], ...free.map((channel) => [channel.id, this.t(channel.labelKey)])];
    if (!same(this.#connectSelect.options, options)) this.#connectSelect.options = options;
    this.#show(this.#connectSelect, '');
    this.#viewButton.label = this.t('channelEditor.viewData');
    this.#viewBar.hidden = Boolean(attribute?.index || attribute?.internal || attribute?.name?.startsWith('_'));
    this.#viewButton.disabled = !this.#commands();
  }

  #commands() {
    const commands = this.context('commands') ?? null;
    if (!commands || typeof commands.run !== 'function') return null;
    return typeof commands.has === 'function' && !commands.has('panel.open') ? null : commands;
  }

  #viewData() {
    const name = this.attribute;
    const commands = this.#commands();
    if (!name || !commands) return;
    const source = parseSource(boardSourceId(name));
    const scope = this.scope === 'edge' && source.kind !== 'node' ? 'edge' : 'node';
    Promise.resolve(commands.run('panel.open', { id: 'data', tab: 'fields', keep: true, params: { attribute: { scope, name: source.name ?? name } } })).catch(() => {});
  }

  // "Connect to": the attribute drives the channel by its first method, written at once, and the channel is chosen.
  async #connectTo(channel) {
    const name = this.attribute;
    const helios = this.#helios;
    if (!name || !helios) return;
    const source = boardSourceId(name);
    const attribute = sourceAttribute(helios.network ?? null, this.scope, source);
    const method = this.#sourceMethods(channel, source, attribute)[0];
    if (!method) return;
    const before = draftOfConfig(this.#collection(), { helios, scope: this.scope, channel }, readChannel(this.#mappers, this.scope, channel));
    const info = channelInfo(this.scope, channel);
    const colors = info?.kind === 'color' ? this.#paletteValues(DEFAULT_CATEGORY_PALETTE, CATEGORY_STRING_LIMIT) : undefined;
    const controller = new AbortController();
    this.#creating?.abort();
    this.#creating = controller;
    let draft = null;
    try {
      draft = await method.create({ helios, scope: this.scope, channel, source, from: before, signal: controller.signal, colors });
    } catch {
      draft = null;
    }
    if (controller.signal.aborted || !this.isConnected || !draft) return;
    this.#creating = null;
    const engine = engineDraftOf(this.#collection(), helios, { ...draft, scope: this.scope, channel });
    if (engine.error) return;
    this.#writing = true;
    try {
      applyDraft(helios, engine.draft);
    } finally {
      this.#writing = false;
    }
    this.#select(channel);
  }

  #select(channel) {
    if (!this.emit('helios-select', { channel }, { cancelable: true })) return;
    setInternal(this, 'attribute', null);
    setInternal(this, 'channel', channel);
  }
}

// --- colours ---------------------------------------------------------------------

// The six or eight hexadecimal digits of a colour written as text, or null.
function hexDigits(color) {
  const match = /^#([0-9a-f]{3,8})$/i.exec(String(color ?? '').trim());
  if (!match) return null;
  let digits = match[1];
  if (digits.length === 3 || digits.length === 4) digits = [...digits].map((digit) => digit + digit).join('');
  return digits.length === 6 || digits.length === 8 ? digits.toLowerCase() : null;
}

/**
 * The opacity of a colour, as a mapper stores it: the fourth part of
 * `[r, g, b, a]`, or the last two digits of `#rrggbbaa`.
 * @param {string | number[]} color
 * @returns {number} From 0 to 1; 1 when the colour has none.
 */
function colorAlpha(color) {
  if (Array.isArray(color)) return Number.isFinite(color[3]) ? color[3] : 1;
  const digits = hexDigits(color);
  return digits?.length === 8 ? parseInt(digits.slice(6), 16) / 255 : 1;
}

/**
 * A colour with another opacity, in the form it was given.
 * @param {string | number[]} color
 * @param {number} alpha
 * @returns {string | number[]}
 */
function withAlpha(color, alpha) {
  const value = Math.min(1, Math.max(0, Number(alpha)));
  if (Array.isArray(color)) {
    const [r = 0, g = 0, b = 0] = color;
    return [r, g, b, value];
  }
  const digits = hexDigits(color) ?? '000000';
  return `#${digits.slice(0, 6)}${Math.round(value * 255).toString(16).padStart(2, '0')}`;
}
