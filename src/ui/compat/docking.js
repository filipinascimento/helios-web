/**
 * The pure dock and width helpers of 0.12 (`src/ui/panels/docking.js` and
 * `src/ui/panels/resize.js`), unchanged. The library no longer calls them:
 * panels dock on four sides by the push rule and each dock has one resizer.
 * The two 0.12 paths re-export them until 1.0.
 *
 * Specification: docs/ui/spec/14_compatibility.md, section 9.
 */

/**
 * The dock modes of a 0.12 panel: `'free'`, the four sides and the four corners.
 * @public
 * @deprecated Panels are placed by the arrangement (`ui.arrangement.move(id, place)`).
 * @type {ReadonlyArray<string>}
 */
export const DOCK_MODES = Object.freeze([
  'free',
  'left',
  'right',
  'top',
  'bottom',
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right',
]);

/**
 * The dock stack a 0.12 dock mode belongs to: a corner is read as its side.
 * @public
 * @deprecated
 * @param {string | null | undefined} dock - A value of `DOCK_MODES`.
 * @returns {'free' | 'left' | 'right' | 'top' | 'bottom'} `'free'` for no dock or an unknown mode.
 * @example
 * resolveDockTarget('top-right');   // 'right'
 */
export function resolveDockTarget(dock) {
  if (!dock || dock === 'free') return 'free';
  if (dock === 'top' || dock === 'bottom') return dock;
  if (dock.includes('left')) return 'left';
  if (dock.includes('right')) return 'right';
  return 'free';
}

/**
 * Whether a 0.12 dock mode puts the panel in a side stack.
 * @public
 * @deprecated
 * @param {string | null | undefined} dock - A value of `DOCK_MODES`.
 * @returns {boolean} `true` for the left and right sides and their corners.
 */
export function isSideDockMode(dock) {
  const target = resolveDockTarget(dock);
  return target === 'left' || target === 'right';
}

/**
 * The dock mode a 0.12 panel snapped to when dropped at a rectangle: a corner
 * when it touches two edges, a side when it touches one, else `'free'`. Top
 * and bottom edges alone never dock.
 * @public
 * @deprecated
 * @param {object} rect
 * @param {number} rect.x - Left edge of the panel in the container, in pixels.
 * @param {number} rect.y - Top edge of the panel in the container, in pixels.
 * @param {number} rect.width - Width of the panel, in pixels.
 * @param {number} rect.height - Height of the panel, in pixels.
 * @param {number} rect.containerWidth - Width of the container, in pixels.
 * @param {number} rect.containerHeight - Height of the container, in pixels.
 * @param {number} [rect.threshold=18] - How near an edge counts as touching it, in pixels.
 * @returns {string} A value of `DOCK_MODES`.
 */
export function computeDockMode({
  x,
  y,
  width,
  height,
  containerWidth,
  containerHeight,
  threshold = 18,
}) {
  const left = x <= threshold;
  const top = y <= threshold;
  const right = (x + width) >= (containerWidth - threshold);
  const bottom = (y + height) >= (containerHeight - threshold);

  if (left && top) return 'top-left';
  if (right && top) return 'top-right';
  if (left && bottom) return 'bottom-left';
  if (right && bottom) return 'bottom-right';
  if (left) return 'left';
  if (right) return 'right';
  // Top/bottom edge docking is intentionally disabled. Panels only snap to side docks.
  return 'free';
}

/**
 * The width of a 0.12 panel while its width handle is dragged.
 * @public
 * @deprecated Each dock has one resizer.
 * @param {object} drag
 * @param {number} drag.startWidth - Width when the drag began, in pixels.
 * @param {number} drag.startClientX - Pointer position when the drag began.
 * @param {number} drag.clientX - Pointer position now.
 * @param {'left' | 'right'} [drag.edge='right'] - The edge the handle is on; a handle on the left grows the panel when dragged left.
 * @param {number} [drag.minWidth=240] - Least width.
 * @param {number} [drag.maxWidth=Infinity] - Greatest width.
 * @returns {number | null} The clamped width, or `null` when an input is not a number.
 */
export function computeResizedWidth({
  startWidth,
  startClientX,
  clientX,
  edge = 'right',
  minWidth = 240,
  maxWidth = Infinity,
}) {
  const baseWidth = Number(startWidth);
  if (!Number.isFinite(baseWidth)) return null;
  const dx = Number(clientX) - Number(startClientX);
  if (!Number.isFinite(dx)) return null;
  const delta = edge === 'left' ? -dx : dx;
  const next = baseWidth + delta;
  const clamped = Math.max(minWidth, Math.min(maxWidth, next));
  return clamped;
}
