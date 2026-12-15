import { css } from '../../core/styles.js';

export const valueControlStyles = css`
  .helios-value-control {
    display: grid;
    grid-template-columns: minmax(30px, 1fr) minmax(42px, var(--h-value-width, 4.1em));
    align-items: center;
    gap: 5px;
    min-inline-size: 0;
    font-variant-numeric: tabular-nums;
  }
  .helios-value-control:where(:has(> [data-scientific])) {
    --h-value-width: 6.5em;
  }
  .helios-value-control:where([data-accessory]) {
    grid-template-columns: minmax(30px, 1fr) minmax(42px, var(--h-value-width, 4.1em)) auto;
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
