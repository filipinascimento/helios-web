/**
 * The Mapping & style view: how data becomes appearance. Which attribute
 * drives each visual channel of nodes, edges and labels (the mapping board
 * and the channel editor), the scale of each kind of mark, the labels, the
 * density layer and the legends.
 *
 * Specification: docs/ui/spec/12_views_appearance_and_output.md, section 2.
 */
import { readColor, writeColor } from '../components/controls/color.js';
import { channelInfo, edgeEnd } from '../components/editors/channels.js';
import { HeliosChannelEditor } from '../components/editors/HeliosChannelEditor.js';
import { HeliosMappingBoard } from '../components/editors/HeliosMappingBoard.js';
import { HeliosView } from './HeliosView.js';
import {
  DENSITY_DEGREE,
  DENSITY_NONE,
  DENSITY_PREFIX,
  DENSITY_RESOLUTIONS,
  DENSITY_UNIFORM,
  densityComparison,
  densityKey,
  densityPaletteOption,
  densityProperties,
  findPalette,
  zeroColor,
} from './mappingDensity.js';

const LABELS = 'behaviors.labels.';
const LEGENDS = 'behaviors.legends.';
const APPEARANCE = 'behaviors.appearance.';
const MODE = `${LABELS}mode`;
const SOURCE = `${LABELS}source`;
const ENABLED = `${LEGENDS}enabled`;
const BACKGROUND = `${APPEARANCE}background`;

const DENSITY_ENABLED = densityKey('enabled');
const DENSITY_PROPERTY = densityKey('property');
const DENSITY_COMPARE = densityKey('compareProperty');
const DENSITY_MODE = densityKey('comparisonMode');
const DENSITY_PALETTES = Object.freeze(['colormap', 'divergingColormap', 'logRatioColormap'].map(densityKey));

/** The UI state of the Density tab, saved with the document: "Diverging palettes" and "Background". */
const DIVERGING = 'mapping.density.diverging';
const MATCH_BACKGROUND = 'mapping.density.matchBackground';
const MATCH_VALUES = Object.freeze(['manual', 'match']);

/** The value of "Text source" that names a node by its id. */
const ID_SOURCE = '$id';

/** The scope of the mapping part of each tab that has one. */
const TAB_SCOPES = Object.freeze({ nodes: 'node', edges: 'edge', labels: 'label' });

// The key of the channel a scope's board and editor show (the board's own key).
const channelKey = (scope) => `mapping.${scope}.channel`;

// The names of the options of a key, by value.
const MODE_NAMES = Object.freeze({ off: 'mapping.labels.off', auto: 'mapping.labels.auto', 'selected-only': 'mapping.labels.selected' });
const PRESET_NAMES = Object.freeze({ stable: 'mapping.preset.stable', balanced: 'mapping.preset.balanced', responsive: 'mapping.preset.responsive' });
const ROUTING_NAMES = Object.freeze({
  off: 'mapping.edges.routing.off',
  offset: 'mapping.edges.routing.offset',
  curved: 'mapping.edges.routing.curved',
  clockwise: 'mapping.edges.routing.clockwise',
});
const ARROW_NAMES = Object.freeze({ triangle: 'mapping.edges.arrow.triangle', diamond: 'mapping.edges.arrow.diamond', bar: 'mapping.edges.arrow.bar' });
const CLICK_NAMES = Object.freeze({ highlight: 'mapping.legends.click.highlight', select: 'mapping.legends.click.select' });
const COMPARISON_NAMES = Object.freeze({ difference: 'mapping.density.mode.difference', logRatio: 'mapping.density.mode.logRatio' });
const FOCUS_NAMES = Object.freeze({
  auto: 'mapping.density.focus.auto',
  off: 'mapping.density.focus.off',
  selected: 'mapping.density.focus.selected',
  highlighted: 'mapping.density.focus.highlighted',
  'selected-or-highlighted': 'mapping.density.focus.either',
});
const MATCH_NAMES = Object.freeze({ manual: 'mapping.density.manual', match: 'mapping.density.match' });

// The legends a network can have, in the order of their rows: the field of the key to the string of its label.
const LEGEND_KINDS = Object.freeze([
  ['showNodeColor', 'mapping.legends.nodeColor'],
  ['showEdgeColor', 'mapping.legends.edgeColor'],
  ['showNodeSize', 'mapping.legends.nodeSize'],
  ['showEdgeWidth', 'mapping.legends.edgeWidth'],
  ['showLabelColor', 'mapping.legends.labelColor'],
  ['showDensity', 'mapping.legends.density'],
]);

// An attribute a user gave a network, and not one the engine keeps for itself.
const isPublicName = (name) => typeof name === 'string' && name !== '' && !name.startsWith('_');

// Two colours that differ by less than one step of eight bits are the same.
const sameColor = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length >= 3 && b.length >= 3
  && [0, 1, 2, 3].every((index) => Math.abs((Number(a[index] ?? 1)) - (Number(b[index] ?? 1))) < 0.5 / 255);

