/**
 * Chooses a control kind for a settings entry.
 * Specification: docs/ui/spec/01_architecture.md, section 7.5.
 */

/** The control kinds the library ships. */
export const CONTROL_KINDS = Object.freeze([
  'switch', 'mode-switch', 'segmented', 'select', 'value', 'slider', 'number',
  'interval', 'text', 'color', 'vector', 'direction', 'palette', 'attribute',
]);

const CONTROLLER_TO_KIND = Object.freeze({
  toggle: 'switch',
  switch: 'switch',
  slider: 'value',
  number: 'number',
  select: 'select',
  segmented: 'segmented',
  color: 'color',
  text: 'text',
});

/**
 * Whether a numeric entry gives the two ends of a slider: `sliderMin` and
 * `sliderMax` (or `softMin` and `softMax`), each falling back to `min` and
 * `max`.
 * @param {{ min?: number, max?: number, sliderMin?: number, sliderMax?: number, softMin?: number, softMax?: number }} ui
 * @returns {boolean}
 */
function hasSliderRange(ui) {
  const low = ui?.sliderMin ?? ui?.softMin ?? ui?.min;
  const high = ui?.sliderMax ?? ui?.softMax ?? ui?.max;
  return Number.isFinite(low) && Number.isFinite(high) && high > low;
}

/**
 * Returns the control kind for an entry, or `'none'` when the entry needs a
 * dedicated editor (mappers, rules, styles) that a view draws itself.
 * @param {{ type?: string, ui?: { controller?: string, min?: number, max?: number, sliderMin?: number, sliderMax?: number, options?: unknown[] } } | null} entry
 * @param {(kind: string) => boolean} [isRegistered] - Whether a kind outside the built-in table is registered.
 * @returns {string}
 */
export function resolveControlKind(entry, isRegistered = (kind) => CONTROL_KINDS.includes(kind)) {
  if (!entry) return 'none';
  const ui = entry.ui ?? {};
  const controller = ui.controller;
  if (controller && controller !== 'auto') {
    if (controller === 'custom' || controller === 'object') return 'none';
    if (CONTROLLER_TO_KIND[controller]) return CONTROLLER_TO_KIND[controller];
    return isRegistered(controller) ? controller : 'none';
  }
  if (!controller) {
    // An entry with no controller is shown only when its type leaves no doubt.
    if (entry.type !== 'boolean' && entry.type !== 'number' && entry.type !== 'string' && entry.type !== 'enum' && entry.type !== 'color') return 'none';
  }
  const hasOptions = Array.isArray(ui.options) && ui.options.length > 0;
  switch (entry.type) {
    case 'boolean':
      return 'switch';
    case 'number':
      return hasSliderRange(ui) ? 'value' : 'number';
    case 'enum':
      return hasOptions ? 'select' : 'none';
    case 'string':
      return hasOptions ? 'select' : 'text';
    case 'color':
      return 'color';
    default:
      return 'none';
  }
}
