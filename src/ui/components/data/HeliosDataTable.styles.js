import { css } from '../../core/styles.js';

export const dataTableStyles = css`
  .helios-data-table {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
    min-block-size: 0;
    gap: 5px;
  }
  /* A table that fills its container: the rows take the height that is left. */
  .helios-data-table:where([fill]) {
    flex: 1 1 auto;
    block-size: 100%;
  }
  .helios-data-table__tools {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    min-inline-size: 0;
  }
  .helios-data-table__tools:where([hidden]) {
    display: none;
  }
  .helios-data-table__search {
    flex: 1 1 20rem;
    min-inline-size: 0;
    max-inline-size: 20rem;
  }
  .helios-data-table__search:where([hidden]) {
    display: none;
  }
  .helios-data-table__only {
    flex: none;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    white-space: nowrap;
  }
  .helios-data-table__only:where([hidden]) {
    display: none;
  }
  .helios-data-table__only-box {
    margin: 0;
    accent-color: var(--helios-ui-accent);
  }
  .helios-data-table__viewport {
    position: relative;
    flex: 0 1 auto;
    box-sizing: border-box;
    /* What the rows need, up to a share of the window. */
    block-size: min(var(--helios-ui-table-height, 0px), 50dvh, 430px);
    min-block-size: min(var(--helios-ui-table-height, 0px), 84px);
    max-inline-size: 100%;
    min-inline-size: 0;
    overflow: auto;
    overscroll-behavior: contain;
    overflow-anchor: none;
    border: var(--helios-ui-border-width) solid var(--helios-ui-border);
    border-radius: var(--helios-ui-radius-control);
  }
  .helios-data-table__viewport:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
  /* In a row above or below the canvas, and in a phone sheet, the table is lower. */
  .helios-data-table__viewport:where([data-dock="top"] *, [data-dock="bottom"] *, [data-dock="sheet"] *) {
    block-size: min(var(--helios-ui-table-height, 0px), 23dvh);
  }
  .helios-data-table__viewport:where([data-size="tall"] [data-dock="sheet"] *) {
    block-size: min(var(--helios-ui-table-height, 0px), 48dvh);
  }
  /* A sheet that was dragged gives the table the room that is left under its tools and its foot. */
  .helios-data-table__viewport:where([data-size="custom"] [data-dock="sheet"] *) {
    block-size: min(var(--helios-ui-table-height, 0px), max(84px, calc(var(--helios-ui-sheet-height, 50dvh) - 208px)));
  }
  .helios-data-table__viewport:where([fill] > *) {
    /* The preferred height above sizes an auto panel. In a sized panel the
       rows can give up space to keep the tools and footer in view. */
    flex: 1 1 auto;
    min-block-size: 0;
    max-block-size: none;
  }
  .helios-data-table__track {
    position: relative;
    min-inline-size: 100%;
  }
  .helios-data-table__grid {
    position: absolute;
    inset-inline-start: 0;
    inline-size: 100%;
    table-layout: fixed;
    border-spacing: 0;
    border-collapse: separate;
  }
  /* The rows that are not drawn, as two spacers. */
  .helios-data-table__rows::before,
  .helios-data-table__rows::after {
    content: '';
    display: table-row;
  }
  .helios-data-table__rows::before {
    block-size: var(--helios-ui-table-before, 0px);
  }
  .helios-data-table__rows::after {
    block-size: var(--helios-ui-table-after, 0px);
  }
  .helios-data-table__heading,
  .helios-data-table__cell {
    box-sizing: border-box;
    padding: 5px 6px;
    border-block-end: 1px solid var(--helios-ui-border);
    text-align: start;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .helios-data-table__heading {
    position: sticky;
    inset-block-start: 0;
    z-index: 1;
    block-size: var(--helios-ui-table-head-height, 31px);
    /* Theme header tints can be translucent. Always paint a solid base behind them. */
    --h-tint: var(--helios-ui-table-head-bg, var(--helios-ui-header-bg));
    background: linear-gradient(var(--h-tint), var(--h-tint)) var(--helios-ui-bg-solid);
    color: var(--helios-ui-muted);
    font-weight: 500;
  }
  .helios-data-table__cell {
    block-size: var(--helios-ui-table-row-height, 28px);
    padding-block: 0;
  }
  .helios-data-table__row:where(:hover) {
    background: var(--helios-ui-table-hover, var(--helios-ui-hover));
  }
  .helios-data-table__row:where([aria-selected="true"]) {
    background: var(--helios-ui-table-selected-bg, var(--helios-ui-selected-bg));
  }
  .helios-data-table__row:where(:has(:focus-visible), :focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: -2px;
  }
  .helios-data-table__id {
    margin: 0;
    padding: 1px 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .helios-data-table__id:where(:focus-visible) {
    outline: none;
  }
  .helios-data-table__column {
    max-inline-size: 100%;
    margin: 0;
    padding: 2px;
    border: 0;
    border-radius: var(--helios-ui-radius-control);
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
  }
  .helios-data-table__column:where(:hover) {
    color: var(--helios-ui-fg);
  }
  .helios-data-table__column:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: -1px;
  }
  .helios-data-table__foot {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-inline-size: 0;
    font-variant-numeric: tabular-nums;
  }
  .helios-data-table__range {
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
    white-space: nowrap;
  }
  .helios-data-table__actions {
    display: flex;
    align-items: center;
    gap: 6px;
    min-inline-size: 0;
  }
  .helios-data-table__actions:where(:empty) {
    display: none;
  }
  /* Forced colours. The id is a button without a box: it gets a boundary in a system colour, an outline at its
     edge, which changes no size. The button is 3 pixels wider at each side, into the padding of its cell (6
     pixels), so that the line is 2 pixels from the number and 3 from the border of the table, and the number
     stays where it was. In focus the row has the ring. */
  @media (forced-colors: active) {
    .helios-data-table__id {
      margin-inline: -3px;
      padding-inline: 3px;
      border-radius: var(--helios-ui-radius-control);
    }
    .helios-data-table__id:where(:not(:focus-visible)) {
      outline: 1px solid ButtonBorder;
      outline-offset: -1px;
    }
  }
`;
