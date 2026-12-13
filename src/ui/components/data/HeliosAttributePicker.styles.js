import { css } from '../../core/styles.js';

export const attributePickerStyles = css`
  .helios-attribute-picker {
    position: relative;
  }
  /* The dot of the chosen attribute, over the start of the closed select. */
  .helios-attribute-picker__mark {
    position: absolute;
    inset-block: 0;
    inset-inline-start: calc(var(--helios-ui-border-width) + 6px);
    display: flex;
    align-items: center;
    pointer-events: none;
  }
  .helios-attribute-picker__mark:where([hidden]) {
    display: none;
  }
  :where(.helios-attribute-picker[data-marked]) .helios-select__input {
    padding-inline-start: 18px;
  }
`;
