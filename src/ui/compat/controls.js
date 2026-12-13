/**
 * The deprecated standalone controls of 0.12, as adapters over the new
 * components.
 *
 * Specification: docs/ui/spec/14_compatibility.md, sections 3 and 9.
 *
 * Each factory or class keeps the 0.12 JavaScript contract (its arguments, what
 * it returns, the members its file documents) and builds the component named in
 * its row of section 9. It uses only public members of the components. The DOM
 * inside is the new component's, not the 0.12 markup. Each logs one notice on
 * first use, as `HeliosUI.deprecations` says.
 *
 * A factory that takes a `UIAttribute` reads its `domain` as the field's limits,
 * its `recommendedRange` as the slider's range and its `step` as the step,
 * writes it as the user edits (`{ source: 'ui', event: 'input' | 'change' }`),
 * and follows it.
 */
import { createElement } from '../core/HeliosElement.js';
import { overlayForRoot } from '../core/overlay.js';
import { HeliosScope } from '../core/HeliosScope.js';
import { resolveString } from '../core/strings.js';
import { createFpsThrottle } from '../core/timing.js';
import { HeliosInterval } from '../components/controls/HeliosInterval.js';
import { HeliosModeSwitch } from '../components/controls/HeliosModeSwitch.js';
import { HeliosSelect } from '../components/controls/HeliosSelect.js';
import { HeliosSwitch } from '../components/controls/HeliosSwitch.js';
import { HeliosValueControl } from '../components/controls/HeliosValueControl.js';
import { HeliosRuleBuilder } from '../components/data/HeliosRuleBuilder.js';
import { HeliosAssignmentTable } from '../components/editors/HeliosAssignmentTable.js';
import { HeliosDirectionGlobe } from '../components/editors/HeliosDirectionGlobe.js';
import { HeliosPalettePicker } from '../components/editors/HeliosPalettePicker.js';
import { orderCategoricalEntries } from '../components/editors/assignments.js';
import { HeliosSettingMark } from '../components/settings/HeliosSettingMark.js';
import { HeliosSettingRow } from '../components/settings/HeliosSettingRow.js';
import { notice } from './notice.js';

export { LogSliderControls } from './LogSliderControls.js';
export { TabbedPanel } from './TabbedPanel.js';
export { PanelStack } from './PanelStack.js';

const pageDocument = () => globalThis.document;
const finite = (value) => (value == null || value === '' ? undefined : (Number.isFinite(Number(value)) ? Number(value) : undefined));
const isNode = (value) => typeof value === 'object' && value !== null && typeof value.nodeType === 'number';

// Gives a control the value of an attribute, and writes the attribute as the user edits the control: while a value
// changes at most at the throttle's rate, and at once when it is committed. Returns what stops both.
function bindAttribute(control, attribute, { scheduler = null, toControl = (value) => value, fromControl = (value) => value } = {}) {
  const writeWhileChanging = createFpsThrottle((value) => attribute.write(fromControl(value), { source: 'ui', event: 'input' }), { scheduler });
  const onInput = (event) => {
    if (event.target === control) writeWhileChanging(event.detail?.value);
  };
  const onChange = (event) => {
    if (event.target !== control) return;
    writeWhileChanging.cancel();
    attribute.write(fromControl(event.detail?.value), { source: 'ui', event: 'change' });
  };
  control.addEventListener('input', onInput);
  control.addEventListener('change', onChange);
  const stop = attribute.subscribe?.((value) => { control.value = toControl(value); }) ?? null;
  return () => {
    writeWhileChanging.cancel();
    control.removeEventListener('input', onInput);
    control.removeEventListener('change', onChange);
    stop?.();
  };
}

// The range of an attribute as 0.12 read it: `{ min, max }`, or null.
function rangeOf(range) {
  if (!range) return null;
  const min = finite(range.min);
  const max = finite(range.max);
  return min === undefined && max === undefined ? null : { min, max };
}

// Adds the 0.12 members of a two-state control to the element that replaces it: `checked`, and `setLabels`.
function defineChecked(element, read, write) {
  Object.defineProperty(element, 'checked', {
    configurable: true,
    enumerable: true,
    get: read,
    set: write,
  });
}

