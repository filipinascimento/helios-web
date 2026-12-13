import { css } from '../../core/styles.js';

export const textFieldStyles = css`
  .helios-text-field {
    display: flex;
    align-items: center;
    min-inline-size: 0;
    min-block-size: var(--helios-ui-target-min);
  }
  .helios-text-field__input {
    box-sizing: border-box;
    display: block;
    inline-size: 100%;
    min-inline-size: 0;
    block-size: var(--helios-ui-control-height);
    margin: 0;
    padding: var(--helios-ui-pad-control);
    border: var(--h-field-border, var(--helios-ui-border-width) solid var(--helios-ui-control-border));
    border-radius: var(--helios-ui-radius-control);
    background: var(--h-field-bg, var(--helios-ui-control-bg));
    color: var(--helios-ui-control-fg);
    font: inherit;
    resize: none;
  }
  .helios-text-field__input:where(:hover) {
    background: var(--h-field-bg, var(--helios-ui-control-bg-hover));
  }
  .helios-text-field__input:where(:focus-visible) {
    outline: var(--h-field-outline, var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring));
    outline-offset: 1px;
  }
  .helios-text-field__input:where([aria-invalid="true"]) {
    border-color: var(--helios-ui-danger);
  }
  .helios-text-field__input:where(:disabled) {
    opacity: 1;
  }
  .helios-text-field__input::placeholder {
    color: var(--helios-ui-muted);
    opacity: 0.8;
  }
`;
