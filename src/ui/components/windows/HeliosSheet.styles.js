import { css } from '../../core/styles.js';

export const sheetStyles = css`
  /* A row at the bottom of a column. Its limits are shares of the space it
     lies in: of the nearest size container (a workspace), else of the viewport. */
  .helios-sheet {
    position: relative;
    z-index: var(--helios-ui-z-sheet);
    display: flex;
    flex: none;
    flex-direction: column;
    box-sizing: border-box;
    inline-size: 100%;
    min-block-size: 0;
    max-block-size: var(--helios-ui-sheet-half, 46cqb);
    /* A workspace lets the pointer through to the graph; its sheet takes it. */
    pointer-events: auto;
    border-block-start: var(--helios-ui-border-width) solid var(--helios-ui-window-border, var(--helios-ui-border-strong));
  }
  .helios-sheet:where([hidden], [data-empty]) {
    display: none;
  }
  /* Tall is a height, so a short panel grows too. */
  .helios-sheet:where([data-size="tall"]) {
    block-size: var(--helios-ui-sheet-tall, 76cqb);
    max-block-size: var(--helios-ui-sheet-tall, 76cqb);
  }
  /* A dragged height stays where it was released, under the ceiling. */
  .helios-sheet:where([data-size="custom"]) {
    block-size: min(var(--helios-ui-sheet-height, 100%), var(--helios-ui-sheet-tall, 76cqb));
    max-block-size: var(--helios-ui-sheet-tall, 76cqb);
  }
  /* Beside the content: a column at full height, as wide as a panel and at most two fifths of the row. */
  .helios-sheet:where([data-beside]) {
    align-self: stretch;
    /* A workspace with a strip along its bottom keeps the sheet above it. */
    margin-block-end: var(--helios-workspace-foot, 0px);
    inline-size: min(40%, 340px);
    block-size: auto;
    max-block-size: none;
    border-block-start: 0;
    border-inline-start: var(--helios-ui-border-width) solid var(--helios-ui-window-border, var(--helios-ui-border-strong));
  }
  .helios-sheet:where([data-beside][data-collapsed]) {
    align-self: start;
  }
  /* The panel fills the sheet, and what the sheet adds goes to the content. */
  .helios-sheet__panel {
    flex: 1 1 auto;
  }
  .helios-sheet__body {
    flex: 1 1 auto;
    box-sizing: border-box;
    min-block-size: 0;
    padding: 8px 11px 10px 13px;
    overflow: hidden auto;
    overscroll-behavior: contain;
  }
  .helios-sheet__body:where(:empty) {
    display: none;
  }
  /* The grip straddles the top edge: a thumb that lands a little above the edge still starts the resize. */
  .helios-sheet__grip {
    position: absolute;
    inset-block-start: -24px;
    inset-inline-start: calc(50% - 52px);
    z-index: 3;
    box-sizing: border-box;
    inline-size: 104px;
    block-size: 30px;
    color: var(--helios-ui-sheet-grip, var(--helios-ui-muted));
    cursor: ns-resize;
    touch-action: none;
    -webkit-user-select: none;
    user-select: none;
    -webkit-tap-highlight-color: transparent;
    outline: none;
  }
  .helios-sheet__grip:where([hidden]) {
    display: none;
  }
  .helios-sheet__grip:where(:hover, :focus-visible, [data-dragging]) {
    color: var(--helios-ui-active);
  }
  .helios-sheet__grip:where(:focus-visible) {
    --helios-ui-sheet-ring: var(--helios-ui-focus-ring);
  }
  .helios-sheet__pill {
    position: absolute;
    inset-block-start: 26px;
    inset-inline-start: calc(50% - 18px);
    inline-size: 36px;
    block-size: 4px;
    border-radius: 4px;
    background: currentColor;
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-sheet-ring, transparent);
    outline-offset: 2px;
    pointer-events: none;
  }
  /* Measures the ceiling in pixels. It grows upward from the bottom edge, so it adds nothing to scroll. */
  .helios-sheet__probe {
    position: absolute;
    inset-block-end: 0;
    inset-inline-start: 0;
    inline-size: 0;
    block-size: var(--helios-ui-sheet-tall, 76cqb);
    visibility: hidden;
    pointer-events: none;
  }
  /* Measures the half limit the same way. */
  .helios-sheet__probe-half {
    position: absolute;
    inset-block-end: 0;
    inset-inline-start: 0;
    inline-size: 0;
    block-size: var(--helios-ui-sheet-half, 46cqb);
  }
`;
