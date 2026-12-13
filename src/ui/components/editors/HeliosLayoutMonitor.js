/**
 * `HeliosLayoutMonitor`: the state of a running layout, with the buttons to
 * run, pause and reheat it, and its recent temperature.
 *
 * Specification: docs/ui/spec/10_editors.md, section 8.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { HeliosTrace } from '../charts/HeliosTrace.js';
import { HeliosIconButton } from '../controls/HeliosIconButton.js';
import { layoutMonitorStyles } from './HeliosLayoutMonitor.styles.js';

/** The states of a layout, as `runState()` of the layout behavior gives them. */
const STATES = Object.freeze(['running', 'idle', 'stopped']);

/** The word shown for each state. */
const STATE_WORDS = Object.freeze({ running: 'layoutMonitor.running', idle: 'layoutMonitor.idle', stopped: 'layoutMonitor.paused' });

/** Changes of the layout that leave its descriptor as it was. */
const PARAMETER_REASONS = Object.freeze(['parameter', 'parameters']);

/**
 * The state of a layout that runs by itself: a word ("Running", "Idle",
 * "Paused"), a button that runs or pauses it, a button that reheats it, and,
 * for a layout that has a temperature, a trace of its recent values.
 *
 * It follows the layout behavior of the Helios instance of its scope, or the
 * one given as `layout`: a layout started from the canvas toolbar or from
 * code shows as running here. Removing the monitor ends what it listens to
 * and leaves the layout as it is.
 *
 * Its two lines have the columns of a setting row, so in a settings group
 * they stand in line with the rows around.
 *
 * @public
 * @example
 * <helios-scope id="scope"><helios-layout-monitor></helios-layout-monitor></helios-scope>
 * <script type="module">
 *   document.getElementById('scope').helios = helios;
 * </script>
 */
export class HeliosLayoutMonitor extends HeliosElement {
  static tag = 'helios-layout-monitor';

  static styles = [layoutMonitorStyles];

  static properties = {
    /** The layout behavior. Default: `helios.behavior.layout` of the Helios instance of the scope. */
    layout: { type: Object, attribute: false, default: null },
    /** The key of the display binding of the layout's descriptor that is traced. */
    quantity: { type: String, default: 'alphaCurrent' },
    /** Passed to `stop` and `reheat` of the layout, which records who asked. */
    reason: { type: String, default: 'ui:layout' },
  };

  #word = null;
  #run = null;
  #reheat = null;
  #temperature = null;
  #trace = null;
  #followed = null;
  #stop = null;
  #binding = undefined;      // the traced binding; `undefined` until it was looked for
  #traced = null;            // the binding the trace reads now
  #tracedOf = null;          // the algorithm and the quantity the samples of the trace are of

