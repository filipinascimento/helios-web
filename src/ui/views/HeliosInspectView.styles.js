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
  /*
   * The pressed option of the Inspector's scope switch. The 0.12 tokens --helios-inspector-pressed-bg and
   * --helios-inspector-pressed-fg (a 0.12 name, kept until 1.0) are read first, with the theme's tokens as the
   * fallback. They are resolved on the group, where the theme's tokens have their own values, and handed to the
   * switch as the tokens its pressed option reads.
   */
  .helios-inspect-view__scope {
    --helios-inspect-view-pressed-bg: var(--helios-inspector-pressed-bg, var(--helios-ui-selected-bg));
    --helios-inspect-view-pressed-fg: var(--helios-inspector-pressed-fg, var(--helios-ui-selected-fg));
  }
  .helios-inspect-view__scope-switch {
    --helios-ui-selected-bg: var(--helios-inspect-view-pressed-bg);
    --helios-ui-selected-fg: var(--helios-inspect-view-pressed-fg);
  }
  .helios-inspect-view__grid {
    min-inline-size: 0;
  }
  .helios-inspect-view__builder {
    min-inline-size: 0;
  }
  /* Nodes or Edges, and at the end of the row the list that adds a filter, at the top of the Filters group. */
  .helios-inspect-view__filter-top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 4px 12px;
    min-inline-size: 0;
  }
  /* What the filter leaves, under the switch. */
  .helios-inspect-view__filter-result {
    margin: 0;
    min-inline-size: 0;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  .helios-inspect-view__filter-result:where([hidden]) {
    display: none;
  }
  /* The cards of the filters and of the selection rules: as wide as the panel. */
  .helios-inspect-view__rule-list {
    margin-block: 6px;
  }
  .helios-inspect-view__rule-list:where([hidden]) {
    display: none;
  }
  /* "Apply to" and the component size, under the cards, with a line above. */
  .helios-inspect-view__filter-options {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
    margin-block-start: 4px;
    padding-block-start: 6px;
    border-block-start: var(--helios-ui-border-width) solid var(--helios-ui-border);
  }
  /* What the filter leaves, and "Clear filters" at the end of the row. */
  .helios-inspect-view__filter-foot {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 4px 12px;
    min-inline-size: 0;
    margin-block-start: 4px;
  }
`;
