/**
 * The Export view: getting things out. A picture of the graph, the network
 * as a file, and the workspace as a portable file.
 *
 * Specification: docs/ui/spec/12_views_appearance_and_output.md, section 5.
 *
 * The figure options are the exporter's own state keys
 * (`behaviors.exporter.<option>`). Rendering changes request a preview
 * while the preview disclosure is open. Files leave through the file service
 * of the scope, so that a host that takes files receives them.
 */
import { NETWORK_NAME_ATTRIBUTES, readNetworkName } from '../components/data/attributes.js';
import { createFigurePreviewSchedule } from '../core/figurePreviewSchedule.js';
import { fileBaseName } from '../core/files.js';
import { createTrailingThrottle, frameThrottle } from '../core/timing.js';
import { exportViewStyles } from './HeliosExportView.styles.js';
import { HeliosView } from './HeliosView.js';

const EXPORTER = 'behaviors.exporter.';
const option = (name) => `${EXPORTER}${name}`;
const FORMAT = option('format');
const SVG_MODE = option('svgMode');
const PRESET = option('preset');
const WIDTH = option('width');
const HEIGHT = option('height');
const BASE_NAME = option('baseName');
const SUPERSAMPLING = option('supersampling');
const LABELS = option('includeLabels');
const LEGENDS = option('includeLegends');
const LEGEND_SCALE = option('legendScale');
const INTERFACE = option('includeInterface');
const TRANSPARENT = option('transparentBackground');
const ALPHA = option('alphaMode');
const SHOW_FRAME = option('showFrame');

/** The rendering options: a change of one asks for a new preview. */
const FIGURE_KEYS = Object.freeze([
  FORMAT, SVG_MODE, PRESET, WIDTH, HEIGHT, SUPERSAMPLING,
  LABELS, LEGENDS, LEGEND_SCALE, INTERFACE, TRANSPARENT, ALPHA, SHOW_FRAME,
]);

/** The state key of the Network format select. */
const NETWORK_FORMAT = 'export.network.format';
const PREVIEW_OPEN = 'export.preview.open';

/** The state of the interface the view keeps for the session. Registered by the view, owned by its panel. */
const UI_STATE = Object.freeze({
  [PREVIEW_OPEN]: Object.freeze({ type: 'boolean', default: true }),
  [NETWORK_FORMAT]: Object.freeze({ type: 'string', default: 'bxnet' }),
});

/** The largest preview the engine is asked for, in pixels. */
const PREVIEW_SIZE = Object.freeze({ maxWidth: 320, maxHeight: 180 });

/** How long after a frame of the graph the SVG warning is read again, in milliseconds. */
const WARNING_DELAY = 250;

// The input on the graph that holds the scene's previews while it lasts (a press, a key, a pinch), and the input
// that asks for one once it settles. The ends of a hold are heard on the window.
const HOLD_EVENTS = Object.freeze({ pointerdown: (event) => event.pointerId, keydown: (event) => event.code || event.key, gesturestart: () => 'pinch' });
const RELEASE_EVENTS = Object.freeze({ pointerup: (event) => event.pointerId, pointercancel: (event) => event.pointerId, keyup: (event) => event.code || event.key, gestureend: () => 'pinch' });
const INPUT_EVENTS = Object.freeze(['wheel', 'input', 'change']);

/** The ending of a workspace file: the portable file is a network file. */
const WORKSPACE_EXTENSION = '.zxnet';

/** What each tab needs besides the panel's own `requires`. */
const TAB_REQUIRES = Object.freeze({
  figure: Object.freeze(['export']),
  network: Object.freeze(['files']),
  workspace: Object.freeze(['files', 'documents']),
});

// Value of an option to the string key of its name.
const FORMAT_NAMES = Object.freeze({
  png: 'view.export.figure.format.png',
  svg: 'view.export.figure.format.svg',
  jpeg: 'view.export.figure.format.jpeg',
  webp: 'view.export.figure.format.webp',
});
const SVG_MODE_NAMES = Object.freeze({
  auto: 'view.export.figure.svgMode.auto',
  vector: 'view.export.figure.svgMode.vector',
  hybrid: 'view.export.figure.svgMode.hybrid',
});
const ALPHA_NAMES = Object.freeze({
  straight: 'view.export.figure.alpha.straight',
  premultiplied: 'view.export.figure.alpha.premultiplied',
});
const PRESET_NAMES = Object.freeze({
  window: 'view.export.figure.preset.window',
  'window@x2': 'view.export.figure.preset.window2',
  'window@x4': 'view.export.figure.preset.window4',
  '1080p': 'view.export.figure.preset.1080p',
  '4k': 'view.export.figure.preset.4k',
  '8k': 'view.export.figure.preset.8k',
  custom: 'view.export.figure.preset.custom',
});
// The one line under the Network format select, for the formats the engine writes today.
// What a file of a complete format holds: the network, the state of the view, and the positions as they are
// now (those of a layout that runs in a worker included), without the journal of the storage.
const NETWORK_SNAPSHOT = Object.freeze({
  output: 'blob',
  includeVisualization: true,
  includeCurrentPositions: true,
  fullVisualizationState: true,
  layoutRuntime: Object.freeze({ preferDelegate: true }),
  storage: Object.freeze({ includeJournal: false }),
});

const NETWORK_FORMAT_LINES = Object.freeze({
  bxnet: 'view.export.network.format.bxnet',
  zxnet: 'view.export.network.format.zxnet',
  xnet: 'view.export.network.format.xnet',
  gml: 'view.export.network.format.gml',
  gt: 'view.export.network.format.gt',
});

