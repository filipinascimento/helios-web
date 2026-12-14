/**
 * The Layout view: where the nodes are. The algorithm, its start positions,
 * whether it runs, and its parameters.
 *
 * Specification: docs/ui/spec/12_views_appearance_and_output.md, section 3.
 */
import { HeliosButton } from '../components/controls/HeliosButton.js';
import { HeliosLayoutMonitor } from '../components/editors/HeliosLayoutMonitor.js';
import { warnOnce } from '../core/dev.js';
import { HeliosView } from './HeliosView.js';

const LAYOUT = 'behaviors.layout.';
const TYPE_KEY = `${LAYOUT}layoutType`;
const PARAMETER = `${LAYOUT}parameters.`;
const PAUSE_KEY = `${LAYOUT}pauseOnInteraction`;

/** The layout "Run force layout" starts. */
const FORCE_LAYOUT = 'gpu-force';

/** The display binding that is the monitor's temperature, and so not a row. */
const TEMPERATURE = 'alphaCurrent';

/**
 * The groups a parameter of a layout can be in, in the order they are shown:
 * `forces` is a group with a heading, the others are folds below it. A
 * binding names its group with `group`.
 * @public
 */
export const LAYOUT_GROUPS = Object.freeze(['forces', 'temperature', 'solver', 'components']);

// The titles of the folds, by group.
const FOLD_TITLES = Object.freeze({ temperature: 'layout.temperatureFold', solver: 'layout.solverFold', components: 'layout.componentsFold' });

// A binding that names no group is placed by its label, as the mockup placed every binding.
const FORCE_LABEL = /^(gravity|repulsion|attraction|link distance|output scale|charge|distance|force strength|strength|jitter)$/i;
const TEMPERATURE_LABEL = /temp|alpha|velocity|decay|epochs|convergence/i;
const COMPONENTS_LABEL = /components|halo/i;

/**
 * The Layout panel. One tab, `layout`: the algorithm and the positions it
 * starts from, the monitor of a layout that runs by itself (or the button
 * that starts the force layout), and one row per parameter of the layout.
 *
 * The rows come from the descriptor of the layout (`layout.descriptor()`),
 * so a layout a host registered with the engine has its rows here without
 * more code. Each row is bound to the state key of its parameter and follows
 * it; the tab is drawn again only when the algorithm changes.
 *
 * Group ids: `position`, `forces`, `temperature`, `solver`, `components`,
 * `interaction`. A subclass replaces `renderPositionGroup`,
 * `renderBinding(ui, binding)` or `groupOfBinding(binding)`.
 *
 * @public
 * @example
 * // A layout whose "cooling" parameter belongs with the forces.
 * class LabLayoutView extends HeliosLayoutView {
 *   static tag = 'lab-layout-view';
 *   groupOfBinding(binding) {
 *     return binding.key === 'cooling' ? 'forces' : super.groupOfBinding(binding);
 *   }
 * }
 * ui.panels.set(LabLayoutView);
 */
export class HeliosLayoutView extends HeliosView {
  static tag = 'helios-layout-view';

  static id = 'layout';
  static title = 'Layout';
  static shortName = 'Layout';
  static group = 'View';
  static icon = 'layout';
  static tabs = { layout: 'Layout' };
  static columns = { layout: true };
  static width = 322;
  static requires = ['network'];
  static order = 40;
  /** The state keys the view shows. Read by the parity test. */
  static keys = [LAYOUT];

  // The algorithm whose rows are drawn: another one draws the tab again.
  #drawn = null;

  /** The layout behavior of the Helios instance of the scope, or `null`. @returns {object | null} */
  get layout() {
    return this.helios?.behavior?.layout ?? null;
  }

