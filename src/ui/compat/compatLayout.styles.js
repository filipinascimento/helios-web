import { css } from '../core/styles.js';

// The few boxes the deprecated 0.12 classes put around the new components: the tabbed panel and the panel stack.
export const compatLayoutStyles = css`
  .helios-compat-tabs {
    display: flex;
    flex-direction: column;
    gap: var(--helios-ui-gap-row, 6px);
    min-inline-size: 0;
  }
  .helios-compat-tabs__head {
    display: flex;
    align-items: center;
    gap: var(--helios-ui-gap-row, 6px);
    min-inline-size: 0;
  }
  .helios-compat-tabs__bar {
    flex: 1 1 auto;
    min-inline-size: 0;
  }
  .helios-compat-tabs__end {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: var(--helios-ui-gap-row, 6px);
  }
  .helios-compat-tabs__end:where(:empty) {
    display: none;
  }
  .helios-compat-tabs__content {
    min-inline-size: 0;
  }
  .helios-compat-tabs__panel:where([hidden]) {
    display: none;
  }
  .helios-compat-stack {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-inline-size: 0;
  }
`;
