import { css } from '../core/styles.js';

export const viewStyles = css`
  /* In a panel the view draws into the panel's body and is itself hidden. On its own it is a block. */
  .helios-view {
    display: block;
    color: var(--helios-ui-fg);
    font-family: var(--helios-ui-font);
    font-size: var(--helios-ui-font-size);
    line-height: var(--helios-ui-line-height);
  }
  .helios-view:where([hidden]) {
    display: none;
  }
  .helios-view__submit {
    display: grid;
    grid-template-columns: var(--helios-ui-label-col) var(--helios-ui-control-col);
    column-gap: var(--helios-ui-label-gap, 14px);
    margin-block: 4px 2px;
  }
  .helios-button:where(.helios-view__submit > *) {
    grid-column: 2;
    inline-size: 100%;
    min-inline-size: 0;
    overflow-wrap: anywhere;
  }
  .helios-view__note {
    margin: 0;
    padding: 8px 2px;
    color: var(--helios-ui-muted);
  }
  .helios-view__error {
    display: grid;
    justify-items: start;
    gap: 6px;
    padding: 8px 2px;
  }
  .helios-view__error-title {
    margin: 0;
    color: var(--helios-ui-fg-strong);
    font-weight: 620;
  }
  .helios-view__error-message {
    margin: 0;
    color: var(--helios-ui-muted);
    overflow-wrap: anywhere;
  }
`;
