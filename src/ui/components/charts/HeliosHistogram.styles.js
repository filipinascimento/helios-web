import { css } from '../../core/styles.js';

// The chart tokens fall back to theme tokens while the themes do not set them.
export const histogramStyles = css`
  .helios-histogram-options {
    --helios-ui-icon-button-size: 23px;
    --helios-ui-icon-button-icon: 15px;
  }
  .helios-histogram-options:where([hidden]) {
    display: none;
  }
  .helios-histogram {
    display: block;
    min-inline-size: 0;
  }
  /* A backdrop takes the box its host gives it. */
  .helios-histogram:where([compact]) {
    block-size: 100%;
  }
  .helios-histogram__figure {
    margin: 4px 0;
    min-inline-size: 0;
  }
  .helios-histogram__figure:where([compact] > *) {
    margin: 0;
    block-size: 100%;
  }
  .helios-histogram__figure:where([hidden]) {
    display: none;
  }
  .helios-histogram__caption {
    margin-block-end: 4px;
    color: var(--helios-ui-fg);
    font-weight: 600;
  }
  .helios-histogram__caption:where([hidden]) {
    display: none;
  }
  .helios-histogram__plot {
    display: block;
    inline-size: 100%;
    block-size: auto;
    max-block-size: 84px;
    overflow: visible;
  }
  .helios-histogram__plot:where([compact] *) {
    block-size: 100%;
    max-block-size: none;
  }
  .helios-histogram__bar {
    fill: var(--helios-ui-chart-ink, color-mix(in srgb, var(--helios-ui-status-info) 66%, var(--helios-ui-bg-solid)));
  }
  .helios-histogram__axis {
    stroke: var(--helios-ui-chart-grid, var(--helios-ui-border));
    stroke-width: 1;
  }
  .helios-histogram__label {
    font: 10px var(--helios-ui-font);
    fill: var(--helios-ui-muted);
  }
  .helios-histogram__empty {
    margin: 4px 0;
    color: var(--helios-ui-muted);
  }
  .helios-histogram__empty:where([hidden]) {
    display: none;
  }
`;
