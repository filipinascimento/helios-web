import { css } from '../../core/styles.js';

export const assignmentTableStyles = css`
  .helios-assignment-table {
    display: block;
    min-inline-size: 0;
  }
  /* The category rows: at most 164 pixels high, then the list scrolls. */
  .helios-assignment-table__list {
    display: flex;
    flex-direction: column;
    max-block-size: 164px;
    min-inline-size: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  /* The rows of the window and the two spacers that stand for the rows out of it: none of them shrinks. */
  .helios-assignment-table__item,
  .helios-assignment-table__spacer {
    flex: none;
  }
  .helios-assignment-table__search {
    margin-block-end: 4px;
  }
  .helios-assignment-table__empty {
    display: block;
    padding-block: 4px;
    color: var(--helios-ui-muted);
  }
  .helios-assignment-table__search:where([hidden]),
  .helios-assignment-table__empty:where([hidden]),
  .helios-assignment-table__note:where([hidden]),
  .helios-assignment-table__list:where([hidden]),
  .helios-assignment-table__ranges:where([hidden]),
  .helios-assignment-table__actions:where([hidden]) {
    display: none;
  }
  .helios-assignment-table__ranges {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
  }
  .helios-assignment-table__row:where([data-dragging]) {
    opacity: 0.6;
  }
  /* The value control and, in the manual order, the buttons that move the row and its grip. */
  .helios-assignment-table__cell {
    display: flex;
    align-items: center;
    gap: 4px;
    min-inline-size: 0;
    --helios-ui-number-width: 100%;
  }
  .helios-assignment-table__cell > :where(:first-child) {
    flex: 1 1 auto;
    min-inline-size: 0;
  }
  .helios-assignment-table__move:where([hidden]),
  .helios-assignment-table__grip:where([hidden]) {
    display: none;
  }
  .helios-assignment-table__grip {
    flex: 0 0 auto;
    inline-size: 10px;
    block-size: 18px;
    color: var(--helios-ui-grip, var(--helios-ui-muted));
    background-image: radial-gradient(circle, currentColor 1.1px, transparent 1.6px);
    background-size: 5px 6px;
    cursor: grab;
    touch-action: none;
  }
  .helios-assignment-table__grip:where(:hover) {
    color: var(--helios-ui-fg);
  }
  .helios-assignment-table__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding-block: 4px;
  }
  .helios-assignment-table__remove:where([hidden]) {
    display: none;
  }
`;
