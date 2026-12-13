import { css } from '../core/styles.js';

/** The content of the dialogs that create a network: "New workspace", "Generate network" and "Import tables". */
export const createDialogStyles = css`
  .helios-create-dialog {
    display: grid;
    gap: var(--helios-ui-gap-row, 6px);
    min-inline-size: 0;
  }
  .helios-create-dialog__file {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-inline-size: 0;
  }
  .helios-create-dialog__file-name {
    flex: 1 1 8em;
    min-inline-size: 0;
    color: var(--helios-ui-muted, var(--helios-ui-fg));
    font-size: var(--helios-ui-font-size-small);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .helios-create-dialog__status {
    margin: 4px 0 0;
    color: var(--helios-ui-muted, var(--helios-ui-fg));
    font-size: var(--helios-ui-font-size-small);
    overflow-wrap: anywhere;
  }
  .helios-create-dialog__status:where(:empty) {
    display: none;
  }
  .helios-create-dialog__progress {
    inline-size: 100%;
    accent-color: var(--helios-ui-accent);
  }
  .helios-create-dialog__progress:where([hidden]) {
    display: none;
  }
  .helios-create-dialog__preview {
    display: grid;
    gap: var(--helios-ui-gap-row, 6px);
    min-inline-size: 0;
  }
  .helios-create-dialog__preview:where([hidden]) {
    display: none;
  }
  .helios-create-dialog__sheet {
    max-inline-size: 100%;
    overflow-x: auto;
    overscroll-behavior-x: contain;
  }
  .helios-create-dialog__error {
    margin: 4px 0 0;
    color: var(--helios-ui-danger);
    font-size: var(--helios-ui-font-size-small);
    overflow-wrap: anywhere;
  }
  .helios-create-dialog__error:where([hidden]) {
    display: none;
  }
`;
