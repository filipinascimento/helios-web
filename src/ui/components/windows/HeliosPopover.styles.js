import { css } from '../../core/styles.js';

export const popoverStyles = css`
  /* Placed by the overlay layer, against its anchor. */
  .helios-popover {
    position: absolute;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    inline-size: max-content;
    max-inline-size: calc(100% - 16px);
    max-block-size: calc(100% - 16px);
    border: var(--helios-ui-border-width) solid var(--helios-ui-border-strong);
    border-radius: var(--helios-ui-menu-radius);
    box-shadow: var(--helios-ui-shadow-menu);
    pointer-events: auto;
    outline: none;
  }
  /* A closed popover that waits in the page takes no room. */
  .helios-popover:where([hidden]) {
    display: none;
  }
  .helios-popover__body {
    box-sizing: border-box;
    min-block-size: 0;
    padding: 8px 10px;
    overflow: auto;
    overscroll-behavior: contain;
  }
  @media (prefers-reduced-motion: no-preference) {
    .helios-popover {
      animation: helios-popover-in var(--helios-ui-motion-fast) ease-out;
    }
  }
  @keyframes helios-popover-in {
    from { opacity: 0; }
  }
`;
