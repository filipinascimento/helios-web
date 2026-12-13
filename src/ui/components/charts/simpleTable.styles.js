import { css } from '../../core/styles.js';

// The cells of the data table (HeliosDataTable.styles.js), for a plain table of a few rows.
export const simpleTableStyles = css`
  .helios-table {
    inline-size: 100%;
    border-spacing: 0;
    border-collapse: separate;
    font-variant-numeric: tabular-nums;
  }
  .helios-table__heading,
  .helios-table__cell {
    box-sizing: border-box;
    padding: 5px 6px;
    border-block-end: 1px solid var(--helios-ui-border);
    text-align: start;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .helios-table__heading {
    background: var(--helios-ui-table-head-bg, var(--helios-ui-header-bg));
    color: var(--helios-ui-muted);
    font-weight: 500;
  }
  .helios-table__cell {
    color: var(--helios-ui-fg);
  }
`;
