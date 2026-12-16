import { css } from '../../core/styles.js';

export const assignmentTableStyles = css`
  .helios-assignment-table {
    display: block;
    min-inline-size: 0;
  }
  /* The category rows: at most 164 pixels high, then the list scrolls. */
  .helios-assignment-table__viewport {
    position: relative;
    background: color-mix(in srgb, var(--helios-ui-bg-solid) 38%, transparent);
    border-radius: var(--helios-ui-radius-control);
    margin-block: 5px 2px;
  }
  .helios-assignment-table__viewport:where([data-indicator])::after {
    content: '';
    position: absolute;
    inset-inline-end: 2px;
    inset-block-start: var(--h-offset);
    block-size: var(--h-thumb);
    inline-size: 3px;
    border-radius: 2px;
    background: color-mix(in srgb, var(--helios-ui-muted) 58%, transparent);
    pointer-events: none;
  }
  .helios-assignment-table__list {
    display: flex;
    flex-direction: column;
    max-block-size: 164px;
    min-inline-size: 0;
    overflow-y: auto;
    overflow-x: hidden;
    overflow-anchor: none;
    scrollbar-width: thin;
    padding-inline-end: 12px;
    --helios-ui-label-col: minmax(0, 1fr);
    --helios-ui-control-col: minmax(0, 1.5fr);
    --helios-ui-label-gap: 8px;
    --helios-ui-swatch-width: min(100%, 66px);
  }
  /* The rows of the window and the two spacers that stand for the rows out of it: none of them shrinks. */
  .helios-assignment-table__item,
  .helios-assignment-table__other,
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
  .helios-assignment-table__viewport:where([hidden]),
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
  .helios-assignment-table__list > :where(.helios-setting-row) {
    position: relative;
    padding-inline-start: 24px;
  }
  :where(.helios-assignment-table__list) .helios-setting-row__label {
    align-self: center;
    padding-block: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    text-align: start;
  }
  .helios-assignment-table__other {
    box-shadow: inset 0 1px var(--helios-ui-border);
  }
  /* Keep the grip on the leading side, clear of overlay scrollbars. */
  .helios-assignment-table__cell {
    display: flex;
    align-items: center;
    gap: 1px;
    --helios-ui-icon-button-size: 21px;
    --helios-ui-icon-button-icon: 12px;
    min-inline-size: 0;
    --helios-ui-number-width: 100%;
  }
  .helios-assignment-table__cell > :where(:first-child) {
    flex: 1 1 0;
    min-inline-size: 0;
  }
  .helios-assignment-table__grip {
    position: absolute;
    inset-inline-start: 0;
    inset-block: 0;
    inline-size: 24px;
    display: grid;
    place-items: center;
    cursor: grab;
    touch-action: none;
    color: var(--helios-ui-grip, var(--helios-ui-muted));
  }
  .helios-assignment-table__move:where([hidden]),
  .helios-assignment-table__grip:where([hidden]) {
    display: none;
  }
  .helios-assignment-table__grip::before {
    content: '';
    inline-size: 10px;
    block-size: 18px;
    background-image: radial-gradient(circle, currentColor 1.1px, transparent 1.6px);
    background-size: 5px 6px;
  }
  .helios-assignment-table__grip:where(:hover) {
    color: var(--helios-ui-fg);
  }
  .helios-assignment-table__actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 6px;
    padding-block: 4px;
  }
  .helios-assignment-table__remove:where([hidden]) {
    display: none;
  }
`;
