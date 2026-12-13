import { css } from '../../core/styles.js';

export const searchFieldStyles = css`
  .helios-search-field {
    --h-field-border: 0;
    --h-field-bg: transparent;
    --h-field-outline: none;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 4px;
    min-block-size: max(var(--helios-ui-control-height), var(--helios-ui-target-min));
    padding-inline: 6px 2px;
    border: var(--helios-ui-border-width) solid var(--helios-ui-control-border);
    border-radius: var(--helios-ui-radius-control);
    background: var(--helios-ui-control-bg);
    color: var(--helios-ui-muted);
    --helios-ui-icon-size: 14px;
  }
  .helios-search-field:where(:hover) {
    background: var(--helios-ui-control-bg-hover);
  }
  .helios-search-field:where(:has(:focus-visible)) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
  .helios-search-field__input {
    flex: 1 1 auto;
    block-size: auto;
    min-block-size: 0;
    padding: 2px 0;
  }
  .helios-search-field__count {
    flex: none;
    font-size: var(--helios-ui-font-size-tiny);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .helios-search-field__count:where(:empty) {
    display: none;
  }
  .helios-search-field__clear {
    flex: none;
    display: grid;
    place-items: center;
    inline-size: max(20px, calc(var(--helios-ui-target-min) - 4px));
    block-size: max(20px, calc(var(--helios-ui-target-min) - 4px));
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: var(--helios-ui-radius-control);
    background: transparent;
    color: inherit;
    cursor: pointer;
  }
  .helios-search-field__clear:where(:hover) {
    background: var(--helios-ui-hover);
    color: var(--helios-ui-fg);
  }
  .helios-search-field__clear:where([hidden]) {
    display: none;
  }
`;
