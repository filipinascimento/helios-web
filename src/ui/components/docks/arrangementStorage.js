/**
 * Keeps an arrangement in a settings key, so that sessions and portable
 * files carry it.
 *
 * Specification: docs/ui/spec/07_docks_and_arrangement.md, section 2, rule 5,
 * and docs/ui/spec/01_architecture.md, section 7.4.
 */

/** The settings key the arrangement of a workspace is kept in. */
export const ARRANGEMENT_KEY = 'ui.arrangement';

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

/**
 * Binds an arrangement model to a settings key, both ways.
 *
 * The stored arrangement is restored at once. After a change of the model its
 * snapshot is written, at most once per `schedule`, and not while a gesture
 * holds the model: a drag is stored once, when it ends, and a drag that was
 * cancelled is not stored at all. A value that arrives in the key from
 * elsewhere (a session that was loaded) is restored into the model.
 *
 * @public
 * @param {import('./ArrangementModel.js').ArrangementModel} model
 * @param {{ entry(key: string): object | null | undefined, register(key: string, entry: object): unknown, get(key: string): unknown, set(key: string, value: unknown, options?: object): void, subscribe(key: string, callback: (change: { value: unknown }) => void): () => void }} settings - A settings store.
 * @param {object} [options]
 * @param {string} [options.key='ui.arrangement']
 * @param {(run: () => void) => void} [options.schedule] - Runs a function later: a workspace gives the next animation frame. Default: a microtask.
 * @param {() => void} [options.empty] - Called when the key holds no arrangement: at the start, and when a value from elsewhere is empty. A workspace applies the arrangement of its preset.
 * @returns {{ flush(): void, release(): void }} `flush()` writes now what waits to be written; `release()` ends the binding.
 * @example
 * const binding = storeArrangement(arrangement, settings, { schedule: (run) => requestAnimationFrame(run) });
 * // ... when the workspace goes away
 * binding.release();
 */
export function storeArrangement(model, settings, { key = ARRANGEMENT_KEY, schedule = queueMicrotask, empty = null } = {}) {
  if (!settings.entry(key)) {
    settings.register(key, { type: 'object', default: null, scope: 'workspace', description: 'Where the panels of the workspace are.' });
  }
  let written = '';      // the text of the value the key holds, as far as this binding knows
  let waiting = false;
  let released = false;

  const read = (value) => {
    written = JSON.stringify(value ?? null);
    if (isRecord(value)) model.restore(value);
    else empty?.();
  };

  const write = () => {
    waiting = false;
    if (released || model.held) return;
    const snapshot = model.snapshot();
    const text = JSON.stringify(snapshot);
    if (text === written) return;
    written = text;
    settings.set(key, snapshot, { source: 'ui' });
  };

  const stopSettings = settings.subscribe(key, (change) => {
    // What this binding wrote itself comes back here too.
    if (released || JSON.stringify(change.value ?? null) === written) return;
    read(change.value);
  });
  read(settings.get(key));
  const stopModel = model.subscribe(() => {
    if (waiting || model.held) return;
    waiting = true;
    schedule(write);
  });

  return {
    flush: write,
    release() {
      released = true;
      stopModel();
      stopSettings();
    },
  };
}
