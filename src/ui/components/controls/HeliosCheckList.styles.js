import { css } from '../../core/styles.js';

export const checkListStyles = css`
  .helios-check-list {
    display: grid;
    gap: 1px;
    min-inline-size: 0;
  }
  .helios-check-list__item {
    display: flex;
    align-items: center;
    gap: 7px;
    min-inline-size: 0;
    min-block-size: max(24px, var(--helios-ui-target-min));
    padding: 1px 2px;
    border-radius: var(--helios-ui-radius-control);
    color: var(--helios-ui-fg);
    cursor: pointer;
  }
  .helios-check-list__item:where(:hover) {
    background: var(--helios-ui-hover);
  }
  .helios-check-list__item:where([data-disabled]) {
    color: var(--helios-ui-muted);
    cursor: default;
  }
  .helios-check-list__item:where([data-all]) {
    font-weight: var(--helios-ui-font-weight-label);
  }
  .helios-check-list__box {
    flex: none;
    inline-size: 14px;
    block-size: 14px;
    margin: 0;
    accent-color: var(--helios-ui-active);
  }
  .helios-check-list__box:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
  .helios-check-list__text {
    flex: 1 1 auto;
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* The number of elements with the choice, at the end of its row. */
  .helios-check-list__count {
    flex: none;
    margin-inline-start: auto;
    padding-inline-start: 6px;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
    font-variant-numeric: tabular-nums;
  }
  .helios-check-list__count:where([hidden]) {
    display: none;
  }
  /* The summary line: "N of M selected" at the start, All and None at the end. */
  .helios-check-list__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-inline-size: 0;
    min-block-size: max(24px, var(--helios-ui-target-min));
    padding: 0 2px 2px;
  }
  .helios-check-list__summary {
    min-inline-size: 0;
    overflow: hidden;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .helios-check-list__actions {
    display: inline-flex;
    flex: none;
    gap: 2px;
  }
`;