/**
 * Creates an on and off switch with its On and Off text.
 *
 * Returns the switch itself, as 0.12 did: a `HeliosSwitch` element with
 * `checked` (a boolean), `disabled`, `setLabels({ on, off })`, and a `change`
 * event when the user toggles it.
 *
 * @deprecated Since 0.13; removed in 1.0. Use `<helios-switch on-label="On" off-label="Off">`.
 * @public
 * @param {object} [options]
 * @param {boolean} [options.checked=false] - Whether it starts on.
 * @param {boolean} [options.disabled=false]
 * @param {string} [options.onLabel] - The text while on. Default: "On".
 * @param {string} [options.offLabel] - The text while off. Default: "Off".
 * @param {string | null} [options.ariaLabel] - The accessible name.
 * @param {string} [options.className] - An extra class on the element.
 * @param {Document} [options.document] - Default: the page's.
 * @returns {HeliosSwitch & { checked: boolean, setLabels(labels: { on?: string, off?: string }): void }}
 * @example
 * const toggle = createToggleControl({ checked: true, ariaLabel: 'Labels' });
 * toggle.addEventListener('change', () => helios.labelsVisible(toggle.checked));
 */
export function createToggleControl({
  checked = false,
  disabled = false,
  onLabel = resolveString(null, 'switch.on'),
  offLabel = resolveString(null, 'switch.off'),
  ariaLabel = null,
  className = '',
  document: doc = pageDocument(),
} = {}) {
  notice('createToggleControl()', '<helios-switch on-label off-label>');
  const element = createElement(doc, HeliosSwitch, {
    class: className || undefined,
    value: Boolean(checked),
    disabled: Boolean(disabled),
    onLabel: String(onLabel ?? ''),
    offLabel: String(offLabel ?? ''),
    label: ariaLabel ? String(ariaLabel) : undefined,
  });
  defineChecked(element, () => Boolean(element.value), (value) => { element.value = Boolean(value); });
  element.setLabels = ({ on, off } = {}) => {
    if (on != null) element.onLabel = String(on);
    if (off != null) element.offLabel = String(off);
  };
  return element;
}

/**
 * Creates a switch between two named states, both names visible: 2D and 3D,
 * Light and Dark.
 *
 * Returns the control itself, as 0.12 did: a `HeliosModeSwitch` element with
 * `checked` (`true` for the second state), `disabled`,
 * `setLabels({ on, off })`, and a `change` event when the user switches it.
 *
 * @deprecated Since 0.13; removed in 1.0. Use `<helios-mode-switch>` with two options.
 * @public
 * @param {object} [options]
 * @param {boolean} [options.checked=false] - Whether it starts in the second (on) state.
 * @param {boolean} [options.disabled=false]
 * @param {string} [options.onLabel] - The name of the second state. Default: "On".
 * @param {string} [options.offLabel] - The name of the first state. Default: "Off".
 * @param {string | null} [options.ariaLabel] - The accessible name.
 * @param {string} [options.className] - An extra class on the element.
 * @param {Document} [options.document] - Default: the page's.
 * @returns {HeliosModeSwitch & { checked: boolean, setLabels(labels: { on?: string, off?: string }): void }}
 * @example
 * const mode = createSegmentedToggleControl({ offLabel: '2D', onLabel: '3D', ariaLabel: 'Dimension' });
 * mode.addEventListener('change', () => helios.use2D(!mode.checked));
 */
export function createSegmentedToggleControl({
  checked = false,
  disabled = false,
  onLabel = resolveString(null, 'switch.on'),
  offLabel = resolveString(null, 'switch.off'),
  ariaLabel = null,
  className = '',
  document: doc = pageDocument(),
} = {}) {
  notice('createSegmentedToggleControl()', '<helios-mode-switch>');
  const labels = { on: String(onLabel ?? ''), off: String(offLabel ?? '') };
  const options = () => [{ value: false, label: labels.off }, { value: true, label: labels.on }];
  const element = createElement(doc, HeliosModeSwitch, {
    class: className || undefined,
    options: options(),
    value: Boolean(checked),
    disabled: Boolean(disabled),
    label: ariaLabel ? String(ariaLabel) : undefined,
  });
  defineChecked(element, () => element.value === true, (value) => { element.value = Boolean(value); });
  element.setLabels = ({ on, off } = {}) => {
    if (on != null) labels.on = String(on);
    if (off != null) labels.off = String(off);
    element.options = options();
  };
  return element;
}

