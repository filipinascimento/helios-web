import { css } from '../../core/styles.js';

/**
 * The canvas toolbar: a row and a column that meet in a corner.
 *
 * The row and the column are toolbars with rules of their own, adopted in
 * an order nobody decides. What this sheet changes about them it sets as
 * custom properties their rules read.
 *
 * Specification: docs/ui/spec/08_bars_and_tools.md, section 5.
 */
export const canvasToolbarStyles = css`
  /* At the top right of the place it stands in, beside the right dock of a workspace. Its box is the room the
     row may take, and takes no presses: the two arms size independently inside it, and the graph between them
     stays within reach. */
  .helios-canvas-toolbar {
    --helios-canvas-toolbar-inset: 8px;
    /* What covers the top of the place: the toolbar starts under it. */
    --helios-canvas-toolbar-top: 0px;
    --helios-canvas-toolbar-dock: var(--helios-ui-right-dock-width, 0px);
    /* Where the room of the row starts: the row wraps before it comes nearer to the left dock. */
    --helios-canvas-toolbar-start: calc(var(--helios-ui-left-dock-width, 0px) + 20px);
    /* The size of a tool. The name the 0.12 quick controls read is honoured for one release. */
    --helios-canvas-toolbar-tool: max(var(--helios-quick-size, var(--helios-ui-tool-size)), var(--helios-ui-target-min));
    /* The thickness of the arms, and the size of the corner: that of the theme, or what a larger tool needs. */
    --helios-canvas-toolbar-thick: max(var(--helios-ui-tool-corner), var(--helios-canvas-toolbar-tool) + 2 * var(--helios-ui-border-width) + 2px);
    /* The room across an arm, on each side of its tools. */
    --helios-canvas-toolbar-across: calc((var(--helios-canvas-toolbar-thick) - 2 * var(--helios-ui-border-width) - var(--helios-canvas-toolbar-tool)) / 2);
    --helios-bar-separator-display: none;
    --helios-toolbar-border: var(--helios-ui-border-strong);
    --helios-toolbar-bg: var(--helios-ui-chrome-bg);
    position: absolute;
    z-index: var(--helios-ui-z-toolbar);
    top: calc(var(--helios-canvas-toolbar-inset) + var(--helios-canvas-toolbar-top));
    right: calc(var(--helios-canvas-toolbar-inset) + var(--helios-canvas-toolbar-dock));
    left: var(--helios-canvas-toolbar-start);
    flex-direction: column;
    max-block-size: calc(100% - 2 * var(--helios-canvas-toolbar-inset) - var(--helios-canvas-toolbar-top));
    /* The corner is at the right whatever the direction of the text. */
    direction: ltr;
    pointer-events: none;
  }
  /* A phone has no docks beside the toolbar. */
  .helios-canvas-toolbar:where([data-layout="phone"], [data-layout="phone-landscape"]) {
    --helios-canvas-toolbar-dock: 0px;
    --helios-canvas-toolbar-start: var(--helios-canvas-toolbar-inset);
  }
  .helios-canvas-toolbar:where([data-layout="phone-landscape"]) {
    --helios-canvas-toolbar-inset: 5px;
  }
  /* Without a network there is nothing for the tools to act on. */
  .helios-canvas-toolbar:where([data-empty]) {
    display: none;
  }
  .helios-canvas-toolbar__grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr) var(--helios-canvas-toolbar-thick);
    grid-template-rows: var(--helios-canvas-toolbar-thick) minmax(0, auto);
    /* In a place too narrow for it the corner keeps its place, and the row gives way. */
    justify-content: end;
    align-items: start;
    gap: 0;
    flex: 0 1 auto;
    overflow: visible;
    pointer-events: none;
  }
  /* The row, and under it the chip, at the end beside the corner. */
  .helios-canvas-toolbar__actions {
    grid-area: 1 / 1 / 3 / 2;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    gap: 5px;
    min-inline-size: 0;
    pointer-events: none;
  }
  /* The row is open towards the corner. Its tools are laid out from the corner, and wrap to further lines. */
  .helios-canvas-toolbar__row {
    --helios-ui-tool-size: var(--helios-canvas-toolbar-tool);
    --helios-bar-justify: flex-end;
    --helios-toolbar-frame-padding: var(--helios-canvas-toolbar-across) 2px;
    --helios-toolbar-border-width: var(--helios-ui-border-width) 0 var(--helios-ui-border-width) var(--helios-ui-border-width);
    --helios-toolbar-radius: 7px 0 0 7px;
    max-inline-size: 100%;
    pointer-events: auto;
  }
  /* Where the arms meet: open towards the row and towards the column. */
  .helios-canvas-toolbar__joint {
    grid-area: 1 / 2;
    display: flex;
    box-sizing: border-box;
    inline-size: var(--helios-canvas-toolbar-thick);
    block-size: var(--helios-canvas-toolbar-thick);
    border: solid var(--helios-ui-border-strong);
    border-width: var(--helios-ui-border-width) var(--helios-ui-border-width) 0 0;
    border-radius: 0 7px 0 0;
    background: var(--helios-ui-chrome-bg);
    -webkit-backdrop-filter: var(--helios-ui-surface-filter);
    backdrop-filter: var(--helios-ui-surface-filter);
    pointer-events: auto;
  }
  .helios-canvas-toolbar__corner {
    appearance: none;
    display: grid;
    flex: 1 1 auto;
    place-items: center;
    box-sizing: border-box;
    min-inline-size: 0;
    min-block-size: 0;
    margin: 0;
    padding: 0;
    border: var(--helios-ui-border-width) solid transparent;
    border-radius: 0 6px 0 0;
    background: transparent;
    color: var(--helios-ui-muted);
    cursor: pointer;
    -webkit-tap-highlight-color: transparent;
    /* The mark keeps its size, and the corner grows around it on touch. */
    --helios-ui-icon-size: 27px;
  }
  .helios-canvas-toolbar__corner:where(:hover) {
    background: var(--helios-ui-hover);
    color: var(--helios-ui-fg);
  }
  .helios-canvas-toolbar__corner:where(:active, [aria-expanded="true"]) {
    border-color: var(--helios-ui-selected-border);
    background: var(--helios-ui-selected-bg);
    color: var(--helios-ui-selected-fg);
  }
  .helios-canvas-toolbar__corner:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    /* Inside the corner: it stands at the edge of the canvas. */
    outline-offset: -3px;
  }
  /* The column is open towards the corner. It scrolls when the place is short. */
  .helios-canvas-toolbar__column {
    --helios-ui-tool-size: var(--helios-canvas-toolbar-tool);
    --helios-toolbar-frame-padding: 2px var(--helios-canvas-toolbar-across);
    --helios-toolbar-border-width: 0 var(--helios-ui-border-width) var(--helios-ui-border-width) var(--helios-ui-border-width);
    --helios-toolbar-radius: 0 0 7px 7px;
    grid-area: 2 / 2;
    max-block-size: 100%;
    pointer-events: auto;
  }
  .helios-canvas-toolbar__chip {
    appearance: none;
    box-sizing: border-box;
    max-inline-size: 100%;
    min-block-size: var(--helios-ui-target-min);
    margin: 0;
    padding: 2px 6px;
    overflow: hidden;
    border: var(--helios-ui-border-width) solid var(--helios-ui-border-strong);
    border-radius: var(--helios-ui-radius-control);
    background: var(--helios-ui-chrome-bg);
    -webkit-backdrop-filter: var(--helios-ui-surface-filter);
    backdrop-filter: var(--helios-ui-surface-filter);
    color: var(--helios-ui-fg);
    font: inherit;
    font-size: var(--helios-ui-font-size-tiny);
    text-overflow: ellipsis;
    white-space: nowrap;
    cursor: pointer;
    pointer-events: auto;
    -webkit-tap-highlight-color: transparent;
  }
  .helios-canvas-toolbar__chip:where([hidden]) {
    display: none;
  }
  .helios-canvas-toolbar__chip:where(:hover) {
    border-color: var(--helios-ui-selected-border);
    background: var(--helios-ui-selected-bg);
    color: var(--helios-ui-selected-fg);
  }
  .helios-canvas-toolbar__chip:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: var(--helios-ui-focus-offset);
  }
`;
