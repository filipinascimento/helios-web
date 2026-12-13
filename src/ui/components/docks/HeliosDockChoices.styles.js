import { css } from '../../core/styles.js';

export const dockChoicesStyles = css`
  /* The places a panel can be in, in two columns. */
  .helios-dock-choices {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    gap: 5px;
    box-sizing: border-box;
    min-inline-size: 0;
  }
  .helios-dock-choices__option {
    display: flex;
    box-sizing: border-box;
    align-items: center;
    gap: 8px;
    min-inline-size: 0;
    min-block-size: 42px;
    padding: 6px 8px;
    border: var(--helios-ui-border-width) solid var(--helios-ui-border);
    border-radius: 4px;
    background: var(--helios-ui-control-bg);
    color: var(--helios-ui-fg);
    font-size: var(--helios-ui-font-size);
    line-height: 1.2;
    text-align: start;
    cursor: pointer;
    user-select: none;
    -webkit-user-select: none;
  }
  .helios-dock-choices__option:where(:hover) {
    background: var(--helios-ui-hover);
  }
  .helios-dock-choices__option:where([aria-checked="true"]) {
    border-color: var(--helios-ui-selected-border);
    background: var(--helios-ui-selected-bg);
    color: var(--helios-ui-selected-fg);
  }
  .helios-dock-choices__option:where([aria-disabled="true"]) {
    color: var(--helios-ui-muted);
    cursor: default;
  }
  .helios-dock-choices__option:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
  /* A small picture of the workspace, with the place filled. */
  .helios-dock-choices__diagram {
    position: relative;
    display: block;
    box-sizing: border-box;
    flex: none;
    inline-size: 26px;
    block-size: 19px;
    border: 1px solid var(--helios-ui-muted);
    border-radius: 2px;
  }
  .helios-dock-choices__fill {
    position: absolute;
    inset: 2px 14px 2px 2px;
    background: currentColor;
    opacity: 0.75;
  }
  .helios-dock-choices__fill:where([data-place="right"]) {
    inset: 2px 2px 2px 14px;
  }
  .helios-dock-choices__fill:where([data-place="top"]) {
    inset: 2px 2px 10px;
  }
  .helios-dock-choices__fill:where([data-place="bottom"]) {
    inset: 10px 2px 2px;
  }
  .helios-dock-choices__fill:where([data-place="float"]) {
    inset: 4px 6px;
  }
  .helios-dock-choices__label {
    min-inline-size: 0;
    overflow-wrap: anywhere;
  }
  @media (forced-colors: active) {
    .helios-dock-choices__option:where([aria-checked="true"]) { background: Highlight; color: HighlightText; forced-color-adjust: none; }
  }
`;
