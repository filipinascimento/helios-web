/**
 * Discrete assignments: the order of the categories of a mapping, the
 * categories that count as "None", and the bound a new range break takes.
 *
 * Specification: docs/ui/spec/10_editors.md, section 7. Ported from the 0.12
 * panel: `orderCategoricalEntries` and `isSpecialNoneCategoryLabel`
 * (`MappersPanel.js`) and `suggestRangeBoundary` (`DiscreteAssignmentTable.js`).
 *
 * Plain functions, no DOM.
 */

/** How many categories get a row of their own when a mapping names no cap. */
export const DEFAULT_CATEGORY_CAP = 64;

/**
 * Compares two labels as people read them: runs of digits as numbers, the
 * rest by the locale ("item 2" before "item 10").
 * @param {unknown} a
 * @param {unknown} b
 * @returns {number}
 */
function naturalCompare(a, b) {
  const left = String(a ?? '');
  const right = String(b ?? '');
  const re = /\d+|\D+/g;
  const aParts = left.match(re) ?? [];
  const bParts = right.match(re) ?? [];
  const len = Math.max(aParts.length, bParts.length);
  for (let i = 0; i < len; i += 1) {
    const av = aParts[i] ?? '';
    const bv = bParts[i] ?? '';
    const aNum = Number(av);
    const bNum = Number(bv);
    const aIsNum = av && Number.isFinite(aNum);
    const bIsNum = bv && Number.isFinite(bNum);
    if (aIsNum && bIsNum && aNum !== bNum) return aNum - bNum;
    if (aIsNum !== bIsNum) return aIsNum ? -1 : 1;
    if (av !== bv) return av.localeCompare(bv);
  }
  return left.localeCompare(right);
}

/**
 * Whether a category label stands for "no value": `null`, `undefined`, an
 * empty text, "None" or "null" (any case, spaces around ignored).
 *
 * @public
 * @param {unknown} value - The label.
 * @returns {boolean} `true` for a label that is listed last, or joins the other values when the cap is reached.
 * @example
 * isSpecialNoneCategoryLabel(' none ');   // true
 * isSpecialNoneCategoryLabel('Alpha');    // false
 */
export function isSpecialNoneCategoryLabel(value) {
  if (value == null) return true;
  const normalized = String(value).trim().toLowerCase();
  return normalized === '' || normalized === 'none' || normalized === 'null';
}

/**
 * @param {object} entry
 * @returns {boolean}
 */
function isSpecialNoneCategoryEntry(entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (entry.specialNone === true) return true;
  if (Object.prototype.hasOwnProperty.call(entry, 'rawLabel')) return isSpecialNoneCategoryLabel(entry.rawLabel);
  return isSpecialNoneCategoryLabel(entry.label);
}

/**
 * @typedef {object} CategoryEntry
 * @property {string | number} id - The category: its id in a Category attribute, or its text.
 * @property {string} label - What is shown.
 * @property {number} [count] - How many elements have it.
 * @property {boolean} [specialNone] - Marks a "None" category whatever its label.
 * @property {unknown} [rawLabel] - The label as stored, when `label` was made readable (`null` shown as "None").
 */

/**
 * The categories that get a row of their own, in the order they are listed.
 *
 * `frequency` sorts by count, the largest first (ties by label);
 * `alphabetical` by label, with the locale's comparison; `natural` by label
 * with runs of digits compared as numbers; `manual` in the order of
 * `manualOrder`, with categories it does not name after it in their given
 * order. Then at most `maxCategories` are kept. A "None" category
 * (`isSpecialNoneCategoryLabel`) is listed last, and when the cap leaves some
 * categories out it is left out first, so that it joins the other values.
 *
 * @public
 * @template {CategoryEntry} T
 * @param {T[]} entries - The categories.
 * @param {object} [options]
 * @param {'frequency' | 'alphabetical' | 'natural' | 'manual'} [options.sortOrder='frequency'] - How they are sorted.
 * @param {Array<string | number>} [options.manualOrder=[]] - The ids in the manual order.
 * @param {number | null} [options.maxCategories=null] - The cap; `null` keeps all. At least 1 is kept.
 * @returns {T[]} A new array of the same entry objects.
 * @example
 * orderCategoricalEntries([{ id: 0, label: 'None', count: 9 }, { id: 1, label: 'b', count: 2 }, { id: 2, label: 'a', count: 3 }],
 *   { sortOrder: 'frequency' }).map((entry) => entry.label);   // ['a', 'b', 'None']
 */
