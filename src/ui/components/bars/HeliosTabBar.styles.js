import { css } from '../../core/styles.js';

export const tabBarStyles = css`
  .helios-tab-bar {
    --helios-bar-gap: 2px;
    max-inline-size: 100%;
  }
  /* On one line with a title and actions the bar is as wide as its tabs: the
     header measures whether the line fits. */
  .helios-tab-bar:where([data-tab-layout="inline"] *) {
    inline-size: max-content;
    max-inline-size: none;
  }
  .helios-tab-bar__tab {
    appearance: none;
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: center;
    gap: 4px;
    box-sizing: border-box;
    min-block-size: var(--helios-ui-tab-height);
    min-inline-size: var(--helios-ui-target-min);
    margin: 0;
    padding: 3px 6px;
    border: 1px solid transparent;
    border-radius: 4px;
    background: transparent;
    color: var(--helios-ui-fg);
    font: inherit;
    font-size: var(--helios-ui-font-size-small);
    line-height: 1.1;
    cursor: pointer;
    user-select: none;
    -webkit-user-select: none;
    -webkit-tap-highlight-color: transparent;
    --helios-ui-icon-size: 15px;
  }
  .helios-tab-bar__tab:where([hidden]) {
    display: none;
  }
  .helios-tab-bar__tab:where(:hover) {
    background: var(--helios-ui-hover);
  }
  .helios-tab-bar__tab:where([aria-selected="true"]) {
    border-color: var(--helios-ui-tab-border, var(--helios-ui-selected-border));
    background: var(--helios-ui-tab-bg, var(--helios-ui-selected-bg));
    color: var(--helios-ui-tab-fg, var(--helios-ui-selected-fg));
  }
  .helios-tab-bar__tab:where([aria-disabled="true"]) {
    opacity: var(--helios-ui-disabled-opacity);
    cursor: default;
  }
  .helios-tab-bar__tab:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    /* Inside the bar, so that the ring is not cut where the bar scrolls. */
    outline-offset: -3px;
  }
  .helios-tab-bar__label {
    white-space: nowrap;
  }
  /* Icons only: a tab with an icon hides its label. A tab without one keeps it. */
  :where(.helios-tab-bar[data-icons-only]) .helios-tab-bar__label:where([data-hideable]) {
    display: none;
  }
  /* In a bar on a line of its own the icon tabs share the width, as one strip. */
  :where(.helios-tab-bar[data-icons-only]) .helios-tab-bar__tab:where([data-has-icon]) {
    flex: 1 0 0;
    min-inline-size: max(34px, var(--helios-ui-target-min));
    --helios-ui-icon-size: 18px;
  }
  /* On one line with a title and actions each icon tab has a fixed width. */
  :where([data-tab-layout="inline"] .helios-tab-bar[data-icons-only]) .helios-tab-bar__tab:where([data-has-icon]) {
    flex: 0 0 max(28px, var(--helios-ui-target-min));
    min-inline-size: max(28px, var(--helios-ui-target-min));
    padding: 3px;
  }
  @media (forced-colors: active) {
    .helios-tab-bar__tab:where([aria-selected="true"]) {
      border-color: Highlight;
      background: Highlight;
      color: HighlightText;
      forced-color-adjust: none;
    }
  }
`;
