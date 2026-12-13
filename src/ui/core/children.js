/**
 * Tells an element when its own children change. One observer serves every
 * element of a window, so a panel of several hundred rows costs one observer.
 */

/** @type {WeakMap<Window, MutationObserver>} */
const observers = new WeakMap();
/** @type {WeakMap<Element, () => void>} */
const callbacks = new WeakMap();

function observerOf(view) {
  let observer = observers.get(view);
  if (!observer) {
    observer = new view.MutationObserver((records) => {
      const told = new Set();
      for (const record of records) {
        if (told.has(record.target)) continue;
        told.add(record.target);
        callbacks.get(record.target)?.();
      }
    });
    observers.set(view, observer);
  }
  return observer;
}

/**
 * Calls `callback` after children are added to or removed from `element`.
 * Several changes in one task give one call. Changes deeper in the tree are
 * not reported.
 * @param {Element} element
 * @param {() => void} callback
 * @returns {() => void} Stops the calls.
 */
export function watchChildren(element, callback) {
  const view = element.ownerDocument?.defaultView;
  if (!view?.MutationObserver) return () => {};
  callbacks.set(element, callback);
  observerOf(view).observe(element, { childList: true });
  return () => {
    // An observer cannot let go of one element; without a callback its records are ignored.
    if (callbacks.get(element) === callback) callbacks.delete(element);
  };
}
