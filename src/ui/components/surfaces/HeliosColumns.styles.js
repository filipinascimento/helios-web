import { css } from '../../core/styles.js';

/** The rules of the element itself, in the document or root it lives in. */
export const columnsStyles = css`
  .helios-columns {
    display: block;
    position: relative;
    box-sizing: border-box;
    min-inline-size: 0;
    /* Stacked unless something says how wide a column is. */
    --helios-columns-min: 0px;
  }
  .helios-columns:where([hidden]) {
    display: none;
  }
  /* A place that shows columns names its size container helios-columns: a
     panel does, for its content, while it is in a top or bottom dock. */
  @container helios-columns (min-width: 580px) {
    .helios-columns {
      --helios-columns-min: var(--helios-ui-column-min, 285px);
    }
  }
  .helios-columns:where([data-columns]) {
    display: grid;
    grid-auto-flow: column;
    grid-auto-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    flex: 1 1 auto;
    min-block-size: 0;
  }
`;

/** The rules of the layout boxes inside the element's shadow root. */
export const columnsLayoutStyles = css`
  .helios-columns__probe {
    position: absolute;
    visibility: hidden;
    pointer-events: none;
    block-size: 0;
    inline-size: var(--helios-columns-min, 0px);
  }
  .helios-columns__column {
    box-sizing: border-box;
    min-inline-size: 0;
    min-block-size: 0;
    padding: 0 7px;
    overflow: hidden auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
    border-inline-start: 1px solid color-mix(in srgb, currentColor 16%, transparent);
  }
  .helios-columns__column:where([hidden]) {
    display: none;
  }
  .helios-columns__column:where([data-first]) {
    padding-inline-start: 2px;
    border-inline-start: 0;
  }
  .helios-columns__column:where([data-last]) {
    padding-inline-end: 2px;
  }
`;
