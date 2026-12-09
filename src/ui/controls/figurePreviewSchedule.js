// A preview samples the scene on demand. The interaction deadline takes priority
// over the layout cadence, including when an earlier capture is still decoding.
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