/**
 * The Mapping & style panel. Tabs: `nodes` and `edges` (the mapping part
 * and the scale of the marks), `labels` (which nodes have a label, its text
 * and type, and the mapping part of the label channels), `density` (the
 * density layer) and `legends` (which legends are shown, and how). The group
 * `legends` opens as a panel of its own.
 *
 * The mapping part of a tab is a mapping board and, below it, the channel
 * editor of the channel chosen on the board: both work on the engine by
 * themselves; the view keeps them showing the same channel, which is kept
 * under `mapping.<scope>.channel`. Opened with `params: { channel }`, the
 * tab shows that channel.
 *
 * Options: `defaultNodeChannel` and `defaultEdgeChannel` name the channel the
 * Nodes and the Edges tab show until one is chosen (default: `'color'`).
 * They are properties of the view (`ui.panel('mapping').viewInstance`) and
 * are also taken from the `params` of `ui.open('mapping', { params: {
 * defaultNodeChannel: 'size' } })`, which is how they are given before the
 * first draw. Given then, the option is the default of the key
 * `mapping.<scope>.channel` (what a reset of the key returns to); given after
 * the key was made, it is shown while the user has not chosen a channel.
 * `showDistributions` (default `true`; also from `params.showDistributions`)
 * says whether the channel editors draw the histogram of the source
 * attribute behind the interval of a scale.
 *
 * Every other row is bound to a state key, so the rows follow the engine and
 * are never drawn again; what depends on another setting (the rows of a
 * density comparison, the settings of a layer that is off) is shown and
 * hidden in place. The settings of the labels are made the first time they
 * are shown. "Background: Match" keeps the scene's background at the colour
 * of the density palette where the density is zero, while the density is
 * shown and the view is on the page. It remembers the background from before
 * it applied; "Manual", and turning the density off, put that background
 * back, as the 0.12 panel did (also when the background was changed in the
 * meantime: 0.12 restored the one it remembered).
 *
 * Group ids: `board`, `channel`, `scale` (Nodes); `board`, `channel`,
 * `geometry` (Edges); `display`, `board`, `channel` (Labels); `density`,
 * `field`, `comparison`, `sampling` (Density); `legends` (Legends). Override
 * points: `renderNodesTab`, `renderEdgesTab`, `renderLabelsTab`,
 * `renderDensityTab`, `renderLegendsTab`; `renderMappingPart(ui, scope)`;
 * `renderScaleGroup`, `renderGeometryGroup`, `renderDisplayGroup`,
 * `renderLegendsGroup`, and for the Density tab `renderDensityGroup`,
 * `renderFieldGroup`, `renderComparisonGroup`, `renderSamplingGroup`.
 * `renderLabelSettings` gives what stands below the Visibility row.
 *
 * @public
 * @example
 * // The Nodes tab shows the size channel until the user chooses another.
 * ui.open('mapping', { tab: 'nodes', params: { defaultNodeChannel: 'size' } });
 * @example
 * // The built-in panel, with one more row among the legends.
 * class LabMappingView extends HeliosMappingView {
 *   static tag = 'lab-mapping-view';
 *   renderLegendsGroup(ui, context) {
 *     const group = super.renderLegendsGroup(ui, context);
 *     group.append(ui.setting('lab.legends.compact'));
 *     return group;
 *   }
 * }
 * ui.panels.set(LabMappingView);
 */
export class HeliosMappingView extends HeliosView {
  static tag = 'helios-mapping-view';

  static id = 'mapping';
  static title = 'Mapping & style';
  static shortName = 'Mapping';
  static group = 'View';
  static icon = 'mapping';
  static tabs = { nodes: 'Nodes', edges: 'Edges', labels: 'Labels', density: 'Density', legends: 'Legends' };
  static tabIcons = { nodes: 'nodes', edges: 'edges', labels: 'labels', density: 'density', legends: 'legends' };
  static openTab = 'nodes';
  static sections = { legends: { name: 'Legends', tab: 'legends' } };
  static columns = { nodes: true, edges: true, labels: true, density: true };
  static width = 390;
  static requires = ['network'];
  static order = 30;
  // Every row follows its key, the board and the editor follow the engine, and the lists that depend on the
  // network are filled in place (`refresh`): only what the scope can do draws a tab again.
  static refreshOn = ['capabilities'];
  /**
   * The state keys the view shows, and the ones it covers without a row of
   * their own: how a label changes with the state of its node, the sources a
   * label falls back on, the titles and places of the legends (set in code),
   * the mappers of the three scopes (the board and the editor), the shape and
   * the decoration (the fixed values of the board's `shape` and `decoration`
   * channels), and the view's own UI state under `mapping`. Read by the
   * parity test.
   */
  static keys = [
    LABELS,
    LEGENDS,
    DENSITY_PREFIX,
    'mapping',
    'behaviors.mappers.node',
    'behaviors.mappers.edge',
    'behaviors.mappers.label',
    ...['nodeSizeScale', 'nodeOpacityScale', 'nodeOutlineWidthScale', 'nodeSizeBase', 'nodeOpacityBase', 'nodeOutlineWidthBase', 'nodeShape',
      'edgeRouting', 'edgeSelfLoops', 'edgeArrowHead', 'edgeArrowScale', 'edgeWidthScale', 'edgeOpacityScale', 'edgeWidthBase', 'edgeOpacityBase',
      'edgeEndpointTrim', 'edgeDecoration'].map((name) => `${APPEARANCE}${name}`),
  ];

