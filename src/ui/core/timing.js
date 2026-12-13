/**
 * Timing helpers: one write per frame, throttling by rate and debouncing.
 */

export const DEFAULT_UI_SLIDER_FPS = 30;

function resolveFpsThrottleOptions(fps, options) {
  if (fps && typeof fps === 'object') {
    return { fps: fps.fps ?? fps.maxFps ?? DEFAULT_UI_SLIDER_FPS, scheduler: fps.scheduler ?? null };
  }
  return { fps, scheduler: options?.scheduler ?? null };
}

function nowMs(scheduler = null) {
  if (typeof scheduler?.now === 'function') return scheduler.now();
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') return performance.now();
  return Date.now();
}

/**
 * Limit how often a control calls its handler while retaining the latest pending arguments.
 * @public
 * @apiSection Interface
 * @template {any[]} Args
 * @param {(...args: Args) => void} callback - Handler to throttle.
 * @param {number|{fps?: number, maxFps?: number, scheduler?: object}} [fps] - Maximum updates per second or scheduling options. Zero disables throttling.
 * @param {{scheduler?: object}} [options] - Scheduling options when fps is a number.
 * @returns {((...args: Args) => void) & {flush: () => void, cancel: () => void}} Flush invokes the pending handler immediately. Cancel discards it.
 */
export function createFpsThrottle(callback, fps = DEFAULT_UI_SLIDER_FPS, options = {}) {
  const resolved = resolveFpsThrottleOptions(fps, options);
  const scheduler = resolved.scheduler ?? null;
  const safeCallback = typeof callback === 'function' ? callback : () => {};
  const numericFps = Number(resolved.fps);
  const intervalMs = Number.isFinite(numericFps) && numericFps > 0 ? 1000 / numericFps : 0;

  let timeoutId = null;
  let lastInvokeTime = -Infinity;
  let pendingArgs = null;
  let pendingThis = null;

  const clearScheduled = () => {
    if (timeoutId == null) return;
    if (typeof scheduler?.clearScheduledTimeout === 'function') scheduler.clearScheduledTimeout(timeoutId);
    else globalThis.clearTimeout(timeoutId);
    timeoutId = null;
  };

  const invokePending = () => {
    if (!pendingArgs) return;
    const args = pendingArgs;
    const context = pendingThis;
    pendingArgs = null;
    pendingThis = null;
    lastInvokeTime = nowMs(scheduler);
    safeCallback.apply(context, args);
  };

  const schedulePending = () => {
    if (timeoutId != null || !pendingArgs || intervalMs <= 0) return;
    const remainingMs = Math.max(0, intervalMs - (nowMs(scheduler) - lastInvokeTime));
    const invokeLater = () => {
      timeoutId = null;
      invokePending();
      if (pendingArgs) schedulePending();
    };
    timeoutId = typeof scheduler?.scheduleTimeout === 'function'
      ? scheduler.scheduleTimeout(invokeLater, remainingMs)
      : globalThis.setTimeout(invokeLater, remainingMs);
  };

  function throttled(...args) {
    pendingArgs = args;
    pendingThis = this;
    if (intervalMs <= 0) {
      clearScheduled();
      invokePending();
      return;
    }
    if (timeoutId == null && (nowMs(scheduler) - lastInvokeTime) >= intervalMs) {
      invokePending();
      return;
    }
    schedulePending();
  }

  throttled.flush = () => {
    clearScheduled();
    invokePending();
  };

  throttled.cancel = () => {
    clearScheduled();
    pendingArgs = null;
    pendingThis = null;
  };

  return throttled;
}

function requestFrame(callback) {
  if (typeof globalThis.requestAnimationFrame === 'function') return { id: globalThis.requestAnimationFrame(callback), frame: true };
  return { id: globalThis.setTimeout(() => callback(nowMs()), 16), frame: false };
}

function cancelFrame(handle) {
  if (!handle) return;
  if (handle.frame) globalThis.cancelAnimationFrame?.(handle.id);
  else globalThis.clearTimeout(handle.id);
}

