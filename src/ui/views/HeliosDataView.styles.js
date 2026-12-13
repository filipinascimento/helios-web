import { css } from '../core/styles.js';

export const dataViewStyles = css`
  /* The summary: the type, then the two counts, on one line. */
  .helios-stat-list__list:where(.helios-data-view__summary *) {
    align-items: flex-start;
    gap: 4px clamp(12px, 3vw, 26px);
    margin: 2px 0;
  }
  .helios-stat-list__item:where(.helios-data-view__summary *) {
    gap: 3px;
  }
  /* Every value stands in a box of the height of a count, so that the type and the counts share a baseline. */
  .helios-stat-list__value:where(.helios-data-view__summary *) {
    display: flex;
    align-items: center;
    min-block-size: 24px;
    font-size: 1.15em;
    font-weight: 620;
    line-height: 1.2;
  }
  .helios-stat-list__value:where([data-touch] .helios-data-view__summary *) {
    min-block-size: max(36px, var(--helios-ui-touch-target, 36px));
  }
  .helios-stat-list__action:where(.helios-data-view__summary *) {
    min-inline-size: 44px;
    min-block-size: 24px;
    border: 0;
  }
  .helios-stat-list__action:where([data-touch] .helios-data-view__summary *) {
    min-block-size: max(36px, var(--helios-ui-touch-target, 36px));
  }
  .helios-data-view__value {
    font-variant-numeric: tabular-nums;
  }
  /* A table tab is the table alone: the body of the panel gives it all its height, and the table scrolls by itself. */
  .helios-panel__body:where(:has(> .helios-data-view__table)) {
    block-size: 100%;
  }
  .helios-data-view__table {
    min-block-size: 0;
  }
  /* The table fills a panel that has a height of its own (a window or a row whose height was chosen, a sheet).
     A panel as tall as its content has none: there the rows take at least what the table's own styles give
     them in that place (what they need, up to a share of the window), and more when the panel is taller. */
  .helios-data-table__viewport:where(.helios-data-view__table > *) {
    min-block-size: min(var(--helios-ui-table-height, 0px), 50dvh, 430px);
  }
  .helios-data-table__viewport:where([data-dock="top"] .helios-data-view__table > *, [data-dock="bottom"] .helios-data-view__table > *) {
    min-block-size: min(var(--helios-ui-table-height, 0px), 23dvh);
  }
  .helios-data-table__viewport:where([data-dock="sheet"] .helios-data-view__table > *) {
    min-block-size: min(var(--helios-ui-table-height, 0px), 84px);
  }
`;
