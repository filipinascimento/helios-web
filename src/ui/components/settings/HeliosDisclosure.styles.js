import { css } from '../../core/styles.js';

export const disclosureStyles = css`
  .helios-disclosure {
    display: block;
    margin-block: 3px;
    min-inline-size: 0;
  }
  .helios-disclosure__details {
    margin: 0;
    padding: 0;
    border: 0;
  }
  /* The line: the button that opens and closes, and the mark beside it. A press anywhere on it is the button's. */
  .helios-disclosure__line {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 7px;
    min-block-size: max(27px, var(--helios-ui-target-min));
    padding-inline: 2px 5px;
    border-radius: 4px;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
    font-weight: 560;
    line-height: 1.3;
    cursor: pointer;
    user-select: none;
    -webkit-user-select: none;
  }
  .helios-disclosure__line:where(:hover) {
    background: var(--helios-ui-hover);
  }
  /* The ring of the button goes around the line, which is what takes the press. */
  .helios-disclosure__line:where(:has(> .helios-disclosure__summary:focus-visible)) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 0;
  }
  /* The state is read from the details itself: it is right in the same frame, whoever opened it. */
  :where(.helios-disclosure:has(> .helios-disclosure__details[open])) > .helios-disclosure__line {
    margin-block-end: 3px;
    color: var(--helios-ui-fg);
  }
  /* As high as the line, so that the target of the keyboard is the target of the pointer. */
  .helios-disclosure__summary {
    box-sizing: border-box;
    display: flex;
    align-items: center;
    align-self: stretch;
    gap: 7px;
    min-inline-size: 0;
    margin: 0;
    padding: 3px 0;
    border: 0;
    border-radius: 0;
    background: none;
    color: inherit;
    font: inherit;
    letter-spacing: inherit;
    text-align: start;
    cursor: inherit;
    outline: none;
    appearance: none;
    -webkit-appearance: none;
    -webkit-tap-highlight-color: transparent;
  }
  /* The box draws a plus from two bars; open, the upright bar goes and a minus is left. */
  .helios-disclosure__box {
    box-sizing: border-box;
    flex: none;
    inline-size: 16px;
    block-size: 16px;
    border: 1px solid var(--helios-ui-control-border);
    border-radius: 4px;
    background:
      linear-gradient(currentColor, currentColor) center / 7px 1.5px no-repeat,
      linear-gradient(currentColor, currentColor) center / 1.5px 7px no-repeat;
  }
  :where(.helios-disclosure:has(> .helios-disclosure__details[open]) > .helios-disclosure__line) .helios-disclosure__box {
    border-color: color-mix(in srgb, var(--helios-ui-active) 55%, var(--helios-ui-control-border));
    color: var(--helios-ui-active);
    background:
      linear-gradient(currentColor, currentColor) center / 7px 1.5px no-repeat,
      color-mix(in srgb, var(--helios-ui-active) 16%, var(--helios-ui-bg-solid));
  }
  .helios-disclosure__title {
    min-inline-size: 0;
    overflow-wrap: break-word;
  }
  .helios-disclosure__content {
    container: helios-settings / inline-size;
    padding: 3px 5px 5px;
    border-radius: var(--helios-ui-radius-control);
    background: color-mix(in srgb, var(--helios-ui-selected-bg) 24%, transparent);
  }
  @media (prefers-reduced-motion: no-preference) {
    :where(.helios-disclosure__details[open]) .helios-disclosure__content {
      animation: helios-disclosure-open var(--helios-ui-motion) ease;
    }
  }
  @keyframes helios-disclosure-open {
    from { opacity: 0; transform: translateY(-3px); }
  }
  @media (forced-colors: active) {
    .helios-disclosure__box { border-color: ButtonText; }
    .helios-disclosure__content { background: Canvas; border-inline-start: 1px solid CanvasText; }
  }
`;
