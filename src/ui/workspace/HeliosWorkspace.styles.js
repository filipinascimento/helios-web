import { css } from '../core/styles.js';

export const workspaceStyles = css`
  /* Fills the element it is mounted in and lies over it. It takes no presses itself: its panels and windows do.
     The frame: a row above and one below the canvas area, the rail in the first column. The side docks share
     the cell of the canvas area, so the graph is drawn once, under everything. */
  .helios-workspace {
    --helios-ui-dock-row-fraction: 0.5;
    position: absolute;
    inset: 0;
    display: grid;
    grid-template-rows: auto minmax(0, 1fr) auto;
    grid-template-columns: auto minmax(0, 1fr);
    box-sizing: border-box;
    min-inline-size: 0;
    min-block-size: 0;
    pointer-events: none;
    /* The stacking tokens of its parts are compared with one another, not with the page around it. */
    isolation: isolate;
    /* Its parts measure their limits against it. */
    container: helios-workspace / size;
  }
  /* With a row above and one below, each takes less of the height. */
  .helios-workspace:where([data-rows="both"]) {
    --helios-ui-dock-row-fraction: 0.36;
  }
  /* The phone layout: the graph, and under it the sheet. */
  .helios-workspace:where([data-layout="phone"]) {
    display: flex;
    flex-direction: column;
  }
  /* What is left between the docks. The toolbar, the notice and new windows are placed in it. */
  /* A shallow landscape phone: the panel stands beside the graph. */
  .helios-workspace:where([data-layout="phone"][data-landscape]) {
    flex-direction: row;
  }
  /* Where the rail stands: the first column, over the full height. On a phone a strip along the bottom, under
     the sheet. */
  .helios-workspace__rail {
    display: flex;
    flex: none;
    grid-area: 1 / 1 / -1 / 2;
    order: 3;
    min-inline-size: 0;
    min-block-size: 0;
  }
  /* Beside a sheet that stands at the side, the strip still spans the bottom: the graph and the sheet end above
     it. The box of the workspace itself stays as it is: its size is what the layout mode is read from. */
  .helios-workspace:where([data-layout="phone"][data-landscape][data-rail]) {
    --helios-workspace-foot: var(--helios-ui-strip-height);
  }
  .helios-workspace__rail:where([data-layout="phone"][data-landscape] *) {
    position: absolute;
    inset-inline: 0;
    inset-block-end: 0;
  }
  .helios-workspace__canvas-area {
    position: relative;
    grid-area: 2 / 2;
    flex: 1 1 auto;
    min-inline-size: 0;
    min-block-size: 0;
    margin-block-end: var(--helios-workspace-foot, 0px);
    pointer-events: none;
  }
  /* An empty workspace: a cover over the graph of the document before, under every part of the frame, which
     takes the presses the canvas would. */
  .helios-workspace__cover {
    position: absolute;
    inset: 0;
    z-index: -1;
    background: var(--helios-workspace-empty-background, var(--helios-ui-bg-solid));
    pointer-events: auto;
  }
  .helios-workspace__cover:where([hidden]) {
    display: none;
  }
  /* "Add a network" and its three buttons, in the middle of what the docks leave free. */
  .helios-workspace__welcome {
    position: absolute;
    inset-block-start: 50%;
    inset-inline-start: 50%;
    translate: -50% -50%;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 6px;
    box-sizing: border-box;
    inline-size: min(320px, 90%);
    color: var(--helios-ui-text);
    font: var(--helios-ui-font);
    pointer-events: auto;
  }
  .helios-workspace__welcome:where([hidden]) {
    display: none;
  }
  .helios-workspace__welcome:where([dir="rtl"] *) {
    translate: 50% -50%;
  }
  .helios-workspace__welcome-heading {
    inline-size: 100%;
    margin: 0 0 5px;
    font-size: 17px;
    font-weight: 550;
    text-align: center;
  }
  /* The tools of the canvas have nothing to act on. */
  .helios-workspace__canvas-area:where([data-empty] *) > :where(.helios-canvas-toolbar) {
    visibility: hidden;
  }
  /* The dividers of the docks, over the docks and under the windows. */
  .helios-workspace__resizers {
    position: absolute;
    inset: 0;
    z-index: var(--helios-ui-z-dock);
    pointer-events: none;
  }
`;