/**
 * Creates a drop-down list.
 *
 * Returns the control itself, as 0.12 did: a `HeliosSelect` element whose
 * `value` is the chosen option's value as text, with
 * `setOptions(options, value)` and a `change` event.
 *
 * @deprecated Since 0.13; removed in 1.0. Use `<helios-select>`.
 * @public
 * @param {object} [options]
 * @param {Array<{ value: unknown, label?: string, disabled?: boolean }>} [options.options] - The choices. Values are compared as text.
 * @param {unknown} [options.value] - The value chosen first.
 * @param {string} [options.className] - An extra class on the element.
 * @param {string} [options.ariaLabel] - The accessible name.
 * @param {boolean} [options.compact=false] - Sizes the control to its content.
 * @param {((value: string) => void) | null} [options.onChange] - Called with the chosen value after each choice.
 * @param {Document} [options.document] - Default: the page's.
 * @returns {HeliosSelect} With `setOptions(options, value)`.
 * @example
 * const select = createSelectControl({ options: [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }], value: 'b', onChange: (value) => use(value) });
 */
export function createSelectControl({
  options = [],
  value = null,
  className = '',
  ariaLabel = '',
  compact = false,
  onChange = null,
  document: doc = pageDocument(),
} = {}) {
  notice('createSelectControl()', '<helios-select>');
  const toOptions = (list) => (list ?? []).map((entry) => ({
    value: String(entry?.value ?? ''),
    label: entry?.label ?? String(entry?.value ?? ''),
    disabled: entry?.disabled === true,
  }));
  const element = createElement(doc, HeliosSelect, {
    class: className || undefined,
    options: toOptions(options),
    value: value == null ? undefined : String(value),
    compact: Boolean(compact),
    label: ariaLabel ? String(ariaLabel) : undefined,
  });
  const setOptions = element.setOptions.bind(element);
  element.setOptions = (nextOptions = [], nextValue = value) => setOptions(toOptions(nextOptions), nextValue == null ? undefined : String(nextValue));
  if (typeof onChange === 'function') element.addEventListener('change', (event) => onChange(String(event.detail?.value ?? '')));
  return element;
}

/**
 * Creates a setting row with a slider and a number field bound to a
 * `UIAttribute`: a `HeliosValueControl` in a `HeliosSettingRow`.
 *
 * The field's limits are the attribute's `domain` (or `meta.inputMin` and
 * `meta.inputMax`), the slider's range is its `recommendedRange` (else the
 * domain, else `min` and `max`, else 0 to 1), the step is `options.step`,
 * else the attribute's `step`, else 0.01.
 *
 * @deprecated Since 0.13; removed in 1.0. Use `<helios-setting key="…">`, or a
 * `<helios-value-control>` in a `<helios-setting-row>`.
 * @public
 * @param {import('./UIAttribute.js').UIAttribute} attribute - The value to edit.
 * @param {object} [options]
 * @param {string} [options.title] - The label. Default: the attribute's label.
 * @param {string} [options.hint] - The tooltip of the label.
 * @param {number} [options.step]
 * @param {HTMLElement | null} [options.dirtyIndicator] - An element placed after the label.
 * @param {object} [options.scheduler] - A timer scheduler for the writes while dragging.
 * @param {Document} [options.document] - Default: the page's.
 * @returns {{ element: HeliosSettingRow, control: HeliosValueControl, destroy: () => void }} `destroy()` stops following the attribute and removes the row.
 * @example
 * const row = createSliderRow(ui.bindHeliosAccessor('nodeSizeScale'), { title: 'Node size' });
 * panel.body.append(row.element);
 */
export function createSliderRow(attribute, options = {}) {
  notice('createSliderRow()', '<helios-setting key> or <helios-value-control>');
  const doc = options.document ?? pageDocument();
  const meta = attribute.meta ?? {};
  const domain = rangeOf(attribute.domain);
  const soft = rangeOf(attribute.recommendedRange) ?? domain ?? { min: finite(attribute.min) ?? 0, max: finite(attribute.max) ?? 1 };
  const min = Object.hasOwn(meta, 'inputMin') ? finite(meta.inputMin) : (domain?.min ?? soft.min);
  const max = Object.hasOwn(meta, 'inputMax') ? finite(meta.inputMax) : (domain?.max ?? soft.max);
  const control = createElement(doc, HeliosValueControl, {
    min,
    max,
    softMin: soft.min,
    softMax: soft.max,
    step: finite(options.step) ?? finite(attribute.step) ?? 0.01,
    readOnly: Boolean(attribute.readOnly),
  });
  const element = createElement(doc, HeliosSettingRow, {
    label: String(options.title ?? attribute.label ?? attribute.id),
    hint: options.hint ? String(options.hint) : undefined,
  }, [control]);
  if (isNode(options.dirtyIndicator)) element.labelElement.append(options.dirtyIndicator);
  const unbind = bindAttribute(control, attribute, { scheduler: options.scheduler ?? null, fromControl: Number });
  return {
    element,
    control,
    destroy() {
      unbind();
      options.dirtyIndicator?.destroy?.();
      element.remove();
    },
  };
}

