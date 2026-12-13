import { css } from '../../core/styles.js';

export const noticeStyles = css`
  /* Always solid: it is small and must be readable over anything. */
  .helios-notice {
    box-sizing: border-box;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    max-inline-size: 100%;
    padding: 6px 11px;
    border: var(--helios-ui-border-width) solid var(--helios-ui-border-strong);
    border-radius: 8px;
    background: var(--helios-ui-tooltip-bg, var(--helios-ui-chrome));
    color: var(--helios-ui-fg-strong);
    font: 400 var(--helios-ui-font-size) / 1.35 var(--helios-ui-font);
    white-space: nowrap;
    pointer-events: none;
  }
  .helios-notice:where([hidden]) {
    display: none;
  }
  /* Shown by the service: centred over its scope, near the bottom edge. */
  .helios-notice:where([data-layer]) {
    position: absolute;
    left: 50%;
    bottom: 12px;
    max-inline-size: 95%;
    translate: -50% 0;
  }
  .helios-notice:where([data-layer][data-place="top"]) {
    top: 12px;
    bottom: auto;
  }
  .helios-notice:where([data-action], [data-stays]) {
    padding-inline-end: 4px;
    pointer-events: auto;
  }
  .helios-notice:where([data-kind="success"]) {
    border-color: var(--helios-ui-status-success);
  }
  .helios-notice:where([data-kind="warning"]) {
    border-color: var(--helios-ui-status-running);
  }
  .helios-notice:where([data-kind="error"]) {
    border-color: var(--helios-ui-status-error);
  }
  .helios-notice__text {
    min-inline-size: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .helios-notice__action,
  .helios-notice__dismiss {
    flex: none;
  }
`;
