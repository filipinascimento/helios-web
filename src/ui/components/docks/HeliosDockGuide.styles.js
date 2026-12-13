import { css } from '../../core/styles.js';

export const dockGuideStyles = css`
  /* Lies over the whole workspace while a panel is dragged, and takes no presses. */
  .helios-dock-guide {
    position: absolute;
    inset: 0;
    display: block;
    overflow: hidden;
    color: var(--helios-ui-fg);
    font: 550 12px/1.3 var(--helios-ui-font);
    pointer-events: none;
  }
  .helios-dock-guide:where([hidden]) {
    display: none;
  }
  /* A label at the middle of an edge: the side a panel can be docked at. */
  .helios-dock-guide__marker {
    position: absolute;
    display: flex;
    box-sizing: border-box;
    align-items: center;
    gap: 7px;
    padding: 6px 10px;
    border: 1px dashed var(--helios-ui-border-strong);
    border-radius: 4px;
    background: var(--helios-ui-bg-solid);
    box-shadow: var(--helios-ui-shadow-menu);
    white-space: nowrap;
  }
  .helios-dock-guide__marker:where([data-side="left"]) {
    top: 45%;
    left: calc(var(--helios-ui-guide-left, 0px) + 10px);
  }
  .helios-dock-guide__marker:where([data-side="right"]) {
    top: 45%;
    right: 10px;
  }
  .helios-dock-guide__marker:where([data-side="top"]) {
    top: 10px;
    left: calc(50% + var(--helios-ui-guide-left, 0px) / 2);
    transform: translateX(-50%);
  }
  .helios-dock-guide__marker:where([data-side="bottom"]) {
    bottom: 10px;
    left: calc(50% + var(--helios-ui-guide-left, 0px) / 2);
    transform: translateX(-50%);
  }
  /* The preview shows the side that is the target: its label would lie over it. */
  .helios-dock-guide__marker:where([data-hot]) {
    visibility: hidden;
  }
  /* A small picture of the workspace with that side filled. */
  .helios-dock-guide__diagram {
    display: block;
    box-sizing: content-box;
    flex: none;
    inline-size: 13px;
    block-size: 11px;
    border: 1px solid currentColor;
  }
  .helios-dock-guide__diagram:where([data-side="left"]) {
    border-left-width: 4px;
  }
  .helios-dock-guide__diagram:where([data-side="right"]) {
    border-right-width: 4px;
  }
  .helios-dock-guide__diagram:where([data-side="top"]) {
    border-top-width: 4px;
  }
  .helios-dock-guide__diagram:where([data-side="bottom"]) {
    border-bottom-width: 4px;
  }
  /* Where the panel will be: its outline in an empty dock, a bar at the seam in a dock with panels. */
  .helios-dock-guide__preview {
    position: absolute;
    box-sizing: border-box;
    border: 1px solid var(--helios-ui-guide-border, var(--helios-ui-active));
    border-radius: 4px;
    background: var(--helios-ui-guide-fill, var(--helios-ui-active-soft));
  }
  .helios-dock-guide__preview:where([data-shape="bar"]) {
    background: var(--helios-ui-guide-border, var(--helios-ui-active));
  }
  .helios-dock-guide__preview:where([hidden]) {
    display: none;
  }
  /* The name of the target, beside the pointer or at the start of the preview. */
  .helios-dock-guide__hint {
    position: absolute;
    box-sizing: border-box;
    padding: 6px 10px;
    border: 1px solid var(--helios-ui-guide-border, var(--helios-ui-active));
    border-radius: 4px;
    background: var(--helios-ui-bg-solid);
    white-space: nowrap;
  }
`;
