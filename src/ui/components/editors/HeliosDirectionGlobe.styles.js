import { css } from '../../core/styles.js';

export const directionGlobeStyles = css`
  .helios-direction-globe {
    display: block;
    min-inline-size: 0;
    margin-block: 6px;
  }
  .helios-direction-globe__head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    /* The representation control is a small one. */
    --helios-ui-segmented-height: max(24px, var(--helios-ui-target-min));
    --helios-ui-segmented-pad: 2px 6px;
    --helios-ui-segmented-font-size: var(--helios-ui-font-size-tiny);
  }
  .helios-direction-globe__title {
    flex: 1 1 auto;
    min-inline-size: 0;
    overflow-wrap: anywhere;
  }
  .helios-direction-globe__label {
    color: var(--helios-ui-label);
    font-weight: var(--helios-ui-font-weight-label);
    cursor: default;
    user-select: none;
    -webkit-user-select: none;
  }
  .helios-direction-globe__representation {
    flex: 0 0 auto;
  }
  .helios-direction-globe__caption {
    cursor: default;
    user-select: none;
    -webkit-user-select: none;
  }
  .helios-direction-globe__body {
    display: flex;
    align-items: center;
    gap: 10px;
    min-inline-size: 0;
    padding-block: 4px;
  }
  .helios-direction-globe__globe {
    flex: 0 0 auto;
    inline-size: 92px;
    block-size: 92px;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: inherit;
    touch-action: none;
    cursor: crosshair;
    -webkit-tap-highlight-color: transparent;
  }
  .helios-direction-globe__globe:where(:disabled) {
    cursor: default;
  }
  .helios-direction-globe__globe:where(:focus-visible) {
    outline: var(--helios-ui-focus-width) solid var(--helios-ui-focus-ring);
    outline-offset: 1px;
  }
  .helios-direction-globe__svg {
    display: block;
    inline-size: 100%;
    block-size: 100%;
    stroke: none;
    pointer-events: none;
  }
  .helios-direction-globe__shell {
    fill: var(--helios-ui-globe-fill);
  }
  .helios-direction-globe__tint {
    flood-color: var(--helios-ui-globe-light);
    flood-opacity: 0.6;
  }
  .helios-direction-globe__rim {
    fill: none;
    stroke: var(--helios-ui-globe-rim);
    stroke-width: 1.15;
  }
  .helios-direction-globe__grid {
    fill: none;
    stroke: var(--helios-ui-globe-grid);
    stroke-width: 0.85;
  }
  .helios-direction-globe__contours {
    fill: none;
    stroke: var(--helios-ui-globe-grid);
    stroke-width: 0.75;
  }
  .helios-direction-globe__arrow-cap {
    fill: color-mix(in srgb, var(--helios-ui-globe-solid-dark), var(--helios-ui-globe-solid-light) 75%);
  }
  /* A direction on the far side of the globe. */
  :where(.helios-direction-globe__globe[data-back="true"]) .helios-direction-globe__arrow {
    opacity: 0.72;
  }
  .helios-direction-globe__end:where([data-back="true"]) {
    opacity: 0.85;
  }
  .helios-direction-globe__tip-facet {
    stroke-width: 0.3;
    stroke-linejoin: round;
  }
  .helios-direction-globe__components {
    flex: 1 1 0;
    display: grid;
    gap: 1px;
    min-inline-size: 0;
  }
  .helios-direction-globe__angles {
    flex: 1 1 0;
    display: grid;
    gap: 2px;
    min-inline-size: 0;
  }
  .helios-direction-globe__components:where([hidden]) {
    display: none;
  }
  .helios-direction-globe__angles:where([hidden]) {
    display: none;
  }
  .helios-direction-globe__component {
    display: grid;
    grid-template-columns: 10px minmax(24px, 1fr) minmax(40px, 4em);
    align-items: center;
    gap: 5px;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
    --helios-ui-number-width: 100%;
  }
  .helios-direction-globe__angle {
    display: grid;
    grid-template-columns: 20px minmax(24px, 1fr) minmax(62px, 5.3em);
    align-items: center;
    gap: 4px;
    color: var(--helios-ui-muted);
    font-size: var(--helios-ui-font-size-small);
    --helios-ui-number-width: 100%;
  }
  .helios-direction-globe__description:where([hidden]) {
    display: none;
  }
  /* Forced colours. The globe is a button drawn by its picture, and a picture keeps its own colours: the outline
     of the sphere is its boundary, drawn in a system colour and at least one pixel wide (1.5 units of 0.92). */
  @media (forced-colors: active) {
    .helios-direction-globe__rim,
    .helios-direction-globe__edge {
      stroke: ButtonBorder;
      stroke-width: 1.5;
    }
  }
`;
