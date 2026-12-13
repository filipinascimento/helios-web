/**
 * When a figure preview samples the scene: on demand, with the interaction
 * deadline taking priority over the layout cadence, including when an earlier
 * capture is still decoding. Logic only; moved from the 0.12 controls.
 */

/**
 * Creates the schedule of a figure preview.
 *
 * The preview captures when it is visible and something changed: at least
 * 1 second after the last capture (5 seconds while a layout runs), and 250 ms
 * after the last input. A capture in progress is never interrupted; one that
 * is no longer wanted learns it from `isCurrent()`.
 *
 * @public
 * @param {object} hooks
 * @param {() => number} hooks.now - The time, in milliseconds.
 * @param {(callback: () => void, delay: number) => unknown} hooks.schedule - Starts a timer; returns its handle.
 * @param {(handle: unknown) => void} hooks.cancel - Stops a timer.
 * @param {() => boolean} hooks.layoutRunning - Whether a layout is running.
 * @param {(isCurrent: () => boolean, force: boolean) => Promise<void> | void} hooks.capture - Captures; `isCurrent()` turns false when the result is no longer wanted, `force` asks for a fresh render.
 * @returns {{
 *   invalidate: () => void,
 *   setVisible: (visible: boolean) => void,
 *   input: () => void,
 *   hold: (id: unknown) => void,
 *   release: (id: unknown) => void,
 *   releaseAll: () => void,
 *   layoutStopped: () => void,
 * }} `invalidate()` marks the scene changed; `setVisible()` starts or stops the previews; `input()` reports a user change;
 * `hold(id)` and `release(id)` pause the captures while a control is held; `layoutStopped()` asks for a capture once the layout ends.
 * @example
 * const schedule = createFigurePreviewSchedule({ now: () => performance.now(), schedule: setTimeout, cancel: clearTimeout, layoutRunning: () => false, capture });
 * schedule.setVisible(true);
 */
export function createFigurePreviewSchedule({ now, schedule, cancel, layoutRunning, capture }) {
  const held = new Set();
  let visible = false;
  let dirty = false;
  let busy = false;
  let forceRefresh = false;
  let timer = null;
  let generation = 0;
  let quietUntil = 0;
  let lastCapture = -Infinity;

  const delay = () => Math.max(quietUntil, lastCapture + (layoutRunning() ? 5000 : 1000)) - now();
  const cancelTimer = () => {
    if (timer !== null) cancel(timer);
    timer = null;
  };
  function queue() {
    if (visible && dirty && !busy && !held.size && timer === null) {
      timer = schedule(run, Math.max(0, Math.ceil(delay())));
    }
  }
  async function run() {
    timer = null;
    if (!visible || !dirty || busy || held.size) return;
    if (delay() > 0) return queue();
    dirty = false;
    busy = true;
    lastCapture = now();
    const ticket = generation;
    const force = forceRefresh;
    forceRefresh = false;
    try {
      await capture(() => ticket === generation && visible, force);
    } finally {
      busy = false;
      queue();
    }
  }
  function input() {
    if (!visible) return;
    // Move a pending layout refresh forward after the gesture settles. While
    // inputs keep arriving, the same timer rechecks the quiet deadline.
    if (lastCapture !== -Infinity) cancelTimer();
    generation++;
    forceRefresh = true;
    dirty = true;
    lastCapture = -Infinity;
    quietUntil = now() + 250;
    queue();
  }
  return {
    invalidate() { dirty = true; queue(); },
    setVisible(next) {
      if (visible === next) return;
      visible = next;
      generation++;
      cancelTimer();
      dirty = next;
      forceRefresh = next;
      lastCapture = -Infinity;
      queue();
    },
    input,
    hold(id) { held.add(id); input(); },
    release(id) { if (held.delete(id)) input(); },
    releaseAll() { if (held.size) { held.clear(); input(); } },
    layoutStopped() {
      forceRefresh = true;
      lastCapture = -Infinity;
      dirty = true;
      cancelTimer();
      queue();
    },
  };
}
