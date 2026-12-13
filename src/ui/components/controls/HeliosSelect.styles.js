import { css } from '../../core/styles.js';

export const selectStyles = css`
  .helios-select {
    display: flex;
    align-items: center;
    min-inline-size: 0;
    min-block-size: var(--helios-ui-target-min);
  }
  .helios-select:where([compact]) {
    display: inline-flex;
  }
  .helios-select__input {
    box-sizing: border-box;
    inline-size: 100%;
    min-inline-size: 0;
    block-size: var(--helios-ui-control-height);
    margin: 0;
    padding: var(--helios-ui-pad-control);
    border: var(--helios-ui-border-width) solid var(--helios-ui-control-border);
    border-radius: var(--helios-ui-radius-control);
    background-color: var(--helios-ui-control-bg);
    color: var(--helios-ui-control-fg);
    font: inherit;
    text-overflow: ellipsis;
    cursor: pointer;
  }
  :where(.helios-select[compact]) .helios-select__input {
    inline-size: auto;
  }
  .helios-select__input:where(:hover) {
    background-color: var(--helios-ui-control-bg-hover);
  }
  .helios-select__input:where(:disabled) {
    opacity: 1;
    cursor: default;
  }
  .helios-select__input:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
`;
