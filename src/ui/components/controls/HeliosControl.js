/**
 * `HeliosControl`: the abstract class of everything that edits one value.
 * It implements the binding of a control to a settings key once, for all
 * controls.
 *
 * Specification: docs/ui/spec/03_controls.md, section 1, and
 * docs/ui/spec/01_architecture.md, section 7.2.
 */
import { HeliosElement } from '../../core/HeliosElement.js';
import { collectProperties, isExplicit, setInternal } from '../../core/properties.js';
import { frameThrottle, debounce } from '../../core/timing.js';
import { cloneSettingValue, settingValuesEqual } from '../../core/settings/equality.js';
import { warnOnce } from '../../core/dev.js';
import { controlStyles } from './HeliosControl.styles.js';

// The limit of the value an entry gives with the 0.12 fields `inputMin` and `inputMax`. With one of them,
// `min` or `max` of the entry is the end of the slider, as it was in 0.12: a parameter that may be zero
// and has a logarithmic slider says `min: 0.000001, inputMin: 0`.
const inputLimit = (ui, name) => (Number.isFinite(ui?.[name]) ? ui[name] : undefined);

// Entry field to the property that takes it, when the host did not set the property.
const ENTRY_FIELDS = Object.freeze([
  ['label', (entry) => entry.ui?.label],
  ['hint', (entry) => entry.ui?.description ?? entry.description],
  ['defaultValue', (entry) => entry.default],
  ['min', (entry) => inputLimit(entry.ui, 'inputMin') ?? entry.ui?.min],
  ['max', (entry) => inputLimit(entry.ui, 'inputMax') ?? entry.ui?.max],
  ['step', (entry) => entry.ui?.step],
  ['softMin', (entry) => entry.ui?.sliderMin ?? entry.ui?.softMin ?? (inputLimit(entry.ui, 'inputMin') === undefined ? undefined : entry.ui?.min)],
  ['softMax', (entry) => entry.ui?.sliderMax ?? entry.ui?.softMax ?? (inputLimit(entry.ui, 'inputMax') === undefined ? undefined : entry.ui?.max)],
  ['scale', (entry) => entry.ui?.scale],
  ['options', (entry) => entry.ui?.options],
  ['throttle', (entry) => entry.ui?.debounceMs],
  ['unit', (entry) => entry.ui?.unit],
  ['mode', (entry) => entry.ui?.mode],
  // A number whose default is `null` may be empty.
  ['optional', (entry) => (entry.default === null && entry.type === 'number' ? true : undefined)],
]);

/**
 * The abstract class of every control and editor.
 *
 * A control holds a `value`. With `key` set and a settings store in context
 * it is bound: it reads the key, writes it as the user edits, follows changes
 * made elsewhere and shows whether the key differs from its default.
 *
 * A subclass builds its DOM in `renderControl()`, patches it in
 * `updateControl(changed)` and reports user edits with `commit(value)`. It
 * never dispatches `input` or `change` itself and never writes the store.
 *
 * @public
 * @abstract
 * @fires input - `{ value, key }` while the value is changing
 * @fires change - `{ value, previous, key }` when the value is committed
 * @fires helios-status - `{ status, previous }` when the control becomes changed, or default again
 */
export class HeliosControl extends HeliosElement {
  static abstract = true;

  /**
   * The layout a settings row takes for this control when the row was given
   * none: `'columns'`, `'spread'`, `'stacked'` or `'bare'`. An editor that
   * spans the row and shows its own label sets `'bare'`.
   * @type {string | undefined}
   */
  static rowLayout = undefined;

  static styles = [controlStyles];

  static properties = {
    /** The current value. */
    value: { type: Object, attribute: false },
    /** The value `reset()` restores when the control is not bound. */
    defaultValue: { type: Object, attribute: false },
    /** The accessible name. A bound control takes it from the state entry. */
    label: { type: String, default: '' },
    /** Text for the tooltip and the accessible description. */
    hint: { type: String, default: '' },
    /** Blocks input and removes the control from the tab order. */
    disabled: { type: Boolean, default: false },
    /** Set while an asynchronous change is being applied. */
    busy: { type: Boolean, default: false },
    /** A state key in the nearest settings store. */
    key: { type: String, default: '' },
    /** Shows the value and allows focus and copy, but no change. */
    readOnly: { type: Boolean, attribute: 'read-only', default: false },
    /** The id of an element that names the control. */
    labelledBy: { type: String, attribute: 'labelled-by', reflect: false, default: '' },
    /** The id of an element the control shows, hides or fills: `aria-controls` of the element that has the name. */
    controls: { type: String, reflect: false, default: '' },
    /** How often an uncommitted value is written: `'frame'`, `'none'` or milliseconds. */
    throttle: { type: String, reflect: false, default: 'frame' },
    /** Set by a composite control on the controls inside it: an embedded control shows no tooltip of its own. */
    embedded: { type: Boolean, attribute: false, default: false },
  };

