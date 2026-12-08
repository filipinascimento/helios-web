// Small mutation metadata only. Never retain attribute values or WASM views.
// Producers record logical attribute rows while doing their existing writes.
const journals = new WeakMap();

export function recordAttributeRange(network, scope, name, version, start, count) {
  network = network?.__heliosBaseNetwork ?? network;
  if (!network || !Number.isSafeInteger(version) || version <= 0
    || !Number.isSafeInteger(start) || start < 0 || !Number.isSafeInteger(count) || count <= 0) return;
  let journal = journals.get(network);
  if (!journal) { journal = new Map(); journals.set(network, journal); }
  const key = `${scope}:${name}`;
  let entry = journal.get(key);
  if (!entry || entry.version !== version - 1) {
    if (journal.size >= 32 && !journal.has(key)) journal.delete(journal.keys().next().value);
    entry = { version: version - 1, pending: null, snapshot: null };
    journal.set(key, entry);
  }
  const pending = entry.pending ?? { baseVersion: entry.version, version, ranges: [], full: false };
  entry.version = version; entry.pending = pending; pending.version = version;
  if (pending.full) return;
  let end = start + count, first = 0;
  const ranges = pending.ranges;
  while (first < ranges.length && ranges[first].start + ranges[first].count < start) first++;
  let last = first;
  while (last < ranges.length && ranges[last].start <= end) {
    start = Math.min(start, ranges[last].start);
    end = Math.max(end, ranges[last].start + ranges[last].count); last++;
  }
  ranges.splice(first, last - first, { start, count: end - start });
  if (ranges.length > 16) { ranges.length = 0; pending.full = true; }
}

export function observeAttributeRange(network, scope, name, version) {
  // Helios filters change active indices but forward logical attribute rows.
  network = network?.__heliosBaseNetwork ?? network;
  const journal = journals.get(network), key = `${scope}:${name}`, entry = journal?.get(key);
  if (!entry) return null;
  // Unreported mutations invalidate the chain. Missing information is always
  // a full upload, including direct buffer writes and bulk mapper changes.
  if (entry.version !== version) { journal.delete(key); return null; }
  if (entry.pending) {
    entry.snapshot = entry.pending.full ? null : entry.pending;
    entry.pending = null;
  }
  return entry.snapshot;
}

export function attributeUploadRanges(change, previousVersion, version, components, length) {
  if (!change || change.baseVersion !== previousVersion || change.version !== version
    || !Number.isSafeInteger(components) || components < 1 || !Array.isArray(change.ranges) || (!change.ranges.length && !change.paged)) return null;
  const ranges = [];
  let total = 0;
  for (const range of change.ranges) {
    const start = range.start * components, count = range.count * components;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(count) || start < 0 || count <= 0 || start + count > length) return null;
    ranges.push({ start, count }); total += count;
  }
  return (change.paged || ranges.length <= 16) && total < length / 2 ? ranges : null;
}
