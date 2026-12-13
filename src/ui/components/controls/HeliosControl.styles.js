import { css } from '../../core/styles.js';

/** Rules shared by every control: the disabled, read-only and focused states. */
export const controlStyles = css`
  .helios-control {
    box-sizing: border-box;
    color: var(--helios-ui-fg);
    font: inherit;
    -webkit-tap-highlight-color: transparent;
  }
  .helios-control:where([aria-disabled="true"]) {
    opacity: var(--helios-ui-disabled-opacity);
    cursor: default;
  }
  /* A disabled composite dims as one: its parts do not dim a second time. */
  :where(.helios-control[aria-disabled="true"]) .helios-control:where([aria-disabled="true"]) {
    opacity: 1;
  }
  .helios-control:where([aria-busy="true"]) {
    cursor: progress;
  }
  .helios-control:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: var(--helios-ui-focus-offset);
  }
`;
