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
  .helios-dialog__box:where(:has(.helios-create-dialog__generator)) {
    --helios-ui-dialog-width: min(808px, 94vw);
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
  .helios-dialog__title:where(.helios-dialog__box:has(.helios-create-dialog__generator) > *) {
    padding-block-end: 12px;
    border-block-end: 1px solid var(--helios-ui-border);
    --helios-ui-icon-size: 23px;
    color: var(--helios-ui-accent);
  }
  .helios-dialog__actions:where(:has(.helios-create-dialog__random)) {
    padding-block-start: 12px;
    align-items: center;
    border-block-start: 1px solid var(--helios-ui-border);
  }
  .helios-button:where(.helios-dialog__actions:has(.helios-create-dialog__random) > *) {
    min-block-size: 34px;
    padding-inline: 16px;
  }
  .helios-create-dialog__random {
    margin-inline-end: auto;
    --helios-ui-label-col: auto;
    --helios-ui-control-col: 136px;
    --helios-ui-label-gap: 10px;
  }
  .helios-create-dialog__generator {
    display: grid;
    min-inline-size: 0;
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: "picker" "graph" "name" "params";
    gap: 12px;
    padding-block: 5px;
  }
  .helios-create-dialog__picker {
    grid-area: picker;
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    align-self: center;
    gap: 2px;
    border-radius: 8px;
    padding: 3px;
    background: var(--helios-ui-control-bg);
    --helios-ui-icon-size-rail: 27px;
    --helios-ui-tool-size: 52px;
  }
  .helios-icon-button:where(.helios-create-dialog__picker > *) {
    flex-direction: column;
    gap: 1px;
    min-inline-size: 0;
  }
  .helios-icon-button:where(.helios-create-dialog__picker > [aria-pressed="true"]) {
    color: var(--helios-ui-accent);
  }
  .helios-create-dialog__name {
    grid-area: name;
    align-self: end;
    font-size: 16px;
    font-weight: var(--helios-ui-font-weight-group);
    color: var(--helios-ui-fg-strong);
  }
  .helios-create-dialog__params {
    grid-area: params;
    display: grid;
    align-self: start;
    gap: 10px;
    min-inline-size: 0;
  }
  /* Let the number share the label's line and give the track its full width. */
  .helios-create-dialog__parameter {
    --helios-ui-label-col: minmax(0, 1fr);
    --helios-ui-control-col: 70px;
    --h-row-control-display: contents;
    --h-value-display: contents;
  }
  .helios-setting-row__label:where(.helios-create-dialog__parameter > *) {
    justify-self: start;
    text-align: start;
  }
  .helios-value-control__field:where(.helios-create-dialog__parameter *) {
    grid-area: 1 / 2;
  }
  .helios-value-control__slider:where(.helios-create-dialog__parameter *) {
    grid-area: 2 / 1 / auto / -1;
  }
  .helios-create-dialog__model {
    grid-area: graph;
    position: relative;
    box-sizing: border-box;
    place-self: center;
    inline-size: min(100%, clamp(126px, 100dvh - 634px, 240px));
    aspect-ratio: 1;
    background:
      radial-gradient(circle, color-mix(in srgb, var(--helios-ui-accent) 8%, transparent), transparent 74%),
      radial-gradient(circle, color-mix(in srgb, var(--helios-ui-muted) 16%, transparent) 0.7px, transparent 1px) center / 16px 16px,
      var(--helios-ui-control-bg);
    border-radius: 9px;
    border: 1px solid var(--helios-ui-border);
  }
  @container helios-generator (max-width: 380px) {
    .helios-create-dialog__random {
      --helios-ui-label-gap: 5px;
      --helios-ui-control-col: 126px;
    }
    .helios-button:where(.helios-dialog__actions:has(.helios-create-dialog__random) > *) {
      padding-inline: 9px;
    }
    .helios-create-dialog__params {
      gap: 4px;
    }
    .helios-create-dialog__generator {
      row-gap: 8px;
    }
  }
  @container helios-generator (width < 300px) {
    .helios-create-dialog__picker {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
  @container helios-generator (min-width: 590px) {
    .helios-create-dialog__generator {
      grid-template-columns: minmax(0, 1fr) minmax(306px, 1fr);
      grid-template-areas: "graph name" "graph picker" "graph params";
      grid-template-rows: auto auto auto;
      column-gap: 22px;
    }
    .helios-create-dialog__model {
      inline-size: min(100%, 320px);
    }
  }
  @container helios-generator (min-width: 726px) {
    .helios-create-dialog__generator {
      grid-template-columns: 88px minmax(0, 1fr) minmax(0, 1fr);
      grid-template-areas: "picker graph name" "picker graph params";
      grid-template-rows: auto auto;
      gap: 18px;
    }
    .helios-create-dialog__picker {
      grid-template-columns: 1fr;
      --helios-ui-tool-size: 42px;
    }
    .helios-icon-button:where(.helios-create-dialog__picker > *) {
      flex-direction: row;
      justify-content: start;
      gap: 7px;
      padding-inline-start: 8px;
    }
    .helios-create-dialog__params {
      gap: 14px;
    }
  }
  .helios-create-dialog__custom {
    display: block;
    padding: 0;
    background: transparent;
  }
  .helios-create-dialog__name:where(.helios-create-dialog__custom ~ *) {
    display: none;
  }
  .helios-create-dialog__generator:where(:has(.helios-create-dialog__custom)) {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto;
    grid-template-areas: "picker" "graph" "params";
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
