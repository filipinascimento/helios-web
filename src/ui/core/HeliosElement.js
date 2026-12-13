/**
 * `HeliosElement`: the abstract root of every component of the library.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 2.
 */
import { adoptStyles } from './styles.js';
import { collectProperties, installAccessors, attributeToProperty, propertyToAttribute } from './properties.js';
import { defineElement, definedTagOf } from './define.js';
import { requestContext } from './context.js';
import { nextUid } from './ids.js';
import { resolveString } from './strings.js';

// Source files are imported by Node for unit tests, where HTMLElement does not exist.
const Base = globalThis.HTMLElement ?? class {};

/**
 * The abstract root of every Helios UI component.
 *
 * A subclass declares `static tag`, `static styles` and `static properties`,
 * builds its DOM once in `render()` and patches it in `update(changed)`.
 *
 * @public
 * @abstract
 * @example
 * class LabBadge extends HeliosElement {
 *   static tag = 'lab-badge';
 *   static properties = { count: { type: Number, default: 0 } };
 *   render() { this.label = this.el('span', { part: 'label' }); this.append(this.label); }
 *   update() { this.label.textContent = String(this.count); }
 * }
 * LabBadge.define();
 */
export class HeliosElement extends Base {
  /** Marks a class that cannot be constructed. A concrete subclass is not affected. */
  static abstract = true;

  /** The tag name. Required on every concrete class. @type {string | null} */
  static tag = null;

  /** Style sheets made with `css`. A subclass's sheets are adopted after its parent's. @type {import('./styles.js').StyleHolder | import('./styles.js').StyleHolder[]} */
  static styles = [];

  /** Property declarations, merged with the parent's. */
  static properties = {};

  static get observedAttributes() {
    return [...collectProperties(this).values()].map((property) => property.attribute).filter(Boolean);
  }

  /**
   * Registers the class as a custom element.
   * @param {CustomElementRegistry} [registry]
   * @returns {string} The tag that was used.
   */
  static define(registry) {
    return defineElement(this, registry);
  }

  #rendered = false;
  #pending = null;
  #changed = new Map();
  #abort = null;
  #uid = null;
  #contexts = new Map();

  constructor() {
    super();
    if (Object.hasOwn(new.target, 'abstract') && new.target.abstract) {
      throw new TypeError(`${new.target.name} is abstract and cannot be constructed.`);
    }
    installAccessors(this);
  }

  connectedCallback() {
    this.#abort = new AbortController();
    adoptStyles(this.getRootNode(), this.constructor);   // again after a move to another root
    this.prepare();
    this.connected();
    this.requestUpdate();
  }

