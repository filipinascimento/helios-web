import { css } from '../../core/styles.js';

/** The content of the dialog "Manage workspace". */
export const manageDialogStyles = css`
  .helios-manage-dialog {
    display: grid;
    gap: var(--helios-ui-gap-row, 6px);
    min-inline-size: 0;
  }
  .helios-manage-dialog__error {
    margin: 4px 0 0;
    color: var(--helios-ui-danger);
    font-size: var(--helios-ui-font-size-small);
    overflow-wrap: anywhere;
  }
  .helios-manage-dialog__error:where([hidden]) {
    display: none;
  }
`;