  #settings = null;
  #binding = null;
  #unsubscribe = null;
  #boundKey = '';
  #missing = false;
  #wroteControls = false;
  #status = 'default';
  #interacting = false;
  #previous = undefined;
  #wasDefault = false;
  #pendingWrite = null;
  #pendingMode = null;
  #stale = false;
  #awaiting = 0;
  #busyHolds = 0;
  #releaseHint = null;

  connectedCallback() {
    super.connectedCallback();
    this.#bind();
    // A press on the control's own box, beside its parts, goes to the part that takes focus.
    this.listen(this, 'click', (event) => {
      if (event.target !== this || this.blocked) return;
      const part = this.focusTarget;
      if (part && part !== this) part.focus();
    });
  }

  disconnectedCallback() {
    this.flushPending();
    this.#flushWrite();
    this.#unbind();
    this.#interacting = false;
    this.#releaseHint?.();
    this.#releaseHint = null;
    super.disconnectedCallback();
  }

  render() {
    this.classList.add('helios-control');
    this.renderControl();
  }

  update(changed) {
    if (this.bindingKey !== this.#boundKey) this.#bind();
    if (changed.has('value') || changed.has('defaultValue')) this.#refreshStatus();
    const target = this.nameTarget;
    const blocked = this.blocked;
    const label = this.accessibleLabel;
    const hint = this.hintText;
    if (target) {
      if (this.labelledBy) {
        target.setAttribute('aria-labelledby', this.labelledBy);
        target.removeAttribute('aria-label');
      } else {
        target.removeAttribute('aria-labelledby');
        if (label) target.setAttribute('aria-label', label);
        else target.removeAttribute('aria-label');
      }
      // Only what the property wrote is taken away: a host may name what the control shows by the attribute itself.
      if (this.controls) {
        target.setAttribute('aria-controls', this.controls);
        this.#wroteControls = true;
      } else if (this.#wroteControls) {
        target.removeAttribute('aria-controls');
        this.#wroteControls = false;
      }
    }
    // The text of the tooltip is the description too: what the pointer and the focus show, a screen reader is given.
    const described = this.descriptionTarget;
    if (described) {
      if (hint) described.setAttribute('aria-description', hint);
      else described.removeAttribute('aria-description');
    }
    // The tooltip is attached while the control has a hint. One that is shown follows a hint that changes, and
    // closes with a hint that goes.
    const tipped = Boolean(hint) && !this.embedded;
    if (changed.has('embedded') || tipped !== Boolean(this.#releaseHint)) this.#attachHint();
    else if (tipped) this.context('tooltips')?.refresh(this.hintTarget ?? this);
    this.toggleAttribute('data-missing', this.#missing);
    this.setAttribute('aria-disabled', String(blocked));
    if (this.readOnly) this.setAttribute('aria-readonly', 'true');
    else this.removeAttribute('aria-readonly');
    if (this.busy) this.setAttribute('aria-busy', 'true');
    else this.removeAttribute('aria-busy');
    this.setAttribute('data-state', this.#status);
    if ((this.focusTarget ?? this) === this) this.tabIndex = blocked ? -1 : 0;
    this.updateControl(changed);
  }

  contextChanged(key) {
    if (key === 'settings') this.#bind();
    if (key === 'tooltips') this.#attachHint();
  }

  /** Whether the bound key has an override: `'default'`, `'changed'` or `'partial'`. @returns {'default' | 'changed' | 'partial'} */
  get status() { return this.#status; }

  /** `true` between the start of a pointer or keyboard interaction and its commit. @returns {boolean} */
  get interacting() { return this.#interacting; }

  /** Whether the control reads and writes a settings key. @returns {boolean} */
  get bound() { return Boolean(this.#binding); }

  /**
   * What the control is bound to, as text: the key. A control that binds
   * several keys (an interval with a key for each end) returns them joined.
   * The control binds again whenever this changes.
   * @protected
   * @returns {string}
   */
  get bindingKey() { return this.key; }

  /** The settings store the control is bound to, if any. @returns {object | null} */
  get settingsStore() { return this.bound ? this.#settings : null; }

  /** Whether input is blocked: the control is disabled, or its key has no entry. @returns {boolean} */
  get blocked() { return this.disabled || this.#missing; }

  /** The name of the control: `label`, or the key when the key has no entry. @returns {string} */
  get accessibleLabel() { return this.label || (this.#missing ? this.key : ''); }

  /**
   * The element the tooltip is shown for. Default: the control. A control
   * that opens a part in place returns the part that stays, so that the
   * tooltip is not shown over the open part.
   * @protected
   * @returns {Element}
   */
  get hintTarget() { return this; }

  /** The text of the description and of the tooltip. Default: `hint`. @returns {string} */
  get hintText() { return this.hint; }

  /** The element that takes focus. Default: the host. @returns {HTMLElement} */
  get focusTarget() { return this; }

  /**
   * The element that carries the accessible name. Default: the focus target.
   * A composite control that names its parts itself returns `null`.
   * @returns {HTMLElement | null}
   */
  get nameTarget() { return this.focusTarget ?? this; }

  /**
   * The element that carries the description, which is the text of the hint
   * and of the tooltip. Default: the element that carries the name. A control
   * that names its parts itself returns the part the hint describes: the
   * first one that takes focus. A composite control whose parts are controls
   * of their own (a slider and a field) returns `null` and gives the hint to
   * one part instead, so that it is not said at each of them.
   * @returns {HTMLElement | null}
   */
  get descriptionTarget() { return this.nameTarget; }

  /**
   * Restores the default. A bound control resets its key in the store.
   */
  reset() {
    if (this.bound) {
      this.#cancelWrite();
      this.#binding.reset();
      return;
    }
    if (this.defaultValue === undefined) return;
    setInternal(this, 'value', this.normalizeValue(cloneSettingValue(this.defaultValue)));
    this.#refreshStatus();
  }

  /**
   * Moves focus to the control's first focusable part.
   * @param {FocusOptions} [options]
   */
  focus(options) {
    const target = this.focusTarget ?? this;
    if (target === this) super.focus(options);
    else target.focus(options);
  }

  /**
   * Called by a settings row when its label is pressed. The default moves
   * focus to the control, as a native label does for a field. A control that
   * a press on its label should also operate (a switch) overrides it.
   */
  labelPressed() {
    if (!this.blocked) this.focus();
  }

  /**
   * Marks the start of an interaction, such as a drag. `commit` does this by
   * itself; call it earlier to stop outside changes from moving the control
   * between the press and the first movement.
   * @protected
   */
  beginInteraction() {
    if (this.#interacting) return;
    this.#startInteraction();
  }

  /**
   * Ends an interaction without committing: the value from before it is
   * restored, in the control and in the store.
   * @protected
   */
  cancelInteraction() {
    if (!this.#interacting) return;
    const previous = this.#previous;
    this.#interacting = false;
    this.#cancelWrite();
    if (this.bound) {
      // A key that had no override before the interaction has none after it.
      if (this.#wasDefault) {
        if (this.#binding.status() !== 'default') this.#binding.reset();
      } else if (!this.valuesEqual(this.#binding.get(), previous)) {
        this.#binding.set(cloneSettingValue(previous), { source: 'ui', reason: 'cancel' });
      }
      this.#syncFromStore();
    } else {
      setInternal(this, 'value', previous);
      this.#refreshStatus();
    }
  }

  /**
   * Changes the value on behalf of the user. This is the one way a control
   * does so: it writes the store, and dispatches `input` and `change`.
   *
   * @protected
   * @param {unknown} value
   * @param {{ final?: boolean, whileBusy?: boolean }} [options] - `final: false` while the value is still changing (a drag in progress). `whileBusy: true` lets a control that queues input apply the queued value while it still holds `busy`.
   * @returns {Promise<void> | undefined} A promise when the store applies the change asynchronously. It rejects when the change fails, after the control has returned to the value from before.
   */
  commit(value, { final = true, whileBusy = false } = {}) {
    if (this.blocked || this.readOnly || (this.busy && !whileBusy)) return undefined;
    const next = this.normalizeValue(value);
    const wasInteracting = this.#interacting;
    const equal = this.valuesEqual(next, this.value);
    if (equal && !final) return undefined;
    if (equal && final && !wasInteracting) return undefined;
    if (!wasInteracting) this.#startInteraction();
    const previous = this.#previous;
    const key = this.key || undefined;
    if (!equal) setInternal(this, 'value', next);
    // For a composite control that holds this one: every commit, also the one that ends an interaction where it began.
    this.dispatchEvent(new CustomEvent('helios-commit', { detail: { value: next, final } }));

    let result;
    if (this.bound) {
      if (final) {
        this.#cancelWrite();
        // The store never holds the control's own array or object.
        result = this.#binding.set(cloneSettingValue(next), { source: 'ui' });
      } else {
        this.#scheduleWrite(next);
      }
    }
    if (!equal) this.emit('input', { value: next, key });
    if (!final) return undefined;

    this.#interacting = false;
    this.#previous = undefined;
    const changedOverall = !this.valuesEqual(next, previous);
    if (changedOverall) this.emit('change', { value: next, previous, key });
    if (this.bound) {
      if (typeof result?.then === 'function') {
        const pending = this.#awaitStore(result, previous);
        // A caller may ignore the promise: the failure is reported as an event, not as an unhandled rejection.
        pending.catch((error) => this.emit('helios-error', { error, key }));
        return pending;
      }
      this.#syncFromStore();
    } else {
      this.#refreshStatus();
    }
    return undefined;
  }

  /**
   * Clamps, snaps or coerces a value. Called before every commit and for
   * every value read from the store.
   * @param {unknown} value
   * @returns {unknown}
   */
  normalizeValue(value) {
    return value;
  }

  /**
   * Decides whether two values are the same.
   * @param {unknown} a
   * @param {unknown} b
   * @returns {boolean}
   */
  valuesEqual(a, b) {
    return settingValuesEqual(a, b);
  }

  /**
   * Shows a value as text.
   * @param {unknown} value
   * @returns {string}
   */
  formatValue(value) {
    return value == null ? '' : String(value);
  }

  /**
   * Reads a value from typed text. Returns `undefined` for text that is not a value.
   * @param {string} text
   * @returns {unknown}
   */
  parseValue(text) {
    return text;
  }

  /**
   * Copies metadata from the state entry into the properties the host did not
   * set. Called when the key or the store changes.
   * @param {object | null} entry - The entry, or `null` when the control is not bound.
   */
  applyEntry(entry) {
    const declared = collectProperties(this.constructor);
    for (const [name, read] of ENTRY_FIELDS) {
      const declaration = declared.get(name);
      if (!declaration || isExplicit(this, name)) continue;
      const value = entry ? read(entry) : undefined;
      setInternal(this, name, value === undefined ? declaration.default : value);
    }
  }

  /**
   * Describes what the control reads and writes in a settings store. The
   * default binds `key`. Override to bind something else: two keys as one
   * value, or a part of a stored object.
   *
   * @protected
   * @param {object} settings - The settings store in context.
   * @returns {{ entry: object, get(): unknown, set(value: unknown, options?: object): unknown, reset(): void, status(): 'default' | 'changed' | 'partial', subscribe(callback: () => void): () => void } | { missing: string } | null}
   *   The binding; `{ missing: key }` when a key has no entry; `null` when the control has nothing to bind.
   */
  resolveBinding(settings) {
    const key = this.key;
    if (!key) return null;
    const entry = settings.entry(key);
    if (!entry) return { missing: key };
    return {
      entry,
      get: () => settings.get(key),
      set: (value, options) => settings.set(key, value, options),
      reset: () => settings.reset(key),
      status: () => settings.status(key).state,
      subscribe: (callback) => settings.subscribe(key, callback),
    };
  }

  /**
   * Keeps `busy` set until the returned function is called, whatever else
   * ends in between. A control that applies its own asynchronous changes, or
   * queues input while one runs, uses it so that `busy` does not flicker.
   * @protected
   * @returns {() => void} Releases the hold. Safe to call twice.
   */
  holdBusy() {
    let held = true;
    this.#busyHolds += 1;
    this.#syncBusy();
    return () => {
      if (!held) return;
      held = false;
      this.#busyHolds -= 1;
      this.#syncBusy();
    };
  }

  /**
   * Commits anything the control is still waiting to commit (a debounced
   * search text). Called before the control lets go of its store.
   * @protected
   */
  flushPending() {}

  /** Builds the inner DOM. Runs once. */
  renderControl() {}

  /**
   * Patches the inner DOM, after the family's own handling.
   * @param {Map<string, unknown>} changed
   */
  // eslint-disable-next-line no-unused-vars
  updateControl(changed) {}

  #startInteraction() {
    this.#interacting = true;
    this.#previous = this.value;
    this.#wasDefault = this.bound && this.#binding.status() === 'default';
  }

  #bind() {
    this.#unbind();
    if (!this.isConnected) return;
    const wanted = this.bindingKey;
    const settings = wanted ? this.context('settings') : null;
    this.#boundKey = wanted;
    this.#settings = settings ?? null;
    this.#missing = false;
    if (!wanted) {
      this.#refreshStatus();
      this.requestUpdate('status');
      return;
    }
    if (!settings) {
      warnOnce(`control-store:${wanted}`, `Helios UI: <${this.constructor.tag} key="${wanted}"> has no settings store around it. It behaves as unbound.`);
      this.#refreshStatus();
      this.requestUpdate('status');
      return;
    }
    const binding = this.resolveBinding(settings);
    if (!binding || binding.missing) {
      const missing = binding?.missing ?? wanted;
      this.#missing = true;
      this.#status = 'default';
      warnOnce(`control-key:${missing}`, `Helios UI: no setting is registered for the key "${missing}".`);
      this.requestUpdate('status');
      return;
    }
    this.#binding = binding;
    this.applyEntry(binding.entry);
    this.#syncFromStore();
    this.#unsubscribe = binding.subscribe(() => this.#onStoreChange());
  }

  #unbind() {
    this.#unsubscribe?.();
    this.#unsubscribe = null;
    this.#binding = null;
    this.#settings = null;
  }

  #onStoreChange() {
    if (!this.bound) return;
    if (this.#interacting) {
      // Rule 3: an echo does not move the control under the user's hand.
      this.#stale = true;
      this.#setStatus(this.#binding.status());
      return;
    }
    this.#syncFromStore();
  }

  #syncFromStore() {
    this.#stale = false;
    const binding = this.#binding;
    setInternal(this, 'value', this.normalizeValue(cloneSettingValue(binding.get())));
    this.#setStatus(binding.status());
  }

  #refreshStatus() {
    if (this.bound) return;
    const changed = this.defaultValue !== undefined && !this.valuesEqual(this.value, this.defaultValue);
    this.#setStatus(changed ? 'changed' : 'default');
  }

  #setStatus(status) {
    if (status === this.#status) return;
    const previous = this.#status;
    this.#status = status;
    this.requestUpdate('status', previous);
    // A row's mark follows a control that has no key through this event.
    if (this.isConnected) this.emit('helios-status', { status, previous });
  }

  #scheduleWrite(value) {
    const mode = this.throttle;
    if (mode === 'none' || mode === '0' || mode === 0) {
      this.#binding.set(cloneSettingValue(value), { source: 'ui' });
      return;
    }
    if (!this.#pendingWrite || this.#pendingMode !== mode) {
      this.#pendingWrite?.flush();
      const write = (next) => {
        if (this.bound) this.#binding.set(cloneSettingValue(next), { source: 'ui' });
      };
      const delay = Number(mode);
      this.#pendingWrite = Number.isFinite(delay) && delay > 0 ? debounce(write, delay) : frameThrottle(write);
      this.#pendingMode = mode;
    }
    this.#pendingWrite(value);
  }

  #cancelWrite() {
    this.#pendingWrite?.cancel();
  }

  #flushWrite() {
    this.#pendingWrite?.flush();
  }

  async #awaitStore(result, previous) {
    this.#awaiting += 1;
    this.#syncBusy();
    try {
      await result;
    } catch (error) {
      this.#awaiting -= 1;
      this.#syncBusy();
      if (this.bound) {
        // The store that refused the change may refuse the way back as well. The failure that is reported is the
        // first one: this one is not left as an unhandled rejection, and the control shows what the store holds.
        const back = this.#binding.set(cloneSettingValue(previous), { source: 'ui', reason: 'rollback' });
        if (typeof back?.then === 'function') back.catch(() => {});
        this.#syncFromStore();
      } else {
        setInternal(this, 'value', previous);
      }
      throw error;
    }
    this.#awaiting -= 1;
    this.#syncBusy();
    if (this.bound) this.#syncFromStore();
  }

  #syncBusy() {
    setInternal(this, 'busy', this.#awaiting + this.#busyHolds > 0);
  }

  // The hint is the control's tooltip as well as its description.
  #attachHint() {
    this.#releaseHint?.();
    this.#releaseHint = null;
    if (!this.isConnected || this.embedded || !this.hintText) return;
    this.#releaseHint = this.context('tooltips')?.attach(this.hintTarget ?? this, { text: () => this.hintText, kind: 'hint' }) ?? null;
  }
}
