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
  const pairs = Array.from({ length: entries.length }, () => []);
  for (let i = 0; i < ordered.length; i++) {
    const a = ordered[i];
    for (let j = i + 1; j < ordered.length; j++) {
      const b = ordered[j];
      if (b.left >= a.right) break;
      if (!labelRectanglesConflict(a.rect, b.rect, clearance)) continue;
      if (a.index < b.index) pairs[a.index].push(b.index);
      else pairs[b.index].push(a.index);
    }
  }
  for (const row of pairs) if (row.length > 1) row.sort((a, b) => a - b);
  return pairs;
}
