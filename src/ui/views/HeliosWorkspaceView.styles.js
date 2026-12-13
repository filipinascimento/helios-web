import { css } from '../core/styles.js';

export const workspaceViewStyles = css`
  .helios-workspace-view__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-block: 4px 2px;
  }
  .helios-workspace-view__actions--stacked {
    flex-direction: column;
    align-items: flex-start;
  }
  .helios-workspace-view__note {
    margin: 4px 0;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
  }
  .helios-workspace-view__note:where([hidden]),
  .helios-workspace-view__empty:where([hidden]) {
    display: none;
  }
  .helios-workspace-view__empty {
    display: grid;
    gap: 4px;
  }
  /* The measures: four values on a wrapping line. */
  .helios-stat-list__list:where(.helios-workspace-view__measures *) {
    gap: 6px clamp(12px, 3vw, 22px);
    margin: 2px 0;
  }
  .helios-stat-list__value:where(.helios-workspace-view__measures *) {
    font-size: 1.1em;
    font-weight: 620;
  }
  .helios-workspace-view__revisions {
    display: grid;
    gap: 2px;
  }
  /* A revision: its label, and the time of the save below it. */
  .helios-workspace-view__revision {
    display: grid;
    justify-items: start;
    gap: 1px;
    text-align: start;
  }
  .helios-workspace-view__label {
    font-weight: 560;
  }
  .helios-workspace-view__time {
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
    font-variant-numeric: tabular-nums;
  }
  .helios-workspace-view__name:where([hidden]) {
    display: none;
  }
  .helios-workspace-view__heading {
    margin: 4px 0 2px;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
    font-weight: 600;
  }
  .helios-workspace-view__value {
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }
  /* A file dragged over the window: the Import tab's groups are where it can be dropped. */
  .helios-workspace-view__drop:where([data-file-drag]) {
    outline: 2px dashed var(--helios-ui-workspace-drop, var(--helios-ui-accent));
    outline-offset: -2px;
    border-radius: var(--helios-ui-radius, 6px);
  }
`;
