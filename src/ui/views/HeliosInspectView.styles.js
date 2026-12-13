import { css } from '../core/styles.js';

export const inspectViewStyles = css`
  /* A line of buttons: they wrap on a narrow panel instead of scrolling it sideways. */
  .helios-inspect-view__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-block: 4px 2px;
    min-inline-size: 0;
  }
  .helios-inspect-view__actions:where([hidden]) {
    display: none;
  }
  .helios-inspect-view__part:where([hidden]) {
    display: none;
  }
  .helios-inspect-view__count {
    display: block;
    margin-block: 2px 4px;
    color: var(--helios-ui-fg-strong);
    font-weight: 620;
    font-variant-numeric: tabular-nums;
  }
  .helios-inspect-view__grid {
    min-inline-size: 0;
  }
  .helios-inspect-view__builder {
    min-inline-size: 0;
  }
  /* Nodes or Edges, and the Enabled switch, at the top of the Filters group. */
  .helios-inspect-view__filter-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 4px 12px;
    min-inline-size: 0;
  }
  .helios-inspect-view__rules {
    display: grid;
    gap: 4px;
    margin-block: 4px;
    min-inline-size: 0;
  }
  .helios-inspect-view__rules:where([hidden]) {
    display: none;
  }
  .helios-inspect-view__rule {
    display: flex;
    align-items: center;
    gap: 8px;
    min-inline-size: 0;
    padding: 2px 0 2px 8px;
    border-inline-start: 2px solid var(--helios-ui-accent);
  }
  .helios-inspect-view__rule-text {
    flex: 1 1 auto;
    min-inline-size: 0;
    overflow-wrap: anywhere;
  }
`;
