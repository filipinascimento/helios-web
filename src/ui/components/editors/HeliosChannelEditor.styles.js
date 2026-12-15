import { css } from '../../core/styles.js';

export const channelEditorStyles = css`
  .helios-channel-editor {
    display: block;
    min-inline-size: 0;
  }
  .helios-channel-editor__group:where([hidden]),
  .helios-channel-editor__details:where([hidden]),
  .helios-channel-editor__row:where([hidden]),
  .helios-channel-editor__actions:where([hidden]),
  .helios-channel-editor__note:where([hidden]),
  .helios-channel-editor__button:where([hidden]) {
    display: none;
  }
  .helios-channel-editor__source-controls {
    display: flex;
    align-items: center;
    gap: 4px;
    min-inline-size: 0;
  }
  .helios-channel-editor__source {
    flex: 1 1 0;
  }
  .helios-channel-editor__rows,
  .helios-channel-editor__overrides {
    display: flex;
    flex-direction: column;
    min-inline-size: 0;
  }
  .helios-channel-editor__text {
    min-inline-size: 0;
    color: var(--helios-ui-fg);
    font-size: var(--helios-ui-font-size);
    overflow-wrap: anywhere;
  }
  .helios-channel-editor__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    padding-block: 4px;
  }
  .helios-channel-editor__apply {
    justify-content: flex-end;
  }
  .helios-channel-editor__note {
    color: var(--helios-ui-status-error);
  }
  :where(.helios-channel-editor__domain[layout="stacked"]) > .helios-setting-row__label {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .helios-histogram-options:where(.helios-channel-editor__domain *) {
    margin-inline-start: auto;
  }
  .helios-channel-editor__used {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    min-inline-size: 0;
  }
`;
