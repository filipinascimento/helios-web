import { css } from '../../core/styles.js';

export const valueControlStyles = css`
  .helios-value-control {
    /* Keep the track and field still as the value crosses into scientific notation. */
    display: var(--h-value-display, grid);
    grid-template-columns: minmax(30px, 1fr) minmax(42px, var(--h-value-width, 6.5em));
    align-items: center;
    gap: 5px;
    min-inline-size: 0;
    font-variant-numeric: tabular-nums;
  }
  .helios-value-control:where([data-accessory]) {
    grid-template-columns: minmax(30px, 1fr) minmax(42px, var(--h-value-width, 6.5em)) auto;
  }
  .helios-value-control:where([data-no-slider]) {
    grid-template-columns: minmax(0, 1fr);
  }
  .helios-value-control:where([data-no-slider][data-accessory]) {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .helios-value-control__field {
    --helios-ui-number-width: 100%;
  }
`;
