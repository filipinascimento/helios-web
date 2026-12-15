import { css } from '../../core/styles.js';

export const segmentedStyles = css`
  .helios-segmented {
    box-sizing: border-box;
    display: inline-flex;
    /* Options that do not fit in one row take more rows; a word is broken only where one option alone is wider
       than the control. The lines between options are their outlines, which lie in the gaps, so a row that wraps
       has its lines too; the control cuts them at its own rounded border. */
    flex-wrap: wrap;
    gap: var(--helios-ui-border-width);
    align-items: stretch;
    max-inline-size: 100%;
    min-inline-size: 0;
    border: var(--helios-ui-border-width) solid var(--helios-ui-border);
    border-radius: 5px;
    overflow: clip;
    background: var(--helios-ui-control-bg);
    vertical-align: middle;
  }
  .helios-segmented__option {
    box-sizing: border-box;
    flex: 1 1 auto;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    min-inline-size: 0;
    /* A composite that needs a smaller control sets the three --helios-ui-segmented-* properties. */
    min-block-size: var(--helios-ui-segmented-height, max(25px, calc(var(--helios-ui-target-min) - 2px)));
    padding: var(--helios-ui-segmented-pad, 3px 6px);
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-segmented-font-size, var(--helios-ui-font-size-small));
    line-height: 1.15;
    text-align: center;
    overflow-wrap: break-word;
    outline: var(--helios-ui-border-width) solid var(--helios-ui-border);
    cursor: pointer;
    user-select: none;
    -webkit-user-select: none;
    --helios-ui-icon-size: 14px;
  }
  /* The one case in which a word is broken: an option that is alone in its row and still wider than the control. */
  .helios-segmented__label {
    min-inline-size: 0;
  }
  .helios-segmented__option:where(:hover) {
    color: var(--helios-ui-fg);
  }
  .helios-segmented__option:where([aria-checked="true"]) {
    background: var(--helios-ui-selected-bg);
    color: var(--helios-ui-selected-fg);
    box-shadow: inset 0 -2px var(--helios-ui-selected-border);
  }
  .helios-segmented__option:where([aria-disabled="true"]) {
    cursor: default;
  }
  .helios-segmented__option:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: -2px;
    z-index: 1;
  }
  @media (forced-colors: active) {
    .helios-segmented__option:where([aria-checked="true"]) { background: Highlight; color: HighlightText; forced-color-adjust: none; }
  }
`;
