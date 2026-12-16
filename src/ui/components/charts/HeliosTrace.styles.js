import { css } from '../../core/styles.js';

export const traceStyles = css`
  /* The columns of a value control: the trace over the width of a slider, the reading over that of its number field. */
  .helios-trace {
    display: grid;
    grid-template-columns: minmax(30px, 1fr) minmax(42px, var(--h-value-width, 6.5em));
    align-items: center;
    gap: 5px;
    min-inline-size: 0;
    font-variant-numeric: tabular-nums;
  }
  .helios-trace__chart {
    display: block;
    inline-size: 100%;
    min-inline-size: 0;
    block-size: 20px;
    border-block-end: 1px solid var(--helios-ui-border);
  }
  .helios-trace__rules {
    fill: none;
    stroke: var(--helios-ui-border);
    stroke-width: 1;
    opacity: 0.45;
  }
  .helios-trace__line {
    fill: none;
    stroke: var(--helios-ui-trace);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  /* A stroke with round ends and no length: a dot that stays round in a stretched box. */
  .helios-trace__dot {
    fill: none;
    stroke: var(--helios-ui-trace-warm);
    stroke-width: 3.4;
    stroke-linecap: round;
  }
  .helios-trace__reading {
    min-inline-size: 0;
    padding-inline: 5px;
    overflow: hidden;
    color: var(--helios-ui-fg);
    font-size: var(--helios-ui-font-size);
    text-align: end;
    white-space: nowrap;
  }
`;