  /**
   * Builds the element's inner DOM now, if it was not built yet. It is built
   * when the element is first attached; a container calls this earlier, so
   * that content can be placed inside it while it is still detached.
   * `render()` runs once either way.
   */
  prepare() {
    if (this.#rendered) return;
    // The host carries its tag as a class, and the tag of every component it
    // extends: the rules of the parent apply to a subclass.
    for (let Class = this.constructor; typeof Class === 'function' && Class !== HTMLElement; Class = Object.getPrototypeOf(Class)) {
      if (Object.hasOwn(Class, 'tag') && Class.tag) this.classList.add(Class.tag);
    }
    this.render();
    this.#rendered = true;
    for (const name of collectProperties(this.constructor).keys()) {
      if (!this.#changed.has(name)) this.#changed.set(name, undefined);
    }
  }

  /**
   * Where the element's content goes: the element itself, or, for a container
   * that draws parts of its own around its content (a group with a heading),
   * the part that holds the content. `el(Container, props, ...children)`
   * appends there.
   * @returns {Element}
   */
  get contentRoot() {
    return this;
  }

  disconnectedCallback() {
    this.#abort?.abort();
    this.#abort = null;
    for (const record of this.#contexts.values()) record.release();
    this.#contexts.clear();
    this.disconnected();
  }

  attributeChangedCallback(attribute, previous, value) {
    if (previous !== value) attributeToProperty(this, attribute, value);
  }

  /** An `AbortSignal` that aborts when the element is disconnected. @returns {AbortSignal} */
  get signal() { return this.#abort?.signal ?? AbortSignal.abort(); }

  /** A promise for the pending update. @returns {Promise<void>} */
  get updateComplete() { return this.#pending ?? Promise.resolve(); }

  /** Whether `render()` has run. @returns {boolean} */
  get rendered() { return this.#rendered; }

  /**
   * Schedules `update`. Several requests in one task cause one update.
   * @param {string} [name] - The property that changed.
   * @param {unknown} [previous] - Its previous value.
   * @returns {Promise<void>} Resolves after the update ran.
   */
  requestUpdate(name, previous) {
    if (name !== undefined && !this.#changed.has(name)) this.#changed.set(name, previous);
    if (!this.#rendered || !this.isConnected) return Promise.resolve();
    this.#pending ??= Promise.resolve().then(() => {
      const changed = this.#changed;
      this.#changed = new Map();
      this.#pending = null;
      if (!this.isConnected) {
        for (const [key, value] of changed) if (!this.#changed.has(key)) this.#changed.set(key, value);
        return;
      }
      this.update(changed);
      for (const key of changed.keys()) propertyToAttribute(this, key);
    });
    return this.#pending;
  }

  /**
   * `addEventListener` that is removed when the element is disconnected.
   * @param {EventTarget} target
   * @param {string} type
   * @param {(event: any) => void} handler
   * @param {AddEventListenerOptions} [options]
   */
  listen(target, type, handler, options = {}) {
    target.addEventListener(type, handler, { ...options, signal: this.signal });
  }

  /**
   * Dispatches a bubbling, composed `CustomEvent`.
   * @param {string} type
   * @param {object} [detail]
   * @param {{ cancelable?: boolean }} [options]
   * @returns {boolean} `false` when a cancellable event was cancelled.
   */
  emit(type, detail = {}, { cancelable = false } = {}) {
    return this.dispatchEvent(new CustomEvent(type, { detail, bubbles: true, composed: true, cancelable }));
  }

  /**
   * The value the nearest provider gives for a context key. The value is
   * cached while the element is attached, and `contextChanged` is called when
   * it changes.
   * @param {string} key
   * @returns {any}
   */
  context(key) {
    let record = this.#contexts.get(key);
    if (!record) {
      if (!this.isConnected) return requestContextOnce(this, key);
      record = requestContext(this, key, (value, previous) => this.contextChanged(key, value, previous));
      this.#contexts.set(key, record);
    }
    return record.value;
  }

  /**
   * The text of a string key.
   * @param {string} key
   * @param {Record<string, unknown>} [params]
   * @returns {string}
   */
  t(key, params) {
    return resolveString(this.context('strings'), key, params);
  }

  /**
   * An id unique to this element, for label references.
   * @param {string} [suffix]
   * @returns {string}
   */
  uid(suffix = '') {
    this.#uid ??= nextUid();
    return suffix ? `${this.#uid}-${suffix}` : this.#uid;
  }

  /**
   * Creates an element in this element's document.
   * @param {string | Function} tag - A tag name, or a Helios component class (which is defined if it was not).
   * @param {Record<string, unknown> | null} [props] - `class`, `text`, `dataset`, `style`, `attrs`, `on`, `role`, `aria-*` and element properties.
   * @param {...(Node | string | null | undefined | false)} children
   * @returns {any}
   */
  el(tag, props = null, ...children) {
    return createElement(this.ownerDocument, tag, props, children);
  }

  /** Builds the DOM. Runs once, the first time the element is connected. */
  render() {}

  /**
   * Patches the DOM after properties changed.
   * @param {Map<string, unknown>} changed - Property name to its previous value.
   */
  // eslint-disable-next-line no-unused-vars
  update(changed) {}

  /** Runs each time the element is attached, after `render()`. */
  connected() {}

  /** Runs each time the element is detached. */
  disconnected() {}

  /**
   * Called when a context value this element asked for changes.
   * @param {string} key
   * @param {unknown} value
   * @param {unknown} previous
   */
  // eslint-disable-next-line no-unused-vars
  contextChanged(key, value, previous) {}
}

function requestContextOnce(element, key) {
  const record = requestContext(element, key);
  const value = record.value;
  record.release();
  return value;
}

/**
 * Creates an element. `tag` is a tag name or a Helios component class.
 * @param {Document} doc
 * @param {string | Function} tag
 * @param {Record<string, unknown> | null} [props]
 * @param {Array<Node | string | null | undefined | false>} [children]
 * @returns {any}
 */
export function createElement(doc, tag, props = null, children = []) {
  let element;
  if (typeof tag === 'function') {
    const name = definedTagOf(tag) ?? defineElement(tag, doc.defaultView?.customElements ?? globalThis.customElements);
    element = doc.createElement(name);
  } else {
    element = doc.createElement(tag);
  }
  for (const [name, value] of Object.entries(props ?? {})) {
    if (value === undefined) continue;
    switch (name) {
      case 'class': if (value) element.className = String(value); break;
      case 'text':
        // A component that declares a `text` property takes it as that property.
        if (typeof tag === 'function' && 'text' in element) element.text = value;
        else element.textContent = value == null ? '' : String(value);
        break;
      case 'dataset': Object.assign(element.dataset, value); break;
      case 'style': Object.assign(element.style, value); break;
      case 'attrs':
        for (const [attribute, attributeValue] of Object.entries(value)) {
          if (attributeValue === false || attributeValue == null) element.removeAttribute(attribute);
          else element.setAttribute(attribute, attributeValue === true ? '' : String(attributeValue));
        }
        break;
      case 'on':
        for (const [type, handler] of Object.entries(value)) element.addEventListener(type, handler);
        break;
      default:
        if (name.startsWith('aria-') || name === 'role' || (name === 'for' && typeof value === 'string')) {
          if (value === false || value == null) element.removeAttribute(name);
          else element.setAttribute(name, String(value));
        } else {
          element[name] = value;
        }
    }
  }
  // A container holds its content in a part of its own.
  const target = element.contentRoot ?? element;
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    target.append(child);
  }
  return element;
}