  static properties = {
    /**
     * The channel the Nodes tab shows until the user chooses one: a channel
     * id of the nodes (`'color'`, `'size'`…). Empty, or an id the nodes do
     * not have, is `'color'`. Also taken from `params.defaultNodeChannel`
     * of `ui.open`.
     */
    defaultNodeChannel: { type: String, attribute: false, default: '' },
    /**
     * The channel the Edges tab shows until the user chooses one: a channel
     * id of the edges (`'color'`, `'width'`…). Empty, or an id the edges do
     * not have, is `'color'`. Also taken from `params.defaultEdgeChannel`
     * of `ui.open`.
     */
    defaultEdgeChannel: { type: String, attribute: false, default: '' },
    /**
     * Whether the channel editors draw the distribution of the source
     * attribute (a histogram) behind the interval of a scale. `false` hides
     * it in every editor of the view, those that exist and those made later;
     * a change is applied to the editors in place, the tab is not drawn
     * again. Also taken from `params.showDistributions` of `ui.open`.
     * @example
     * ui.open('mapping', { tab: 'nodes', params: { showDistributions: false } });
     * // later
     * ui.panel('mapping').viewInstance.showDistributions = true;
     */
    showDistributions: { type: Boolean, attribute: false, default: true },
  };

  // The rows whose options depend on the network: the same elements for as long as the view lives.
  #sourceRow = null;
  #propertyRow = null;
  #compareRow = null;
  // The channel editors of the tabs drawn now: they follow `showDistributions`.
  #editors = new Set();
  // The params whose channel was chosen: an address is followed once, not at every draw.
  #addressed = null;
  #wanted = null;
  // The params whose options were taken: options are read from one params object once, not at every draw.
  #optionsFrom = null;
  // The lifetime the background follows the density palette for: the view's, while "Match" can be chosen.
  #matching = null;
  // The background from before "Match" applied, and the colour "Match" set last (`null` while it applies none).
  #backgroundBefore = undefined;
  #backgroundApplied = null;

  /**
   * Draws a tab. Given `params.channel` (`'color'`, `'size'`…), the mapping
   * part of the tab shows that channel. `params.defaultNodeChannel` and
   * `params.defaultEdgeChannel` and `params.showDistributions`, when given,
   * set the properties of those names.
   * @param {object} [options] - As for `HeliosView.activate`.
   * @returns {void | Promise<void>}
   */
  activate(options = {}) {
    const params = options?.params ?? null;
    if (params && params !== this.#optionsFrom) {
      this.#optionsFrom = params;
      for (const name of ['defaultNodeChannel', 'defaultEdgeChannel']) {
        if (typeof params[name] === 'string') this[name] = params[name];
      }
      if (typeof params.showDistributions === 'boolean') this.showDistributions = params.showDistributions;
    }
    const channel = params?.channel;
    if (typeof channel === 'string' && channel && params !== this.#addressed) {
      this.#addressed = params;
      this.#wanted = channel;
    }
    return super.activate(options);
  }

  /**
   * Fills the lists of "Text source", "Property" and "Compare with" again,
   * in place, when another network is shown or an attribute of the nodes was
   * defined or removed. Every other reason is left to `HeliosView`.
   * @param {string} [reason]
   * @param {{ scope?: string, name?: string }} [detail]
   */
  refresh(reason = '', detail = undefined) {
    if (reason === 'network' || (reason === 'attributes' && (detail?.scope ?? 'node') === 'node')) {
      this.#fillSources();
      this.#fillProperties();
    }
    super.refresh(reason, detail);
  }

  connected() {
    super.connected();
    // A saved "Match" holds again when the view is back on the page.
    this.#followBackground();
  }

