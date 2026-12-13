/**
 * What changed in a Helios instance, told as the reasons a view is drawn
 * again for. However many views follow an instance, the instance and its
 * network have one set of listeners.
 *
 * Specification: docs/ui/spec/11_views_project_and_data.md, section 1, "What causes a redraw".
 */

/**
 * The reasons an instance gives:
 *
 * - `network`: another network is shown (`network:replaced`).
 * - `attributes`: an attribute was defined or removed. An attribute whose
 *   name starts with an underscore is the engine's own and is not told.
 * - `topology`: nodes or edges were added or removed.
 * - `selection`: the selection changed.
 * - `dimension`: the scene changed between two and three dimensions.
 * - `editing`: editing was turned on or off.
 *
 * `capabilities` and `document` are reasons too; they come from the scope,
 * not from the instance.
 *
 * @public
 */
export const INSTANCE_REASONS = Object.freeze(['network', 'attributes', 'topology', 'selection', 'dimension', 'editing']);

// The events of the instance, and the reason each gives.
const INSTANCE_EVENTS = Object.freeze({
  'selection:changed': 'selection',
  'mode:changed': 'dimension',
  'editing:changed': 'editing',
});

// The events of the network, and the reason each gives.
const NETWORK_EVENTS = Object.freeze({
  'attribute:defined': 'attributes',
  'attribute:removed': 'attributes',
  'topology:changed': 'topology',
});

const hubs = new WeakMap();

// What an event tells: its `detail`, or the event itself when an emitter gives the detail directly.
const detailOf = (event) => (event && typeof event === 'object' && 'detail' in event ? event.detail ?? undefined : event ?? undefined);

const listens = (helios) => typeof helios?.on === 'function' || typeof helios?.addEventListener === 'function';

// The listeners of one instance. It listens to the instance while it has a listener, and not before or after.
class ReasonHub {
  #helios;
  #listeners = new Set();
  #stops = [];
  #networkStops = [];

  constructor(helios) {
    this.#helios = helios;
  }

  add(listener) {
    if (!this.#listeners.size) this.#start();
    this.#listeners.add(listener);
    return () => {
      if (!this.#listeners.delete(listener)) return;
      if (!this.#listeners.size) this.#stop();
    };
  }

  #start() {
    const helios = this.#helios;
    // The instance has `on`, which returns what ends the listening. An event target that stands in for it has not.
    const on = (type, handler) => {
      if (typeof helios.on !== 'function') {
        helios.addEventListener(type, handler);
        this.#stops.push(() => helios.removeEventListener(type, handler));
        return;
      }
      const stop = helios.on(type, handler);
      this.#stops.push(typeof stop === 'function' ? stop : () => helios.off?.(type, handler));
    };
    on('network:replaced', (event) => {
      // Another network has its own events.
      this.#followNetwork();
      this.#tell('network', detailOf(event));
    });
    for (const [type, reason] of Object.entries(INSTANCE_EVENTS)) on(type, (event) => this.#tell(reason, detailOf(event)));
    this.#followNetwork();
  }

  #stop() {
    for (const stop of this.#stops) stop();
    this.#stops = [];
    this.#unfollowNetwork();
  }

  #followNetwork() {
    this.#unfollowNetwork();
    const network = this.#helios.network ?? null;
    if (typeof network?.on !== 'function') return;
    for (const [type, reason] of Object.entries(NETWORK_EVENTS)) {
      const stop = network.on(type, (event) => {
        const detail = detailOf(event);
        // An attribute the engine keeps for itself changes nothing a view lists.
        if (reason === 'attributes' && typeof detail?.name === 'string' && detail.name.startsWith('_')) return;
        this.#tell(reason, detail);
      });
      if (typeof stop === 'function') this.#networkStops.push(stop);
    }
  }

  #unfollowNetwork() {
    for (const stop of this.#networkStops) stop();
    this.#networkStops = [];
  }

  #tell(reason, detail) {
    for (const listener of [...this.#listeners]) listener(reason, detail);
  }
}

/**
 * Calls `listener(reason, detail)` when something a view may show has
 * changed in a Helios instance: one of `INSTANCE_REASONS`, with the detail
 * of the event that told it. A view does this by itself and passes the
 * reason to its `refresh(reason, detail)`; a component of a host that
 * follows the network uses it the same way.
 *
 * The instance is listened to once, whatever the number of calls, and only
 * while a listener is following.
 *
 * @public
 * @param {object | null | undefined} helios - A Helios instance, or an event target that dispatches its events. Without one nothing is followed.
 * @param {(reason: string, detail?: unknown) => void} listener - Called once per event, in the order of the calls to `followReasons`.
 * @param {AbortSignal} [signal] - Ends the following when it aborts. With a signal that has aborted nothing is followed.
 * @returns {() => void} Ends the following. Calling it again does nothing.
 * @example
 * const stop = followReasons(helios, (reason) => {
 *   if (reason === 'network' || reason === 'attributes') listAttributes();
 * });
 */
export function followReasons(helios, listener, signal) {
  if (!listens(helios) || typeof listener !== 'function' || signal?.aborted) return () => {};
  let hub = hubs.get(helios);
  if (!hub) {
    hub = new ReasonHub(helios);
    hubs.set(helios, hub);
  }
  const stop = hub.add(listener);
  signal?.addEventListener('abort', stop, { once: true });
  return stop;
}
