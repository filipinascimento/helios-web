/**
 * Pointer sessions: one helper for every drag in the library (moving and
 * resizing windows, resizing docks, the sheet grip, mapping cables).
 *
 * Specification: docs/ui/spec/01_architecture.md, section 10.
 */

function scopeOf(element) {
  return element.closest?.('.helios-ui, [data-helios-theme]') ?? element.ownerDocument?.documentElement ?? null;
}

/**
 * Turns presses on `handle` into drag sessions.
 *
 * A session starts when the primary button is pressed and the pointer then
 * moves `threshold` pixels, so a press without movement stays a click. `move`
 * is called at most once per animation frame with the latest position, and
 * once more at a release when the pointer moved since the last call: the last
 * `move` before `end` has the position of the release. `end`
 * is called exactly once after `start`: on release, on `pointercancel`, when
 * Escape is pressed or when the host is disconnected (the last two with
 * `cancelled: true`).
 *
 * @param {{ signal?: AbortSignal } | Element | null} host - The component that owns the drag. Its `signal` ends the helper.
 * @param {Element} handle - The element that is pressed.
 * @param {object} options
 * @param {number} [options.threshold=4] - Pixels of movement before the drag starts.
 * @param {boolean | ((event: PointerEvent) => boolean)} [options.immediate=false] - Start the session at the press, with no threshold: for a track whose thumb jumps to the pointer. A function decides per press.
 * @param {string} [options.touchAction] - A `touch-action` value for the handle. Pass `'none'` to take over touch gestures.
 * @param {(info: { x: number, y: number, event: PointerEvent, target: EventTarget | null }) => boolean | void} [options.start] - Return `false` to refuse the drag. `target` is what was pressed, as the handle saw it at the press: read it rather than `event.target`, which the browser clears once the press was dispatched when the handle is in a shadow root (an interface made with `isolate: true`).
 * @param {(info: { x: number, y: number, dx: number, dy: number, event: PointerEvent }) => void} [options.move]
 * @param {(info: { x: number, y: number, dx: number, dy: number, cancelled: boolean, reason: 'release' | 'cancel' | 'escape' | 'blur' | 'abort' }) => void} [options.end] - `reason` tells a release from a `pointercancel` (the system took the gesture), Escape, the window losing focus and the owner going away.
 * @param {AbortSignal} [options.signal] - Used in place of `host.signal`.
 * @returns {() => void} Removes the helper, ending a session in progress.
 */
export function dragSession(host, handle, { threshold = 4, immediate = false, touchAction, start, move, end, signal } = {}) {
  const outer = signal ?? host?.signal ?? null;
  const view = handle.ownerDocument.defaultView;
  const abort = new AbortController();
  let session = null;

  if (touchAction) handle.style.touchAction = touchAction;

  // Tells `move` the latest position, and remembers that it was told.
  const deliver = (current) => {
    current.mx = current.x;
    current.my = current.y;
    move?.({ x: current.x, y: current.y, dx: current.x - current.x0, dy: current.y - current.y0, event: current.event });
  };

  const finish = (cancelled, event, reason) => {
    const current = session;
    if (!current) return;
    session = null;
    current.listeners.abort();
    if (current.frame != null) view.cancelAnimationFrame(current.frame);
    if (!current.started) return;
    try {
      handle.releasePointerCapture?.(current.id);
    } catch { /* the pointer is already gone */ }
    current.scope?.removeAttribute('data-dragging');
    if (!cancelled && event) {
      current.x = event.clientX;
      current.y = event.clientY;
    }
    // The click that follows a drag is not a click on the handle.
    const swallowClick = () => {
      const swallow = (click) => { click.stopPropagation(); click.preventDefault(); };
      view.addEventListener('click', swallow, { capture: true, once: true });
      view.setTimeout(() => view.removeEventListener('click', swallow, { capture: true }), 0);
    };
    if (!cancelled) {
      swallowClick();
    } else if (reason === 'escape') {
      // The button is still down. The click its release makes is not one either: some browsers send it to the handle.
      const released = new AbortController();
      const onRelease = (up) => {
        if (up.pointerId !== current.id) return;
        released.abort();
        if (up.type === 'pointerup') swallowClick();
      };
      view.addEventListener('pointerup', onRelease, { capture: true, signal: released.signal });
      view.addEventListener('pointercancel', onRelease, { capture: true, signal: released.signal });
    }
    // The moves since the last frame were not passed on, and the release may be past them: a drag that follows the
    // pointer through `move` ends where the pointer was released, not where the last frame drew it.
    if (!cancelled && (current.x !== current.mx || current.y !== current.my)) {
      if (event) current.event = event;
      deliver(current);
    }
    end?.({ x: current.x, y: current.y, dx: current.x - current.x0, dy: current.y - current.y0, cancelled, reason });
  };

  const begin = (current) => {
    if (start?.({ x: current.x0, y: current.y0, event: current.downEvent, target: current.downTarget }) === false) {
      session = null;
      current.listeners.abort();
      return false;
    }
    current.started = true;
    current.scope = scopeOf(handle);
    current.scope?.setAttribute('data-dragging', '');
    try {
      handle.setPointerCapture?.(current.id);
    } catch { /* a synthetic pointer cannot be captured */ }
    return true;
  };

  const onMove = (event) => {
    const current = session;
    if (!current || event.pointerId !== current.id) return;
    current.x = event.clientX;
    current.y = event.clientY;
    current.event = event;
    if (!current.started) {
      if (Math.hypot(current.x - current.x0, current.y - current.y0) < threshold) return;
      if (!begin(current)) return;
    }
    event.preventDefault();
    current.frame ??= view.requestAnimationFrame(() => {
      current.frame = null;
      if (session !== current) return;
      deliver(current);
    });
  };

  const onDown = (event) => {
    if (session || event.button !== 0 || event.isPrimary === false) return;
    const listeners = new AbortController();
    session = {
      id: event.pointerId,
      x0: event.clientX,
      y0: event.clientY,
      x: event.clientX,
      y: event.clientY,
      // The position `move` was last told.
      mx: event.clientX,
      my: event.clientY,
      started: false,
      frame: null,
      scope: null,
      event,
      downEvent: event,
      // Kept now: the target of an event in a shadow root is cleared when its dispatch ends, before a drag starts.
      downTarget: event.target,
      listeners,
    };
    const options = { capture: true, signal: listeners.signal };
    view.addEventListener('pointermove', onMove, { ...options, passive: false });
    view.addEventListener('pointerup', (up) => { if (up.pointerId === session?.id) finish(false, up, 'release'); }, options);
    view.addEventListener('pointercancel', (cancel) => { if (cancel.pointerId === session?.id) finish(true, cancel, 'cancel'); }, options);
    view.addEventListener('keydown', (key) => {
      if (key.key !== 'Escape' || !session?.started) return;
      key.preventDefault();
      key.stopPropagation();
      finish(true, null, 'escape');
    }, options);
    view.addEventListener('blur', () => finish(true, null, 'blur'), { signal: listeners.signal });
    if (typeof immediate === 'function' ? immediate(event) : immediate) begin(session);
  };

  handle.addEventListener('pointerdown', onDown, { signal: abort.signal });
  const stop = () => {
    finish(true, null, 'abort');
    abort.abort();
  };
  outer?.addEventListener('abort', stop, { once: true, signal: abort.signal });
  if (outer?.aborted) stop();
  return stop;
}