/**
 * A slider over a suggested range with a number field that accepts a wider
 * one: a `HeliosValueControl`.
 *
 * @deprecated Since 0.13; removed in 1.0. Use `<helios-value-control>` with
 * `min`, `max`, `soft-min` and `soft-max`.
 * @public
 * @example
 * const controls = new SuggestedSliderControls({ value: 2, suggested: [0, 10], step: 0.1, inputMin: 0, onCommit: (value) => apply(value) });
 * row.append(controls.element);
 */
export class SuggestedSliderControls {
  /**
   * @param {object} options
   * @param {number} options.value - The value shown first.
   * @param {[number, number]} options.suggested - The range of the slider.
   * @param {number} options.step
   * @param {number | null} [options.inputMin] - The least value the field accepts.
   * @param {number | null} [options.inputMax] - The greatest value the field accepts.
   * @param {((value: number) => void) | null} [options.onCommit] - Called with the value as it changes (at most at 30 per second while dragging) and when it is committed.
   * @param {object | null} [options.scheduler] - A timer scheduler.
   * @param {Document} [options.document] - Default: the page's.
   */
  constructor({ value, suggested, step, inputMin = null, inputMax = null, onCommit = null, scheduler = null, document: doc = pageDocument() }) {
    notice('SuggestedSliderControls', '<helios-value-control soft-min soft-max>');
    /** The control: a `HeliosValueControl`. @type {HeliosValueControl} */
    this.element = createElement(doc, HeliosValueControl, {
      value: finite(value) ?? 0,
      min: finite(inputMin),
      max: finite(inputMax),
      softMin: finite(suggested?.[0]),
      softMax: finite(suggested?.[1]),
      step: finite(step),
    });
    const commit = createFpsThrottle((next) => onCommit?.(next), { scheduler });
    const onInput = (event) => { if (event.target === this.element) commit(Number(event.detail?.value)); };
    const onChange = (event) => {
      if (event.target !== this.element) return;
      commit.cancel();
      onCommit?.(Number(event.detail?.value));
    };
    this.element.addEventListener('input', onInput);
    this.element.addEventListener('change', onChange);
    this._destroy = () => {
      commit.cancel();
      this.element.removeEventListener('input', onInput);
      this.element.removeEventListener('change', onChange);
      this.element.remove();
    };
  }

  /**
   * Shows a value, without calling `onCommit`.
   * @param {number} next
   * @returns {void}
   */
  set(next) {
    const value = finite(next);
    if (value !== undefined) this.element.value = value;
  }

  /**
   * Removes the listeners and the element.
   * @returns {void}
   */
  destroy() {
    this._destroy?.();
    this._destroy = null;
  }
}

/**
 * A slider with a lower and an upper end: a `HeliosInterval`.
 *
 * @deprecated Since 0.13; removed in 1.0. Use `<helios-interval>`.
 * @public
 * @apiSection Interface
 * @example
 * const range = new TwoHandleRange({ min: 0, max: 10, value: [2, 8], step: 0.1, onCommit: ([low, high]) => filter(low, high) });
 * row.append(range.element);
 */
export class TwoHandleRange {
  /**
   * @param {object} options - Range, step and change handlers.
   * @param {number} options.min - Smallest allowed value.
   * @param {number} options.max - Largest allowed value.
   * @param {[number, number]} [options.value] - Initial lower and upper bounds.
   * @param {number} options.step - Increment between adjacent values.
   * @param {((range: [number, number]) => void)} [options.onChange] - Receives the range while dragging, at most at 30 per second.
   * @param {((range: [number, number]) => void)} [options.onCommit] - Receives the final range.
   * @param {boolean} [options.allowRangeDrag=true] - Allow dragging both ends together.
   * @param {object | null} [options.scheduler] - Optional timer scheduler.
   * @param {Document} [options.document] - Default: the page's.
   */
  constructor({ min, max, value, step, onChange, onCommit, allowRangeDrag = true, scheduler = null, document: doc = pageDocument() }) {
    notice('TwoHandleRange', '<helios-interval>');
    const low = finite(min) ?? 0;
    const high = finite(max) ?? 1;
    const start = [finite(value?.[0]) ?? low, finite(value?.[1]) ?? high];
    /** The control: a `HeliosInterval`. @type {HeliosInterval} */
    this.element = createElement(doc, HeliosInterval, {
      min: low,
      max: high,
      step: finite(step),
      value: [Math.min(...start), Math.max(...start)],
      rangeDrag: Boolean(allowRangeDrag),
    });
    const pair = (detail) => (Array.isArray(detail?.value) ? [Number(detail.value[0]), Number(detail.value[1])] : null);
    const emit = createFpsThrottle((range) => onChange?.(range), { scheduler });
    const onInput = (event) => {
      const range = event.target === this.element ? pair(event.detail) : null;
      if (range) emit(range);
    };
    const onEnd = (event) => {
      const range = event.target === this.element ? pair(event.detail) : null;
      if (!range) return;
      emit(range);
      emit.flush();
      onCommit?.(range);
    };
    this.element.addEventListener('input', onInput);
    this.element.addEventListener('change', onEnd);
    this._destroy = () => {
      emit.cancel();
      this.element.removeEventListener('input', onInput);
      this.element.removeEventListener('change', onEnd);
      this.element.remove();
    };
  }

