import { css } from '../../core/styles.js';

// The chart tokens fall back to theme tokens while the themes do not set them.
export const communityChartStyles = css`
  .helios-community-chart {
    display: block;
    min-inline-size: 0;
  }
  .helios-community-chart__figure {
    margin: 4px 0;
    min-inline-size: 0;
  }
  .helios-community-chart__caption {
    margin-block-end: 4px;
    color: var(--helios-ui-fg);
    font-weight: 600;
  }
  .helios-community-chart__rows {
    display: grid;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .helios-community-chart__row {
    display: grid;
    grid-template-columns: auto 1fr minmax(3ch, auto);
    gap: 8px;
    align-items: center;
    font-size: 0.9em;
    font-variant-numeric: tabular-nums;
  }
  .helios-community-chart__name {
    white-space: nowrap;
  }
  .helios-community-chart__track {
    display: block;
    min-inline-size: 0;
  }
  .helios-community-chart__bar {
    display: block;
    min-block-size: 5px;
    border-radius: 2px;
    background: var(--helios-ui-chart-ink, var(--helios-ui-status-info));
  }
  .helios-community-chart__size {
    text-align: end;
  }
`;
