import { css } from '../../core/styles.js';

export const barStyles = css`
  .helios-bar {
    position: relative;
    display: flex;
    box-sizing: border-box;
    min-inline-size: 0;
    min-block-size: 0;
  }
  .helios-bar:where([hidden]) {
    display: none;
  }
  .helios-bar__track {
    display: flex;
    flex: 1 1 auto;
    align-items: stretch;
    /* A bar that stands at the end of its place lays its items out from there: the edit row of the canvas toolbar. */
    justify-content: var(--helios-bar-justify, flex-start);
    box-sizing: border-box;
    min-inline-size: 0;
    min-block-size: 0;
    gap: var(--helios-bar-gap, 2px);
  }
  .helios-bar__track:where([data-orientation="vertical"]) {
    flex-direction: column;
  }
  .helios-bar__track:where([data-overflow="wrap"]) {
    flex-wrap: wrap;
  }
  .helios-bar__track:where([data-overflow="scroll"]) {
    overflow: auto hidden;
    overscroll-behavior: contain;
    scrollbar-width: none;
  }
  .helios-bar__track:where([data-overflow="scroll"])::-webkit-scrollbar {
    display: none;
  }
  .helios-bar__track:where([data-overflow="scroll"][data-orientation="vertical"]) {
    overflow: hidden auto;
  }
  .helios-bar__track:where([data-overflow="none"], [data-overflow="menu"]) {
    overflow: hidden;
  }
  /* A bar that draws no lines between its groups sets the display of its separators to none. */
  .helios-bar__separator {
    display: var(--helios-bar-separator-display, block);
    flex: none;
    align-self: stretch;
    inline-size: var(--helios-ui-border-width);
    margin-inline: 3px;
    background: var(--helios-ui-border);
  }
  .helios-bar__separator:where([aria-orientation="horizontal"]) {
    inline-size: auto;
    block-size: var(--helios-ui-border-width);
    margin-inline: 0;
    margin-block: 3px;
  }
`;