// Whether a tab can be shown with these capabilities and these documents.
function tabAllowed(tab, capabilities, documents) {
  const needs = TAB_REQUIRES[tab] ?? [];
  if (capabilities && typeof capabilities.allows === 'function' && !capabilities.allows(needs)) return false;
  if (tab === 'workspace') return typeof documents?.exportFile === 'function';
  return true;
}

const messageOf = (error) => (error?.message ? String(error.message) : String(error));

/**
 * The Export panel. Three tabs: `figure` (the figure options, a preview that
 * follows them, and "Export"), `network` (a network file in one of the
 * engine's formats) and `workspace` (the portable file of the current
 * document).
 *
 * The figure options are the exporter's state keys
 * `behaviors.exporter.<option>`; each row is bound to its key, and the rows
 * that belong to one value of another key ("SVG content", the custom size,
 * "Alpha") are shown and hidden in place. A change asks for a new preview,
 * at most one per frame; a newer request discards an older one's result.
 * The preview also follows the graph: a frame drawn for another reason
 * (the camera, the layout, an effect) asks for one, at most once a second
 * (every five seconds while a layout runs) and a quarter of a second after
 * the last input on the graph; none is taken while a press, a key or a pinch
 * on the graph lasts, and one that was running when it began is discarded
 * (`createFigurePreviewSchedule`). The SVG warning is read again a quarter
 * of a second after such a frame. Previews and "Export" go through the
 * exporter behavior (`exportPreviewBlob`, `exportBlob`). The status under
 * "Export" is a polite live region: it says a size the renderer cannot
 * produce, a failed export, and the name of a figure that was written.
 * "Show crop on graph" draws the frame of the figure over the graph while
 * it is on, and is turned off when the panel closes.
 *
 * Files are given to the file service of the scope (`files.save`), so that a
 * host with a `save` hook receives figures, networks and workspaces. The
 * Workspace tab is drawn when the scope can save files and has documents
 * with `exportFile`.
 *
 * Group ids: `figure`, `preview`, `layers`, `quality` (Figure); `network`
 * (Network); `workspace` (Workspace). Each is drawn by a method of its own,
 * `render<Group>Group(ui, context)`, which a subclass replaces to change one
 * group.
 *
 * @public
 * @fires helios-tab-change - From the panel that holds the view, as for every view.
 * @example
 * // The built-in panel, offering JPEG as well.
 * ui.open('export');
 * ui.panel('export').viewInstance.formats = ['png', 'svg', 'jpeg'];
 * @example
 * // A variation: one more row in the Save figure group.
 * class LabExportView extends HeliosExportView {
 *   static tag = 'lab-export-view';
 *   renderFigureGroup(ui, context) {
 *     const group = super.renderFigureGroup(ui, context);
 *     group.append(ui.setting('lab.figure.watermark'));
 *     return group;
 *   }
 * }
 * ui.panels.set(LabExportView);
 */
export class HeliosExportView extends HeliosView {
  static tag = 'helios-export-view';

  static styles = [exportViewStyles];

  static id = 'export';
  static title = 'Export';
  static shortName = 'Export';
  static group = 'Output';
  static icon = 'export';
  static tabs = { figure: 'Figure', network: 'Network', workspace: 'Workspace' };
  static tabIcons = { figure: 'figure', network: 'network', workspace: 'workspace' };
  static openTab = 'figure';
  static columns = { figure: true };
  static width = 322;
  static requires = ['network'];
  static order = 80;
  /**
   * What each tab needs besides `requires`: `figure` the capability
   * `export`, `network` `files`, `workspace` `files` and `documents` (a
   * scope with a document model whose `exportFile` writes the file). A
   * panel does not list a tab whose capabilities the scope lacks; a view
   * that stands alone draws a note in place of the groups of such a tab.
   * @type {Readonly<Record<string, readonly string[]>>}
   */
  static tabRequires = TAB_REQUIRES;
  // Rebind the network name listener when another network is loaded.
  static refreshOn = ['capabilities', 'network'];
  /** The state keys the view shows: the exporter's figure options and its own UI state. Read by the parity test. */
  static keys = ['behaviors.exporter', 'export'];

  static properties = {
    /**
     * The file types "File type" offers: values (`'png'`, `'svg'`, `'jpeg'`,
     * `'webp'`) or `{ value, label }` objects. `null` offers the entry's,
     * which are PNG and SVG; a host adds the others here.
     */
    formats: { type: Array, attribute: false, default: null },
  };

  // What the Figure tab patches in place; `null` between draws.
  #figure = null;
  // The button of the Network tab, and of the Workspace tab, with its title.
  #network = null;
  #networkNames = new WeakMap();
  // The exporter also uses the literal file name “figure” as its unset value.
  #literalFigure = false;
  #workspace = null;
  // The settings store the view last stood in: "Show crop on graph" is turned off there when the panel closes.
  #lastSettings = null;

