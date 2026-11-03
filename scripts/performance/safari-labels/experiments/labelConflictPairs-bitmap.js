import { labelRectanglesConflict } from './labelTypes.js';

// Transaction-local sweep. Return conflicts in original left/right order so
// conflict evidence, reflow order and forced-replacement tie breaks are exact.
export function labelConflictPairs(entries, clearancePx = 0) {
  const value = Number(clearancePx);
  const clearance = Math.max(0, Number.isFinite(value) ? value : 0);
  const ordered = entries.map((entry, index) => {
    const rect = entry.rect;
    const finite = Number.isFinite(rect?.x) && Number.isFinite(rect?.width);
    return { index, rect, left: finite ? rect.x : -Infinity,
      right: finite ? rect.x + rect.width + clearance : Infinity };
  }).sort((a, b) => a.left - b.left || a.index - b.index);
  const words = Math.ceil(entries.length / 32);
  const flags = new Uint32Array(entries.length * words);
  for (let i = 0; i < ordered.length; i++) {
    const a = ordered[i];
    for (let j = i + 1; j < ordered.length; j++) {
      const b = ordered[j];
      if (b.left >= a.right) break;
      if (!labelRectanglesConflict(a.rect, b.rect, clearance)) continue;
      const left = Math.min(a.index, b.index), right = Math.max(a.index, b.index);
      flags[left * words + (right >>> 5)] |= 1 << (right & 31);
    }
  }
  return entries.map((_, index) => {
    const row = [];
    for (let word = 0; word < words; word++) {
      let bits = flags[index * words + word];
      while (bits) {
        row.push(word * 32 + 31 - Math.clz32(bits & -bits));
        bits &= bits - 1;
      }
    }
    return row;
  });
}
