import { setInternal } from '../../core/properties.js';
import { HeliosControl } from '../controls/HeliosControl.js';
import { HeliosNumberField } from '../controls/HeliosNumberField.js';
import { HeliosSegmented } from '../controls/HeliosSegmented.js';
import { HeliosSlider } from '../controls/HeliosSlider.js';
import { HeliosSettingMark } from '../settings/HeliosSettingMark.js';
import { directionGlobeStyles } from './HeliosDirectionGlobe.styles.js';
import {
  STORED_UNIT_TOLERANCE,
  aimDirection,
  defaultDirection,
  directionAngles,
  directionFromAngles,
  nearerAxisEnd,
  roundDirection,
  unitVector,
  updateBearings,
  withComponent,
} from './direction.js';
import { createAxisGlobe, createLightGlobe, svgElement } from './globeDrawing.js';

const AXES = Object.freeze(['X', 'Y', 'Z']);
const AXIS_HINTS = Object.freeze(['globe.xHint', 'globe.yHint', 'globe.zHint']);
// Azimuth and elevation: the caption, the name of the slider and of the field, the hint, and the range in degrees.
const ANGLES = Object.freeze([
  Object.freeze({ caption: 'globe.azimuthCaption', slider: 'globe.azimuth', field: 'globe.azimuthField', hint: 'globe.azimuthHint', min: -180, max: 180 }),
  Object.freeze({ caption: 'globe.elevationCaption', slider: 'globe.elevation', field: 'globe.elevationField', hint: 'globe.elevationHint', min: -90, max: 90 }),
]);
const REPRESENTATIONS = Object.freeze(['xyz', 'angles']);
// Two angles closer than this, in degrees, are the same angle.
const ANGLE_EPSILON = 1e-9;

/**
 * Edits a direction in space: where a light comes from, or the signed axis a
 * camera orbits about. A globe is aimed with the pointer or the arrow keys;
 * beside it the same direction is shown as three components or as an azimuth
 * and an elevation.
 *
 * The value is always of unit length. It is in view space: +X is to the
 * right, +Y is up, +Z is toward the viewer. A `basis` converts a value that
 * is stored in another space.
 *
 * The DOM is built once. Aiming redraws the globe at once, by changing a few
 * attributes of its SVG, and publishes at most `rate` times per second.
 *
 * @public
 * @fires input - `{ value, key }` while aiming, at most `rate` times per second
 * @fires change - `{ value, previous, key }` on release, and for every change made with the keyboard or a field
 * @fires helios-representation - `{ value }` when the user switches between components and angles
 * @example
 * <helios-direction-globe key="behaviors.appearance.shadedLightDirection"></helios-direction-globe>
 * <helios-direction-globe mode="axis" value="[0, 1, 0]"></helios-direction-globe>
 */
export class HeliosDirectionGlobe extends HeliosControl {
  static tag = 'helios-direction-globe';

  /** The globe spans a settings row and shows its own label. */
  static rowLayout = 'bare';

  static styles = [directionGlobeStyles];

  static properties = {
    /** The direction: `[x, y, z]` of unit length. Default: the diagonal for a light, up for an axis. */
    value: { type: Array, attribute: 'value', reflect: false, default: null },
    /** `'light'`: the direction toward a light. `'axis'`: a signed axis, with a marked positive end. */
    mode: { type: String, default: 'light', values: ['light', 'axis'] },
    /**
     * Which numbers are shown beside the globe: `'xyz'` or `'angles'`. With
     * `key` set and a setting registered under `<key>.representation`, the
     * choice is kept there.
     */
    representation: { type: String, default: 'xyz', values: REPRESENTATIONS },
    /** The most changes published per second while aiming. */
    rate: { type: Number, attribute: false, default: 30 },
    /**
     * Converts between the stored vector and view space:
     * `{ toView(vector), fromView(vector) }`. Default: the value is in view
     * space. Call `setDirection()` when the conversion itself changed (the
     * camera turned).
     */
    basis: { type: Object, attribute: false, default: null },
  };