export function orderCategoricalEntries(entries, { sortOrder = 'frequency', manualOrder = [], maxCategories = null } = {}) {
  const list = Array.isArray(entries) ? entries.slice() : [];
  if (!list.length) return [];

  if (sortOrder === 'alphabetical') {
    list.sort((a, b) => String(a?.label ?? '').localeCompare(String(b?.label ?? '')));
  } else if (sortOrder === 'natural') {
    list.sort((a, b) => naturalCompare(a?.label, b?.label));
  } else if (sortOrder === 'manual') {
    const byId = new Map(list.map((entry) => [entry.id, entry]));
    const ordered = (manualOrder ?? []).map((id) => byId.get(id)).filter(Boolean);
    const seen = new Set(ordered.map((entry) => entry.id));
    for (const entry of list) {
      if (!seen.has(entry.id)) ordered.push(entry);
    }
    list.splice(0, list.length, ...ordered);
  } else {
    list.sort((a, b) => (Number(b?.count ?? 0) - Number(a?.count ?? 0)) || String(a?.label ?? '').localeCompare(String(b?.label ?? '')));
  }

  const capped = maxCategories != null && Number.isFinite(Number(maxCategories))
    ? Math.max(1, Math.min(list.length, Math.floor(Number(maxCategories))))
    : list.length;
  const regular = list.filter((entry) => !isSpecialNoneCategoryEntry(entry));
  const specialNone = list.filter((entry) => isSpecialNoneCategoryEntry(entry));
  let visible = list.slice(0, capped);

  // A "None" category joins the other values when some are left out anyway,
  // unless that would leave no row at all.
  if (capped < list.length && regular.length > 0 && specialNone.length > 0) {
    visible = regular.slice(0, capped);
  }

  const visibleRegular = [];
  const visibleSpecialNone = [];
  for (const entry of visible) {
    if (isSpecialNoneCategoryEntry(entry)) visibleSpecialNone.push(entry);
    else visibleRegular.push(entry);
  }
  return visibleRegular.concat(visibleSpecialNone);
}

/**
 * A round number between two bounds, for a new range break: the midpoint
 * rounded to seven significant digits when that stays strictly inside,
 * otherwise the midpoint itself. A bound the user typed is never rounded.
 *
 * @public
 * @param {number} low - The lower bound.
 * @param {number} high - The upper bound.
 * @returns {number}
 * @example
 * suggestRangeBoundary(0, 1);   // 0.5
 */
export function suggestRangeBoundary(low, high) {
  const midpoint = low / 2 + high / 2;
  const rounded = Number(midpoint.toPrecision(7));
  return rounded > low && rounded < high ? rounded : midpoint;
}

/**
 * The bound "Add range break" appends, as the 0.12 panel computes it: halfway
 * between the last bound (or the least value) and the greatest value, or,
 * when the last bound is already at or above the greatest value, a step
 * above it (a tenth of its size, at least 1).
 *
 * @public
 * @param {number[]} bounds - The bounds there are, increasing.
 * @param {[number, number] | null} extent - The least and the greatest value of the attribute; `null` when unknown (then `[0, 1]`).
 * @returns {number} The new bound; `NaN` when no finite bound can follow the last.
 */
export function nextRangeBoundary(bounds, extent) {
  const [low, high] = Array.isArray(extent) && extent.length === 2 ? extent : [0, 1];
  const last = bounds?.length ? bounds[bounds.length - 1] : low;
  const midpoint = suggestRangeBoundary(last, high);
  const next = midpoint > last ? midpoint : last + Math.max(1, Math.abs(last) * 0.1);
  return Number.isFinite(next) ? next : NaN;
}

/**
 * Spreads numbers evenly over an interval: one for each of `count`
 * categories, in list order, from the start to the end of the interval (or
 * from the end to the start, descending). One category takes the start.
 *
 * @public
 * @param {number} count - How many numbers.
 * @param {[number, number]} interval - The interval.
 * @param {'ascending' | 'descending'} [direction='ascending']
 * @returns {number[]}
 * @example
 * spreadOver(3, [1, 8]);                 // [1, 4.5, 8]
 * spreadOver(3, [1, 8], 'descending');   // [8, 4.5, 1]
 */
export function spreadOver(count, interval, direction = 'ascending') {
  const [start, end] = direction === 'descending' ? [interval[1], interval[0]] : [interval[0], interval[1]];
  return Array.from({ length: Math.max(0, count) }, (_, index) => (count <= 1 ? start : start + ((end - start) * index) / (count - 1)));
}
