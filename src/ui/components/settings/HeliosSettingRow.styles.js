import { css } from '../../core/styles.js';

export const settingRowStyles = css`
  .helios-setting-row {
    box-sizing: border-box;
    display: grid;
    grid-template-columns: var(--helios-ui-label-col) var(--helios-ui-control-col);
    align-items: center;
    column-gap: var(--helios-ui-label-gap, 14px);
    min-block-size: var(--helios-ui-row-height);
    min-inline-size: 0;
  }
  /* The label stands at the top with a padding that centres its first line on the row height, so it is
     centred beside a control of one row and stays at the first row of a taller one. */
  .helios-setting-row__label {
    align-self: start;
    min-inline-size: 0;
    padding-block: max(0px, calc((var(--helios-ui-row-height) - var(--helios-ui-font-size) * var(--helios-ui-line-height)) / 2));
    color: var(--helios-ui-label);
    font-size: var(--helios-ui-font-size);
    font-weight: var(--helios-ui-font-weight-label);
    line-height: var(--helios-ui-line-height);
    text-align: end;
    overflow-wrap: break-word;
    cursor: default;
    user-select: none;
    -webkit-user-select: none;
  }
  .helios-setting-row__label:where(:empty) {
    display: none;
  }
  :where(.helios-setting-row:has(> .helios-setting-row__control > [aria-disabled="true"])) .helios-setting-row__label {
    opacity: var(--helios-ui-disabled-opacity);
  }
  .helios-setting-row__control {
    display: var(--h-row-control-display, grid);
    grid-template-columns: minmax(0, 1fr);
    align-items: center;
    row-gap: 4px;
    min-inline-size: 0;
    /* A number field alone in a row takes the column, as a text field does. */
    --helios-ui-number-width: 100%;
  }
  .helios-setting-row__accessory {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .helios-setting-row:where([data-accessory]) {
    grid-template-columns: var(--helios-ui-label-col) var(--helios-ui-control-col) auto;
  }

  .helios-setting-row:where([layout="spread"]) {
    display: flex;
    justify-content: space-between;
    gap: var(--helios-ui-label-gap, 14px);
  }
  :where(.helios-setting-row[layout="spread"]) .helios-setting-row__label {
    flex: 1 1 auto;
    align-self: center;
    text-align: start;
  }
  :where(.helios-setting-row[layout="spread"]) .helios-setting-row__control {
    flex: 0 1 auto;
    grid-template-columns: auto;
    --helios-ui-number-width: 53px;
  }

  .helios-setting-row:where([layout="stacked"]) {
    grid-template-columns: minmax(0, 1fr);
    row-gap: 2px;
    padding-block: 3px;
  }
  :where(.helios-setting-row[layout="stacked"]) .helios-setting-row__label {
    padding-block: 0;
    text-align: start;
  }

  .helios-setting-row:where([layout="bare"]) {
    grid-template-columns: minmax(0, 1fr);
  }
  :where(.helios-setting-row[layout="bare"]) .helios-setting-row__label {
    display: none;
  }

  /* Give interval tracks and palette previews room in a narrow group. */
  @container helios-settings (max-width: 335px) {
    .helios-setting-row:where(:not([layout]), [layout="columns"]):where(:has(.helios-interval, .helios-palette-picker)) {
      grid-template-columns: minmax(0, 1fr);
      --h-interval-field: clamp(4em, 50% - 28px, 6.4em);
      padding-block: 3px;
    }
    :where(.helios-setting-row:is(:not([layout]), [layout="columns"]):has(.helios-interval, .helios-palette-picker)) .helios-setting-row__label {
      text-align: start;
      padding-block: 0 2px;
    }
  }
  /* In a group too narrow for two columns the control goes below the label. */
  @container helios-settings (max-width: 149.9px) {
    .helios-setting-row:where(:not([layout]), [layout="columns"]) {
      grid-template-columns: minmax(0, 1fr);
      row-gap: 2px;
      padding-block: 3px;
    }
    :where(.helios-setting-row:not([layout]), .helios-setting-row[layout="columns"]) .helios-setting-row__label {
      padding-block: 0;
      text-align: start;
    }
  }
`;
