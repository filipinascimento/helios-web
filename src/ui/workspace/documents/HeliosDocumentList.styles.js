import { css } from '../../core/styles.js';

/** The document list: two buttons, the documents of the device and the examples. */
export const documentListStyles = css`
  .helios-document-list {
    display: block;
    min-inline-size: 0;
    color: var(--helios-ui-fg);
  }
  .helios-document-list__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding-block-end: 8px;
  }
  .helios-document-list__actions:where([hidden]) {
    display: none;
  }
  .helios-document-list__group {
    margin: 0;
    min-inline-size: 0;
  }
  .helios-document-list__group:where([hidden]) {
    display: none;
  }
  .helios-document-list__examples {
    margin-block-start: 9px;
  }
  .helios-document-list__examples:where(:first-child, [hidden] + *) {
    margin-block-start: 0;
  }
  .helios-document-list__label {
    margin: 0;
    padding: 5px 0;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
    font-weight: var(--helios-ui-font-weight-label);
  }
  .helios-document-list__row {
    display: flex;
    align-items: center;
    gap: 3px;
    min-inline-size: 0;
    border-block-start: var(--helios-ui-border-width) solid var(--helios-ui-border);
  }
  .helios-document-list__open {
    appearance: none;
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 8px;
    box-sizing: border-box;
    min-inline-size: 0;
    min-block-size: 44px;
    margin: 0;
    padding: 6px 1px;
    border: 0;
    border-radius: var(--helios-ui-radius-control);
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .helios-document-list__open:where(:hover) {
    background: var(--helios-ui-hover);
  }
  .helios-document-list__open:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: -2px;
  }
  .helios-document-list__title {
    display: grid;
    flex: 1 1 auto;
    gap: 1px;
    min-inline-size: 0;
  }
  .helios-document-list__name {
    overflow: hidden;
    color: var(--helios-ui-fg-strong);
    font-weight: var(--helios-ui-font-weight-title);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .helios-document-list__counts {
    overflow: hidden;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-tiny);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .helios-document-list__current {
    flex: none;
    margin-inline-start: auto;
    padding-inline: 4px;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-tiny);
  }
  .helios-document-list__current:where([hidden]) {
    display: none;
  }
  .helios-document-list__manage {
    appearance: none;
    display: inline-flex;
    flex: none;
    align-items: center;
    align-self: stretch;
    justify-content: center;
    box-sizing: border-box;
    inline-size: 44px;
    min-block-size: 44px;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: var(--helios-ui-radius-control);
    background: transparent;
    color: var(--helios-ui-muted);
    cursor: pointer;
  }
  .helios-document-list__manage:where(:hover) {
    background: var(--helios-ui-hover);
    color: var(--helios-ui-fg-strong);
  }
  .helios-document-list__manage:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: -2px;
  }
  /* Forced colours. The two buttons of a row are drawn without a box: each gets a boundary in a system colour, an
     outline 2 pixels inside its edge, which changes no size. The boxes of two rows are 5 pixels apart, and the
     line between the rows, which would lie along both, takes the colour of the page: no two lines run side by
     side. The button that opens has 6 pixels of padding at its two ends, so that its picture stands clear of the
     line. The focus ring takes the place of the boundary of the button in focus. */
  @media (forced-colors: active) {
    .helios-document-list__row {
      border-block-start-color: Canvas;
    }
    .helios-document-list__open {
      padding-inline: 6px;
    }
    .helios-document-list__open:where(:not(:focus-visible)),
    .helios-document-list__manage:where(:not(:focus-visible)) {
      outline: 1px solid ButtonBorder;
      outline-offset: -3px;
    }
  }
`;
