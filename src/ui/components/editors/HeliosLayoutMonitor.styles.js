import { css } from '../../core/styles.js';

export const layoutMonitorStyles = css`
  .helios-layout-monitor {
    display: block;
    min-inline-size: 0;
  }
  /* Each line has the columns of a setting row, so the state and the name stand with the labels of the
     settings around, and the buttons and the trace with their controls, at any width. */
  .helios-layout-monitor__line {
    box-sizing: border-box;
    display: grid;
    grid-template-columns: var(--helios-ui-label-col) var(--helios-ui-control-col);
    align-items: center;
    column-gap: var(--helios-ui-label-gap, 14px);
    min-block-size: var(--helios-ui-row-height);
    min-inline-size: 0;
  }
  .helios-layout-monitor__line:where([hidden]) {
    display: none;
  }
  .helios-layout-monitor__state {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    min-inline-size: 0;
    color: var(--helios-ui-label);
    font-size: var(--helios-ui-font-size);
    font-weight: var(--helios-ui-font-weight-label);
    line-height: var(--helios-ui-line-height);
  }
  .helios-layout-monitor__dot {
    flex: none;
    inline-size: 6px;
    block-size: 6px;
    border-radius: 50%;
    background: var(--helios-ui-muted);
  }
  :where(.helios-layout-monitor[data-state="running"]) .helios-layout-monitor__dot {
    background: var(--helios-ui-status-success);
  }
  :where(.helios-layout-monitor[data-state="idle"]) .helios-layout-monitor__dot {
    background: var(--helios-ui-status-running);
  }
  .helios-layout-monitor__name {
    min-inline-size: 0;
    color: var(--helios-ui-label);
    font-size: var(--helios-ui-font-size);
    font-weight: var(--helios-ui-font-weight-label);
    line-height: var(--helios-ui-line-height);
    text-align: end;
    overflow-wrap: break-word;
  }
  .helios-layout-monitor__buttons {
    display: flex;
    align-items: center;
    gap: 6px;
    min-inline-size: 0;
  }
`;
