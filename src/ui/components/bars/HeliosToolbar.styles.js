import { css } from '../../core/styles.js';

/**
 * The toolbar: its frame, and the look of a tool button.
 * Specification: docs/ui/spec/08_bars_and_tools.md, section 3, rule 6.
 */
export const toolbarStyles = css`
  .helios-toolbar {
    --helios-bar-gap: 0px;
    /* The icon fills the button inside its padding and its border. */
    --helios-ui-icon-button-icon: calc(max(var(--helios-ui-tool-size), var(--helios-ui-target-min)) - 2 * var(--helios-toolbar-padding, var(--helios-ui-tool-padding, 6px)) - 2 * var(--helios-ui-border-width));
    color: var(--helios-ui-fg);
  }
  .helios-toolbar:where([data-size="compact"]) {
    --helios-ui-tool-size: 28px;
    --helios-toolbar-padding: 4px;
  }
  /* The frame around the buttons: the material of the scope, or the one that was chosen. */
  /* A toolbar that is one arm of a larger frame (the canvas toolbar) leaves a side open and rounds its own corners. */
  .helios-toolbar:where([data-frame]) {
    padding: var(--helios-toolbar-frame-padding, 2px);
    border: solid var(--helios-toolbar-border, var(--helios-ui-border));
    border-width: var(--helios-toolbar-border-width, var(--helios-ui-border-width));
    border-radius: var(--helios-toolbar-radius, var(--helios-ui-radius));
    background: var(--helios-toolbar-bg, var(--helios-ui-surface-bg));
    -webkit-backdrop-filter: var(--helios-ui-surface-filter);
    backdrop-filter: var(--helios-ui-surface-filter);
  }
  .helios-toolbar__track:where([data-reverse]) {
    flex-direction: row-reverse;
  }
  .helios-toolbar__track:where([data-reverse][data-orientation="vertical"]) {
    flex-direction: column-reverse;
  }
  .helios-toolbar__tool {
    inline-size: max(var(--helios-ui-tool-size), var(--helios-ui-target-min));
    block-size: max(var(--helios-ui-tool-size), var(--helios-ui-target-min));
    padding: var(--helios-toolbar-padding, var(--helios-ui-tool-padding, 6px));
    border-radius: var(--helios-ui-radius-control);
    color: var(--helios-ui-fg);
    --helios-ui-icon-stroke: 1.8;
  }

  /* A text face, as of the dimension tool: 12 pixels, in the weight the icon button gives it. */
  .helios-toolbar__tool:where([data-face="text"]) {
    --helios-ui-font-size-tiny: var(--helios-ui-font-size-small);
    line-height: 1;
  }

  /* A tool that opens choices has a mark in its corner. */
  .helios-toolbar__tool:where([aria-haspopup="menu"]) {
    position: relative;
  }

  .helios-toolbar__tool:where([aria-haspopup="menu"])::after {
    content: '';
    position: absolute;
    inset-inline-start: 3px;
    inset-block-end: 3px;
    border-block-end: 4px solid currentColor;
    border-inline-end: 4px solid transparent;
    opacity: 0.5;
    pointer-events: none;
  }
  /* The colours of what is selected go together in every theme: with high contrast the fill is the colour of the text. */
  .helios-toolbar__tool:where([aria-pressed="true"], [aria-expanded="true"]) {
    border-color: var(--helios-ui-selected-border);
    background: var(--helios-ui-selected-bg);
    color: var(--helios-ui-selected-fg);
  }
  .helios-toolbar__tool:where([aria-busy="true"]) {
    cursor: progress;
  }
`;