  /**
   * Shows a range, without calling a handler.
   * @param {number} low
   * @param {number} high
   * @returns {void}
   */
  setVisual(low, high) {
    const range = [finite(low), finite(high)];
    if (range.every((end) => end !== undefined)) this.element.value = range;
  }

  /**
   * Removes the listeners and the element.
   * @returns {void}
   */
  destroy() {
    this._destroy?.();
    this._destroy = null;
  }
}

/**
 * Creates a setting row around controls: a `HeliosSettingRow`.
 *
 * @deprecated Since 0.13; removed in 1.0. Use `<helios-setting-row label="…">`.
 * @public
 * @param {object} options
 * @param {string} [options.title] - The label.
 * @param {string} [options.hint] - The tooltip of the label.
 * @param {Node} [options.controls] - The control, or an element that holds the controls.
 * @param {HTMLElement | null} [options.dirtyIndicator] - An element placed after the label.
 * @param {Function} [options.attachTooltip] - Not used: the row shows its hint itself.
 * @param {string | null} [options.rowClass] - Extra classes on the row, separated by spaces.
 * @param {Document} [options.document] - Default: the page's.
 * @returns {{ row: HeliosSettingRow, titleEl: HTMLElement, controlWrap: HTMLElement }} The row, its label cell and its control cell.
 * @example
 * const { row } = createAlignedRowEl({ title: 'Mode', controls: select });
 * panel.body.append(row);
 */
export function createAlignedRowEl({ title, hint, controls, dirtyIndicator, rowClass = null, document: doc = pageDocument() } = {}) {
  notice('createAlignedRowEl()', '<helios-setting-row>');
  const row = createElement(doc, HeliosSettingRow, {
    label: String(title ?? ''),
    hint: hint ? String(hint) : undefined,
  }, controls ? [controls] : []);
  for (const name of String(rowClass ?? '').split(/\s+/).filter(Boolean)) row.classList.add(name);
  if (isNode(dirtyIndicator)) row.labelElement.append(dirtyIndicator);
  return { row, titleEl: row.labelElement, controlWrap: row.contentRoot };
}

// A mark with its own store: a scope over the Helios instance, when one is given.
function markIn(doc, helios, props) {
  const mark = createElement(doc, HeliosSettingMark, props);
  if (!helios) return { element: mark, mark };
  return { element: createElement(doc, HeliosScope, { helios }, [mark]), mark };
}

/**
 * Creates the mark that shows whether a setting differs from its default,
 * with its reset: a `HeliosSettingMark`. With `mode: 'scope'` it covers every
 * key under `scope`.
 *
 * Returns an element with `destroy()`. With `helios`, the element is a
 * `helios-scope` over that instance that holds the mark (property `mark`);
 * without it, the mark itself, which follows the settings store around it.
 *
 * @deprecated Since 0.13; removed in 1.0. Use `<helios-setting-mark key="…">`;
 * a `<helios-setting-row>` draws one for a bound control by itself.
 * @public
 * @param {object} [options]
 * @param {object} [options.helios] - The Helios instance whose states are shown.
 * @param {string} [options.path] - The state key.
 * @param {string} [options.scope] - The prefix a scope mark covers. Default: `path`.
 * @param {'control' | 'scope'} [options.mode='control']
 * @param {Document} [options.document] - Default: the page's.
 * @returns {HTMLElement & { mark: HeliosSettingMark, destroy: () => void }}
 * @example
 * row.append(createDirtyIndicator({ helios, path: 'behaviors.appearance.shadedEnabled' }));
 */
