/**
 * The control kinds the library ships, and the class of each. A settings row
 * asks `registry.controls` for the class of a kind; a host replaces a kind
 * there.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 7.5.
 */
import { defaultRegistry } from '../../core/registry.js';
import { HeliosCheckList } from './HeliosCheckList.js';
import { HeliosColorField } from './HeliosColorField.js';
import { HeliosInterval } from './HeliosInterval.js';
import { HeliosModeSwitch } from './HeliosModeSwitch.js';
import { HeliosNumberField } from './HeliosNumberField.js';
import { HeliosSegmented } from './HeliosSegmented.js';
import { HeliosSelect } from './HeliosSelect.js';
import { HeliosSlider } from './HeliosSlider.js';
import { HeliosSwitch } from './HeliosSwitch.js';
import { HeliosTextField } from './HeliosTextField.js';
import { HeliosValueControl } from './HeliosValueControl.js';
import { HeliosVectorField } from './HeliosVectorField.js';

/** Kind to class, for the kinds this module knows. Editors add theirs (`direction`, `palette`, `attribute`). */
export const BUILTIN_CONTROLS = Object.freeze({
  switch: HeliosSwitch,
  'mode-switch': HeliosModeSwitch,
  segmented: HeliosSegmented,
  select: HeliosSelect,
  value: HeliosValueControl,
  slider: HeliosSlider,
  number: HeliosNumberField,
  interval: HeliosInterval,
  text: HeliosTextField,
  color: HeliosColorField,
  vector: HeliosVectorField,
  checklist: HeliosCheckList,
});

/**
 * Registers the built-in control kinds in a registry. A kind that is already
 * registered there is left alone, so a host's replacement stays.
 *
 * @public
 * @param {import('../../core/registry.js').UIRegistry} [registry] - Default: the registry every workspace inherits from.
 */
export function registerBuiltinControls(registry = defaultRegistry) {
  for (const [kind, Class] of Object.entries(BUILTIN_CONTROLS)) {
    if (!registry.controls.has(kind)) registry.controls.set(kind, Class);
  }
}
