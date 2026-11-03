// Diagnostic-only synchronous call attribution. Never imported by production.
export function attributeCpu(objects, { now = () => performance.now(), phase = () => 'initial' } = {}) {
  const restore = [], stack = [], totals = new Map(), roots = [];
  const started = now();
  let active = true;
  function invoke(fn, receiver, args, name) {
    if (!active) return fn.apply(receiver, args);
    const at = now(), parent = stack.at(-1);
    const frame = { name, root: parent?.root ?? name, phase: parent?.phase ?? phase(), childMs: 0 };
    stack.push(frame);
    try { return fn.apply(receiver, args); }
    finally {
      const inclusiveMs = now() - at;
      stack.pop();
      if (parent) parent.childMs += inclusiveMs;
      const exclusiveMs = Math.max(0, inclusiveMs - frame.childMs);
      const key = `${frame.phase}/${frame.root}/${name}`;
      const row = totals.get(key) ?? { phase: frame.phase, root: frame.root, name, calls: 0,
        inclusiveMs: 0, exclusiveMs: 0, maxInclusiveMs: 0 };
      row.calls++; row.inclusiveMs += inclusiveMs; row.exclusiveMs += exclusiveMs;
      row.maxInclusiveMs = Math.max(row.maxInclusiveMs, inclusiveMs);
      totals.set(key, row);
      if (!parent) roots.push({ at: at - started, phase: frame.phase, name, ms: inclusiveMs });
    }
  }
  for (const [prefix, object] of Object.entries(objects)) {
    if (!object) continue;
    const prototype = Object.getPrototypeOf(object);
    for (const key of Object.getOwnPropertyNames(prototype)) {
      if (key === 'constructor') continue;
      const own = Object.getOwnPropertyDescriptor(object, key);
      const descriptor = own ?? Object.getOwnPropertyDescriptor(prototype, key);
      if (descriptor.configurable === false) continue;
      if (typeof descriptor.value === 'function') {
        const original = descriptor.value;
        Object.defineProperty(object, key, { configurable: true, writable: true,
          value: function (...args) { return invoke(original, this, args, `${prefix}.${key}`); } });
      } else if (typeof descriptor.get === 'function') {
        const original = descriptor.get;
        Object.defineProperty(object, key, { configurable: true, set: descriptor.set,
          get: function () { return invoke(original, this, [], `${prefix}.get:${key}`); } });
      } else continue;
      restore.push(() => { if (own) Object.defineProperty(object, key, own); else delete object[key]; });
    }
  }
  return { finish() {
    active = false;
    restore.reverse().forEach(fn => fn());
    return { totals: [...totals.values()], roots,
      note: 'Synchronous CPU only; promise settlement and browser paint are excluded. Inclusive scopes overlap; exclusive scopes exclude wrapped descendants. Instrumentation overhead is included.' };
  } };
}