export function createDirtyIndicator({ helios = null, path, scope = path, mode = 'control', document: doc = pageDocument() } = {}) {
  notice('createDirtyIndicator()', '<helios-setting-mark>');
  const key = String((mode === 'scope' ? (scope || path) : path) ?? '').trim();
  const { element, mark } = markIn(doc, helios, { key, scope: mode === 'scope' });
  element.mark = mark;
  element.destroy = () => element.remove();
  return element;
}

/**
 * Creates the object that gives elements a text tooltip, backed by the
 * tooltip service of the element's overlay layer.
 *
 * @deprecated Since 0.13; removed in 1.0. A component shows its `hint`; other
 * elements take `data-helios-tooltip`, or `context('tooltips').attach()`.
 * @public
 * @apiSection Interface
 * @param {object} [options] - Tooltip configuration.
 * @param {boolean} [options.compact=false] - For the short name of a control that shows only an icon.
 * @param {object} [options.scheduler] - Not used: the service times itself.
 * @returns {{ attachTooltip: (element: HTMLElement, hint: string) => (() => void), destroy: () => void }} Attaching a tooltip returns what removes it. `destroy()` removes all.
 * @example
 * const tooltips = createTooltipManager();
 * tooltips.attachTooltip(button, 'Fit the network in the view');
 */
export function createTooltipManager(options = {}) {
  notice('createTooltipManager()', 'the hint of a component, or data-helios-tooltip');
  const kind = options.compact === true ? 'name' : 'hint';
  const releases = new Set();
  return {
    attachTooltip(element, hint) {
      if (!element || !hint) return () => {};
      // 0.12 made the anchor focusable, so that the keyboard reaches the tooltip.
      if (element.tabIndex < 0 && !element.hasAttribute('tabindex')) element.tabIndex = 0;
      const tooltips = overlayForRoot(element.getRootNode?.() ?? element.ownerDocument).tooltips;
      const stop = tooltips.attach(element, { text: String(hint), kind });
      const release = () => {
        stop();
        releases.delete(release);
      };
      releases.add(release);
      return release;
    },
    destroy() {
      for (const release of [...releases]) release();
    },
  };
}

/**
 * A searchable chooser of colormaps: a `HeliosPalettePicker` of the kind
 * `sequential`, over the palettes of the registry in context (a workspace's,
 * which the engine fills; outside one, the default registry, which the host
 * fills with `registerPalettes(colormaps)`).
 *
 * The 0.12 options `catalog`, `groupOrder`, `filters`, `searchPlaceholder`,
 * `formatDisplay` and `portalRoot` are not applied: the list is the picker's.
 *
 * @deprecated Since 0.13; removed in 1.0. Use `<helios-palette-picker kind="sequential">`.
 * @public
 * @example
 * const picker = new ColormapPickerControl({ value: 'interpolateViridis', onChange: (key) => mapper.colormap(key) });
 * row.append(picker.element);
 */