  #label;
  #mark;
  #choice;
  #globe;
  #svg;
  #drawing = null;
  #drawnMode = '';
  #components;
  #angles;
  #sliders = [];
  #fields = [];
  #axisCaptions = [];
  #angleSliders = [];
  #angleFields = [];
  #angleCaptions = [];
  #description;
  #help;

  // The direction shown, in view space, and the stored value it is the view of.
  #vector = defaultDirection('light');
  #source = undefined;
  #stale = true;
  #named = '';
  #bearings = [[1, 0], [1, 0], [1, 0]];
  #azimuth = 0;
  #elevation = 0;
  #pointer = null;
  #rect = null;
  #axisSign = 1;
  #timer = 0;
  #representationStore = null;
  #representationKey = '';
  #stopRepresentation = null;

  renderControl() {
    this.#label = this.el('span', { class: 'helios-direction-globe__label', id: this.uid('label') });
    this.#mark = this.el(HeliosSettingMark, { class: 'helios-direction-globe__mark' });
    this.#choice = this.createRepresentationControl();
    this.#choice.classList.add('helios-direction-globe__representation');
    const head = this.el('div', { class: 'helios-direction-globe__head' },
      this.el('span', { class: 'helios-direction-globe__title' }, this.#label, this.#mark),
      this.#choice);

    this.#description = this.el('span', { class: 'helios-direction-globe__description', id: this.uid('description'), hidden: true });
    this.#help = this.el('span', { class: 'helios-direction-globe__description', id: this.uid('help'), hidden: true });
    this.#svg = svgElement(this.ownerDocument, 'svg', {
      class: 'helios-direction-globe__svg', viewBox: '0 0 100 100', 'aria-hidden': 'true', focusable: 'false',
    });
    this.#globe = this.el('button', {
      class: 'helios-direction-globe__globe',
      attrs: { type: 'button', 'aria-describedby': `${this.#description.id} ${this.#help.id}` },
    }, this.#svg);

    this.#components = this.el('div', { class: 'helios-direction-globe__components' });
    AXES.forEach((axis) => {
      const caption = this.el('span', { class: 'helios-direction-globe__caption', text: axis, attrs: { 'aria-hidden': 'true', 'data-helios-tooltip-kind': 'hint' } });
      const slider = this.el(HeliosSlider, { embedded: true, min: -1, max: 1, step: 0.01 });
      const field = this.el(HeliosNumberField, { embedded: true, min: -1, max: 1, step: 0.01, decimals: 3 });
      this.#axisCaptions.push(caption);
      this.#sliders.push(slider);
      this.#fields.push(field);
      this.#components.append(this.el('div', { class: 'helios-direction-globe__component' }, caption, slider, field));
    });

    this.#angles = this.el('div', { class: 'helios-direction-globe__angles', hidden: true });
    ANGLES.forEach(({ min, max }) => {
      const caption = this.el('span', { class: 'helios-direction-globe__caption', attrs: { 'aria-hidden': 'true', 'data-helios-tooltip-kind': 'hint' } });
      const slider = this.el(HeliosSlider, { embedded: true, min, max, step: 1, unit: '°' });
      const field = this.el(HeliosNumberField, { embedded: true, min, max, decimals: 3 });
      this.#angleCaptions.push(caption);
      this.#angleSliders.push(slider);
      this.#angleFields.push(field);
      this.#angles.append(this.el('div', { class: 'helios-direction-globe__angle' }, caption, slider, field));
    });