  connected() {
    super.connected();
    this.#lastSettings = this.settings;
    // The documents decide whether the Workspace tab can be shown: the view follows them.
    this.context('documents');
    // A press, a key or a pinch on the graph holds the scene's previews until it ends, wherever it ends.
    const view = this.ownerDocument?.defaultView ?? null;
    if (view) {
      for (const [type, idOf] of Object.entries(RELEASE_EVENTS)) {
        this.listen(view, type, (event) => this.#figure?.schedule?.release(idOf(event)), { capture: true, passive: true });
      }
    }
  }

  disconnected() {
    const settings = this.#lastSettings;
    super.disconnected();
    this.#endFigure(this.#figure);
    // A view that is moved comes back at once; one whose panel closed does not, and its crop goes with it.
    queueMicrotask(() => {
      if (this.isConnected || !settings?.entry?.(SHOW_FRAME)) return;
      if (settings.get(SHOW_FRAME) === true) settings.set(SHOW_FRAME, false, { source: 'ui' });
    });
  }

  /**
   * @param {string} key - The context key that changed.
   * @param {unknown} [value] - Its new value.
   * @param {unknown} [previous] - Its previous value.
   */
  contextChanged(key, value, previous) {
    super.contextChanged(key, value, previous);
    if (key === 'settings') this.#lastSettings = this.settings;
    if (key === 'documents') this.redraw();
  }

  update(changed) {
    super.update(changed);
    if (changed.has('formats') && this.#figure?.formatRow) this.#figure.formatRow.props = { options: this.#formatOptions() };
  }

  /**
   * Patches what follows the network or the document: the preview and the
   * Output when another network is shown, the document's name when the
   * document was renamed. Every other reason is left to `HeliosView`.
   * @param {string} [reason]
   * @param {unknown} [detail]
   */
  refresh(reason = '', detail = undefined) {
    if (reason === 'document') this.#syncDocumentName();
    if (reason === 'document' || (reason === 'attributes' && detail?.scope === 'network')) {
      this.#network?.syncName?.();
      this.#figure?.syncName?.();
    }
    super.refresh(reason, detail);
  }

  // --- Figure ----------------------------------------------------------------

  /**
   * The tab `figure`: three columns in a row dock, the options, the preview
   * and the folds.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context - What a draw is given: `{ signal, tab, params, view, panel, helios, settings }`.
   * @returns {HTMLElement | HTMLElement[]}
   */
  renderFigureTab(ui, context) {
    if (!this.#allowed('figure')) return this.#unavailable();
    this.#ensureState(ui);
    const figure = this.#beginFigure(context);
    const nodes = [
      this.renderFigureGroup(ui, context),
      this.renderPreviewGroup(ui, context),
      this.el('div', { class: 'helios-export-view__folds' }, this.renderLayersGroup(ui, context), this.renderQualityGroup(ui, context)),
    ];
    this.#startFigure(figure);
    return nodes;
  }

  /**
   * The group `figure`, "Save figure": the file type, the SVG content (for
   * SVG), the size, the custom width and height (for Custom) and the file name.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderFigureGroup(ui, context) {
    const figure = this.#figure;
    const format = ui.setting(FORMAT, { label: this.t('view.export.figure.format'), props: { options: this.#formatOptions() } });
    // "SVG content" has the warning mark beside its select: a row of its own, which names the select and is shown
    // for SVG only.
    const select = ui.select(SVG_MODE, this.#choices(SVG_MODE, SVG_MODE_NAMES), undefined);
    // The mark takes the keyboard focus, which shows its tooltip.
    const mark = this.el('span', { class: 'helios-export-view__warning', role: 'img', text: '!', hidden: true, tabIndex: 0 });
    const svg = ui.row(this.t('view.export.figure.svgMode'), select, { hint: this.t('view.export.figure.svgMode.hint') });
    svg.for = select;
    svg.classList.add('helios-export-view__svg-row');
    svg.append(mark);
    this.watch([FORMAT], (get) => {
      const hidden = get(FORMAT) !== 'svg';
      if (svg.hidden !== hidden) svg.hidden = hidden;
    }, context.signal);
    const tooltips = this.context('tooltips') ?? null;
    const tip = { text: () => mark.getAttribute('aria-label') ?? '', kind: 'hint', attributes: ['aria-label'] };
    const release = tooltips?.attach?.(mark, tip);
    if (typeof release === 'function') context.signal.addEventListener('abort', release, { once: true });
    const presets = this.#presetOptions();
    const preset = ui.setting(PRESET, { label: this.t('view.export.figure.preset'), control: 'select', props: { options: presets } });
    const custom = (get) => get(PRESET) === 'custom';
    if (figure) {
      Object.assign(figure, { formatRow: format, presetRow: preset, presets: JSON.stringify(presets), mark, tooltips: tooltips ? { service: tooltips, tip } : null });
    }
    const button = ui.action(this.t('view.export.figure.export'), () => { this.exportFigure(); }, 'primary');
    const status = this.el('p', { class: 'helios-export-view__status', role: 'status' });
    if (figure) Object.assign(figure, { button, status });
    return ui.group({ id: 'figure', title: this.t('view.export.figure.group') },
      format,
      svg,
      preset,
      ui.setting(WIDTH, { label: this.t('view.export.figure.width'), when: custom }),
      ui.setting(HEIGHT, { label: this.t('view.export.figure.height'), when: custom }),
      this.#nameRow(ui, 'figure', figure, context.signal),
      this.el('div', { class: 'helios-view__submit' }, button), status);
  }

  /**
   * The group `preview`: a collapsible preview image and its output size.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderPreviewGroup(ui, context) {
    const image = this.el('img', { class: 'helios-export-view__preview', alt: this.t('view.export.figure.preview') });
    // The role, which an output has implicitly, lets the row's label name it "Output".
    const output = this.el('output', { class: 'helios-export-view__output', role: 'status' });
    const fold = ui.more(this.t('view.export.figure.previewTitle'),
      image, ui.row(this.t('view.export.figure.output'), output));
    fold.open = this.settings?.get?.(PREVIEW_OPEN) ?? true;
    const figure = this.#figure;
    if (figure) {
      Object.assign(figure, { image, output, fold });
      fold.addEventListener('helios-toggle', () => {
        if (figure.settings?.get?.(PREVIEW_OPEN) !== fold.isOpen) {
          figure.settings?.set?.(PREVIEW_OPEN, fold.isOpen, { source: 'ui' });
        }
        if (!fold.isOpen) figure.request += 1;
        figure.schedule?.setVisible(fold.isOpen);
      }, { signal: context.signal });
    }
    return ui.group({ id: 'preview', title: '' }, fold);
  }

  /**
   * The group `layers`: the fold "Layers & background".
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  // eslint-disable-next-line no-unused-vars
  renderLayersGroup(ui, context) {
    return ui.group({ id: 'layers', title: '' },
      ui.more({ name: 'export.layers', title: this.t('view.export.figure.layers') },
        ui.setting(LABELS, { label: this.t('view.export.figure.labels') }),
        ui.setting(LEGENDS, { label: this.t('view.export.figure.legends') }),
        ui.setting(LEGEND_SCALE, { label: this.t('view.export.figure.legendScale') }),
        ui.setting(INTERFACE, { label: this.t('view.export.figure.interface') }),
        ui.setting(TRANSPARENT, { label: this.t('view.export.figure.transparent') }),
        ui.setting(ALPHA, {
          label: this.t('view.export.figure.alpha'),
          props: { options: this.#choices(ALPHA, ALPHA_NAMES) },
          when: (get) => get(TRANSPARENT) === true,
        })));
  }

  /**
   * The group `quality`: the fold "Resolution & framing".
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  // eslint-disable-next-line no-unused-vars
  renderQualityGroup(ui, context) {
    const supersampling = (this.settings?.entry?.(SUPERSAMPLING)?.ui?.options ?? []).map((choice) => {
      const value = choice && typeof choice === 'object' ? choice.value : choice;
      return { value, label: this.t('view.export.figure.supersampling.value', { n: value }) };
    });
    return ui.group({ id: 'quality', title: '' },
      ui.more({ name: 'export.quality', title: this.t('view.export.figure.quality') },
        ui.setting(SUPERSAMPLING, { label: this.t('view.export.figure.supersampling'), props: { options: supersampling } }),
        ui.setting(SHOW_FRAME, { label: this.t('view.export.figure.frame') })));
  }

  /**
   * Exports the figure with the options of the exporter: the exporter
   * behavior draws it (`exporter.exportBlob()`, which calls
   * `helios.exportFigureBlob`) and the file service of the scope saves
   * it under the exporter's file name. "Export" is disabled meanwhile. The
   * status says how it ended, to a screen reader too: the file's name after
   * it was written ("Exported figure.png"), or the message of a failure.
   * Focus stays where it is.
   * @returns {Promise<boolean>} Whether the file was given to the file service.
   */
  async exportFigure() {
    const helios = this.helios;
    const exporter = helios?.behavior?.exporter ?? null;
    const figure = this.#figure;
    if (!exporter || figure?.running) return false;
    const base = this.#baseName('figure');
    const resolved = exporter.getResolvedOptions({ baseName: base });
    if (resolved.fitsCapability !== true) return false;
    const filename = `${base}.${resolved.format}`;
    const files = this.context('files') ?? null;
    if (figure) {
      figure.running = true;
      figure.error = '';
      figure.done = '';
      this.#syncStatus(figure);
    }
    try {
      if (!files) throw new Error(this.t('view.export.noFiles'));
      const blob = await exporter.exportBlob({ baseName: base });
      await files.save(blob, filename, { purpose: 'figure' });
      if (figure) figure.done = this.t('view.export.figure.exported', { name: filename });
      return true;
    } catch (error) {
      if (figure) figure.error = messageOf(error);
      return false;
    } finally {
      if (figure) {
        figure.running = false;
        this.#syncStatus(figure);
      }
    }
  }

  // --- Network ---------------------------------------------------------------

  /**
   * The tab `network`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement | HTMLElement[]}
   */
  renderNetworkTab(ui, context) {
    if (!this.#allowed('network')) return this.#unavailable();
    this.#ensureState(ui);
    return [this.renderNetworkGroup(ui, context)];
  }

  /**
   * The group `network`, "Network format": the formats the engine writes, a
   * line about the chosen one, a warning mark beside the select for a format
   * that does not keep everything, and "Download network".
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderNetworkGroup(ui, context) {
    const { signal } = context;
    const options = this.#networkFormats().map((format) => ({ value: format.id, label: format.id }));
    const select = ui.setting(NETWORK_FORMAT, { label: this.t('view.export.network.format'), control: 'select', layout: 'bare', props: { options } });
    // The mark beside the select, as "SVG content" has one: shown for a format of other tools. It takes the
    // keyboard focus, which shows its tooltip.
    const warning = this.t('view.export.network.lossy');
    const mark = this.el('span', { class: 'helios-export-view__warning', role: 'img', text: '!', hidden: true, tabIndex: 0, 'aria-label': warning });
    select.classList.add('helios-export-view__svg-row');
    select.append(mark);
    const tooltips = this.context('tooltips') ?? null;
    if (tooltips) {
      const release = tooltips.attach(mark, { text: () => warning, kind: 'hint' });
      signal.addEventListener('abort', () => release?.(), { once: true });
    } else {
      mark.setAttribute('title', warning);
    }
    const note = ui.note('');
    const button = ui.action(this.t('view.export.network.download'), () => { this.downloadNetwork(); }, 'primary');
    // Says the file that was written, to a screen reader too; a failure is a notice.
    const status = this.el('p', { class: 'helios-export-view__status', role: 'status' });
    const shown = { button, status };
    this.#network = shown;
    signal.addEventListener('abort', () => {
      if (this.#network === shown) this.#network = null;
    }, { once: true });
    this.watch([NETWORK_FORMAT], (get) => {
      const id = get(NETWORK_FORMAT);
      const text = this.#formatLine(id);
      if (note.text !== text) note.text = text;
      const lossy = this.#networkFormats().find((format) => format.id === id)?.complete === false;
      if (mark.hidden === lossy) mark.hidden = !lossy;
      // The file named in the status had the format chosen before.
      if (status.textContent !== '') status.textContent = '';
    }, signal);
    return ui.group({ id: 'network', title: this.t('view.export.network.group') },
      this.#nameRow(ui, 'network', shown, signal),
      this.el('div', { class: 'helios-export-view__format' }, select, button), note, status);
  }

  /**
   * Saves the network in a format and gives the file to the file service, as
   * "{name}{extension}" using the editable file name. A file of a complete format
   * (`complete` of `helios.networkFileFormats()`) is the snapshot of the
   * storage: the network with the state of the view and the positions the
   * layout has now. A file of another format is `helios.saveNetwork`, after
   * the positions of a running layout were written to the network. The
   * button shows progress and is disabled meanwhile; the status under it
   * says the file that was written ("Saved network.bxnet"), and a failure is
   * a notice.
   * @param {string} [format] - A format id of `helios.networkFileFormats()`. Default: the one chosen in the tab.
   * @returns {Promise<boolean>} Whether the file was given to the file service.
   */
  async downloadNetwork(format = undefined) {
    const helios = this.helios;
    const formats = this.#networkFormats();
    const wanted = format ?? this.settings?.get?.(NETWORK_FORMAT) ?? UI_STATE[NETWORK_FORMAT].default;
    const entry = formats.find((candidate) => candidate.id === wanted) ?? null;
    const shown = this.#network;
    if (!helios || !entry || shown?.button.busy) return false;
    const files = this.context('files') ?? null;
    const notices = this.context('notices') ?? null;
    const name = `${this.#baseName('network')}${entry.extensions?.[0] ?? `.${entry.id}`}`;
    this.#busy(shown?.button, true);
    this.#say(shown?.status, '');
    try {
      if (!files) throw new Error(this.t('view.export.noFiles'));
      let data;
      if (entry.complete === true) {
        data = await helios.storage.saveNetworkSnapshot(entry.id, { ...NETWORK_SNAPSHOT });
      } else {
        await helios.syncDelegatePositionsToNetwork();
        data = await helios.saveNetwork(entry.id, { output: 'blob' });
      }
      const blob = data instanceof Blob ? data : new Blob([data]);
      await files.save(blob, name, { purpose: 'network' });
      this.#say(shown?.status, this.t('view.export.saved', { name }));
      return true;
    } catch (error) {
      notices?.show(this.t('view.export.network.failed', { message: messageOf(error) }), { kind: 'error', id: 'export.network' });
      return false;
    } finally {
      this.#busy(shown?.button, false);
    }
  }

  // --- Workspace ---------------------------------------------------------------

  /**
   * The tab `workspace`. It needs the capabilities `files` and `documents`,
   * and `exportFile` of the documents in the context.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement | HTMLElement[]}
   */
  renderWorkspaceTab(ui, context) {
    if (!this.#allowed('workspace')) return this.#unavailable();
    return [this.renderWorkspaceGroup(ui, context)];
  }

  /**
   * The group `workspace`, "Portable document": the document's name, what
   * its file holds, and "Download workspace".
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  renderWorkspaceGroup(ui, context) {
    const title = this.el('p', { class: 'helios-export-view__title' });
    const text = this.el('p', { class: 'helios-export-view__text', text: this.t('view.export.workspace.description') });
    const button = ui.action(this.t('view.export.workspace.download'), () => { this.downloadWorkspace(); });
    // Says the file that was written, to a screen reader too; a failure is a notice.
    const status = this.el('p', { class: 'helios-export-view__status', role: 'status' });
    const shown = { title, button, status };
    this.#workspace = shown;
    context.signal.addEventListener('abort', () => {
      if (this.#workspace === shown) this.#workspace = null;
    }, { once: true });
    this.#syncDocumentName();
    return ui.group({ id: 'workspace', title: this.t('view.export.workspace.group') },
      title, text, this.el('div', { class: 'helios-export-view__actions' }, button), status);
  }

  /**
   * Gives the portable file of the current document to the file service, as
   * "{document name}.zxnet". The button shows progress and is disabled
   * meanwhile; the status under it says the file that was written, and a
   * failure is a notice.
   * @returns {Promise<boolean>} Whether the file was given to the file service.
   */
  async downloadWorkspace() {
    const documents = this.context('documents') ?? null;
    const shown = this.#workspace;
    if (typeof documents?.exportFile !== 'function' || shown?.button.busy) return false;
    const files = this.context('files') ?? null;
    const notices = this.context('notices') ?? null;
    const current = documents.current?.() ?? null;
    this.#busy(shown?.button, true);
    this.#say(shown?.status, '');
    try {
      if (!files) throw new Error(this.t('view.export.noFiles'));
      const blob = await documents.exportFile(current?.id);
      const name = `${fileBaseName(current?.name, this.t('view.export.workspace.untitled'))}${WORKSPACE_EXTENSION}`;
      await files.save(blob, name, { purpose: 'workspace' });
      this.#say(shown?.status, this.t('view.export.saved', { name }));
      return true;
    } catch (error) {
      notices?.show(this.t('view.export.workspace.failed', { message: messageOf(error) }), { kind: 'error', id: 'export.workspace' });
      return false;
    } finally {
      this.#busy(shown?.button, false);
    }
  }

  // The text of a status line under a download button, if the tab that holds it is drawn.
  #say(status, text) {
    if (status && status.textContent !== text) status.textContent = text;
  }

  // --- inside: the figure ------------------------------------------------------

  #beginFigure({ signal }) {
    this.#endFigure(this.#figure);
    const figure = {
      signal,
      settings: this.settings,
      soon: null,
      formatRow: null,
      presetRow: null,
      presets: '',
      mark: null,
      tooltips: null,
      image: null,
      output: null,
      button: null,
      status: null,
      frame: null,
      url: '',
      request: 0,
      running: false,
      fits: true,
      error: '',
      // What the status says after a figure was written, until the options change or the next export starts.
      done: '',
      size: null,
      stops: [],
      // The scene's previews: the schedule, the frames of the graph counted since the tab was drawn, the count the
      // shown preview was taken at, and how many frames are the engine's own after a preview.
      schedule: null,
      scene: 0,
      shownScene: -1,
      ownFrames: 0,
      warning: null,
    };
    this.#figure = figure;
    signal.addEventListener('abort', () => this.#endFigure(figure), { once: true });
    return figure;
  }

  // The draw is shown: the tab follows the options, the size of the canvas and the frames of the graph, and asks
  // for its first preview.
  #startFigure(figure) {
    if (figure.signal.aborted) return;
    const settings = figure.settings;
    figure.soon = frameThrottle(() => this.#syncFigure(figure, true));
    for (const key of FIGURE_KEYS) {
      // The exporter's keys tell that they changed, not the value: it is read from the store.
      const stop = settings?.subscribe?.(key, () => {
        if (key === PRESET) this.#fillCustomSize(figure, settings.get(PRESET));
        figure.soon?.();
      });
      if (typeof stop === 'function') figure.stops.push(stop);
    }
    const helios = this.helios;
    for (const event of ['resize', 'network:replaced']) {
      const stop = helios?.on?.(event, () => figure.soon?.());
      if (typeof stop === 'function') figure.stops.push(stop);
    }
    this.#followScene(figure);
    this.#syncFigure(figure, false);
    // The first preview: the schedule takes one at once.
    figure.schedule.setVisible(figure.fold?.isOpen === true);
  }

  // The preview and the SVG warning follow the frames the graph draws; input on the graph holds the previews.
  #followScene(figure) {
    const helios = this.helios;
    figure.schedule = createFigurePreviewSchedule({
      now: () => performance.now(),
      schedule: (callback, delay) => globalThis.setTimeout(callback, delay),
      cancel: (timer) => globalThis.clearTimeout(timer),
      layoutRunning: () => helios?.scheduler?.getLayoutState?.() === 'running',
      capture: (isCurrent, force) => this.#capturePreview(figure, isCurrent, force),
    });
    figure.warning = createTrailingThrottle(() => this.#syncSceneWarning(figure), WARNING_DELAY);
    const stop = helios?.on?.('render:after', () => {
      if (figure.signal.aborted) return;
      if (figure.settings?.get?.(FORMAT) === 'svg') figure.warning?.();
      // The frame the engine draws after a preview is not a change of the scene.
      if (figure.ownFrames > 0) {
        figure.ownFrames -= 1;
        return;
      }
      figure.scene += 1;
      figure.schedule?.invalidate();
    });
    if (typeof stop === 'function') figure.stops.push(stop);
    const root = helios?.layers?.root ?? null;
    if (root) {
      const options = { capture: true, passive: true, signal: figure.signal };
      // Input in this view changes an option, which asks for its own preview.
      const outside = (event) => !(event.target instanceof Node && this.contains(event.target));
      for (const [type, idOf] of Object.entries(HOLD_EVENTS)) {
        root.addEventListener(type, (event) => { if (outside(event)) figure.schedule?.hold(idOf(event)); }, options);
      }
      for (const type of INPUT_EVENTS) root.addEventListener(type, (event) => { if (outside(event)) figure.schedule?.input(); }, options);
    }
    helios?.layers?.canvas?.addEventListener('pointermove', () => figure.schedule?.input(), { passive: true, signal: figure.signal });
  }

  // A preview the schedule asks for: none when the scene did not change since the shown one, unless input asked
  // for a fresh one.
  #capturePreview(figure, isCurrent, force) {
    if (figure.signal.aborted || this.#figure !== figure || !figure.fits) return undefined;
    if (!force && figure.shownScene === figure.scene) return undefined;
    const exporter = this.helios?.behavior?.exporter ?? null;
    if (!exporter) return undefined;
    return this.#requestPreview(figure, isCurrent);
  }

  // The SVG warning names the effects of the graph, which change without a figure option.
  #syncSceneWarning(figure) {
    if (figure.signal.aborted || this.#figure !== figure) return;
    let resolved;
    try {
      resolved = this.helios?.behavior?.exporter?.getResolvedOptions?.();
    } catch {
      return;
    }
    if (resolved) this.#syncWarning(figure, resolved.format === 'svg' ? String(resolved.svgWarning ?? '') : '');
  }

  #endFigure(figure) {
    if (!figure) return;
    if (this.#figure === figure) this.#figure = null;
    figure.soon?.cancel();
    figure.soon = null;
    figure.schedule?.setVisible(false);
    figure.schedule = null;
    figure.warning?.cancel();
    figure.warning = null;
    for (const stop of figure.stops) stop();
    figure.stops = [];
    // A request still running finds its figure gone, and draws nothing.
    figure.request += 1;
    figure.frame?.remove();
    figure.frame = null;
    if (figure.url) URL.revokeObjectURL(figure.url);
    figure.url = '';
    figure.image?.removeAttribute('src');
  }

  // Custom starts from the size that was shown: the two number rows have values to edit.
  #fillCustomSize(figure, value) {
    const settings = figure.settings;
    if (value !== 'custom' || !figure.size || !settings) return;
    if (settings.get(WIDTH) == null) settings.set(WIDTH, figure.size.width, { source: 'ui' });
    if (settings.get(HEIGHT) == null) settings.set(HEIGHT, figure.size.height, { source: 'ui' });
  }

  // Patches what follows the options: the size presets, the Output, the SVG warning, "Export", the status and
  // the crop; then asks for a preview.
  #syncFigure(figure, preview) {
    if (figure.signal.aborted || this.#figure !== figure) return;
    const exporter = this.helios?.behavior?.exporter ?? null;
    if (!exporter) return;
    let resolved;
    try {
      resolved = exporter.getResolvedOptions();
    } catch (error) {
      figure.error = messageOf(error);
      this.#syncStatus(figure);
      return;
    }
    figure.size = { width: resolved.width, height: resolved.height };
    const text = this.t('view.export.figure.outputSize', { width: resolved.width, height: resolved.height });
    if (figure.output && figure.output.textContent !== text) figure.output.textContent = text;
    const presets = this.#presetOptions();
    const signature = JSON.stringify(presets);
    if (signature !== figure.presets) {
      figure.presets = signature;
      if (figure.presetRow) figure.presetRow.props = { options: presets };
    }
    this.#syncWarning(figure, resolved.format === 'svg' ? String(resolved.svgWarning ?? '') : '');
    figure.fits = resolved.fitsCapability === true;
    figure.error = '';
    figure.done = '';
    this.#syncStatus(figure);
    this.#syncFrame(figure, resolved);
    if (preview && figure.fits) this.#requestPreview(figure);
  }

  #syncWarning(figure, message) {
    const mark = figure.mark;
    if (!mark) return;
    if (mark.hidden === !message && (mark.getAttribute('aria-label') ?? '') === message) return;
    mark.hidden = !message;
    if (message) {
      mark.setAttribute('aria-label', message);
      // The tooltip service shows the name; without one the browser's tooltip does.
      if (!figure.tooltips) mark.setAttribute('title', message);
    } else {
      mark.removeAttribute('aria-label');
      mark.removeAttribute('title');
    }
    // A tooltip that is open over the mark shows the new text, or goes with the warning.
    const tooltips = figure.tooltips;
    if (tooltips?.service.anchor === mark) {
      if (message) tooltips.service.show(mark, tooltips.tip);
      else tooltips.service.hide();
    }
  }

  // "Export" is there to press when the size fits and no export runs; the status says why it is not, what failed,
  // or which file was written.
  #syncStatus(figure) {
    const { button, status } = figure;
    if (button) {
      const disabled = figure.running || !figure.fits;
      if (button.disabled !== disabled) button.disabled = disabled;
      if (button.busy !== figure.running) button.busy = figure.running;
    }
    if (status) {
      const text = figure.error || (figure.fits ? figure.done : this.t('view.export.figure.tooLarge'));
      if (status.textContent !== text) status.textContent = text;
    }
  }

  // The crop of the figure over the graph, while "Show crop on graph" is on.
  #syncFrame(figure, resolved) {
    const on = figure.settings?.get?.(SHOW_FRAME) === true;
    const layer = this.helios?.layers?.overlay ?? null;
    const rect = resolved?.previewRect ?? null;
    if (!on || !layer || !rect) {
      figure.frame?.remove();
      figure.frame = null;
      return;
    }
    figure.frame ??= this.el('div', { class: 'helios-export-view__frame', 'aria-hidden': 'true' });
    if (figure.frame.parentNode !== layer) layer.append(figure.frame);
    Object.assign(figure.frame.style, {
      left: `${rect.x}px`,
      top: `${rect.y}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
    });
  }

  // A newer request discards an older one's result, and nothing is drawn after the tab or the view went. A
  // preview of the schedule is also discarded when input on the graph began while it ran (`isCurrent`).
  async #requestPreview(figure, isCurrent = null) {
    const exporter = this.helios?.behavior?.exporter ?? null;
    if (!figure.fold?.isOpen || typeof exporter?.exportPreviewBlob !== 'function') return;
    figure.request += 1;
    const id = figure.request;
    const scene = figure.scene;
    const current = () => figure.fold.isOpen && id === figure.request && (!isCurrent || isCurrent()) && !figure.signal.aborted
      && this.#figure === figure && Boolean(figure.image?.isConnected);
    // The engine draws the graph again once the preview is taken.
    figure.ownFrames = 1;
    let blob;
    try {
      blob = await exporter.exportPreviewBlob({}, { ...PREVIEW_SIZE });
    } catch (error) {
      if (!current()) return;
      figure.error = messageOf(error);
      this.#syncStatus(figure);
      return;
    }
    if (!current() || !(blob instanceof Blob)) return;
    figure.shownScene = scene;
    const previous = figure.url;
    figure.url = URL.createObjectURL(blob);
    figure.image.src = figure.url;
    if (previous) URL.revokeObjectURL(previous);
  }

  // --- inside: options and names ---------------------------------------------------

  #formatOptions() {
    const given = Array.isArray(this.formats) && this.formats.length ? this.formats : null;
    const list = given ?? this.settings?.entry?.(FORMAT)?.ui?.options ?? [];
    return list.map((choice) => {
      const value = choice && typeof choice === 'object' ? choice.value : choice;
      const name = FORMAT_NAMES[value];
      return { value, label: name ? this.t(name) : String(choice?.label ?? value).toUpperCase() };
    });
  }

  #presetOptions() {
    const presets = this.helios?.behavior?.exporter?.getCapabilities?.()?.presets ?? [];
    return presets.map((preset) => {
      const name = PRESET_NAMES[preset.id];
      return { value: preset.id, label: name ? this.t(name) : String(preset.label ?? preset.id) };
    });
  }

  // The options of a key as its entry lists them, with the names of this view.
  #choices(key, names) {
    const options = this.settings?.entry?.(key)?.ui?.options;
    if (!Array.isArray(options)) return [];
    return options.map((choice) => {
      const value = choice && typeof choice === 'object' ? choice.value : choice;
      const name = names[value];
      return { value, label: name ? this.t(name) : String(choice?.label ?? value) };
    });
  }

  #networkFormats() {
    const formats = this.helios?.networkFileFormats?.();
    return Array.isArray(formats) ? formats : [];
  }

  // "bxnet: binary, smallest, keeps every attribute": a line of the view's for a known format, the engine's otherwise.
  #formatLine(id) {
    const entry = this.#networkFormats().find((format) => format.id === id) ?? null;
    if (!entry) return '';
    const key = NETWORK_FORMAT_LINES[entry.id];
    return key ? this.t(key) : this.t('view.export.network.format.other', { id: entry.id, description: entry.description ?? '' });
  }

  // Automatic names follow renames without writing a default into the document.
  #baseName(kind) {
    const network = this.helios?.network;
    let manual = this.#networkNames.get(network);
    if (kind === 'figure') {
      const configured = this.settings?.get?.(BASE_NAME);
      manual = configured === 'figure' && !this.#literalFigure ? '' : configured;
    }
    const workspace = this.context('documents')?.current?.()?.name?.trim();
    const name = manual || readNetworkName(network).trim() || workspace || this.helios?.networkFile?.()?.baseName;
    const base = fileBaseName(name, kind);
    const extensions = kind === 'network'
      ? this.#networkFormats().flatMap((entry) => entry.extensions ?? [`.${entry.id}`])
      : ['.png', '.svg', '.jpg', '.jpeg', '.webp'];
    const suffix = extensions.find((ext) => base.toLowerCase().endsWith(ext));
    return suffix ? base.slice(0, -suffix.length) : base;
  }

  #nameRow(ui, kind, shown, signal) {
    const field = ui.text(null, this.#baseName(kind));
    const sync = () => {
      const name = this.#baseName(kind);
      if (field.value !== name) field.value = name;
    };
    if (shown) shown.syncName = sync;
    this.helios?.network?.addEventListener?.('attribute:changed', ({ detail }) => {
      if (detail.scope === 'network' && NETWORK_NAME_ATTRIBUTES.includes(detail.name)) sync();
    }, { signal });
    if (kind === 'figure') {
      this.watch([BASE_NAME], (get) => {
        if (get(BASE_NAME) !== 'figure') this.#literalFigure = false;
        sync();
        if (shown) {
          shown.done = '';
          shown.error = '';
          this.#syncStatus(shown);
        }
      }, signal);
    }
    field.addEventListener('change', (event) => {
      const value = String(event.detail?.value ?? '').trim();
      if (kind === 'figure') {
        this.#literalFigure = value === 'figure';
        this.settings.set(BASE_NAME, value || 'figure', { source: 'ui' });
      } else {
        this.#networkNames.set(this.helios.network, value);
        this.#say(shown.status, '');
      }
      field.value = this.#baseName(kind);
    }, { signal });
    return ui.row(this.t('view.export.figure.baseName'), field, { mark: kind === 'figure' ? BASE_NAME : '' });
  }

  #syncDocumentName() {
    const shown = this.#workspace;
    if (!shown) return;
    const name = this.context('documents')?.current?.()?.name || this.t('view.export.workspace.untitled');
    if (shown.title.textContent !== name) shown.title.textContent = name;
  }

  // --- inside: the rest ----------------------------------------------------------

  #allowed(tab) {
    return tabAllowed(tab, this.context('capabilities') ?? null, this.context('documents') ?? null);
  }

  #unavailable() {
    return this.el('p', { class: 'helios-view__note', text: this.t('view.export.unavailable') });
  }

  #busy(button, busy) {
    if (!button) return;
    button.busy = busy;
    button.disabled = busy;
  }

  // The keys of the view's state, registered once, for as long as its panel is registered.
  #ensureState(ui) {
    const settings = this.settings;
    if (!settings || typeof settings.register !== 'function') return;
    const implicit = ui?.implicit ?? null;
    for (const [key, entry] of Object.entries(UI_STATE)) {
      if (settings.entry(key)) continue;
      const remove = settings.register(key, { ...entry, scope: 'session', persist: false }, implicit ? { owner: implicit.owner } : {});
      implicit?.add?.(key, entry.default, remove);
    }
  }
}
