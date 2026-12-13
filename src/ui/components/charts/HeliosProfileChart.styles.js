import { css } from '../../core/styles.js';

// The chart tokens fall back to theme tokens while the themes do not set them.
export const profileChartStyles = css`
  .helios-profile-chart {
    display: block;
    min-inline-size: 0;
  }
  .helios-profile-chart__figure {
    margin: 4px 0;
    min-inline-size: 0;
  }
  .helios-profile-chart__caption {
    margin-block-end: 4px;
    color: var(--helios-ui-fg);
    font-weight: 600;
  }
  .helios-profile-chart__plot {
    display: block;
    inline-size: 100%;
    block-size: auto;
    max-block-size: 138px;
    overflow: visible;
  }
  .helios-profile-chart__label {
    font: 10px var(--helios-ui-font);
    fill: var(--helios-ui-muted);
  }
  .helios-profile-chart__axis {
    stroke: var(--helios-ui-chart-grid, var(--helios-ui-border));
    stroke-width: 1;
  }
  .helios-profile-chart__line,
  .helios-profile-chart__sample-line {
    fill: none;
    stroke: var(--helios-ui-chart-ink, var(--helios-ui-status-info));
    stroke-width: 2;
    stroke-linejoin: round;
  }
  .helios-profile-chart__line:where([data-second]),
  .helios-profile-chart__sample-line:where([data-second]) {
    stroke: var(--helios-ui-chart-ink-2, var(--helios-ui-status-running));
  }
  .helios-profile-chart__line:where([data-dashed]),
  .helios-profile-chart__sample-line:where([data-dashed]) {
    stroke-dasharray: 4 3;
  }
  .helios-profile-chart__key {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 2px 14px;
    color: var(--helios-ui-fg);
    font-size: 0.85em;
  }
  .helios-profile-chart__key:where([hidden]) {
    display: none;
  }
  .helios-profile-chart__entry {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .helios-profile-chart__sample {
    display: block;
    inline-size: 13px;
    block-size: 4px;
    overflow: visible;
  }
`;
