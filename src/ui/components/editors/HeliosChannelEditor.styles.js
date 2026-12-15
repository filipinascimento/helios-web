import { css } from '../../core/styles.js';
import { intervalThumbSize } from '../controls/sliderParts.styles.js';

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
  /* The histogram stands behind the track of the data domain: the three columns of an interval. The box asks for
     its own width, as the interval in it does, and names the width it brings to a place sized by its content. */
  .helios-channel-editor__domain {
    display: grid;
    grid-template-columns: minmax(34px, var(--h-interval-field, 4em)) minmax(20px, 1fr) minmax(34px, var(--h-interval-field, 4em));
    gap: 5px;
    align-items: stretch;
    min-inline-size: 0;
    container: helios-channel-editor-domain / inline-size;
    contain-intrinsic-inline-size: calc(8em + 30px);
  }
  .helios-channel-editor__backdrop {
    grid-column: 2;
    grid-row: 1;
    box-sizing: border-box;
    min-inline-size: 0;
    padding-inline: calc(${intervalThumbSize} / 2);
    opacity: 0.38;
    pointer-events: none;
  }
  .helios-channel-editor__backdrop:where([hidden]) {
    display: none;
  }
  .helios-channel-editor__interval {
    grid-column: 1 / -1;
    grid-row: 1;
  }
  /* Where the interval puts its track on a row of its own (the same width as in its sheet), the histogram follows
     the track: the width of the control, and at the top no more than the height of the track (a histogram that
     is a backdrop fills the box it is given, which here is the track and the fields under it). */
  @container helios-channel-editor-domain (max-width: calc(8em + 53.9px)) {
    .helios-channel-editor__backdrop {
      grid-column: 1 / -1;
      align-self: start;
      max-block-size: max(30px, var(--helios-ui-target-min));
    }
  }
  .helios-channel-editor__used {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    min-inline-size: 0;
  }
`;