  render() {
    this.#word = this.el('span', { class: 'helios-layout-monitor__word' });
    this.#run = this.el(HeliosIconButton, { size: 'control', icon: 'play', label: this.t('layoutMonitor.run') });
    this.#reheat = this.el(HeliosIconButton, { size: 'control', icon: 'reheat', label: this.t('layoutMonitor.reheat') });
    this.#run.addEventListener('click', () => this.toggle());
    this.#reheat.addEventListener('click', () => this.reheat());
    this.#trace = this.el(HeliosTrace, { label: this.t('trace.label') });
    this.#temperature = this.el('div', { class: 'helios-layout-monitor__line', dataset: { line: 'temperature' }, hidden: true },
      this.el('span', { class: 'helios-layout-monitor__name', text: this.t('layoutMonitor.temperature') }),
      this.#trace);
    this.append(
      this.el('div', { class: 'helios-layout-monitor__line', dataset: { line: 'state' } },
        this.el('span', { class: 'helios-layout-monitor__state', role: 'status' },
          this.el('span', { class: 'helios-layout-monitor__dot', 'aria-hidden': 'true' }), this.#word),
        this.el('div', { class: 'helios-layout-monitor__buttons' }, this.#run, this.#reheat)),
      this.#temperature);
  }

  connected() {
    this.#follow();
  }

  disconnected() {
    this.#stop?.();
    this.#stop = null;
    this.#followed = null;
    this.#binding = undefined;
  }

  update(changed) {
    if (changed.has('quantity')) this.#binding = undefined;
    this.#follow();
    this.refresh();
  }

  contextChanged(key) {
    if (key !== 'helios') return;
    this.#follow();
    if (this.rendered) this.refresh();
  }

  /** The state of the layout: `'running'`, `'idle'` (it runs and has come to rest) or `'stopped'`. @returns {'running' | 'idle' | 'stopped'} */
  get state() {
    const state = this.#followed?.runState?.();
    return STATES.includes(state) ? state : 'stopped';
  }

  /** The trace of the temperature. It is shown for a layout whose descriptor has the display binding `quantity`. @returns {HeliosTrace} */
  get traceElement() {
    this.prepare();
    return this.#trace;
  }

  /**
   * Runs a stopped layout, after reheating it, and stops one that runs or idles.
   * What the first button does.
   */
  toggle() {
    const layout = this.#followed;
    if (!layout) return;
    if (this.state === 'stopped') this.#heat(layout);
    else layout.stop(this.reason);
    this.#pressed();
  }

  /** Reheats the layout, and starts it when it was stopped. What the second button does. */
  reheat() {
    const layout = this.#followed;
    if (!layout) return;
    this.#heat(layout);
    this.#pressed();
  }

  /**
   * Shows the state the layout has now. The monitor does so by itself when
   * the layout says it changed; a host calls it for a layout object that
   * does not say so.
   */
  refresh() {
    if (!this.rendered) return;
    const layout = this.#followed;
    const state = this.state;
    const stopped = state === 'stopped';
    if (this.dataset.state !== state) this.dataset.state = state;
    const word = this.t(STATE_WORDS[state]);
    if (this.#word.textContent !== word) this.#word.textContent = word;
    const icon = stopped ? 'play' : 'pause';
    if (this.#run.icon !== icon) this.#run.icon = icon;
    const name = this.t(stopped ? 'layoutMonitor.run' : 'layoutMonitor.pause');
    if (this.#run.label !== name) this.#run.label = name;
    this.#run.disabled = !layout;
    this.#reheat.disabled = !layout;
    this.#syncTrace(stopped);
  }

  #heat(layout) {
    layout.reheat(this.reason);
    if (layout.runState?.() === 'stopped') layout.start();
  }

  // The state is shown at once after a press, and the temperature it left.
  #pressed() {
    this.refresh();
    if (this.#traced) this.#trace.sample();
  }

  #follow() {
    const layout = this.layout ?? this.context('helios')?.behavior?.layout ?? null;
    if (layout === this.#followed) return;
    this.#stop?.();
    this.#stop = null;
    this.#followed = layout;
    this.#binding = undefined;
    if (typeof layout?.on !== 'function') return;
    this.#stop = layout.on('change', (event) => {
      const reason = (event?.detail ?? event)?.reason;
      // Another layout, or the same one made anew: its bindings are others.
      if (!PARAMETER_REASONS.includes(reason)) this.#binding = undefined;
      this.refresh();
    });
  }

  #syncTrace(stopped) {
    if (this.#binding === undefined) {
      const descriptor = this.#followed?.descriptor?.() ?? null;
      this.#binding = (descriptor?.bindings ?? []).find((binding) => binding?.key === this.quantity && binding.type === 'display' && typeof binding.get === 'function') ?? null;
      // The samples are those of one quantity of one algorithm: a descriptor that is read again, with new
      // objects for the same bindings, keeps them.
      const of = this.#binding ? `${descriptor.key ?? ''}\n${this.#binding.key}` : null;
      if (of !== this.#tracedOf) {
        this.#tracedOf = of;
        this.#traced = null;
        this.#trace.clear();
      }
    }
    const binding = this.#binding;
    const trace = this.#trace;
    if (this.#temperature.hidden !== !binding) this.#temperature.hidden = !binding;
    if (trace.paused !== stopped) trace.paused = stopped;
    if (binding === this.#traced) return;
    this.#traced = binding;
    if (!binding) {
      trace.read = null;
      return;
    }
    const history = binding.history ?? {};
    trace.length = history.length ?? 20;
    trace.sampleMs = history.sampleMs ?? 1000;
    trace.scale = history.scale === 'log' ? 'log' : 'linear';
    trace.min = history.min ?? null;
    trace.max = history.max ?? null;
    trace.format = typeof binding.format === 'function' ? binding.format : null;
    trace.read = () => Number(binding.get());
  }
}
