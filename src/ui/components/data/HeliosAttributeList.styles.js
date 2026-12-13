import { css } from '../../core/styles.js';

export const attributeListStyles = css`
  .helios-attribute-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-inline-size: 0;
  }
  .helios-attribute-list__table {
    inline-size: 100%;
    table-layout: fixed;
    border-spacing: 0;
    border-collapse: separate;
  }
  .helios-attribute-list__table:where([hidden]),
  .helios-attribute-list__empty:where([hidden]),
  .helios-attribute-list__field:where([hidden]) {
    display: none;
  }
  .helios-attribute-list__heading,
  .helios-attribute-list__cell {
    box-sizing: border-box;
    padding: 5px 6px;
    border-block-end: 1px solid var(--helios-ui-border);
    text-align: start;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .helios-attribute-list__heading {
    block-size: var(--helios-ui-table-head-height, 31px);
    background: var(--helios-ui-table-head-bg, var(--helios-ui-header-bg));
    color: var(--helios-ui-muted);
    font-weight: 500;
  }
  .helios-attribute-list__cell {
    block-size: var(--helios-ui-table-row-height, 28px);
    padding-block: 2px;
  }
  .helios-attribute-list__row:where([data-key]) {
    cursor: pointer;
  }
  .helios-attribute-list__row:where([data-key]:hover) {
    background: var(--helios-ui-table-hover, var(--helios-ui-hover));
  }
  .helios-attribute-list__row:where([data-active]) {
    background: var(--helios-ui-table-selected-bg, var(--helios-ui-selected-bg));
  }
  .helios-attribute-list__name {
    display: inline-flex;
    align-items: center;
    max-inline-size: 100%;
    margin: 0;
    padding: 2px;
    border: 0;
    border-radius: var(--helios-ui-radius-control);
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
  }
  .helios-attribute-list__name:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: -1px;
  }
  .helios-attribute-list__empty {
    margin: 0;
    padding: 4px 6px;
    color: var(--helios-ui-muted);
  }
  .helios-attribute-list__fact {
    overflow-wrap: anywhere;
  }
  .helios-attribute-list__sample {
    margin-block: 4px;
  }
  .helios-attribute-list__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-inline-size: 0;
  }
  .helios-attribute-list__actions:where(:empty) {
    display: none;
  }
`;