export class ColormapPickerControl {
  /**
   * @param {object} [options]
   * @param {string | null} [options.value] - The key shown first.
   * @param {string} [options.fallbackValue='interpolateInferno'] - The key shown for an empty value.
   * @param {((key: string) => void) | null} [options.onChange] - Called with the key the user chose.
   * @param {Document} [options.document] - Default: the page's.
   */
  constructor({ value = null, fallbackValue = 'interpolateInferno', onChange = null, document: doc = pageDocument() } = {}) {
    notice('ColormapPickerControl', '<helios-palette-picker kind="sequential">');
    /** The key shown for an empty value. @type {string} */
    this.fallbackValue = String(fallbackValue ?? 'interpolateInferno');
    /** Called with the key the user chose. @type {((key: string) => void) | null} */
    this.onChange = typeof onChange === 'function' ? onChange : null;
    /** The picker: a `HeliosPalettePicker`. @type {HeliosPalettePicker} */
    this.element = createElement(doc, HeliosPalettePicker, { kind: 'sequential', value: this.#key(value) });
    this._onPicked = (event) => {
      if (event.target === this.element) this.onChange?.(String(event.detail?.value ?? ''));
    };
    this.element.addEventListener('change', this._onPicked);
  }

  #key(value) {
    return String(value ?? '').trim() || this.fallbackValue;
  }

  /** The key shown. @returns {string} */
  get value() {
    return String(this.element.value ?? '');
  }

  /**
   * Shows a key; with `emit`, also calls `onChange`.
   * @param {string} key
   * @param {{ emit?: boolean }} [options]
   * @returns {void}
   */
  selectValue(key, { emit = false } = {}) {
    const next = this.#key(key);
    this.element.value = next;
    if (emit) this.onChange?.(next);
  }

  /**
   * Shows a key, without calling `onChange`.
   * @param {string} key
   * @returns {void}
   */
  setValue(key) {
    this.selectValue(key, { emit: false });
  }

  /**
   * Opens the list. The 0.12 option `seedQuery` is not applied.
   * @returns {void}
   */
  openPopover() {
    this.element.open = true;
  }

  /**
   * Closes the list.
   * @returns {void}
   */
  closePopover() {
    this.element.open = false;
  }

  /**
   * Removes the listener and the element.
   * @returns {void}
   */
  destroy() {
    this.element.removeEventListener('change', this._onPicked);
    this.element.remove();
  }
}

/**
 * Creates the editor of a direction bound to a `UIAttribute` holding
 * `[x, y, z]`: a `HeliosDirectionGlobe`.
 *
 * @deprecated Since 0.13; removed in 1.0. Use `<helios-direction-globe>`.
 * @public
 * @param {import('./UIAttribute.js').UIAttribute} attribute - The direction to edit.
 * @param {object} [options]
 * @param {'light' | 'axis'} [options.mode='light'] - A light's direction, or a signed axis.
 * @param {string} [options.ariaLabel] - The accessible name.
 * @param {object} [options.scheduler] - A timer scheduler for the writes while aiming.
 * @param {Document} [options.document] - Default: the page's.
 * @returns {{ element: HeliosDirectionGlobe, set: (value?: number[]) => void, destroy: () => void }} `set()` shows a direction (default: the attribute's).
 * @example
 * const globe = createLightDirectionControl(ui.bindHeliosAccessor('shadedLightDirection'));
 * row.append(globe.element);
 */
export function createLightDirectionControl(attribute, options = {}) {
  notice('createLightDirectionControl()', '<helios-direction-globe>');
  const doc = options.document ?? pageDocument();
  const element = createElement(doc, HeliosDirectionGlobe, {
    mode: options.mode === 'axis' ? 'axis' : 'light',
    label: options.ariaLabel ? String(options.ariaLabel) : undefined,
    readOnly: Boolean(attribute?.readOnly),
  });
  const toControl = (value) => (Array.isArray(value) || ArrayBuffer.isView(value) ? Array.from(value).slice(0, 3).map(Number) : null);
  const unbind = attribute ? bindAttribute(element, attribute, { scheduler: options.scheduler ?? null, toControl }) : () => {};
  return {
    element,
    set(value = attribute?.value?.()) {
      const direction = toControl(value);
      if (direction) element.value = direction;
    },
    destroy() {
      unbind();
      element.remove();
    },
  };
}

// The value control of a row, made by the host's `createSelect(label, value, onChange)`.
function hostValue(createSelect, labelOf) {
  return (value, index, onChange) => createSelect(labelOf(index), value, onChange);
}

/**
 * Creates the list of one value per category: a `HeliosAssignmentTable` in
 * the mode `categories`. Every category gets a row, in the order given. The
 * value controls are the host's.
 *
 * `range` is changed in place: `range[i]` is the value of `entries[i]`.
 *
 * @deprecated Since 0.13; removed in 1.0. Use `<helios-assignment-table>`.
 * @public
 * @param {object} options
 * @param {Array<{ label: string }>} options.entries - The categories.
 * @param {unknown[]} options.range - The value of each category.
 * @param {string} options.title - What the values are: "Color".
 * @param {(label: string, value: unknown, onChange: (value: unknown) => void) => HTMLElement} options.createSelect - Makes the value control of a row.
 * @param {() => void} options.onChange - Called after a value changed.
 * @param {Document} [options.document] - Default: the page's.
 * @returns {HeliosAssignmentTable}
 * @example
 * panel.body.append(createCategoryAssignments({ entries, range, title: 'Shape', createSelect, onChange: apply }));
 */
export function createCategoryAssignments({ entries, range, title, createSelect, onChange, document: doc = pageDocument() }) {
  notice('createCategoryAssignments()', '<helios-assignment-table mode="categories">');
  // Counts that fall along the list keep the given order under the table's order by frequency.
  const rows = (entries ?? []).map((entry, index) => ({ id: index, label: String(entry?.label ?? ''), count: entries.length - index }));
  const listed = orderCategoricalEntries(rows, { sortOrder: 'frequency', maxCategories: rows.length || null });
  const values = Object.fromEntries(rows.map((row) => [row.id, range[row.id]]));
  const element = createElement(doc, HeliosAssignmentTable, {
    mode: 'categories',
    order: 'frequency',
    cap: Math.max(1, rows.length),
    entries: rows,
    values,
    renderValue: hostValue(createSelect, (index) => listed[index]?.label ?? ''),
  });
  element.setAttribute('aria-label', String(title ?? ''));
  element.addEventListener('helios-change', (event) => {
    if (event.target !== element) return;
    for (const [id, value] of Object.entries(event.detail?.values ?? {})) range[Number(id)] = value;
    onChange?.();
  });
  return element;
}

/**
 * Creates the list of one value per numeric interval: a
 * `HeliosAssignmentTable` in the mode `ranges`. The value controls are the
 * host's.
 *
 * `bounds` and `range` are changed in place: `range` has one value more than
 * `bounds`, the upper bounds of the intervals.
 *
 * @deprecated Since 0.13; removed in 1.0. Use `<helios-assignment-table mode="ranges">`.
 * @public
 * @param {object} options
 * @param {number[]} options.bounds - The upper bounds, increasing.
 * @param {unknown[]} options.range - The value of each interval.
 * @param {string} options.title - What the values are: "Size".
 * @param {(label: string, value: unknown, onChange: (value: unknown) => void) => HTMLElement} options.createSelect - Makes the value control of a row.
 * @param {() => void} options.onChange - Called after a bound or a value changed.
 * @param {() => [number, number]} options.getExtent - The least and greatest value of the attribute; read when the table is made, for "Add range break".
 * @param {Document} [options.document] - Default: the page's.
 * @returns {HeliosAssignmentTable}
 * @example
 * panel.body.append(createRangeAssignments({ bounds, range, title: 'Size', createSelect, onChange: apply, getExtent }));
 */
export function createRangeAssignments({ bounds, range, title, createSelect, onChange, getExtent, document: doc = pageDocument() }) {
  notice('createRangeAssignments()', '<helios-assignment-table mode="ranges">');
  const extent = typeof getExtent === 'function' ? getExtent() : null;
  const element = createElement(doc, HeliosAssignmentTable, {
    mode: 'ranges',
    bounds: [...(bounds ?? [])],
    values: [...(range ?? [])],
    extent: Array.isArray(extent) ? [Number(extent[0]), Number(extent[1])] : null,
    renderValue: hostValue(createSelect, (index) => `${title} for range ${index + 1}`),
  });
  element.setAttribute('aria-label', String(title ?? ''));
  element.addEventListener('helios-change', (event) => {
    if (event.target !== element) return;
    const detail = event.detail ?? {};
    if (Array.isArray(detail.bounds)) bounds.splice(0, bounds.length, ...detail.bounds);
    if (Array.isArray(detail.values)) range.splice(0, range.length, ...detail.values);
    onChange?.();
  });
  return element;
}

/**
 * Creates the editor of a filter rule over an attribute of the network: a
 * `HeliosRuleBuilder` in a scope over the Helios instance. It builds one rule
 * at a time, where the 0.12 editor listed one rule per attribute.
 *
 * @deprecated Since 0.13; removed in 1.0. Use `<helios-rule-builder>`.
 * @public
 * @param {object} [options]
 * @param {object} [options.helios] - The Helios instance whose network the rule reads.
 * @param {'node' | 'edge'} [options.scope='node']
 * @param {() => void} [options.onDirty] - Called when the rule changes.
 * @param {Document} [options.document] - Default: the page's.
 * @returns {{ element: HTMLElement, builder: HeliosRuleBuilder, addSelect: HTMLElement, refreshFromNetwork: () => void, collectRules: () => object[], destroy: () => void }} `addSelect` is the attribute picker. `refreshFromNetwork()` does nothing: the builder follows the network. `collectRules()` returns the rule, or nothing while it is incomplete.
 * @example
 * const editor = createAttributeRuleEditor({ helios, scope: 'node', onDirty: () => apply(editor.collectRules()) });
 * panel.body.append(editor.element);
 */
export function createAttributeRuleEditor(options = {}) {
  notice('createAttributeRuleEditor()', '<helios-rule-builder>');
  const doc = options.document ?? pageDocument();
  const builder = createElement(doc, HeliosRuleBuilder, { scope: options.scope === 'edge' ? 'edge' : 'node' });
  const element = options.helios ? createElement(doc, HeliosScope, { helios: options.helios }, [builder]) : builder;
  const onRule = () => options.onDirty?.();
  builder.addEventListener('helios-rule-change', onRule);
  return {
    element,
    builder,
    addSelect: builder.pickerElement,
    refreshFromNetwork() {},
    collectRules() {
      const rule = builder.read();
      return rule ? [rule] : [];
    },
    destroy() {
      builder.removeEventListener('helios-rule-change', onRule);
      element.remove();
    },
  };
}
