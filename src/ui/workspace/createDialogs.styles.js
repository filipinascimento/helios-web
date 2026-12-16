import { css } from '../core/styles.js';

/** The content of the dialogs that create a network: "New workspace", "Generate network" and "Import tables". */
export const createDialogStyles = css`
  .helios-create-dialog {
    display: grid;
    gap: var(--helios-ui-gap-row, 6px);
    min-inline-size: 0;
  }
  .helios-dialog__box:where(:has(.helios-create-dialog__model, .helios-create-dialog__files)) {
    --helios-ui-surface-bg: var(--helios-ui-bg-solid);
    --helios-ui-dialog-width: min(480px, 94vw);
  }
  .helios-dialog__box:where(:has(.helios-create-dialog__model:not([hidden]))) {
    --helios-ui-dialog-width: min(720px, 94vw);
    container: helios-generator / inline-size;
  }
  .helios-create-dialog__files {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  .helios-create-dialog__drop {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
    padding: 16px 6px 12px;
    min-inline-size: 0;
    border: 1px dashed var(--helios-ui-border-strong);
    border-radius: var(--helios-ui-radius);
    background: var(--helios-ui-control-bg);
    --helios-ui-icon-size: 26px;
  }
  .helios-icon:where(.helios-create-dialog__drop > *) {
    color: var(--helios-ui-accent);
  }
  .helios-create-dialog__drop:where([data-drag]) {
    border-color: var(--helios-ui-accent);
    background: var(--helios-ui-selected-bg);
  }
  .helios-create-dialog__sample {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 6px;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
  }
  .helios-button:where(.helios-create-dialog__sample > *) {
    margin-inline-start: auto;
  }
  .helios-create-dialog__model {
    position: relative;
    box-sizing: border-box;
    place-self: center;
    inline-size: min(100%, clamp(112px, 40dvh - 110px, 260px));
    aspect-ratio: 1;
    background: var(--helios-ui-control-bg);
    border-radius: var(--helios-ui-radius);
    border: 1px solid var(--helios-ui-border);
  }
  @container helios-generator (min-width: 620px) {
    .helios-create-dialog:where(:has(> .helios-create-dialog__model)) {
      grid-template-columns: minmax(360px, 1fr) minmax(0, 260px);
      grid-template-rows: max-content auto;
      align-items: center;
      column-gap: 18px;
    }
    .helios-create-dialog:where(.helios-create-dialog > *) {
      align-self: stretch;
      align-content: space-evenly;
      align-items: center;
    }
    .helios-create-dialog__model {
      grid-column: 2;
      grid-row: 1 / 3;
      inline-size: 100%;
    }
    .helios-create-dialog__error {
      grid-column: 1 / -1;
    }
  }
  .helios-create-dialog__graph {
    position: absolute;
    inset: 0;
    display: block;
    inline-size: 100%;
    block-size: 100%;
    color: var(--helios-ui-accent);
  }
  .helios-create-dialog__count {
    position: absolute;
    inset-inline-end: 4px;
    inset-block-end: 4px;
    padding: 2px 6px;
    background: var(--helios-ui-control-bg);
    color: var(--helios-ui-muted);
    border-radius: var(--helios-ui-radius);
    font-size: var(--helios-ui-font-size-small);
  }
  .helios-create-dialog__help {
    align-self: center;
    text-wrap: balance;
  }
  .helios-create-dialog__help::after {
    content: "?" / "";
    display: inline-grid;
    place-items: center;
    border: 1px solid currentColor;
    border-radius: 50%;
    inline-size: 12px;
    block-size: 12px;
    margin-inline-start: 5px;
    color: var(--helios-ui-muted);
    font-size: 10px;
    line-height: 1;
    cursor: help;
  }
  .helios-create-dialog__seed {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    gap: 5px;
  }
  .helios-create-dialog__file-name {
    max-inline-size: 100%;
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
