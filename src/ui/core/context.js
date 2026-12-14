/**
 * Context: a component gets services from the nearest ancestor that provides
 * them, so that two workspaces can live on one page.
 *
 * Specification: docs/ui/spec/01_architecture.md, section 6.
 */
import { defaultThemeManager } from '../theme/Theme.js';
import { Capabilities } from './capabilities.js';
import { defaultRegistry } from './registry.js';
import { overlayForRoot } from './overlay.js';

/** The name of the event a consumer dispatches. */
export const CONTEXT_REQUEST = 'helios-context-request';

// What is possible where no scope says: no Helios instance, and files.
const noCapabilities = /* @__PURE__ */ new Capabilities();

const providers = new WeakMap();   // element to Map(key to { value, subscribers })
const consumers = new Map();       // key to Set(record), for records that are live

function fallbackFor(element, key) {
  switch (key) {
    case 'strings':
      return defaultRegistry.strings;
    case 'commands':
      return defaultRegistry.commands;
    case 'capabilities':
      return noCapabilities;
    case 'registry':
      return defaultRegistry;
    case 'theme':
      return defaultThemeManager(element.ownerDocument);
    case 'overlay':
      return overlayForRoot(element.getRootNode());
    case 'tooltips':
      return askOnce(element, 'overlay')?.tooltips;
    case 'dialogs':
      // The component registered as "dialog": its confirm, prompt and open take the asking element first.
      return askOnce(element, 'registry')?.components?.get('dialog');
    case 'menus':
      // The component registered as "menu": its open takes the anchor, the items and options.
      return askOnce(element, 'registry')?.components?.get('menu');
    case 'notices':
      // The service of the component registered as "notice", for the scope of the asking element.
      return askOnce(element, 'registry')?.components?.get('notice')?.layerServiceFor?.(element);
    default:
      return undefined;
  }
}

// The value of a key for an element, now, without following later changes.
function askOnce(element, key) {
  let answered = false;
  let value;
  const Event = element.ownerDocument?.defaultView?.CustomEvent ?? globalThis.CustomEvent;
  element.dispatchEvent(new Event(CONTEXT_REQUEST, {
    bubbles: true,
    composed: true,
    detail: { key, subscribe: false, callback(next) { answered = true; value = next; } },
  }));
  return answered ? value : fallbackFor(element, key);
}

/**
 * The value of a context key for any element, now, without following later
 * changes. An element that provides the key (a scope, a workspace) stands for
 * itself. For code that is given an element of a scope and is not a
 * component: `HeliosDialog.open(scope)`, the window manager of a scope.
 * @param {Element} element
 * @param {string} key
 * @returns {any} The value, the fallback of the key, or `undefined`.
 */
export function contextOf(element, key) {
  const own = providedValue(element, key);
  return own !== undefined ? own : askOnce(element, key);
}

function composedContains(ancestor, node) {
  let current = node;
  while (current) {
    if (current === ancestor) return true;
    current = current.parentNode ?? current.host ?? null;
  }
  return false;
}

function resolve(record) {
  let answered = false;
  let value;
  let unsubscribe = null;
  const Event = record.element.ownerDocument?.defaultView?.CustomEvent ?? globalThis.CustomEvent;
  record.element.dispatchEvent(new Event(CONTEXT_REQUEST, {
    bubbles: true,
    composed: true,
    detail: {
      key: record.key,
      subscribe: true,
      callback(next, stop) {
        if (!answered) {
          answered = true;
          value = next;
          unsubscribe = typeof stop === 'function' ? stop : null;
          return;
        }
        if (record.released) return;
        const previous = record.value;
        if (Object.is(previous, next)) return;
        record.value = next;
        record.onChange?.(next, previous);
      },
    },
  }));
  record.unsubscribe = unsubscribe;
  return answered ? value : fallbackFor(record.element, record.key);
}

/**
 * Asks the nearest provider for a context value and follows later changes.
 * @param {Element} element - The consumer.
 * @param {string} key
 * @param {(value: unknown, previous: unknown) => void} [onChange] - Called when the value changes, or when another provider takes over.
 * @returns {{ value: unknown, release(): void }}
 */
export function requestContext(element, key, onChange) {
  const record = { element, key, onChange, value: undefined, unsubscribe: null, released: false };
  record.value = resolve(record);
  let live = consumers.get(key);
  if (!live) {
    live = new Set();
    consumers.set(key, live);
  }
  live.add(record);
  return {
    get value() { return record.value; },
    release() {
      if (record.released) return;
      record.released = true;
      record.unsubscribe?.();
      live.delete(record);
      if (live.size === 0 && consumers.get(key) === live) consumers.delete(key);
    },
  };
}

// A provider that starts or stops providing a key changes who answers the
// consumers below it: each of them asks again.
function reresolve(element, key) {
  for (const record of [...(consumers.get(key) ?? [])]) {
    if (record.released || record.element === element || !composedContains(element, record.element)) continue;
    record.unsubscribe?.();
    const previous = record.value;
    record.value = resolve(record);
    if (!Object.is(previous, record.value)) record.onChange?.(record.value, previous);
  }
}

/**
 * Makes an element provide a context value to its descendants. Calling it
 * again with the same key replaces the value and notifies subscribers.
 * @param {Element} element
 * @param {string} key
 * @param {unknown} value
 * @returns {() => void} Stops providing the key.
 */
export function provide(element, key, value) {
  let table = providers.get(element);
  if (!table) {
    table = new Map();
    providers.set(element, table);
    element.addEventListener(CONTEXT_REQUEST, (event) => {
      const detail = event.detail;
      const entry = table.get(detail?.key);
      if (!entry || typeof detail.callback !== 'function') return;
      // A provider does not answer its own request: it asks its ancestors.
      if (event.composedPath()[0] === element) return;
      event.stopPropagation();
      if (detail.subscribe) {
        entry.subscribers.add(detail.callback);
        detail.callback(entry.value, () => entry.subscribers.delete(detail.callback));
      } else {
        detail.callback(entry.value);
      }
    });
  }
  const existing = table.get(key);
  if (existing) {
    if (!Object.is(existing.value, value)) {
      existing.value = value;
      for (const callback of [...existing.subscribers]) callback(value, () => existing.subscribers.delete(callback));
    }
  } else {
    table.set(key, { value, subscribers: new Set() });
    reresolve(element, key);
  }
  return () => unprovide(element, key);
}

/**
 * Stops an element from providing a key. Consumers below it ask again.
 * @param {Element} element
 * @param {string} key
 */
export function unprovide(element, key) {
  const table = providers.get(element);
  if (!table?.has(key)) return;
  table.delete(key);
  reresolve(element, key);
}

/**
 * The value an element provides for a key, or `undefined`.
 * @param {Element} element
 * @param {string} key
 * @returns {unknown}
 */
export function providedValue(element, key) {
  return providers.get(element)?.get(key)?.value;
}
