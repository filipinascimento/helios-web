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
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
`;
