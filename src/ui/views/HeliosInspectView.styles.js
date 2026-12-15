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
  /* Nodes or Edges, and the Enabled switch, at the top of the Filters group. */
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
