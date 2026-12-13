import { css } from '../../core/styles.js';

export const palettePickerStyles = css`
  .helios-palette-picker {
    display: block;
    min-inline-size: 0;
    /* Set while the list is open in a settings row: the space the row left above the trigger. */
    padding-block-start: var(--h-palette-top, 0px);
  }
  .helios-palette-picker__trigger {
    box-sizing: border-box;
    display: grid;
    grid-template-columns: minmax(36px, 32%) minmax(0, 1fr) auto;
    align-items: center;
    gap: 7px;
    inline-size: 100%;
    min-block-size: max(25px, var(--helios-ui-target-min));
    margin: 0;
    padding: 3px 7px;
    border: var(--helios-ui-border-width) solid var(--helios-ui-control-border);
    border-radius: var(--helios-ui-radius-control);
    background: var(--helios-ui-control-bg);
    color: var(--helios-ui-control-fg);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .helios-palette-picker__trigger:where(:hover) {
    background: var(--helios-ui-control-bg-hover);
  }
  /* The control dims itself when it is disabled: the button keeps its own opacity. */
  .helios-palette-picker__trigger:where(:disabled) {
    opacity: 1;
    cursor: default;
  }
  .helios-palette-picker__trigger:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
  .helios-palette-picker__strip {
    display: block;
    block-size: 12px;
    border-radius: 2px;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--helios-ui-muted) 33%, transparent);
  }
  .helios-palette-picker__name {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .helios-palette-picker__chevron {
    inline-size: 6px;
    block-size: 6px;
    border: solid currentColor;
    border-width: 0 1px 1px 0;
    transform: rotate(45deg);
    opacity: 0.7;
  }
  /* The list opens in place. In a settings row it takes the width of the row,
     below the label: the picker measures the row when it opens. */
  .helios-palette-picker__panel {
    box-sizing: border-box;
    inline-size: var(--h-palette-width, auto);
    margin-block: 4px;
    margin-inline-start: var(--h-palette-shift, 0px);
    padding: 5px;
    border: var(--helios-ui-border-width) solid var(--helios-ui-border);
    border-radius: 5px;
  }
  .helios-palette-picker__panel:where([hidden]) {
    display: none;
  }
  .helios-palette-picker__search {
    box-sizing: border-box;
    display: block;
    inline-size: 100%;
    block-size: max(var(--helios-ui-control-height), var(--helios-ui-target-min));
    margin: 0;
    padding: var(--helios-ui-pad-control);
    border: var(--helios-ui-border-width) solid var(--helios-ui-control-border);
    border-radius: var(--helios-ui-radius-control);
    background: var(--helios-ui-control-bg);
    color: var(--helios-ui-control-fg);
    font: inherit;
    appearance: none;
    -webkit-appearance: none;
  }
  .helios-palette-picker__search::placeholder {
    color: var(--helios-ui-muted);
    opacity: 0.8;
  }
  .helios-palette-picker__search:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
  .helios-palette-picker__list {
    position: relative;
    max-block-size: 185px;
    margin-block-start: 4px;
    overflow: auto;
    overscroll-behavior: contain;
    scrollbar-width: thin;
  }
  .helios-palette-picker__item {
    box-sizing: border-box;
    display: grid;
    grid-template-columns: minmax(36px, 32%) minmax(0, 1fr) auto;
    align-items: center;
    gap: 7px;
    min-block-size: max(26px, var(--helios-ui-target-min));
    padding-block: 3px;
    padding-inline: 3px 5px;
    border-inline-start: 2px solid transparent;
    border-radius: 3px;
    font-size: var(--helios-ui-font-size-small);
    cursor: pointer;
  }
  .helios-palette-picker__item:where(:hover, [data-active]) {
    background: var(--helios-ui-bg-raised);
  }
  .helios-palette-picker__item:where([aria-selected="true"]) {
    border-inline-start-color: var(--helios-ui-accent);
  }
  .helios-palette-picker__item-name {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .helios-palette-picker__family {
    color: var(--helios-ui-muted);
    font-size: 10px;
  }
  .helios-palette-picker__empty {
    display: block;
    padding: 5px;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
  }
  .helios-palette-picker__empty:where([hidden]) {
    display: none;
  }
`;
