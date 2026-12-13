/**
 * `TableWindow`: which rows of a table to draw for a scroll position, for any
 * number of rows.
 *
 * Specification: docs/ui/spec/09_data_and_charts.md, section 2.
 */

/** The height of a row, in pixels. */
export const TABLE_ROW_HEIGHT = 28;
/** The height of the head, in pixels, until the table measures its own. */
export const TABLE_HEAD_HEIGHT = 31;
/** How many rows are drawn beyond each end of the viewport. */
export const TABLE_OVERSCAN = 4;
/**
 * The greatest height of the scroll track, in pixels. Browsers clamp very
 * tall boxes, so a table of ten million rows cannot be `count × rowHeight`
 * pixels high.
 */
export const TABLE_MAX_TRACK = 8_000_000;

const clamp = (value, least, most) => Math.min(most, Math.max(least, value));
const positive = (value, fallback) => (Number.isFinite(value) && value > 0 ? value : fallback);

/**
 * @typedef {object} TableWindowRows
 * @property {number} trackHeight - The height to give the scroll track, in pixels.
 * @property {number} scrollTop - The position the viewport should have. It differs from the one given after a rebase: the caller then writes it to the viewport.
 * @property {number} first - The first row to draw, with overscan.
 * @property {number} end - One past the last row to draw, with overscan.
 * @property {number} firstVisible - The first row in view.
 * @property {number} pastVisible - One past the last row in view.
 * @property {number} before - The height of the spacer above the drawn rows, in pixels.
 * @property {number} after - The height of the spacer below the drawn rows, in pixels.
 */

/**
 * Maps a scroll position to the rows to draw.
 *
 * The model keeps a **physical** position, in a scroll track of at most
 * `maxTrack` pixels, and a **logical** position in the full height of the
 * table, and translates between them: a small move (wheel, touch, keys)
 * advances the logical position by the same number of pixels, so scrolling
 * feels the same at any size, and a jump (the scrollbar's thumb) maps
 * proportionally.
 *
 * It is not an element and reads no DOM: the table gives it the numbers.
 *
 * @public
 * @example
 * const rows = new TableWindow();
 * const { first, end, before, after, trackHeight } = rows.update({ count: 1_000_000, viewportHeight: 300, scrollTop: viewport.scrollTop });
 */
export class TableWindow {
  #rowHeight;
  #headHeight;
  #overscan;
  #maxTrack;
  #physical = 0;
  #logical = 0;
  #count = 0;
  #viewportHeight = 0;
  #head = 0;

  /**
   * @param {object} [options]
   * @param {number} [options.rowHeight=28] - The height of a row, in pixels.
   * @param {number} [options.headHeight=31] - The height of the head, in pixels, for an update that gives none.
   * @param {number} [options.overscan=4] - Rows drawn beyond each end of the viewport.
   * @param {number} [options.maxTrack=8000000] - The greatest height of the scroll track, in pixels.
   */
  constructor({ rowHeight = TABLE_ROW_HEIGHT, headHeight = TABLE_HEAD_HEIGHT, overscan = TABLE_OVERSCAN, maxTrack = TABLE_MAX_TRACK } = {}) {
    this.#rowHeight = positive(rowHeight, TABLE_ROW_HEIGHT);
    this.#headHeight = Number.isFinite(headHeight) && headHeight >= 0 ? headHeight : TABLE_HEAD_HEIGHT;
    this.#overscan = Number.isFinite(overscan) && overscan >= 0 ? Math.floor(overscan) : TABLE_OVERSCAN;
    this.#maxTrack = positive(maxTrack, TABLE_MAX_TRACK);
    this.#head = this.#headHeight;
  }

