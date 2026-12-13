import { css } from '../../core/styles.js';

/**
 * The one material rule: background, blur and text colour of every surface
 * come from the surface tokens, which the theme scope, a workspace
 * (`data-surface`) or the surface itself (`data-material`) sets.
 */
export const surfaceStyles = css`
  .helios-surface {
    box-sizing: border-box;
    position: relative;
    isolation: isolate;
    background: var(--helios-ui-surface-bg);
    -webkit-backdrop-filter: var(--helios-ui-surface-filter);
    backdrop-filter: var(--helios-ui-surface-filter);
    color: var(--helios-ui-fg);
    font: var(--helios-ui-font-weight) var(--helios-ui-font-size) / var(--helios-ui-line-height) var(--helios-ui-font);
  }
  /* A blurred surface that moves costs a filter pass per frame. */
  .helios-surface:where([data-moving]) {
    background: var(--helios-ui-bg-solid);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
  .helios-surface__body {
    min-inline-size: 0;
    min-block-size: 0;
  }
`;
