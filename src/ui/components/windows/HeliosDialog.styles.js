import { css } from '../../core/styles.js';

export const dialogStyles = css`
  /* The host stays where the overlay layer put it; the box lies in the browser's top layer. */
  .helios-dialog {
    display: contents;
  }
  .helios-dialog__box {
    position: fixed;
    inset: 0;
    inline-size: var(--helios-ui-dialog-width, min(390px, 94vw));
    max-inline-size: 94vw;
    block-size: fit-content;
    max-block-size: 86dvh;
    margin: auto;
    padding: 16px;
    border: var(--helios-ui-border-width) solid var(--helios-ui-border-strong);
    border-radius: var(--helios-ui-dialog-radius, 12px);
    box-shadow: var(--helios-ui-shadow-raised);
    overflow: hidden;
    overscroll-behavior: contain;
  }
  /* Only while open: a closed dialog element is not displayed. */
  .helios-dialog__box:where([open]) {
    display: flex;
    flex-direction: column;
  }
  .helios-dialog__box::backdrop {
    background: var(--helios-ui-backdrop);
  }
  .helios-dialog__box:where(:focus-visible) {
    outline: none;
  }
  .helios-dialog__title {
    flex: none;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-block-end: 11px;
  }
  .helios-dialog__heading {
    flex: 1 1 auto;
    min-inline-size: 0;
    margin: 0;
    color: var(--helios-ui-fg-strong);
    font-size: 17px;
    font-weight: var(--helios-ui-font-weight-group);
    line-height: 1.25;
    overflow-wrap: anywhere;
  }
  /* The padding leaves room for the focus ring of a field at the edge of the scrolling body. */
  .helios-dialog__body {
    flex: 1 1 auto;
    margin: -3px;
    padding: 3px;
    overflow: auto;
    overscroll-behavior: contain;
    line-height: 1.45;
  }
  .helios-dialog__message {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .helios-dialog__field {
    display: grid;
    gap: 5px;
  }
  .helios-dialog__label {
    color: var(--helios-ui-label);
    font-size: var(--helios-ui-font-size-small);
    font-weight: var(--helios-ui-font-weight-label);
  }
  /* The title of a group of rows inside the dialog, and a line of buttons. */
  .helios-dialog__subheading {
    margin: 12px 0 5px;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-tiny);
    font-weight: var(--helios-ui-font-weight-group);
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .helios-dialog__buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .helios-dialog__actions {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 8px;
    margin-block-start: 14px;
  }
  .helios-dialog__actions:where([hidden]) {
    display: none;
  }
  @media (prefers-reduced-motion: no-preference) {
    .helios-dialog__box:where([open]) {
      animation: helios-dialog-in var(--helios-ui-motion-fast) ease-out;
    }
  }
  @keyframes helios-dialog-in {
    from { opacity: 0; }
  }
  @media (forced-colors: active) {
    .helios-dialog__box { border-color: CanvasText; }
  }
`;
