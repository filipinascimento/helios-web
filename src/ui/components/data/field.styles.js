import { css } from '../../core/styles.js';

/**
 * The mark of an attribute's name: a dot of the attribute's colour before
 * the name (`markField`). Every component that shows attribute names adopts
 * this sheet, so the mark is the same everywhere.
 */
export const fieldStyles = css`
  .helios-field::before {
    content: '';
    display: inline-block;
    flex: none;
    inline-size: 6px;
    block-size: 6px;
    margin-inline-end: 5px;
    border-radius: 50%;
    background: var(--helios-ui-field-color, currentColor);
    vertical-align: middle;
  }
`;
