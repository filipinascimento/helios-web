import { css } from '../../core/styles.js';

export const modeSwitchStyles = css`
  .helios-mode-switch {
    position: relative;
    isolation: isolate;
    display: inline-grid;
    grid-template-columns: 1fr 1fr;
    min-inline-size: var(--helios-ui-mode-switch-width, 72px);
    min-block-size: max(var(--helios-ui-mode-switch-height, 27px), var(--helios-ui-target-min));
    padding: 2px;
    border: var(--helios-ui-border-width) solid var(--helios-ui-border);
    border-radius: 20px;
    background: var(--helios-ui-control-bg);
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-tiny);
    font-weight: 600;
    vertical-align: middle;
    cursor: pointer;
    user-select: none;
    -webkit-user-select: none;
  }
  .helios-mode-switch:where([aria-disabled="true"], [aria-readonly="true"]) {
    cursor: default;
  }
  .helios-mode-switch__thumb {
    position: absolute;
    z-index: -1;
    inset-block: 2px;
    inset-inline-start: 2px;
    inline-size: calc(50% - 2px);
    border-radius: inherit;
    background: var(--helios-ui-selected-bg);
    box-shadow: inset 0 0 0 1px var(--helios-ui-selected-border);
  }
  :where(.helios-mode-switch[data-shown="on"]) .helios-mode-switch__thumb {
    transform: translateX(100%);
  }
  :where(.helios-mode-switch[data-shown="on"]:dir(rtl)) .helios-mode-switch__thumb {
    transform: translateX(-100%);
  }
  .helios-mode-switch__option {
    display: grid;
    place-items: center;
    padding: 0 4px;
  }
  .helios-mode-switch__option:where([data-current]) {
    color: var(--helios-ui-selected-fg);
  }
  @media (prefers-reduced-motion: no-preference) {
    .helios-mode-switch__thumb {
      transition: transform var(--helios-ui-motion-fast) var(--helios-ui-ease);
    }
  }
  @media (forced-colors: active) {
    .helios-mode-switch__thumb { background: Highlight; box-shadow: none; }
    .helios-mode-switch__option:where([data-current]) { color: HighlightText; forced-color-adjust: none; }
  }
`;
