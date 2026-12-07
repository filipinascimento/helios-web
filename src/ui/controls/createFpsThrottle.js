export const DEFAULT_UI_SLIDER_FPS = 30;

function resolveFpsThrottleOptions(fps, options) {
  if (fps && typeof fps === 'object') {
    return {
      fps: fps.fps ?? fps.maxFps ?? DEFAULT_UI_SLIDER_FPS,
      scheduler: fps.scheduler ?? null,
    };
  }
  return {
    fps,
    scheduler: options?.scheduler ?? null,
  };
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
    if (typeof scheduler?.clearScheduledTimeout === 'function') {
      scheduler.clearScheduledTimeout(timeoutId);
    } else {
      globalThis.clearTimeout(timeoutId);
    }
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

export default createFpsThrottle;