/**
 * Calls `callback` at most once per animation frame, with the latest arguments.
 * @template {any[]} Args
 * @param {(...args: Args) => void} callback
 * @returns {((...args: Args) => void) & { flush: () => void, cancel: () => void, pending: () => boolean }}
 */
export function frameThrottle(callback) {
  let handle = null;
  let pending = null;
  const run = () => {
    handle = null;
    if (!pending) return;
    const args = pending;
    pending = null;
    callback(...args);
  };
  const throttled = (...args) => {
    pending = args;
    handle ??= requestFrame(run);
  };
  throttled.flush = () => {
    cancelFrame(handle);
    run();
  };
  throttled.cancel = () => {
    cancelFrame(handle);
    handle = null;
    pending = null;
  };
  throttled.pending = () => pending !== null;
  return throttled;
}

/**
 * Calls `callback` once, `delay` milliseconds after the last call.
 * @template {any[]} Args
 * @param {(...args: Args) => void} callback
 * @param {number} delay
 * @returns {((...args: Args) => void) & { flush: () => void, cancel: () => void }}
 */
export function debounce(callback, delay) {
  let timer = null;
  let pending = null;
  const run = () => {
    timer = null;
    if (!pending) return;
    const args = pending;
    pending = null;
    callback(...args);
  };
  const debounced = (...args) => {
    pending = args;
    if (timer != null) globalThis.clearTimeout(timer);
    timer = globalThis.setTimeout(run, delay);
  };
  debounced.flush = () => {
    if (timer != null) globalThis.clearTimeout(timer);
    run();
  };
  debounced.cancel = () => {
    if (timer != null) globalThis.clearTimeout(timer);
    timer = null;
    pending = null;
  };
  return debounced;
}

/**
 * Calls `callback` once `delayMs` after the first of a burst of calls, with
 * the arguments of the last one: at most once per `delayMs`, and always
 * after the last call. Moved from the 0.12 camera panel.
 * @public
 * @template {any[]} Args
 * @param {(...args: Args) => void} callback
 * @param {number} [delayMs=0]
 * @param {{ scheduler?: { scheduleTimeout?: Function, clearScheduledTimeout?: Function } | null }} [options] - A timer scheduler, in place of `setTimeout`.
 * @returns {((...args: Args) => void) & { flush: () => void, cancel: () => void }} `flush()` calls the pending call now; `cancel()` drops it.
 * @example
 * const sync = createTrailingThrottle((event) => show(event.distance), 240);
 */
export function createTrailingThrottle(callback, delayMs = 0, options = {}) {
  const scheduler = options.scheduler ?? null;
  let timerId = null;
  let lastArgs = null;
  let lastThis = null;

  const invoke = () => {
    timerId = null;
    if (!lastArgs) return;
    const args = lastArgs;
    const context = lastThis;
    lastArgs = null;
    lastThis = null;
    callback.apply(context, args);
  };

  const throttled = function throttled(...args) {
    lastArgs = args;
    lastThis = this;
    if (timerId != null) return;
    timerId = typeof scheduler?.scheduleTimeout === 'function'
      ? scheduler.scheduleTimeout(invoke, delayMs)
      : setTimeout(invoke, Math.max(0, delayMs));
  };

  throttled.flush = () => {
    if (timerId != null) {
      if (typeof scheduler?.clearScheduledTimeout === 'function') scheduler.clearScheduledTimeout(timerId);
      else clearTimeout(timerId);
      timerId = null;
    }
    invoke();
  };

  throttled.cancel = () => {
    if (timerId != null) {
      if (typeof scheduler?.clearScheduledTimeout === 'function') scheduler.clearScheduledTimeout(timerId);
      else clearTimeout(timerId);
      timerId = null;
    }
    lastArgs = null;
    lastThis = null;
  };

  return throttled;
}

/**
 * Resolves on the next animation frame.
 * @returns {Promise<number>}
 */
export function nextFrame() {
  return new Promise((resolve) => { requestFrame(resolve); });
}
