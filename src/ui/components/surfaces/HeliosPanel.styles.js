import { css } from '../../core/styles.js';

export const panelStyles = css`
  .helios-panel {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
    min-block-size: var(--helios-ui-panel-min-height);
    overflow: hidden;
    /* A docked panel has no frame of its own: the dock draws the seams. */
    border: 0;
    border-radius: 0;
    box-shadow: none;
  }
  /* The seams of a dock: a line at the edge towards the graph, and one between panels. */
  .helios-panel:where([data-dock="left"], [data-dock="right"]) {
    border-block-end: var(--helios-ui-border-width) solid var(--helios-ui-border);
  }
  .helios-panel:where([data-dock="left"]) {
    border-inline-end: var(--helios-ui-border-width) solid var(--helios-ui-border);
  }
  .helios-panel:where([data-dock="right"]) {
    border-inline-start: var(--helios-ui-border-width) solid var(--helios-ui-border);
  }
  .helios-panel:where([data-dock="top"]) {
    border-block-end: var(--helios-ui-border-width) solid var(--helios-ui-border);
  }
  .helios-panel:where([data-dock="bottom"]) {
    border-block-start: var(--helios-ui-border-width) solid var(--helios-ui-border);
  }
  .helios-panel:where([data-dock="top"], [data-dock="bottom"]):where(:not(:first-child)) {
    border-inline-start: var(--helios-ui-border-width) solid var(--helios-ui-border);
  }
  /* A closed panel, and a panel that waits out of view in a container that shows one of several. */
  .helios-panel:where([hidden], [data-away]) {
    display: none;
  }
  /* A collapsed panel is its header. In a phone sheet the sheet decides the height. */
  .helios-panel:where([data-collapsed], [data-dock="sheet"]) {
    min-block-size: 0;
  }
  /* In a window or a sheet, the window or the sheet is the sheet of material. */
  .helios-panel:where([data-dock="float"], [data-dock="sheet"]) {
    background: none;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
  .helios-panel__header:where([hidden]) {
    display: none;
  }
  /* In a phone sheet a drag on the title row resizes the sheet: the touch is not a scroll. */
  .helios-panel__header:where([data-sheet]) {
    touch-action: none;
  }
  /* A dock that a dragged panel would go to dims what its panels show. */
  .helios-panel__content {
    filter: var(--helios-ui-panel-dim, none);
  }
  /* In a top or bottom dock the content is where columns apply. */
  .helios-panel__content:where([data-row]) {
    container: helios-columns / inline-size;
  }
  .helios-panel__body {
    box-sizing: border-box;
    min-inline-size: 0;
    padding: 5px 11px 8px 13px;
  }
  /* Columns fill the content and scroll one by one: the content itself does not scroll. */
  .helios-panel__body:where([data-columns]) {
    block-size: 100%;
  }
  .helios-panel__error {
    display: grid;
    justify-items: start;
    gap: 6px;
    padding: 8px 2px;
  }
  .helios-panel__error-title {
    margin: 0;
    color: var(--helios-ui-fg-strong);
    font-weight: 620;
  }
  .helios-panel__error-message {
    margin: 0;
    color: var(--helios-ui-muted);
    overflow-wrap: anywhere;
  }
  .helios-panel__note {
    margin: 0;
    padding: 8px 2px;
    color: var(--helios-ui-muted);
  }
  /* A panel a link led to is marked for a moment where it stands (flash()): an outline inside its box, which
     fades. With reduced motion it is shown and taken away. */
  .helios-panel:where([data-flash]) {
    outline: 2px solid var(--helios-ui-active);
    outline-offset: -2px;
  }
  @media (prefers-reduced-motion: no-preference) {
    .helios-panel:where([data-flash]) {
      animation: helios-panel-flash 1.1s ease-out;
    }
  }
  @keyframes helios-panel-flash {
    0%, 55% {
      outline-color: var(--helios-ui-active);
    }
    100% {
      outline-color: transparent;
    }
  }
  /* What an owner shows where a section was, while the section is a panel of its own. */
  .helios-panel__detached {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-block-size: var(--helios-ui-row-height);
    padding: 2px 0;
    border-block-end: var(--helios-ui-border-width) solid var(--helios-ui-border);
  }
  .helios-panel__detached-name {
    min-inline-size: 0;
    overflow: hidden;
    color: var(--helios-ui-fg-strong);
    font-weight: 620;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
`;