  /**
   * The tab `layout`.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context - What a draw is given: `{ signal, tab, params, view, panel, helios, settings }`.
   * @returns {HTMLElement[]}
   */
  renderLayoutTab(ui, context) {
    const descriptor = this.layout?.descriptor?.() ?? null;
    const type = descriptor?.key ?? null;
    this.#drawn = type;
    // The rows are those of one algorithm: another algorithm, whoever chose it, draws the tab again.
    this.watch([TYPE_KEY], () => {
      const now = this.layout?.descriptor?.()?.key ?? null;
      if (now !== this.#drawn) this.redraw();
    }, context.signal);
    const rows = Object.fromEntries(LAYOUT_GROUPS.map((group) => [group, []]));
    for (const binding of descriptor?.bindings ?? []) {
      if (binding?.key === TEMPERATURE && binding.type === 'display') continue;
      const row = this.renderBinding(ui, binding, context);
      if (!row) continue;
      const group = this.groupOfBinding(binding);
      (rows[group] ?? rows.solver).push(row);
    }
    const groups = [this.renderPositionGroup(ui, context)];
    if (rows.forces.length) groups.push(ui.group({ id: 'forces', title: this.t('layout.forces') }, ...rows.forces));
    for (const group of LAYOUT_GROUPS) {
      if (group === 'forces' || !rows[group].length) continue;
      groups.push(ui.group({ id: group, title: '' }, ui.more({ name: `layout.${group}`, title: this.t(FOLD_TITLES[group]) }, ...rows[group])));
    }
    if (descriptor?.dynamic === true) groups.push(this.renderInteractionGroup(ui, context));
    return groups;
  }

  /**
   * The group `position`: the algorithm, the positions it starts from, and
   * the monitor of a layout that runs by itself, or the button that starts
   * the force layout.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  // eslint-disable-next-line no-unused-vars
  renderPositionGroup(ui, context) {
    const layout = this.layout;
    const pairs = (choices) => (choices ?? []).map((choice) => ({ value: choice.value, label: choice.label ?? String(choice.value) }));
    const algorithm = ui.setting(TYPE_KEY, { label: this.t('layout.algorithm'), control: 'select', props: { options: pairs(layout?.choices?.()) } });
    // The start positions are applied when they are chosen: there is nothing to keep. The positions that were
    // applied are the current ones, so the select shows the first choice, "Current positions", again, and the
    // same choice can be made once more (other random positions). 0.12 did so while a layout was running.
    const positions = pairs(layout?.positionAttributeChoices?.());
    const current = positions[0]?.value ?? null;
    const start = ui.select(null, positions, current, (key) => {
      if (key === current) return;
      layout?.applyPositionAttribute?.(key);
      start.value = current;
    });
    const children = [algorithm, ui.row(this.t('layout.startPositions'), start)];
    if (layout?.descriptor?.()?.dynamic === true) {
      children.push(this.el(HeliosLayoutMonitor, { layout }));
    } else {
      const run = this.el(HeliosButton, { label: this.t('layout.runForce'), icon: 'play' });
      run.addEventListener('click', () => this.runForceLayout());
      // From the start of the line and as wide as its text: the button is not the control of a label, and
      // the element around it is what the line stretches.
      children.push(ui.row('', this.el('span', {}, run), { layout: 'bare' }));
    }
    return ui.group({ id: 'position', title: this.t('layout.position') }, ...children);
  }

  /**
   * The group `interaction`, of a layout that runs by itself: what it does
   * while the user moves the view.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {object} context
   * @returns {HTMLElement}
   */
  // eslint-disable-next-line no-unused-vars
  renderInteractionGroup(ui, context) {
    return ui.group({ id: 'interaction', title: '' },
      ui.more({ name: 'layout.interaction', title: this.t('layout.interactionFold') },
        ui.setting(PAUSE_KEY, { label: this.t('layout.pauseOnInput') })));
  }

  /**
   * The row of one parameter of the layout: bound to the state key of the
   * parameter, `behaviors.layout.parameters.<key>`, with the label, the
   * range and the options of the binding. A binding of the type `display`
   * is a line of text with the value it has now.
   * @param {import('../components/settings/SettingsBuilder.js').SettingsBuilder} ui
   * @param {{ key: string, label?: string, type?: string, get?: () => unknown, format?: (value: unknown) => string }} binding - A binding of the layout's descriptor.
   * @param {object} [context]
   * @returns {HTMLElement | null} `null` for a binding that has no row.
   */
  // eslint-disable-next-line no-unused-vars
  renderBinding(ui, binding, context) {
    const name = typeof binding?.key === 'string' ? binding.key : '';
    if (!name) return null;
    const label = binding.label || name;
    if (binding.type === 'display') {
      const value = binding.get?.();
      return ui.row(label, ui.note(typeof binding.format === 'function' ? String(binding.format(value)) : String(value ?? '')));
    }
    const key = `${PARAMETER}${name}`;
    if (!this.settings?.entry?.(key)) {
      warnOnce(`layout-binding:${name}`, `Helios UI: the layout parameter "${name}" has no state key (${key}), and so no row in the Layout panel.`);
      return null;
    }
    return ui.setting(key, { label });
  }

  /**
   * The group a binding of the layout is shown in. A binding that names one
   * (`group: 'forces' | 'temperature' | 'solver' | 'components'`) is there.
   * Otherwise its label decides: the names of forces (Gravity, Repulsion,
   * Attraction, Link distance, Output scale, Charge, Distance, Force
   * strength, Strength, Jitter) go to `forces`; a label with temp, alpha,
   * velocity, decay, epochs or convergence to `temperature`; one with
   * components or halo to `components`; the rest to `solver`.
   * @param {{ key?: string, label?: string, group?: string }} binding
   * @returns {'forces' | 'temperature' | 'solver' | 'components'}
   */
  groupOfBinding(binding) {
    if (LAYOUT_GROUPS.includes(binding?.group)) return binding.group;
    const label = String(binding?.label || binding?.key || '');
    if (FORCE_LABEL.test(label)) return 'forces';
    if (TEMPERATURE_LABEL.test(label)) return 'temperature';
    if (COMPONENTS_LABEL.test(label)) return 'components';
    return 'solver';
  }

  /**
   * Makes the force layout the algorithm, heats it and starts it. What "Run
   * force layout" does for a layout that does not run by itself.
   */
  runForceLayout() {
    const layout = this.layout;
    if (!layout) return;
    layout.type(FORCE_LAYOUT);
    layout.reheat('ui:layout');
    layout.start();
  }
}
