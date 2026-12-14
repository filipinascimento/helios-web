import { css } from '../../core/styles.js';

export const numberFieldStyles = css`
  .helios-number-field {
    display: inline-flex;
    align-items: center;
    inline-size: var(--helios-ui-number-width, 53px);
    min-block-size: var(--helios-ui-target-min);
    max-inline-size: 100%;
    min-inline-size: 0;
    vertical-align: middle;
  }
  .helios-number-field__input {
    box-sizing: border-box;
    display: block;
    inline-size: 100%;
    min-inline-size: 0;
    block-size: var(--helios-ui-field-height);
    margin: 0;
    padding: 3px 4px;
    border: var(--helios-ui-border-width) solid var(--helios-ui-control-border);
    border-radius: var(--helios-ui-radius-control);
    background: var(--helios-ui-control-bg);
    color: var(--helios-ui-control-fg);
    font: inherit;
    font-variant-numeric: tabular-nums;
    text-align: end;
  }
  .helios-number-field__input:where(:hover) {
    background: var(--helios-ui-control-bg-hover);
  }
  .helios-number-field__input:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
  .helios-number-field__input:where([aria-invalid="true"]) {
    border-color: var(--helios-ui-danger);
  }
  .helios-number-field__input:where(:disabled) {
    opacity: 1;
  }
`;
