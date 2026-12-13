/**
 * The Mapping & style view: how data becomes appearance. This file has the
 * tabs that are settings alone, Labels and Legends; the tabs that map
 * attributes to channels come with the mapping board.
 *
 * Specification: docs/ui/spec/12_views_appearance_and_output.md, section 2.
 */
import { readColor, writeColor } from '../components/controls/color.js';
import { HeliosView } from './HeliosView.js';

const LABELS = 'behaviors.labels.';
const LEGENDS = 'behaviors.legends.';
const MODE = `${LABELS}mode`;
const SOURCE = `${LABELS}source`;
const ENABLED = `${LEGENDS}enabled`;

/** The value of "Text source" that names a node by its id. */
const ID_SOURCE = '$id';

// The names of the options of a key, by value.
const MODE_NAMES = Object.freeze({ off: 'mapping.labels.off', auto: 'mapping.labels.auto', 'selected-only': 'mapping.labels.selected' });
const PRESET_NAMES = Object.freeze({ stable: 'mapping.preset.stable', balanced: 'mapping.preset.balanced', responsive: 'mapping.preset.responsive' });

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

/**
 * The Mapping & style panel. Tabs: `labels` (which nodes have a label, its
 * text and its type) and `legends` (which legends are shown, and how). The
 * group `legends` opens as a panel of its own.
 *
 * Every row is bound to a state key of the labels or the legends behavior,
 * so the rows follow the engine and are never drawn again. The settings of
 * the labels are hidden, and kept, while the labels are off, and are made the
 * first time they are shown.
 *
 * Group ids: `display` (Labels); `legends` (Legends). Each is drawn by a
 * method of its own: `renderDisplayGroup`, `renderLegendsGroup`.
 * `renderLabelSettings` gives what stands below the Visibility row.
 *
 * @public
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
  static tabs = { labels: 'Labels', legends: 'Legends' };
  static tabIcons = { labels: 'labels', legends: 'legends' };
  static openTab = 'labels';
  static sections = { legends: { name: 'Legends', tab: 'legends' } };
  static columns = { labels: true };
  static width = 390;
  static requires = ['network'];
  static order = 30;
  // Every row follows its key, and the list of "Text source" is filled in place (`refresh`): only what the scope can do draws a tab again.
  static refreshOn = ['capabilities'];
  /**
   * The state keys the view shows, and the ones it covers without a row of
   * their own: how a label changes with the state of its node, the sources a
   * label falls back on, and the titles and places of the legends, which are
   * set in code. Read by the parity test.
   */
  static keys = [LABELS, LEGENDS];

  // The row of "Text source": the same element for as long as the view lives.
  #sourceRow = null;

  /**
   * Fills the list of "Text source" again, in place, when another network
   * is shown or an attribute of the nodes was defined or removed. Every
   * other reason is left to `HeliosView`.
   * @param {string} [reason]
   * @param {{ scope?: string, name?: string }} [detail]
   */
  refresh(reason = '', detail = undefined) {
    if (reason === 'network' || (reason === 'attributes' && (detail?.scope ?? 'node') === 'node')) this.#fillSources();
    super.refresh(reason, detail);
  }

  // --- Labels ------------------------------------------------------------------

  /**
   * The tab `labels`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context - What a draw is given: `{ signal, tab, params, view, panel, helios, settings }`.
   * @returns {HTMLElement[]}
   */
  renderLabelsTab(ui, context) {
    return [this.renderDisplayGroup(ui, context)];
  }

  /**
   * The group `display`: which nodes have a label, and below it, while the
   * labels are not off, what `renderLabelSettings` gives.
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
        related.append(...this.renderLabelSettings(ui, context));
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
        row('maxRows', 'mapping.labels.maxRows', { control: 'number' })),
      ui.more({ name: 'mapping.budget', title: this.t('mapping.labels.budget') },
        row('maxVisible', 'mapping.labels.maxVisible'),
        row('minScreenRadiusPx', 'mapping.labels.minRadius'),
        row('stability', 'mapping.labels.stability', presets('stability')),
        row('responsiveness', 'mapping.labels.responsiveness', presets('responsiveness'))),
    ];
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
   * legends, one switch per kind of legend, and the fold "Placement & text".
   * With the legends off the other rows are hidden, and their values kept.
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
        row('maxRows', 'mapping.legends.maxRows')));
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