  /** The height of a row, in pixels. @returns {number} */
  get rowHeight() { return this.#rowHeight; }

  /** How many rows are drawn beyond each end of the viewport. @returns {number} */
  get overscan() { return this.#overscan; }

  /**
   * The rows to draw for a scroll position.
   *
   * @param {object} input
   * @param {number} input.count - The number of rows.
   * @param {number} input.viewportHeight - The height of the viewport, in pixels, with the head.
   * @param {number} input.scrollTop - The scroll position of the viewport, in pixels.
   * @param {number} [input.headHeight] - The measured height of the head. Default: the one of the constructor.
   * @returns {TableWindowRows}
   */
  update({ count, viewportHeight, scrollTop, headHeight } = {}) {
    const rows = Math.max(0, Math.floor(Number(count) || 0));
    const height = Math.max(0, Number(viewportHeight) || 0);
    const head = Number.isFinite(headHeight) && headHeight >= 0 ? headHeight : this.#headHeight;
    const rowHeight = this.#rowHeight;
    const { trackHeight, maxPhysical, maxLogical } = this.#extent(rows, height, head);
    const jump = Math.max(96, height);
    let y = clamp(Number(scrollTop) || 0, 0, maxPhysical);
    let logical = this.#logical;
    if (maxLogical === maxPhysical || !y) logical = y;
    else if (y >= maxPhysical) logical = maxLogical;
    else if (Math.abs(y - this.#physical) > jump) logical = (y / maxPhysical) * maxLogical;
    else {
      logical = clamp(logical + y - this.#physical, 0, maxLogical);
      // A track that drifted far from the proportional position is put back, so that the thumb says where the rows are.
      const scaled = Math.round((logical / maxLogical) * maxPhysical);
      if (Math.abs(y - scaled) > jump) y = scaled;
    }
    this.#physical = y;
    this.#logical = logical;
    this.#count = rows;
    this.#viewportHeight = height;
    this.#head = head;
    const available = Math.max(0, height - head);
    const firstVisible = Math.min(rows, Math.floor(logical / rowHeight));
    const pastVisible = Math.min(rows, Math.ceil((logical + available) / rowHeight));
    const first = Math.max(0, firstVisible - this.#overscan);
    const end = Math.min(rows, pastVisible + this.#overscan);
    // The drawn rows stay anchored at the scroll origin, so a sticky head stays at the viewport's edge between a thumb jump and the next frame.
    const before = Math.max(0, y + first * rowHeight - logical);
    const after = Math.max(0, trackHeight - head - before - (end - first) * rowHeight);
    return { trackHeight, scrollTop: y, first, end, firstVisible, pastVisible, before, after };
  }

  /** Back to the top: for a new query, or other rows. */
  reset() {
    this.#physical = 0;
    this.#logical = 0;
  }

  /**
   * The scroll position that brings a row into view, for the row count and
   * the viewport of the last `update`. The window remembers the logical
   * position it stands for, so the `update` that follows with this position
   * shows exactly that row, whatever the size of the table.
   *
   * @param {number} row - The row, counted from zero.
   * @param {'nearest' | 'start' | 'end'} [align='nearest'] - `'start'`: the row is the first under the head. `'end'`: the last of the viewport. `'nearest'`: the lesser move of the two, and none when the row is in view already.
   * @returns {number} The position to write to the viewport, in pixels.
   */
  scrollTopFor(row, align = 'nearest') {
    const rows = this.#count;
    if (!rows) return 0;
    const index = clamp(Math.floor(Number(row) || 0), 0, rows - 1);
    const rowHeight = this.#rowHeight;
    const { maxPhysical, maxLogical } = this.#extent(rows, this.#viewportHeight, this.#head);
    const available = Math.max(0, this.#viewportHeight - this.#head);
    const start = index * rowHeight;
    const end = (index + 1) * rowHeight - available;
    let logical = this.#logical;
    if (align === 'start') logical = start;
    else if (align === 'end') logical = end;
    else if (start < logical) logical = start;
    else if (end > logical) logical = Math.min(start, end);
    logical = clamp(logical, 0, maxLogical);
    let physical = logical;
    if (maxLogical !== maxPhysical) {
      // The two ends of a clamped track stand for the two ends of the table, so a position between them keeps off both.
      if (logical <= 0) physical = 0;
      else if (logical >= maxLogical) physical = maxPhysical;
      else physical = clamp(Math.round((logical / maxLogical) * maxPhysical), 1, Math.max(1, maxPhysical - 1));
    }
    this.#logical = logical;
    this.#physical = physical;
    return physical;
  }

  #extent(rows, height, head) {
    const logicalHeight = rows * this.#rowHeight + head;
    const trackHeight = Math.min(this.#maxTrack, logicalHeight);
    return { trackHeight, maxPhysical: Math.max(0, trackHeight - height), maxLogical: Math.max(0, logicalHeight - height) };
  }
}