    const body = this.el('div', { class: 'helios-direction-globe__body' }, this.#globe, this.#components, this.#angles);
    this.append(head, body, this.#description, this.#help);
  }

  connected() {
    const globe = this.#globe;
    this.listen(globe, 'pointerdown', (event) => this.#press(event));
    this.listen(globe, 'pointermove', (event) => {
      if (this.#pointer === event.pointerId) this.#aim(event, false);
    });
    this.listen(globe, 'pointerup', (event) => this.#release(event));
    for (const type of ['pointercancel', 'lostpointercapture']) this.listen(globe, type, (event) => this.#abandon(event));
    this.listen(globe, 'keydown', (event) => this.#onKey(event));
    this.listen(this.#label, 'click', () => this.labelPressed());

    this.#sliders.forEach((slider, index) => this.#part(slider, ({ value, final }) => {
      this.#move(withComponent(this.#vector, index, value, this.#bearings[index]), final);
    }));
    this.#fields.forEach((field, index) => this.#part(field, ({ value }) => {
      const next = this.#vector.slice();
      next[index] = value;
      this.#move(next, true);
    }));
    this.#angleSliders.forEach((slider, index) => this.#part(slider, ({ value, final }) => this.#turn(index, value, final)));
    this.#angleFields.forEach((field, index) => this.#part(field, ({ value }) => this.#turn(index, value, true)));
    this.#part(this.#choice, ({ value }) => this.#choose(value));

    this.listen(this.#mark, 'helios-reset', () => {
      // A mark without a key has no store: the control restores its own default.
      if (!this.#mark.key) this.reset();
    });
  }

  disconnected() {
    this.#pointer = null;
    this.#rect = null;
    this.#stopRepresentation?.();
    this.#stopRepresentation = null;
    this.#representationStore = null;
    this.#representationKey = '';
  }

  contextChanged(key) {
    super.contextChanged(key);
    if (key === 'strings') this.#named = '';
    if (key === 'settings' || key === 'strings') this.requestUpdate();
  }

  get focusTarget() {
    return this.#globe ?? this;
  }

  /** The globe, the sliders and the fields are named separately. */
  get nameTarget() {
    return null;
  }

  /** The tooltip belongs to the label. */
  get hintTarget() {
    return this.#label ?? this;
  }

  get hintText() {
    return this.hint || this.t(`globe.${this.mode}.hint`);
  }

  /** The label shown above the globe. @returns {string} */
  get accessibleLabel() {
    return super.accessibleLabel || this.t(`globe.${this.mode}.label`);
  }

  /** The stored direction: `value` scaled to unit length, or the default. @returns {number[]} */
  get direction() {
    return unitVector(this.value, this.#fallback(), STORED_UNIT_TOLERANCE);
  }

  /** The direction shown, in view space. @returns {number[]} */
  get viewDirection() {
    return this.#vector.slice();
  }

  /** The azimuth and the elevation shown, in degrees. At a pole the azimuth is the last one that was defined. @returns {{ azimuth: number, elevation: number }} */
  get angles() {
    return { azimuth: this.#azimuth, elevation: this.#elevation };
  }

  /** The globe: a button. @returns {HTMLButtonElement} */
  get globeElement() { return this.#globe; }

  /** The control that switches between components and angles. @returns {HeliosSegmented} */
  get representationElement() { return this.#choice; }

  /** The three component sliders. @returns {HeliosSlider[]} */
  get componentSliders() { return [...this.#sliders]; }

  /** The three component fields. @returns {HeliosNumberField[]} */
  get componentFields() { return [...this.#fields]; }

  /** The azimuth and the elevation slider. @returns {HeliosSlider[]} */
  get angleSliders() { return [...this.#angleSliders]; }

  /** The azimuth and the elevation field. @returns {HeliosNumberField[]} */
  get angleFields() { return [...this.#angleFields]; }

  /**
   * Shows a direction that changed elsewhere, and publishes nothing. Ignored
   * while the user is aiming. Without an argument it shows the value again,
   * through the `basis`: call it when the camera turned.
   * @param {ArrayLike<number>} [vector] - In the space of `value`.
   */
  setDirection(vector = this.value) {
    if (this.#pointer !== null || this.interacting) return;
    const next = this.normalizeValue(vector);
    if (!this.valuesEqual(next, this.value)) setInternal(this, 'value', next);
    this.#stale = true;
    this.requestUpdate('direction');
  }

  normalizeValue(value) {
    return unitVector(value, this.direction, STORED_UNIT_TOLERANCE);
  }

  formatValue(value) {
    const [x, y, z] = unitVector(value, this.direction).map((part) => roundDirection(part));
    return this.t('globe.description', { x, y, z });
  }

  flushPending() {
    if (!this.#timer) return;
    this.#clearTimer();
    this.commit(this.#source);
  }

  updateControl(changed) {
    const mode = this.mode;
    if (this.#drawnMode !== mode) {
      this.#drawnMode = mode;
      this.#svg.replaceChildren();
      this.#drawing = this.renderGlobe(this.#svg);
      this.#stale = true;
    }
    this.#name(changed);
    this.#followRepresentation();

    const blocked = this.blocked;
    const idle = this.readOnly || this.busy;
    this.#globe.disabled = blocked;
    for (const part of [...this.#sliders, ...this.#fields, ...this.#angleSliders, ...this.#angleFields]) {
      if (part.disabled !== blocked) part.disabled = blocked;
      if (part.readOnly !== idle) part.readOnly = idle;
    }
    if (this.#choice.disabled !== blocked) this.#choice.disabled = blocked;

    const key = this.bound ? this.key : '';
    if (this.#mark.key !== key) this.#mark.key = key;
    this.#mark.returnFocusTo = this.#globe;
    if (!key) {
      const status = this.status;
      this.#mark.state = status === 'changed' || status === 'partial' ? status : 'default';
    }

    const representation = REPRESENTATIONS.includes(this.representation) ? this.representation : 'xyz';
    if (this.#choice.value !== representation) this.#choice.value = representation;
    this.#components.hidden = representation !== 'xyz';
    this.#angles.hidden = representation !== 'angles';

    // The user's hand decides while aiming; otherwise the value does.
    const aiming = this.#pointer !== null || this.interacting || this.#timer !== 0;
    if (!aiming && (this.#stale || changed.has('basis') || !this.valuesEqual(this.direction, this.#source))) {
      this.#stale = false;
      this.#source = this.direction;
      this.#vector = unitVector(this.#toView(this.#source), this.#vector);
      this.#show();
    }
  }

  /**
   * Draws the globe. Runs once for each mode. Override for another drawing: a
   * compass, a clock face.
   * @protected
   * @param {SVGSVGElement} svg - An empty `<svg viewBox="0 0 100 100">`.
   * @returns {{ update(vector: readonly number[]): void }} `update` is called with the view-space direction whenever it changes.
   */
  renderGlobe(svg) {
    const id = this.uid('globe');
    return this.mode === 'axis' ? createAxisGlobe(svg, id) : createLightGlobe(svg, id);
  }

  /**
   * Creates the control that switches between components and angles.
   * Override to use a subclass of `HeliosSegmented`.
   * @protected
   * @returns {HeliosSegmented}
   */
  createRepresentationControl() {
    return this.el(HeliosSegmented, { embedded: true });
  }

  #fallback() {
    return unitVector(this.defaultValue, defaultDirection(this.mode), STORED_UNIT_TOLERANCE);
  }

  #toView(vector) {
    const convert = this.basis?.toView;
    return typeof convert === 'function' ? convert(vector.slice()) : vector;
  }

  #fromView(vector) {
    const convert = this.basis?.fromView;
    return typeof convert === 'function' ? convert(vector.slice()) : vector;
  }

  // One event for one direction: the events of a part do not leave the control.
  #part(part, commit) {
    this.listen(part, 'helios-commit', (event) => {
      if (event.target === part) commit(event.detail);
    });
    for (const type of ['input', 'change', 'helios-error', 'helios-status']) {
      this.listen(part, type, (event) => event.stopPropagation());
    }
  }

  // The names, the captions and the hints: text that changes with the mode, the label or the language only.
  #name(changed) {
    const mode = this.mode;
    const label = this.accessibleLabel;
    const signature = `${mode}\n${label}\n${this.hintText}`;
    if (signature === this.#named && !changed.has('mode')) return;
    this.#named = signature;
    const name = this.t(`globe.${mode}.name`);
    this.#label.textContent = label;
    this.#help.textContent = this.hintText;
    this.#globe.setAttribute('aria-label', this.t(`globe.${mode}.aim`));
    AXES.forEach((axis, index) => {
      this.#axisCaptions[index].setAttribute('data-helios-tooltip', this.t(AXIS_HINTS[index]));
      this.#sliders[index].label = this.t('globe.componentSlider', { name, axis });
      this.#fields[index].label = this.t('globe.component', { name, axis });
    });
    ANGLES.forEach((angle, index) => {
      this.#angleCaptions[index].textContent = this.t(angle.caption);
      this.#angleCaptions[index].setAttribute('data-helios-tooltip', this.t(angle.hint));
      this.#angleSliders[index].label = this.t(angle.slider, { name });
      this.#angleFields[index].label = this.t(angle.field, { name });
    });
    this.#choice.label = this.t('globe.coordinates', { name });
    this.#choice.options = [
      { value: 'xyz', label: this.t('globe.xyz'), hint: this.t('globe.xyzHint') },
      { value: 'angles', label: this.t('globe.angles'), hint: this.t('globe.anglesHint') },
    ];
  }

  // Draws the direction and shows its numbers. Changes attributes and properties only.
  #show() {
    const vector = this.#vector;
    this.#drawing?.update(vector);
    this.#globe.setAttribute('data-back', String(vector[2] < 0));
    const text = this.formatValue(vector);
    if (this.#description.textContent !== text) this.#description.textContent = text;
    updateBearings(vector, this.#bearings);
    for (let index = 0; index < 3; index += 1) {
      this.#sliders[index].value = vector[index];
      this.#fields[index].value = vector[index];
    }
    // Azimuth is undefined at the poles: the last one is kept until the
    // direction leaves the pole, also across a switch to components and back.
    // An angle that was typed is kept as typed while the direction still has it.
    const angles = directionAngles(vector, this.#azimuth);
    if (Math.abs(angles.azimuth - this.#azimuth) > ANGLE_EPSILON) this.#azimuth = angles.azimuth;
    if (Math.abs(angles.elevation - this.#elevation) > ANGLE_EPSILON) this.#elevation = angles.elevation;
    [this.#azimuth, this.#elevation].forEach((degrees, index) => {
      this.#angleSliders[index].value = degrees;
      this.#angleFields[index].value = degrees;
    });
  }

  // Takes a new view-space direction from the user.
  #move(next, final) {
    if (this.blocked || this.readOnly || this.busy) {
      // The parts show the direction the control holds: the change was refused.
      this.#show();
      return;
    }
    this.#vector = unitVector(next, this.#vector);
    this.#source = unitVector(this.#fromView(this.#vector), this.direction);
    this.#show();
    if (final) {
      this.#clearTimer();
      this.commit(this.#source);
      // A change that was refused shows the stored direction again.
      this.requestUpdate('direction');
      return;
    }
    // From here an outside change does not move the globe under the user's hand.
    this.beginInteraction();
    if (this.#timer) return;
    const rate = Number.isFinite(this.rate) && this.rate > 0 ? this.rate : 30;
    this.#timer = setTimeout(() => {
      this.#timer = 0;
      this.commit(this.#source, { final: false });
    }, 1000 / rate);
  }

  #clearTimer() {
    if (!this.#timer) return;
    clearTimeout(this.#timer);
    this.#timer = 0;
  }

  // An angle slider or field: the other angle is kept as shown.
  #turn(index, degrees, final) {
    if (this.blocked || this.readOnly || this.busy) {
      this.#show();
      return;
    }
    if (index === 0) this.#azimuth = degrees;
    else this.#elevation = degrees;
    this.#move(directionFromAngles(this.#azimuth, this.#elevation), final);
  }

  #choose(value) {
    if (!REPRESENTATIONS.includes(value) || value === this.representation) return;
    setInternal(this, 'representation', value);
    this.#representationStore?.set(this.#representationKey, value, { source: 'ui' });
    this.emit('helios-representation', { value });
  }

  // Keeps the representation under `<key>.representation` when such a setting is registered.
  #followRepresentation() {
    const key = this.key ? `${this.key}.representation` : '';
    const store = key ? this.context('settings') ?? null : null;
    const settings = store?.entry(key) ? store : null;
    if (settings === this.#representationStore && key === this.#representationKey) return;
    this.#stopRepresentation?.();
    this.#stopRepresentation = null;
    this.#representationStore = settings;
    this.#representationKey = key;
    if (!settings) return;
    const apply = () => {
      const stored = settings.get(key);
      if (REPRESENTATIONS.includes(stored) && stored !== this.representation) setInternal(this, 'representation', stored);
    };
    this.#stopRepresentation = settings.subscribe(key, apply);
    apply();
  }

  #press(event) {
    if (!event.isPrimary || event.button !== 0 || this.#pointer !== null) return;
    if (this.blocked || this.readOnly || this.busy) return;
    event.preventDefault();
    const globe = this.#globe;
    globe.focus({ preventScroll: true });
    this.#pointer = event.pointerId;
    // Measured once for the drag: aiming reads no layout while it draws.
    this.#rect = globe.getBoundingClientRect();
    globe.setPointerCapture(event.pointerId);
    this.#aim(event, false, true);
  }

  #release(event) {
    if (this.#pointer !== event.pointerId) return;
    this.#aim(event, true);
    this.#pointer = null;
    this.#rect = null;
    const globe = this.#globe;
    if (globe.hasPointerCapture(event.pointerId)) globe.releasePointerCapture(event.pointerId);
  }

  // The pointer was taken away: the direction from before the press is shown and stored again.
  #abandon(event) {
    if (this.#pointer !== event.pointerId) return;
    this.#pointer = null;
    this.#rect = null;
    this.#clearTimer();
    this.cancelInteraction();
    this.#stale = true;
    this.requestUpdate('direction');
  }

  #aim(event, final, start = false) {
    const rect = this.#rect;
    const size = Math.max(1, Math.min(rect.width, rect.height));
    const x = (2 * (event.clientX - (rect.left + rect.width / 2))) / size;
    const y = (-2 * (event.clientY - (rect.top + rect.height / 2))) / size;
    // In axis mode the end nearer to the press follows the pointer for the whole drag.
    if (start) this.#axisSign = this.mode === 'axis' ? nearerAxisEnd(this.#vector, x, y) : 1;
    this.#move(aimDirection(x, y, this.#axisSign), final);
  }

  #onKey(event) {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const step = event.shiftKey ? 0.01 : 0.05;
    let next = this.#vector.slice();
    switch (event.key) {
      case 'ArrowLeft': next[0] -= step; break;
      case 'ArrowRight': next[0] += step; break;
      case 'ArrowUp': next[1] += step; break;
      case 'ArrowDown': next[1] -= step; break;
      case 'PageUp': next[2] += step; break;
      case 'PageDown': next[2] -= step; break;
      case 'Home': next = unitVector(this.#toView(this.#fallback()), defaultDirection(this.mode)); break;
      case ' ':
      case 'Enter': next[2] *= -1; break;
      default: return;
    }
    event.preventDefault();
    this.#move(next, true);
  }
}