  update(changed) {
    super.update(changed);
    // A default given after the key was made: shown while the user has not chosen a channel.
    if (changed.has('defaultNodeChannel')) this.#showDefaultChannel('node');
    if (changed.has('defaultEdgeChannel')) this.#showDefaultChannel('edge');
    // The editors that exist follow in place.
    if (changed.has('showDistributions')) {
      for (const editor of this.#editors) editor.distributions = this.showDistributions;
    }
  }

  // --- the mapping part ----------------------------------------------------------

  /**
   * The mapping part of a tab: the group `board`, a mapping board of the
   * scope, then the channel editor of the channel chosen on it (its group is
   * `channel`, or `attribute` while an attribute is inspected). Choosing a
   * channel on the board, or connecting an attribute to one, shows it in the
   * editor; "Used by" and "Connect to" of the editor choose it on the board.
   * The channel is kept under `mapping.<scope>.channel`. The heading of the
   * board's channels has a mark over the mappers of the scope
   * (`mappers.<scope>`, the alias of `behaviors.mappers.<scope>`): it shows
   * when a channel differs from its default, and restores the channels.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {'node' | 'edge' | 'label'} scope - Whose channels.
   * @param {object} [context] - What the draw was given; its `signal` ends the wiring.
   * @returns {HTMLElement[]} The group of the board, and the editor.
   */
  renderMappingPart(ui, scope, context = null) {
    const signal = context?.signal ?? this.tabSignal;
    const key = channelKey(scope);
    this.#ensureChannelKey(scope);
    this.#showDefaultChannel(scope);
    // A channel asked for by `open` is chosen before the part is drawn.
    const wanted = this.#wanted;
    if (wanted) {
      this.#wanted = null;
      if (channelInfo(scope, wanted)) {
        if (scope === 'edge' && wanted !== 'decoration') {
          const split = Boolean(edgeEnd(wanted).end);
          if (split || this.settings?.get?.('mapping.edge.board.splitEnds')) {
            this.settings?.set?.('mapping.edge.board.splitEnds', split, { source: 'ui' });
          }
        }
        this.#write(key, wanted);
      }
    }
    const shown = () => {
      const value = this.settings?.get?.(key);
      return typeof value === 'string' && channelInfo(scope, value) ? value : 'color';
    };
    const board = this.el(HeliosMappingBoard, { scope, selected: shown(), markKeys: [`mappers.${scope}`] });
    const editor = this.el(HeliosChannelEditor, { scope, channel: shown(), apply: 'live', distributions: this.showDistributions });
    this.#editors.add(editor);
    signal.addEventListener('abort', () => this.#editors.delete(editor), { once: true });
    // The editor's groups exist before the tab is placed, so that a contribution can name them.
    editor.prepare();
    board.addEventListener('helios-select', (event) => {
      const { channel, attribute } = event.detail ?? {};
      if (attribute) {
        editor.attribute = attribute;
      } else if (channel) {
        editor.attribute = null;
        editor.channel = channel;
        this.#write(key, channel);
      }
    }, { signal });
    editor.addEventListener('helios-select', (event) => {
      const channel = event.detail?.channel;
      if (!channel) return;
      board.inspected = null;
      board.selected = channel;
      this.#write(key, channel);
    }, { signal });
    const hiddenKey = `mapping.${scope}.board.showHidden`;
    this.watch([hiddenKey], (get) => { editor.internal = get(hiddenKey) === true; }, signal);
    // The board writes the key when a cable is made; a host or a document may write it too.
    this.watch([key], () => {
      const channel = shown();
      if (editor.channel !== channel) {
        editor.attribute = null;
        editor.channel = channel;
      }
      if (board.selected !== channel) board.selected = channel;
    }, signal);
    return [ui.group({ id: 'board', title: '' }, board), editor];
  }

  // --- Nodes -----------------------------------------------------------------------

  /**
   * The tab `nodes`: the mapping part of the nodes, then the group `scale`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context - What a draw is given: `{ signal, tab, params, view, panel, helios, settings }`.
   * @returns {HTMLElement[]}
   */
  renderNodesTab(ui, context) {
    return [...this.renderMappingPart(ui, TAB_SCOPES.nodes, context), this.renderScaleGroup(ui, context)];
  }

  /**
   * The group `scale`: the size and the opacity of every node, and in the
   * fold "Outline & base values" the outline scale and the three bases. The
   * drawn size is the base plus the scale times the mapped size.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  // eslint-disable-next-line no-unused-vars
  renderScaleGroup(ui, context) {
    const row = (name, label) => ui.setting(`${APPEARANCE}${name}`, { label: this.t(label) });
    return ui.group({ id: 'scale', title: this.t('mapping.nodes.scale') },
      row('nodeSizeScale', 'mapping.nodes.size'),
      row('nodeOpacityScale', 'mapping.nodes.opacity'),
      ui.more({ name: 'mapping.nodes.base', title: this.t('mapping.nodes.baseFold') },
        row('nodeOutlineWidthScale', 'mapping.nodes.outlineScale'),
        row('nodeSizeBase', 'mapping.nodes.baseSize'),
        row('nodeOpacityBase', 'mapping.nodes.baseOpacity'),
        row('nodeOutlineWidthBase', 'mapping.nodes.baseOutline')));
  }

  // --- Edges -----------------------------------------------------------------------

  /**
   * The tab `edges`: the mapping part of the edges, then the group `geometry`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement[]}
   */
  renderEdgesTab(ui, context) {
    return [...this.renderMappingPart(ui, TAB_SCOPES.edges, context), this.renderGeometryGroup(ui, context)];
  }

  /**
   * The group `geometry`: how parallel edges and self-loops are drawn, and
   * in the fold "Arrowheads & stroke" the arrowhead, the scales and bases of
   * width and opacity, and the trim at the ends.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  // eslint-disable-next-line no-unused-vars
  renderGeometryGroup(ui, context) {
    const row = (name, label, options = {}) => ui.setting(`${APPEARANCE}${name}`, { label: this.t(label), ...options });
    const named = (name, names) => ({ props: { options: this.#options(`${APPEARANCE}${name}`, names) } });
    return ui.group({ id: 'geometry', title: this.t('mapping.edges.geometry') },
      row('edgeRouting', 'mapping.edges.routing', named('edgeRouting', ROUTING_NAMES)),
      row('edgeSelfLoops', 'mapping.edges.selfLoops'),
      ui.more({ name: 'mapping.edges.stroke', title: this.t('mapping.edges.strokeFold') },
        row('edgeArrowHead', 'mapping.edges.arrowHead', named('edgeArrowHead', ARROW_NAMES)),
        row('edgeArrowScale', 'mapping.edges.arrowScale'),
        row('edgeWidthScale', 'mapping.edges.widthScale'),
        row('edgeOpacityScale', 'mapping.edges.opacityScale'),
        row('edgeWidthBase', 'mapping.edges.baseWidth'),
        row('edgeOpacityBase', 'mapping.edges.baseOpacity'),
        row('edgeEndpointTrim', 'mapping.edges.trim')));
  }

  // --- Labels ------------------------------------------------------------------

  /**
   * The tab `labels`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement[]}
   */
  renderLabelsTab(ui, context) {
    return [this.renderDisplayGroup(ui, context)];
  }

  /**
   * The group `display`: which nodes have a label, and below it, while the
   * labels are not off, what `renderLabelSettings` gives and the mapping part
   * of the label channels.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderDisplayGroup(ui, context) {
    const settings = this.settings;
    const related = this.el('div', { id: this.uid('label-settings') });
    const visibility = ui.setting(MODE, {
      label: this.t('mapping.labels.visibility'),
      control: 'segmented',
      props: {
        // The segment that reads "Auto" is named for what it chooses.
        options: this.#options(MODE, MODE_NAMES).map((option) => (option.value === 'auto' ? { ...option, ariaLabel: this.t('mapping.labels.autoName') } : option)),
        // The control says what it shows and hides.
        controls: related.id,
      },
    });
    let made = false;
    this.watch([MODE], () => {
      const off = settings?.get?.(MODE) === 'off';
      // Made the first time they are shown, and kept from then on.
      if (!off && !made) {
        made = true;
        related.append(...this.renderLabelSettings(ui, context), ...this.renderMappingPart(ui, TAB_SCOPES.labels, context));
      }
      if (related.hidden !== off) related.hidden = off;
    }, context.signal);
    return ui.group({ id: 'display', title: this.t('mapping.labels.display') }, visibility, related);
  }

  /**
   * What stands below the Visibility row: the text of a label, its scale,
   * and the folds "Typography & placement" and "Visibility budget".
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement[]}
   */
  renderLabelSettings(ui, context) {
    const row = (name, label, options = {}) => ui.setting(`${LABELS}${name}`, { label: this.t(label), ...options });
    const presets = (name) => ({ props: { options: this.#options(`${LABELS}${name}`, PRESET_NAMES) } });
    // A colour and its opacity are one key: the field edits the colour, the row below it the opacity.
    const color = { props: { hideAlpha: true } };
    this.#sourceRow = ui.setting(SOURCE, { label: this.t('mapping.labels.source'), control: 'select', props: { options: this.#sources() } });
    return [
      this.#sourceRow,
      row('fontSizeScale', 'mapping.labels.fontScale'),
      ui.more({ name: 'mapping.typography', title: this.t('mapping.labels.typography') },
        row('fontFamily', 'mapping.labels.fontFamily'),
        row('fill', 'mapping.labels.fill', color),
        this.#alphaRow(ui, `${LABELS}fill`, this.t('mapping.labels.fillAlpha'), context),
        row('outlineColor', 'mapping.labels.outline', color),
        this.#alphaRow(ui, `${LABELS}outlineColor`, this.t('mapping.labels.outlineAlpha'), context),
        row('outlineWidth', 'mapping.labels.outlineWidth'),
        row('offsetPx', 'mapping.labels.offset'),
        row('maxChars', 'mapping.labels.maxChars'),
        row('maxRows', 'mapping.labels.maxRows')),
      ui.more({ name: 'mapping.budget', title: this.t('mapping.labels.budget') },
        row('maxVisible', 'mapping.labels.maxVisible'),
        row('minScreenRadiusPx', 'mapping.labels.minRadius'),
        row('stability', 'mapping.labels.stability', presets('stability')),
        row('responsiveness', 'mapping.labels.responsiveness', presets('responsiveness'))),
    ];
  }

  // --- Density -----------------------------------------------------------------

  /**
   * The tab `density`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement[]}
   */
  renderDensityTab(ui, context) {
    this.#ensureState(ui);
    this.#followBackground();
    return [this.renderDensityGroup(ui, context)];
  }

  /**
   * The group `density`: the switch that shows the layer and, below it, the
   * groups `field`, `comparison` and `sampling`, which are hidden with their
   * values while the layer is off.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderDensityGroup(ui, context) {
    const settings = this.el('div', { id: this.uid('density-settings') },
      this.renderFieldGroup(ui, context),
      this.renderComparisonGroup(ui, context),
      this.renderSamplingGroup(ui, context));
    this.watch([DENSITY_ENABLED], (get) => {
      const off = get(DENSITY_ENABLED) !== true;
      if (settings.hidden !== off) settings.hidden = off;
    }, context.signal);
    // The switch says what it shows and hides.
    return ui.group({ id: 'density', title: this.t('mapping.density.layer') },
      ui.setting(DENSITY_ENABLED, { label: this.t('mapping.density.show'), props: { controls: settings.id } }),
      settings);
  }

  /**
   * The group `field`: what weighs a node, the bandwidth, the weight (not
   * with a log ratio) and the palette. Choosing the property that is the
   * comparison sets the comparison back to None.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderFieldGroup(ui, context) {
    const { signal } = context;
    const settings = this.settings;
    const row = (option, label, options = {}) => ui.setting(densityKey(option), { label: this.t(label), ...options });
    this.#propertyRow = row('property', 'mapping.density.property', { control: 'select', props: { options: this.#propertyOptions() } });
    this.#propertyRow.addEventListener('change', (event) => {
      const value = event.detail?.value;
      if (typeof value === 'string' && value === settings?.get?.(DENSITY_COMPARE)) this.#write(DENSITY_COMPARE, DENSITY_NONE);
    }, { signal });
    const logRatio = (get) => this.#comparison(get).logRatio;
    // One palette row for each option that holds a palette; the one of the layer as it is now is shown.
    const palette = (option, kind) => row(option, 'mapping.density.palette', {
      control: 'palette',
      props: { kind },
      when: (get) => densityPaletteOption(this.#comparison(get).config, get(DIVERGING) === true) === option,
    });
    return ui.group({ id: 'field', title: '' },
      this.#propertyRow,
      row('bandwidth', 'mapping.density.bandwidth'),
      row('weightScale', 'mapping.density.weight', { when: (get) => !logRatio(get) }),
      palette('colormap', 'sequential'),
      palette('divergingColormap', 'diverging'),
      palette('logRatioColormap', 'diverging'));
  }

  /**
   * The group `comparison`: what the density is compared with, and while it
   * is compared, how (Difference with its normalization, or Log ratio with
   * the fold "Log ratio settings"). Choosing a comparison turns "Diverging
   * palettes" on; choosing None turns it off. The group changes in place.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderComparisonGroup(ui, context) {
    const { signal } = context;
    const row = (option, label, options = {}) => ui.setting(densityKey(option), { label: this.t(label), ...options });
    const compared = (get) => this.#comparison(get).compared;
    const segments = (pairs) => ({ control: 'segmented', props: { options: pairs.map(([value, label]) => ({ value, label: this.t(label) })) } });
    this.#compareRow = row('compareProperty', 'mapping.density.compare', { control: 'select', props: { options: this.#compareOptions() } });
    this.#compareRow.addEventListener('change', (event) => {
      const value = event.detail?.value;
      if (typeof value === 'string') this.#write(DIVERGING, value !== DENSITY_NONE);
    }, { signal });
    // "Compare with" offers every property but the one that is weighed.
    this.watch([DENSITY_PROPERTY], () => this.#fillProperties(), signal);
    const logFold = ui.more({ name: 'mapping.density.logRatio', title: this.t('mapping.density.logFold') },
      row('logRatioRange', 'mapping.density.range'),
      row('epsilon', 'mapping.density.epsilon'),
      row('logRatioZScore', 'mapping.density.zScore'),
      row('logRatioSupportCorrection', 'mapping.density.support'));
    this.watch([DENSITY_PROPERTY, DENSITY_COMPARE, DENSITY_MODE], (get) => {
      const hidden = !this.#comparison(get).logRatio;
      if (logFold.hidden !== hidden) logFold.hidden = hidden;
    }, signal);
    return ui.group({ id: 'comparison', title: this.t('mapping.density.comparison') },
      this.#compareRow,
      row('comparisonMode', 'mapping.density.mode', {
        when: compared,
        props: { options: this.#options(DENSITY_MODE, COMPARISON_NAMES) },
      }),
      row('normalizeVs', 'mapping.density.normalization', {
        ...segments([[false, 'mapping.density.raw'], [true, 'mapping.density.normalized']]),
        when: (get) => compared(get) && !this.#comparison(get).logRatio,
      }),
      logFold);
  }

  /**
   * The group `sampling`: the fold "Sampling & relief" with "Diverging
   * palettes", the focus, the resolution, the bandwidth on zoom, the surface
   * and the background.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  // eslint-disable-next-line no-unused-vars
  renderSamplingGroup(ui, context) {
    const row = (option, label, options = {}) => ui.setting(densityKey(option), { label: this.t(label), ...options });
    const segments = (pairs) => ({ control: 'segmented', props: { options: pairs.map(([value, label]) => ({ value, label: this.t(label) })) } });
    return ui.group({ id: 'sampling', title: '' },
      ui.more({ name: 'mapping.density.sampling', title: this.t('mapping.density.samplingFold') },
        ui.setting(DIVERGING, { label: this.t('mapping.density.diverging') }),
        row('interactionFilter', 'mapping.density.focus', { props: { options: this.#options(densityKey('interactionFilter'), FOCUS_NAMES) } }),
        row('qualityScale', 'mapping.density.resolution', {
          control: 'select',
          props: { options: DENSITY_RESOLUTIONS.map(([value, parts]) => ({ value, label: this.t('mapping.density.resolution.share', { count: parts }) })) },
        }),
        row('scaleWithZoom', 'mapping.density.zoom', segments([[false, 'mapping.density.fixed'], [true, 'mapping.density.scale']])),
        row('topographic', 'mapping.density.surface', segments([[false, 'mapping.density.flat'], [true, 'mapping.density.relief']])),
        ui.setting(MATCH_BACKGROUND, {
          label: this.t('mapping.density.background'),
          control: 'segmented',
          props: { options: MATCH_VALUES.map((value) => ({ value, label: this.t(MATCH_NAMES[value]) })) },
        })));
  }

  // --- Legends -----------------------------------------------------------------

  /**
   * The tab `legends`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement[]}
   */
  renderLegendsTab(ui, context) {
    return [this.renderLegendsGroup(ui, context)];
  }

  /**
   * The group `legends`, which is also a section: a switch that shows the
   * legends, one switch per kind of legend, and the fold "Placement & text"
   * (which ends with what a click on a legend does). With the legends off the
   * other rows are hidden, and their values kept.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderLegendsGroup(ui, context) {
    const row = (name, label, options = {}) => ui.setting(`${LEGENDS}${name}`, { label: this.t(label), ...options });
    const settings = this.el('div', { id: this.uid('legend-settings') },
      ...LEGEND_KINDS.map(([name, label]) => row(name, label)),
      ui.more({ name: 'mapping.legends.placement', title: this.t('mapping.legends.placement') },
        // The legends keep clear of the docks: the room the workspace tells the engine it covers.
        row('respectDockInsets', 'mapping.legends.avoidDocks'),
        row('scale', 'mapping.legends.scale'),
        row('continuousHeight', 'mapping.legends.barHeight'),
        row('maxChars', 'mapping.legends.maxChars'),
        row('maxRows', 'mapping.legends.maxRows'),
        row('legendClickAction', 'mapping.legends.clickAction', { props: { options: this.#options(`${LEGENDS}legendClickAction`, CLICK_NAMES) } })));
    // A layer with a switch keeps its settings: they are hidden while the legends are off, with their values.
    this.watch([ENABLED], (get) => {
      const off = !get(ENABLED);
      if (settings.hidden !== off) settings.hidden = off;
    }, context.signal);
    // The switch says what it shows and hides.
    return ui.part('legends', this.t('mapping.legends'), row('enabled', 'mapping.legends.show', { props: { controls: settings.id } }), settings);
  }

  // --- inside --------------------------------------------------------------------

  // The options of a key, in the order of its entry, with their names.
  #options(key, names) {
    const listed = this.settings?.entry?.(key)?.ui?.options;
    const values = Array.isArray(listed) && listed.length ? listed.map((option) => (option && typeof option === 'object' ? option.value : option)) : Object.keys(names);
    return values.map((value) => ({ value, label: names[value] ? this.t(names[value]) : String(value) }));
  }

  #write(key, value) {
    const settings = this.settings;
    if (!settings?.entry?.(key) || settings.get(key) === value) return;
    settings.set(key, value, { source: 'ui' });
  }

  // The key of a scope's channel is the board's; it is registered here when the view writes it first, with the
  // view's default channel of the scope as its default.
  #ensureChannelKey(scope) {
    const settings = this.settings;
    const key = channelKey(scope);
    const entry = settings?.entry?.(key);
    if ((entry && entry.inferred !== true) || typeof settings?.register !== 'function') return;
    settings.register(key, { type: 'string', default: this.#defaultChannel(scope), scope: 'workspace', description: 'Presentation of the mapping board.' });
  }

  // The channel a scope shows until one is chosen: the option of the view, when the scope has that channel.
  #defaultChannel(scope) {
    const given = scope === 'node' ? this.defaultNodeChannel : scope === 'edge' ? this.defaultEdgeChannel : '';
    return typeof given === 'string' && given && channelInfo(scope, given) ? given : 'color';
  }

  // A key made before the default was given holds another default: while the user has chosen no channel (the
  // key is at its default), the default of the view is shown. The board and the editor follow the key.
  #showDefaultChannel(scope) {
    const settings = this.settings;
    const key = channelKey(scope);
    if (!settings?.entry?.(key) || settings.status?.(key)?.state !== 'default') return;
    const wanted = this.#defaultChannel(scope);
    if (settings.get(key) !== wanted) settings.set(key, wanted, { source: 'ui' });
  }

  // The keys of the view's state, registered once, for as long as its panel is registered. Saved with the document.
  #ensureState(ui) {
    const settings = this.settings;
    if (!settings || typeof settings.register !== 'function') return;
    const implicit = ui?.implicit ?? null;
    const entries = {
      // On with a comparison, at first.
      [DIVERGING]: { type: 'boolean', default: densityComparison(this.helios?.density?.()).compared, description: 'Whether the density palette is a diverging one.' },
      [MATCH_BACKGROUND]: { type: 'string', default: 'manual', description: 'Whether the scene background matches the density palette.', ui: { options: [...MATCH_VALUES] } },
    };
    for (const [key, entry] of Object.entries(entries)) {
      if (settings.entry(key)) continue;
      const remove = settings.register(key, { ...entry, scope: 'workspace' }, implicit ? { owner: implicit.owner } : {});
      implicit?.add?.(key, entry.default, remove);
    }
  }

  // The density as the engine resolves it, with the keys that decide it read through `get`, so that a row's
  // `when` follows them.
  #comparison(get = null) {
    if (get) for (const key of [DENSITY_PROPERTY, DENSITY_COMPARE, DENSITY_MODE]) get(key);
    const config = this.helios?.density?.() ?? null;
    return { config, ...densityComparison(config) };
  }

  // What can weigh a node, with a value set in code that is none of them shown as what it is.
  #propertyOptions() {
    return this.#withCurrent(DENSITY_PROPERTY, densityProperties(this.helios?.network).map((value) => ({ value, label: this.#propertyLabel(value) })));
  }

  // None, then every property but the one that is weighed.
  #compareOptions() {
    const property = this.helios?.density?.()?.property ?? this.settings?.get?.(DENSITY_PROPERTY);
    const options = densityProperties(this.helios?.network).filter((value) => value !== property).map((value) => ({ value, label: this.#propertyLabel(value) }));
    return this.#withCurrent(DENSITY_COMPARE, [{ value: DENSITY_NONE, label: this.t('mapping.density.none') }, ...options]);
  }

  #propertyLabel(value) {
    if (value === DENSITY_UNIFORM) return this.t('mapping.density.uniform');
    if (value === DENSITY_DEGREE) return this.t('mapping.density.degree');
    return value;
  }

  #withCurrent(key, options) {
    const current = this.settings?.get?.(key);
    if (typeof current === 'string' && current && !options.some((option) => option.value === current)) {
      options.push({ value: current, label: this.t('mapping.density.missing', { name: current }) });
    }
    return options;
  }

  #fillProperties() {
    if (this.#propertyRow?.isConnected) this.#propertyRow.props = { options: this.#propertyOptions() };
    if (this.#compareRow?.isConnected) this.#compareRow.props = { options: this.#compareOptions() };
  }

  // "Background: Match": the scene's background follows the colour of the density palette where the density is
  // zero, while the layer is on and the view is on the page. As in 0.12, nothing follows it while the view is away;
  // "Manual" or the layer turned off puts back the background from before.
  #followBackground() {
    const signal = this.signal;
    if (signal.aborted || this.#matching === signal || !this.settings?.entry?.(MATCH_BACKGROUND)) return;
    this.#matching = signal;
    this.watch([MATCH_BACKGROUND, DENSITY_ENABLED, DIVERGING, DENSITY_PROPERTY, DENSITY_COMPARE, DENSITY_MODE, ...DENSITY_PALETTES], () => this.#matchBackground(), signal);
  }

  #matchBackground() {
    const settings = this.settings;
    if (!settings?.entry?.(BACKGROUND)) return;
    if (settings.get(MATCH_BACKGROUND) !== 'match' || settings.get(DENSITY_ENABLED) !== true) {
      this.#restoreBackground();
      return;
    }
    const option = densityPaletteOption(this.helios?.density?.() ?? null, settings.get(DIVERGING) === true);
    const color = zeroColor(findPalette(this.registry, settings.get(densityKey(option))), option !== 'colormap');
    if (!color) return;
    // The background from before is taken when "Match" starts to apply, not while it follows the palette.
    if (this.#backgroundApplied === null) this.#backgroundBefore = settings.get(BACKGROUND);
    this.#backgroundApplied = color;
    if (!sameColor(settings.get(BACKGROUND), color)) settings.set(BACKGROUND, color, { source: 'ui' });
  }

  // Puts back the background from before "Match" applied.
  #restoreBackground() {
    if (this.#backgroundApplied === null) return;
    const before = this.#backgroundBefore;
    this.#backgroundApplied = null;
    this.#backgroundBefore = undefined;
    const settings = this.settings;
    if (before === undefined || sameColor(settings.get(BACKGROUND), before)) return;
    settings.set(BACKGROUND, before, { source: 'ui' });
  }

  // What a label can show: what the engine finds by itself, the id of the node, then the attributes of the nodes.
  #sources() {
    const options = [
      { value: null, label: this.t('mapping.labels.sourceAuto') },
      { value: ID_SOURCE, label: this.t('mapping.labels.sourceId') },
    ];
    const names = (this.helios?.network?.getNodeAttributeNames?.() ?? []).filter(isPublicName).sort((a, b) => a.localeCompare(b));
    for (const name of names) options.push({ value: name, label: name });
    // A source set in code that is none of them is shown as what it is.
    const current = this.settings?.get?.(SOURCE);
    if (typeof current === 'string' && current && !options.some((option) => option.value === current)) {
      options.push({ value: current, label: this.t('mapping.labels.sourceCustom', { name: current }) });
    }
    return options;
  }

  // The list of "Text source", as the network is now. The row and its control stay.
  #fillSources() {
    if (this.#sourceRow?.isConnected) this.#sourceRow.props = { options: this.#sources() };
  }

  // The opacity of a colour that has a row of its own: a number that edits the alpha of the key above it.
  #alphaRow(ui, key, label, { signal }) {
    const settings = this.settings;
    // Hexadecimal text keeps the opacity in 256 steps: the row shows and compares hundredths.
    const hundredths = (alpha) => Math.round(alpha * 100) / 100;
    const read = () => hundredths(readColor(settings?.get?.(key), 'hex')?.a ?? 1);
    const control = ui.number(null, read(), { min: 0, max: 1, step: 0.01 }, (alpha) => {
      const color = readColor(settings.get(key), 'hex');
      if (!color || hundredths(color.a) === alpha) return;
      settings.set(key, writeColor({ ...color, a: alpha }, 'hex', true), { source: 'ui' });
    });
    control.label = label;
    this.watch([key], () => {
      const alpha = read();
      if (control.value !== alpha) control.value = alpha;
    }, signal);
    return ui.row(label, control);
  }
}
