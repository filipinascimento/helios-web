/**
 * Ids that are unique on the page, for label and description references.
 * Two copies of the library on one page get different seeds, so their ids
 * do not collide.
 */
let counter = 0;
/* @__NO_SIDE_EFFECTS__ */
const randomSeed = () => Math.random().toString(36).slice(2, 6).padEnd(4, '0');
const seed = randomSeed();

/**
 * Returns a new id such as `helios-7f3a1`.
 * @param {string} [prefix='helios']
 * @returns {string}
 */
export function nextUid(prefix = 'helios') {
  counter += 1;
  return `${prefix}-${seed}${counter.toString(36)}`;
}
