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
  if (total >= length / 2) return null;
  if (!change.paged) return ranges.length <= 16 ? ranges : null;
  if (ranges.length <= 64) return ranges;

  // Many tiny texture writes can cost more than transferring nearby unchanged
  // texels. Merge touched 4 KiB blocks without sorting or scanning the resource.
  // The WASM endpoint data itself is uploaded directly from the original view.
  const blockSize = 512 * components; // 512 RG32UI texels for endpoints
  const blocks = new Set();
  for (const { start, count } of ranges) {
    const last = Math.floor((start + count - 1) / blockSize);
    for (let block = Math.floor(start / blockSize); block <= last; block++) blocks.add(block);
  }
  const spans = [];
  for (const block of blocks) {
    if (blocks.has(block - 1)) continue;
    let end = block + 1;
    while (blocks.has(end)) end++;
    const start = block * blockSize;
    spans.push({ start, count: Math.min(end * blockSize, length) - start });
  }
  return spans.length < ranges.length ? spans : ranges;
}

// Version notifications are synchronous. Keep the logical rows available to
// attached mappers during dispatch, then journal the same range for upload.
const currentWrites = new WeakMap();
export function bumpAttributeRange(network, scope, name, start, end, indices = null) {
  const previous = currentWrites.get(network);
  currentWrites.set(network, { scope, name, start, end, indices });
  try {
    const version = scope === 'node' ? network.bumpNodeAttributeVersion?.(name) : network.bumpEdgeAttributeVersion?.(name);
    recordAttributeRange(network, scope, name, version, start, end - start);
  } finally {
    if (previous) currentWrites.set(network, previous);
    else currentWrites.delete(network);
  }
}
export function currentAttributeRange(network, scope, name) {
  const range = currentWrites.get(network);
  return range?.scope === scope && range.name === name ? range : null;
}
